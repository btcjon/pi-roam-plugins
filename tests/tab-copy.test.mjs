import assert from "node:assert/strict";
import { it } from "node:test";
import { copyables, isShared, thingOf } from "../plugins/tab-copy/target.ts";

const base = "/w/root/ses1";
const at = (pane, more = {}) =>
	Object.fromEntries(
		copyables({
			pane,
			title: "T",
			session: "ses1",
			focused: "transcript",
			href: `http://pi${base}?app=pi.coding.app`,
			...more,
		}).map(({ label, value }) => [label, value]),
	);

it("copies the chat's session", () => {
	assert.deepEqual(at("transcript", { href: `http://pi${base}/-/~thing/x?app=pi.coding.app&modal=settings` }), {
		"Copy session ID": "ses1",
		"Copy path": `${base}?app=pi.coding.app`,
		"Copy link": `http://pi${base}?app=pi.coding.app`,
		"Copy title": "T",
	});
});

it("copies a thing not focused", () => {
	const thing = at("thing:abc");
	assert.equal(thing["Copy ID"], "abc");
	assert.equal(thing["Copy path"], `${base}/-/~thing/abc?app=pi.coding.app`);
});

it("copies a file's full path, its link still encoded", () => {
	const file = at("side:pi.files.file/m1/srv/app/a%20b%252523.ts");
	assert.equal(file["Copy file path"], "/srv/app/a b%23.ts");
	assert.equal(
		file["Copy link"],
		`http://pi${base}/-/~side/pi.files.file/m1/srv/app/a%20b%252523.ts?app=pi.coding.app`,
	);
});

it("copies a subagent's conversation, and a plain pane's id", () => {
	assert.equal(at("side:pi.subagents.pane/7")["Copy subagent ID"], "7");
	assert.equal(at("side:pi.vcs.changes")["Copy pane ID"], "side:pi.vcs.changes");
});

it("keeps where the focused view is", () => {
	const href = `http://pi${base}/-/~side/pi.files.pane/m1/home?app=pi.coding.app`;
	assert.equal(at("side:pi.files.pane", { focused: "side:pi.files.pane", href })["Copy link"], href);
});

it("names the tab's own session while the address is another's", () => {
	assert.equal(
		at("thing:abc", { href: "http://pi/w/root/other" })["Copy path"],
		"/at/w/ses1/-/~thing/abc?app=pi.coding.app",
	);
});

it("copies the page's address for another app's tab", () => {
	assert.equal(at("x", { session: undefined, href: "http://pi/w/root?modal=a" })["Copy path"], "/w/root");
});

it("offers to share a session's widgets and documents only", () => {
	assert.deepEqual(thingOf({ pane: "thing:abc", session: "ses1" }), { thing: "abc", workspace: "ses1" });
	assert.equal(thingOf({ pane: "transcript", session: "ses1" }), undefined);
	assert.equal(thingOf({ pane: "thing:abc", session: undefined }), undefined);
	assert.ok(isShared("pi.html-widgets.widget") && isShared("pi.markdown-documents.document"));
	assert.ok(!isShared("pi.canvas.board"));
});
