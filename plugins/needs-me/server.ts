import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { AskRequest, InboxKind } from "./contract.ts";
import { serveAskBack } from "./desk.ts";

export default defineFacet((host, self) => {
	serveRequestTypes(self, [AskRequest]);
	serveAskBack(host);
	thingServer(host, InboxKind, { values: [], implement: () => ({}) });
});
