// What the plugin's own server and worker share. No page and no other plugin holds it.

import {
	bool,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AskAnswer, RequestKey, TEXT_MAX } from "./contract.ts";
import { inboxPlugin } from "./plugin.ts";

export const Asker = obj({ person: PersonId, name: str() });
export type AskerValue = Static<typeof Asker>;

/** A session's worker, for the server alone: it takes a person's question to the agent that raised a request. */
export const AskAgent = inboxPlugin.remote("ask-agent", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		ask: method(
			obj({
				id: str(),
				request: RequestKey,
				conversation: ConversationKey,
				by: Asker,
				text: str({ max: TEXT_MAX }),
				/** The request in one line, and all it says. */
				about: str(),
				card: str(),
			}),
			nul(),
		),
	},
});

/** The server, for a session's worker: only about requests of that session. */
export const AskDesk = inboxPlugin.remote("ask-desk", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		/** How the session's request ended, and who ended it. */
		outcome: method(
			obj({ request: RequestKey }),
			obj({
				kind: oneOf("open", "resolved", "declined", "expired", "closed", "gone"),
				by: opt(Asker),
				answer: opt(AskAnswer),
				why: opt(str()),
			}),
		),
		/** The agent's answer to question `id`, shown on the card. */
		replied: method(obj({ request: RequestKey, id: str(), ok: bool(), text: str({ max: TEXT_MAX }) }), nul()),
	},
});
