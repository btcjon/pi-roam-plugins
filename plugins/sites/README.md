# Sites

Small static sites kept on this Pi. An agent (`save-site`) or a person (**New site**) saves one self-contained HTML page.
**Out of the box only people signed in to this Pi, and let in on Sites, can open one.**

## Making sites public

Start Pi Roam's server with `BTCJON_SITES_ORIGIN` set to the https address others reach your Pi at, such as
`BTCJON_SITES_ORIGIN=https://pi.example.com`. From then on **every** site, also those saved before, opens for anyone who has
or guesses its address, and each save publishes at once. Take the variable away and restart to close them again. The address
must be https and not this machine's own; anything else counts as not set.

## How it works

- **Files:** `~/.local/share/pi/btcjon-sites/<slug>/index.html`. A slug is `^[a-z0-9][a-z0-9-]{0,62}$`; `..`, hidden files
  and links out of the folder are never served.
- **Address:** `/x/btcjon-sites/s/<slug>/`. Search engines are asked not to list it. Deleting a site takes it offline at once.
- **Publish to Sites:** publishes an HTML widget (its newest version) or a Markdown document and copies its address:
  in a tab's right-click menu (`btcjon-tab-copy`), in the tabs' ⋯, and in ⌘K as **Publish this widget or document
  to Sites**. Sharing the same one again updates its page at the same address; another with the same title gets `-2`.
  Refused for anything in a place whose name says `(Private)`. A widget's saved state is not published: its page starts
  empty, and `pi.send` doesn't work there. `pane-menu.tsx` replaces the layout plugin's whole ⋯ menu; compare it after a
  Pi Roam update.
- **Sandbox:** a site has an origin of its own and can't reach Pi. That also means it can't load its own folder's other
  files: inline CSS and JavaScript, or load them from https.
- **Leak guard:** a save is refused, and a file put into the folder by hand is not served, when it looks like it holds a private key, an API key, a token or a `.env` secret.
  It names the kind and line, never the text. It is a net for accidents, not a proof that a page is clean.

Tests: `tests/sites.test.mjs` runs the rules, `test/server.test.ts` a real server with a public address, `test/local.test.ts`
one without, `test/share.test.tsx` the page's parts.
