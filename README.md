# dsx

Reads the design system of a live webpage from its own CSS. Every value it writes names the CSS rule that sets it, so nothing is guessed from pixels.

Early version: tested on five sites, December 2026.

## Run

Needs Node 22 or later and Google Chrome or Chromium. No npm packages.

```
npx github:arenagroove/dsx <url> [outdir]
```

Or clone the repository and run:

```
node dsx.mjs <url> [outdir]
```

`outdir` defaults to `dsx-out`. Open `summary.html` in it first.

- dsx looks for Chrome in the usual places on Windows, macOS and Linux. Set `CHROME_PATH` to use another one.
- Set `DSX_DEBUG=1` to print the time each step takes.
- A run takes about a minute. Pages with very large stylesheets, such as tailwindcss.com, take about 3 minutes.

## What it writes

- `summary.html`: the design system on one page.
  - Colour swatches.
  - Each text style as a crop of the page itself.
  - Each component in its default, hover, focus-visible and active states, as crops, with the declarations that change.
  - Spacing, corners and shadows, and breakpoints.
  - Crops show elements in their final state: entrance animations are skipped, and opacity is set to 1 for the crop.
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
- `evidence.json`: everything measured, for checking.

## How it works

It opens the page in headless Chrome and talks to it over the DevTools protocol. Chrome reports which rule wins for each value (`CSS.getMatchedStylesForNode`), so minified, bundled, CSS-in-JS and cross-origin stylesheets all read the same way. Hover, focus and active come from `CSS.forcePseudoState`.

## Tested on

igmfassaden.de, apple.com, tailwindcss.com, mui.com and stripe.com, December 2026, on Windows. Values spot-checked against each site's CSS matched. macOS and Linux have not been tested.

## Known limits

- It reads one URL; it cannot work from a screenshot or an image.
- Menus and overlays opened by a click are not captured.
- Elements in carousels, closed menus or visually hidden text get no crop in `summary.html`.
- States are read at 1280 px only, for the 14 most common component types.
- A breakpoint between the three sampled widths is missed.
- Text-style names come from CSS selectors and still need a person to say which is "body" or "primary".
- Colour names are the site's variables for that value; where a site gives one colour several names, the one dsx picks may not be the most meaningful.
- Selectors in `components.css` are the example element's tag and classes, not the site's rule.

## Licence

MIT. See [LICENSE](LICENSE).
