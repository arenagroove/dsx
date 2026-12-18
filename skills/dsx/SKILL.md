---
name: dsx
description: Reads the design system of a live webpage (colours, type styles, spacing, breakpoints, and the hover, focus and active states of links and buttons) from the site's own CSS, and writes tokens.css, components.css, evidence.json and a visual summary.html. Use when the user asks for the design system, design tokens, styles or component states of a website given by URL. Not for screenshots or images: dsx needs a live URL.
---

# dsx

Runs [dsx](https://github.com/arenagroove/dsx) on a live URL. It needs Node 22 or later and Chrome or Chromium on the user's machine.

## Run

```
npx --yes github:arenagroove/dsx <url> <outdir>
```

- `--yes` lets npx fetch dsx from GitHub without stopping to ask.
- Use an output folder named after the site, such as `dsx-out/example.com`.
- A run takes 40 to 90 seconds, and over 3 minutes on pages with very large stylesheets. Run it in the background where you can.
- If it says Chrome was not found, ask the user where Chrome or Chromium is installed and set `CHROME_PATH` to that path.
- If it says Node is too old, tell the user it needs Node 22 or later.

## Report

1. Point the user to `summary.html` in the output folder.
2. Sum up the site's system in a few lines: the main colours with their variable names, the type scale, and whether keyboard focus is visible on its links and buttons.
3. Say what dsx could not show for this site: the "no image" notes in the summary, menus or overlays opened by a click, and anything that looks wrong in the crops.

Colours, text styles, corners, shadows and component states name the CSS rule that sets them, in `tokens.css`, `components.css` and `evidence.json`. Spacing is measured on the page, not traced to a rule. Anything you add yourself, such as which style is "primary", is your own reading: say so.
