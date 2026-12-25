// What the feed works out from the Inbox's rows, apart from the page. Types only from Pi Roam, so plain node tests it.

import type { RequestId, RequestView } from "@earendil-works/pi-roam/v1";

/** How many rows a tab starts with, and how many "Show more" adds. */
export const PAGE_SIZE = 25;
/** The most rows the Inbox gives in one read. */
const READ_MAX = 100;

export type Rows = { readonly rows: readonly RequestView[]; readonly more: boolean };
type ReadPage = (cursor: { limit: number; after?: RequestId }) => Promise<{
	readonly rows: readonly RequestView[];
	readonly next?: RequestId | undefined;
}>;

/** The first `wanted` rows, in as many reads as that takes. */
export async function readRows(read: ReadPage, wanted: number): Promise<Rows> {
	const rows: RequestView[] = [];
	let after: RequestId | undefined;
	do {
		const page = await read({
			limit: Math.min(READ_MAX, wanted - rows.length),
			...(after === undefined ? {} : { after }),
		});
		rows.push(...page.rows);
		after = page.next;
	} while (after !== undefined && rows.length < wanted);
	return { rows, more: after !== undefined };
}

/**
 * The cards of a feed that is being read, after a new read of its `rows`: every card keeps its place, settled or not, and
 * older rows (an earlier page's) go below. `news` are the newer ones, which would push the cards down: they wait.
 */
export function inPlace<Row extends Pick<RequestView, "request" | "raisedAt">>(
	shown: readonly Row[],
	rows: readonly Row[],
) {
	const known = new Set(shown.map(({ request }) => request));
	const last = shown.at(-1);
	const older: Row[] = [];
	const news: Row[] = [];
	for (const row of rows) {
		if (known.has(row.request)) continue;
		(last === undefined || row.raisedAt < last.raisedAt ? older : news).push(row);
	}
	return { shown: older.length === 0 ? shown : [...shown, ...older], news };
}

/** The feed set in order at the reader's press: the newest first, without the settled (`over`) ones. */
export function tidied<Row extends Pick<RequestView, "request">>(
	shown: readonly Row[],
	rows: readonly Row[],
	over: ReadonlySet<RequestId>,
) {
	const read = new Set(rows.map(({ request }) => request));
	return [...rows, ...shown.filter(({ request }) => !read.has(request))].filter(({ request }) => !over.has(request));
}

const AGENT_SUFFIX = "'s agent";
const SEPARATOR = " › ";

/**
 * Who asks, as the native Inbox says it (from Pi Roam's plugins/coding/inbox-parts.tsx, MIT, see
 * THIRD-PARTY-NOTICES.md): the asking session, else the place, with the path around it.
 */
export function sourceOf({ asker, place }: Pick<RequestView, "asker" | "place">, path: string) {
	const session = asker.endsWith(AGENT_SUFFIX) ? asker.slice(0, -AGENT_SUFFIX.length) : undefined;
	const last = path.lastIndexOf(SEPARATOR);
	const title = session || (last < 0 ? path : path.slice(last + SEPARATOR.length));
	const suffix = SEPARATOR + title;
	const context =
		place === "Root" || path === title ? "" : path.endsWith(suffix) ? path.slice(0, -suffix.length) : path;
	return { title, context, by: session !== undefined || asker === "Agent" ? undefined : asker };
}

const isKey = (text: string | undefined): text is string =>
	text !== undefined && /^[1-9]\d*$/u.test(text) && Number.isSafeInteger(Number(text));

/** The transcript entry that asked; none unless the address is one the transcript can show. */
export function entryOf({ available, conversation }: Pick<RequestView, "available" | "conversation">) {
	if (!available || conversation === undefined) return undefined;
	const { session, key, entry } = conversation;
	return isKey(key) && isKey(entry) ? { session, key, entry: Number(entry) } : undefined;
}

/** Whether a request's own form has the ask-back panel; the feed gives the other cards one. */
export const asksItself = ({ type }: Pick<RequestView, "type">) => type === "btcjon.needs-me.ask";

/** How a settled request ended: an answer with an `approved` field (a yes-or-no request's) by what it says. */
export function outcomeOf({ outcome, yourAnswer }: Pick<RequestView, "outcome" | "yourAnswer">) {
	if (outcome === null) return undefined;
	if (outcome.kind === "closed") return outcome.why === "withdrawn" ? "withdrawn" : "closed";
	if (outcome.kind !== "resolved") return outcome.kind;
	const answer = outcome.result ?? yourAnswer;
	const approved =
		typeof answer === "object" && answer !== null && !Array.isArray(answer) ? answer.approved : undefined;
	return approved === true ? "approved" : approved === false ? "notApproved" : "answered";
}
