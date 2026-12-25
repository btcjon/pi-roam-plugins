// "Publish to Sites" on page stand-ins: from the tabs' ⋯ and from ⌘K's command, what is sent, copied and said.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid, type PluginName, type ThingId } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { type PaneId, PaneTabMenu } from "@earendil-works/pi-roam/v1/web/layout";
import { SitesKind } from "../contract.ts";
import sitesWeb from "../web.tsx";

const pi = ids.workspace("pi");
const sites = ids.thing("sites", SitesKind);
const widget = ids.thing("w1", WidgetKind);
const board = "b1" as ThingId;

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

async function eventually<T>(look: () => T | null | undefined | false, what: string): Promise<T> {
	for (let n = 0; n < 200; n += 1) {
		const found = look();
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	throw new Error(`never: ${what}; the page: ${document.body.textContent}`);
}
const withText = (text: string, selector = "[role=menuitem]") =>
	[...document.querySelectorAll<HTMLElement>(selector)].find((each) => each.textContent?.includes(text));

/** A session's area showing `shown`, its ⋯, and the plugin's page; what is shared and copied. */
async function opened(shown: ThingId, refuse = false) {
	const shared: unknown[] = [];
	const copied: string[] = [];
	const closed: unknown[] = [];
	page = await pageStandIns(
		{
			builtIns: ["things", "layout"],
			facets: [{ name: "btcjon-sites" as PluginName, facet: sitesWeb }],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [
					{ thing: sites, kind: SitesKind.name, name: "Sites", ticks: ["read", "write"] },
					{ thing: widget, kind: WidgetKind.name, name: "Status", ticks: ["read"] },
					{ thing: board, kind: ids.kind("pi.canvas.board"), name: "Board", ticks: ["read"] },
				],
			},
			serve: [
				standIn(SitesKind, ({ self }) => ({
					sites: () => standInValue([]).watch(self),
					saveSite: () => Promise.reject(new Error("unused")),
					deleteSite: () => Promise.reject(new Error("unused")),
					shareThing: async (args) => {
						shared.push(args);
						if (refuse)
							throw invalid("args", "leak", { message: { en: "Not saved: it holds a secret" } as never });
						return {
							id: "1",
							slug: "status",
							title: "Status",
							description: "",
							status: "published" as const,
							url: "https://pi.example.com/x/btcjon-sites/s/status/",
							filesCount: 1,
							updatedAt: "",
							createdAt: "",
						};
					},
				})),
			],
		},
		context,
	);
	// After the stand-ins, which bring a window of their own.
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: {
			write: async ([item]: [{ data: Record<string, Promise<Blob>> }]) => {
				const blob = await item.data["text/plain"]!;
				copied.push(await blob.text());
			},
		},
	});
	class Item {
		data: unknown;
		constructor(data: unknown) {
			this.data = data;
		}
	}
	Object.assign(globalThis, { ClipboardItem: Item });
	const pane = `thing:${shown}` as PaneId;
	page.render(
		<div data-coding-session={pi}>
			<div data-coding-area={pane}>
				<PaneTabMenu
					onClose={(panes) => closed.push(panes)}
					onShow={() => {}}
					shown={pane}
					tabs={[
						{ pane: "transcript" as PaneId, title: "Chat", closable: false },
						{ pane, title: "Status", closable: true },
					]}
				/>
			</div>
		</div>,
	);
	const trigger = await eventually(() => document.querySelector<HTMLElement>("[data-pane-group-menu]"), "the ⋯");
	return { shared, copied, closed, trigger };
}

it("shares the shown widget from the tabs' ⋯, copies its address and offers to open it", async () => {
	const { shared, copied, trigger } = await opened(widget);
	trigger.click();
	const item = await eventually(() => {
		const found = withText("Publish to Sites");
		return found?.getAttribute("aria-disabled") !== "true" && found;
	}, "the item");
	assert.ok(withText("Close"));
	item.click();
	await eventually(() => withText("Published & URL copied", "[role=status]"), "the toast");
	assert.deepEqual(shared, [{ thing: widget, workspace: pi }]);
	assert.deepEqual(copied, ["https://pi.example.com/x/btcjon-sites/s/status/"]);
	assert.equal(withText("Open", "[role=status] a")?.getAttribute("href"), "/x/btcjon-sites/s/status/");
});

it("offers no share for another kind, and still closes", async () => {
	const { closed, trigger } = await opened(board);
	trigger.click();
	const close = await eventually(() => withText("Close"), "Close");
	await eventually(() => !withText("Publish to Sites"), "no share");
	close.click();
	assert.deepEqual(closed, [[`thing:${board}`]]);
});

it("shares the focused widget by command, and says a refusal", async () => {
	const { shared, copied } = await opened(widget, true);
	await eventually(() => {
		// Looked up each time: the handler is a new one once Sites is there.
		const command = commandsAt(null).find((each) => each.command === "btcjon.sites.share-artifact");
		if (shared.length === 0) command?.handler.run(undefined);
		return shared.length > 0;
	}, "the share");
	await eventually(() => document.querySelector("[role=status] [data-tone=failed]"), "the refusal");
	assert.deepEqual(copied, []);
});
