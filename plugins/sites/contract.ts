import {
	arr,
	bool,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	ThingId,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { HTML_MAX } from "./helpers.ts";
import { messages } from "./messages.ts";
import { sitesPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const SitesView = sitesPlugin.view("sites");

/** `published`: anyone can open it. `local`: only people signed in to this Pi, as it names no public address. */
export const SiteStatus = oneOf("local", "published");

/** A site's address piece; the server refuses one that is no slug (`isValidSlug`) in the reader's words. */
export const Slug = str({ min: 1, max: 63 });

export const SiteRecord = obj({
	id: str({ min: 1, max: 80 }),
	slug: Slug,
	title: str({ min: 1, max: 160 }),
	description: str({ max: 500 }),
	/** Its address; a path on this Pi for a `local` one. */
	url: str({ max: 200 }),
	status: SiteStatus,
	filesCount: int({ min: 0 }),
	updatedAt: str(),
	createdAt: str(),
});

export type SiteRecordValue = Static<typeof SiteRecord>;

export const SaveSite = obj({
	slug: Slug,
	title: str({ min: 1, max: 160 }),
	/** Left out: an existing site keeps its own. */
	description: opt(str({ max: 500 })),
	html: str({ min: 1, max: HTML_MAX }),
	/** Refuses a slug that is taken instead of replacing that site. */
	createOnly: opt(bool()),
});

/** A widget or document to share, and the place it is seen from (a session it was opened in). */
export const ShareThing = obj({ thing: ThingId, workspace: WorkspaceId });

// One Sites for the whole Pi (no `make`): slugs name folders and addresses, so there is one list of them.
const SitesKindV1 = sitesPlugin.thing("gallery", {
	version: 1,
	state: {
		sites: arr(SiteRecord),
	},
	methods: {
		saveSite: method(SaveSite, SiteRecord),
		deleteSite: method(obj({ slug: Slug }), obj({ deleted: bool() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["sites"], atLeast: viewer },
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "saveSite", "deleteSite"],
			atLeast: participant,
		},
	},
	seed: { name: "Sites", input: {} },
});

/** Version 2: `shareThing` publishes a widget's newest version or a document's text; again, at the same address. */
export const SitesKind = SitesKindV1.evolve((e) =>
	e
		.addMethod("shareThing", ShareThing, SiteRecord)
		.changeTick("write", { gives: ["read", "saveSite", "shareThing", "deleteSite"] }),
);

export type SitesId = IdOf<typeof SitesKind>;
export const SitesId = str<SitesId>();
