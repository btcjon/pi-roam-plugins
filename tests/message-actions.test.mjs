import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	entryOfAnchor,
	markOf,
	marksCss,
	placeBar,
	quoted,
	SELECTORS,
	speechPieces,
	speechText,
	stripSender,
	textOfContent,
	toggled,
} from "../plugins/message-actions/helpers.ts";

describe("btcjon.message-actions — anchors", () => {
	it("reads a committed entry's id, nothing else's", () => {
		assert.equal(entryOfAnchor("entry:12"), 12);
		for (const other of [
			"run:t:5",
			"stream:12",
			"entry:",
			"entry:0",
			"entry:012",
			"entry:1.5",
			"entry:12x",
			"entry:-3",
			"entry:99999999999999999999",
			"",
			null,
			undefined,
		])
			assert.equal(entryOfAnchor(other), undefined, String(other));
	});
	it("still finds its places in Pi Roam", () => {
		const dir = fileURLToPath(new URL("../node_modules/@earendil-works/pi-roam/plugins/transcript", import.meta.url));
		const source = globSync(`${dir}/**/*.{ts,tsx}`)
			.map((file) => readFileSync(file, "utf8"))
			.join("\n");
		const names = new Set(
			[SELECTORS.pane, SELECTORS.row, SELECTORS.message, SELECTORS.scroller].flatMap((each) =>
				each.match(/data-[\w-]+/g),
			),
		);
		for (const name of names) assert.ok(new RegExp(`${name}=`).test(source), name);
		assert.ok(source.includes("`entry:${entry}`"));
	});
});

describe("btcjon.message-actions — text", () => {
	it("strips the sender block an agent reads first, only there", () => {
		const block = '<sender kind="person" person="p1" name="Anna &gt; Lee"/>';
		assert.equal(stripSender(`${block}\n\nHello`), "Hello");
		assert.equal(stripSender(`${block}Hello`), "Hello");
		assert.equal(stripSender(`Hello ${block}`), `Hello ${block}`);
		assert.equal(stripSender("<sender> is a tag"), "<sender> is a tag");
		assert.equal(stripSender("    indented code"), "    indented code");
	});
	it("joins a stored message's text parts alone", () => {
		assert.equal(textOfContent("plain"), "plain");
		assert.equal(
			textOfContent([
				{ type: "thinking", thinking: "x" },
				{ type: "text", text: "a" },
				{ type: "image" },
				{ type: "text", text: "b" },
			]),
			"a\n\nb",
		);
		assert.equal(textOfContent(undefined), "");
	});
	it("quotes every line, blank ones and code too", () => {
		assert.equal(quoted("one\r\n\r\n```\ncode\n```\n"), "> one\n>\n> ```\n> code\n> ```\n\n");
		assert.equal(quoted("> nested"), "> > nested\n\n");
		assert.equal(quoted("  \n"), "");
	});
});

describe("btcjon.message-actions — read aloud", () => {
	it("says the words without their Markdown", () => {
		const markdown = [
			"## Done ##",
			"",
			"- [x] **Bold** and *soft*, ~~gone~~ `npm_run_test`",
			'1. See [the docs](https://example.com/a_(b) "t") or https://www.example.org/x/y?z=1.',
			"> quoted __strong__ _words_",
			"```js",
			"const hidden = 1;",
			"```",
			"| Name | Cost |",
			"|---|:--:|",
			"| A | 5 |",
			"---",
			"<b>tag</b> 2 * 3 * 4, snake_case_name \\*kept\\*",
		].join("\n");
		assert.equal(
			speechText(markdown),
			[
				"Done.",
				"Bold and soft, gone npm_run_test.",
				"See the docs or example.org.",
				"quoted strong words.",
				"Name, Cost.",
				"A, 5.",
				"tag 2 * 3 * 4, snake_case_name *kept*.",
			].join("\n"),
		);
	});
	it("has nothing to say for code alone, also with an open fence", () => {
		assert.equal(speechText("```\na\n```"), "");
		assert.equal(speechText("~~~\n```\nstill code"), "");
	});
	it("cuts long text at sentences, then words, losing none", () => {
		const text = `${"One two three four. ".repeat(40).trim()}\nLast`;
		const pieces = speechPieces(text, 100);
		assert.ok(pieces.every((piece) => piece.length <= 100 && piece !== ""));
		assert.ok(pieces.slice(0, -1).every((piece) => piece.endsWith(".")));
		assert.equal(pieces.join(" "), text.replace("\n", " "));
		assert.equal(speechPieces("x".repeat(250), 100).length, 3);
	});
});

describe("btcjon.message-actions — marks", () => {
	it("switches each mark on and off, and forgets a message with none", () => {
		let marks = toggled([], 7, "pinned");
		marks = toggled(marks, 7, { emoji: "👍" });
		marks = toggled(marks, 9, "followUp");
		assert.deepEqual(markOf(marks, 7), { entry: 7, reactions: ["👍"], pinned: true, followUp: false });
		marks = toggled(toggled(marks, 7, "pinned"), 7, { emoji: "👍" });
		assert.deepEqual(
			marks.map((mark) => mark.entry),
			[9],
		);
	});
	it("shows them in their own conversation, and nothing that was not offered", () => {
		const css = marksCss("s/c", [
			{ entry: 7, reactions: ['"; } body { display: none', "🎉"], pinned: true, followUp: true },
			{ entry: 8, reactions: ["nope"], pinned: false, followUp: false },
		]);
		assert.equal(
			css,
			'[data-attach-drop]:has([data-btcjon-message-actions="s/c"]) [data-scroll-anchor="entry:7"] { --btcjon-message-marks: "🎉 📌 🚩"; }',
		);
	});
});

describe("btcjon.message-actions — place", () => {
	const view = { top: 100, bottom: 700, left: 200, right: 1000 };
	const bar = { width: 90, height: 30 };
	it("stands over the message's end corner, inside the transcript", () => {
		assert.deepEqual(placeBar({ top: 300, bottom: 400, left: 300, right: 900 }, view, bar), { left: 810, top: 278 });
		assert.deepEqual(placeBar({ top: -500, bottom: 400, left: 300, right: 900 }, view, bar), { left: 810, top: 104 });
		assert.deepEqual(placeBar({ top: 300, bottom: 400, left: 205, right: 240 }, view, bar), { left: 208, top: 278 });
	});
	it("goes when the message is scrolled away", () => {
		assert.equal(placeBar({ top: 0, bottom: 100, left: 300, right: 900 }, view, bar), undefined);
		assert.equal(placeBar({ top: 700, bottom: 900, left: 300, right: 900 }, view, bar), undefined);
	});
});
