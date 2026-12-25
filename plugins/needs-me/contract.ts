import {
	arr,
	bool,
	type EpochMs,
	type IdOf,
	int,
	invalid,
	type JsonValue,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	type RequestId,
	Server,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { inboxPlugin } from "./plugin.ts";

export const InboxView = inboxPlugin.view("feed");

/**
 * Holds nothing: it gives the feed an address at Root, and agents below it the `ask` tool. Each reader sees their own
 * requests, read from the Inbox itself.
 */
export const InboxKind = inboxPlugin.thing("feed", {
	version: 1,
	state: {},
	methods: {},
	ticks: {
		open: { label: messages.message("tickOpen"), for: "people", atLeast: viewer },
		ask: { label: messages.message("tickAsk"), for: "agents", atLeast: viewer },
	},
	input: obj({}),
	seed: { name: "Needs Me", input: {} },
});

export type InboxId = IdOf<typeof InboxKind>;

export const QUESTION_MAX = 4000;
export const TEXT_MAX = 4000;
const Choice = str({ min: 1, max: 400 });

export const ASK_FIELDS = { question: str({ min: 1, max: QUESTION_MAX }), choices: arr(Choice, { min: 2, max: 10 }) };
export const AskInput = obj({ question: ASK_FIELDS.question, choices: opt(ASK_FIELDS.choices) });
export type AskValue = Static<typeof AskInput>;
export const AskAnswer = obj({ choice: opt(Choice), text: opt(str({ min: 1, max: TEXT_MAX })) });

/**
 * An agent's question to a person: a choice, words of their own, or both, as one answer. No notice, which would carry only
 * a status: the task that raised it tells the agent the whole answer (`tasks.ts`).
 */
export const AskRequest = inboxPlugin.request("ask", {
	version: 1,
	input: AskInput,
	answer: AskAnswer,
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("askTitle"),
	describe: ({ question }) => question,
	validateAnswer: ({ choices }, { choice, text }) => {
		if (choice === undefined && !text?.trim()) throw invalid("args", "Choose an answer or write one.");
		if (choice !== undefined && !choices?.includes(choice))
			throw invalid("args", "Choose one of the offered answers.");
	},
});

export const RequestKey = str<RequestId>({ min: 1, max: 200 });

export const AskState = oneOf("waiting", "answered", "failed");

/** One question back about a request, and the agent's answer once it is there. */
export const Exchange = obj({
	id: str({ min: 1, max: 100 }),
	name: str(),
	text: str(),
	at: int<EpochMs>(),
	state: AskState,
	answer: str(),
});
export type Exchange = Static<typeof Exchange>;

/**
 * What people asked back about a request that waits, for those who may read it. It never touches the request: asking
 * neither answers, declines nor approves it. Every call checks the caller again, as the request itself does.
 */
export const AskBack = inboxPlugin.remote("ask-back", {
	version: 1,
	params: { request: RequestKey },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { revision: str() },
	methods: {
		/** The exchange so far, and whether the caller may ask now. */
		read: method(obj({}), obj({ canAsk: bool(), exchange: arr(Exchange) })),
		/** Asks the agent that raised the request. The same `id` again asks nothing new. */
		ask: method(obj({ id: str({ min: 8, max: 100 }), text: str({ min: 1, max: TEXT_MAX }) }), nul()),
	},
});

/** What a person said about a request, as the transcript draws it. */
export type SaidEntry = {
	readonly kind: "answered" | "declined" | "expired" | "asked";
	readonly name: string;
	readonly about: string;
	readonly choice?: string;
	readonly text?: string;
	/** The answer given for a busy agent. */
	readonly answer?: string;
};
export const Said = inboxPlugin.entry<SaidEntry & JsonValue>("said");
