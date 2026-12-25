// "Publish to Sites" on the page: one hold does the sharing and says how it went, and everything that offers it (⌘K,
// the tabs' ⋯, btcjon-tab-copy's right click) asks it by a DOM event, so no plugin needs another's code.

import { PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	type Command,
	createPortal,
	PublicIcon,
	useAction,
	useCommand,
	useMessages,
	useTargetNames,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useEffectEvent, useState } from "react";
import { type SitesId, SitesKind } from "./contract.ts";
import { sitePath } from "./helpers.ts";
import { messages } from "./messages.ts";
import { sitesPlugin } from "./plugin.ts";
import styles from "./sites.module.css";

/** Asks for a share; whoever handles it calls `preventDefault`. btcjon-tab-copy writes the same name. */
const SHARE_EVENT = "btcjon-sites:share";

type Shared = { readonly thing: ThingId; readonly workspace: WorkspaceId };

export const ShareArtifact: Command = {
	id: sitesPlugin.id("share-artifact"),
	title: messages.message("shareCurrent"),
	searchTerms: [messages.message("shareTerm")],
	icon: PublicIcon,
};

export function askShare(what: Shared): void {
	window.dispatchEvent(new CustomEvent(SHARE_EVENT, { cancelable: true, detail: what }));
}

/** The thing a pane shows in the session around `element`; none for a chat, a file or another app's pane. */
export function thingAt(pane: string | undefined, element: Element | null): Shared | undefined {
	const session = element?.closest<HTMLElement>("[data-coding-session]")?.dataset.codingSession;
	if (session === undefined || pane?.startsWith("thing:") !== true) return undefined;
	// Read back from what the coding app wrote: its pane ids and its session's id.
	return { thing: pane.slice("thing:".length) as ThingId, workspace: session as WorkspaceId };
}

/** Whether `what` can be shared; `undefined` while that is being asked. */
export function useShareable(what: Shared | undefined): boolean | undefined {
	const names = useTargetNames(what === undefined ? {} : { things: [what.thing], at: what.workspace });
	if (what === undefined) return false;
	const kind = names.things.get(what.thing)?.kind;
	if (kind === undefined) return names.loading ? undefined : false;
	return kind === WidgetKind.name || kind === DocumentKind.name;
}

/** The session's focused thing, else the one thing in sight beside the chat. */
function artifactInSight(): Shared | undefined {
	const area = document.querySelector<HTMLElement>("[data-coding-area]");
	const focused = thingAt(area?.dataset.codingArea, area);
	if (focused !== undefined || area === null) return focused;
	const shown = [...area.querySelectorAll<HTMLElement>('[data-pane-tab^="thing:"]')].filter((tab) =>
		tab.matches('[data-active], [aria-selected="true"], :has([aria-selected="true"])'),
	);
	return shown.length === 1 ? thingAt(shown[0]!.dataset.paneTab, area) : undefined;
}

type Told =
	| { readonly kind: "busy" }
	| { readonly kind: "failed"; readonly text: string }
	| {
			readonly kind: "done";
			readonly url: string;
			readonly slug: string;
			readonly open: boolean;
			readonly copied: boolean;
	  };

export function ShareHold() {
	const { t } = useMessages(messages);
	const route = useRoute();
	const list = useThings(PI_WORKSPACE, { kind: SitesKind });
	// A row of this kind: its id is one of its.
	const sites = list.kind === "ready" ? (list.rows[0]?.thing as SitesId | undefined) : undefined;
	const hold = useThing(SitesKind, PI_WORKSPACE, sites, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const [told, setTold] = useState<Told>();

	const share = async (what: Shared | undefined) => {
		const write = held?.can.write;
		if (what === undefined || write === undefined) {
			setTold({ kind: "failed", text: t(what === undefined ? "noArtifact" : "noSites") });
			return;
		}
		if (action.pending) return;
		setTold({ kind: "busy" });
		const saving = action.run((ctx) => write.shareThing(what, ctx));
		// Asked for within the click: a browser takes no text from a page once the click is long over.
		const copying = copyLater(
			saving.then((result) => {
				if (result.kind !== "done") throw new Error("not shared");
				return new URL(result.value.url, location.origin).href;
			}),
		);
		const result = await saving;
		if (result.kind === "done") {
			const { slug, status } = result.value;
			const url = new URL(result.value.url, location.origin).href;
			setTold({ kind: "done", url, slug, open: status === "published", copied: await copying });
		} else {
			setTold(result.kind === "failed" ? { kind: "failed", text: result.error } : undefined);
		}
	};

	useCommand(ShareArtifact, () => {
		void share(
			route.kind === "target" && route.target.kind === "thing"
				? { thing: route.target.thing, workspace: route.target.workspace }
				: artifactInSight(),
		);
	});

	const onAsked = useEffectEvent((event: Event) => {
		event.preventDefault();
		void share((event as CustomEvent<Shared>).detail);
	});
	useEffect(() => {
		const listener = (event: Event) => onAsked(event);
		window.addEventListener(SHARE_EVENT, listener);
		return () => window.removeEventListener(SHARE_EVENT, listener);
	}, []);

	useEffect(() => {
		if (told === undefined || told.kind === "busy") return undefined;
		const timer = setTimeout(() => setTold(undefined), 8000);
		return () => clearTimeout(timer);
	}, [told]);

	return createPortal(
		<div aria-live="polite" className={styles.toasts} role="status">
			{told === undefined ? null : (
				<div className={styles.toast} data-tone={told.kind}>
					{told.kind === "busy" ? t("sharing") : null}
					{told.kind === "failed" ? told.text : null}
					{told.kind === "done" ? (
						<>
							<span>
								✓{" "}
								{t(
									told.open
										? told.copied
											? "shared"
											: "sharedNotCopied"
										: told.copied
											? "saved"
											: "savedNotCopied",
								)}
							</span>
							{told.copied ? null : (
								<button
									className={styles.toastAction}
									onClick={() =>
										void copyLater(Promise.resolve(told.url)).then((copied) => setTold({ ...told, copied }))
									}
									type="button"
								>
									{t("copyUrl")}
								</button>
							)}
							<a className={styles.toastAction} href={sitePath(told.slug)} rel="noreferrer" target="_blank">
								{t("openSite")}
							</a>
						</>
					) : null}
				</div>
			)}
		</div>,
		document.body,
	);
}

/** Puts `text` in the clipboard once it is there; answers whether it is in. */
async function copyLater(text: Promise<string>): Promise<boolean> {
	try {
		const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
		// Where nothing takes it (a page on plain http), its failure is still this function's.
		blob.catch(() => undefined);
		await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
		return true;
	} catch {
		return false;
	}
}
