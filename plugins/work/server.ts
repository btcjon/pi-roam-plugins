import {
	arr,
	BACKGROUND_CONTEXT,
	type Ctx,
	defineFacet,
	forbidden,
	type PiRoamPrincipal,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import { callerKey, ServerRuntime, SessionAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActivityEntry,
	type ActivityEntryValue,
	Idea,
	type IdeaValue,
	WorkBoardKind,
	WorkItem,
	type WorkItemValue,
} from "./contract.ts";
import { workPlugin } from "./plugin.ts";

function stripUndefinedDeep<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
	}
	if (value && typeof value === "object") {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value)) {
			if (v !== undefined) out[k] = stripUndefinedDeep(v);
		}
		return out as T;
	}
	return value;
}

const Items = workPlugin.thingValue(WorkBoardKind, "items", {
	version: 2,
	schema: arr(WorkItem),
	empty: [],
	migrate: (old) => stripUndefinedDeep(old as WorkItemValue[]),
});

const Ideas = workPlugin.thingValue(WorkBoardKind, "ideas", {
	version: 1,
	schema: arr(Idea),
	empty: [],
});

const Activity = workPlugin.thingValue(WorkBoardKind, "activity", {
	version: 1,
	schema: arr(ActivityEntry),
	empty: [],
});

function makeId(existing: readonly WorkItemValue[]): string {
	const d = new Date();
	const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
	const prefix = `WI-${ymd}-`;
	let n = existing.length + 1;
	while (existing.some((it) => it.id === `${prefix}${String(n).padStart(3, "0")}`)) n += 1;
	return `${prefix}${String(n).padStart(3, "0")}`;
}

function makeIdeaId(existing: readonly IdeaValue[]): string {
	let n = existing.length + 1;
	while (existing.some((it) => it.id === `BI-${String(n).padStart(3, "0")}`)) n += 1;
	return `BI-${String(n).padStart(3, "0")}`;
}

function readCurrentArray<T>(handle: { readonly value: unknown }): readonly T[] {
	const v = handle.value;
	if (Array.isArray(v)) return v as readonly T[];
	if (v && typeof v === "object" && "value" in v) {
		const inner = (v as { readonly value: unknown }).value;
		if (Array.isArray(inner)) return inner as readonly T[];
	}
	return [];
}

/**
 * Throws unless the caller may send to `session`'s agent. The brief goes out as this plugin, so without this whoever may
 * write on the board could write into any session of the Pi.
 */
async function mustMaySend(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { principal } = ctx;
	if (principal === undefined) throw forbidden("work: no caller");
	if (principal.kind === "server" || (principal.kind === "worker" && principal.session === session)) return;
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	try {
		const answer = await until(access.answer, (now) => now !== undefined, ctx);
		if (answer?.ticks.includes("send") !== true) throw forbidden("work: you may not send to this session's agent");
	} finally {
		access.release();
	}
}

export default defineFacet((host) => {
	thingServer(host, WorkBoardKind, {
		values: [Items, Ideas, Activity],
		implement: ({ thing, self }) => {
			const items = Items.at(self, thing);
			const ideas = Ideas.at(self, thing);
			const activity = Activity.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			const appendActivity = async (
				itemId: string,
				action: string,
				by: string,
				detail: string,
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				const now = new Date().toISOString();
				try {
					await activity.update(
						(prev) => [{ id: `ACT-${Date.now()}`, itemId, action, by, detail, at: now }, ...prev].slice(0, 200),
						ctx,
					);
				} catch {
					// Activity logging is best-effort and must never fail the primary work mutation.
				}
			};

			return {
				items: () => items.value,
				ideas: () => ideas.value,

				createItem: async (input, ctx) => {
					const now = new Date().toISOString();
					let created: WorkItemValue | undefined;
					await items.update((prev) => {
						const item: WorkItemValue = stripUndefinedDeep({
							id: makeId(prev),
							title: input.title.trim(),
							wish: (input.wish ?? "").trim(),
							worksWhen: (input.worksWhen ?? "").trim(),
							stage: "wish",
							priority: input.priority ?? "normal",
							owner: (input.owner ?? "Unassigned").trim() || "Unassigned",
							proof: { status: "not_tried" },
							...(input.sessionId ? { sessionId: input.sessionId } : {}),
							createdAt: now,
							updatedAt: now,
						});
						created = stripUndefinedDeep(item);
						return [item, ...stripUndefinedDeep(prev)];
					}, ctx);
					if (!created) {
						throw new Error("items.update completed without running updater callback");
					}
					await appendActivity(created.id, "created", created.owner, `Created: ${created.title}`, ctx);
					return created;
				},
				updateStage: async ({ id, stage, owner }, ctx) => {
					const now = new Date().toISOString();
					let updated: WorkItemValue | undefined;
					await items.update(
						(prev) =>
							prev.map((it) => {
								if (it.id !== id) return stripUndefinedDeep(it);
								if (stage === "live") {
									if (it.verdict?.decision !== "pass") {
										throw new Error("Cannot mark live without a passing Reviewer Verdict.");
									}
									if (it.proof.status !== "works") {
										throw new Error("Cannot mark live until a real try records proof: works.");
									}
								}
								const next = stripUndefinedDeep({
									...it,
									stage,
									...(owner ? { owner: owner.trim() } : {}),
									updatedAt: now,
								});
								updated = stripUndefinedDeep(next);
								return next;
							}),
						ctx,
					);
					if (!updated) throw new Error(`Work item not found: ${id}`);
					await appendActivity(
						id,
						`stage→${stage}`,
						owner?.trim() || updated.owner,
						`Stage changed to ${stage}`,
						ctx,
					);
					return updated;
				},
				submitVerdict: async ({ id, decision, by, summary, findings }, ctx) => {
					const now = new Date().toISOString();
					let updated: WorkItemValue | undefined;
					await items.update(
						(prev) =>
							prev.map((it) => {
								if (it.id !== id) return stripUndefinedDeep(it);
								const reviewer = by.trim();
								if (reviewer.toLowerCase() === it.owner.trim().toLowerCase()) {
									throw new Error(
										"Independent review required: reviewer cannot be the same as the builder/owner.",
									);
								}
								const nextStage: WorkItemValue["stage"] =
									decision === "pass" ? "real_try" : decision === "must_fix" ? "building" : "blocked";
								const next = stripUndefinedDeep({
									...it,
									reviewer,
									stage: nextStage,
									verdict: {
										decision,
										by: reviewer,
										summary: summary.trim(),
										findings: (findings ?? []).map((f) => f.trim()).filter(Boolean),
										at: now,
									},
									updatedAt: now,
								});
								updated = stripUndefinedDeep(next);
								return next;
							}),
						ctx,
					);
					if (!updated) throw new Error(`Work item not found: ${id}`);
					await appendActivity(id, `verdict:${decision}`, by.trim(), summary.trim(), ctx);
					return updated;
				},
				recordProof: async ({ id, status, by, note }, ctx) => {
					const now = new Date().toISOString();
					let updated: WorkItemValue | undefined;
					await items.update(
						(prev) =>
							prev.map((it) => {
								if (it.id !== id) return stripUndefinedDeep(it);
								const tester = by.trim();
								if (tester.toLowerCase() === it.owner.trim().toLowerCase()) {
									throw new Error("Independent real try required: tester cannot be the builder/owner.");
								}
								if (it.reviewer && tester.toLowerCase() === it.reviewer.trim().toLowerCase()) {
									throw new Error("Independent real try required: tester cannot be the reviewer.");
								}
								const nextStage: WorkItemValue["stage"] =
									status === "works" && it.verdict?.decision === "pass"
										? "live"
										: status === "fails"
											? "building"
											: it.stage;
								const next = stripUndefinedDeep({
									...it,
									tester,
									stage: nextStage,
									proof: {
										status,
										by: tester,
										note: note.trim(),
										at: now,
									},
									updatedAt: now,
								});
								updated = stripUndefinedDeep(next);
								return next;
							}),
						ctx,
					);
					if (!updated) throw new Error(`Work item not found: ${id}`);
					await appendActivity(id, `proof:${status}`, by.trim(), note.trim(), ctx);
					return updated;
				},
				addIdea: async ({ bot, jobId, idea }, ctx) => {
					const now = new Date().toISOString();
					let created!: IdeaValue;
					await ideas.update((prev) => {
						const item = stripUndefinedDeep({
							id: makeIdeaId(prev),
							bot: bot.trim(),
							...(jobId?.trim() ? { jobId: jobId.trim() } : {}),
							idea: idea.trim(),
							state: "open" as const,
							createdAt: now,
						});
						created = stripUndefinedDeep(item);
						return [item, ...stripUndefinedDeep(prev)];
					}, ctx);
					return created;
				},
				setIdeaState: async ({ id, state }, ctx) => {
					let updated: IdeaValue | undefined;
					await ideas.update(
						(prev) =>
							prev.map((it) => {
								if (it.id !== id) return stripUndefinedDeep(it);
								const next = stripUndefinedDeep({ ...it, state });
								updated = stripUndefinedDeep(next);
								return next;
							}),
						ctx,
					);
					if (!updated) throw new Error(`Idea not found: ${id}`);
					return updated;
				},
				setStretch: async ({ id, stretch }, ctx) => {
					const now = new Date().toISOString();
					let updated: WorkItemValue | undefined;
					await items.update(
						(prev) =>
							prev.map((it) => {
								if (it.id !== id) return stripUndefinedDeep(it);
								const next = stripUndefinedDeep({ ...it, stretch: stretch.trim(), updatedAt: now });
								updated = stripUndefinedDeep(next);
								return next;
							}),
						ctx,
					);
					if (!updated) throw new Error(`Work item not found: ${id}`);
					await appendActivity(id, "stretch", "system", stretch.trim().slice(0, 200), ctx);
					return updated;
				},
				addComment: async ({ itemId, by, text }, ctx) => {
					const list = readCurrentArray<WorkItemValue>(items);
					if (!list.some((it) => it.id === itemId)) throw new Error(`Work item not found: ${itemId}`);
					const now = new Date().toISOString();
					const entry: ActivityEntryValue = {
						id: `ACT-${Date.now()}`,
						itemId,
						action: "comment",
						by: by.trim(),
						detail: text.trim(),
						at: now,
					};
					await activity.update((prev) => [entry, ...prev].slice(0, 200), ctx);
					return entry;
				},
				getActivity: async ({ itemId }) => {
					const all = readCurrentArray<ActivityEntryValue>(activity);
					if (itemId) return all.filter((e) => e.itemId === itemId);
					return [...all];
				},
				dispatchItem: async ({ id, sessionId, role }, ctx) => {
					const session = sessionId.trim() as SessionId;
					await mustMaySend(session, ctx);
					const list = readCurrentArray<WorkItemValue>(items);
					const item = list.find((it) => it.id === id);
					if (!item) throw new Error(`Work item not found: ${id}`);

					const roleLabel = role?.trim() || item.owner || "you";
					const brief = [
						`[Work item ${item.id}]`,
						`Assigned to: ${roleLabel}`,
						`Title: ${item.title}`,
						`Stage: ${item.stage} · Priority: ${item.priority}`,
						item.wish ? `Wish: ${item.wish}` : "",
						item.worksWhen ? `Works when: ${item.worksWhen}` : "",
						"",
						"Update this item with the btcjon__work__board__* tools as you go. Ask a person before anything that can't be undone or that leaves this Pi.",
					]
						.filter(Boolean)
						.join("\n");

					await runtime.value.host.root(async (root) => {
						const control = await root.get(SessionControl, { session });
						await control.send(
							{
								text: brief,
								author: { kind: "plugin", plugin: workPlugin.name, name: `Work ${item.id}` },
								requestId: `btcjon-work:${item.id}:${Date.now()}`,
								whenBusy: "followUp",
							},
							root,
						);
					}, BACKGROUND_CONTEXT);

					const now = new Date().toISOString();
					let updated: WorkItemValue | undefined;
					await items.update(
						(prev) =>
							prev.map((it) => {
								if (it.id !== id) return stripUndefinedDeep(it);
								const next = stripUndefinedDeep({
									...it,
									sessionId: session,
									owner: role?.trim() ? role.trim() : it.owner,
									stage: it.stage === "wish" ? "building" : it.stage,
									updatedAt: now,
								});
								updated = stripUndefinedDeep(next);
								return next;
							}),
						ctx,
					);
					if (!updated) throw new Error(`Work item not found: ${id}`);
					return updated;
				},
			};
		},
	});
});
