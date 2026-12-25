# Tab Copy

Right-click a pane tab to copy from it:

| Row | Copies |
| --- | --- |
| ID | Chat: the session ID. A thing: its ID. A subagent: its conversation ID. Anything else: the pane ID (`side:pi.files.pane`) |
| Path | An open file: its full path. Anything else: the address that opens the tab, without the host |
| Link | The same address with the host |
| Title | The tab's label |

**Publish to Sites**, on a widget's or document's tab, asks `btcjon.sites` to publish it. Without that plugin the row says
so and does nothing.

**Close options…** opens Pi Roam's own tab menu (Close, Close others…), which has no place for more items. A long press
on touch still opens that one directly.

`target.ts` works out the values, `web.tsx` draws the menu. Test: `tests/tab-copy.test.mjs`.
