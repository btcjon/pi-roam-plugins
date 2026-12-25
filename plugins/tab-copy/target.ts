// What a tab offers to copy, from its pane id, its session and the page's address. Pure.
//
// A session's panes are `transcript`, `thing:<id>` and `side:<part>[/<piece…>]` (the coding app's `area-grid.ts`), and
// its address names the focused one after `/-/` as `~thing/<id>` or `~side/<part>/<piece…>` (`app-route.ts`).

export type TabAt = {
	readonly pane: string;
	readonly title: string;
	/** The session whose area holds the tab, and that area's focused pane; none for another app's tabs. */
	readonly session: string | undefined;
	readonly focused: string | undefined;
	readonly href: string;
};

export type Copyable = { readonly label: string; readonly value: string };

/** The thing of a session's tab, for btcjon-sites to share; none for a chat, a file or another app's tab. */
export function thingOf({ pane, session }: Pick<TabAt, "pane" | "session">) {
	if (session === undefined || !pane.startsWith("thing:")) return undefined;
	return { thing: pane.slice("thing:".length), workspace: session };
}

/** The kinds btcjon-sites shares: HTML widgets and Markdown documents. */
export function isShared(kind: string): boolean {
	return kind === "pi.html-widgets.widget" || kind === "pi.markdown-documents.document";
}

export function copyables(tab: TabAt): readonly Copyable[] {
	const link = linkOf(tab);
	const file = fileOf(tab.pane);
	return [
		idOf(tab),
		file === undefined
			? { label: "Copy path", value: link.pathname + link.search }
			: { label: "Copy file path", value: file },
		{ label: "Copy link", value: link.href },
		{ label: "Copy title", value: tab.title },
	].filter(({ value }) => value !== "");
}

function idOf({ pane, session }: TabAt): Copyable {
	if (pane === "transcript" && session !== undefined) return { label: "Copy session ID", value: session };
	if (pane.startsWith("thing:")) return { label: "Copy ID", value: pane.slice("thing:".length) };
	const subagent = segmentsOf(pane, "side:pi.subagents.pane/")?.[0];
	if (subagent) return { label: "Copy subagent ID", value: subagent };
	return { label: "Copy pane ID", value: pane };
}

/** The full path of an open file's tab (`side:pi.files.file/<machine>/<path…>`). */
function fileOf(pane: string): string | undefined {
	const [, ...names] = segmentsOf(pane, "side:pi.files.file/") ?? [];
	if (names.length === 0) return undefined;
	// The files plugin escapes `%` and `\` in a name once more (`pathSegments`).
	const path = names.join("/").replace(/%25|%5C/g, (code) => (code === "%25" ? "%" : "\\"));
	return /^[A-Za-z]:/.test(path) ? path : `/${path}`;
}

function segmentsOf(pane: string, prefix: string): string[] | undefined {
	return pane.startsWith(prefix) ? pane.slice(prefix.length).split("/").map(decodeURIComponent) : undefined;
}

/** The address that opens the tab. The focused view's is the page's own, which also says where in the view it is. */
function linkOf({ pane, session, focused, href }: TabAt): URL {
	const url = new URL(href);
	url.searchParams.delete("modal");
	url.hash = "";
	if (session === undefined) return url;
	const [base = "", piece] = url.pathname.split("/-/");
	const here = base.endsWith(`/${session}`);
	if (here && pane === focused && pane !== "transcript" && piece !== undefined) return url;
	// While the page is on its way from one session to the next, the address isn't this session's yet.
	const root = here ? base : `/at/w/${session}`;
	const view = pieceOf(pane);
	url.pathname = view === undefined ? root : `${root}/-/${view}`;
	if (!here) url.search = "?app=pi.coding.app";
	return url;
}

function pieceOf(pane: string): string | undefined {
	const [, kind, rest] = /^(thing|side):(.+)$/.exec(pane) ?? [];
	return kind === undefined ? undefined : `~${kind}/${rest}`;
}
