# Obsidian Theme

A quiet look for all of Pi Roam. CSS only: no data, no settings. Light and dark follow the person's own Theme setting.

**Direction, "Obsidian & one cyan":** a calm, precise workstation. Three planes (sunken chrome, the page's canvas, raised
popups) say what is where, so borders can be quiet. Neutrals carry a graphite hue; light is a warm
off-white. One desaturated cyan marks only focus, selection and information. The main button is ink, not blue.

- `tokens.css`: Elanor's `--semantic-*` tokens. The dark values stand twice (the person's choice, the device's scheme):
  a colour is changed in both, and in light. The test compares them.
- `components.css`: what tokens can't say (button hierarchy, pills, popups, scrollbars). Every rule is `:where()`, so it
  beats Elanor's layered CSS and loses to any plugin's own class. No sizes, no outlines: layout and focus rings stay Elanor's.
  Elanor's class names are matched by their unhashed start (`button-module_root`), so an update that renames a component
  loses its refinement and nothing else. One exception: the working mark's beacon is `!important`, as the comet it
  replaces is the transcript plugin's own class.

A theme plugin that sets its palette inline on the root wins over these colours.

`tests/theme.test.mjs` checks the token sets, WCAG contrast in both schemes and the `:where()` rule.
