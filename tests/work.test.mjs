import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { keepReading, offerBeside, takeWorkPress } from "../plugins/work/open-beside.ts";

const BOARD = "01a2-board";
const read = (path) => readFileSync(new URL(`../plugins/${path}`, import.meta.url), "utf8");

/** A link as the sidebar draws it (`codingThing`), in the phone's drawer or not. */
const link = (dataset, inDrawer = false) => {
	const element = {
		dataset,
		closest: (selector) => {
			if (selector === "[data-coding-drawer]") return inDrawer ? {} : null;
			return dataset.codingThing !== undefined ? element : null;
		},
	};
	return element;
};
const row = (more) => link({ codingThing: BOARD }, more);

/** Clicks `target`; answers whether the page's own link was held back. */
function click(target, more = {}, board = BOARD, closeDrawer = () => {}) {
	const event = {
		target,
		cancelable: true,
		defaultPrevented: false,
		button: 0,
		metaKey: false,
		ctrlKey: false,
		shiftKey: false,
		altKey: false,
		preventDefault() {
			this.defaultPrevented = true;
		},
		...more,
	};
	const before = event.defaultPrevented;
	takeWorkPress(event, board, closeDrawer);
	return event.defaultPrevented && !before;
}

describe("btcjon.work — a press on Work", () => {
	let ends = [];
	const session = () => {
		const opened = [];
		const end = offerBeside((board) => opened.push(board));
		ends.push(end);
		return { opened, end };
	};
	afterEach(() => {
		for (const end of ends) end();
		ends = [];
	});

	it("opens beside the chat from the sidebar while a session shows", () => {
		const { opened } = session();
		assert.equal(click(row()), true);
		assert.deepEqual(opened, [BOARD]);
	});
	it("stays a link with no session, and once the session is left", () => {
		assert.equal(click(row()), false);
		const { opened, end } = session();
		end();
		ends = [];
		assert.equal(click(row()), false);
		assert.deepEqual(opened, []);
	});
	it("stays a link while the board isn't known", () => {
		const { opened } = session();
		const event = { target: row(), cancelable: true, button: 0, preventDefault: () => assert.fail("held back") };
		takeWorkPress(event, undefined, () => {});
		assert.deepEqual(opened, []);
	});
	it("leaves modified, middle and already handled clicks alone", () => {
		const { opened } = session();
		for (const more of [
			{ metaKey: true },
			{ ctrlKey: true },
			{ shiftKey: true },
			{ altKey: true },
			{ button: 1 },
			{ defaultPrevented: true },
			{ cancelable: false },
		])
			assert.equal(click(row(), more), false, JSON.stringify(more));
		assert.deepEqual(opened, []);
	});
	it("leaves every other row and link alone", () => {
		const { opened } = session();
		for (const target of [link({ codingThing: "another" }), link({})]) assert.equal(click(target), false);
		assert.deepEqual(opened, []);
	});
	it("opens in the session shown last", () => {
		const first = session();
		const second = session();
		click(row());
		assert.deepEqual([first.opened, second.opened], [[], [BOARD]]);
	});
	it("closes the phone's drawer first, and only there", () => {
		const order = [];
		ends.push(offerBeside(() => order.push("open")));
		click(row(true), {}, BOARD, () => order.push("close"));
		click(row(), {}, BOARD, () => order.push("close"));
		assert.deepEqual(order, ["close", "open", "open"]);
	});
});

describe("btcjon.work — the chat keeps its place", () => {
	/** A scroller 100 high over rows 80 high each, whose element the split puts back to its top. */
	const chat = (scrollTop, rows = 10) => {
		const box = { scrollTop, clientHeight: 100, scrollHeight: rows * 80, getBoundingClientRect: () => ({ top: 50 }) };
		const all = Array.from({ length: rows }, (_, at) => ({
			isConnected: true,
			getBoundingClientRect: () => ({ top: 50 + at * 80 - box.scrollTop, bottom: 130 + at * 80 - box.scrollTop }),
		}));
		box.querySelectorAll = () => all;
		return box;
	};
	const split = (box) => {
		const frames = [];
		globalThis.requestAnimationFrame = (run) => frames.push(run);
		try {
			keepReading(box);
			box.scrollTop = 0;
			for (const run of frames) run();
		} finally {
			delete globalThis.requestAnimationFrame;
		}
		return box.scrollTop;
	};
	it("goes back to the row it was read at", () => assert.equal(split(chat(300)), 300));
	it("leaves a chat at its end to follow its end itself", () => assert.equal(split(chat(700)), 0));
	it("does without a chat", () => assert.doesNotThrow(() => keepReading(null)));
});

describe("btcjon.work — side pane", () => {
	const web = read("work/web.tsx");
	it("is registered under a side part's token, not a plain id (which left it `side:undefined`)", () => {
		assert.match(read("work/web-plugin.ts"), /plugin\("btcjon\.work"\)\.sidePart<undefined>\("side-board"\)/);
		assert.match(web, /token: WorkPane,/);
	});
	it("focuses the board open as a thing's tab rather than adding the pane", () => {
		assert.match(
			web,
			/if \(hasTab\(`thing:\$\{board\}`\) && !hasTab\(`side:\$\{WorkPane\.part\}`\)\) side\.open\(board\);\s*else side\.open\(WorkPane\);/,
		);
	});
});
