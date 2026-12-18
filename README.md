# dsx

Reads the design system of a live webpage from its own CSS. Every value it writes names the CSS rule that sets it, so nothing is guessed from pixels.

## Run

```
node dsx.mjs <url> [outdir]
```

Needs Node 22 or later and Google Chrome. No npm packages. Set `CHROME_PATH` if Chrome is not at `C:/Program Files/Google/Chrome/Application/chrome.exe`. Set `DSX_DEBUG=1` to print the time each step takes.

A run takes about a minute; pages with very large stylesheets (tailwindcss.com) take about 3 minutes.

## What it writes

- `tokens.css`
  - Colours on the page, under the site's own variable names where it has them, with their share of text and background.
  - Font families and every text style in use, with size, line height, weight, letter-spacing and the px value at 1280, 768 and 390 px wide.
  - Spacing, corner radius, shadows and breakpoints.
  - `@media` blocks for text sizes that change at a breakpoint, including variables the site redefines inside media queries.
- `components.css`
  - Links, buttons and form controls, grouped by look.
  - Their hover, focus-visible and active states, forced in Chrome, including `::before` and `::after` and focus rings drawn on a parent through `:focus-within`.
  - Components with no visible keyboard focus are flagged.
  - Fixed or sticky bars that change when the page scrolls.
- `summary.html`: the design system on one page.
  - Colour swatches.
  - Each text style as a crop of the page itself.
  - Each component in its default, hover, focus-visible and active states, as crops, with the declarations that change.
  - Spacing, corners and shadows, and breakpoints.
  - Crops show elements in their final state: entrance animations are skipped, and opacity is set to 1 for the crop.
- `evidence.json`: everything measured, for checking.

## How it works

It opens the page in headless Chrome and talks to it over the DevTools protocol. Chrome reports which rule wins for each value (`CSS.getMatchedStylesForNode`), so minified, bundled, CSS-in-JS and cross-origin stylesheets all read the same way. Hover, focus and active come from `CSS.forcePseudoState`.

## Tested on

igmfassaden.de, apple.com, tailwindcss.com, mui.com and stripe.com, December 2026. Values spot-checked against each site's CSS matched. Runs on all five are kept locally in `samples/`, which is not in git: the summaries hold screenshots of other people's sites.

## Known limits

- Menus and overlays opened by a click are not captured.
- Elements in carousels, closed menus or visually hidden text get no crop in `summary.html`.
- States are read at 1280 px only, for the 14 most common component types.
- A breakpoint between the three sampled widths is missed.
- Text-style names come from CSS selectors and still need a person to say which is "body" or "primary".
- Selectors in `components.css` are the example element's tag and classes, not the site's rule.
