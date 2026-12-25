import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { asksItself, entryOf, inPlace, outcomeOf, readRows, sourceOf, tidied } from "../plugins/needs-me/feed.ts";
import {
	answerWords,
	askBackWords,
	declineWords,
	exchangeNote,
	sidePrompt,
	talkOf,
} from "../plugins/needs-me/words.ts";

const read = (path) => readFileSync(new URL(`../plugins/${path}`, import.meta.url), "utf8");

describe("btcjon.needs-me — rows", () => {
	/** An Inbox of `total` requests, as Pi Roam pages it. */
	const inbox = (total) => {
		const limits = [];
		const page = async ({ limit, after }) => {
			limits.push(limit);
			assert.ok(limit >= 1 && limit <= 100, `limit ${limit}`);
			const from = after === undefined ? 0 : Number(after) + 1;
			const rows = Array.from({ length: Math.min(limit, total - from) }, (_, at) => ({
				request: String(from + at),
			}));
			const last = from + rows.length;
			return { rows, ...(last < total ? { next: String(last - 1) } : {}) };
		};
		return { page, limits };
	};
	it("reads as many as wanted and says whether more wait", async () => {
		const some = await readRows(inbox(30).page, 25);
		assert.equal(some.rows.length, 25);
		assert.equal(some.more, true);
		const all = await readRows(inbox(30).page, 50);
		assert.equal(all.rows.length, 30);
		assert.equal(all.more, false);
		assert.deepEqual(await readRows(inbox(0).page, 25), { rows: [], more: false });
	});
	it("never asks for more than the Inbox gives at once, nor repeats a row", async () => {
		const { page, limits } = inbox(200);
		const { rows, more } = await readRows(page, 125);
		assert.deepEqual(limits, [100, 25]);
		assert.equal(new Set(rows.map((row) => row.request)).size, 125);
		assert.equal(more, true);
	});
});

describe("btcjon.needs-me — a card's line", () => {
	it("leads with the asking session, else the place, and names a person or plugin", () => {
		assert.deepEqual(sourceOf({ asker: "Builder's agent", place: "Root" }, "Global"), {
			title: "Builder",
			context: "",
			by: undefined,
		});
		assert.deepEqual(sourceOf({ asker: "Builder's agent", place: "Eng › Builder" }, "Eng › Builder"), {
			title: "Builder",
			context: "Eng",
			by: undefined,
		});
		assert.deepEqual(sourceOf({ asker: "Ada", place: "Eng › Web" }, "Eng › Web"), {
			title: "Web",
			context: "Eng",
			by: "Ada",
		});
	});
	it("links only to an entry the transcript can show", () => {
		const at = (conversation, available = true) => entryOf({ available, conversation });
		assert.deepEqual(at({ session: "s", key: "1", entry: "42" }), { session: "s", key: "1", entry: 42 });
		assert.equal(at({ session: "s", key: "1", entry: "42" }, false), undefined);
		for (const entry of [undefined, "0", "-1", "1e3", "042", "99999999999999999999"])
			assert.equal(at({ session: "s", key: "1", entry }), undefined, entry);
		assert.equal(at(undefined), undefined);
	});
});

describe("btcjon.needs-me — how a request ended", () => {
	const resolved = (result) => outcomeOf({ outcome: { kind: "resolved", result } });
	it("never calls a no an answer or a yes", () => {
		assert.equal(resolved({ approved: true }), "approved");
		assert.equal(resolved({ approved: false, note: "later" }), "notApproved");
		assert.equal(outcomeOf({ outcome: { kind: "resolved" }, yourAnswer: { approved: false } }), "notApproved");
	});
	it("says the rest as the Inbox does", () => {
		assert.equal(resolved({ text: "Blue" }), "answered");
		assert.equal(resolved(null), "answered");
		assert.equal(outcomeOf({ outcome: { kind: "declined" } }), "declined");
		assert.equal(outcomeOf({ outcome: { kind: "expired" } }), "expired");
		assert.equal(outcomeOf({ outcome: { kind: "closed", why: "withdrawn" } }), "withdrawn");
		assert.equal(outcomeOf({ outcome: { kind: "closed", why: "place-gone" } }), "closed");
		assert.equal(outcomeOf({ outcome: null }), undefined);
	});
});

describe("btcjon.needs-me — page", () => {
	it("styles every class the page uses, and no other", () => {
		for (const [page, sheet] of [
			["web.tsx", "inbox.module.css"],
			["ask.tsx", "ask.module.css"],
		]) {
			const used = new Set([...read(`needs-me/${page}`).matchAll(/styles\.(\w+)/gu)].map(([, name]) => name));
			const css = read(`needs-me/${sheet}`).replace(/\/\*[\s\S]*?\*\//gu, "");
			const styled = new Set([...css.matchAll(/\.([a-zA-Z]\w*)/gu)].map(([, name]) => name));
			assert.deepEqual([...used].sort(), [...styled].sort());
		}
	});
});

// `PI_WORKSPACE` is "", which `links.href` refuses: passing it on stopped the whole page with an error.
it("the Needs Me side pane links by Root's resolved id, never PI_WORKSPACE itself", () => {
	const source = read("needs-me/web.tsx");
	assert.doesNotMatch(source, /workspace=\{PI_WORKSPACE\}/);
	assert.match(source, /workspace === undefined \? null/);
});

describe("btcjon.needs-me — what the agent reads", () => {
	it("has the choice and the note in one message", () => {
		assert.equal(
			answerWords("Which\n door?", { choice: "Front", text: " Tonight " }),
			"Answer to your question “Which door?”\nChoice: Front\nNote: Tonight",
		);
		assert.equal(
			answerWords("Which door?", { choice: "Front" }),
			"Answer to your question “Which door?”\nChoice: Front",
		);
		assert.equal(
			answerWords("Which door?", { text: "Neither" }),
			"Answer to your question “Which door?”\nAnswer: Neither",
		);
		assert.equal(declineWords("Which door?", "Later"), "I decline to answer your question “Which door?”: Later");
	});
	it("never takes a question back for an answer or an approval", () => {
		assert.match(
			askBackWords("Pay 5 USD?", "Approved, but why?"),
			/^Approved, but why\?\n\n.*It is not my answer: the request stays open/u,
		);
		assert.match(
			exchangeNote("Pay 5 USD?", "Ada", "Approved?", ""),
			/no answer yet\.\nThis neither answered nor approved the request\.$/u,
		);
	});
	it("answers aside from the newest talk that fits, without the agent's thinking", () => {
		const said = (role, ...content) => ({ role, content });
		const talk = talkOf(
			[
				said("user", { type: "text", text: "old ".repeat(40) }),
				said("assistant", { type: "thinking", thinking: "secret" }, { type: "text", text: "I ask." }),
				{ role: "user", content: "new" },
			],
			60,
		);
		assert.equal(talk, "You: I ask.\n\nTo you: new");
		assert.match(
			sidePrompt({ talk, card: "Pay?", name: "Ada", text: "Why?" }),
			/<your-open-request>\nPay\?[\s\S]*Ada asks:\nWhy\?$/u,
		);
	});
});

it("the feed adds its ask-back box to every card without one in its own form", () => {
	assert.equal(asksItself({ type: "pi.things.question" }), false);
	assert.match(read("needs-me/contract.ts"), /inboxPlugin\.request\("ask"/u);
	assert.equal(asksItself({ type: "btcjon.needs-me.ask" }), true);
});

describe("btcjon.needs-me — cards that stay in place", () => {
	const row = (request, raisedAt) => ({ request, raisedAt });
	const names = (rows) => rows.map(({ request }) => request).join("");
	it("keeps a settled one, puts older ones below, and holds newer ones back", () => {
		const { shown, news } = inPlace([row("c", 3), row("b", 2)], [row("d", 4), row("b", 2), row("a", 1)]);
		assert.equal(names(shown), "cba");
		assert.equal(names(news), "d");
		assert.equal(names(inPlace([], [row("b", 2), row("a", 1)]).shown), "ba");
	});
	it("gives the same list for a read without a change", () => {
		const shown = [row("b", 2)];
		assert.equal(inPlace(shown, [row("b", 2)]).shown, shown);
	});
	it("is set in order by a press, with every open card, also one past the last read", () => {
		assert.equal(
			names(tidied([row("c", 3), row("b", 2), row("a", 1)], [row("d", 4), row("b", 2)], new Set(["c"]))),
			"dba",
		);
	});
	it("holds a card's height by its border box: another box would grow by its padding at each look", () => {
		assert.match(read("needs-me/web.tsx"), /minBlockSize = `\$\{now\.height\}px`/u);
		assert.match(/^\.card \{[^}]*\}/mu.exec(read("needs-me/inbox.module.css"))[0], /box-sizing: border-box/u);
	});
});
