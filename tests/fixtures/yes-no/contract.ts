import { bool, obj, opt, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { yesNoPlugin } from "./plugin.ts";

const messages = yesNoPlugin.messages({ en: { ask: "Ask yes or no", title: "Yes or no" } });

export const YesNo = yesNoPlugin.request("yes-no", {
	version: 1,
	input: obj({ question: str({ min: 1, max: 200 }) }),
	answer: obj({ approved: bool(), note: opt(str({ max: 200 })) }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("title"),
	describe: ({ question }) => question,
});

export const GateKind = yesNoPlugin.thing("gate", {
	version: 1,
	state: {},
	methods: {},
	ticks: { ask: { label: messages.message("ask"), for: "agents", atLeast: viewer } },
	input: obj({}),
	seed: { name: "Yes or no", input: {} },
});
