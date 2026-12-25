import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	CheckIcon,
	CloseIcon,
	Components,
	command,
	componentOf,
	DeleteIcon,
	ErrorLine,
	LinkIcon,
	OpenInNewIcon,
	PublicIcon,
	pageHold,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
	VisibilityIcon,
} from "@earendil-works/pi-roam/v1/web";
import { PaneTabMenu } from "@earendil-works/pi-roam/v1/web/layout";
import { type ButtonHTMLAttributes, type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type SiteRecordValue, SitesKind, SitesView } from "./contract.ts";
import { HTML_MAX, SLUG_PATTERN, sitePath, slugOf } from "./helpers.ts";
import { messages } from "./messages.ts";
import { PaneMenu } from "./pane-menu.tsx";
import { ShareArtifact, ShareHold } from "./share.tsx";
import styles from "./sites.module.css";

const READ = ["sites"] as const;

type SitesHeld = ThingViewProps<typeof SitesKind, typeof READ>["held"];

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

function ago(iso: string): string {
	const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
	const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "narrow" });
	if (seconds < 60) return relative.format(0, "second");
	if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), "minute");
	if (seconds < 86400) return relative.format(-Math.floor(seconds / 3600), "hour");
	if (seconds < 604800) return relative.format(-Math.floor(seconds / 86400), "day");
	return new Date(iso).toLocaleDateString();
}

function NewSiteForm({ held, onClose }: { readonly held: SitesHeld; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [title, setTitle] = useState("");
	// Follows the title until the person types an address of their own.
	const [ownSlug, setOwnSlug] = useState<string>();
	const [description, setDescription] = useState("");
	const [html, setHtml] = useState("");
	const slug = ownSlug ?? slugOf(title);
	const write = held.can.write;

	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (write === undefined) return;
		void action
			.run((ctx) =>
				write.saveSite({ title: title.trim(), slug, description: description.trim(), html, createOnly: true }, ctx),
			)
			.then((result) => {
				if (result.kind === "done") onClose();
			});
	};

	return (
		<form className={styles.form} onSubmit={submit}>
			<div className={styles.formRow}>
				<label className={styles.label}>
					{t("titleField")}
					<input
						autoComplete="off"
						autoFocus
						className={styles.field}
						maxLength={160}
						onChange={(event) => setTitle(event.target.value)}
						required
						value={title}
					/>
				</label>
				<label className={styles.label}>
					{t("slugField")}
					<input
						autoCapitalize="none"
						autoComplete="off"
						className={`${styles.field} ${styles.mono}`}
						maxLength={63}
						onChange={(event) => setOwnSlug(event.target.value === "" ? undefined : event.target.value)}
						pattern={SLUG_PATTERN}
						required
						spellCheck={false}
						title={t("badSlug")}
						value={slug}
					/>
				</label>
			</div>
			<label className={styles.label}>
				{t("descriptionField")}
				<input
					autoComplete="off"
					className={styles.field}
					maxLength={500}
					onChange={(event) => setDescription(event.target.value)}
					value={description}
				/>
			</label>
			<label className={styles.label}>
				{t("htmlField")}
				<textarea
					className={`${styles.field} ${styles.mono}`}
					maxLength={HTML_MAX}
					onChange={(event) => setHtml(event.target.value)}
					required
					rows={10}
					spellCheck={false}
					value={html}
				/>
			</label>
			<ErrorLine text={action.error} />
			<div className={styles.formActions}>
				<span className={styles.hint}>{t("htmlHint")}</span>
				<Btn onClick={onClose}>{t("cancel")}</Btn>
				<Btn pending={action.pending} tone="accent" type="submit">
					{t("create")}
				</Btn>
			</div>
		</form>
	);
}

function Preview({ site, onClose }: { readonly site: SiteRecordValue; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const dialog = useRef<HTMLDialogElement>(null);
	const { slug, title, updatedAt } = site;
	const path = sitePath(slug);

	useEffect(() => {
		const element = dialog.current;
		element?.showModal();
		return () => element?.close();
	}, []);

	return (
		<dialog aria-label={t("previewOf", title)} className={styles.dialog} onClose={onClose} ref={dialog}>
			<header className={styles.dialogHeader}>
				<h3 className={styles.dialogTitle}>{title}</h3>
				<a className={styles.btn} href={path} rel="noreferrer" target="_blank">
					<OpenInNewIcon aria-hidden="true" />
					{t("openTab")}
				</a>
				<Btn aria-label={t("close")} icon={<CloseIcon aria-hidden="true" />} onClick={onClose} title={t("close")} />
			</header>
			<iframe
				className={styles.frame}
				// Loaded again when the site is saved while its preview is open.
				key={updatedAt}
				referrerPolicy="no-referrer"
				// The route's CSP sandboxes it too: never `allow-same-origin`, the page is not the Pi's own.
				sandbox="allow-scripts allow-modals allow-popups allow-popups-to-escape-sandbox"
				src={path}
				title={t("previewOf", title)}
			/>
		</dialog>
	);
}

function SiteCard({
	held,
	site,
	onPreview,
}: {
	readonly held: SitesHeld;
	readonly site: SiteRecordValue;
	readonly onPreview: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [copied, setCopied] = useState(false);
	const [confirming, setConfirming] = useState(false);
	const { write } = held.can;

	const copy = () =>
		void action
			.run(() => navigator.clipboard.writeText(new URL(site.url, location.origin).href))
			.then((result) => {
				if (result.kind !== "done") return;
				setCopied(true);
				setTimeout(() => setCopied(false), 1400);
			});

	const remove = () => {
		if (write === undefined) return;
		if (!confirming) {
			setConfirming(true);
			return;
		}
		void action.run((ctx) => write.deleteSite({ slug: site.slug }, ctx));
	};

	return (
		<li className={styles.card}>
			<div className={styles.cardHead}>
				<h3 className={styles.cardTitle}>{site.title}</h3>
				<span className={styles.status}>
					<span className={styles.dot} data-status={site.status} />
					{t(site.status === "published" ? "statusPublished" : "statusLocal")}
				</span>
			</div>
			{site.description === "" ? null : <p className={styles.description}>{site.description}</p>}
			<div className={styles.meta}>
				<span className={styles.slug} title={site.url}>
					{site.slug}
				</span>
				<span className={styles.metaText}>{t("files", site.filesCount)}</span>
				<time
					className={styles.metaText}
					dateTime={site.updatedAt}
					title={new Date(site.updatedAt).toLocaleString()}
				>
					{ago(site.updatedAt)}
				</time>
			</div>
			<ErrorLine text={action.error} />
			<div className={styles.cardActions}>
				<Btn icon={<VisibilityIcon aria-hidden="true" />} onClick={onPreview} tone="soft">
					{t("preview")}
				</Btn>
				<Btn
					icon={copied ? <CheckIcon aria-hidden="true" /> : <LinkIcon aria-hidden="true" />}
					onClick={copy}
					title={t(site.status === "published" ? "copyHint" : "copyHintLocal")}
				>
					<span aria-live="polite">{t(copied ? "copied" : "copyUrl")}</span>
				</Btn>
				{write === undefined ? null : (
					<Btn
						data-confirming={confirming ? "" : undefined}
						icon={<DeleteIcon aria-hidden="true" />}
						onBlur={() => setConfirming(false)}
						onClick={remove}
						pending={confirming && action.pending}
						tone="danger"
					>
						{t(confirming ? "confirmRemove" : "remove")}
					</Btn>
				)}
			</div>
		</li>
	);
}

function SitesScreen({ held }: ThingViewProps<typeof SitesKind, typeof READ>) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const [adding, setAdding] = useState(false);
	const [previewed, setPreviewed] = useState<string>();
	const all = held.data.sites;
	const wanted = query.trim().toLowerCase();
	const visible = all.filter(({ title, slug, description }) =>
		`${title}\n${slug}\n${description}`.toLowerCase().includes(wanted),
	);
	const open = all.find(({ slug }) => slug === previewed);

	return (
		<div className={styles.root}>
			<header className={styles.header}>
				<div className={styles.titleGroup}>
					<h2 className={styles.title}>{t("viewTitle")}</h2>
					<span className={styles.countBadge}>{all.length}</span>
				</div>
				<div className={styles.headerControls}>
					{all.length === 0 ? null : (
						<input
							aria-label={t("search")}
							autoComplete="off"
							className={`${styles.field} ${styles.search}`}
							onChange={(event) => setQuery(event.target.value)}
							placeholder={t("search")}
							type="search"
							value={query}
						/>
					)}
					{held.can.write === undefined ? null : (
						<Btn
							aria-expanded={adding}
							icon={<AddIcon aria-hidden="true" />}
							onClick={() => setAdding(!adding)}
							tone="accent"
						>
							{t("newSite")}
						</Btn>
					)}
				</div>
			</header>
			{adding ? <NewSiteForm held={held} onClose={() => setAdding(false)} /> : null}
			{visible.length === 0 ? (
				<p className={styles.empty}>{t(all.length === 0 ? "empty" : "noMatch")}</p>
			) : (
				<ul className={styles.grid}>
					{visible.map((site) => (
						<SiteCard held={held} key={site.id} onPreview={() => setPreviewed(site.slug)} site={site} />
					))}
				</ul>
			)}
			{open === undefined ? null : <Preview key={open.id} onClose={() => setPreviewed(undefined)} site={open} />}
		</div>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, SitesKind, {
		title: messages.message("kindTitle"),
		icon: PublicIcon,
		views: [
			{
				id: SitesView,
				title: messages.message("viewTitle"),
				area: "main",
				component: SitesScreen,
				read: READ,
			},
		],
	});
	command(self, ShareArtifact);
	pageHold(self, ShareHold);
	self.contribute(Components, [componentOf(PaneTabMenu, PaneMenu, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
