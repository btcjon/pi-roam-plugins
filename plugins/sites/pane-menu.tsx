// Derived from Pi Roam's own tab menu (plugins/layout/tab-menu.tsx), MIT License, Copyright (c) 2026 Earendil Inc.
// The full notice is in THIRD-PARTY-NOTICES.md.
//
// The tabs' ⋯ with "Publish to Sites" for the widget or document shown. The layout plugin takes no items there, only
// a whole menu in its place (`PaneTabMenu`), so this is its menu again with one more item.

import { IconButton } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ChoiceRow,
	DescriptionIcon,
	Menu,
	MoreHorizIcon,
	PublicIcon,
	RowList,
	RowSheet,
	useMessages,
	useNarrowViewport,
	usePopup,
	ViewAgendaIcon,
} from "@earendil-works/pi-roam/v1/web";
import { messages as layoutMessages, type PaneId, type PaneTabMenuProps } from "@earendil-works/pi-roam/v1/web/layout";
import { useRef, useState } from "react";
import { messages } from "./messages.ts";
import { askShare, thingAt, useShareable } from "./share.tsx";
import styles from "./sites.module.css";

type Tab = PaneTabMenuProps["tabs"][number];
type Close = {
	readonly label: "closeTab" | "closeOthers" | "closeRight" | "closeAll";
	readonly panes: readonly PaneId[];
};

export function PaneMenu(props: PaneTabMenuProps) {
	const narrow = useNarrowViewport();
	const { tabs } = props;
	if (tabs.length === 0 || (tabs.length === 1 && !tabs[0]!.closable)) return null;
	return narrow ? <PhoneMenu {...props} /> : <DesktopMenu {...props} />;
}

/** What the shown tab's menu closes: no item that closes nothing, no two that close the same. */
function closesOf(tabs: readonly Tab[], shown: PaneId): readonly Close[] {
	const closable = (some: readonly Tab[]) => some.filter((tab) => tab.closable).map((tab) => tab.pane);
	const index = tabs.findIndex((tab) => tab.pane === shown);
	const all = closable(tabs);
	if (index < 0 || all.length === 0) return [];
	if (!tabs[index]!.closable) return [{ label: "closeAll", panes: all }];
	const close: Close = { label: "closeTab", panes: [shown] };
	if (all.length === 1) return [close];
	const right = closable(tabs.slice(index + 1));
	return [
		close,
		{ label: "closeOthers", panes: all.filter((pane) => pane !== shown) },
		...(right.length === 0 ? [] : [{ label: "closeRight", panes: right } as const]),
		{ label: "closeAll", panes: all },
	];
}

function DesktopMenu(props: PaneTabMenuProps) {
	const { t } = useMessages(layoutMessages);
	const popup = usePopup();
	const trigger = useRef<HTMLButtonElement>(null);
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				ref={trigger}
				render={
					<IconButton aria-label={t("groupMenu")} className={styles.paneMenu} data-pane-group-menu="">
						<MoreHorizIcon />
					</IconButton>
				}
			/>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup className={styles.paneMenuPopup} data-pane-menu={props.shown}>
						<DesktopItems {...props} anchor={() => trigger.current} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Mounted with the popup, so nothing is asked about a menu that is closed. */
function DesktopItems({
	tabs,
	shown,
	onShow,
	onClose,
	anchor,
}: PaneTabMenuProps & { readonly anchor: () => Element | null }) {
	const { t } = useMessages(layoutMessages);
	const own = useMessages(messages);
	const [what] = useState(() => thingAt(shown, anchor()));
	const shareable = useShareable(what);
	const closes = closesOf(tabs, shown);
	const shares = what !== undefined && shareable !== false;
	return (
		<>
			{tabs.length > 1 &&
				tabs.map((tab) => {
					const Icon = tab.icon ?? DescriptionIcon;
					return (
						<Menu.Item
							aria-current={tab.pane === shown ? "true" : undefined}
							data-pane-pick={tab.pane}
							endAdornment={<Unseen tab={tab} />}
							icon={<Icon />}
							key={tab.pane}
							onClick={() => onShow(tab.pane)}
							title={tab.title}
						>
							{tab.title}
							<UnseenLabel tab={tab} />
						</Menu.Item>
					);
				})}
			{tabs.length > 1 && (shares || closes.length > 0) && <Menu.Separator />}
			{shares && (
				<Menu.Item disabled={shareable !== true} icon={<PublicIcon />} onClick={() => askShare(what)}>
					{own.t("share")}
				</Menu.Item>
			)}
			{shares && closes.length > 0 && <Menu.Separator />}
			{closes.map(({ label, panes }) => (
				<Menu.Item key={label} onClick={() => onClose(panes)}>
					{t(label)}
				</Menu.Item>
			))}
		</>
	);
}

function PhoneMenu({ tabs, shown, onShow, onClose }: PaneTabMenuProps) {
	const { t } = useMessages(layoutMessages);
	const own = useMessages(messages);
	const [open, setOpen] = useState<{ readonly what: ReturnType<typeof thingAt> }>();
	const what = open?.what;
	const shareable = useShareable(what);
	const closes = open === undefined ? [] : closesOf(tabs, shown);
	return (
		<>
			<IconButton
				aria-haspopup="dialog"
				aria-label={t("groupMenu")}
				className={styles.paneMenuPhone}
				data-pane-group-menu=""
				onClick={(event) => setOpen({ what: thingAt(shown, event.currentTarget) })}
			>
				<MoreHorizIcon />
			</IconButton>
			{open && (
				<RowSheet
					data={{ "data-pane-menu": shown }}
					Icon={ViewAgendaIcon}
					line={null}
					onClose={() => setOpen(undefined)}
					title={t("openTabs", tabs.length)}
				>
					{({ close }) => (
						<div
							className={styles.paneSheet}
							ref={(list) => list?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" })}
						>
							<RowList>
								{tabs.map((tab) => (
									<ChoiceRow
										current={tab.pane === shown}
										data={{ "data-pane-pick": tab.pane }}
										end={<Unseen tab={tab} />}
										Icon={tab.icon ?? DescriptionIcon}
										key={tab.pane}
										name={
											<>
												{tab.title}
												<UnseenLabel tab={tab} />
											</>
										}
										onChoose={() => {
											close();
											onShow(tab.pane);
										}}
									/>
								))}
							</RowList>
							<RowList>
								{what !== undefined && shareable === true && (
									<ActionRow
										label={own.t("share")}
										onChoose={() => {
											close();
											askShare(what);
										}}
										plain
									/>
								)}
								{closes.map(({ label, panes }) => (
									<ActionRow
										key={label}
										label={t(label)}
										onChoose={() => {
											close();
											onClose(panes);
										}}
										plain
									/>
								))}
							</RowList>
						</div>
					)}
				</RowSheet>
			)}
		</>
	);
}

/** A tab's dot while it is new to the person; `UnseenLabel` says it to those who listen. */
function Unseen({ tab }: { readonly tab: Tab }) {
	if (tab.unseen !== true) return null;
	return <span aria-hidden="true" className={styles.paneUnseen} data-pane-unseen={tab.pane} />;
}

function UnseenLabel({ tab }: { readonly tab: Tab }) {
	const { t } = useMessages(layoutMessages);
	return tab.unseen === true ? <span className={styles.srOnly}>, {t("unseen")}</span> : null;
}
