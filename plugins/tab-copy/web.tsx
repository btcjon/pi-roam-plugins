// Right-click a pane tab: copy its ID, path, link or title. The layout draws a tab's own menu (Close, Close others…)
// and has no place in it for more items, so this one takes the right click and hands it back for "Close options…".
// The page's DOM is read, never written.

import { defineFacet, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { createPortal, Menu, pageHold, usePopup, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type Copyable, copyables, isShared, thingOf } from "./target.ts";
import "./tab-copy.css";

export default defineFacet((_host, self) => {
	pageHold(self, TabCopy);
});

type Point = { readonly x: number; readonly y: number };
type Opened = { readonly tab: HTMLElement; readonly at: Point; readonly items: readonly Copyable[] };
type Told = { readonly at: Point; readonly ok: boolean; readonly serial: number; readonly text?: string };

/** Asks btcjon-sites to publish a thing and copy its address (its `share.tsx` hears it and says how it went). */
const SHARE_EVENT = "btcjon-sites:share";

function TabCopy() {
	const popup = usePopup();
	const [opened, setOpened] = useState<Opened>();
	const [told, setTold] = useState<Told>();
	/** Events handed back to the tab's own menu, and the tab waiting for one until this menu is gone. */
	const native = useRef(new WeakSet<Event>());
	const handBack = useRef<Opened>(undefined);

	const onContextMenu = useEffectEvent((event: MouseEvent) => {
		if (native.current.has(event) || !(event.target instanceof Element)) return;
		// A long press keeps the tab's own menu, which times it itself.
		if (event instanceof PointerEvent && event.pointerType === "touch") return;
		const tab = event.target.closest<HTMLElement>("[data-pane-tab]");
		if (tab === null) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		const box = tab.getBoundingClientRect();
		// The keyboard's menu key may name no point.
		const at =
			event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : { x: box.left, y: box.bottom };
		handBack.current = undefined;
		setOpened({ tab, at, items: itemsOf(tab) });
		popup.onOpenChange(true);
	});
	useEffect(() => {
		const listener = (event: MouseEvent) => onContextMenu(event);
		document.addEventListener("contextmenu", listener, true);
		return () => document.removeEventListener("contextmenu", listener, true);
	}, []);

	const { open, onOpenChange } = popup;
	useEffect(() => {
		if (!open) return undefined;
		const close = () => onOpenChange(false);
		// A wheel, not a scroll: a reply still being written scrolls its transcript by itself.
		window.addEventListener("wheel", close, { capture: true, passive: true });
		window.addEventListener("resize", close);
		window.addEventListener("blur", close);
		return () => {
			window.removeEventListener("wheel", close, true);
			window.removeEventListener("resize", close);
			window.removeEventListener("blur", close);
		};
	}, [open, onOpenChange]);

	useEffect(() => {
		if (told === undefined) return undefined;
		const timer = setTimeout(() => setTold(undefined), 1200);
		return () => clearTimeout(timer);
	}, [told]);

	async function copy(value: string, at: Point) {
		const ok = await copied(value);
		setTold((before) => ({ at, ok, serial: (before?.serial ?? 0) + 1 }));
	}

	function closed() {
		const back = handBack.current;
		handBack.current = undefined;
		if (back === undefined) return;
		// After the focus went back to the page, which would close the tab's menu again.
		requestAnimationFrame(() => {
			if (!back.tab.isConnected) return;
			const event = new MouseEvent("contextmenu", {
				bubbles: true,
				button: 2,
				cancelable: true,
				clientX: back.at.x,
				clientY: back.at.y,
				view: window,
			});
			native.current.add(event);
			back.tab.dispatchEvent(event);
		});
	}

	return (
		<>
			{opened && (
				<Menu.Root modal={false} onOpenChangeComplete={(now) => !now && closed()} popup={popup}>
					<Menu.Portal>
						<Menu.Positioner align="start" anchor={anchorAt(opened.at)} side="bottom" sideOffset={2}>
							<Menu.Popup aria-label="Copy from this tab" data-btcjon-tab-copy="">
								{opened.items.map(({ label, value }) => (
									<Menu.Item key={label} onClick={() => void copy(value, opened.at)} title={value}>
										<span data-label="">{label}</span>
										<span aria-hidden="true" data-value="">
											{value}
										</span>
									</Menu.Item>
								))}
								<Menu.Separator />
								<ShareItem at={opened.at} tab={opened.tab} tell={setTold} />
								<Menu.Item
									onClick={() => {
										handBack.current = opened;
									}}
								>
									Close options…
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			)}
			{told &&
				createPortal(
					<output
						data-failed={told.ok ? undefined : ""}
						data-btcjon-tab-copied=""
						key={told.serial}
						style={{ left: Math.min(told.at.x, window.innerWidth - 110), top: told.at.y + 12 }}
					>
						{told.text ?? (told.ok ? "✓ Copied" : "Couldn’t copy")}
					</output>,
					document.body,
				)}
		</>
	);
}

/** For a widget's or document's tab; dimmed while the tab's kind is asked, gone when it is another. */
function ShareItem({
	tab,
	at,
	tell,
}: {
	readonly tab: HTMLElement;
	readonly at: Point;
	readonly tell: (told: Told) => void;
}) {
	const what = thingOf({
		pane: tab.dataset.paneTab ?? "",
		session: tab.closest<HTMLElement>("[data-coding-session]")?.dataset.codingSession,
	});
	// Read back from what the coding app wrote: its pane's thing and its session's id.
	const names = useTargetNames(
		what === undefined ? {} : { things: [what.thing as ThingId], at: what.workspace as WorkspaceId },
	);
	if (what === undefined) return null;
	const kind = names.things.get(what.thing as ThingId)?.kind;
	if (kind === undefined ? !names.loading : !isShared(kind)) return null;
	return (
		<>
			<Menu.Item
				disabled={kind === undefined}
				onClick={() => {
					const event = new CustomEvent(SHARE_EVENT, { cancelable: true, detail: what });
					// Nobody took it: Sites is off.
					if (window.dispatchEvent(event)) tell({ at, ok: false, serial: Date.now(), text: "Sites is off" });
				}}
			>
				Publish to Sites
			</Menu.Item>
			<Menu.Separator />
		</>
	);
}

function itemsOf(tab: HTMLElement): readonly Copyable[] {
	const area = tab.closest<HTMLElement>("[data-coding-area]");
	return copyables({
		pane: tab.dataset.paneTab ?? "",
		title: tab.querySelector("[data-pane-title]")?.textContent?.trim() ?? "",
		session: tab.closest<HTMLElement>("[data-coding-session]")?.dataset.codingSession,
		focused: area?.dataset.codingArea,
		href: location.href,
	});
}

function anchorAt({ x, y }: Point) {
	return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
}

/** Whether `text` is in the clipboard now. A page on plain http has no `navigator.clipboard`. */
async function copied(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		const field = document.createElement("textarea");
		field.value = text;
		field.style.cssText = "position:fixed;top:0;opacity:0";
		const focused = document.activeElement;
		document.body.append(field);
		field.select();
		const ok = document.execCommand("copy");
		field.remove();
		if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
		return ok;
	}
}
