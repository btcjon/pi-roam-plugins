// The board's name maker on the page: its side pane's token, which only `/v1/web`'s maker declares.
import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The Work board beside a session's conversation (`~side/btcjon.work.side-board`). */
export const WorkPane = plugin("btcjon.work").sidePart<undefined>("side-board");
