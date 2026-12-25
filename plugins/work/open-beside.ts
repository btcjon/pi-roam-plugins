// A plain press on the Work board's link in the coding sidebar opens the board beside the chat while
// a session shows. Pi Roam lets a plugin open a side part, but not say how a thing's own row opens, so the press is
// taken between React's handlers (on the page's root) and the page's link listener (on the document, which leaves a
// prevented click alone). Every other press, and any press with no session to open in, stays the link's own.

import type { ThingId } from "@earendil-works/pi-roam/v1";

/** Opens `board` in one session's area. */
export type OpenBeside = (board: ThingId) => void;

/** The areas of the sessions shown, the newest last. */
const areas: OpenBeside[] = [];

/** Offers a session's area to open the board in while it shows. Answers its end. */
export function offerBeside(open: OpenBeside): () => void {
	areas.push(open);
	return () => {
		areas.splice(areas.indexOf(open), 1);
	};
}

/**
 * Opens `board` (`undefined`: not known, or not the reader's) beside the chat for a click on one of its links. A phone's
 * links are in the sidebar drawer, which `closeDrawer` closes first.
 */
export function takeWorkPress(event: MouseEvent, board: ThingId | undefined, closeDrawer: () => void): void {
	const open = areas.at(-1);
	if (open === undefined || board === undefined) return;
	if (!event.cancelable || event.defaultPrevented || event.button !== 0) return;
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	const link = (event.target as Element).closest<HTMLElement>("a[data-coding-thing]");
	if (link?.dataset.codingThing !== board) return;
	event.preventDefault();
	if (link.closest("[data-coding-drawer]") !== null) closeDrawer();
	open(board);
}

/** Within this many pixels of its end the chat follows its end by itself (the transcript's own measure). */
const AT_END = 4;

/**
 * Keeps `chat` (the transcript's scroller) on the row it is read at while its pane splits: the layout moves its element
 * beside the first side view, and a moved scroller starts at its top again.
 */
export function keepReading(chat: HTMLElement | null): void {
	if (chat === null || chat.scrollHeight - chat.clientHeight - chat.scrollTop <= AT_END) return;
	const below = (y: number) => y - chat.getBoundingClientRect().top;
	const row = [...chat.querySelectorAll<HTMLElement>("[data-scroll-anchor]")].find(
		(each) => below(each.getBoundingClientRect().bottom) > 0,
	);
	if (row === undefined) return;
	const top = below(row.getBoundingClientRect().top);
	// The split is drawn by the next frame.
	requestAnimationFrame(() => {
		if (row.isConnected) chat.scrollTop += below(row.getBoundingClientRect().top) - top;
	});
}
