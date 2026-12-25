# Plugins for Pi Roam

Seven small plugins for [Pi Roam](https://github.com/earendil-works/pi), made for one person's Pi and cleaned up to share.
Not affiliated with or endorsed by Earendil Inc.

| Plugin | What it does | Status |
| --- | --- | --- |
| [Needs Me](plugins/needs-me) | The Inbox as one feed: answer each request on its card, or ask the agent back first | Works |
| [Work Board](plugins/work) | Work items that go live only after a review and a real try | Works |
| [Sites](plugins/sites) | Save a page, a widget or a document as a small site; private unless you name a public address | Works |
| [Selection Bar](plugins/selection-bar) | Select text in a reply to ask, quote, explain or improve | Works |
| [Message Actions](plugins/message-actions) | React, reply, copy, read aloud, pin or continue from any message | Works |
| [Tab Copy](plugins/tab-copy) | Right-click a tab to copy its ID, path, link or title | Works |
| [Obsidian Theme](plugins/theme) | A quiet dark and light look, CSS only | Works |

**Works** means the plugin this was cleaned up from is in use on its author's Pi.

## Install

With your Pi running:

```sh
git clone https://github.com/btcjon/pi-roam-plugins.git
pi-roam plugin install ./pi-roam-plugins
```

or, without a clone, `pi-roam plugin install git:github.com/btcjon/pi-roam-plugins`. Pi Roam shows what it found and asks first.
A plugin runs with your Pi's full rights: read the code before you install it.

All seven come on. Turn off what you don't want:

```sh
pi-roam plugin off btcjon.theme btcjon.tab-copy
```

`pi-roam plugin remove <source>` takes them all away; their data stays.

## Compatibility

- Pi Roam 1.10 or newer 1.x, Node 26.15.1 or newer (Pi Roam brings its own).
- Installed from a folder into an empty Pi Roam 1.10.0, all seven loaded. The tests run against Pi Roam 1.11.0 from npm.
- Four plugins read or replace parts of Pi Roam's page that are no promised API: Selection Bar, Message Actions, Work Board
  (its click beside the chat) and Sites (the tabs' ⋯ menu). A Pi Roam update can break those parts.
- Another plugin that replaces the tabs' ⋯ menu, or opens a popup on selected text, conflicts with Sites or Selection Bar.

## Work on it

```sh
npm ci
npm run check      # types, lint, pi-roam plugin check
npm test           # rules, and real servers with a scripted model
npm run test:page  # the page's parts
```

## Licence

MIT, see [LICENSE](LICENSE). Parts that come from others are named in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
