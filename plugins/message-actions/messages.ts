import { messageActionsPlugin } from "./plugin.ts";

export const messages = messageActionsPlugin.messages({
	en: {
		bar: "Message actions",
		react: "React",
		reactWith: (emoji: string) => `React with ${emoji}`,
		reply: "Reply",
		more: "More actions",
		copy: "Copy message",
		copied: "Copied",
		notCopied: "Couldn't copy",
		notRead: "Couldn't read this message",
		readAloud: "Read aloud",
		stopReading: "Stop reading",
		nothingToRead: "Nothing to read aloud",
		pin: "Pin",
		unpin: "Unpin",
		followUp: "Follow up",
		followedUp: "Clear follow up",
		continueNew: "Continue in new session",
		sessionName: "New session",
	},
});
