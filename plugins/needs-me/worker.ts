import {
	allow,
	arr,
	constant,
	contribute,
	defineFacet,
	deny,
	described,
	obj,
	opt,
	PersonId,
	SessionRequestReceipt,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { defineExtension, raiseAsAgents, withRequestInvocation } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	HarnessPlugins,
	SessionHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ASK_FIELDS, AskRequest, InboxKind } from "./contract.ts";
import { AskAgent } from "./own.ts";
import { inboxPlugin } from "./plugin.ts";
import { AskedBack, AskWaiter } from "./tasks.ts";

export default defineFacet((host, self) => {
	thingTools(self, InboxKind, {
		description:
			"Ask a person anything: `ask` puts one card in Needs Me, the Inbox and this conversation. Every card has your choices, a text box and a way to ask you something back.",
		tools: () => [askTool()],
	});
	contribute(host, inboxPlugin.id("asks"), (own) => {
		own.contribute(HarnessPlugins, [
			defineExtension({ name: inboxPlugin.id("asks"), tasks: [AskWaiter, AskedBack] }),
		]);
	});
	host.serve(
		AskAgent,
		(_params, _principal, _admitted, own) => {
			const harness = own.registry(SessionHarness);
			return {
				ask: async ({ conversation: key, ...input }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					if (open.closing) throw new Error("inbox: the session is closing");
					const conversation = await open.durable.conversation(conversationId(key), ctx);
					if (conversation === undefined) throw new Error("inbox: the conversation is gone");
					await conversation.commit(async (tx) => {
						await tx.createTask(AskedBack, input, {
							ownership: { kind: "conversation" },
							conversationId: conversation.id,
							background: true,
						});
					}, ctx);
					open.durable.resume();
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("inbox: the server only")),
		},
	);
});

function askTool() {
	return defineTool({
		name: "ask",
		description:
			"Asks a person a question. Use this for every question, decision or choice, instead of `pi__things__workspace__ask`. " +
			"They can pick one of `choices`, write their own answer, or do both; or ask you something back first, which you just answer: the question stays open. " +
			"Returns at once. The answer (choice and note together) comes to this conversation as a message, so end your turn when you need it. " +
			"An answer is an answer to this question only: it approves no message, payment or delete that needs its own approval.",
		parameters: obj({
			question: described(ASK_FIELDS.question, "What you ask, on its own: one decision, in plain words."),
			choices: opt(
				described(
					ASK_FIELDS.choices,
					"Answers to pick from, your recommendation first. They can always write another.",
				),
			),
			why: opt(described(str({ max: 2000 }), "One or two sentences that help them decide.")),
			to: opt(described(arr(PersonId), "Who to ask. Omit to ask the session's people.")),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		replay: "safe",
		execute: async ({ question, choices, why = "", to }, api, context) => {
			const ask = { question, ...(choices === undefined ? {} : { choices: [...choices] }) };
			// The waiter lives on after this call and is the one the answer wakes, so the request is raised as its own.
			const taskId = await api.createTask(
				AskWaiter,
				{ callId: api.callId, ask, why, to: to === undefined ? null : [...to] },
				{ ownership: { kind: "conversation" }, background: true, abandonOnRestart: false, key: "waiter" },
				context,
			);
			return answered(
				await raiseAsAgents(
					AskRequest,
					{ input: ask, why, ...(to === undefined ? {} : { to: [...to] }) },
					withRequestInvocation({ conversationId: api.conversationId, callId: api.callId, taskId }, context),
				),
			);
		},
	});
}
