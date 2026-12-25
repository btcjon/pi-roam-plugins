import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { Marked } from "@earendil-works/pi-roam/v1/server";
import { listFiles, readSiteFile, removeSite, writePage } from "../plugins/sites/files.ts";
import {
	describeFindings,
	freeSlug,
	isPrivatePlace,
	isScanned,
	isValidSlug,
	mimeOf,
	publicOrigin,
	safeSegments,
	scanForSecrets,
	siteUrl,
	slugOf,
} from "../plugins/sites/helpers.ts";
import { markdownPage, widgetPage } from "../plugins/sites/page-html.ts";

describe("slugs", () => {
	it("takes lowercase letters, digits and hyphens only", () => {
		for (const good of ["a", "0", "my-site-2", "a".repeat(63)]) assert.ok(isValidSlug(good), good);
		for (const bad of ["", "-a", "A", "a_b", "a/b", "..", "a.b", "a b", "a\n", "a".repeat(64)]) {
			assert.ok(!isValidSlug(bad), JSON.stringify(bad));
		}
	});

	it("makes a valid one from a title", () => {
		assert.equal(slugOf("  Café: Q4 Plan!  "), "cafe-q4-plan");
		assert.equal(slugOf("日本"), "");
		assert.ok(isValidSlug(slugOf(`${"x".repeat(62)} yz`)));
	});
});

describe("paths", () => {
	it("refuses whatever could leave the folder or name a hidden file", () => {
		for (const bad of [
			"..",
			"../a",
			"a/../../b",
			"/etc/passwd",
			"a\\..\\b",
			"a\0b",
			".env",
			"a/.git/config",
			"a//b",
			"./a",
		]) {
			assert.equal(safeSegments(bad), undefined, JSON.stringify(bad));
		}
	});

	it("reads a folder as its index page", () => {
		assert.deepEqual(safeSegments(""), ["index.html"]);
		assert.deepEqual(safeSegments("docs/"), ["docs", "index.html"]);
		assert.deepEqual(safeSegments("docs/a.css"), ["docs", "a.css"]);
	});
});

describe("files", () => {
	let base;
	let root;
	before(async () => {
		base = await mkdtemp(join(tmpdir(), "btcjon-sites-"));
		root = join(base, "sites");
		await writeFile(join(base, "outside.txt"), "outside");
	});
	after(() => rm(base, { recursive: true, force: true }));

	it("writes, replaces, reads and removes a page", async () => {
		assert.equal(await writePage(root, "one", "<p>1"), 1);
		assert.equal(await writePage(root, "one", "<p>2"), 1);
		assert.equal((await readSiteFile(root, "one", "")).bytes.toString(), "<p>2");
		assert.deepEqual(await readdir(join(root, "one")), ["index.html"]);
		await removeSite(root, "one");
		assert.equal(await readSiteFile(root, "one", ""), undefined);
	});

	it("never leaves the site's folder", async () => {
		await writePage(root, "two", "<p>");
		await writePage(root, "two-b", "neighbour");
		await symlink(join(base, "outside.txt"), join(root, "two", "link.txt"));
		await symlink(join(root, "two-b"), join(root, "two", "next"));
		await writeFile(join(root, "two", ".env"), "hidden");
		for (const path of ["../two-b/index.html", "link.txt", "next/index.html", ".env"]) {
			assert.equal(await readSiteFile(root, "two", path), undefined, path);
		}
		assert.deepEqual(await listFiles(root, "two"), ["index.html"]);
		await assert.rejects(writePage(root, "../up", "x"));
		await assert.rejects(removeSite(root, ".."));
		await assert.rejects(removeSite(root, ""));
	});

	it("does not write through a linked folder", async () => {
		await mkdir(join(base, "elsewhere"));
		await symlink(join(base, "elsewhere"), join(root, "linked"));
		await assert.rejects(writePage(root, "linked", "x"));
		assert.deepEqual(await readdir(join(base, "elsewhere")), []);
	});
});

describe("leak guard", () => {
	// Made up, and put together here so no scanner takes this file for a leak.
	const body = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
	const leaks = {
		"private key": `-----BEGIN OPENSSH ${"PRIVATE"} KEY-----`,
		"sk- API key": `${"sk"}-proj-${body}`,
		"Stripe key": `${"sk"}_live_${body}`,
		"GitHub token": `${"ghp"}_${body}`,
		"GitLab token": `${"glpat"}-${body}`,
		"npm token": `${"npm"}_${body}`,
		"Slack token": `${"xoxb"}-1234567890-abc`,
		"AWS access key": `${"AKIA"}ABCDEFGHIJKLMNOP`,
		"Google API key": `${"AIza"}${body.slice(0, 35)}`,
		"Bearer token": `Authorization: Bearer ${body}`,
		"JSON web token": `${"eyJ"}hbGciOiJIUzI1.${"eyJ"}zdWIiOiIxMjM0.c2lnbmF0dXJl`,
		".env secret": "export DATABASE_URL=postgres://u:p@db/x",
	};
	for (const [kind, text] of Object.entries(leaks)) {
		it(`finds a ${kind}`, () => {
			const found = scanForSecrets(`<p>hi</p>\n${text}\n`);
			assert.ok(
				found.some((each) => each.kind === kind && each.line === 2),
				JSON.stringify(found),
			);
			assert.ok(!describeFindings(found).includes(text));
		});
	}

	it("lets ordinary pages through", () => {
		for (const fine of [
			'<div class="sk-loading-indicator-wide task-force-2024-kickoff">',
			"Send it as Authorization: Bearer &lt;your token&gt;",
			"The bearer of good news arrived",
			"API_KEY=<your key>",
			"API_KEY=$API_KEY",
			"const token = await sign();",
			'<img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ">',
		]) {
			assert.deepEqual(scanForSecrets(fine), [], fine);
		}
	});
});

it("types files by their extension", () => {
	assert.equal(mimeOf("index.html"), "text/html; charset=utf-8");
	assert.equal(mimeOf("A.CSS"), "text/css; charset=utf-8");
	assert.equal(mimeOf("x.min.js"), "text/javascript; charset=utf-8");
	assert.equal(mimeOf("logo.svg"), "image/svg+xml");
	for (const unknown of ["LICENSE", "a.exe", "a.constructor", "a."])
		assert.equal(mimeOf(unknown), "application/octet-stream");
});

it("scans every type that can hold text", () => {
	for (const name of ["index.html", "a.js", "a.svg", "a.json", "keys", "a.pem"])
		assert.ok(isScanned(mimeOf(name)), name);
	for (const name of ["a.png", "a.woff2", "a.mp4", "a.wasm"]) assert.ok(!isScanned(mimeOf(name)), name);
});

it("is public only at an https address others can reach", () => {
	assert.equal(publicOrigin(" https://pi.example.com/some/path "), "https://pi.example.com");
	for (const none of [
		undefined,
		"",
		"not-a-url",
		"pi.example.com",
		"http://pi.example.com",
		"https://localhost:3000",
		"https://pi.localhost",
		"https://127.0.0.1",
		"https://[::1]",
		"https://user:word@pi.example.com",
	]) {
		assert.equal(publicOrigin(none), undefined, String(none));
	}
	assert.equal(siteUrl("q4-plan", "https://pi.example.com"), "https://pi.example.com/x/btcjon-sites/s/q4-plan/");
	assert.equal(siteUrl("q4-plan", undefined), "/x/btcjon-sites/s/q4-plan/");
});

it("styles use the theme's tokens only", () => {
	const css = readFileSync(new URL("../plugins/sites/sites.module.css", import.meta.url), "utf8");
	assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
});

describe("sharing", () => {
	const page = (markdown, title = "Notes") => markdownPage(Marked, title, markdown);
	const body = (markdown) => page(markdown).split("<main>")[1];

	it("derives a free address from the title", () => {
		const none = () => false;
		assert.equal(freeSlug("Pi Roam — Native Parity Status", none), "pi-roam-native-parity-status");
		assert.equal(freeSlug("日本", none), "shared");
		const taken = new Set(["q4-plan", "q4-plan-2"]);
		assert.equal(
			freeSlug("Q4 Plan", (slug) => taken.has(slug)),
			"q4-plan-3",
		);
		const long = "x".repeat(80);
		const second = freeSlug(long, (slug) => slug === "x".repeat(63));
		assert.ok(isValidSlug(second) && second.endsWith("-2"), second);
	});

	it("knows a private place anywhere on the path", () => {
		assert.ok(isPrivatePlace(["Pi", "Clients (Private)", "Acme"]));
		assert.ok(!isPrivatePlace(["Pi", "Engineering", "Private beta notes"]));
	});

	it("renders Markdown into a whole page", () => {
		const html = page(
			"Hello **you**\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nif (a < b) {}\n```\n\n[to](#my-part)\n\n## My part",
		);
		assert.match(html, /^<!doctype html>/);
		assert.match(html, /<title>Notes<\/title>/);
		assert.match(html, /<h1>Notes<\/h1>/);
		assert.match(html, /<strong>you<\/strong>/);
		assert.match(html, /<td>1<\/td>/);
		assert.match(html, /if \(a &lt; b\)/);
		assert.match(html, /<a href="#my-part">to<\/a>[\s\S]*<h2 id="my-part">/);
		assert.equal(page("# Own title\n\nText").match(/<h1/g).length, 1);
	});

	it("lets nothing in Markdown run", () => {
		const html = body(
			[
				"<script>alert(1)</script>",
				"x <img src=x onerror=alert(1)> y",
				"[a](javascript:alert(1)) [b](&#106;avascript:alert(1)) [c](data:text/html,x) [d](/w/root/secret)",
				'![e](javascript:alert(1)) !["><script>](https://x.test/a.png)',
				'[f](https://x.test/"onmouseover="alert(1))',
				'```"><script>\nx\n```',
			].join("\n\n"),
		);
		assert.doesNotMatch(html, /<script|<img src=x|javascript:|data:text|\/w\/root|"onmouseover/i);
		assert.match(html, /&lt;script&gt;alert\(1\)/);
		const titled = page("x", "</title><script>alert(1)</script>");
		assert.doesNotMatch(titled, /<script/);
		assert.match(titled, /default-src 'none'/);
	});

	it("keeps secrets findable, and its own pages clean", () => {
		const token = `${"ghp"}_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8`;
		assert.ok(scanForSecrets(page(`key: ${token}`)).length > 0);
		assert.deepEqual(scanForSecrets(page("fine")), []);
		assert.deepEqual(scanForSecrets(widgetPage("<script>pi.state.get()</script>")), []);
	});

	it("gives a widget a pi of its own only where it uses one", async () => {
		assert.equal(widgetPage("<!doctype html><p>hi"), "<!doctype html><p>hi");
		const html = widgetPage("<!doctype html><script>pi.state</script>");
		const script = /^<!doctype html><script>([\s\S]*?)<\/script><script>pi\.state/.exec(html)[1];
		const { runInNewContext } = await import("node:vm");
		const world = { structuredClone, console };
		runInNewContext(script, world);
		const seen = [];
		runInNewContext("pi", world).state.watch((state) => seen.push(state.n));
		await runInNewContext("pi", world).state.change((draft) => {
			draft.n = 1;
		});
		assert.deepEqual(seen, [undefined, 1]);
		await assert.rejects(runInNewContext("pi", world).send({}));
	});
});
