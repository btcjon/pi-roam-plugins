# Selection Bar

Select text in a reply and one slim pill shows below it:

`[ Ask or describe edits… ] | Quote | Explain | Improve | ›`

| Action | What it does |
| --- | --- |
| Type, then **Enter** | Sends the quote and your words at once |
| **Explain**, **Improve** | Sends the quote with that request at once |
| **Quote** | Puts the quote into the composer and focuses it, for a longer reply |
| **›** | Copy, Why?, Challenge (both send at once), Queue note |
| **Queue note** | Adds the quote, and what you typed, to the composer without sending; add as many as you like |

Escape or a click outside closes it.

- Sends go straight through the conversation's own Send (`AgentConversation.submit`), not through the composer, so a draft
  there stays untouched. An agent at work takes the message at its next step, as with Enter in the composer.
- Exception: in an archived subagent the message goes into the composer instead, whose own Send restores the subagent.
- A refused send stays in the pill with its reason, Retry and Back; closed meanwhile, it waits in the composer.

Another plugin that opens a popup over selected text (such as `rolandk.quote`) opens beside this one: keep one of the two off.

`bar.ts` holds the words and the placement, `selection.ts` reads the selection, `web.tsx` draws the pill. Test:
`tests/selection-bar.test.mjs`.
