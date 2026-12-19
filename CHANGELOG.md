# Changelog

## 0.1.6 (2026-12-19)

- Tests: `npm test` runs dsx on seven small pages with known values and checks about 85 results: contrast, the rule cited for a value, sizes at three widths, states, font faces and pages that fail to load. See Tests in the README.
- Found by those tests, and fixed:
  - With cascade layers, an `!important` declaration in an earlier layer wins over one in a later layer, the reverse of the usual order. dsx cited the later one.
  - A `revert-layer` value was cited as if it were the value, instead of the rule in the earlier layer it hands back to. `revert` now hands back to the browser's own stylesheet.
  - A nested rule was cited as written inside its parent (`& .child`); it is now named in full (`.nest .child`).
  - A colour that a variable takes only inside part of the page (`.dark { --text: #fff }`) was listed as held by no variable, as `--color-ffffff`. It now keeps the variable's name, with the selector of the part, in `summary.json` (`scope`), `summary.html` and `tokens.css`.
  - A line height that no rule sets was written as `undefined` in `tokens.css`, and as NaN in the sizes. It is now written as `normal`.
- A text size or line height whose rule dsx cannot find was written as `undefined` in `tokens.css` (on gov.uk, Stripe and Tailwind). It is now the value measured on the page, with a comment saying no rule was found.
- At 390 px, a page without a `<meta name="viewport">` tag is laid out 980 px wide, as a phone does; the README now says so.

## 0.1.5 (2026-12-19)

- A page that did not load is no longer read. Before, dsx read Chrome's own error page, or a server's 404 page, as if it were the site, and finished as a success. Now it stops with the reason (for example `net::ERR_NAME_NOT_RESOLVED`, or `HTTP 404`), writes nothing and exits with code 1.
- Every command sent to Chrome must be answered within 3 minutes. Before, a Chrome that stopped answering without closing left dsx waiting forever.
- Font faces are reported as `loaded` instead of `downloaded`, in `summary.json` and `summary.html`. "Loaded" is the browser's own status, and a face can load from a font installed on the visitor's computer without any download.
- The skill lists every token name dsx gives (`--font-family`, `--radius` and `--shadow` were missing), as the README already did.
- The README shows how to run a fixed version: `npx github:arenagroove/dsx#v0.1.5`.

## 0.1.4 (2026-12-18)

- Contrast: each text colour on the colour behind it, with its ratio and whether it meets WCAG AA (4.5:1, or 3:1 for large text), in `summary.html` and in `summary.json` (`contrast`). The colour behind text is taken from its parents' backgrounds or from a coloured box laid under it, such as a header's background layer, or a parent's `::before` or `::after` overlay. Text over a picture or gradient, or on a see-through fixed bar, is counted apart, and text a visitor cannot see (inside a parent at opacity 0, cut away by its own or a parent's hidden overflow, such as 1 px screen-reader text, or above the top of the page) is left out. Ratios are compared unrounded, as WCAG requires.
- Font files: every face the page declares, by weight and style, with its file and whether the page downloaded it, in `summary.html` and in `summary.json` (`fonts`).
- The temporary Chrome profile is deleted only after Chrome has exited, with retries for up to 10 seconds. The 0.1.3 retries were not enough: in a series of about twenty runs on Windows, two profiles of about 3,500 files each were left half-deleted. A run now takes about 4 seconds longer.

## 0.1.3 (2026-12-18)

- Pictures are checked: a crop is left out when its element is mostly cut away by a parent that hides overflow, or covered by something drawn on top of it (a cookie banner, a header, another slide). Wrong pictures found this way: the GitHub button on mui.com showed the cookie banner; a text style on gamomat.berlin showed the line above it.
- When the example element cannot be shown, dsx pictures up to four other elements with the same text style or look, and says so (`pictureShows` in `summary.json`).
- Elements in a sticky bar further down the page, such as a tab bar inside a section, are scrolled to instead of looked for at the top of the page. On tailwindcss.com, pictures went from 60 to 68.
- `!important` is no longer part of values: `800 !important` is now `800`, and the citation says "marked !important".
- Variables in stylesheets attached by script (`document.adoptedStyleSheets`) are read.
- A winning `inherit`, often from a CSS reset rule, is followed up to the rule that sets the value. On linear.app, text sizes, weights and line heights had been reported as `inherit`.
- Values set only by the browser's own stylesheet are cited as such ("browser default for `h2`"), instead of being credited to a rule of the site's further up the page or having no source.
- Where a weight or letter spacing is written as `var(...)` or `inherit`, the summary also gives the value it comes to.
- Corner radii in rules added by script (CSS-in-JS, such as MUI's) are traced: Chrome lists only the four corners there, not `border-radius`. On mui.com, radii with no source went from 14 to 8.
- `DSX_DEBUG=1` also prints why each crop was left out.
- The temporary Chrome profile is deleted with retries: on Windows, one run in about thirty today left its profile behind, most likely because Chrome still held its files.

## 0.1.2 (2026-12-18)

- Pictures on sites where `<html>` itself scrolls: dsx scrolled such pages twice for each correction, so they swung past the element and the crop caught the wrong place. On gamomat.berlin the summary went from 32 pictures, most of them wrong, and 25 missing, to 56 pictures and 1 missing; the run went from 4 min 10 s to 98 s. The other tested sites kept the same number of pictures, or one more.
- An element counts as placed only after three still readings in a row, for sites whose smooth scrolling starts a moment late. On tailwindcss.com this added 9 seconds.

## 0.1.1 (2026-12-18)

- `summary.json`: the same content as `summary.html` without the pictures, small enough for an AI agent to read whole. It records which text styles and components have no picture.
- The skill reads only `summary.json`, never the large files, and says what to report and what to do when a run fails.
- README: what you need, running dsx yourself, installing and using the skill, what Claude reads and the estimated token cost, and what dsx does on your computer.

## 0.1.0 (2026-12-18)

First public version.

- Reads colours, font families, text styles, corner radius and shadows from the page's own CSS, with the rule that sets each value; spacing is measured on the page, and breakpoints are the media queries in the CSS.
- Text sizes at 1280, 768 and 390 px wide, with `@media` blocks for those that change, including variables the site redefines inside media queries.
- Links, buttons and form controls grouped by look, with their hover, focus-visible and active states; components with no visible keyboard focus are flagged.
- `summary.html`: the design system on one page, with crops of the page for each text style and component state.
- Finds Chrome on Windows, macOS and Linux, or uses `CHROME_PATH`. Stops with a clear message when Node is too old or Chrome is missing or closes during a run, and closes Chrome on Ctrl-C.
- `skills/dsx/SKILL.md`: an agent skill for Claude Code that runs dsx.
