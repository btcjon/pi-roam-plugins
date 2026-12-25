// The agent's side as Durable tasks, so a restart loses neither an answer nor a question back. Both are background tasks of
// the asking conversation: a Stop there doesn't end them, and nothing waits for them.

import { AssistantEntry, type RequestId } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	type AssistantMessage,
	chord,
	defineTask,
	type EntryId,
	RequestSettled,
	raiseAsAgents,
	recordUsage,
	SubmissionSettled,
	type TaskRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { AskRequest, type AskValue, Said, type SaidEntry, TEXT_MAX } from "./contract.ts";
import { AskDesk, type AskerValue } from "./own.ts";
import { inboxPlugin } from "./plugin.ts";
import {
	answerWords,
	askBackWords,
	cut,
	declineWords,
	exchangeNote,
	expiredWords,
	SIDE_PROMPT,
	sidePrompt,
	talkOf,
} from "./words.ts";

const DONE = { status: "terminal", outcome: { status: "completed", result: null } } as const;
const ABORTED = { status: "terminal", outcome: { status: "aborted" } } as const;
const RETRY_MS = 5_000;
/** About an hour of tries, for a server that is down or restarting. */
const TRIES_MAX = 60;
const waitFor = (tries: number) => Math.min(RETRY_MS * tries, 60_000);

type PhaseContext = Parameters<TaskRuntime<never, never, null, object>["commit"]>[1];

/** A refusal, which a later try wouldn't change. */
const refused = (error: unknown) => {
	const code = (error as { readonly code?: unknown } | undefined)?.code;
	return code === "invalid" || code === "forbidden";
};

const said = (entry: SaidEntry) => ({ kind: Said.kind, data: { ...entry } });

// ---------------------------------------------------------------------------------------------- An `ask` and its answer

export type WaitInput = {
	readonly callId: string;
	readonly ask: AskValue;
	readonly why: string;
	readonly to: string[] | null;
};
type WaitState = { phase: "raise"; tries: number } | { phase: "settled"; request: RequestId; tries: number };

/** Raises an `ask` as itself, sleeps until it settles, and gives the agent the choice and the note as one message. */
export const AskWaiter = defineTask<WaitInput, WaitState, null>({
	name: inboxPlugin.id("ask-waiter"),
	version: 1,
	initial: () => ({ phase: "raise", tries: 0 }),
	phases: {
		raise: async (task, runtime, context) => {
			const { callId, ask, why, to } = task.input;
			const tries = task.state.checkpoint.tries + 1;
			try {
				// Raised by the tool too, under this task's id: the same request.
				const { request } = await raiseAsAgents(
					AskRequest,
					{ input: ask, why, ...(to === null ? {} : { to: to as never }) },
					withRequestInvocation(
						{ conversationId: runtime.conversationId, callId, taskId: runtime.taskId },
						context,
					),
				);
				await runtime.commit(
					() => ({
						status: "sleeping",
						signals: [RequestSettled.key(request)],
						checkpoint: { phase: "settled", request, tries: 0 },
					}),
					context,
				);
			} catch (error) {
				if (runtime.signal.aborted) throw error;
				if (refused(error) || tries >= TRIES_MAX) return runtime.commit(() => DONE, context);
				await runtime.sleepUntil(runtime.now() + waitFor(tries), { phase: "raise", tries }, context);
			}
		},
		settled: async (task, runtime, context) => {
			const { question } = task.input.ask;
			const { request, tries } = task.state.checkpoint;
			let outcome: Awaited<ReturnType<typeof outcomeOf>>;
			try {
				outcome = await outcomeOf(request, context);
			} catch (error) {
				if (runtime.signal.aborted) throw error;
				if (tries + 1 >= TRIES_MAX) throw error;
				return runtime.sleepUntil(
					runtime.now() + waitFor(tries + 1),
					{ phase: "settled", request, tries: tries + 1 },
					context,
				);
			}
			const { kind, by, answer, why } = outcome;
			if (kind === "open")
				return runtime.sleepUntil(
					runtime.now() + waitFor(TRIES_MAX),
					{ phase: "settled", request, tries },
					context,
				);
			const told =
				kind === "resolved" && by !== undefined && answer !== undefined
					? {
							text: answerWords(question, answer),
							entry: said({ kind: "answered", name: by.name, about: question, ...answer }),
						}
					: kind === "declined" && by !== undefined
						? {
								text: declineWords(question, why),
								entry: said({
									kind: "declined",
									name: by.name,
									about: question,
									...(why ? { text: why } : {}),
								}),
							}
						: kind === "expired"
							? { text: expiredWords(question), entry: said({ kind: "expired", name: "", about: question }) }
							: undefined;
			// Closed: the agent took it back itself, or its place is gone.
			if (told === undefined) return runtime.commit(() => DONE, context);
			const author =
				by === undefined
					? ({ kind: "plugin", plugin: inboxPlugin.name, name: "Needs Me" } as const)
					: ({ kind: "person", ...by } as const);
			const conversation = (await runtime.conversation(runtime.conversationId, context))!;
			await runtime.commit(async (tx) => {
				await conversation.admit(tx, {
					...inputDraft(author, told.text, [], told.entry),
					whenBusy: "steer",
					requestId: `${inboxPlugin.name}:answer:${request}`,
				});
				return DONE;
			}, context);
		},
	},
	abort: (_task, runtime, context) => runtime.commit(() => ABORTED, context),
});

const outcomeOf = (request: RequestId, context: PhaseContext) =>
	chord(async (ctx) => (await ctx.get(AskDesk, {})).outcome({ request }, ctx), context);

// ------------------------------------------------------------------------------------------------------ A question back

export type BackInput = {
	readonly id: string;
	readonly request: RequestId;
	readonly by: AskerValue;
	readonly text: string;
	/** Its one line, for the transcript, and all it says, for the agent. */
	readonly about: string;
	readonly card: string;
};
type BackState =
	| { phase: "ask" }
	| { phase: "answered" }
	| { phase: "aside" }
	| { phase: "tell"; ok: boolean; text: string; tries: number };

const SETTLED = "settled";
const FAILED = { phase: "tell", ok: false, text: "", tries: 0 } as const;

const wordsOf = (message: AssistantMessage) =>
	message.content
		.flatMap((part) => (part.type === "text" ? [part.text] : []))
		.join("")
		.trim();

/**
 * Takes a person's question to the agent and its answer back to the card. An idle agent gets it as that person's message and
 * answers with its next reply. A busy one can't be reached, as a request it waits for holds its call: its model answers from the
 * conversation instead, without tools, and the agent reads both afterwards. Neither way touches the request.
 */
export const AskedBack = defineTask<BackInput, BackState, null>({
	name: inboxPlugin.id("asked-back"),
	version: 1,
	initial: () => ({ phase: "ask" }),
	phases: {
		ask: async (task, runtime, context) => {
			const { id, by, text, about } = task.input;
			const conversation = (await runtime.conversation(runtime.conversationId, context))!;
			await runtime.commit(async (tx) => {
				try {
					await conversation.admit(tx, {
						...inputDraft(
							{ kind: "person", ...by },
							askBackWords(about, text),
							[],
							said({ kind: "asked", name: by.name, about, text }),
						),
						whenBusy: "reject",
						requestId: `${inboxPlugin.name}:ask-back:${id}`,
						notify: { taskId: runtime.taskId, key: SETTLED },
					});
				} catch (error) {
					if ((error as Error).name !== "ConversationBusy") throw error;
					return { status: "running", checkpoint: { phase: "aside" } };
				}
				return { status: "sleeping", signals: [SubmissionSettled.key(SETTLED)], checkpoint: { phase: "answered" } };
			}, context);
		},
		answered: async (_task, runtime, context) => {
			const settled = await runtime.readSignal(SubmissionSettled, SETTLED, context);
			const entry =
				settled?.kind === "value" && settled.value.status === "done" && settled.value.type === "input"
					? await runtime.entry(AssistantEntry, settled.value.answer as EntryId, context)
					: undefined;
			const message = entry?.model?.[0];
			const text = message?.role === "assistant" ? wordsOf(message) : "";
			await runtime.commit(
				() => ({
					status: "running",
					checkpoint: text === "" ? FAILED : { phase: "tell", ok: true, text, tries: 0 },
				}),
				context,
			);
		},
		aside: async (task, runtime, context) => {
			const { id, by, text, about, card } = task.input;
			const agent = await runtime.agent(context);
			const model = agent.model && runtime.models.getModel(agent.model.provider, agent.model.modelId);
			if (model === undefined) return runtime.commit(() => ({ status: "running", checkpoint: FAILED }), context);
			const { messages } = await runtime.context(runtime.conversationId, context);
			const timestamp = runtime.now();
			// A question nobody could answer says so on the card; it never waits for ever.
			const message = await runtime.models
				.completeSimple(
					model,
					{
						messages: [
							{ role: "system", content: SIDE_PROMPT, timestamp },
							{
								role: "user",
								content: sidePrompt({ talk: talkOf(messages), card, name: by.name, text }),
								timestamp,
							},
						],
					},
					{ cacheRetention: "none", signal: runtime.signal },
				)
				.catch(() => undefined);
			runtime.signal.throwIfAborted();
			const answer =
				message === undefined || message.stopReason === "error" || message.stopReason === "aborted"
					? ""
					: cut(wordsOf(message), TEXT_MAX);
			const conversation = (await runtime.conversation(runtime.conversationId, context))!;
			await runtime.commit(async (tx) => {
				if (message !== undefined)
					await recordUsage(
						tx,
						runtime.conversationId,
						"models",
						`${message.provider}/${message.model}`,
						message.usage,
					);
				await conversation.admit(tx, {
					type: "write",
					requestId: `${inboxPlugin.name}:ask-back:${id}`,
					entry: {
						...said({ kind: "asked", name: by.name, about, text, ...(answer === "" ? {} : { answer }) }),
						model: [
							{ role: "user", content: exchangeNote(about, by.name, text, answer), timestamp: runtime.now() },
						],
					},
				});
				return {
					status: "running",
					checkpoint: answer === "" ? FAILED : { phase: "tell", ok: true, text: answer, tries: 0 },
				};
			}, context);
		},
		tell: async (task, runtime, context) => {
			const { ok, text, tries } = task.state.checkpoint;
			const { request, id } = task.input;
			try {
				await chord(
					async (ctx) => (await ctx.get(AskDesk, {})).replied({ request, id, ok, text: cut(text, TEXT_MAX) }, ctx),
					context,
				);
			} catch (error) {
				if (runtime.signal.aborted) throw error;
				if (tries + 1 >= TRIES_MAX) throw error;
				const checkpoint = { phase: "tell", ok, text, tries: tries + 1 } as const;
				return runtime.sleepUntil(runtime.now() + waitFor(tries + 1), checkpoint, context);
			}
			await runtime.commit(() => DONE, context);
		},
	},
	abort: (_task, runtime, context) => runtime.commit(() => ABORTED, context),
});
