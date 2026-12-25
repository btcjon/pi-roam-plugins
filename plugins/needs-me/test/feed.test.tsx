// The feed on page stand-ins: a yes-or-no request and a question answered in place, an unsent draft through a new request, and
// what History shows.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type JsonValue,
	type PluginName,
	Request,
	type RequestId,
	RequestInbox,
	type RequestView,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import yesNoWeb from "../../../tests/fixtures/yes-no/web.tsx";
import { AskBack, type Exchange, InboxKind, InboxView } from "../contract.ts";
import inboxWeb from "../web.tsx";

const pi = ids.workspace("pi");
const feed = ids.thing("feed", InboxKind);
const session = ids.workspace("s1") as unknown as SessionId;

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

async function eventually<T>(look: () => T | null | undefined | false, what: string): Promise<T> {
	for (let n = 0; n < 300; n += 1) {
		const found = look();
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	throw new Error(`never: ${what}; the page: ${document.body.textContent}`);
}

const row = (id: string, type: string, input: JsonValue, description: string): RequestView => ({
	request: id as RequestId,
	type,
	workspace: pi,
	place: "Root",
	asker: "Builder's agent",
	why: `Why ${id}`,
	input,
	description,
	rule: { kind: "first" },
	atLeast: "participant",
	raisedAt: (Date.now() - 300_000) as EpochMs,
	expiresAt: (Date.now() + 86_400_000) as EpochMs,
	eligible: 1,
	answered: 0,
	canAnswer: true,
	canWithdraw: false,
	outcome: null,
	available: true,
	conversation: { session, key: "1" },
	youAnswered: false,
});
const yesNo = row("r1", "btcjon.test-yes-no.yes-no", { question: "Renew the domain" }, "Renew the domain");
const question = row(
	"q1",
	"pi.things.question",
	{ question: "Which color?", choices: ["Red", "Blue"] },
	"Which color?",
);
const open = row("q2", "pi.things.question", { question: "What name?" }, "What name?");

/** An Inbox over `rows`, and the feed on it. */
async function opened(first: readonly RequestView[]) {
	let rows = [...first];
	const revision = standInValue<string>("1.0:a");
	let turn = 1;
	const change = (next: RequestView[]) => {
		rows = next;
		turn += 1;
		revision.set(`${turn}.0:a`);
	};
	/** While set, no request is read to its end: the time between a change and the fresh read. */
	let held: Promise<void> | undefined;
	const holdReads = () => {
		const { promise, resolve } = Promise.withResolvers<void>();
		held = promise;
		return () => {
			held = undefined;
			resolve();
		};
	};
	const sent: unknown[] = [];
	const exchange: (Exchange & { readonly request: string })[] = [];
	const settle = (request: RequestId, answer: JsonValue) => {
		sent.push([request, answer]);
		const outcome = { kind: "resolved" as const, request, at: Date.now() as EpochMs, result: answer, answers: [] };
		change(
			rows.map((each) =>
				each.request === request
					? { ...each, canAnswer: false, youAnswered: true, yourAnswer: answer, outcome }
					: each,
			),
		);
		return outcome;
	};
	const waiting = () => rows.filter((each) => each.outcome === null);
	const inbox: StandIn = {
		serve: (host) => {
			host.serve(
				RequestInbox,
				(_params, _principal, _admission, self) => ({
					revision: revision.watch(self),
					count: async () => waiting().length,
					page: async ({ closed }) => ({ rows: rows.filter((each) => (each.outcome !== null) === closed) }),
					actionablePage: async () => ({ rows: waiting() }),
				}),
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				AskBack,
				({ request }, _principal, _admission, self) => ({
					revision: revision.watch(self),
					read: async () => ({
						canAsk: waiting().some((each) => each.request === request),
						exchange: exchange.filter((each) => each.request === request).map(({ request: _, ...each }) => each),
					}),
					ask: async ({ id, text }) => {
						exchange.push({
							request,
							id,
							name: "Ada",
							text,
							at: Date.now() as EpochMs,
							state: "answered",
							answer: "The front one.",
						});
						change([...rows]);
						return null;
					},
				}),
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				Request,
				({ request }) => ({
					read: async () => {
						await held;
						return rows.find((each) => each.request === request)!;
					},
					answer: async ({ answer }) => settle(request, answer),
					decline: async () => settle(request, null),
					withdraw: async () => Promise.reject(new Error("unused")),
				}),
				{ admit: () => constant(allow({ granted: ["view", "respond"] })) },
			);
		},
	};
	page = await pageStandIns(
		{
			builtIns: ["things"],
			facets: [
				{ name: "yes-no" as PluginName, facet: yesNoWeb },
				{ name: "btcjon-needs-me" as PluginName, facet: inboxWeb },
			],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: feed, kind: InboxKind.name, name: "Needs Me", ticks: ["open"] }],
			},
			serve: [standIn(InboxKind, () => ({})), inbox],
		},
		context,
	);
	page.render(<ThingPart part={InboxView} thing={feed} workspace={pi} />);
	return { page, press: (target: Element) => press(page!, target), sent, change, rows: () => rows, holdReads };
}
// Never `assert.equal` on elements: when they differ, node prints both with all of React and the page behind them, and takes
// every byte of memory there is.
const card = (id: string) => document.querySelector<HTMLElement>(`[data-btcjon-needs-me-card="${id}"]`);
/** A press by hand, once the card has been still long enough for one to count. */
async function press(page: PageStandIns, target: Element) {
	await new Promise((resolve) => setTimeout(resolve, 500));
	await page.user.click(target);
}
const button = (within: ParentNode | null, text: string) =>
	[...(within?.querySelectorAll("button") ?? [])].find((each) => each.textContent === text && !each.disabled);

it("answers a yes-or-no request and a question with nothing opened first", async () => {
	const { page, press, sent } = await opened([yesNo, question]);
	const yes = await eventually(() => button(card("r1"), "Yes"), "Yes in the card");
	await eventually(() => button(card("r1"), "Ask a question"), "Ask a question");
	assert.ok(button(card("r1"), "No"));
	assert.ok(card("r1")?.querySelector("textarea"));
	assert.equal(document.querySelector("[data-btcjon-needs-me-count]")?.textContent, "2");
	assert.match(card("r1")?.textContent ?? "", /Builder.*Open in session/u);
	await press(yes);
	await eventually(() => button(card("r1"), "Yes") === undefined, "how it was settled");
	const blue = await eventually(
		() => card("q1")?.querySelector<HTMLElement>('[data-coding-answer="Blue"]'),
		"the choice",
	);
	await page.user.click(blue);
	await press(
		await eventually(() => card("q1")?.querySelector<HTMLElement>("button[type=submit]:not(:disabled)"), "Submit"),
	);
	await page.user.click(await eventually(() => button(document, "Clear 2 done"), "Clear"));
	await eventually(() => document.querySelector("[data-btcjon-needs-me-empty]"), "the empty state");
	assert.ok(card("r1") === null);
	assert.match(document.body.textContent ?? "", /All clear — nothing waiting on you\./u);
	assert.deepEqual(sent, [
		["r1", { approved: true }],
		["q1", { text: "Blue" }],
	]);
});

it("keeps a draft and its field through a new request and a look at History", async () => {
	const { page, change, rows } = await opened([open]);
	const field = await eventually(() => card("q2")?.querySelector("textarea"), "the field");
	await page.user.type(field, "Ada");
	change([yesNo, ...rows()]);
	await eventually(() => button(document, "1 new"), "word of the new card");
	assert.ok(card("r1") === null);
	await page.user.click(button(document, "History")!);
	await page.user.click(button(document, "Waiting")!);
	await eventually(() => button(card("r1"), "Yes"), "the new card");
	assert.equal(card("q2")?.querySelector("textarea")?.value, "Ada");
	assert.ok(card("q2")?.querySelector("textarea") === field, "the same field");
});

it("lists settled requests compactly and shows one in full on a press", async () => {
	const settled: RequestView = {
		...yesNo,
		canAnswer: false,
		youAnswered: true,
		yourAnswer: { approved: false, note: "Too dear" },
		outcome: {
			kind: "resolved",
			request: yesNo.request,
			at: Date.now() as EpochMs,
			result: { approved: false, note: "Too dear" },
		},
	};
	const { page } = await opened([settled]);
	await page.user.click(await eventually(() => button(document, "History"), "History"));
	const entry = await eventually(() => document.querySelector<HTMLElement>("[data-btcjon-needs-me-row]"), "the row");
	assert.match(entry.textContent ?? "", /Renew the domain.*Not approved/u);
	assert.doesNotMatch(document.body.textContent ?? "", /Too dear/u);
	await page.user.click(entry);
	await eventually(() => document.body.textContent?.includes("Too dear"), "the note");
	assert.equal(entry.getAttribute("aria-expanded"), "true");
});

const ask = row("a1", "btcjon.needs-me.ask", { question: "Which door?", choices: ["Front", "Back"] }, "Which door?");
const box = (id: string) => card(id)!.querySelector("textarea")!;
const choice = (id: string, name: string) =>
	card(id)!.querySelector<HTMLInputElement>(`[data-btcjon-choice="${name}"]`)!;

it("sends a choice and a note as one answer", async () => {
	const { page, press, sent } = await opened([ask]);
	await eventually(() => button(card("a1"), "Send answer"), "Send answer");
	await page.user.click(choice("a1", "Back"));
	await page.user.click(choice("a1", "Front"));
	assert.equal(choice("a1", "Back").checked, false);
	await page.user.type(box("a1"), "Tonight");
	await press(button(card("a1"), "Send answer")!);
	await eventually(() => sent.length === 1, "the answer");
	assert.deepEqual(sent, [["a1", { choice: "Front", text: "Tonight" }]]);
});

it("needs no choice, takes one back, and sends words alone with the keyboard", async () => {
	const { page, press, sent } = await opened([ask]);
	const send = await eventually(() => button(card("a1"), "Send answer"), "Send answer");
	await press(send);
	assert.deepEqual(sent, []);
	assert.ok(document.activeElement === box("a1"), "the box has the focus");
	await page.user.click(choice("a1", "Back"));
	await page.user.click(choice("a1", "Back"));
	await page.user.type(box("a1"), "Neither");
	await page.user.keyboard("{Control>}{Enter}{/Control}");
	await eventually(() => sent.length === 1, "the answer");
	assert.deepEqual(sent, [["a1", { text: "Neither" }]]);
});

it("asks back from its own card and from one of Pi Roam's, and both stay open", async () => {
	const { page, press, sent } = await opened([ask, question]);
	for (const id of ["a1", "q1"]) {
		const askBack = await eventually(() => button(card(id), "Ask a question"), `Ask a question on ${id}`);
		if (id === "a1") await page.user.click(choice("a1", "Back"));
		const fields = [...card(id)!.querySelectorAll("textarea")];
		await page.user.type(fields.at(-1)!, "Which one?");
		await press(askBack);
		await eventually(() => card(id)?.textContent?.includes("The front one."), "the agent's answer");
		await eventually(() => fields.at(-1)!.value === "", "the box empty again");
	}
	assert.equal(choice("a1", "Back").checked, true);
	assert.deepEqual(sent, []);
	assert.equal(document.querySelector("[data-btcjon-needs-me-count]")?.textContent, "2");
});

const at = (each: RequestView, minutes: number): RequestView => ({
	...each,
	raisedAt: (each.raisedAt + minutes * 60_000) as EpochMs,
});
const cards = () =>
	[...document.querySelectorAll<HTMLElement>("[data-btcjon-needs-me-card]")].map(
		(each) => each.dataset.btcjonNeedsMeCard,
	);

it("moves no card for a new, a settled or an older one, until the reader presses", async () => {
	const { page, press, sent, change, rows } = await opened([yesNo, at(ask, -1), at(open, -2)]);
	await eventually(() => button(card("a1"), "Send answer"), "the cards");
	change([at(question, 1), ...rows()]);
	await eventually(() => button(document, "1 new"), "word of the new card");
	assert.deepEqual(cards(), ["r1", "a1", "q2"]);
	await press(button(card("r1"), "No")!);
	await eventually(() => button(document, "1 new · clear 1 done"), "word of the settled card");
	assert.deepEqual(cards(), ["r1", "a1", "q2"]);
	assert.ok(document.activeElement === card("r1"), "the settled card has the focus");
	change([...rows(), at({ ...open, request: "q3" as RequestId }, -3)]);
	await eventually(() => card("q3"), "an older one below");
	assert.deepEqual(cards(), ["r1", "a1", "q2", "q3"]);
	await page.user.click(button(document, "1 new · clear 1 done")!);
	await eventually(() => card("q1"), "the new card");
	assert.deepEqual(cards(), ["q1", "a1", "q2", "q3"]);
	assert.ok(document.querySelector("[data-btcjon-needs-me-update]") === null, "the bar is empty");
	assert.equal(sent.length, 1);
});

it("takes no press on one of Pi Roam's own cards just after it came, and says so", async () => {
	const { page, press, sent } = await opened([question]);
	await page.user.click(await eventually(() => button(card("q1"), "Decline"), "Decline"));
	await eventually(
		() => document.body.textContent?.includes("That press didn't count. Press again."),
		"why nothing happened",
	);
	assert.deepEqual(sent, []);
	await press(button(card("q1"), "Decline")!);
	await eventually(() => sent.length === 1, "the answer");
});

it("takes a choice while the card is read again, and asks for the press on Send again", async () => {
	const { page, press, sent, change, rows, holdReads } = await opened([ask]);
	await eventually(() => button(card("a1"), "Send answer"), "Send answer");
	const release = holdReads();
	change([...rows()]);
	await new Promise((resolve) => setTimeout(resolve, 50));
	await page.user.click(choice("a1", "Back"));
	assert.equal(choice("a1", "Back").checked, true);
	await press(button(card("a1"), "Send answer")!);
	await eventually(
		() => card("a1")?.textContent?.includes("That press didn't count. Press again."),
		"why nothing happened",
	);
	release();
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.deepEqual(sent, []);
	await press(button(card("a1"), "Send answer")!);
	await eventually(() => sent.length === 1, "the answer");
	assert.deepEqual(sent, [["a1", { choice: "Back" }]]);
});
