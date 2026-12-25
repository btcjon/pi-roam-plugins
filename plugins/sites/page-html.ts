// The pages a shared widget or document becomes. Pure, no run-time imports: `Marked` is handed in, so the tests run
// without Pi Roam.
import type { Marked } from "@earendil-works/pi-roam/v1/server";
import { slugOf } from "./helpers.ts";

/**
 * `pi` for a widget on its own: its state starts empty and lives in the visitor's page, they are alone in it, and there
 * is no agent to send to. The widget's saved state is never part of the page.
 */
const WIDGET_PI = `<script>(() => {
	let value = {};
	const watchers = new Set();
	const call = (watcher) => { try { watcher(value, { pending: 0 }); } catch (error) { console.error(error); } };
	const state = Object.freeze({
		get value() { return value; },
		pending: 0,
		get: async () => value,
		watch: (watcher) => { watchers.add(watcher); call(watcher); return () => { watchers.delete(watcher); }; },
		change: async (change) => { const draft = structuredClone(value); change(draft); value = draft; for (const watcher of [...watchers]) call(watcher); },
	});
	const me = { frame: "shared", name: "You", person: undefined, me: true, since: Date.now(), visible: true, value: null };
	const seers = new Set();
	const presence = Object.freeze({
		people: [me],
		me,
		watch: (watcher) => { seers.add(watcher); watcher([me]); return () => { seers.delete(watcher); }; },
		set: (shown) => { me.value = shown === undefined ? null : shown; for (const watcher of [...seers]) watcher([me]); },
	});
	const send = async () => { throw new Error("Sending to the agent works in Pi only, not on a shared page."); };
	Object.defineProperty(globalThis, "pi", { value: Object.freeze({ send, state, presence }) });
})();</script>`;

/** A widget's HTML as a page of its own: unchanged, but for a stand-in `pi` where its script may use one. */
export function widgetPage(html: string): string {
	if (!/\bpi\b/.test(html)) return html;
	// After a leading doctype (before it, the page would be in quirks mode), as Pi's own frame does.
	const at = /^(?:\s|<!--[\s\S]*?-->)*<!doctype\s+html\b[^>]*>/i.exec(html)?.[0].length ?? 0;
	return `${html.slice(0, at)}${WIDGET_PI}${html.slice(at)}`;
}

export function escapeHtml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

/** `href` as a whole address of one of `protocols`; `undefined` for anything else (`javascript:`, a path in the Pi). */
function outside(href: string, protocols: readonly string[]): string | undefined {
	const url = URL.parse(href);
	return url !== null && protocols.includes(url.protocol) ? url.href : undefined;
}

/** A Markdown document as a page: raw HTML in it shows as text, and nothing in it runs. */
export function markdownPage(Reader: typeof Marked, title: string, markdown: string): string {
	const marked = new Reader({
		gfm: true,
		renderer: {
			html: ({ text }) => escapeHtml(text),
			heading({ tokens, depth, text }) {
				return `<h${depth} id="${slugOf(text)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
			},
			link({ href, tokens }) {
				const text = this.parser.parseInline(tokens);
				if (href.startsWith("#")) return `<a href="#${slugOf(href.slice(1))}">${text}</a>`;
				const to = outside(href, ["https:", "http:", "mailto:"]);
				return to === undefined
					? text
					: `<a href="${escapeHtml(to)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
			},
			image({ href, text }) {
				const from = outside(href, ["https:", "data:"]);
				return from === undefined ? escapeHtml(text) : `<img src="${escapeHtml(from)}" alt="${escapeHtml(text)}">`;
			},
		},
	});
	const first = marked.lexer(markdown).find(({ type }) => type !== "space");
	const titled = first?.type === "heading" && first.depth === 1;
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${DOCUMENT_CSS}</style>
</head>
<body>
<main>
${titled ? "" : `<h1>${escapeHtml(title)}</h1>\n`}${marked.parse(markdown, { async: false })}</main>
</body>
</html>
`;
}

/** The colours are `btcjon-theme`'s dark ones: a shared page has none of the Pi's stylesheets. */
const DOCUMENT_CSS = `
:root {
	color-scheme: dark;
	--canvas: oklch(17.5% 0.008 265);
	--surface: oklch(20% 0.009 265);
	--sunken: oklch(14.5% 0.007 265);
	--edge: oklch(96% 0.005 265 / 0.12);
	--text: oklch(93% 0.005 265);
	--muted: oklch(72% 0.012 265);
	--accent: oklch(78% 0.085 215);
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--canvas); color: var(--text); font: 16px/1.65 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; overflow-wrap: break-word; }
main { max-width: 46rem; margin: 0 auto; padding: clamp(2rem, 7vw, 5rem) 1.25rem; }
h1, h2, h3, h4, h5, h6 { margin: 2em 0 0.6em; line-height: 1.25; letter-spacing: -0.015em; text-wrap: balance; }
h1 { font-size: 2rem; }
h2 { font-size: 1.4rem; }
h3 { font-size: 1.15rem; }
h4, h5, h6 { font-size: 1rem; }
main > :first-child { margin-top: 0; }
p, ul, ol, blockquote, pre, table { margin: 0 0 1.1em; }
ul, ol { padding-inline-start: 1.5em; }
li + li { margin-top: 0.25em; }
li:has(> input[type="checkbox"]) { list-style: none; }
a { color: var(--accent); text-underline-offset: 0.18em; }
::selection { background: oklch(74% 0.085 215 / 0.28); }
code { padding: 0.15em 0.4em; border-radius: 0.375rem; background: var(--surface); font: 0.875em/1.6 ui-monospace, "SF Mono", Menlo, monospace; }
pre { padding: 1rem; overflow-x: auto; border: 1px solid var(--edge); border-radius: 0.625rem; background: var(--sunken); }
pre code { padding: 0; background: none; }
blockquote { padding: 0.75rem 1rem; border-radius: 0.625rem; background: var(--surface); color: var(--muted); }
blockquote > :last-child { margin-bottom: 0; }
table { display: block; overflow-x: auto; border-collapse: collapse; font-size: 0.9375rem; font-variant-numeric: tabular-nums; }
th, td { padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--edge); text-align: start; }
th { color: var(--muted); font-weight: 600; }
img { max-width: 100%; height: auto; border-radius: 0.625rem; }
hr { margin: 2.5em 0; border: 0; border-top: 1px solid var(--edge); }
`;
