// The feed's name maker on the page: its side pane's token, which only `/v1/web`'s maker declares.
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode, RefObject } from "react";

/** Needs Me beside a session's conversation. */
export const InboxPane = plugin("btcjon.needs-me").sidePart<undefined>("side-feed");

/**
 * "Ask a question" for any request's card: what was asked and answered so far, and the button that sends `text`, the card's
 * own text box, to the agent. It never answers the request. Draws nothing for a reader who may not ask or read it.
 */
export type AskBackProps = {
	readonly request: RequestId;
	/** The text box's words. */
	readonly text: string;
	/** The question is sent: empty the text box. */
	readonly onAsked: () => void;
	/** The button was pressed with nothing written. */
	readonly onEmpty?: () => void;
	/** Whether the reader may ask now. */
	readonly onCanAsk?: (can: boolean) => void;
	/** Asks, for the card's own shortcut. */
	readonly ask?: RefObject<(() => void) | undefined>;
	readonly disabled?: boolean;
	/** The request is over: what was asked stays, the button goes. */
	readonly settled?: boolean;
	/** Beside the button, in its row. */
	readonly children?: ReactNode;
};
