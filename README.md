# dsx

Reads the design system of a live webpage from its own CSS. Colours, text styles, corners, shadows and component states name the CSS rule that sets them, so they are not guessed from pixels.

Early version: tested on five sites, December 2026.

![The top of summary.html for arenagroove.github.io/awesome-creative-dev-tools: three colour swatches named by the site's variables, then each text style with its values and a crop of the page](docs/example.png)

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
- On the sites tested, a run took 40 to 90 seconds, and just over 3 minutes on tailwindcss.com, whose stylesheets are very large.

## Use with Claude Code

`skills/dsx/SKILL.md` is an agent skill that runs dsx when you ask for a website's design system. To install it for all your projects, copy the `skills/dsx` folder into `~/.claude/skills/`, so the file ends up at `~/.claude/skills/dsx/SKILL.md`.

## What it writes

- `summary.html`: the design system on one page.
  - Colour swatches.
  - Each text style as a crop of the page itself, for the 60 most used.
  - Each component in its default, hover, focus-visible and active states, as crops, with the declarations that change.
  - Spacing, corners and shadows, and breakpoints.
  - Crops are taken with transitions switched off, after entrance animations have had time to finish. Where the element, anything inside it or a parent is still drawn below full opacity, it is shown at opacity 1 for the crop.
- `tokens.css`
  - The 40 most used text colours and 40 most used background colours, under the site's own variable names where it has them, with their share of all text and all painted background on the page.
  - Font families, and every text style used on at least three elements or for 0.3% of the text, with size, line height, weight, letter-spacing and the px value at 1280, 768 and 390 px wide.
  - Spacing as measured on the page at 1280 px: for padding, margin and gap, the 12 values used most often, each on at least two elements, with the site's variables that have the same px value at 1280 px marked as possible matches.
  - Corner radius and shadows, and the media queries in the CSS.
  - `@media` blocks for text sizes that change at a breakpoint, including variables the site redefines inside media queries.
- `components.css`
  - Links, buttons and form controls, grouped by look.
  - Their hover, focus-visible and active states, forced in Chrome, including `::before` and `::after` and focus rings drawn on a parent through `:focus-within`.
  - A component is flagged when keyboard focus changes none of what dsx checks: the element's outline, text or background colour, box-shadow, underline or border colour; the outline, shadow, background or opacity of its `::before` or `::after`; and the outline, shadow or background of its two nearest ancestors.
  - Fixed or sticky bars, up to three, and how their styles and classes change after scrolling 900 px.
- `evidence.json`: everything measured, for checking.

## How it works

It opens the page in headless Chrome and talks to it over the DevTools protocol. Chrome reports which rule wins for each value (`CSS.getMatchedStylesForNode`), so minified, bundled, CSS-in-JS and cross-origin stylesheets all read the same way. Padding, margin and gap are measured on the page; they are not traced to a rule. Hover, focus and active come from `CSS.forcePseudoState`.

## Tested on

igmfassaden.de, apple.com, tailwindcss.com, mui.com and stripe.com, December 2026, on Windows. Values spot-checked against each site's CSS matched. dsx looks for Chrome in the standard places on macOS and Linux too, but it has not been run there yet.

## Known limits

- It reads one URL; it cannot work from a screenshot or an image.
- Menus and overlays opened by a click are not captured.
- Elements in carousels, closed menus or visually hidden text get no crop in `summary.html`, and neither do text styles beyond the 60 most used.
- States are read at 1280 px only, for the 14 most common component looks.
- Content inside shadow DOM (web components) is not read, and variables set in stylesheets attached by script (`adoptedStyleSheets`) are missed.
- Crops show faded elements at full opacity, including ones the design makes semi-transparent on purpose.
- Text sizes are compared at three widths only, so a rule that applies only between them (for example from 800 to 1000 px) is missed.
- Text-style names come from CSS selectors and still need a person to say which is "body" or "primary".
- Colour names are the site's variables for that value; where a site gives one colour several names, the one dsx picks may not be the most meaningful.
- Selectors in `components.css` are the example element's tag and classes, not the site's rule.

## Licence

MIT. See [LICENSE](LICENSE).
