// A question's card (choices, text box, ask back, send), the ask-back panel every card shares, and both in the transcript.

import { checkValue, type JsonValue, type RequestId, type Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import styles from "./ask.module.css";
import { AskAnswer, AskBack, type AskRequest, type Exchange, type SaidEntry, TEXT_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import { useSteadyPress } from "./press.ts";
import type { AskBackProps } from "./web-plugin.ts";

const REVISION = ["revision"] as const;

function Button({
	tone,
	pending,
	disabled,
	onClick,
	children,
	...rest
}: {
	readonly tone?: "primary" | "soft";
	readonly pending?: boolean;
	readonly disabled?: boolean;
	readonly onClick: () => void;
	readonly children: ReactNode;
}) {
	return (
		<button
			{...rest}
			aria-busy={pending || undefined}
			className={styles.button}
			data-tone={tone}
			disabled={disabled || pending}
			onClick={onClick}
			type="button"
		>
			{children}
		</button>
	);
}

/** See `AskBackProps`. */
export function AskBackView({
	request,
	text,
	onAsked,
	onEmpty,
	onCanAsk,
	ask: shortcut,
	disabled,
	settled,
	children,
}: AskBackProps) {
	const { t } = useMessages(messages);
	const hold = useHeld(AskBack, { request }, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const action = useAction(held);
	const [read, setRead] = useState<{ readonly canAsk: boolean; readonly exchange: readonly Exchange[] }>();
	const [failed, setFailed] = useState(false);
	// One id for each question, kept through a failed try: a second press never asks it twice.
	const attempt = useRef<{ readonly text: string; readonly id: string }>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `revision` tells that the exchange changed
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		void overlap((ctx) => held.plain.read({}, ctx)).then((reply) => {
			if (current && reply.kind === "done") setRead(reply.value);
		});
		return () => {
			current = false;
		};
	}, [held, overlap, revision]);
	const canAsk = held !== undefined && read?.canAsk === true && !settled;
	useEffect(() => onCanAsk?.(canAsk), [canAsk, onCanAsk]);

	const ask = async () => {
		if (!canAsk || held === undefined || action.pending || disabled) return;
		const question = text.trim();
		if (question === "") return onEmpty?.();
		setFailed(false);
		if (attempt.current?.text !== question) attempt.current = { text: question, id: crypto.randomUUID() };
		const { id } = attempt.current;
		const reply = await action.run((ctx) => held.plain.ask({ id, text: question }, ctx));
		if (reply.kind !== "done") return setFailed(true);
		attempt.current = undefined;
		onAsked();
	};
	useEffect(() => {
		if (shortcut) shortcut.current = canAsk ? () => void ask() : undefined;
	});

	const exchange = read?.exchange ?? [];
	return (
		<>
			{exchange.length > 0 ? (
				// Long answers scroll in place, by keyboard too, so the buttons stay near.
				<ol
					aria-label={t("exchange")}
					aria-live="polite"
					className={styles.exchange}
					data-btcjon-exchange=""
					tabIndex={0}
				>
					{exchange.map(({ id, name, text, state, answer }) => (
						<li className={styles.turn} key={id}>
							<p className={styles.words}>
								<b>{name}</b> {text}
							</p>
							<p className={styles.words} data-state={state}>
								{state === "answered" ? <b>{`${t("agent")} `}</b> : null}
								{state === "answered" ? answer : t(state === "waiting" ? "agentThinking" : "agentFailed")}
							</p>
						</li>
					))}
				</ol>
			) : null}
			{failed ? <ErrorLine text={t("askFailed")} /> : null}
			{canAsk || children ? (
				<div className={styles.actions}>
					{canAsk ? (
						<Button
							data-btcjon-ask-back=""
							disabled={disabled}
							onClick={() => void ask()}
							pending={action.pending}
							tone="soft"
						>
							{t(action.pending ? "asking" : "askBack")}
						</Button>
					) : null}
					{children}
				</div>
			) : null}
		</>
	);
}

type AskProps = RequestFormProps<Static<typeof AskRequest.input>, Static<typeof AskRequest.answer>>;

/** The host prints the question and `why` above this form. */
export function AskForm(form: AskProps) {
	const {
		request,
		input,
		compact,
		status,
		mine,
		draft,
		setDraft,
		canAnswer,
		refreshing,
		answer,
		decline,
		pending,
		failed,
	} = form;
	const { t } = useMessages(messages);
	const name = useId();
	const hint = useId();
	const field = useRef<HTMLTextAreaElement>(null);
	const [missing, setMissing] = useState<"needsAnswer" | "needsQuestion">();
	const text = draft?.text ?? "";
	const choice = draft?.choice;
	const change = (next: { readonly choice: string | undefined; readonly text: string }) => {
		setMissing(undefined);
		setDraft({ ...(next.choice === undefined ? {} : { choice: next.choice }), text: next.text });
	};
	const stop = (why: "needsAnswer" | "needsQuestion") => {
		setMissing(why);
		field.current?.focus();
	};
	/** While the request is read again (at each change of any request), a press can't be sent, and says so. */
	const ready = () => {
		if (!canAnswer && refreshing) press.stop();
		return canAnswer && !pending;
	};
	const send = () => {
		if (!ready()) return;
		const note = text.trim();
		const value = { ...(choice === undefined ? {} : { choice }), ...(note === "" ? {} : { text: note }) };
		if (choice === undefined && note === "") return stop("needsAnswer");
		if (checkValue(AskAnswer, value) === undefined) void answer(value);
	};
	const open = canAnswer || refreshing;
	const press = useSteadyPress("button:not([data-btcjon-ask-back])");
	return (
		<div className={styles.root} data-compact={compact ? "" : undefined} data-btcjon-ask="" ref={press.guard}>
			{!refreshing && status === "resolved" && mine ? <Answer choice={mine.choice} text={mine.text} /> : null}
			{open && input.choices ? (
				<div aria-label={t("choices")} className={styles.choices} role="group">
					{[...new Set(input.choices)].map((each) => (
						<label className={styles.choice} key={each}>
							<input
								checked={choice === each}
								data-btcjon-choice={each}
								disabled={pending}
								name={name}
								// A second press takes the choice back, as none is needed.
								onChange={() => change({ choice: choice === each ? undefined : each, text })}
								type="checkbox"
							/>
							<span>{each}</span>
						</label>
					))}
				</div>
			) : null}
			{open ? (
				<>
					<textarea
						aria-describedby={hint}
						aria-label={t("note")}
						className={styles.field}
						disabled={pending}
						maxLength={TEXT_MAX}
						onChange={(event) => change({ choice, text: event.target.value })}
						onKeyDown={(event) => {
							if (
								event.key !== "Enter" ||
								!(event.metaKey || event.ctrlKey) ||
								event.repeat ||
								event.nativeEvent.isComposing
							)
								return;
							event.preventDefault();
							send();
						}}
						placeholder={t(input.choices ? "notePlaceholderChoices" : "notePlaceholder")}
						ref={field}
						rows={compact ? 2 : 3}
						value={text}
					/>
					<p className={styles.hint} data-missing={missing} id={hint} role="status">
						{missing ? (
							t(missing)
						) : (
							<>
								<span className={styles.keys}>{t("sendHint")} </span>
								{t("askHint")}
							</>
						)}
					</p>
					{failed ? <ErrorLine text={t("sendFailed")} /> : null}
				</>
			) : null}
			<AskBackView
				disabled={pending}
				onAsked={() => change({ choice, text: "" })}
				onEmpty={() => stop("needsQuestion")}
				request={request}
				settled={!open}
				text={text}
			>
				{open ? (
					<>
						<Button data-btcjon-decline="" disabled={pending} onClick={() => void (ready() && decline())}>
							{t("decline")}
						</Button>
						<Button data-btcjon-send="" onClick={send} pending={pending} tone="primary">
							{t(pending ? "sending" : "send")}
						</Button>
					</>
				) : null}
			</AskBackView>
			{press.stopped ? (
				<p className={styles.hint} data-btcjon-press-again="" role="status">
					{t("pressAgain")}
				</p>
			) : null}
		</div>
	);
}

function Answer({ choice, text }: { readonly choice?: string | undefined; readonly text?: string | undefined }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.answer}>
			{choice === undefined ? null : (
				<p className={styles.words}>
					<b>{t("yourChoice")}</b> {choice}
				</p>
			)}
			{text ? (
				<p className={styles.words}>
					{choice === undefined ? null : <b>{`${t("yourNote")} `}</b>}
					{text}
				</p>
			) : null}
		</div>
	);
}

/** A request without the panel in its own form: a text box of its own for asking back. */
export function AskBackBox({ request, settled }: { readonly request: RequestId; readonly settled: boolean }) {
	const { t } = useMessages(messages);
	const [text, setText] = useState("");
	const [canAsk, setCanAsk] = useState(false);
	const [missing, setMissing] = useState(false);
	const field = useRef<HTMLTextAreaElement>(null);
	const ask = useRef<() => void>(undefined);
	return (
		<div className={styles.root} data-btcjon-ask-box="">
			{canAsk ? (
				<>
					<textarea
						aria-label={t("askBack")}
						className={styles.field}
						maxLength={TEXT_MAX}
						onChange={(event) => {
							setMissing(false);
							setText(event.target.value);
						}}
						onKeyDown={(event) => {
							if (
								event.key !== "Enter" ||
								!(event.metaKey || event.ctrlKey) ||
								event.repeat ||
								event.nativeEvent.isComposing
							)
								return;
							event.preventDefault();
							ask.current?.();
						}}
						placeholder={t("boxPlaceholder")}
						ref={field}
						rows={2}
						value={text}
					/>
					<p className={styles.hint} data-missing={missing || undefined} role="status">
						{t(missing ? "needsQuestion" : "askHint")}
					</p>
				</>
			) : null}
			<AskBackView
				ask={ask}
				onAsked={() => setText("")}
				onCanAsk={setCanAsk}
				onEmpty={() => {
					setMissing(true);
					field.current?.focus();
				}}
				request={request}
				settled={settled}
				text={text}
			/>
		</div>
	);
}

const SAID = {
	answered: "saidAnswered",
	declined: "saidDeclined",
	expired: "saidExpired",
	asked: "saidAsked",
} as const;

/** What a person said about a request, in the conversation of the agent that asked. */
export function SaidView({ entry }: EntryRendererProps<SaidEntry & JsonValue>) {
	const { t } = useMessages(messages);
	const { kind, name, about, choice, text, answer } = entry.data;
	return (
		<div className={styles.said} data-btcjon-said={kind}>
			<p className={styles.hint}>{`${t(SAID[kind])} · ${about}`}</p>
			{kind === "asked" && answer !== undefined ? (
				<>
					<p className={styles.words}>
						<b>{name}</b> {text}
					</p>
					<p className={styles.words}>
						<b>{t("agent")}</b> {answer}
					</p>
				</>
			) : (
				<Answer choice={choice} text={text} />
			)}
		</div>
	);
}
