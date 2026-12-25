// Sites on a Pi that names no public address: nothing opens without a sign-in, and not for everyone with one.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type SitesId, SitesKind } from "../contract.ts";
import { ORIGIN_VARIABLE } from "../helpers.ts";

it("opens a site only for people signed in while no public address is set", async () => {
	delete process.env[ORIGIN_VARIABLE];
	const t = await testServer({ plugins: [fileURLToPath(new URL("../", import.meta.url))] }, context);
	try {
		const sites = await t.host.root(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: SitesKind.name });
			return (await until(one.thing, (id) => id !== "", within("Sites", ctx))) as SitesId;
		}, context);
		const client = await t.client(await owner(t, context), context);
		try {
			const saved = await client.root(async (ctx) => {
				const ref = await ctx.get(SitesKind.contract, { workspace: PI_WORKSPACE, thing: sites });
				return ref.saveSite!({ slug: "plan", title: "Plan", html: "<h1>Plan</h1>" }, ctx);
			}, context);
			assert.deepEqual([saved.status, saved.url], ["local", "/x/btcjon-sites/s/plan/"]);
		} finally {
			await client.close(context);
		}
		const answer = await fetch(`http://127.0.0.1:${t.port}/x/btcjon-sites/s/plan/`);
		assert.equal(answer.status, 401);
		assert.doesNotMatch(await answer.text(), /Plan/);
	} finally {
		await t.close(context);
	}
});
