// The text selected in a reply of one pane, read from the browser's selection. The transcript's DOM is never touched:
// the kept highlight is a CSS highlight. Pane scoping and answer selectors follow rolandk.quote (MIT).

const ANSWER = "[data-transcript] [data-transcript-answer] [data-transcript-markdown]";
const HIGHLIGHT = "btcjon-selection-bar";
/** On the bar's root: events in it are its own. */
export const BAR = "[data-btcjon-selection-bar]";

export type Selected = { readonly text: string; readonly range: Range };

/** What is selected in a reply under `scope`, within that one reply. */
function selectedIn(scope: Element): Selected | undefined {
	const selection = document.getSelection();
	if (selection === null || selection.rangeCount !== 1 || selection.isCollapsed) return undefined;
	const range = selection.getRangeAt(0).cloneRange();
	const start = range.startContainer;
	const body = (start instanceof Element ? start : start.parentElement)?.closest(ANSWER);
	if (!body || body.closest("[data-attach-drop]") !== scope) return undefined;
	const text = selection
		.toString()
		.replace(/\u00a0/g, " ")
		.trim();
	if (text === "") return undefined;
	if (!body.contains(range.endContainer)) {
		// A triple click on the last paragraph ends in the next element: the same words, cut at the reply's end.
		range.setEnd(body, body.childNodes.length);
		if (bare(range.toString()) !== bare(text)) return undefined;
	}
	return { text, range };
}

function bare(text: string): string {
	return text.replace(/\s+/g, "");
}

/** Whether two selections are the same words in the same place. */
export function sameSelection(a: Selected, b: Selected): boolean {
	return (
		a.text === b.text &&
		a.range.startContainer === b.range.startContainer &&
		a.range.startOffset === b.range.startOffset
	);
}

/**
 * Tells `changed` what is selected in `scope` once a mouse selection ends, and shortly after one by keyboard or touch
 * handles settles; `undefined` for none. While the person is in the bar it says nothing: its field takes the selection.
 */
export function watchSelection(scope: Element, changed: (selected: Selected | undefined) => void): () => void {
	const controller = new AbortController();
	const options = { signal: controller.signal, capture: true };
	let down = false;
	let inBar = false;
	let timer: number | undefined;
	const read = (wait: number) => {
		clearTimeout(timer);
		timer = window.setTimeout(() => {
			if (!down && !inBar && !document.activeElement?.closest(BAR)) changed(selectedIn(scope));
		}, wait);
	};
	document.addEventListener(
		"pointerdown",
		(event) => {
			inBar = event.target instanceof Element && event.target.closest(BAR) !== null;
			down = !inBar;
		},
		options,
	);
	const up = () => {
		if (!down) return;
		down = false;
		// After the click, which drops a selection it was pressed on.
		read(0);
	};
	document.addEventListener("pointerup", up, options);
	document.addEventListener("pointercancel", up, options);
	document.addEventListener(
		"selectionchange",
		(event) => {
			// A field's own caret reports here too.
			if (event.target === document) read(200);
		},
		options,
	);
	return () => {
		controller.abort();
		clearTimeout(timer);
	};
}

/** Drops the browser's selection (not one the person made meanwhile in a field). */
export function clearSelection(): void {
	if (document.activeElement?.closest("input, textarea, [contenteditable]") == null)
		document.getSelection()?.removeAllRanges();
}

/** Keeps `range` painted while the bar's field has the browser's own selection. */
export function keepPainted(range: Range): (() => void) | undefined {
	if (!CSS.highlights) return undefined;
	const mark = new Highlight(range);
	CSS.highlights.set(HIGHLIGHT, mark);
	return () => {
		if (CSS.highlights.get(HIGHLIGHT) === mark) CSS.highlights.delete(HIGHLIGHT);
	};
}
