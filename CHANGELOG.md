# Changelog

## 0.1.0 (2026-12-18)

First public version.

- Reads colours, font families, text styles, corner radius and shadows from the page's own CSS, with the rule that sets each value; spacing is measured on the page, and breakpoints are the media queries in the CSS.
- Text sizes at 1280, 768 and 390 px wide, with `@media` blocks for those that change, including variables the site redefines inside media queries.
- Links, buttons and form controls grouped by look, with their hover, focus-visible and active states; components with no visible keyboard focus are flagged.
- `summary.html`: the design system on one page, with crops of the page for each text style and component state.
- `summary.json`: the same content without the pictures, small enough for an AI agent to read whole.
- Finds Chrome on Windows, macOS and Linux, or uses `CHROME_PATH`. Stops with a clear message when Node is too old or Chrome is missing or closes during a run, and closes Chrome on Ctrl-C.
- `skills/dsx/SKILL.md`: an agent skill for Claude Code that runs dsx.
