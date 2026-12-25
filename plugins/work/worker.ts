import { arr, bool, defineFacet, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	ActivityEntry,
	Idea,
	ProofStatus,
	VerdictDecision,
	WorkBoardId,
	WorkBoardKind,
	WorkItem,
	WorkPriority,
	WorkStage,
} from "./contract.ts";

export default defineFacet((_host, self) => {
	thingTools(self, WorkBoardKind, {
		description:
			"The Work board: file work items, move them through their stages, record a review and a real try by someone else, and collect ideas.",
		tools: () => [
			listTool(),
			createTool(),
			updateStageTool(),
			submitVerdictTool(),
			recordProofTool(),
			setStretchTool(),
			activityTool(),
			addCommentTool(),
			addIdeaTool(),
			listIdeasTool(),
			dispatchTool(),
		],
	});
});

function listTool() {
	return defineTool({
		name: "list",
		description: "Lists work items on the Work board. Defaults to active items only (`includeHistory: false`).",
		parameters: obj({ board: WorkBoardId, includeHistory: opt(bool()) }),
		structuredOutputSchema: obj({ items: arr(WorkItem) }),
		replay: "safe",
		execute: async ({ board, includeHistory }, _api, context) =>
			answered({
				items: await chord(async (ctx) => {
					const reading = await getThingWith(WorkBoardKind, board, "read", ctx);
					const all = reading.items.value;
					return includeHistory ? all : all.filter((i) => i.stage !== "live" && i.stage !== "dropped");
				}, context),
			}),
	});
}

function stripUndefined<T extends Record<string, unknown>>(value: T): T {
	const out: Record<string, unknown> = {};
	for (const [key, val] of Object.entries(value)) {
		if (val !== undefined) out[key] = val;
	}
	return out as T;
}

function createTool() {
	return defineTool({
		name: "create",
		description: "Creates a new work item on the Work board in `wish` stage.",
		parameters: obj({
			board: WorkBoardId,
			title: str({ min: 1, max: 180 }),
			wish: opt(str({ max: 500 })),
			worksWhen: opt(str({ max: 500 })),
			owner: opt(str({ max: 80 })),
			priority: opt(WorkPriority),
			sessionId: opt(str({ max: 120 })),
		}),
		structuredOutputSchema: obj({ item: WorkItem }),
		execute: async ({ board, ...input }, _api, context) =>
			answered({
				item: await chord(
					async (ctx) =>
						(await getThingWith(WorkBoardKind, board, "write", ctx)).createItem(stripUndefined(input), ctx),
					context,
				),
			}),
	});
}

function updateStageTool() {
	return defineTool({
		name: "update-stage",
		description:
			"Moves a work item to a new stage. Moving to `live` requires both a passing verdict and `proof.status === 'works'`.",
		parameters: obj({
			board: WorkBoardId,
			id: str({ min: 1, max: 80 }),
			stage: WorkStage,
			owner: opt(str({ max: 80 })),
		}),
		structuredOutputSchema: obj({ item: WorkItem }),
		execute: async ({ board, ...input }, _api, context) =>
			answered({
				item: await chord(
					async (ctx) =>
						(await getThingWith(WorkBoardKind, board, "write", ctx)).updateStage(stripUndefined(input), ctx),
					context,
				),
			}),
	});
}

function submitVerdictTool() {
	return defineTool({
		name: "submit-verdict",
		description:
			"Submits a structured Reviewer Verdict (`pass` | `must_fix` | `blocked`). Reviewer must differ from owner.",
		parameters: obj({
			board: WorkBoardId,
			id: str({ min: 1, max: 80 }),
			decision: VerdictDecision,
			by: str({ min: 1, max: 80 }),
			summary: str({ min: 1, max: 400 }),
			findings: opt(arr(str({ max: 300 }))),
		}),
		structuredOutputSchema: obj({ item: WorkItem }),
		execute: async ({ board, ...input }, _api, context) =>
			answered({
				item: await chord(
					async (ctx) =>
						(await getThingWith(WorkBoardKind, board, "write", ctx)).submitVerdict(stripUndefined(input), ctx),
					context,
				),
			}),
	});
}

function recordProofTool() {
	return defineTool({
		name: "record-proof",
		description:
			"Records an independent Tester's real-try proof (`works` | `fails`). Tester must differ from owner and reviewer.",
		parameters: obj({
			board: WorkBoardId,
			id: str({ min: 1, max: 80 }),
			status: ProofStatus,
			by: str({ min: 1, max: 80 }),
			note: str({ min: 1, max: 500 }),
		}),
		structuredOutputSchema: obj({ item: WorkItem }),
		execute: async ({ board, ...input }, _api, context) =>
			answered({
				item: await chord(
					async (ctx) => (await getThingWith(WorkBoardKind, board, "write", ctx)).recordProof(input, ctx),
					context,
				),
			}),
	});
}

function setStretchTool() {
	return defineTool({
		name: "set-stretch",
		description: "Sets a work item's stretch line: what a deeper fix than the asked one would be.",
		parameters: obj({
			board: WorkBoardId,
			id: str({ min: 1, max: 80 }),
			stretch: str({ min: 1, max: 600 }),
		}),
		structuredOutputSchema: obj({ item: WorkItem }),
		execute: async ({ board, ...input }, _api, context) =>
			answered({
				item: await chord(
					async (ctx) => (await getThingWith(WorkBoardKind, board, "write", ctx)).setStretch(input, ctx),
					context,
				),
			}),
	});
}

function activityTool() {
	return defineTool({
		name: "activity",
		description: "Returns the activity timeline for a work item (or all items if no itemId given).",
		parameters: obj({
			board: WorkBoardId,
			itemId: opt(str({ max: 80 })),
		}),
		structuredOutputSchema: obj({ entries: arr(ActivityEntry) }),
		replay: "safe",
		execute: async ({ board, itemId }, _api, context) =>
			answered({
				entries: await chord(
					async (ctx) =>
						(await getThingWith(WorkBoardKind, board, "read", ctx)).getActivity(
							itemId !== undefined ? { itemId } : {},
							ctx,
						),
					context,
				),
			}),
	});
}

function addCommentTool() {
	return defineTool({
		name: "add-comment",
		description: "Adds a comment or question on a work item, visible in its activity timeline.",
		parameters: obj({
			board: WorkBoardId,
			itemId: str({ min: 1, max: 80 }),
			by: str({ min: 1, max: 80 }),
			text: str({ min: 1, max: 400 }),
		}),
		structuredOutputSchema: obj({ entry: ActivityEntry }),
		execute: async ({ board, ...input }, _api, context) =>
			answered({
				entry: await chord(
					async (ctx) => (await getThingWith(WorkBoardKind, board, "write", ctx)).addComment(input, ctx),
					context,
				),
			}),
	});
}

function addIdeaTool() {
	return defineTool({
		name: "add-idea",
		description: "Logs an idea without starting it.",
		parameters: obj({
			board: WorkBoardId,
			bot: str({ min: 1, max: 80 }),
			jobId: opt(str({ max: 80 })),
			idea: str({ min: 1, max: 600 }),
		}),
		structuredOutputSchema: obj({ idea: Idea }),
		execute: async ({ board, ...input }, _api, context) =>
			answered({
				idea: await chord(
					async (ctx) =>
						(await getThingWith(WorkBoardKind, board, "write", ctx)).addIdea(stripUndefined(input), ctx),
					context,
				),
			}),
	});
}

function listIdeasTool() {
	return defineTool({
		name: "list-ideas",
		description: "Lists the ideas.",
		parameters: obj({ board: WorkBoardId }),
		structuredOutputSchema: obj({ ideas: arr(Idea) }),
		replay: "safe",
		execute: async ({ board }, _api, context) =>
			answered({
				ideas: await chord(
					async (ctx) => (await getThingWith(WorkBoardKind, board, "read", ctx)).ideas.value,
					context,
				),
			}),
	});
}

function dispatchTool() {
	return defineTool({
		name: "dispatch",
		description: "Sends a work item to a session's agent as a message. Only to a session the caller may send to.",
		parameters: obj({
			board: WorkBoardId,
			id: str({ min: 1, max: 80 }),
			sessionId: str({ min: 1, max: 120 }),
			role: opt(str({ max: 80 })),
		}),
		structuredOutputSchema: obj({ item: WorkItem }),
		execute: async ({ board, ...input }, _api, context) =>
			answered({
				item: await chord(
					async (ctx) =>
						(await getThingWith(WorkBoardKind, board, "write", ctx)).dispatchItem(stripUndefined(input), ctx),
					context,
				),
			}),
	});
}
