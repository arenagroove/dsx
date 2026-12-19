---
name: dsx
description: Reads the design system of a live webpage (colours, type styles, spacing, breakpoints, and the hover, focus and active states of links and buttons) from the site's own CSS, and writes summary.html, summary.json, tokens.css, components.css and evidence.json. Use when the user asks for the design system, design tokens, styles or component states of a website given by URL. Not for screenshots or images: dsx needs a live URL.
---

# dsx

dsx is a command-line tool (https://github.com/arenagroove/dsx). It opens the page in a headless Chrome on the user's computer, reads which CSS rules set each value, and writes the results to a folder. This skill runs it and reports what it found.

## Before running

- dsx needs Node 22 or later and Chrome or Chromium on the user's computer. If `node --version` shows a version below 22, stop and tell the user.
- It reads public pages only. It uses a new, empty Chrome profile, so pages behind a login cannot be read.

## Run

```
npx --yes github:arenagroove/dsx <url> dsx-out/<host>
```

- `<host>` is the site's host name, for example `dsx-out/example.com`.
- `--yes` lets npx fetch dsx from GitHub without stopping to ask. The first run downloads it; later runs use npx's cache. If the user wants a fixed version, add its tag: `github:arenagroove/dsx#v0.1.5`.
- A run takes 40 seconds to 2½ minutes, and 3 to 5 minutes on pages with very large stylesheets. Run it in the background where you can.
- When it finishes, it prints one line with counts, such as `text styles 15, text colours 4`.
- If it fails, tell the user what the message says:
  - `Chrome not found` or `could not start Chrome`: ask where Chrome or Chromium is installed, then run again with `CHROME_PATH` set to that path.
  - `dsx needs Node 22 or later`: the user needs to update Node.
  - `Chrome closed unexpectedly`: run it once more. If it happens again, report it.

## Read the result

Read `summary.json` in the output folder, and only that file, to write the report. It is 12 to 52 KB.

Do not open `summary.html` or `evidence.json`. They are 0.2 to 1.2 MB each, made of images and raw measurements, and would use hundreds of thousands of tokens. `summary.html` is for the user to open in a browser.

For a specific question that `summary.json` does not answer, such as which CSS rule sets a colour, search `tokens.css` or `components.css` for that one value. Do not read them whole: on large sites `tokens.css` is over 100 KB.

## Report

1. Tell the user the output folder, and that `summary.html` in it shows everything on one page in a browser.
2. Sum up the site's system in a few lines:
   - the main colours: variable name, hex value and what they are used for;
   - the type scale: each style's name, size and weight;
   - keyboard focus: name the components whose `keyboardFocus` is `none`.
   - contrast: the pairs in `contrast.pairs` with `aa: false`, with their ratio and an example of the text, and the share of text that was not measured (`contrast.notMeasured`: text over pictures, gradients or see-through fixed bars);
   - fonts: each family in `fonts` and the weights it loaded (`loaded: true`). Do not say whether a font may be reused: that depends on its licence.
3. Say what dsx could not show for this site: the text styles and components with `picture: false` (no picture of them in `summary.html`), menus or overlays opened by a click, and anything that looks wrong. Where `pictureShows` is set, the picture is of another element with the same style, because the example was covered or cut off; that is expected, not an error.

## Keep claims true

- Colours, text styles, corners, shadows and component states name the CSS rule that sets them, in `tokens.css` and `components.css`.
- Spacing is measured on the page, not traced to a rule.
- Names starting `--text-`, `--font-family`, `--radius` and `--shadow`, and `--color-` followed by a hex value, are given by dsx. Other names are the site's own.
- Anything you add yourself, such as which style is "primary", is your own reading: say so.
