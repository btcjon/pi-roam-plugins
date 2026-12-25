// The board on a real server: an item from wish to proof, and who may send one to a session's agent.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { type WorkBoardId, WorkBoardKind } from "../contract.ts";

let t: TestServer;
let folder: string;
let owner: PagePerson;
let shared: WorkspaceId;
let board: WorkBoardId;
let session: SessionId;

const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> => t.host.root(fn, context);
async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	const client = await t.client(who, context);
	try {
		return await client.root(fn, context);
	} finally {
		await client.close(context);
	}
}
const onBoard = (ctx: Ctx<PiRoamPrincipal>) => ctx.get(WorkBoardKind.contract, { workspace: shared, thing: board });

before(async () => {
	folder = await mkdtemp(join(tmpdir(), "work-"));
	process.env.HOME = folder;
	process.env.XDG_CONFIG_HOME = join(folder, "config");
	const plugin = fileURLToPath(new URL("../", import.meta.url));
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const project = (name: string) =>
		asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const workspace = await things.pi({}, ctx);
			const input = { folder: ids.folder(folder) };
			return (await makeWorkspace(things, Project, { workspace, name, input, by }, ctx)).workspace;
		});
	shared = await project("Shared");
	const home = await project("Home");
	const provider = await testModelProvider(t, { workspace: home, by: owner, script: ["Done."] }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	session = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const made = { workspace: home, name: "S", input: { model }, by };
		return sessionOf((await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace);
	});
	board = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const row = await things.make({ workspace: shared, kind: WorkBoardKind.name, name: "Work", input: {}, by }, ctx);
		return idOf(WorkBoardKind, { ...row, kind: WorkBoardKind.name })!;
	});
});
after(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

it("carries an item from a wish to a proof", async () => {
	const item = await as(owner, async (ctx) => {
		const work = await onBoard(ctx);
		const { id } = await work.createItem!({ title: "Print labels", worksWhen: "a label prints" }, ctx);
		await work.updateStage!({ id, stage: "building" }, ctx);
		await work.submitVerdict!({ id, decision: "pass", by: "Ada", summary: "Reads well" }, ctx);
		return work.recordProof!({ id, status: "works", by: "Bea", note: "Printed one" }, ctx);
	});
	assert.equal(item.proof.status, "works");
	assert.equal(item.stage, "live");
});

it("sends an item only to a session its caller may send to", async () => {
	const bea = await person(t, { name: "Bea", in: [shared] }, context);
	const id = await as(bea, async (ctx) => (await (await onBoard(ctx)).createItem!({ title: "Tidy up" }, ctx)).id);
	const dispatch = async (ctx: Ctx<PiRoamPrincipal>) =>
		(await onBoard(ctx)).dispatchItem!({ id, sessionId: session }, ctx);
	await assert.rejects(as(bea, dispatch));
	const before = await as(bea, async (ctx) => (await onBoard(ctx)).getActivity!({ itemId: id }, ctx));
	assert.deepEqual(
		before.map(({ action }) => action),
		["created"],
	);
	const sent = await as(owner, dispatch);
	assert.equal(sent.sessionId, session);
	assert.equal(sent.stage, "building");
});
