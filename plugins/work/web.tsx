import { defineFacet, PI_WORKSPACE, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	AutoAwesomeIcon,
	BoltIcon,
	ChatBubbleIcon,
	CheckIcon,
	CloseIcon,
	ErrorLine,
	ExpandMoreIcon,
	navigate,
	pageHold,
	TaskAltIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useLinks,
	useMe,
	useMessages,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type ButtonHTMLAttributes,
	type FormEvent,
	type InputHTMLAttributes,
	type KeyboardEvent,
	type MouseEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useState,
} from "react";
import {
	type ActivityEntryValue,
	type WorkBoardId,
	WorkBoardKind,
	WorkBoardView,
	type WorkItemValue,
	type WorkStageValue,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { keepReading, offerBeside, takeWorkPress } from "./open-beside.ts";
import { WorkPane } from "./web-plugin.ts";
import styles from "./work.module.css";

/* ------------------------------------------------------------------ */
/*  Constants & helpers                                                */
/* ------------------------------------------------------------------ */

const BOARD_READ = ["items", "ideas"] as const;
const WS_CHILDREN = ["children"] as const;

const STAGE_LABEL: Record<WorkStageValue, string> = {
	wish: "Wish",
	building: "Building",
	review: "Review",
	real_try: "Real try",
	live: "Live",
	blocked: "Blocked",
	dropped: "Dropped",
};

const STAGE_SHORT: Record<WorkStageValue, string> = {
	wish: "Wish",
	building: "Build",
	review: "Review",
	real_try: "Try",
	live: "Live",
	blocked: "Blocked",
	dropped: "Drop",
};

const PROGRESS_STAGES: readonly WorkStageValue[] = ["blocked", "wish", "building", "review", "real_try", "live"];

const STAGE_SORT: Record<WorkStageValue, number> = {
	blocked: 0,
	real_try: 1,
	review: 2,
	building: 3,
	wish: 4,
	live: 5,
	dropped: 6,
};

const PRIORITY_SORT: Record<WorkItemValue["priority"], number> = {
	high: 0,
	normal: 1,
	low: 2,
};

function isActive(stage: WorkStageValue): boolean {
	return stage !== "live" && stage !== "dropped";
}

function sortWorkItems(list: readonly WorkItemValue[]): WorkItemValue[] {
	return [...list].sort((a, b) => {
		if (a.stage === "blocked" && b.stage !== "blocked") return -1;
		if (b.stage === "blocked" && a.stage !== "blocked") return 1;
		const pDiff = PRIORITY_SORT[a.priority] - PRIORITY_SORT[b.priority];
		if (pDiff !== 0) return pDiff;
		const sDiff = STAGE_SORT[a.stage] - STAGE_SORT[b.stage];
		if (sDiff !== 0) return sDiff;
		return b.updatedAt.localeCompare(a.updatedAt);
	});
}

function formatShortTime(iso: string): string {
	const d = Date.parse(iso);
	if (Number.isNaN(d)) return iso.replace("T", " ").slice(0, 16);
	const diffSec = Math.max(0, Math.floor((Date.now() - d) / 1000));
	if (diffSec < 60) return "just now";
	if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
	if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
	if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
	return iso.slice(5, 10);
}

/* ------------------------------------------------------------------ */
/*  Compact utility components                                         */
/* ------------------------------------------------------------------ */

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
	readonly tone?: "accent" | "soft" | "ghost" | "danger";
	readonly icon?: ReactNode;
	readonly pending?: boolean;
};

function Btn({ tone = "ghost", icon, pending = false, disabled, children, ...rest }: BtnProps) {
	return (
		<button
			type="button"
			{...rest}
			aria-busy={pending || undefined}
			className={styles.btn}
			data-tone={tone}
			disabled={disabled || pending}
		>
			{icon}
			{children}
		</button>
	);
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
	readonly onValueChange: (value: string) => void;
};

function Field({ onValueChange, ...rest }: FieldProps) {
	return (
		<input
			aria-label={rest.placeholder}
			autoComplete="off"
			type="text"
			{...rest}
			className={styles.field}
			onChange={(e) => onValueChange(e.target.value)}
		/>
	);
}

function CopyId({ id }: { readonly id: string }) {
	const [copied, setCopied] = useState(false);
	const handleCopy = useCallback(
		(e: MouseEvent<HTMLButtonElement>) => {
			e.stopPropagation();
			void navigator.clipboard.writeText(id).then(() => {
				setCopied(true);
				setTimeout(() => setCopied(false), 1400);
			});
		},
		[id],
	);
	return (
		<button
			aria-label={`Copy ID ${id}`}
			className={styles.copyId}
			data-copied={copied ? "" : undefined}
			onClick={handleCopy}
			title={`Copy ${id}`}
			type="button"
		>
			{copied ? (
				<>
					<CheckIcon aria-hidden="true" />
					copied
				</>
			) : (
				id
			)}
		</button>
	);
}

function ProgressStrip({ items }: { readonly items: readonly WorkItemValue[] }) {
	const tracked = items.filter((i) => i.stage !== "dropped");
	const total = tracked.length;
	const counts = Object.fromEntries(
		PROGRESS_STAGES.map((s) => [s, tracked.filter((i) => i.stage === s).length]),
	) as Record<WorkStageValue, number>;
	const nonZero = PROGRESS_STAGES.filter((s) => counts[s] > 0);
	const triedWorks = items.filter((i) => i.proof.status === "works").length;
	const triedFails = items.filter((i) => i.proof.status === "fails").length;
	const passRate = triedWorks + triedFails > 0 ? Math.round((triedWorks / (triedWorks + triedFails)) * 100) : null;

	return (
		<div className={styles.progress}>
			<div aria-label="Work pipeline progress" className={styles.progressTrack} role="img">
				{total > 0
					? nonZero.map((s) => (
							<div
								className={styles.progressSeg}
								data-stage={s}
								key={s}
								style={{ flex: counts[s] }}
								title={`${STAGE_LABEL[s]}: ${counts[s]}`}
							/>
						))
					: null}
			</div>
			<div className={styles.progressLegend}>
				<div className={styles.legendItems}>
					{nonZero.length > 0 ? (
						nonZero.map((s) => (
							<span className={styles.legendItem} key={s}>
								<span className={styles.stageDot} data-stage={s} />
								{counts[s]} {STAGE_SHORT[s]}
							</span>
						))
					) : (
						<span className={styles.legendItem}>0 tracked</span>
					)}
				</div>
				{passRate !== null ? <span>{passRate}% try pass</span> : null}
			</div>
		</div>
	);
}

/* ------------------------------------------------------------------ */
/*  Main screen                                                        */
/* ------------------------------------------------------------------ */

type SubPanel = "assign" | "verdict" | "proof" | null;

function WorkScreen({
	held,
	workspace,
}: Pick<ThingViewProps<typeof WorkBoardKind, typeof BOARD_READ>, "held" | "workspace">) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const wsHeld = useWorkspace(workspace, WS_CHILDREN);
	const rawChildren = wsHeld.kind === "ready" ? (wsHeld.held.data.children as unknown) : undefined;
	const childRows = Array.isArray(rawChildren)
		? rawChildren
		: rawChildren &&
				typeof rawChildren === "object" &&
				"rows" in rawChildren &&
				Array.isArray((rawChildren as { rows: unknown }).rows)
			? (rawChildren as { rows: Array<{ workspace: string; kind: string; name: string; archived?: boolean }> }).rows
			: [];
	const liveSessions = childRows
		.filter((c) => c && typeof c.workspace === "string" && c.kind === "pi.sessions.session" && !c.archived)
		.slice(0, 8);

	const read = held.can.read;
	const write = held.can.write;
	const action = useAction(held);

	/* Navigation & filter */
	const [tab, setTab] = useState<"active" | "history" | "ideas">("active");
	const [query, setQuery] = useState("");

	/* Progressive disclosure per item */
	const [expandedId, setExpandedId] = useState<string | null>(null);
	const [openSubPanel, setOpenSubPanel] = useState<{ itemId: string; panel: SubPanel }>({
		itemId: "",
		panel: null,
	});

	/* Activity & comments */
	const [activityByItem, setActivityByItem] = useState<Record<string, readonly ActivityEntryValue[]>>({});
	const [commentText, setCommentText] = useState("");
	const me = useMe();
	const [author, setCommentBy] = useState("");
	const commentBy = author || (me?.kind === "person" ? me.name : "");
	const [editingAuthor, setEditingAuthor] = useState(false);

	/* New work item form */
	const [showNew, setShowNew] = useState(false);
	const [title, setTitle] = useState("");
	const [wish, setWish] = useState("");
	const [worksWhen, setWorksWhen] = useState("");
	const [owner, setOwner] = useState("");
	const [priority, setPriority] = useState<"high" | "normal" | "low">("normal");

	/* New idea form */
	const [showNewIdea, setShowNewIdea] = useState(false);
	const [ideaBot, setIdeaBot] = useState("");
	const [ideaText, setIdeaText] = useState("");

	/* Verdict form */
	const [vDecision, setVDecision] = useState<"pass" | "must_fix" | "blocked">("pass");
	const [vBy, setVBy] = useState("");
	const [vSummary, setVSummary] = useState("");

	/* Proof form */
	const [pStatus, setPStatus] = useState<"works" | "fails">("works");
	const [pBy, setPBy] = useState("");
	const [pNote, setPNote] = useState("");

	const loadActivity = useCallback(
		(itemId: string) => {
			if (!read) return;
			void action.run(async (ctx) => {
				const entries = await read.getActivity({ itemId }, ctx);
				setActivityByItem((prev) => ({ ...prev, [itemId]: entries }));
			});
		},
		[read, action],
	);

	const toggleRow = useCallback(
		(itemId: string) => {
			const next = expandedId === itemId ? null : itemId;
			setExpandedId(next);
			if (next) {
				setOpenSubPanel({ itemId: "", panel: null });
				if (read && !(next in activityByItem)) {
					loadActivity(next);
				}
			}
		},
		[expandedId, read, activityByItem, loadActivity],
	);

	const toggleSubPanel = useCallback((itemId: string, panel: Exclude<SubPanel, null>) => {
		setOpenSubPanel((prev) =>
			prev.itemId === itemId && prev.panel === panel ? { itemId: "", panel: null } : { itemId, panel },
		);
	}, []);

	const all = held.data.items;
	const ideas = held.data.ideas;
	const openIdeasCount = ideas.filter((i) => i.state === "open").length;
	const activeItems = sortWorkItems(all.filter((i) => isActive(i.stage)));
	const historyItems = sortWorkItems(all.filter((i) => !isActive(i.stage)));
	const q = query.trim().toLowerCase();
	const baseList = tab === "active" ? activeItems : historyItems;
	const visible = q
		? baseList.filter(
				(i) =>
					i.title.toLowerCase().includes(q) ||
					i.owner.toLowerCase().includes(q) ||
					i.id.toLowerCase().includes(q) ||
					i.stage.toLowerCase().includes(q),
			)
		: baseList;

	const handleCreate = (e?: FormEvent) => {
		e?.preventDefault();
		if (!write || !title.trim()) return;
		void action.run(async (ctx) => {
			const created = await write.createItem({ title, wish, worksWhen, owner, priority }, ctx);
			setTitle("");
			setWish("");
			setWorksWhen("");
			setPriority("normal");
			setShowNew(false);
			setTab("active");
			setExpandedId(created.id);
		});
	};

	const handleAddIdea = (e?: FormEvent) => {
		e?.preventDefault();
		if (!write || !ideaText.trim()) return;
		void action.run(async (ctx) => {
			await write.addIdea({ bot: ideaBot || "Agent", idea: ideaText }, ctx);
			setIdeaText("");
			setShowNewIdea(false);
		});
	};

	const handleCommentSubmit = (e: FormEvent, itemId: string) => {
		e.preventDefault();
		if (!write || !commentText.trim() || !commentBy.trim()) return;
		void action.run(async (ctx) => {
			const saved = await write.addComment({ itemId, by: commentBy.trim(), text: commentText.trim() }, ctx);
			setCommentText("");
			setActivityByItem((prev) => ({
				...prev,
				[itemId]: [saved, ...(prev[itemId] ?? [])],
			}));
		});
	};

	const handleRowKeyDown = (e: KeyboardEvent<HTMLDivElement>, itemId: string) => {
		if (e.target !== e.currentTarget) return;
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			toggleRow(itemId);
		}
	};

	return (
		<div className={styles.root}>
			{/* Compact header */}
			<header className={styles.header}>
				<div className={styles.titleGroup}>
					<h2 className={styles.title}>{t("viewTitle")}</h2>
					<span className={styles.countBadge} title={`${activeItems.length} active`}>
						{activeItems.length}
					</span>
				</div>

				<div className={styles.headerControls}>
					<nav aria-label="Work board views" className={styles.tabs}>
						<button
							className={styles.tab}
							data-active={tab === "active" ? "" : undefined}
							onClick={() => setTab("active")}
							type="button"
						>
							{t("activeTab")}
							{activeItems.length > 0 ? <span className={styles.tabCount}>{activeItems.length}</span> : null}
						</button>
						<button
							className={styles.tab}
							data-active={tab === "history" ? "" : undefined}
							onClick={() => setTab("history")}
							type="button"
						>
							{t("historyTab")}
							{historyItems.length > 0 ? <span className={styles.tabCount}>{historyItems.length}</span> : null}
						</button>
						<button
							className={styles.tab}
							data-active={tab === "ideas" ? "" : undefined}
							onClick={() => setTab("ideas")}
							type="button"
						>
							Ideas
							{openIdeasCount > 0 ? <span className={styles.tabCount}>{openIdeasCount}</span> : null}
						</button>
					</nav>

					{write && tab !== "ideas" ? (
						<Btn
							aria-label={t("newItem")}
							aria-expanded={showNew}
							tone="soft"
							icon={showNew ? <CloseIcon /> : <AddIcon />}
							onClick={() => setShowNew((v) => !v)}
							title={t("newItem")}
							type="button"
						>
							<span className={styles.newBtnLabel}>New</span>
						</Btn>
					) : null}
					{write && tab === "ideas" ? (
						<Btn
							aria-label="Add idea"
							aria-expanded={showNewIdea}
							tone="soft"
							icon={showNewIdea ? <CloseIcon /> : <AddIcon />}
							onClick={() => setShowNewIdea((v) => !v)}
							title="Add idea"
							type="button"
						>
							<span className={styles.newBtnLabel}>Idea</span>
						</Btn>
					) : null}
				</div>
			</header>

			{/* Slim progress bar */}
			<ProgressStrip items={all} />
			<ErrorLine text={action.error} />

			{/* Filter input */}
			{tab !== "ideas" && baseList.length > 0 ? (
				<Field
					aria-label="Filter work items"
					onValueChange={setQuery}
					placeholder="Filter title, owner, stage, or ID…"
					value={query}
				/>
			) : null}

			{/* New work item composer */}
			{showNew && write && tab !== "ideas" ? (
				<form className={styles.composer} onSubmit={handleCreate}>
					<p className={styles.composerTitle}>New work item</p>
					<Field onValueChange={setTitle} placeholder="Short title (one clear result)" value={title} />
					<textarea
						aria-label="Wish (optional)…"
						className={styles.field}
						onChange={(e) => setWish(e.target.value)}
						placeholder="Wish (optional)…"
						rows={2}
						value={wish}
					/>
					<Field onValueChange={setWorksWhen} placeholder="Works when (proof condition)…" value={worksWhen} />
					<div className={styles.composerRow}>
						<div className={styles.composerOwner}>
							<Field onValueChange={setOwner} placeholder="Owner" value={owner} />
						</div>
						<div className={styles.priorityPills}>
							{(["high", "normal", "low"] as const).map((p) => (
								<Btn aria-pressed={priority === p} key={p} onClick={() => setPriority(p)} type="button">
									{p}
								</Btn>
							))}
						</div>
						<div className={styles.composerSpacer} />
						<Btn onClick={() => setShowNew(false)} type="button">
							Cancel
						</Btn>
						<Btn disabled={!title.trim()} tone="accent" pending={action.pending} type="submit">
							File
						</Btn>
					</div>
				</form>
			) : null}

			{/* Ideas tab */}
			{tab === "ideas" ? (
				<>
					{showNewIdea && write ? (
						<form className={styles.composer} onSubmit={handleAddIdea}>
							<p className={styles.composerTitle}>Log an idea</p>
							<Field onValueChange={setIdeaBot} placeholder="Proposed by (bot or person)" value={ideaBot} />
							<textarea
								aria-label="Idea…"
								className={styles.field}
								onChange={(e) => setIdeaText(e.target.value)}
								placeholder="Idea…"
								rows={2}
								value={ideaText}
							/>
							<div className={styles.formActions}>
								<Btn onClick={() => setShowNewIdea(false)} type="button">
									Cancel
								</Btn>
								<Btn disabled={!ideaText.trim()} tone="accent" pending={action.pending} type="submit">
									Save
								</Btn>
							</div>
						</form>
					) : null}

					{ideas.length === 0 ? (
						<div className={styles.empty}>No ideas yet. Log one here without starting it.</div>
					) : (
						<div className={styles.list}>
							{ideas.map((idea) => (
								<article className={styles.ideaRow} key={idea.id}>
									<div className={styles.ideaHeader}>
										<div className={styles.ideaMeta}>
											<span className={styles.ideaState} data-state={idea.state}>
												{idea.state}
											</span>
											<CopyId id={idea.id} />
											<span>by {idea.bot}</span>
										</div>
										{write && idea.state === "open" ? (
											<div className={styles.ideaActions}>
												<Btn
													tone="soft"
													onClick={() =>
														void action.run(async (ctx) => {
															await write.createItem(
																{
																	title: idea.idea.slice(0, 120),
																	wish: idea.idea,
																	owner: idea.bot,
																	priority: "normal",
																},
																ctx,
															);
															await write.setIdeaState({ id: idea.id, state: "promoted" }, ctx);
															setTab("active");
														})
													}
													pending={action.pending}
													type="button"
												>
													Promote
												</Btn>
												<Btn
													onClick={() =>
														void action.run((ctx) =>
															write.setIdeaState({ id: idea.id, state: "parked" }, ctx),
														)
													}
													type="button"
												>
													Park
												</Btn>
											</div>
										) : null}
									</div>
									<p className={styles.ideaText}>{idea.idea}</p>
								</article>
							))}
						</div>
					)}
				</>
			) : visible.length === 0 ? (
				<div className={styles.empty}>{tab === "active" ? t("emptyActive") : t("emptyHistory")}</div>
			) : (
				/* Compact scannable work list */
				<div className={styles.list}>
					{visible.map((item) => {
						const expanded = expandedId === item.id;
						const activeSub = openSubPanel.itemId === item.id ? openSubPanel.panel : null;
						const itemActivity = activityByItem[item.id] ?? [];
						const proofTitle =
							item.proof.status === "works"
								? `Tried: works (${item.proof.by ?? "Tester"})`
								: item.proof.status === "fails"
									? `Tried: fails (${item.proof.by ?? "Tester"})`
									: "Not tried yet";

						return (
							<section
								className={styles.row}
								data-blocked={item.stage === "blocked" ? "" : undefined}
								data-expanded={expanded ? "" : undefined}
								key={item.id}
							>
								{/* Collapsed scannable row header (1-2 lines max) */}
								<div
									aria-expanded={expanded}
									className={styles.rowHeader}
									onClick={() => toggleRow(item.id)}
									onKeyDown={(e) => handleRowKeyDown(e, item.id)}
									role="button"
									tabIndex={0}
								>
									<div className={styles.rowBody}>
										<div className={styles.rowMain}>
											<span className={styles.stageDot} data-stage={item.stage} />
											{item.priority === "high" ? (
												<span
													aria-label="High priority"
													className={styles.priorityIcon}
													role="img"
													title="High priority"
												>
													<BoltIcon />
												</span>
											) : null}
											<span className={styles.rowTitle}>{item.title}</span>
										</div>
										<div className={styles.rowMeta}>
											<span className={styles.stageLabel} data-stage={item.stage}>
												{STAGE_LABEL[item.stage]}
											</span>
											<span className={styles.metaOwner} title={`Owner: ${item.owner}`}>
												{item.owner}
											</span>
											<span
												aria-label={proofTitle}
												className={styles.proofDot}
												data-status={item.proof.status}
												role="img"
												title={proofTitle}
											/>
											<CopyId id={item.id} />
										</div>
									</div>
									<span aria-hidden="true" className={styles.chevron}>
										<ExpandMoreIcon />
									</span>
								</div>

								{/* Expanded detail panel (progressive disclosure) */}
								{expanded ? (
									<div className={styles.detail}>
										{/* Structured metadata fields */}
										<div className={styles.detailFields}>
											{item.wish ? (
												<div className={styles.detailField}>
													<span className={styles.detailLabel}>Wish</span>
													<p className={styles.detailValue}>{item.wish}</p>
												</div>
											) : null}
											{item.stretch ? (
												<div className={styles.detailField}>
													<span className={styles.detailLabel}>Stretch</span>
													<p className={styles.detailValue}>{item.stretch}</p>
												</div>
											) : null}
											{item.worksWhen ? (
												<div className={styles.detailField}>
													<span className={styles.detailLabel}>Works when</span>
													<p className={styles.detailValue}>{item.worksWhen}</p>
												</div>
											) : null}
											<div className={styles.people}>
												{(
													[
														["Owner", item.owner],
														["Reviewer", item.reviewer],
														["Tester", item.tester],
													] as const
												).map(([label, name]) =>
													name ? (
														<div className={styles.detailField} key={label}>
															<span className={styles.detailLabel}>{label}</span>
															<span className={styles.detailValue}>{name}</span>
														</div>
													) : null,
												)}
											</div>
										</div>

										{/* Verdict callout */}
										{item.verdict ? (
											<div
												className={styles.callout}
												data-tone={
													item.verdict.decision === "pass"
														? "positive"
														: item.verdict.decision === "blocked"
															? "negative"
															: "warning"
												}
											>
												<div className={styles.calloutHead}>
													<span className={styles.detailLabel}>Verdict</span>
													<span className={styles.calloutState}>
														{item.verdict.decision.replace("_", " ")}
													</span>
													<span className={styles.calloutBy}>{item.verdict.by}</span>
												</div>
												<p className={styles.calloutText}>{item.verdict.summary}</p>
												{item.verdict.findings.length > 0 ? (
													<ul className={styles.findingsList}>
														{item.verdict.findings.map((f, idx) => (
															<li key={`${idx}-${f.slice(0, 16)}`}>{f}</li>
														))}
													</ul>
												) : null}
											</div>
										) : null}

										{/* Proof callout */}
										{item.proof.status !== "not_tried" || item.proof.note ? (
											<div
												className={styles.callout}
												data-tone={
													item.proof.status === "works"
														? "positive"
														: item.proof.status === "fails"
															? "negative"
															: undefined
												}
											>
												<div className={styles.calloutHead}>
													<span className={styles.detailLabel}>Proof</span>
													<span className={styles.calloutState}>
														{item.proof.status.replace("_", " ")}
													</span>
													{item.proof.by ? (
														<span className={styles.calloutBy}>{item.proof.by}</span>
													) : null}
												</div>
												{item.proof.note ? <p className={styles.calloutText}>{item.proof.note}</p> : null}
											</div>
										) : null}

										{/* Primary & compact action bar */}
										{write && isActive(item.stage) ? (
											<div className={styles.actionBar}>
												<Btn
													aria-expanded={activeSub === "assign"}
													tone="accent"
													icon={<AutoAwesomeIcon />}
													onClick={() => toggleSubPanel(item.id, "assign")}
													type="button"
												>
													Assign
												</Btn>
												<Btn
													aria-expanded={activeSub === "verdict"}
													onClick={() => toggleSubPanel(item.id, "verdict")}
													type="button"
												>
													Verdict
												</Btn>
												<Btn
													aria-expanded={activeSub === "proof"}
													onClick={() => toggleSubPanel(item.id, "proof")}
													type="button"
												>
													Real try
												</Btn>
												{item.sessionId ? (
													<Btn
														icon={<ChatBubbleIcon />}
														onClick={() =>
															links.open({ kind: "workspace", workspace: item.sessionId as WorkspaceId })
														}
														type="button"
													>
														Session
													</Btn>
												) : null}
												<div className={styles.actionSpacer} />
												<Btn
													tone="danger"
													onClick={() =>
														void action.run((ctx) =>
															write.updateStage({ id: item.id, stage: "dropped" }, ctx),
														)
													}
													type="button"
												>
													Drop
												</Btn>
											</div>
										) : item.sessionId ? (
											<div className={styles.actionBar}>
												<Btn
													icon={<ChatBubbleIcon />}
													onClick={() =>
														links.open({ kind: "workspace", workspace: item.sessionId as WorkspaceId })
													}
													type="button"
												>
													Open session
												</Btn>
											</div>
										) : null}

										{/* Unified Assign picker */}
										{activeSub === "assign" && write ? (
											<div className={styles.subPanel}>
												<div className={styles.subPanelTitle}>
													<span>Assign {item.id}</span>
													<Btn
														icon={<CloseIcon />}
														onClick={() => setOpenSubPanel({ itemId: "", panel: null })}
														type="button"
													>
														Close
													</Btn>
												</div>
												<div className={styles.pickerGrid}>
													<Btn
														tone="accent"
														onClick={() =>
															void action.run(async (ctx) => {
																await write.updateStage(
																	{ id: item.id, stage: "building", owner: item.owner },
																	ctx,
																);
																setOpenSubPanel({ itemId: "", panel: null });
																loadActivity(item.id);
															})
														}
														pending={action.pending}
														type="button"
													>
														Self ({item.owner})
													</Btn>
													{liveSessions.map((s) => (
														<Btn
															tone="soft"
															icon={<ChatBubbleIcon />}
															key={s.workspace}
															onClick={() =>
																void action.run(async (ctx) => {
																	await write.dispatchItem(
																		{ id: item.id, sessionId: s.workspace, role: s.name },
																		ctx,
																	);
																	setOpenSubPanel({ itemId: "", panel: null });
																	loadActivity(item.id);
																})
															}
															pending={action.pending}
															type="button"
														>
															{s.name}
														</Btn>
													))}
												</div>
												{liveSessions.length === 0 ? (
													<p className={styles.subPanelNote}>
														No sessions found here. Choose Self to start building.
													</p>
												) : null}
											</div>
										) : null}

										{/* Inline Verdict form */}
										{activeSub === "verdict" && write ? (
											<form
												className={styles.subPanel}
												onSubmit={(e) => {
													e.preventDefault();
													if (!vSummary.trim() || !vBy.trim()) return;
													void action.run(async (ctx) => {
														await write.submitVerdict(
															{ id: item.id, decision: vDecision, by: vBy, summary: vSummary },
															ctx,
														);
														setOpenSubPanel({ itemId: "", panel: null });
														setVSummary("");
														loadActivity(item.id);
													});
												}}
											>
												<div className={styles.subPanelTitle}>
													<span>Reviewer verdict (not {item.owner})</span>
												</div>
												<div className={styles.subPanelRow}>
													<div className={styles.priorityPills}>
														{(["pass", "must_fix", "blocked"] as const).map((d) => (
															<Btn
																aria-pressed={vDecision === d}
																key={d}
																onClick={() => setVDecision(d)}
																type="button"
															>
																{d.replace("_", " ")}
															</Btn>
														))}
													</div>
													<div className={styles.subPanelName}>
														<Field onValueChange={setVBy} placeholder="Reviewer" value={vBy} />
													</div>
												</div>
												<Field
													onValueChange={setVSummary}
													placeholder="Verdict summary & findings…"
													value={vSummary}
												/>
												<div className={styles.formActions}>
													<Btn onClick={() => setOpenSubPanel({ itemId: "", panel: null })} type="button">
														Cancel
													</Btn>
													<Btn
														disabled={!vSummary.trim() || !vBy.trim()}
														tone="accent"
														pending={action.pending}
														type="submit"
													>
														Save verdict
													</Btn>
												</div>
											</form>
										) : null}

										{/* Inline Real try proof form */}
										{activeSub === "proof" && write ? (
											<form
												className={styles.subPanel}
												onSubmit={(e) => {
													e.preventDefault();
													if (!pNote.trim() || !pBy.trim()) return;
													void action.run(async (ctx) => {
														await write.recordProof(
															{ id: item.id, status: pStatus, by: pBy, note: pNote },
															ctx,
														);
														setOpenSubPanel({ itemId: "", panel: null });
														setPNote("");
														loadActivity(item.id);
													});
												}}
											>
												<div className={styles.subPanelTitle}>
													<span>Real try proof (independent tester)</span>
												</div>
												<div className={styles.subPanelRow}>
													<div className={styles.priorityPills}>
														{(["works", "fails"] as const).map((s) => (
															<Btn
																aria-pressed={pStatus === s}
																key={s}
																onClick={() => setPStatus(s)}
																type="button"
															>
																{s}
															</Btn>
														))}
													</div>
													<div className={styles.subPanelName}>
														<Field onValueChange={setPBy} placeholder="Tester" value={pBy} />
													</div>
												</div>
												<Field
													onValueChange={setPNote}
													placeholder="What was tried and observed…"
													value={pNote}
												/>
												<div className={styles.formActions}>
													<Btn onClick={() => setOpenSubPanel({ itemId: "", panel: null })} type="button">
														Cancel
													</Btn>
													<Btn
														disabled={!pNote.trim() || !pBy.trim()}
														tone="accent"
														pending={action.pending}
														type="submit"
													>
														Save proof
													</Btn>
												</div>
											</form>
										) : null}

										{/* Quick comment & activity timeline */}
										<div className={styles.activitySection}>
											<div className={styles.activityHeader}>
												<span className={styles.detailLabel}>
													Activity {itemActivity.length > 0 ? `(${itemActivity.length})` : ""}
												</span>
												{read ? (
													<Btn onClick={() => loadActivity(item.id)} type="button">
														Refresh
													</Btn>
												) : null}
											</div>

											{write ? (
												<form
													className={styles.commentForm}
													onSubmit={(e) => handleCommentSubmit(e, item.id)}
												>
													<div className={styles.commentBox}>
														<input
															aria-label="Add a note or question"
															autoComplete="off"
															className={styles.commentInput}
															onChange={(e) => setCommentText(e.target.value)}
															placeholder="Add a note or question…"
															type="text"
															value={commentText}
														/>
														{editingAuthor ? (
															<input
																aria-label="Comment author"
																autoComplete="off"
																autoFocus
																className={styles.authorInput}
																onBlur={() => setEditingAuthor(false)}
																onChange={(e) => setCommentBy(e.target.value)}
																onKeyDown={(e) => {
																	if (e.key === "Enter" || e.key === "Escape") {
																		e.preventDefault();
																		e.currentTarget.blur();
																	}
																}}
																type="text"
																value={commentBy}
															/>
														) : (
															<button
																className={styles.authorChip}
																onClick={() => setEditingAuthor(true)}
																title="Change comment author"
																type="button"
															>
																{commentBy === "" ? "your name" : `as ${commentBy}`}
															</button>
														)}
													</div>
													<Btn
														disabled={!commentText.trim() || !commentBy.trim()}
														tone="soft"
														pending={action.pending}
														type="submit"
													>
														Post
													</Btn>
												</form>
											) : null}

											{itemActivity.length === 0 ? (
												<p className={styles.subPanelNote}>No activity recorded yet.</p>
											) : (
												<div className={styles.timeline}>
													{itemActivity.map((ev) => (
														<div
															className={styles.timelineItem}
															data-kind={ev.action === "comment" ? "comment" : undefined}
															key={ev.id}
														>
															<div className={styles.timelineMeta}>
																<span className={styles.timelineActor}>
																	<span
																		className={styles.timelineAction}
																		data-kind={ev.action === "comment" ? "comment" : undefined}
																	>
																		{ev.action}
																	</span>
																	<span className={styles.timelineBy}>{ev.by}</span>
																</span>
																<span className={styles.timelineTime} title={ev.at}>
																	{formatShortTime(ev.at)}
																</span>
															</div>
															<p className={styles.timelineDetail}>{ev.detail}</p>
														</div>
													))}
												</div>
											)}
										</div>
									</div>
								) : null}
							</section>
						);
					})}
				</div>
			)}
		</div>
	);
}

/** The board the side pane shows: the first the reader has at Pi. */
function useBoard() {
	const list = useThings(PI_WORKSPACE, { kind: WorkBoardKind });
	const boardId = list.kind === "ready" ? (list.rows[0]?.thing as WorkBoardId | undefined) : undefined;
	return { list, boardId };
}

function WorkSidePane() {
	const { list, boardId } = useBoard();
	const hold = useThing(WorkBoardKind, PI_WORKSPACE, boardId, BOARD_READ);

	if (list.kind === "loading" || (boardId !== undefined && hold.kind === "loading")) {
		return (
			<div className={styles.root}>
				<div className={styles.empty}>Loading…</div>
			</div>
		);
	}
	if (hold.kind !== "ready") {
		return (
			<div className={styles.root}>
				<div className={styles.empty}>Work board unavailable.</div>
			</div>
		);
	}
	return <WorkScreen held={hold.held} workspace={PI_WORKSPACE} />;
}

/** Whether the session's area has a tab for `pane` (a chip on a phone). */
function hasTab(pane: string): boolean {
	const name = CSS.escape(pane);
	return document.querySelector(`[data-pane-tab="${name}"], [data-coding-chip="${name}"]`) !== null;
}

/**
 * Offers the area of the session shown to the board's links. The board open there as a thing of its own (an agent showed
 * it, a mention opened it) is focused rather than joined by the pane.
 */
function WorkArea() {
	const side = useSessionSide();
	useEffect(() => {
		if (side === undefined) return;
		return offerBeside((board) => {
			keepReading(document.querySelector('[data-pane="transcript"] [data-transcript-scroller]'));
			if (hasTab(`thing:${board}`) && !hasTab(`side:${WorkPane.part}`)) side.open(board);
			else side.open(WorkPane);
		});
	}, [side]);
	return null;
}

/** Going to the address shown closes the sheets over it: the phone's sidebar drawer. */
const closeDrawer = () => navigate(location.pathname + location.search);

/** Takes the presses on the board's links for the page's life (`open-beside.ts`). */
function WorkLinks() {
	const { boardId } = useBoard();
	useEffect(() => {
		const root = document.documentElement;
		const pressed = (event: globalThis.MouseEvent) => takeWorkPress(event, boardId, closeDrawer);
		root.addEventListener("click", pressed);
		return () => root.removeEventListener("click", pressed);
	}, [boardId]);
	return null;
}

/* ------------------------------------------------------------------ */
/*  Facet registration                                                 */
/* ------------------------------------------------------------------ */

export default defineFacet((_host, self) => {
	thingPage(self, WorkBoardKind, {
		title: messages.message("kindTitle"),
		icon: TaskAltIcon,
		views: [
			{
				id: WorkBoardView,
				title: messages.message("viewTitle"),
				area: "main",
				component: WorkScreen,
				read: BOARD_READ,
			},
		],
	});
	self.contribute(SessionParts, [
		sidePart({
			token: WorkPane,
			title: messages.message("viewTitle"),
			icon: TaskAltIcon,
			component: WorkSidePane,
			commands: WorkArea,
		}),
	]);
	pageHold(self, WorkLinks);
	self.contribute(Translations, messages.translations);
});
