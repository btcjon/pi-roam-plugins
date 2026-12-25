# Work Board

A board of work items for people and agents: what is wished for, when it counts as working, who has it, and a bar of how far
the work is. A **History** and an **Ideas** view sit beside the active items.

- **Live needs two others:** an item goes live only with a passed review and a real try recorded as working. The names given
  for reviewer and tester are typed in, not checked: this keeps honest people honest, it is no access control.
- **Agent tools:** `btcjon__work__board__*` list, create, stage, review, prove, comment and send.
- **Sending an item to a session** writes a brief to its agent. Only someone who may send to that session can; whoever may
  write on the board alone can't.

## Opening it beside the chat

While a session shows, a plain click (or Enter) on Work in the coding sidebar opens the board in the
session's side area, or focuses its tab there. Anywhere else, with a modifier key or another mouse button, and for any
other link to the board, the link opens the full page as always.

Opening the pane is Pi Roam's own API (`sidePart`, `useSessionSide().open`). Taking the click is a workaround: a plugin
can't say how its thing's row opens, so `open-beside.ts` listens on the page's root element and prevents the click before
Pi Roam's link listener on the document sees it. It knows the link by `data-coding-thing` (the board's id);
if an update renames it, Work opens as a full page again.

Tests: `tests/work.test.mjs` runs the rules, `test/server.test.ts` the board on a real server.
