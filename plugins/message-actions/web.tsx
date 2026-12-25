// The message actions: one part in each composer's footer, drawing nothing there. It finds the pane it is in, listens on
// it for the message under the pointer, and draws the one bar over that message in the body, where no row clips it.
// The transcript's DOM is read, never written.

import "./actions.css";
import { Composer } from "@earendil-works/elanor-react";
import {
	arr,
	bool,
	defineFacet,
	int,
	obj,
	type SessionId,
	sessionOf,
	str,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ChatEntry, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	CallSplitIcon,
	createPortal,
	type EntryRecord,
	KeepIcon,
	KeepOffIcon,
	Menu,
	MoreHorizIcon,
	Popover,
	plugin,
	ReplyIcon,
	StopCircleIcon,
	slotOf,
	useAction,
	useHeld,
	useHost,
	useLinks,
	useMessages,
	usePageSlot,
	usePopup,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type ComponentProps,
	useCallback,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import {
	type Mark,
	type MessageAt,
	markOf,
	marksCss,
	messageAt,
	PANE_MARK,
	placeBar,
	quoted,
	REACTIONS,
	SELECTORS,
	selectingIn,
	speechPieces,
	speechText,
	stripSender,
	textOfContent,
	toggled,
} from "./helpers.ts";
import { messages } from "./messages.ts";

const web = plugin("btcjon.message-actions");

/** Each conversation's marks, in this browser alone. */
const Marks = web.pageSlot<Mark[]>("marks", {
	initial: [],
	stored: {
		version: 1,
		evict: "last",
		schema: arr(obj({ entry: int({ min: 1 }), reactions: arr(str()), pinned: bool(), followUp: bool() })),
	},
});

/** What a session made here starts its draft with, by session, until its composer takes it. */
const Seed = web.pageSlot<string>("seed", { initial: "" });

const NO_READ = [] as const;
const INFO = ["info"] as const;
const HIDE_AFTER_MS = 180;
const NOTE_MS = 1_800;

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	composerPart(self, { slot: "footer", part: web.id("bar"), component: MessageActions });
});

/** Nothing on a start screen, which has no messages. */
function MessageActions({ where: { session, conversation } }: ComposerButtonProps) {
	if (session === undefined || conversation === undefined) return null;
	return <InPane conversation={conversation} key={`${session}/${conversation}`} session={session} />;
}

type At = { readonly session: SessionId; readonly conversation: ConversationKey };

function InPane({ session, conversation }: At) {
	const [pane, setPane] = useState<HTMLElement | null>(null);
	const attach = useCallback(
		(element: HTMLElement | null) => setPane(element?.closest<HTMLElement>(SELECTORS.pane) ?? null),
		[],
	);
	const part = `${session}/${conversation}`;
	useSeed(session);
	useMarksShown(part);
	return (
		<span hidden ref={attach} {...{ [PANE_MARK]: part }}>
			{pane === null ? null : <Bar conversation={conversation} pane={pane} session={session} />}
		</span>
	);
}

/** Writes the draft a session made by "Continue in new session" starts with, once. */
function useSeed(session: SessionId): void {
	const composer = Composer.useActions();
	const [seed, setSeed] = usePageSlot(Seed, session);
	useEffect(() => {
		if (seed === "") return;
		// After the composer's own effects: it shows its stored draft first.
		const timer = setTimeout(() => {
			if (!composer.insert(seed, { at: "end", startLine: true })) return;
			setSeed("");
			composer.focus({ at: "end" });
		});
		return () => clearTimeout(timer);
	}, [composer, seed, setSeed]);
}

/** Shows the conversation's marks under their messages. A constructed sheet: the page's CSP refuses `<style>`. */
function useMarksShown(part: string): void {
	const [marks] = usePageSlot(Marks, part);
	useEffect(() => {
		const css = marksCss(part, marks);
		if (css === "") return;
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(css);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [part, marks]);
}

function Bar({ session, conversation, pane }: At & { readonly pane: HTMLElement }) {
	const { t } = useMessages(messages);
	const composer = Composer.useActions();
	const part = `${session}/${conversation}`;
	const [marks, setMarks] = usePageSlot(Marks, part);
	const bar = useRef<HTMLDivElement>(null);
	const reactions = usePopup();
	const menu = usePopup();
	const open = reactions.open || menu.open;
	const { shown, hideSoon, keep } = useShownMessage(pane, bar, open);
	const [note, setNote] = useState<{ readonly entry: number; readonly text: string }>();
	const read = useMessageText(session, conversation);
	const goOn = useContinue(session);
	const speaking = useSyncExternalStore(speech.subscribe, speech.speaking);
	useEffect(() => () => speech.stop(part), [part]);
	// A note stands for a moment.
	useEffect(() => {
		if (note === undefined) return;
		const timer = setTimeout(() => setNote(undefined), NOTE_MS);
		return () => clearTimeout(timer);
	}, [note]);
	useBarPlace(bar, pane, shown);
	if (shown === undefined) return null;

	const { entry } = shown;
	const mark = markOf(marks, entry);
	/** Says `text` in the bar for a moment: a menu's pick leaves the pointer away from it. */
	const say = (text: string) => {
		setNote({ entry, text });
		hideSoon(NOTE_MS);
	};
	/** Runs `use` with the message's stored text, or says that it can't be read. */
	const withText = async (use: (text: string) => void | Promise<void>) => {
		const text = await read(entry);
		if (text === undefined) say(t("notRead"));
		else await use(text);
	};
	const reply = () =>
		withText((text) => {
			composer.insert(quoted(text), { startLine: true });
			composer.focus({ at: "caret" });
		});
	const copy = () =>
		withText(async (text) => {
			try {
				await navigator.clipboard.writeText(text);
				say(t("copied"));
			} catch {
				say(t("notCopied"));
			}
		});
	const readAloud = () =>
		withText((text) => {
			if (!speech.speak(part, entry, text)) say(t("nothingToRead"));
		});
	const continueNew = () =>
		withText(async (text) => {
			const failed = await goOn.start?.(quoted(text), t("sessionName"));
			if (failed !== undefined) say(failed);
		});
	const readingThis = speaking?.part === part && speaking.entry === entry;

	return createPortal(
		<div
			aria-label={t("bar")}
			className="btcjon-message-actions"
			// Asked for before a press, so a copy writes within its click (Safari asks for that).
			onPointerEnter={() => {
				keep();
				void read(entry);
			}}
			onBlur={() => hideSoon()}
			onPointerLeave={() => hideSoon()}
			ref={bar}
			role="toolbar"
		>
			<Popover.Root popup={reactions}>
				<Popover.Trigger render={<BarButton label={t("react")} />}>
					<span aria-hidden="true" className="btcjon-message-actions-face">
						🙂
					</span>
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner align="end" side="top" sideOffset={6}>
						<Popover.Popup
							aria-label={t("react")}
							className="btcjon-message-actions-emojis"
							finalFocus={byKey}
							initialFocus={byKey}
						>
							{REACTIONS.map((emoji) => (
								<button
									aria-label={t("reactWith", emoji)}
									aria-pressed={mark.reactions.includes(emoji)}
									className="btcjon-message-actions-emoji"
									key={emoji}
									onClick={() => {
										setMarks((before) => toggled(before, entry, { emoji }));
										reactions.onOpenChange(false);
									}}
									type="button"
								>
									{emoji}
								</button>
							))}
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
			<BarButton label={t("reply")} onClick={() => void reply()}>
				<ReplyIcon />
			</BarButton>
			{speaking === undefined ? null : (
				<BarButton label={t("stopReading")} onClick={() => speech.stop()}>
					<StopCircleIcon />
				</BarButton>
			)}
			<Menu.Root popup={menu}>
				<Menu.Trigger render={<BarButton label={t("more")} />}>
					<MoreHorizIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" side="bottom" sideOffset={6}>
						<Menu.Popup finalFocus={byKey}>
							<Menu.Item icon={<Glyph path={COPY} />} onClick={() => void copy()}>
								{t("copy")}
							</Menu.Item>
							{speech.supported ? (
								<Menu.Item
									icon={readingThis ? <StopCircleIcon /> : <Glyph path={VOLUME} />}
									onClick={() => (readingThis ? speech.stop() : void readAloud())}
								>
									{t(readingThis ? "stopReading" : "readAloud")}
								</Menu.Item>
							) : null}
							<Menu.Separator />
							<Menu.Item
								icon={mark.pinned ? <KeepOffIcon /> : <KeepIcon />}
								onClick={() => setMarks((before) => toggled(before, entry, "pinned"))}
							>
								{t(mark.pinned ? "unpin" : "pin")}
							</Menu.Item>
							<Menu.Item
								icon={<Glyph path={FLAG} />}
								onClick={() => setMarks((before) => toggled(before, entry, "followUp"))}
							>
								{t(mark.followUp ? "followedUp" : "followUp")}
							</Menu.Item>
							<Menu.Separator />
							<Menu.Item
								disabled={goOn.start === undefined || goOn.pending}
								icon={<CallSplitIcon />}
								onClick={() => void continueNew()}
							>
								{t("continueNew")}
							</Menu.Item>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			{note?.entry === entry ? (
				<span className="btcjon-message-actions-note" role="status" title={note.text}>
					{note.text}
				</span>
			) : null}
		</div>,
		document.body,
	);
}

/** The focus goes to a popup, and back to its button, only for a key: a press leaves it in the composer. */
const byKey = (kind: string): boolean => kind === "keyboard";

function BarButton({ label, ...props }: { readonly label: string } & Omit<ComponentProps<"button">, "aria-label">) {
	return (
		<button className="btcjon-message-actions-button" title={label} type="button" {...props} aria-label={label} />
	);
}

/** Three of Google's Material Symbols (Apache-2.0) that `/v1/web` doesn't give a plugin. */
const COPY =
	"M360-240q-29.7 0-50.85-21.15Q288-282.3 288-312v-480q0-29.7 21.15-50.85Q330.3-864 360-864h384q29.7 0 50.85 21.15Q816-821.7 816-792v480q0 29.7-21.15 50.85Q773.7-240 744-240H360Zm0-72h384v-480H360v480ZM216-96q-29.7 0-50.85-21.15Q144-138.3 144-168v-552h72v552h456v72H216Zm144-216v-480 480Z";
const FLAG =
	"M192-144v-672h336l24 96h216v384H528l-24-96H264v288h-72Zm300-431Zm92 167h112v-240H496l-24-96H264v240h296l24 96Z";
const VOLUME =
	"M552-152v-75q86-23 139-93.26 53-70.25 53-159.5 0-89.24-53.5-158.74Q637-708 552-734v-75q116 25 190 117t74 211q0 119-73.5 211.5T552-152ZM144-385v-192h144l192-192v576L288-385H144Zm408 55v-302q45.12 20.4 70.56 61.2Q648-530 648-480.52q0 48.52-25.44 89.23Q597.12-350.59 552-330ZM408-595l-90 90H216v48h102l90 90v-228Zm-91 113Z";

function Glyph({ path }: { readonly path: string }) {
	return (
		<svg aria-hidden="true" fill="currentColor" height="1em" viewBox="0 -960 960 960" width="1em">
			<path d={path} />
		</svg>
	);
}

/**
 * The message the bar is for: the one under the pointer, tapped, or holding the keyboard's focus; none while text is
 * selected in the pane, whose own bar is there then. It stays while a popup of the bar is `open`.
 */
function useShownMessage(pane: HTMLElement, bar: { readonly current: HTMLElement | null }, open: boolean) {
	const [message, setMessage] = useState<MessageAt>();
	const [selecting, setSelecting] = useState(() => selectingIn(pane));
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const keep = useCallback(() => clearTimeout(timer.current), []);
	const isOpen = useRef(open);
	const inUse = useEffectEvent(
		() =>
			isOpen.current ||
			bar.current?.matches(":hover") === true ||
			bar.current?.querySelector(":focus-visible") != null ||
			message?.row.matches(":hover") === true,
	);
	const hideSoon = useCallback((after = HIDE_AFTER_MS) => {
		clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			if (!inUse()) setMessage(undefined);
		}, after);
	}, []);
	// A popup closed with the pointer elsewhere: the bar goes too.
	useEffect(() => {
		isOpen.current = open;
		if (open) keep();
		else hideSoon();
	}, [open, keep, hideSoon]);
	const show = useEffectEvent((found: MessageAt | undefined) => {
		// The selection bar keeps its selection while its own field has the focus, with nothing selected in the page.
		if (isOpen.current || document.querySelector(SELECTORS.selectionBar) !== null) return;
		if (found === undefined) {
			hideSoon();
			return;
		}
		if (found.row === message?.row) {
			keep();
			return;
		}
		keep();
		setMessage(found);
	});
	const pressedElsewhere = useEffectEvent((target: Node) => {
		if (isOpen.current || bar.current?.contains(target) || message?.row.contains(target)) return;
		setMessage(undefined);
	});
	useEffect(() => {
		const ended = new AbortController();
		const { signal } = ended;
		const over = (event: PointerEvent) => {
			// A finger shows it by a tap, a held button is a selection or a drag.
			if (event.pointerType !== "touch" && event.buttons === 0) show(messageAt(event.target, pane));
		};
		const tapped = (event: MouseEvent) => {
			if ((event as PointerEvent).pointerType !== "touch" || !(event.target instanceof Element)) return;
			if (event.target.closest(SELECTORS.control) === null) show(messageAt(event.target, pane));
		};
		const focused = (event: FocusEvent) => {
			if ((event.target as Element).matches(":focus-visible")) show(messageAt(event.target, pane));
		};
		pane.addEventListener("pointerover", over, { signal });
		pane.addEventListener("pointerleave", (event) => event.pointerType === "touch" || hideSoon(), { signal });
		pane.addEventListener("click", tapped, { signal });
		pane.addEventListener("focusin", focused, { signal });
		document.addEventListener("pointerdown", (event) => pressedElsewhere(event.target as Node), {
			signal,
			capture: true,
		});
		document.addEventListener("selectionchange", () => setSelecting(selectingIn(pane)), { signal });
		return () => {
			ended.abort();
			clearTimeout(timer.current);
		};
	}, [pane, hideSoon]);
	return { shown: selecting && !open ? undefined : message, hideSoon, keep };
}

/** Keeps the bar at its message as the transcript scrolls or changes size; hidden while the message is out of view. */
function useBarPlace(
	bar: { readonly current: HTMLElement | null },
	pane: HTMLElement,
	shown: MessageAt | undefined,
): void {
	const place = useCallback(() => {
		const element = bar.current;
		if (element === null || shown === undefined) return;
		const view = (shown.row.closest(SELECTORS.scroller) ?? pane).getBoundingClientRect();
		const at = shown.at.isConnected
			? placeBar(shown.at.getBoundingClientRect(), view, {
					width: element.offsetWidth,
					height: element.offsetHeight,
				})
			: undefined;
		element.toggleAttribute("data-shown", at !== undefined);
		if (at !== undefined) element.style.transform = `translate(${at.left}px, ${at.top}px)`;
	}, [bar, pane, shown]);
	// After every render: a note or the Stop button changes the bar's width.
	useLayoutEffect(place);
	useEffect(() => {
		if (shown === undefined) return;
		let frame = 0;
		const soon = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(place);
		};
		// Captured: a scroll doesn't bubble.
		pane.addEventListener("scroll", soon, { capture: true, passive: true });
		const sizes = new ResizeObserver(soon);
		sizes.observe(pane);
		sizes.observe(shown.row);
		return () => {
			cancelAnimationFrame(frame);
			pane.removeEventListener("scroll", soon, { capture: true });
			sizes.disconnect();
		};
	}, [pane, shown, place]);
}

/**
 * Reads a message's stored Markdown as it was said: without the sender block and the mentions' expansions only its agent
 * reads. Entries never change, so each is read once; `undefined` when it can't be.
 */
function useMessageText(session: SessionId, conversation: ConversationKey) {
	const hold = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const texts = useRef(new Map<number, Promise<string | undefined>>());
	return (entry: number): Promise<string | undefined> => {
		const known = texts.current.get(entry);
		if (known !== undefined) return known;
		const feed = held?.can.read;
		if (feed === undefined) return Promise.resolve(undefined);
		type Query = Parameters<typeof feed.entries>[0];
		const id = entry as NonNullable<Query["minEntry"]>;
		const asked = overlap((ctx) => feed.entries({ minEntry: id, maxEntry: id, limit: 1 }, ctx)).then((page) => {
			// The worker checked these records (as the transcript's own pages).
			const found = page.kind === "done" ? (page.value.items as readonly EntryRecord[])[0] : undefined;
			const text = found === undefined ? "" : saidIn(found);
			if (text !== "") return text;
			texts.current.delete(entry);
			return undefined;
		});
		texts.current.set(entry, asked);
		return asked;
	};
}

/** What `entry` says to its reader. */
function saidIn(entry: EntryRecord): string {
	if (ChatEntry.is(entry)) return entry.data.said.trim();
	const content = (entry.model?.[0] as { readonly content?: unknown } | undefined)?.content;
	// An input's sender block and expansions are parts of their own: left out by place, so its own words stay whole.
	if (inputAuthor(entry) !== undefined && Array.isArray(content))
		return textOfContent(saidParts(content, entry)).trim();
	return stripSender(textOfContent(content)).trim();
}

/**
 * Makes a session beside this one, in the same place, whose draft starts with a quote; nothing is sent. Private as this
 * one is. `start` answers a refusal's words, and is `undefined` where the reader may make no session.
 */
function useContinue(session: SessionId) {
	const host = useHost();
	const links = useLinks();
	const here = useWorkspace(session, INFO);
	const info = here.kind === "ready" ? here.held.data.info : undefined;
	const place = useWorkspace(info?.parent ?? undefined, NO_READ);
	const held = place.kind === "ready" ? place.held : undefined;
	const make = held?.can.make;
	const { run, pending } = useAction(held);
	const start =
		make === undefined || info === undefined
			? undefined
			: async (seed: string, name: string): Promise<string | undefined> => {
					const made = await run((ctx) =>
						make.makeWorkspace(
							{
								kind: SessionWorkspace.name,
								name,
								// The model and the folder: the place's own defaults.
								input: {
									nameFromFirstMessage: true,
									...(info.present && info.private ? { shared: false } : {}),
								},
							},
							ctx,
						),
					);
					if (made.kind !== "done") return made.kind === "failed" ? made.error : undefined;
					slotOf(host, Seed, sessionOf(made.value.workspace)).set(seed);
					links.open({ kind: "workspace", workspace: made.value.workspace });
					return undefined;
				};
	return { start, pending };
}

type Speaking = { readonly part: string; readonly entry: number };

/** The browser's one voice: what it reads now, for every pane of the page. */
const speech = (() => {
	const synth = typeof window === "undefined" ? undefined : window.speechSynthesis;
	const supported = synth !== undefined && typeof SpeechSynthesisUtterance !== "undefined";
	const listeners = new Set<() => void>();
	let now: Speaking | undefined;
	const tell = (next: Speaking | undefined) => {
		now = next;
		for (const listener of listeners) listener();
	};
	/** Stops what is read: whatever it is, or only what conversation `part` said. */
	const stop = (part?: string) => {
		if (now === undefined || (part !== undefined && now.part !== part)) return;
		tell(undefined);
		synth?.cancel();
	};
	return {
		supported,
		stop,
		speaking: () => now,
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		/** Reads `markdown` aloud in place of what is read now; `false` when it has no words. */
		speak: (part: string, entry: number, markdown: string): boolean => {
			const pieces = speechPieces(speechText(markdown));
			if (synth === undefined || pieces.length === 0) return false;
			stop();
			const mine: Speaking = { part, entry };
			// A cancelled reading ends late: it must not end the one after it.
			const ended = () => {
				if (now === mine) tell(undefined);
			};
			tell(mine);
			pieces.forEach((piece, at) => {
				const words = new SpeechSynthesisUtterance(piece);
				words.onerror = ended;
				if (at === pieces.length - 1) words.onend = ended;
				synth.speak(words);
			});
			return true;
		},
	};
})();
