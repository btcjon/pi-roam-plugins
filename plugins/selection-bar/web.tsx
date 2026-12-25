// The selection bar: select text in a reply and one slim pill shows below it. Enter in its field, Explain, Improve,
// Why? and Challenge send at once through the conversation's own Send, so a draft in the composer stays as it is; Quote
// and Queue note write into the composer.
//
// It hangs on every composer (`below`, the slot a phone never folds into a More menu) with an empty anchor, which finds
// the pane it serves. The pill itself is a popover on the body.

import { Composer } from "@earendil-works/elanor-react";
import { defineFacet, uuidv7 } from "@earendil-works/pi-roam/v1";
import { AgentConversation, ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type ReactNode,
	type SyntheticEvent,
	useCallback,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { messageOf, noteOf, PROMPTS, place, quoted } from "./bar.ts";
import { selectionBarPlugin } from "./plugin.ts";
import { clearSelection, keepPainted, type Selected, sameSelection, watchSelection } from "./selection.ts";
import "./selection-bar.css";

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "below", part: selectionBarPlugin.id("bar"), component: SelectionBarPart });
});

type Session = NonNullable<ComposerButtonProps["where"]["session"]>;
type Conversation = NonNullable<ComposerButtonProps["where"]["conversation"]>;

function SelectionBarPart({ where }: ComposerButtonProps) {
	const { session, conversation } = where;
	if (!session || !conversation) return null;
	return <SelectionBar conversation={conversation} key={`${session}/${conversation}`} session={session} />;
}

/** Holds that read no member: only Send is used of the feed, which the composer holds anyway. */
const NO_READ = [] as const;
const ARCHIVED = ["archived"] as const;

function SelectionBar({ session, conversation }: { readonly session: Session; readonly conversation: Conversation }) {
	const composer = Composer.useActions();
	const [scope, setScope] = useState<HTMLElement | null>(null);
	const anchor = useCallback(
		(element: HTMLElement | null) => setScope(element?.closest<HTMLElement>("[data-attach-drop]") ?? null),
		[],
	);
	// Each new selection has its own number: a fresh bar.
	const [shown, setShown] = useState<{ readonly selected: Selected; readonly serial: number }>();
	useEffect(() => {
		if (scope === null) return undefined;
		return watchSelection(scope, (next) =>
			setShown((before) => {
				if (next === undefined) return undefined;
				if (before !== undefined && sameSelection(before.selected, next)) return before;
				return { selected: next, serial: (before?.serial ?? 0) + 1 };
			}),
		);
	}, [scope]);

	const feed = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const choice = useHeld(ConversationChoice, { session, conversation }, ARCHIVED);
	const held = feed.kind === "ready" ? feed.held : undefined;
	const action = useAction(held);
	const sender = held?.can.send;
	// An archived subagent is restored by its composer's own send: there the message goes into the field instead.
	const live = choice.kind === "ready" && !choice.held.data.archived;

	/** Sends `text`, or puts it into the composer where it can't. Answers why it failed, if it did. */
	async function send(text: string, requestId: string): Promise<string | undefined> {
		if (sender === undefined || !live) {
			composer.insert(text, { at: "end", startLine: true });
			composer.focus();
			return undefined;
		}
		// As Enter in the composer: an agent at work takes it at its next step.
		const result = await action.overlap((context) =>
			sender.submit({ parts: [text], whenBusy: "steer", to: "agent", requestId }, context),
		);
		return result.kind === "failed" ? result.error : undefined;
	}

	return (
		<>
			<span data-btcjon-selection-anchor="" hidden ref={anchor} />
			{scope === null || shown === undefined ? null : (
				<Bar
					add={(text) => composer.insert(text, { at: "end", startLine: true })}
					close={() => setShown((now) => (now === shown ? undefined : now))}
					focusComposer={() => composer.focus()}
					key={shown.serial}
					scope={scope}
					selected={shown.selected}
					send={send}
				/>
			)}
		</>
	);
}

type BarProps = {
	readonly scope: HTMLElement;
	readonly selected: Selected;
	readonly send: (text: string, requestId: string) => Promise<string | undefined>;
	readonly add: (text: string) => void;
	readonly focusComposer: () => void;
	readonly close: () => void;
};

/** A message on its way or refused; a retry has the same id, so it is taken once. */
type Sending = { readonly text: string; readonly requestId: string; readonly error?: string };

function Bar({ scope, selected, send, add, focusComposer, close }: BarProps) {
	const bar = useRef<HTMLDivElement>(null);
	const [typed, setTyped] = useState("");
	const [more, setMore] = useState(false);
	const [entered, setEntered] = useState(false);
	const [sending, setSending] = useState<Sending>();
	const [copyFailed, setCopyFailed] = useState(false);
	const busy = useRef(false);
	const { text, range } = selected;
	const writing = typed.trim() !== "";

	function dismiss() {
		const inside = bar.current?.contains(document.activeElement) === true;
		if (inside) (document.activeElement as HTMLElement).blur();
		clearSelection();
		close();
		// Back to writing, except where that would raise a phone's keyboard.
		if (inside && !coarse()) focusComposer();
	}
	const outside = useEffectEvent(close);
	const onEscape = useEffectEvent(dismiss);

	useLayoutEffect(() => {
		const element = bar.current!;
		element.showPopover();
		let frame: number | undefined;
		const position = () => {
			frame = undefined;
			// A reply redrawn under the bar leaves it where it was, with what is typed in it.
			const lines = [...range.getClientRects()].filter((line) => line.width > 0);
			if (lines.length === 0) return;
			const size = { width: element.offsetWidth, height: element.offsetHeight };
			// Touch selections have handles right below the text.
			const at = place(lines, size, scope.getBoundingClientRect(), visible(), coarse() ? 24 : 8);
			element.style.left = `${Math.round(at.left)}px`;
			element.style.top = `${Math.round(at.top)}px`;
		};
		const later = () => {
			frame ??= requestAnimationFrame(position);
		};
		position();
		const observer = new ResizeObserver(later);
		observer.observe(element);
		observer.observe(scope);
		const controller = new AbortController();
		const { signal } = controller;
		window.addEventListener("scroll", later, { capture: true, passive: true, signal });
		window.addEventListener("resize", later, { signal });
		window.visualViewport?.addEventListener("resize", later, { signal });
		window.visualViewport?.addEventListener("scroll", later, { signal });
		return () => {
			observer.disconnect();
			controller.abort();
			if (frame !== undefined) cancelAnimationFrame(frame);
		};
	}, [range, scope]);

	useEffect(() => {
		const controller = new AbortController();
		const options = { capture: true, signal: controller.signal };
		document.addEventListener(
			"pointerdown",
			(event) => {
				// The right button opens the browser's menu on the selection.
				if (event.button === 0 && !bar.current?.contains(event.target as Node)) outside();
			},
			options,
		);
		// Before anything else takes Escape (it stops a running agent).
		window.addEventListener(
			"keydown",
			(event) => {
				if (event.key !== "Escape" || event.isComposing) return;
				event.preventDefault();
				event.stopImmediatePropagation();
				onEscape();
			},
			options,
		);
		return () => controller.abort();
	}, []);

	useLayoutEffect(() => (entered ? keepPainted(range) : undefined), [entered, range]);

	async function deliver(message: Sending) {
		if (busy.current) return;
		busy.current = true;
		setSending({ text: message.text, requestId: message.requestId });
		const error = await send(message.text, message.requestId);
		busy.current = false;
		if (bar.current === null) {
			// Closed meanwhile: a refused message waits in the composer instead of getting lost.
			if (error !== undefined) add(message.text);
			return;
		}
		if (error === undefined) dismiss();
		else setSending({ ...message, error });
	}
	const ask = (prompt: string) => void deliver({ text: messageOf(text, prompt), requestId: uuidv7() });
	function quote() {
		add(quoted(text));
		clearSelection();
		close();
		focusComposer();
	}
	function queue() {
		add(noteOf(text, typed));
		dismiss();
	}
	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			dismiss();
		} catch {
			setCopyFailed(true);
		}
	}

	let content: ReactNode;
	if (sending !== undefined && sending.error === undefined) content = <output data-status="">Sending…</output>;
	else if (sending !== undefined)
		content = (
			<>
				<span data-status="error" role="alert" title={sending.error}>
					Couldn’t send: {sending.error}
				</span>
				<Press onPress={() => void deliver(sending)}>Retry</Press>
				<Press onPress={() => setSending(undefined)}>Back</Press>
			</>
		);
	else
		content = (
			<>
				<form
					data-writing={writing ? "" : undefined}
					hidden={more && !writing}
					onSubmit={(event) => {
						event.preventDefault();
						if (writing) ask(typed);
					}}
				>
					<input
						aria-label="Ask or describe edits"
						autoComplete="off"
						enterKeyHint="send"
						onChange={(event) => setTyped(event.target.value)}
						onFocus={() => setEntered(true)}
						onKeyDown={(event) => {
							// Enter that ends an input method's word sends nothing (Safari reports it as key 229).
							if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229))
								event.preventDefault();
						}}
						placeholder="Ask or describe edits…"
						type="text"
						value={typed}
					/>
				</form>
				{writing ? (
					<>
						{more ? (
							<div>
								<Press onPress={quote}>Quote</Press>
								<i />
								<Press onPress={copy}>{copyFailed ? "Copy blocked" : "Copy"}</Press>
								<i />
								<Press onPress={() => ask(PROMPTS.why)}>Why?</Press>
								<i />
								<Press onPress={() => ask(PROMPTS.challenge)}>Challenge</Press>
								<i />
							</div>
						) : (
							<i />
						)}
						<Press onPress={queue}>Add to chat</Press>
						<Press label="Send" look="send" onPress={() => ask(typed)}>
							<svg aria-hidden="true" viewBox="0 0 20 20">
								<path d="M10 15.5v-11M5.7 8.8 10 4.5l4.3 4.3" />
							</svg>
						</Press>
					</>
				) : (
					<>
						{more ? null : <i />}
						<div data-first="">
							<Press onPress={quote}>Quote</Press>
							<i />
							<Press onPress={() => ask(PROMPTS.explain)}>Explain</Press>
							<i />
							<Press onPress={() => ask(PROMPTS.improve)}>Improve</Press>
							<i />
						</div>
						{more ? (
							<div>
								<Press onPress={copy}>{copyFailed ? "Copy blocked" : "Copy"}</Press>
								<i />
								<Press onPress={() => ask(PROMPTS.why)}>Why?</Press>
								<i />
								<Press onPress={() => ask(PROMPTS.challenge)}>Challenge</Press>
								<i />
								<Press onPress={queue}>Add to chat</Press>
								<i />
							</div>
						) : null}
					</>
				)}
				<Press
					expanded={more}
					label={more ? "Fewer actions" : "More actions"}
					look="more"
					onPress={() => setMore(!more)}
				>
					<svg aria-hidden="true" viewBox="0 0 20 20">
						<path d="m8 5 5 5-5 5" />
					</svg>
				</Press>
			</>
		);

	return createPortal(
		<div
			aria-label="Actions for the selected text"
			data-more={more ? "" : undefined}
			data-btcjon-selection-bar=""
			onClick={stay}
			onKeyDown={stay}
			onMouseDown={stay}
			onPaste={stay}
			onPointerDown={stay}
			popover="manual"
			ref={bar}
			role="toolbar"
		>
			{content}
		</div>,
		document.body,
	);
}

/** React's events go up from the portal into the composer: not these. */
function stay(event: SyntheticEvent) {
	event.stopPropagation();
}

/** A button that leaves the selection and the focus where they are. */
function Press(props: {
	readonly onPress: () => void;
	readonly children: ReactNode;
	readonly label?: string;
	readonly look?: "send" | "more";
	readonly expanded?: boolean;
}) {
	return (
		<button
			aria-expanded={props.expanded}
			aria-label={props.label}
			data-look={props.look}
			onClick={props.onPress}
			onMouseDown={(event) => event.preventDefault()}
			title={props.label}
			type="button"
		>
			{props.children}
		</button>
	);
}

function coarse(): boolean {
	return window.matchMedia("(pointer: coarse)").matches;
}

/** What is visible of the page: above an on-screen keyboard. */
function visible() {
	const view = window.visualViewport;
	if (view === null) return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
	const { offsetLeft: left, offsetTop: top, width, height } = view;
	return { left, top, right: left + width, bottom: top + height };
}
