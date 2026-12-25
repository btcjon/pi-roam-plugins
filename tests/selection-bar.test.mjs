import assert from "node:assert/strict";
import { it } from "node:test";
import { messageOf, noteOf, place, quoted } from "../plugins/selection-bar/bar.ts";

const view = { left: 0, top: 0, right: 1200, bottom: 800 };
const bar = { width: 400, height: 36 };
const line = (left, top, right) => ({ left, top, right, bottom: top + 20 });

it("quotes every line, then the prompt", () => {
	assert.equal(quoted("a\n\nb"), "> a\n> \n> b\n\n");
	assert.equal(messageOf("a\nb", " Why? "), "> a\n> b\n\nWhy?");
	assert.equal(noteOf("a", ""), "> a\n\n");
	assert.equal(noteOf("a", "x"), "> a\n\nx\n\n");
});

it("stands centred right below the last line", () => {
	assert.deepEqual(place([line(400, 100, 800), line(400, 120, 600)], bar, view, view, 8), { left: 400, top: 148 });
});

it("goes above where there is no room below", () => {
	assert.equal(place([line(400, 760, 800)], bar, view, view, 8).top, 760 - 8 - 36);
});

it("stays visible when the selection fills or leaves the view", () => {
	assert.equal(place([line(0, -50, 900), line(0, 900, 900)], bar, view, view, 8).top, 800 - 8 - 36);
	assert.equal(place([line(0, -90, 900)], bar, view, view, 8).top, 8);
});

it("stays in its split pane, or in the page where the pane is too narrow", () => {
	const right = { left: 600, top: 0, right: 1200, bottom: 800 };
	assert.equal(place([line(610, 100, 640)], bar, right, view, 8).left, 608);
	const narrow = { left: 900, top: 0, right: 1200, bottom: 800 };
	assert.equal(place([line(910, 100, 1190)], bar, narrow, view, 8).left, 1200 - 8 - 400);
});

it("fits a phone above its keyboard", () => {
	const phone = { left: 0, top: 0, right: 360, bottom: 400 };
	assert.deepEqual(place([line(10, 370, 60)], { width: 344, height: 36 }, phone, phone, 24), { left: 8, top: 310 });
});
