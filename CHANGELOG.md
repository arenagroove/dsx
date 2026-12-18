# Changelog

## 0.1.0 (2026-12-18)

First public version.

- Reads colours, font families, text styles, spacing, corner radius, shadows and breakpoints from the page's own CSS, with the rule that sets each value.
- Text sizes at 1280, 768 and 390 px wide, with `@media` blocks for those that change, including variables the site redefines inside media queries.
- Links, buttons and form controls grouped by look, with their hover, focus-visible and active states; components with no visible keyboard focus are flagged.
- `summary.html`: the design system on one page, with crops of the page for each text style and component state.
- Finds Chrome on Windows, macOS and Linux, or uses `CHROME_PATH`.
