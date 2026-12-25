// Questions back about open requests, on the server: who may ask and read, what was asked, and the way to the agent.

import {
	allow,
	bool,
	type Ctx,
	checkValue,
	constant,
	deny,
	type EpochMs,
	epochNow,
	eq,
	type FacetHost,
	int,
	invalid,
	lt,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	Request,
	type RequestId,
	type RequestView,
	SessionId,
	SessionRequests,
	type Static,
	str,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { RequestOutcomeOf, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AskAnswer, AskBack, type AskState, Exchange, RequestKey, TEXT_MAX } from "./contract.ts";
import { AskAgent, AskDesk } from "./own.ts";
import { inboxPlugin } from "./plugin.ts";
import { cut } from "./words.ts";

/** How many questions back one request takes. */
const ASKS_MAX = 40;
/** How much of a request the agent is shown again. */
const CARD_MAX = 8000;
const KEEP_MS = 180 * 24 * 60 * 60 * 1000;

const Asks = inboxPlugin.table("asks", {
	version: 1,
	columns: {
		request: str<RequestId>(),
		id: str(),
		session: str<SessionId>(),
		name: str(),
		text: str(),
		at: int<EpochMs>(),
		state: str<Static<typeof AskState>>(),
		answer: str(),
	},
	key: ["request", "id"],
});

const AskStore = inboxPlugin.local("ask-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(Exchange, { of: obj({ request: RequestKey }) }),
		/** False when it is there already. */
		add: method(obj({ request: RequestKey, id: str(), session: SessionId, name: str(), text: str() }), bool()),
		remove: method(obj({ request: RequestKey, id: str() }), nul()),
		/** Only for the session the question went to, and once. */
		reply: method(obj({ request: RequestKey, id: str(), session: SessionId, ok: bool(), text: str() }), nul()),
	},
});

type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

/** `request` as `person` may read it; throws when they may not. */
const viewAs = (
	request: RequestView["request"],
	person: Person,
	ctx: Ctx<PiRoamPrincipal>,
	root: Root,
): Promise<RequestView> =>
	root(
		async (own) => {
			const held = withTicks(await own.get(Request, { request }), "view");
			if (held === undefined) throw invalid("args", "inbox: this request isn't given to this person");
			return held.read({}, own);
		},
		ctx,
		{ principal: person },
	);
type Root = ReturnType<typeof rootOf>;
const rootOf = (runtime: { readonly value: ServerRuntime }) =>
	((...args: Parameters<ServerRuntime["host"]["root"]>) =>
		runtime.value.host.root(...args)) as ServerRuntime["host"]["root"];

/**
 * Whether the reader may ask back: they may answer the request now and may read the conversation it comes from, as the
 * agent answers from that conversation.
 */
const mayAsk = (view: RequestView) =>
	view.available && view.outcome === null && view.canAnswer && view.conversation !== undefined;

/** What the request says, for the agent. */
const cardOf = ({ description, why, input }: RequestView) =>
	cut([description, why, JSON.stringify(input, null, 1)].filter((part) => part !== "").join("\n\n"), CARD_MAX);

export function serveAskBack(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AskStore, (_params, self) => {
		const asks = self.table(Asks);
		return {
			rows: self.queries(
				asks,
				{
					map: ({ id, name, text, at, state, answer }) => ({ id, name, text, at, state, answer }),
					reads: ["id", "name", "text", "at", "state", "answer"],
				},
				{
					of: ({ request }: { readonly request: RequestId }) =>
						query(Asks)
							.where((row) => eq(row.request, request))
							.orderBy((row) => row.at),
				},
			),
			add: ({ request, id, session, name, text }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(asks, { request, id })) !== undefined) return false;
					const now = epochNow();
					tx.deleteWhere(asks, (old) => lt(old.at, (now - KEEP_MS) as EpochMs));
					tx.put(asks, { request, id, session, name, text, at: now, state: "waiting", answer: "" });
					return true;
				}, ctx),
			remove: ({ request, id }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(asks, { request, id });
					return null;
				}, ctx),
			reply: ({ request, id, session, ok, text }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(asks, { request, id });
					if (row?.session === session && row.state === "waiting")
						tx.update(asks, { request, id }, { state: ok ? "answered" : "failed", answer: text });
					return null;
				}, ctx),
		};
	});

	host.serve(
		AskBack,
		({ request }, principal, _admitted, self) => {
			if (principal.kind !== "person") throw invalid("args", "inbox: people only");
			const store = self.get(AskStore, {});
			const rows = self.liveQuery(store.rows.of, { request }, { first: ASKS_MAX });
			const root = rootOf(self.registry(ServerRuntime));
			return {
				revision: self.derive(
					[rows],
					([{ rows }]) => `${rows.length}.${rows.filter(({ state }) => state !== "waiting").length}`,
				),
				read: async (_args, ctx) => {
					const view = await viewAs(request, principal, ctx, root);
					// The agent answers from its conversation: who may not read that, doesn't read the answers either.
					if (view.conversation === undefined) return { canAsk: false, exchange: [] };
					return { canAsk: mayAsk(view) && rows.value.rows.length < ASKS_MAX, exchange: [...rows.value.rows] };
				},
				ask: async ({ id, text }, ctx) => {
					const view = await viewAs(request, principal, ctx, root);
					const { conversation } = view;
					if (!mayAsk(view) || conversation === undefined)
						throw invalid("args", "inbox: this request takes no question now");
					if (rows.value.rows.length >= ASKS_MAX)
						throw invalid("args", "inbox: too many questions about one request");
					if (text.trim() === "") throw invalid("args", "inbox: an empty question");
					const { session } = conversation;
					if (!(await store.add({ request, id, session, name: principal.name, text: text.trim() }, ctx)))
						return null;
					try {
						await root(async (server) => {
							const agent = await server.get(AskAgent, { session });
							await agent.ask(
								{
									id,
									request,
									conversation: conversation.key as ConversationKey,
									by: { person: principal.person, name: principal.name },
									text: text.trim(),
									about: view.description,
									card: cardOf(view),
								},
								server,
							);
						}, ctx);
					} catch (error) {
						await store.remove({ request, id }, ctx);
						throw error;
					}
					return null;
				},
			};
		},
		// Whether the person may read the request can change while they hold this: each call asks the request itself.
		{ admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : deny("inbox: people only")) },
	);

	host.serve(
		AskDesk,
		(_params, _principal, { session }, self) => {
			const root = rootOf(self.registry(ServerRuntime));
			return {
				outcome: async ({ request }, ctx) => {
					// Throws for a request that isn't this session's.
					await root(async (own) => (await own.get(SessionRequests, { session })).read({ request }, own), ctx, {
						principal: { kind: "worker", session },
					});
					const outcome = await root(
						async (server) => (await server.get(RequestOutcomeOf, { request })).outcome.value,
						ctx,
					);
					if (outcome.kind === "declined") {
						const { by, name, why } = outcome;
						return {
							kind: "declined",
							by: { person: by, name: name ?? "" },
							...(why === undefined ? {} : { why }),
						};
					}
					const [given] = outcome.kind === "resolved" ? outcome.answers : [];
					if (given === undefined || checkValue(AskAnswer, given.answer) !== undefined)
						return { kind: outcome.kind };
					return {
						kind: outcome.kind,
						by: { person: given.person, name: given.name ?? "" },
						answer: given.answer as { choice?: string; text?: string },
					};
				},
				replied: async ({ request, id, ok, text }, ctx) => {
					await (await ctx.get(AskStore, {})).reply({ request, id, session, ok, text: cut(text, TEXT_MAX) }, ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("inbox: a session's worker only"),
				),
		},
	);
}
