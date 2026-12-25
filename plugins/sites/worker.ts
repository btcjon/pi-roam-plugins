import { arr, bool, defineFacet, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { SiteRecord, SitesId, SitesKind, Slug } from "./contract.ts";
import { HTML_MAX } from "./helpers.ts";

export default defineFacet((_host, self) => {
	thingTools(self, SitesKind, {
		description:
			"Sites: save a self-contained HTML page as a small site on this Pi. Where this Pi names a public address for them, a site is public at once. A leak guard refuses pages holding secrets.",
		tools: () => [listTool(), saveTool(), deleteTool()],
	});
});

function listTool() {
	return defineTool({
		name: "list",
		description: "Lists the sites, the last saved first, each with its slug, title, address and status.",
		parameters: obj({ sites: SitesId }),
		structuredOutputSchema: obj({ sites: arr(SiteRecord) }),
		replay: "safe",
		execute: async ({ sites }, _api, context) =>
			answered({
				sites: await chord(async (ctx) => (await getThingWith(SitesKind, sites, "read", ctx)).sites.value, context),
			}),
	});
}

function saveTool() {
	return defineTool({
		name: "save-site",
		description:
			"Creates the site at `slug`, or replaces the page of the one already there (list first if you don't mean to). With the answered `status` `published` it is PUBLIC at once: anyone with the `url` can open it without a sign-in, so save nothing private here unless a person asked for exactly that. With `local` only people signed in to this Pi open it. `html` is one whole page: inline its CSS and JavaScript or load them from https; other files of the site and form submits don't work. Refused when the page looks like it holds a key, token or other secret.",
		parameters: obj({
			sites: SitesId,
			slug: Slug,
			title: str({ min: 1, max: 160 }),
			description: opt(str({ max: 500 })),
			html: str({ min: 1, max: HTML_MAX }),
		}),
		structuredOutputSchema: obj({ site: SiteRecord }),
		execute: async ({ sites, slug, title, description, html }, _api, context) =>
			answered({
				site: await chord(
					async (ctx) =>
						(await getThingWith(SitesKind, sites, "write", ctx)).saveSite(
							{ slug, title, html, ...(description === undefined ? {} : { description }) },
							ctx,
						),
					context,
				),
			}),
	});
}

function deleteTool() {
	return defineTool({
		name: "delete-site",
		description:
			"Deletes a site for good: its files and its entry. Answers `deleted: false` when there is none at `slug`.",
		parameters: obj({ sites: SitesId, slug: Slug }),
		structuredOutputSchema: obj({ deleted: bool() }),
		execute: async ({ sites, slug }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SitesKind, sites, "write", ctx)).deleteSite({ slug }, ctx),
					context,
				),
			),
	});
}
