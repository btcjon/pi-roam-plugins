import {
	arr,
	editor,
	type IdOf,
	method,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { workPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const WorkBoardView = workPlugin.view("board");

export const WorkStage = oneOf("wish", "building", "review", "real_try", "live", "blocked", "dropped");
export type WorkStageValue = Static<typeof WorkStage>;

export const WorkPriority = oneOf("high", "normal", "low");
export const VerdictDecision = oneOf("pass", "must_fix", "blocked");
export const ProofStatus = oneOf("not_tried", "works", "fails");
export const IdeaState = oneOf("open", "promoted", "parked");

export const WorkVerdict = obj({
	decision: VerdictDecision,
	by: str({ min: 1, max: 80 }),
	summary: str({ min: 1, max: 400 }),
	findings: arr(str({ max: 300 })),
	at: str(),
});

export const WorkProof = obj({
	status: ProofStatus,
	by: opt(str({ max: 80 })),
	note: opt(str({ max: 500 })),
	at: opt(str()),
});

export const WorkItem = obj({
	id: str({ min: 1, max: 80 }),
	title: str({ min: 1, max: 180 }),
	wish: str({ max: 500 }),
	worksWhen: str({ max: 500 }),
	stretch: opt(str({ max: 600 })),
	stage: WorkStage,
	priority: WorkPriority,
	owner: str({ max: 80 }),
	reviewer: opt(str({ max: 80 })),
	tester: opt(str({ max: 80 })),
	verdict: opt(WorkVerdict),
	proof: WorkProof,
	sessionId: opt(str({ max: 120 })),
	createdAt: str(),
	updatedAt: str(),
});

export type WorkItemValue = Static<typeof WorkItem>;

export const ActivityEntry = obj({
	id: str({ min: 1, max: 80 }),
	itemId: str({ min: 1, max: 80 }),
	action: str({ min: 1, max: 60 }),
	by: str({ min: 1, max: 80 }),
	detail: str({ max: 400 }),
	at: str(),
});

export type ActivityEntryValue = Static<typeof ActivityEntry>;

export const Idea = obj({
	id: str({ min: 1, max: 80 }),
	bot: str({ min: 1, max: 80 }),
	jobId: opt(str({ max: 80 })),
	idea: str({ min: 1, max: 600 }),
	state: IdeaState,
	createdAt: str(),
});

export type IdeaValue = Static<typeof Idea>;

export const WorkBoardKind = workPlugin.thing("board", {
	version: 1,
	make: { atLeast: editor },
	state: {
		items: arr(WorkItem),
		ideas: arr(Idea),
	},
	methods: {
		createItem: method(
			obj({
				title: str({ min: 1, max: 180 }),
				wish: opt(str({ max: 500 })),
				worksWhen: opt(str({ max: 500 })),
				owner: opt(str({ max: 80 })),
				priority: opt(WorkPriority),
				sessionId: opt(str({ max: 120 })),
			}),
			WorkItem,
		),
		updateStage: method(
			obj({
				id: str({ min: 1, max: 80 }),
				stage: WorkStage,
				owner: opt(str({ max: 80 })),
			}),
			WorkItem,
		),
		submitVerdict: method(
			obj({
				id: str({ min: 1, max: 80 }),
				decision: VerdictDecision,
				by: str({ min: 1, max: 80 }),
				summary: str({ min: 1, max: 400 }),
				findings: opt(arr(str({ max: 300 }))),
			}),
			WorkItem,
		),
		recordProof: method(
			obj({
				id: str({ min: 1, max: 80 }),
				status: ProofStatus,
				by: str({ min: 1, max: 80 }),
				note: str({ min: 1, max: 500 }),
			}),
			WorkItem,
		),
		addIdea: method(
			obj({
				bot: str({ min: 1, max: 80 }),
				jobId: opt(str({ max: 80 })),
				idea: str({ min: 1, max: 600 }),
			}),
			Idea,
		),
		setIdeaState: method(
			obj({
				id: str({ min: 1, max: 80 }),
				state: IdeaState,
			}),
			Idea,
		),
		dispatchItem: method(
			obj({
				id: str({ min: 1, max: 80 }),
				sessionId: str({ min: 1, max: 120 }),
				role: opt(str({ max: 80 })),
			}),
			WorkItem,
		),
		setStretch: method(
			obj({
				id: str({ min: 1, max: 80 }),
				stretch: str({ min: 1, max: 600 }),
			}),
			WorkItem,
		),
		addComment: method(
			obj({
				itemId: str({ min: 1, max: 80 }),
				by: str({ min: 1, max: 80 }),
				text: str({ min: 1, max: 400 }),
			}),
			ActivityEntry,
		),
		getActivity: method(obj({ itemId: opt(str({ max: 80 })) }), arr(ActivityEntry)),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["items", "ideas", "getActivity"], atLeast: viewer },
		write: {
			label: messages.message("tickWrite"),
			gives: [
				"read",
				"createItem",
				"updateStage",
				"submitVerdict",
				"recordProof",
				"addIdea",
				"setIdeaState",
				"dispatchItem",
				"setStretch",
				"addComment",
			],
			atLeast: participant,
		},
	},
	seed: { name: "Work", input: {} },
});

export type WorkBoardId = IdOf<typeof WorkBoardKind>;
export const WorkBoardId = str<WorkBoardId>();
