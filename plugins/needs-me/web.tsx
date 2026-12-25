// The Inbox as a feed: every waiting request is its whole form, answered where it stands. The Inbox itself (the rows, who
// may answer, the forms) is Pi Roam's; this only lays it out.

import type { EntryId } from "@earendil-works/pi-durable";
import {
	defineFacet,
	type EpochMs,
	PI_WORKSPACE,
	type RequestId,
	RequestInbox,
	type RequestView,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	ForumIcon,
	InboxIcon,
	PageConnection,
	RequestSheet,
	requestForm,
	TaskAltIcon,
	thingPage,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useRegistry,
	useRequest,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { usePlaceAt } from "@earendil-works/pi-roam/v1/web/kit";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { entryRenderer, SessionParts, sidePart, TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AskBackBox, AskForm, SaidView } from "./ask.tsx";
import { AskRequest, InboxKind, InboxView, Said } from "./contract.ts";
import { asksItself, entryOf, inPlace, outcomeOf, PAGE_SIZE, type Rows, readRows, sourceOf, tidied } from "./feed.ts";
import styles from "./inbox.module.css";
import { messages } from "./messages.ts";
import { useSteadyPress } from "./press.ts";
import { InboxPane } from "./web-plugin.ts";

type Tab = "waiting" | "history";
type Load = (tab: Tab, wanted: number) => Promise<Rows | undefined>;

const REVISION = ["revision"] as const;
const NATIVE_INBOX = ["~inbox"] as const;
const INFO = ["info"] as const;

/** The feed; the link to the Classic Inbox waits for `workspace`, a real id (`PI_WORKSPACE` has no address). */
function InboxFeed({ workspace }: { readonly workspace?: WorkspaceId }) {
	const { t, locale } = useMessages(messages);
	const links = useLinks();
	const [tab, setTab] = useState<Tab>("waiting");
	const [visit, setVisit] = useState(0);
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	const { overlap } = useAction(held);
	const [count, setCount] = useState<number>();
	const [reads, setReads] = useState(0);
	const reread = useCallback(() => setReads((before) => before + 1), []);

	// A new `load` is what makes a tab read again: at each change of the Inbox, after a reconnect and after an answer.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `revision` and `reads` tell that the rows changed
	const load = useCallback<Load>(
		async (which, wanted) => {
			if (held === undefined || !connected) return undefined;
			const reply = await overlap((ctx) =>
				readRows(
					(cursor) =>
						which === "history"
							? held.plain.page({ ...cursor, closed: true }, ctx)
							: held.plain.actionablePage(cursor, ctx),
					wanted,
				),
			);
			return reply.kind === "done" ? reply.value : undefined;
		},
		[held, connected, overlap, revision, reads],
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: as for `load`
	useEffect(() => {
		if (held === undefined || !connected) return;
		let current = true;
		void overlap((ctx) => held.plain.count({}, ctx)).then((reply) => {
			if (current && reply.kind === "done") setCount(reply.value);
		});
		return () => {
			current = false;
		};
	}, [held, connected, overlap, revision, reads]);

	const ready = held !== undefined && connected;
	const waiting = useRows(load, "waiting", ready);
	const history = useRows(load, "history", ready && tab === "history");
	const shown = tab === "waiting" ? waiting : history;

	return (
		<div className={styles.root} data-btcjon-needs-me="">
			<header className={styles.header}>
				<h2 className={styles.title}>{t("title")}</h2>
				{count === undefined ? null : (
					// Hidden at 0, its room kept: the header must not wrap anew and move the cards.
					<span className={styles.count} data-btcjon-needs-me-count={count} title={t("waitingCount", count)}>
						{count.toLocaleString(locale)}
					</span>
				)}
				{workspace === undefined ? null : (
					<a
						className={styles.link}
						href={links.href(
							{ kind: "workspace", workspace },
							{ kind: "app", app: CodingApp, piece: NATIVE_INBOX },
						)}
					>
						{t("nativeInbox")}
					</a>
				)}
				<div aria-label={t("views")} className={styles.tabs} role="group">
					{(["waiting", "history"] as const).map((each) => (
						<button
							aria-pressed={tab === each}
							className={styles.tab}
							key={each}
							onClick={() => {
								setTab(each);
								if (each === "waiting") setVisit((before) => before + 1);
							}}
							type="button"
						>
							{t(each)}
						</button>
					))}
				</div>
			</header>

			{hold.kind === "unavailable" ? <p className={styles.quiet}>{t("unavailable")}</p> : null}
			{hold.kind === "failed" || shown.failed ? <Failed onRetry={reread} text={t("loadFailed")} /> : null}
			{connected ? null : <output className={styles.quiet}>{t("reconnecting")}</output>}
			{shown.rows === undefined && connected && !shown.failed && (ready || hold.kind === "loading") ? (
				<output className={styles.quiet}>{t("loading")}</output>
			) : null}

			{/* Hidden, not gone, behind History: a half-written answer stays. */}
			<div hidden={tab !== "waiting"}>
				{waiting.rows === undefined ? null : <WaitingFeed onChanged={reread} rows={waiting.rows} visit={visit} />}
			</div>
			{tab === "history" && history.rows !== undefined ? <History rows={history.rows} /> : null}
			{shown.more ? (
				<button className={styles.more} disabled={!ready} onClick={shown.showMore} type="button">
					{t("more")}
				</button>
			) : null}
		</div>
	);
}

/** A tab's rows while `on`. The last ones stay through a reread, so no card unmounts under someone typing in it. */
function useRows(load: Load, tab: Tab, on: boolean) {
	const [read, setRead] = useState<Rows>();
	const [failed, setFailed] = useState(false);
	const [wanted, setWanted] = useState(PAGE_SIZE);
	useEffect(() => {
		if (!on) return;
		let current = true;
		void load(tab, wanted).then((rows) => {
			if (!current) return;
			setFailed(rows === undefined);
			if (rows !== undefined) setRead(rows);
		});
		return () => {
			current = false;
		};
	}, [load, tab, on, wanted]);
	return {
		rows: read?.rows,
		more: read?.more === true,
		failed,
		showMore: () => setWanted((before) => before + PAGE_SIZE),
	};
}

/**
 * The cards. While someone reads them none moves for a new or a settled one, so no press lands on another card: a settled
 * card stays, as high as it was, and new ones wait behind the bar's press.
 */
function WaitingFeed({
	rows,
	visit,
	onChanged,
}: {
	readonly rows: readonly RequestView[];
	/** Changes when the reader comes back to this tab. */
	readonly visit: number;
	readonly onChanged: () => void;
}) {
	const { t } = useMessages(messages);
	const feed = useRef<HTMLDivElement>(null);
	const focused = useRef<string>(undefined);
	const [kept, setKept] = useState<readonly RequestView[]>(rows);
	const [over, setOver] = useState<ReadonlySet<RequestId>>(new Set());
	const [seen, setSeen] = useState(visit);
	const [stopped, setStopped] = useState<RequestId>();
	const onOver = useCallback(
		(request: RequestId, now: boolean) =>
			setOver((before) => {
				if (before.has(request) === now) return before;
				const next = new Set(before);
				if (now) next.add(request);
				else next.delete(request);
				return next;
			}),
		[],
	);
	const onStopped = useCallback(
		(request: RequestId, now: boolean) =>
			setStopped((before) => (now ? request : before === request ? undefined : before)),
		[],
	);
	const { shown, news } = inPlace(kept, rows);
	if (seen !== visit) {
		setSeen(visit);
		setKept(tidied(shown, rows, over));
	} else if (shown !== kept) setKept(shown);
	const done = shown.filter(({ request }) => over.has(request)).length;

	const showNew = useRef(false);
	const tidy = () => {
		showNew.current = news.length > 0;
		setKept(tidied(shown, rows, over));
	};
	// A settled form and a card taken away take the focus with them: hand it to the card, else to the feed, so the keyboard
	// doesn't start over at the page's top.
	useLayoutEffect(() => {
		if (showNew.current) feed.current?.firstElementChild?.scrollIntoView({ block: "nearest" });
		showNew.current = false;
		const was = focused.current;
		const card = kept.findIndex((row) => row.request === was);
		if (was === undefined || (card >= 0 && !over.has(was as RequestId))) return;
		focused.current = undefined;
		if (document.activeElement !== document.body) return;
		const next = card < 0 ? feed.current : feed.current?.children[card];
		if (next instanceof HTMLElement) next.focus({ preventScroll: true });
	}, [kept, over]);
	return (
		<div
			aria-label={t("waiting")}
			className={styles.feed}
			onFocus={(event) => {
				focused.current =
					event.target.closest<HTMLElement>("[data-btcjon-needs-me-card]")?.dataset.btcjonNeedsMeCard;
			}}
			ref={feed}
			role="region"
			tabIndex={-1}
		>
			{shown.length === 0 ? (
				<p className={styles.empty} data-btcjon-needs-me-empty="" role="status">
					<TaskAltIcon aria-hidden="true" />
					{t("empty")}
				</p>
			) : (
				shown.map((row) => (
					<WaitingCard key={row.request} onChanged={onChanged} onOver={onOver} onStopped={onStopped} row={row} />
				))
			)}
			{/* Always there, over the feed's lower edge, so that its words come and go without moving a card. */}
			<div className={styles.bar} role="status">
				{stopped === undefined ? null : <span className={styles.notice}>{t("pressAgain")}</span>}
				{news.length + done === 0 ? null : (
					<button className={styles.update} data-btcjon-needs-me-update="" onClick={tidy} type="button">
						{t("update", news.length, done)}
					</button>
				)}
			</div>
		</div>
	);
}

function WaitingCard({
	row,
	onChanged,
	onOver,
	onStopped,
}: {
	readonly row: RequestView;
	readonly onChanged: () => void;
	readonly onOver: (request: RequestId, now: boolean) => void;
	readonly onStopped: (request: RequestId, now: boolean) => void;
}) {
	const { request } = row;
	const state = useRequest(request, { onRefresh: onChanged });
	const card = useRef<HTMLElement>(null);
	const own = asksItself(row);
	// These forms stop such presses themselves, in the chat and the Inbox too.
	const press = useSteadyPress(own ? undefined : "button:not([data-btcjon-ask-back])");
	useEffect(() => onStopped(request, press.stopped), [onStopped, request, press.stopped]);

	const over = state.unavailable || (state.shown !== undefined && !state.shown.canAnswer);
	useEffect(() => onOver(request, over), [over, onOver, request]);
	// A card grows but never shrinks by itself: when its form goes, settled or read again, the cards below stay where they
	// are. A new width, or a part the reader folds, gives it its own height again.
	useLayoutEffect(() => {
		const element = card.current;
		if (element === null) return;
		let width: number | undefined;
		let frame = 0;
		// Setting the exact height it has changes nothing on the page, so this never sets itself off again.
		const sizes = new ResizeObserver(() => {
			const now = element.getBoundingClientRect();
			if (width === undefined || Math.abs(now.width - width) < 1) element.style.minBlockSize = `${now.height}px`;
			else
				frame = requestAnimationFrame(() => {
					element.style.minBlockSize = "";
					element.style.minBlockSize = `${element.getBoundingClientRect().height}px`;
				});
			width = now.width;
		});
		sizes.observe(element);
		return () => {
			sizes.disconnect();
			cancelAnimationFrame(frame);
		};
	}, []);
	return (
		<article
			className={styles.card}
			data-btcjon-needs-me-card={request}
			ref={(element) => {
				card.current = element;
				press.guard(element);
			}}
			onClick={(event) => {
				if ((event.target as Element).closest("[aria-expanded]")) event.currentTarget.style.minBlockSize = "";
			}}
			tabIndex={-1}
		>
			<div className={styles.meta}>
				<Source icon={state.iconFor(row)} row={row} />
				<Age at={row.raisedAt} />
				<SessionLink row={row} />
			</div>
			<RequestBody state={state} />
			{own ? null : <AskBackBox request={request} settled={over} />}
		</article>
	);
}

/** The request in full, with its own plugin's form (not its compact one): the native sheet's content, without the sheet. */
function RequestBody({ state }: { readonly state: ReturnType<typeof useRequest> }) {
	const { t } = useMessages(messages);
	if (state.unavailable) return <p className={styles.quiet}>{t("requestUnavailable")}</p>;
	if (state.failed) return <Failed onRetry={state.retry} text={t("requestFailed")} />;
	return (
		<div className={styles.body}>
			{/* The card's own line says who asks: an empty requester keeps the sheet's away. */}
			<RequestSheet requester={<></>} state={state} />
		</div>
	);
}

function History({ rows }: { readonly rows: readonly RequestView[] }) {
	const { t } = useMessages(messages);
	// Holds no request: only the registered icons and descriptions of the rows.
	const { iconFor, renderDescription } = useRequest(undefined);
	const [open, setOpen] = useState<RequestId>();
	if (rows.length === 0) return <p className={styles.empty}>{t("emptyHistory")}</p>;
	return (
		<ul className={styles.history}>
			{rows.map((row) => {
				const expanded = open === row.request;
				const outcome = outcomeOf(row);
				return (
					<li className={styles.settled} key={row.request}>
						<button
							aria-expanded={expanded}
							className={styles.settledRow}
							data-btcjon-needs-me-row={row.request}
							onClick={() => setOpen(expanded ? undefined : row.request)}
							type="button"
						>
							<span className={styles.description}>{renderDescription(row)}</span>
							{outcome === undefined ? null : (
								<span className={styles.outcome} data-outcome={outcome}>
									{t(outcome)}
								</span>
							)}
							{expanded ? <ExpandLessIcon aria-hidden="true" /> : <ExpandMoreIcon aria-hidden="true" />}
						</button>
						<div className={styles.meta}>
							<Source icon={iconFor(row)} row={row} />
							<Age at={row.outcome?.at ?? row.raisedAt} />
							<SessionLink row={row} />
						</div>
						{expanded ? <SettledRequest request={row.request} /> : null}
					</li>
				);
			})}
		</ul>
	);
}

function SettledRequest({ request }: { readonly request: RequestId }) {
	return <RequestBody state={useRequest(request)} />;
}

function Source({ row, icon }: { readonly row: RequestView; readonly icon: ComponentType | undefined }) {
	const { t } = useMessages(messages);
	const placeAt = usePlaceAt();
	const { title, context, by } = sourceOf(row, placeAt(row.workspace, row.place.replace(/^Root › /u, "")));
	const Icon = icon ?? InboxIcon;
	return (
		<>
			<span className={styles.source}>
				<span aria-hidden="true" className={styles.icon}>
					<Icon />
				</span>
				<span className={styles.name}>
					{by === undefined ? title : `${by === "Plugin" ? t("plugin") : by} · ${title}`}
				</span>
			</span>
			{context ? <span className={styles.context}>{context}</span> : null}
		</>
	);
}

function Age({ at }: { readonly at: EpochMs }) {
	const { locale } = useMessages(messages);
	const date = new Date(at);
	return (
		<time className={styles.age} dateTime={date.toISOString()} title={date.toLocaleString(locale)}>
			<TimeAgo at={at} />
		</time>
	);
}

/** To the message that asked, or to its session where the transcript can't show that one message. */
function SessionLink({ row }: { readonly row: RequestView }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const session = row.available ? row.conversation?.session : undefined;
	if (session === undefined) return null;
	const link = (href: string) => (
		<a className={styles.link} href={href}>
			{t("openSession")}
		</a>
	);
	const entry = entryOf(row);
	if (entry === undefined)
		return link(links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp }));
	return (
		<TranscriptEntryLink
			conversation={entry.key as ConversationKey}
			entry={entry.entry as EntryId}
			session={entry.session}
		>
			{link}
		</TranscriptEntryLink>
	);
}

function Failed({ text, onRetry }: { readonly text: string; readonly onRetry: () => void }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.failed}>
			<ErrorLine text={text} />
			<button className={styles.more} onClick={onRetry} type="button">
				{t("retry")}
			</button>
		</div>
	);
}

function InboxSidePane() {
	const root = useWorkspace(PI_WORKSPACE, INFO);
	return <InboxFeed workspace={root.kind === "ready" ? root.held.data.info.workspace : undefined} />;
}

export default defineFacet((_host, self) => {
	requestForm(self, AskRequest, AskForm, { icon: ForumIcon, keepDraft: true });
	entryRenderer(self, Said, SaidView);
	thingPage(self, InboxKind, {
		title: messages.message("title"),
		icon: InboxIcon,
		views: [{ id: InboxView, title: messages.message("title"), area: "main", component: InboxFeed }],
	});
	self.contribute(SessionParts, [
		sidePart({
			token: InboxPane,
			title: messages.message("title"),
			icon: InboxIcon,
			component: InboxSidePane,
			keepMounted: false,
		}),
	]);
	self.contribute(Translations, messages.translations);
});
