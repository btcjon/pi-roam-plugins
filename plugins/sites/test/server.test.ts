// Sites on a real server: what a visitor with no sign-in gets, and what the leak guard keeps from being public.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	type ThingId,
	ThingPlace,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type SitesId, SitesKind } from "../contract.ts";
import { sitesRoot } from "../files.ts";
import { ORIGIN_VARIABLE } from "../helpers.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let me: PagePerson;
let sites: SitesId;
before(async () => {
	process.env[ORIGIN_VARIABLE] = "https://pi.example.com";
	t = await testServer({ plugins: [ROOT] }, context);
	me = await owner(t, context);
	sites = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SitesKind.name });
		return (await until(one.thing, (id) => id !== "", within("Sites", ctx))) as SitesId;
	}, context);
});
after(() => t.close(context));

async function asOwner<T>(
	use: (ref: Reference<typeof SitesKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const client = await t.client(me, context);
	try {
		return await client.root(
			async (ctx) => use(await ctx.get(SitesKind.contract, { workspace: PI_WORKSPACE, thing: sites }), ctx),
			context,
		);
	} finally {
		await client.close(context);
	}
}

/** A request with no sign-in, as a link followed from another site sends it. */
const visit = (path: string) =>
	fetch(`http://127.0.0.1:${t.port}/x/btcjon-sites/s/${path}`, {
		headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
	});

const save = (slug: string, html: string, more: { title?: string; createOnly?: boolean } = {}) =>
	asOwner((ref, ctx) => ref.saveSite!({ slug, title: slug, html, ...more }, ctx));

it("opens a saved site for anyone, sandboxed, until it is deleted", async () => {
	const made = await save("plan", "<h1>Plan</h1>");
	assert.equal(made.url, "https://pi.example.com/x/btcjon-sites/s/plan/");
	assert.equal(made.status, "published");
	const answer = await visit("plan/");
	assert.equal(answer.status, 200);
	assert.equal(await answer.text(), "<h1>Plan</h1>");
	assert.match(answer.headers.get("content-type")!, /^text\/html/);
	const csp = answer.headers.get("content-security-policy")!;
	assert.match(csp, /sandbox allow-scripts/);
	assert.doesNotMatch(csp, /allow-same-origin/);

	const again = await save("plan", "<h1>Plan 2</h1>");
	assert.deepEqual([again.id, again.createdAt], [made.id, made.createdAt]);
	assert.equal(await (await visit("plan/")).text(), "<h1>Plan 2</h1>");

	assert.deepEqual(await asOwner((ref, ctx) => ref.deleteSite!({ slug: "plan" }, ctx)), { deleted: true });
	assert.equal((await visit("plan/")).status, 404);
});

it("saves no secret, bad slug or taken one, and keeps what was there", async () => {
	await save("kept", "fine");
	const token = `ghp_${"a1B2".repeat(9)}`;
	await assert.rejects(save("kept", `<p>${token}`), (error: Error) => !String(error).includes(token));
	await assert.rejects(save("other", "fine", { title: token }));
	await assert.rejects(save("../up", "x"));
	await assert.rejects(save("kept", "new", { createOnly: true }));
	assert.equal(await (await visit("kept/")).text(), "fine");
	assert.equal((await visit("other/")).status, 404);
});

it("serves no hidden file, no secret put there by hand and nothing above", async () => {
	await save("hand", "fine");
	const { home } = t;
	const folder = join(sitesRoot(home), "hand");
	await writeFile(join(folder, "notes.html"), "notes");
	await writeFile(join(folder, "leak.html"), `sk-proj-${"a1B2".repeat(9)}`);
	await writeFile(join(folder, ".env"), "x");
	assert.equal((await visit("hand/notes.html")).status, 200);
	for (const path of ["hand/leak.html", "hand/.env", "hand/%2e%2e%2fkept/index.html", "hand/none.html", "none/"]) {
		assert.ok([400, 404].includes((await visit(path)).status), path);
	}
});

/** Makes a widget or document in `workspace` (Pi by default), as the owner. */
const make = (kind: KindName, name: string, input: Record<string, string>, workspace: WorkspaceId = PI_WORKSPACE) =>
	asOwner(async (_ref, ctx) => {
		const place = await ctx.get(Workspace, { workspace });
		await until(place.state, () => place.makeThing !== undefined, within("Make", ctx));
		return (await place.makeThing!({ kind, name, input }, ctx)).thing;
	});
const WIDGET = WidgetKind.name;
const DOCUMENT = DocumentKind.name;
const share = (thing: ThingId) => asOwner((ref, ctx) => ref.shareThing!({ thing, workspace: PI_WORKSPACE }, ctx));

it("shares a widget and a document, each again at its own address", async () => {
	const widget = await make(WIDGET, "Parity Status", { html: "<!doctype html><h1>Parity</h1>" });
	const document = await make(DOCUMENT, "Parity Status", { markdown: "Some **text**\n\n<script>x</script>" });
	const first = await share(widget);
	assert.equal(first.url, "https://pi.example.com/x/btcjon-sites/s/parity-status/");
	assert.equal(await (await visit("parity-status/")).text(), "<!doctype html><h1>Parity</h1>");
	assert.equal((await share(document)).slug, "parity-status-2");
	const page = await (await visit("parity-status-2/")).text();
	assert.match(page, /<strong>text<\/strong>/);
	assert.doesNotMatch(page, /<script/);
	const again = await share(widget);
	assert.deepEqual([again.id, again.slug], [first.id, first.slug]);
});

it("shares no secret, also one only Markdown's source shows, and names its line", async () => {
	const leaks = [
		await make(WIDGET, "Leaky", { html: `<p>\n${"ghp"}_${"a1B2".repeat(9)}` }),
		await make(DOCUMENT, "Leaky", { markdown: "# Setup\nDATABASE_URL=postgres://u:p@db/x" }),
	];
	for (const leak of leaks) await assert.rejects(share(leak), /line 2/);
	assert.equal((await visit("leaky/")).status, 404);
});

/** Makes a project in Pi, as the owner. */
const project = (name: string) =>
	asOwner(async (_ref, ctx) => {
		const pi = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
		await until(pi.state, () => pi.makeWorkspace !== undefined, within("Make", ctx));
		return (await pi.makeWorkspace!({ kind: Project.name, name, input: { folder: t.home } }, ctx)).workspace;
	});

it("shares nothing from a private place, of another kind, or that isn't there", async () => {
	const hidden = await make(DOCUMENT, "Acme plan", { markdown: "Acme" }, await project("Ideas (Private)"));
	await assert.rejects(share(hidden), /private place/);
	await assert.rejects(share(sites), /btcjon\.sites\.gallery|can be shared/);
	await assert.rejects(share("nope" as ThingId), /not reachable|gone/);
	assert.equal((await visit("acme-plan/")).status, 404);
});

it("shares nothing for a person who can't open it", async () => {
	const closed = await project("Closed");
	const things = [
		await make(DOCUMENT, "Mine", { markdown: "mine" }, closed),
		await make(WIDGET, "Mine", { html: "mine" }, closed),
	];
	await asOwner(async (_ref, ctx) => {
		const place = await ctx.get(Workspace, { workspace: closed });
		await until(place.state, () => place.setPrivate !== undefined, within("Share", ctx));
		await place.setPrivate!({ private: true }, ctx);
	});
	const pi = await asOwner(async (_ref, ctx) => (await ctx.get(ThingPlace, { thing: sites })).workspace.value);
	const ann = await person(t, { name: "Ann", in: [pi] }, context);
	const client = await t.client(ann, context);
	try {
		await client.root(async (ctx) => {
			const ref = await ctx.get(SitesKind.contract, { workspace: PI_WORKSPACE, thing: sites });
			for (const thing of things) {
				for (const workspace of [pi, closed]) {
					await assert.rejects(ref.shareThing!({ thing, workspace }, ctx), /not reachable|gone/);
				}
			}
		}, context);
	} finally {
		await client.close(context);
	}
	assert.equal((await visit("mine/")).status, 404);
});
