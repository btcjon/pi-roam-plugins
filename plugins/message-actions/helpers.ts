// What the message actions work out without React: where messages are in Pi Roam's page, and their text for each action.
// No imports at run time, so plain `node --test` loads it.

/**
 * Every place this plugin relies on Pi Roam's own DOM. `actions.css` repeats the row and message ones. When one no
 * longer matches, no bar shows and nothing else breaks.
 */
export const SELECTORS = {
	/** A conversation's pane: its transcript and its composer (`AttachDrop`). */
	pane: "[data-attach-drop]",
	/** A committed entry's row; runs (`run:`), markers and streaming text carry other anchors. */
	row: '[data-row-key][data-scroll-anchor^="entry:"]',
	/** A person's or an agent's message, or an answer, inside its row. */
	message: "[data-transcript-user], [data-transcript-answer]",
	/** What scrolls the rows. */
	scroller: "[data-transcript-scroller]",
	/** What a tap on a touch screen presses instead of showing the bar. */
	control: "a, button, input, textarea, select, summary, [role='button'], [contenteditable='true']",
	/** `btcjon.selection-bar`'s pill, there only while it shows. */
	selectionBar: "[data-btcjon-selection-bar]",
} as const;

/** The mark on this plugin's own element in the composer; its value names the conversation (`marksCss`). */
export const PANE_MARK = "data-btcjon-message-actions";

/** The committed entry a scroll anchor names (`entry:12`), `undefined` for any other anchor. */
export function entryOfAnchor(anchor: string | null | undefined): number | undefined {
	const id = /^entry:([1-9]\d*)$/.exec(anchor ?? "")?.[1];
	const entry = Number(id);
	return id !== undefined && Number.isSafeInteger(entry) ? entry : undefined;
}

/** A message on the page: its entry, its row, and the element the bar stands at. */
export type MessageAt = { readonly entry: number; readonly row: HTMLElement; readonly at: Element };

/** The committed message `target` is in, inside `pane`. */
export function messageAt(target: EventTarget | null, pane: Element): MessageAt | undefined {
	if (!(target instanceof Element)) return undefined;
	const row = target.closest<HTMLElement>(SELECTORS.row);
	if (row === null || !pane.contains(row)) return undefined;
	const entry = entryOfAnchor(row.dataset.scrollAnchor);
	const message = row.querySelector(SELECTORS.message);
	if (entry === undefined || message === null) return undefined;
	// A message's own element spans the column; its bubble is its first child.
	const at = message.hasAttribute("data-transcript-user") ? (message.firstElementChild ?? message) : message;
	return { entry, row, at };
}

/** Whether text is selected in `pane` now (the selection bar's turn, not this one's). */
export function selectingIn(pane: Element): boolean {
	const selection = document.getSelection();
	if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return false;
	return selection.getRangeAt(0).intersectsNode(pane);
}

type Box = { readonly top: number; readonly bottom: number; readonly left: number; readonly right: number };

/**
 * Where the bar goes: over the message's top end corner, kept inside what the transcript shows; `undefined` once the
 * message is scrolled out of it.
 */
export function placeBar(
	message: Box,
	view: Box,
	bar: { readonly width: number; readonly height: number },
): { readonly left: number; readonly top: number } | undefined {
	if (message.bottom <= view.top + 8 || message.top >= view.bottom - 8) return undefined;
	const overlap = 8;
	const top = Math.min(Math.max(message.top - bar.height + overlap, view.top + 4), view.bottom - bar.height - 4);
	const left = Math.max(Math.min(message.right, view.right - 8) - bar.width, view.left + 8);
	return { left: Math.round(left), top: Math.round(top) };
}

/** The words of a stored message's content: a text, or its text parts. */
export function textOfContent(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.flatMap((part: { readonly type?: unknown; readonly text?: unknown }) =>
			part?.type === "text" && typeof part.text === "string" ? [part.text] : [],
		)
		.join("\n\n");
}

/** `text` without the `<sender …/>` block an agent reads first; one written later in the text is the message's own. */
export function stripSender(text: string): string {
	return text.replace(/^\s*<sender\s(?:[^<>"]|"[^"]*")*\/>[ \t]*(?:\r?\n)*/, "");
}

/** `text` as a Markdown quote of its own paragraph, ready to write after; empty for a blank text. */
export function quoted(text: string): string {
	const words = text.replace(/\r\n?/g, "\n").trim();
	if (words === "") return "";
	const lines = words.split("\n").map((line) => (line.trim() === "" ? ">" : `> ${line}`));
	return `${lines.join("\n")}\n\n`;
}

/** `markdown` as words to say: no markers, no code blocks or addresses, each line ending in a pause. */
export function speechText(markdown: string): string {
	const spoken: string[] = [];
	let fence: string | undefined;
	for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
		const marker = /^\s{0,3}(?:>\s?)*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence !== undefined) {
			if (marker !== undefined && marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
			continue;
		}
		if (marker !== undefined) {
			fence = marker;
			continue;
		}
		const words = spokenLine(line);
		if (words !== "") spoken.push(/[.!?:;,…。！？]["')\]]*$/.test(words) ? words : `${words}.`);
	}
	return spoken.join("\n");
}

/** One line's words. */
function spokenLine(line: string): string {
	// A rule, a table's line under its head.
	if (/^[\s>|:*_=-]*$/.test(line)) return "";
	let text = line
		.replace(/^\s*(?:>\s?)+/, "")
		.replace(/^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?/, "")
		.replace(/^\s*#{1,6}\s+/, "")
		.replace(/\s#+\s*$/, "");
	if (/^\s*\|.*\|\s*$/.test(text))
		text = text
			.trim()
			.slice(1, -1)
			.split("|")
			.map((cell) => cell.trim())
			.filter((cell) => cell !== "")
			.join(", ");
	// Code spans and escaped characters stay as written: taken out while the markers go, then put back.
	const code: string[] = [];
	return text
		.replace(/\0/g, "")
		.replace(/(`+)([^`]+)\1/g, (_, _ticks, words: string) => `\0${code.push(words.trim()) - 1}\0`)
		.replace(/\\([!-/:-@[-`{-~])/g, (_, escaped: string) => `\0${code.push(escaped) - 1}\0`)
		.replace(/!?\[([^[\]]*)\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)?(?:\s+"[^"]*")?\)/g, "$1")
		.replace(/!?\[([^[\]]+)\]\[[^[\]]*\]/g, "$1")
		.replace(/<?https?:\/\/(?:www\.)?([^\s/<>?#)]+)[^\s<>)]*>?/g, "$1")
		.replace(/<\/?[a-zA-Z][^<>]*>/g, "")
		.replace(/\*\*|~~/g, "")
		.replace(/(?<!\w)__(?=\S)|(?<=\S)__(?!\w)/g, "")
		.replace(/(?<![\w*])\*(?=\S)([^*\n]+)\*(?![\w*])/g, "$1")
		.replace(/(?<!\w)_(?=\S)([^_\n]+)_(?!\w)/g, "$1")
		.replace(/\0(\d+)\0/g, (_, at: string) => code[Number(at)] ?? "")
		.replace(/\s+/g, " ")
		.trim();
}

/** `text` in pieces of at most `max` characters, cut at a sentence or a word: browsers drop long utterances midway. */
export function speechPieces(text: string, max = 220): string[] {
	const pieces: string[] = [];
	for (const line of text.split("\n")) {
		let rest = line.trim();
		while (rest.length > max) {
			const head = rest.slice(0, max + 1);
			const sentence = Math.max(...[". ", "! ", "? ", "; "].map((end) => head.lastIndexOf(end) + 1));
			const word = head.lastIndexOf(" ");
			const cut = sentence > max / 3 ? sentence : word > 0 ? word : max;
			pieces.push(rest.slice(0, cut).trim());
			rest = rest.slice(cut).trim();
		}
		if (rest !== "") pieces.push(rest);
	}
	return pieces;
}

/** The reactions offered, in order. */
export const REACTIONS: readonly string[] = ["👍", "❤️", "🎉", "👀", "✅", "❓"];
const PIN = "📌";
const FOLLOW_UP = "🚩";

/** One message's marks in this browser. */
export type Mark = {
	readonly entry: number;
	readonly reactions: readonly string[];
	readonly pinned: boolean;
	readonly followUp: boolean;
};

/** The marks of message `entry`: none set by default. */
export function markOf(marks: readonly Mark[], entry: number): Mark {
	return marks.find((mark) => mark.entry === entry) ?? { entry, reactions: [], pinned: false, followUp: false };
}

/** `marks` with one mark of `entry` switched: a reaction, the pin or the follow up; a message left with none goes. */
export function toggled(
	marks: readonly Mark[],
	entry: number,
	what: "pinned" | "followUp" | { emoji: string },
): Mark[] {
	const before = markOf(marks, entry);
	const after: Mark =
		typeof what === "string"
			? { ...before, [what]: !before[what] }
			: {
					...before,
					reactions: before.reactions.includes(what.emoji)
						? before.reactions.filter((emoji) => emoji !== what.emoji)
						: [...before.reactions, what.emoji],
				};
	const others = marks.filter((mark) => mark.entry !== entry);
	return after.pinned || after.followUp || after.reactions.length > 0 ? [...others, after] : others;
}

/**
 * The rules that show `marks` under their rows in the pane of `conversation` (its `PANE_MARK` value): each sets the
 * text `actions.css` draws, so the transcript's DOM is never written. Stored reactions not offered are left out.
 */
export function marksCss(conversation: string, marks: readonly Mark[]): string {
	const pane = `${SELECTORS.pane}:has([${PANE_MARK}=${JSON.stringify(conversation)}])`;
	return marks
		.flatMap(({ entry, reactions, pinned, followUp }) => {
			const shown = [
				...REACTIONS.filter((emoji) => reactions.includes(emoji)),
				...(pinned ? [PIN] : []),
				...(followUp ? [FOLLOW_UP] : []),
			];
			if (!Number.isSafeInteger(entry) || shown.length === 0) return [];
			return [`${pane} [data-scroll-anchor="entry:${entry}"] { --btcjon-message-marks: "${shown.join(" ")}"; }`];
		})
		.join("\n");
}
