import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { GateKind, YesNo } from "./contract.ts";

export default defineFacet((host, self) => {
	serveRequestTypes(self, [YesNo]);
	thingServer(host, GateKind, { values: [], implement: () => ({}) });
});
