import { workPlugin } from "./plugin.ts";

export const messages = workPlugin.messages({
	en: {
		kindTitle: "Work",
		viewTitle: "Work",
		railLabel: "Work",
		tickRead: "Read work board",
		tickWrite: "Update work items",
		newItem: "New work item",
		activeTab: "Active",
		historyTab: "History",
		emptyActive: "No active work items. Click New work item or ask an agent to file one.",
		emptyHistory: "No completed or dropped work items yet.",
	},
});
