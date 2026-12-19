# dsx

Give dsx the address of a website. It tells you the site's design system: its colours, text styles, spacing, corners, shadows and breakpoints, and how its links and buttons change on hover, keyboard focus and click. For colours, text styles, corners, shadows and component states it also names the CSS rule that sets each value, so you can check it rather than trust it.

dsx reads the page's own CSS through Chrome; it does not guess from pixels. It is an early version, tested on eleven sites in December 2026.

![The top of summary.html for arenagroove.github.io/awesome-creative-dev-tools: three colour swatches named by the site's variables, then each text style with its values and a crop of the page](docs/example.png)

There are two ways to use it:

- [Run it yourself](#run-it-yourself) from a terminal.
- [Ask Claude Code](#use-it-with-claude-code) in plain words, with the skill in this repository.

## What you need

- Node.js 22 or later. To check, run `node --version`.
- Google Chrome or Chromium.
- An internet connection.

dsx has been run on Windows. It looks for Chrome in the standard places on macOS and Linux too, but it has not been run there yet.

## Run it yourself

```
npx github:arenagroove/dsx https://example.com
```

- npx downloads dsx from GitHub the first time, asks you to confirm, and keeps it in its cache for later runs. There is nothing else to install.
- This runs the latest version on GitHub. To run a fixed version, add its tag: `npx github:arenagroove/dsx#v0.1.6 https://example.com`. The tags are listed under [Releases](https://github.com/arenagroove/dsx/releases).
- Results go to a folder named `dsx-out` in the current folder. To choose the folder, add it after the address: `npx github:arenagroove/dsx https://example.com my-folder`.
- dsx prints nothing while it works, then one line with counts, such as `text styles 15, text colours 4`. On the sites tested, a run took 40 seconds to 2½ minutes, and 3 to 5 minutes on tailwindcss.com, whose stylesheets are very large.
- Then open `summary.html` from the results folder in your browser.

Options:

- If Chrome is installed somewhere unusual, set `CHROME_PATH` to its full path before running.
- Set `DSX_DEBUG=1` to print the time each step takes, and why any crop was left out.

You can also clone this repository and run `node dsx.mjs https://example.com`.

## Use it with Claude Code

### What the skill is

`skills/dsx/SKILL.md` is a short instruction file for Claude Code. It does not contain dsx. It tells Claude when to use dsx (when you ask for a website's design system), how to run it, which result file to read, and what to report back to you. Open it to see exactly what Claude is told.

It needs Claude Code, in the terminal, the desktop app or an IDE extension, because Claude has to run a command on your own computer, where Chrome is. It does not work as a skill uploaded to the claude.ai chat, which cannot reach a browser on your computer.

### Install the skill

For all your projects, run this once.

macOS or Linux:

```
mkdir -p ~/.claude/skills/dsx && curl -fsSL https://raw.githubusercontent.com/arenagroove/dsx/main/skills/dsx/SKILL.md -o ~/.claude/skills/dsx/SKILL.md
```

Windows (PowerShell):

```
New-Item -ItemType Directory -Force "$HOME\.claude\skills\dsx" | Out-Null; Invoke-WebRequest https://raw.githubusercontent.com/arenagroove/dsx/main/skills/dsx/SKILL.md -OutFile "$HOME\.claude\skills\dsx\SKILL.md"
```

For one project only, put the same file at `.claude/skills/dsx/SKILL.md` inside that project's folder instead.

To update the skill later, run the same command again.

### Use it

Start a new Claude Code session and ask in plain words, for example:

> Get the design system of https://example.com

You can also start it directly by typing `/dsx https://example.com`.

What happens next:

1. Claude asks your permission to run `npx --yes github:arenagroove/dsx https://example.com dsx-out/example.com`, unless you have already allowed it. This downloads dsx from GitHub on the first run, then starts it.
2. dsx works for 40 seconds to 2½ minutes, or up to 5 minutes on very large sites.
3. Claude reads one file, `dsx-out/example.com/summary.json`, and tells you:
   - the main colours, with their variable names and what they are used for;
   - the type scale: each text style's size and weight;
   - which links and buttons show nothing when reached with the keyboard;
   - which text colours fall below the WCAG contrast minimum on their background;
   - the font faces the page loads, and their files;
   - what dsx could not show for that site.
4. Open `dsx-out/example.com/summary.html` in your browser to see everything on one page.
5. Ask follow-up questions, such as "Which CSS rule sets --color-accent?". Claude then searches `tokens.css` or `components.css` for that one value.

### What it costs in tokens

These are estimates, worked out from the file sizes on the eleven tested sites at about 4 characters per token. They have not been measured in a Claude Code session.

| What Claude reads | When | Estimated tokens |
|---|---|---|
| The skill's one-line description | In every session, once the skill is installed | about 110 |
| The whole skill file | When you ask for a design system | about 850 |
| The command and dsx's one-line result | Each run | about 100 |
| `summary.json` | Each run | about 3,000 to 13,000 (12 to 52 KB) |
| Claude's report to you | Each run | about 500 to 1,000 |

That is about 4,500 to 15,000 tokens for each site, plus whatever your session already holds. The skill tells Claude not to open `summary.html` or `evidence.json`. Each of those is 0.2 to 1.2 MB, which would be hundreds of thousands of tokens.

### What it does on your computer

- It starts Chrome without a window, with a new, empty profile that is deleted afterwards. Your own Chrome profile, cookies and logins are not used, so pages behind a login cannot be read.
- It loads the page as a visitor would, including the page's own scripts. dsx itself sends nothing anywhere else; Chrome may make its usual background requests, such as update checks.
- It writes files only to the results folder.

## What it writes

- `summary.html`: the design system on one page, to open in a browser.
  - Colour swatches, then each text colour on the colour behind it, with its contrast ratio and whether it meets the WCAG AA minimum (4.5:1, or 3:1 for large text).
  - Each text style as a crop of the page itself, for the 60 most used.
  - Each component in its default, hover, focus-visible and active states, as crops, with the declarations that change.
  - The font faces the page loaded, by weight and style, with their files, and the faces its CSS declares but the page does not use.
  - Spacing, corners and shadows, and breakpoints.
  - Crops are taken with transitions switched off, after entrance animations have had time to finish. Where the element, anything inside it or a parent is still drawn below full opacity, it is shown at opacity 1 for the crop.
  - Before each crop, dsx checks that the element is not mostly cut away by a parent that hides overflow, and not covered by something else drawn on top of it, such as a header, a cookie banner or another slide. If it is, dsx pictures up to four other elements with the same text style or look instead, and says so under the picture. If none of them can be shown either, there is no picture.
- `summary.json`: the same content as `summary.html` without the pictures, small enough for an AI agent to read whole. It also records which text styles and components have no picture (`picture: false`), and, where the picture shows another element with the same style, that element's text (`pictureShows`). Where a weight or letter spacing is written as `var(...)` or `inherit`, the value it comes to is given too (`weightComputed`, `letterSpacingComputed`).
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

Names starting `--text-`, `--font-family`, `--radius` and `--shadow`, and `--color-` followed by a hex value, are given by dsx. All other names are the site's own.

## How it works

It opens the page in headless Chrome and talks to it over the DevTools protocol. Chrome reports which rule wins for each value (`CSS.getMatchedStylesForNode`), so minified, bundled, CSS-in-JS and cross-origin stylesheets all read the same way. Padding, margin and gap are measured on the page; they are not traced to a rule. Hover, focus and active come from `CSS.forcePseudoState`.

## Tested on

Eleven sites, December 2026, on Windows: igmfassaden.de, apple.com, tailwindcss.com, mui.com, stripe.com, gamomat.berlin (a WordPress site from 2020 that scrolls its content with its own script), gov.uk, en.wikipedia.org, lessrain.com, linear.app and webflow.com.

- Values spot-checked against each site's CSS matched.
- Every text size written in px or rem was compared with the size measured on the page: 107 of 108 matched. The other one is a 14 px base size with a media query for 17 px from 1069 px, which `tokens.css` writes as such.
- On gov.uk, which has strong focus styles, every link and button was found to show keyboard focus; on gamomat.berlin, none does, which its CSS confirms.
- Every crop dsx left out on these sites was checked against its reason (`DSX_DEBUG=1`): text hidden for screen readers, elements cut off in carousels and animations, and elements under a cookie banner or another slide.
- The skill's instructions were followed by Claude in Claude Code's desktop app on Windows, with dsx run from a local copy of this repository: Claude ran it, read only `summary.json` and wrote the report from it. The `npx` route was checked up to dsx starting, but not through a full run.

## Tests

```
npm test
```

This runs dsx on seven small pages in `test/pages`, served from your own computer, and checks its output against values set in those pages: about 85 checks, in about a minute. Each page's `.mjs` file lists what dsx must report for it. To run some pages only, name them: `node test/run.mjs cascade colour`.

- `colour`: contrast pairs and ratios (worked out in `test/wcag.mjs`, apart from dsx's own code), including 4.48:1, which fails AA though it rounds to 4.5; half-transparent text; text a visitor cannot see; text on a gradient; colour names.
- `cascade`: the rule dsx cites for a value: order, specificity, `!important`, style attributes, cascade layers (with `!important` and `revert-layer`), `@scope`, nested rules, variables set again inside a section, `inherit`, shorthands and the browser's own stylesheet.
- `type`: sizes at the three widths with `clamp()`, a media query and a variable; letter spacing; a line height no rule sets.
- `states`: hover, focus and active rules, and focus that cannot be seen.
- `fonts`: faces from a font installed on the computer, a missing file and an unused face. It needs Arial, which Windows and macOS have.
- `missing-page` and `unreachable`: a 404 page and an address that does not exist, where dsx must stop and write nothing.

## Known limits

- It reads one URL; it cannot work from a screenshot or an image.
- Menus and overlays opened by a click are not captured.
- A text style or component gets no picture when none of its elements can be seen: only in carousels, closed menus or visually hidden text. Text styles beyond the 60 most used get none either.
- States are read at 1280 px only, for the 14 most common component looks.
- Content inside shadow DOM (web components) is not read.
- Crops show faded elements at full opacity, including ones the design makes semi-transparent on purpose.
- The picture check finds elements cut off by a parent or covered by another element. It cannot tell when text is drawn in the same colour as what is behind it, or hidden by a mask or `clip-path`.
- Text sizes are compared at three widths only, so a rule that applies only between them (for example from 800 to 1000 px) is missed.
- A page without a `<meta name="viewport">` tag is laid out 980 px wide at 390 px and scaled down, as a phone does, so its sizes at 390 px are those of the 980 px layout.
- Contrast is measured against the colour behind the text: its parents' backgrounds, or a coloured box laid under it. Text over a picture or gradient, or on a see-through fixed bar (what shows through depends on the scroll), is counted apart, not measured. Which box is drawn on top is decided by document order, which `z-index` can overturn, and borders, shadows and outlines around text are not counted.
- Font files are listed as the page's CSS names them; whether a font may be reused elsewhere depends on its licence, which dsx does not read.
- Text-style names come from CSS selectors and still need a person to say which is "body" or "primary".
- Colour names are the site's variables for that value; where a site gives one colour several names, the one dsx picks may not be the most meaningful.
- Selectors in `components.css` are the example element's tag and classes, not the site's rule.

## Licence

MIT. See [LICENSE](LICENSE).
