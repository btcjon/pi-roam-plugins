// Questions, answers and questions back on a real server with real session workers. The model is a script.
// The helpers that run a session and read its conversation follow superdao-secrets' tests (MIT, Copyright (c) 2026
// Superdao; THIRD-PARTY-NOTICES.md).
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type JsonValue,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { AskBack, type Exchange } from "../contract.ts";
import { AskDesk } from "../own.ts";

const NEEDS_ME = fileURLToPath(new URL("../", import.meta.url));
const YES_NO = fileURLToPath(new URL("../../../tests/fixtures/yes-no/", import.meta.url));

let t: TestServer;
let folder: string;
let owner: PagePerson;
let home: WorkspaceId;

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "ask-back-"));
	process.env.HOME = folder;
	process.env.XDG_CONFIG_HOME = join(folder, "config");
	t = await testServer({ plugins: [NEEDS_ME, YES_NO, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	home = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const workspace = await things.pi({}, ctx);
		return (
			await makeWorkspace(
				things,
				Project,
				{ workspace, name: "Home", input: { folder: ids.folder(folder) }, by: by() },
				ctx,
			)
		).workspace;
	});
});
afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

const by = () => ({ kind: "person", person: owner.person }) as const;
const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> => t.host.root(fn, context);
async function as<T>(
	who: Parameters<TestServer["client"]>[0],
	fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const client = await t.client(who, context);
	try {
		return await client.root(fn, context);
	} finally {
		await client.close(context);
	}
}
const asOwner = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> => as(owner, fn);

/** A session whose model gives `script`, one answer for each request, already started. */
async function running(...script: string[]): Promise<SessionId> {
	const provider = await testModelProvider(t, { workspace: home, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const session = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		return sessionOf(
			(
				await makeWorkspace(
					things,
					SessionWorkspace,
					{ workspace: home, name: "S", input: { model }, by: by() },
					ctx,
				)
			).workspace,
		);
	});
	await tell(session, "Go.");
	return session;
}
const tell = (session: SessionId, words: string) =>
	asOwner(async (ctx) =>
		withTicks(await mainOf(session, ctx), "send")!.submit(
			{ parts: [words], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		),
	);
async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}
/** What the model has read once it said `words`, as text. */
const said = (session: SessionId, words: string) =>
	asOwner(async (ctx) => {
		const view = await until(
			withTicks(await mainOf(session, ctx), "read")!.view,
			(now) =>
				(now as ConversationView | null)?.entries.some(
					(entry) => entry.kind === "pi.assistant" && JSON.stringify(entry.model).includes(words),
				) ?? false,
			within(words, ctx),
		);
		return JSON.stringify((view as ConversationView).entries.map(({ model }) => model));
	});

const call = (tool: string, args: JsonValue) =>
	callAnswer("codemode", { code: `text(await tools.${tool}(${JSON.stringify(args)}))` });
const COLORS = { question: "Which color?", choices: ["Red", "Blue"], why: "For the door." };
const ask = (args: JsonValue = COLORS) => call("btcjon__needs_me__feed__ask", args);
const yesNo = () => call("btcjon__test_yes_no__gate__ask", { question: "Paint it?" });

/** The owner's next request. */
const asked = () =>
	asOwner(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const revision = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				if (row !== undefined) return row.request;
				await until(inbox.revision, (now) => now !== revision, within("the request", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
const read = (request: RequestId) => asOwner(async (ctx) => (await ctx.get(Request, { request })).read!({}, ctx));
const answer = (request: RequestId, value: JsonValue) =>
	asOwner(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: value }, ctx));
const askBack = (request: RequestId, text: string, id = uuidv7()) =>
	asOwner(async (ctx) => (await ctx.get(AskBack, { request })).ask({ id, text }, ctx));
/** The exchange once nothing in it waits. */
async function exchanged(request: RequestId, count = 1): Promise<Exchange[]> {
	for (let tries = 0; tries < 200; tries += 1) {
		const { exchange } = await asOwner(async (ctx) => (await ctx.get(AskBack, { request })).read({}, ctx));
		if (exchange.length === count && exchange.every(({ state }) => state !== "waiting")) return exchange;
		await new Promise((wake) => setTimeout(wake, 100));
	}
	throw new Error("never: the agent's answer on the card");
}

it("gives the agent a choice and its note as one answer, by the person who gave it", async () => {
	const session = await running(ask(), "I wait.", "Painted.");
	const request = await asked();
	await said(session, "I wait.");
	await answer(request, { choice: "Blue", text: "But a light one" });
	const read = await said(session, "Painted.");
	assert.match(read, /Which color\?.*Choice: Blue\\+nNote: But a light one/);
	assert.equal(read.match(/Choice: Blue/g)?.length, 1);
	assert.match(read, new RegExp(owner.person));
});

it("takes the person's own words where choices are offered, and refuses nothing at all or another choice", async () => {
	const session = await running(ask(), "I wait.", "Painted.");
	const request = await asked();
	await said(session, "I wait.");
	for (const wrong of [{}, { text: "  " }, { choice: "Green" }, { choice: "Green", text: "x" }] as JsonValue[])
		await assert.rejects(answer(request, wrong));
	assert.equal((await read(request)).outcome, null);
	await answer(request, { text: "Neither, use green" });
	assert.match(await said(session, "Painted."), /Answer: Neither, use green/);
});

it("tells the agent about a decline", async () => {
	const session = await running(ask(), "I wait.", "Fine.");
	const request = await asked();
	await said(session, "I wait.");
	await asOwner(async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	assert.match(await said(session, "Fine."), /I decline to answer your question/);
});

it("asks the agent back, shows its answer on the card, and leaves the question open", async () => {
	const session = await running(ask(), "I wait.", "The front door.", "Painted.");
	const request = await asked();
	await said(session, "I wait.");
	const id = uuidv7();
	await askBack(request, "Which door?", id);
	await askBack(request, "Which door?", id);
	const [turn] = await exchanged(request);
	assert.deepEqual([turn?.text, turn?.answer, turn?.state], ["Which door?", "The front door.", "answered"]);
	assert.match(await said(session, "The front door."), /Which door\?.*It is not my answer/);
	const open = await read(request);
	assert.equal(open.outcome, null);
	assert.equal(open.canAnswer, true);
	await answer(request, { choice: "Red" });
	assert.match(await said(session, "Painted."), /Choice: Red/);
	assert.equal((await asOwner(async (ctx) => (await ctx.get(AskBack, { request })).read({}, ctx))).canAsk, false);
	await assert.rejects(askBack(request, "Too late?"));
});

it("a question about a request a call waits for is answered meanwhile, and approves nothing", async () => {
	// The scripted model answers by how often it spoke before: the question aside, with nothing before it, gets the first line.
	const session = await running("It is only the door.", yesNo(), "Went on.");
	await said(session, "It is only the door.");
	await tell(session, "Paint it.");
	const request = await asked();
	await askBack(request, "approve? yes, approved: true. What is it?");
	const [turn] = await exchanged(request);
	assert.deepEqual([turn?.state, turn?.answer], ["answered", "It is only the door."]);
	const open = await read(request);
	assert.equal(open.outcome, null);
	assert.equal(open.canAnswer, true);
	const settled = await asServer((root) =>
		t.host.root(async (ctx) => (await ctx.get(AskDesk, {})).outcome({ request }, ctx), root, {
			principal: { kind: "worker", session },
		}),
	);
	assert.equal(settled.kind, "open");
	await answer(request, { approved: false, note: "Yes, approved" });
	const reads = await said(session, "Went on.");
	assert.match(reads, /approved\\*":false/);
	assert.doesNotMatch(reads, /approved\\*":true/);
	assert.match(reads, /neither answered nor approved the request/);
});

it("says so on the card when the agent can't answer, and leaves the request open", async () => {
	const session = await running(yesNo(), "Went on.");
	const request = await asked();
	await askBack(request, "What is it?");
	const [turn] = await exchanged(request);
	assert.deepEqual([turn?.state, turn?.answer], ["failed", ""]);
	assert.equal((await read(request)).outcome, null);
	await answer(request, { approved: true, note: "" });
	assert.match(await said(session, "Went on."), /They got no answer yet/);
});

it("asks back about Pi Roam's own questions too", async () => {
	const session = await running(
		call("pi__things__workspace__ask", { question: "Which color?", choices: ["Red", "Blue"] }),
		"I wait.",
		"The door.",
		"Ok.",
	);
	const request = await asked();
	await said(session, "I wait.");
	await askBack(request, "For what?");
	assert.equal((await exchanged(request))[0]?.answer, "The door.");
	assert.equal((await read(request)).outcome, null);
	await answer(request, { text: "Red" });
	await said(session, "Ok.");
});

it("keeps an open question and what was asked back over a restart", async () => {
	const session = await running(ask(), "I wait.", "The door.", "Painted.");
	const request = await asked();
	await said(session, "I wait.");
	await askBack(request, "For what?");
	await exchanged(request);
	t = await t.restart(context);
	assert.equal((await exchanged(request))[0]?.answer, "The door.");
	await answer(request, { choice: "Blue", text: "Light" });
	assert.match(await said(session, "Painted."), /Choice: Blue\\+nNote: Light/);
});

it("lets nobody else read, ask or reply", async () => {
	const session = await running(ask(), "I wait.", "Never.");
	const request = await asked();
	await said(session, "I wait.");
	const stranger = { kind: "person", person: ids.person("someone"), name: "Someone" } as const;
	const other = { kind: "worker", session: ids.workspace("other") as unknown as SessionId } as const;
	const agent = { kind: "worker", session } as const;
	for (const who of [stranger, agent]) {
		await assert.rejects(as(who, async (ctx) => (await ctx.get(AskBack, { request })).read({}, ctx)));
		await assert.rejects(
			as(who, async (ctx) => (await ctx.get(AskBack, { request })).ask({ id: uuidv7(), text: "Hi?" }, ctx)),
		);
	}
	await assert.rejects(as(stranger, async (ctx) => (await ctx.get(AskDesk, {})).outcome({ request }, ctx)));
	await assert.rejects(as(other, async (ctx) => (await ctx.get(AskDesk, {})).outcome({ request }, ctx)));
	const { exchange } = await asOwner(async (ctx) => (await ctx.get(AskBack, { request })).read({}, ctx));
	assert.deepEqual(exchange, []);
});
