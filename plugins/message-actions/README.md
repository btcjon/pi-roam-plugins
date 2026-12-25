# Message Actions

A small bar over the message under the pointer, in every conversation: **React**, **Reply**, and a `···` menu with
**Copy message**, **Read aloud**, **Pin**, **Follow up** and **Continue in new session**. On a touch screen a tap on a
message shows it; with the keyboard, focusing a control inside a message does.

- **Which messages:** what people sent and what agents answered, once committed. Not tool runs, markers or text still
  being written.
- **Text:** Reply, Copy, Read aloud and Continue use the stored Markdown, not what the page drew, without the
  `<sender …/>` block and mention details that only the agent reads.
- **Marks:** reactions, 📌 and 🚩 stay in this browser (a stored page slot, per person and conversation) and show under
  their message. No agent and no other person sees them. Follow up is the way back to an older message: Pi Roam's own
  "read" mark only moves forward.
- **Continue in new session** makes a session in the place this one is in (Root for a session right below it), Private
  if this one is, and writes the quoted message into its draft. Nothing is sent, and the rest of this conversation does
  not come along: it is no fork. It never falls back to another place, so a private place's text stays there.
- **Selected text:** the bar hides while text is selected in the pane, so `btcjon.selection-bar` has the room.

## How it works

One `footer` composer part per pane, drawing nothing there. It finds its pane with `closest()`, listens on it for
pointer and focus events, and draws one bar in `document.body`, where no row clips it. The transcript's DOM is read,
never written: marks show through a constructed stylesheet that sets one custom property per marked row.

All of Pi Roam's selectors are in `SELECTORS` (`helpers.ts`); `actions.css` repeats the row ones. If Pi Roam changes its
DOM, the bar stops showing and nothing else breaks.

A pane without a composer (a conversation you may only read) has no bar. On a phone the composer shows two footer parts;
one after those is only there while its More menu is open.

Tests: `tests/message-actions.test.mjs`.
