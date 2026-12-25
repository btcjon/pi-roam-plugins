// Pure rules shared by the server, the page and the tests: no Node imports.

/** Where the sites are served: `<SITES_PATH>/<slug>/`. */
export const SITES_PATH = "/x/btcjon-sites/s";

/** The environment variable naming the address people outside reach this Pi at, such as `https://pi.example.com`. */
export const ORIGIN_VARIABLE = "BTCJON_SITES_ORIGIN";

/** `given` as an origin sites are public at. `undefined` for nothing, no https address, or one only this machine opens. */
export function publicOrigin(given: string | undefined): string | undefined {
	const url = URL.parse(given?.trim() ?? "");
	if (url?.protocol !== "https:" || url.username !== "" || url.password !== "") return undefined;
	if (/^(?:localhost|127(?:\.\d+){3}|\[::1\])$|\.localhost$/.test(url.hostname)) return undefined;
	return url.origin;
}

/** The largest page a site takes, in characters. */
export const HTML_MAX = 500_000;

export const SLUG_PATTERN = "^[a-z0-9][a-z0-9-]{0,62}$";
const SLUG = new RegExp(SLUG_PATTERN);

export function isValidSlug(slug: string): boolean {
	return SLUG.test(slug);
}

/** A slug made from a title; empty when it has no letter or digit to use. */
export function slugOf(title: string): string {
	return title
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+/, "")
		.slice(0, 63)
		.replace(/-+$/, "");
}

/** A slug from `title` that isn't taken: `q4-plan`, then `q4-plan-2`; `shared` for a title with nothing to use. */
export function freeSlug(title: string, taken: (slug: string) => boolean): string {
	const base = slugOf(title) || "shared";
	for (let n = 1; ; n += 1) {
		const end = n === 1 ? "" : `-${n}`;
		const slug = base.slice(0, 63 - end.length).replace(/-+$/, "") + end;
		if (!taken(slug)) return slug;
	}
}

/** Whether a place by one of `names` is marked private (`Finance (Private)`): nothing in it is ever shared. */
export function isPrivatePlace(names: readonly string[]): boolean {
	return names.some((name) => /\(private\)/i.test(name));
}

/** A site's path on whatever address the Pi is open at. */
export function sitePath(slug: string): string {
	return `${SITES_PATH}/${slug}/`;
}

/** The address to share: on the public `origin` it opens for anyone; without one it is a path on this Pi. */
export function siteUrl(slug: string, origin: string | undefined): string {
	return `${origin ?? ""}${sitePath(slug)}`;
}

/**
 * The segments of a decoded path below a site's folder (`index.html` for a folder), `undefined` for one that could
 * leave it or names a hidden file (`.env`, `.git`).
 */
export function safeSegments(path: string): readonly string[] | undefined {
	if (/[\\\0]/.test(path) || path.startsWith("/")) return undefined;
	const parts = path.split("/");
	if (parts.at(-1) === "") parts[parts.length - 1] = "index.html";
	return parts.every((part) => part !== "" && !part.startsWith(".")) ? parts : undefined;
}

const MIME: Readonly<Record<string, string>> = {
	html: "text/html; charset=utf-8",
	htm: "text/html; charset=utf-8",
	css: "text/css; charset=utf-8",
	js: "text/javascript; charset=utf-8",
	mjs: "text/javascript; charset=utf-8",
	json: "application/json; charset=utf-8",
	txt: "text/plain; charset=utf-8",
	md: "text/markdown; charset=utf-8",
	xml: "application/xml; charset=utf-8",
	svg: "image/svg+xml",
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	avif: "image/avif",
	ico: "image/x-icon",
	woff: "font/woff",
	woff2: "font/woff2",
	pdf: "application/pdf",
	mp4: "video/mp4",
	webm: "video/webm",
	mp3: "audio/mpeg",
	wasm: "application/wasm",
};

export function mimeOf(name: string): string {
	const dot = name.lastIndexOf(".");
	const extension = dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
	return Object.hasOwn(MIME, extension) ? MIME[extension]! : "application/octet-stream";
}

/** What the leak guard found: its kind and line, never the text itself. */
export type SecretFinding = { readonly kind: string; readonly line: number };

/** Opaque key text: long enough, with a digit, so `sk-loading-indicator` in a stylesheet is no key. */
const KEY = "(?=[\\w-]*\\d)[\\w-]{16,}";

const SECRETS: readonly (readonly [kind: string, pattern: RegExp])[] = [
	["private key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g],
	["sk- API key", new RegExp(`(?<![\\w-])sk-${KEY}`, "g")],
	["Stripe key", /(?<![\w-])[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g],
	["GitHub token", /(?<![\w-])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,})/g],
	["GitLab token", /(?<![\w-])glpat-[\w-]{16,}/g],
	["npm token", /(?<![\w-])npm_[A-Za-z0-9]{30,}/g],
	["Slack token", /(?<![\w-])xox[abeoprs]-[\w-]{10,}/g],
	["AWS access key", /(?<![\w+/-])(?:AKIA|ASIA)[A-Z0-9]{16}(?![\w+/])/g],
	["Google API key", /(?<![\w+/-])AIza[\w-]{35}/g],
	["Bearer token", /\bBearer\s+(?=[\w.~+/-]*\d)[\w.~+/-]{16,}/gi],
	["JSON web token", /(?<![\w-])eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g],
	// A line of a `.env` file whose name says it is secret, with a value that is no reference or placeholder.
	[
		".env secret",
		/^[ \t]*(?:export[ \t]+)?(?:[A-Z0-9]+_)*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|ACCESS_KEY|DATABASE_URL)(?:_[A-Z0-9]+)*[ \t]*=[ \t]*["']?[^\s"'<$]{8,}/gm,
	],
];

/** Every likely secret in `content`, in line order. */
export function scanForSecrets(content: string): SecretFinding[] {
	const found: SecretFinding[] = [];
	for (const [kind, pattern] of SECRETS) {
		for (const { index } of content.matchAll(pattern)) {
			found.push({ kind, line: content.slice(0, index).split("\n").length });
		}
	}
	return found.sort((a, b) => a.line - b.line);
}

/** Whether a file of this type can hold readable secrets: all but pictures, fonts, sound, video and compiled code. */
export function isScanned(mime: string): boolean {
	return mime === "image/svg+xml" || !/^(?:image|font|audio|video)\/|^application\/wasm$/.test(mime);
}

/** Findings in words: `GitHub token on line 3`, at most five of them. */
export function describeFindings(findings: readonly SecretFinding[]): string {
	return findings
		.slice(0, 5)
		.map(({ kind, line }) => `${kind} on line ${line}`)
		.join(", ");
}
