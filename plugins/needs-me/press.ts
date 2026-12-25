// Presses that settle a request at once count only on what the finger meant. A card can move under it: another one grows,
// an answer comes in, the chat scrolls on.

import { useCallback, useEffect, useState } from "react";

/** How long a button must have been still before a press on it counts. */
const STILL_MS = 400;
/** How often places are looked at between presses. Each press looks again itself, so a move is never missed, only dated late. */
const LOOK_MS = 100;
/** A scroll this soon after the reader's wheel, finger or key is their own. */
const OWN_SCROLL_MS = 250;

type Place = { readonly at: readonly number[]; readonly scrolled: number; readonly moved: number };

function scrolledBy(element: Element) {
	let sum = 0;
	for (let each = element.parentElement; each !== null; each = each.parentElement) sum += each.scrollTop;
	return sum;
}

/**
 * Stops a click on a `selector` button in `root`, before the page's own handlers, unless the press began on that same
 * button and the button had been still for `STILL_MS` when it did and hasn't moved since. A click without a pointer (the
 * keyboard's, a screen reader's) goes to a button, not to a place, and counts. Gives back what ends it.
 */
export function guardPresses(root: HTMLElement, selector: string, onStopped: () => void): () => void {
	const places = new Map<Element, Place>();
	let ownScroll = Number.NEGATIVE_INFINITY;
	/** The press under way: on one of the buttons, or on anything else. */
	let down: { readonly button: Element | undefined; readonly at: number } | undefined;

	const look = () => {
		const now = performance.now();
		const buttons = new Set(root.querySelectorAll(selector));
		for (const gone of places.keys()) if (!buttons.has(gone)) places.delete(gone);
		for (const button of buttons) {
			const { left, top, width, height } = button.getBoundingClientRect();
			const at = [left, top, width, height];
			const before = places.get(button);
			if (before?.at.every((side, n) => Math.abs(side - at[n]!) < 1)) continue;
			const scrolled = scrolledBy(button);
			const own =
				before !== undefined &&
				now - ownScroll < OWN_SCROLL_MS &&
				[left, top + scrolled, width, height].every(
					(side, n) => Math.abs(side - before.at[n]! - (n === 1 ? before.scrolled : 0)) < 1,
				);
			places.set(button, { at, scrolled, moved: own ? before.moved : now });
		}
	};
	const buttonAt = ({ target }: Event) => {
		const button = target instanceof Element ? target.closest(selector) : null;
		return button !== null && root.contains(button) ? button : undefined;
	};
	const press = (event: Event) => {
		look();
		down = { button: buttonAt(event), at: performance.now() };
	};
	const click = (event: MouseEvent) => {
		const button = buttonAt(event);
		const from = down;
		down = undefined;
		if (button === undefined || (from === undefined && event.detail === 0)) return;
		look();
		const moved = places.get(button)?.moved;
		if (from?.button === button && moved !== undefined && from.at - moved >= STILL_MS) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		onStopped();
	};
	const key = () => {
		down = undefined;
		ownScroll = performance.now();
	};
	const scroll = () => {
		ownScroll = performance.now();
	};

	const ending = new AbortController();
	const { signal } = ending;
	const page = root.ownerDocument;
	page.addEventListener("pointerdown", press, { capture: true, signal });
	page.addEventListener("keydown", key, { capture: true, signal });
	for (const type of ["wheel", "touchmove"])
		page.addEventListener(type, scroll, { capture: true, passive: true, signal });
	root.addEventListener("click", click, { capture: true, signal });
	const timer = setInterval(() => {
		if (!page.hidden) look();
	}, LOOK_MS);
	look();
	return () => {
		ending.abort();
		clearInterval(timer);
	};
}

/**
 * `guardPresses` on the element given to `guard`, none for no `selector`. `stopped` for a while after a press that didn't
 * count, there or, with `stop`, for the form's own reasons.
 */
export function useSteadyPress(selector: string | undefined) {
	const [root, guard] = useState<HTMLElement | null>(null);
	const [stopped, setStopped] = useState(0);
	const stop = useCallback(() => setStopped((n) => n + 1), []);
	useEffect(() => {
		if (root !== null && selector !== undefined) return guardPresses(root, selector, stop);
	}, [root, selector, stop]);
	useEffect(() => {
		if (stopped === 0) return;
		const timer = setTimeout(() => setStopped(0), 4000);
		return () => clearTimeout(timer);
	}, [stopped]);
	return { guard, stop, stopped: stopped > 0 };
}
