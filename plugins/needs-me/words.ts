// What the agent and the card are told, as plain functions. Types only from Pi Roam, so plain node tests it.

import type { Message } from "@earendil-works/pi-roam/v1/worker";

export const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

const quoted = (question: string) => `“${cut(question.replace(/\s+/gu, " ").trim(), 200)}”`;

/** A person's answer as one message: the choice and the note together. */
export function answerWords(
	question: string,
	{ choice, text }: { readonly choice?: string; readonly text?: string },
): string {
	const note = text?.trim();
	return [
		`Answer to your question ${quoted(question)}`,
		...(choice === undefined ? [] : [`Choice: ${choice}`]),
		...(note ? [`${choice === undefined ? "Answer" : "Note"}: ${note}`] : []),
	].join("\n");
}

export function declineWords(question: string, why?: string): string {
	return `I decline to answer your question ${quoted(question)}${why?.trim() ? `: ${why.trim()}` : ""}`;
}

export const expiredWords = (question: string) =>
	`Nobody answered your question ${quoted(question)} in time. It is closed.`;

/** A person's question back, to an agent that is free to answer it in its conversation. */
export function askBackWords(card: string, text: string): string {
	return `${text}\n\n(I ask this about your open request ${quoted(card)}. It is not my answer: the request stays open. Your reply to this message shows on its card, so just reply; don't ask the request again.)`;
}

/** What a busy or parked agent is told afterwards. */
export function exchangeNote(card: string, name: string, text: string, answer: string): string {
	return [
		`While you were busy, ${name} asked about your open request ${quoted(card)}: ${text}`,
		answer === "" ? "They got no answer yet." : `They were answered for you, from this conversation: ${answer}`,
		"This neither answered nor approved the request.",
	].join("\n");
}

export const SIDE_PROMPT =
	"You are the agent of the conversation below. You asked a person for a decision and wait for it. Before deciding, they ask you something. Answer them in a few short plain sentences, from the conversation alone. You can't use tools or do anything now. When you don't know, say so and say what you would check. Never say or imply that anything was approved, sent or done because of this question.";

const PART_MAX = 2000;
const TALK_MAX = 60_000;

/** The newest part of a conversation as text, without the agent's thinking. */
export function talkOf(messages: readonly Message[], max = TALK_MAX): string {
	const kept: string[] = [];
	let size = 0;
	for (const message of messages.toReversed()) {
		const parts =
			typeof message.content === "string" ? [{ type: "text" as const, text: message.content }] : message.content;
		const words = parts.flatMap((part) =>
			part.type === "text"
				? [cut(part.text, message.role === "toolResult" ? PART_MAX : PART_MAX * 4)]
				: part.type === "toolCall"
					? [`[calls ${part.name}: ${cut(JSON.stringify(part.arguments), PART_MAX)}]`]
					: [],
		);
		if (words.length === 0) continue;
		const line = `${{ user: "To you", assistant: "You", toolResult: "Tool result" }[message.role as "user"] ?? message.role}: ${words.join("\n")}`;
		if (size + line.length > max) break;
		size += line.length;
		kept.push(line);
	}
	return kept.reverse().join("\n\n");
}

export function sidePrompt({
	talk,
	card,
	name,
	text,
}: {
	readonly talk: string;
	readonly card: string;
	readonly name: string;
	readonly text: string;
}): string {
	return `<conversation>\n${talk}\n</conversation>\n\n<your-open-request>\n${card}\n</your-open-request>\n\n${name} asks:\n${text}`;
}
