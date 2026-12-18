# Changelog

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
