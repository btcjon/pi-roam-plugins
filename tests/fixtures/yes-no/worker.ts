// A tool whose call sleeps until its request is settled, so its agent stays busy meanwhile.
import { bool, defineFacet, obj, type RequestId, str } from "@earendil-works/pi-roam/v1";
import { RequestSettled, raiseAsAgents, withRequestInvocation } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { GateKind, YesNo } from "./contract.ts";
import { yesNoPlugin } from "./plugin.ts";

const ASKED = yesNoPlugin.id("asked");

export default defineFacet((_host, self) => {
	thingTools(self, GateKind, { description: "Asks a person yes or no and waits.", tools: () => [askTool()] });
});

const askTool = () =>
	defineTool({
		name: "ask",
		description: "Asks a person yes or no and waits.",
		parameters: obj({ question: str({ min: 1, max: 200 }) }),
		structuredOutputSchema: obj({ approved: bool() }),
		execute: async (input, api, context) => {
			let request = await api.memo<RequestId>(ASKED, context);
			if (request === undefined) {
				const call = { conversationId: api.conversationId, callId: api.callId, taskId: api.taskId };
				({ request } = await raiseAsAgents(YesNo, { input, why: "" }, withRequestInvocation(call, context)));
				await api.memo<RequestId>(ASKED, request, context);
			}
			const settled = await api.readSignal(RequestSettled, request, context);
			if (settled === undefined)
				return { kind: "sleep", checkpoint: { request }, signals: [RequestSettled.key(request)] };
			const result = settled.kind === "value" ? settled.value.result : undefined;
			return answered({ approved: (result as { approved?: boolean } | undefined)?.approved === true });
		},
	});
