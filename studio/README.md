# studio

A live design tool for a site on the kit. It runs inside the site's own dev server, at `/__studio/`. It puts the
site's pages, at its screens, side by side as live frames on a board that zooms and pans. The scale's chart sits under
the board: drag a role's ends and every frame follows. Click any element to see what sets its size and colour, and
change that value in place. The edits go to the site's own files (`design/scale.json`, `design/colors.json`) through
its own tokens build, so the tool never holds a design of its own. «Send to Claude» writes a request an agent picks up.

- **Start it.** Run the site's dev server (`npm run dev`, or the site's `npm run studio`). Vite prints
  `➜ Studio: http://localhost:5173/__studio/` under its own address.
- **Development only.** The plugin is `apply: "serve"`, so a site's production build does not change at all: `dist/`
  is the same with and without it. qq's PR proves this by building twice and comparing.
- **The working name is in one place.** `settings.mjs` holds `NAME` (Studio), `SLUG` (studio: the folder, the command
  and `.site-kit/studio/`) and `ROUTE` (`/__studio/`). Renaming the tool means changing those three.

## In a site

```js
// vite.config.js
import { studio } from "site-kit/studio/vite";
export default { plugins: [/* the site's own */, studio()] };
```

```js
// site-kit.config.mjs: everything is optional
studio: {
  tokens: ["node", "build/tokens.mjs"],   // run after every edit (default: `npm run tokens` when the site has it)
  templates: ["src/templates"],           // searched for an element's classes (where its markup is written)
  boards: "design/boards",                // boards: small JSON files, versioned with the site
  requests: "design/requests",            // what «Send to Claude» writes
  query: "",                              // added to every frame's address (default: checks.query)
  board: "default",                       // the board opened first
},
```

The pages and screens are the checks' (`checks.pages`; a page with a `status` such as 404 is left out). The sizes come
from `paths.scale` and the colours from `colours.file`. Where an element's styles are written is found in
`paths.styles`. Playwright, a peer dependency the checks need anyway, takes the snapshots and pictures, in its
own Chromium (`npx playwright install chromium`, once per computer) or the one `PLAYWRIGHT_CHROMIUM` names. Without a
browser the live frames and every edit still work: sleeping frames show their size, and the board and «Send to
Claude» say what is missing (a request is still written, without pictures).

A board is `{ "name": "…", "pages": ["", "catalog/"], "sizes": "all" }`. `sizes` is either `"all"` or a list of
`{ "w": 390, "h": 844 }`. Boards are saved from the studio's board menu (B).

## What it does

| Part | How |
|---|---|
| Board | Each page is a row and each screen is a live `<iframe>` at its real width and height, scaled to fit. Pinch, ⌘/Ctrl-scroll, Space-drag, the middle button, or a drag on the empty canvas move it. ⇧1 fits, ⇧2 zooms to the selection, ⇧0 is 100%. Only frames in view and at least 56px wide on screen are live (36 at most, loading 4 at a time). The rest sleep as snapshots the server takes (`api/snap`, half size, cached until the look changes). An «any screen» frame per page follows the screen scrubbed on the chart. |
| Scale | The kit's «Across the range» chart (`scale/chart.js`, also the report's). Each role is a line over the screen's width. Drag an end and it snaps to the ladder; ↑↓ on a focused end steps it along the ladder. The range's bounds move sideways. The height range has its own strip. The white line is the screen of the «any screen» frames. Pairs under their least ratio are flagged. While dragging, every live frame gets the role's value at its own size as an inline custom property, once per animation frame. |
| Writing | On release the server edits the JSON as text (only the value's characters change: key order, spacing and `$about` stay) and runs the tokens build. If the build refuses, the file goes back and the build's own message is shown. If the build changed only the values of existing declarations, those values are set in each live frame's CSSOM, and Vite is kept from sending these frames the whole stylesheet (24 frames restyling on one thread took 2.7 s that way, against 0.2 s for the patch). The module is still invalidated, so a reload gets the new sheet. Any other change goes through Vite as usual. |
| Modes | Edit (a click selects) and live (the frames behave as the site). Tap E to switch; hold E to peek at the other mode. |
| Inspector | Classes, size and text. The tokens it uses: its own rules, inherited properties from the ancestor's rule, and one level of `var()` indirection. Each token shows its value at the frame's screen and at every screen of the board; a role's two ends and a colour can be edited there (↑↓ walks the ladder; leaving the field commits; Esc puts it back). The rules that match, with file and line (Vite's `/__open-in-editor` opens them). The template lines that write it, ranked by its ancestors' classes nearby. The same element is outlined in every frame: on other pages, the first element of the same kind (its classes). |
| Undo | ⌘Z and ⇧⌘Z undo and redo the studio's own edits, across both files, each through the tokens build. A step whose file changed on disk since is dropped, never written over. |
| Send to Claude | C, or the button. A note goes with the selection (selector, kind, tokens, rules with file and line, template) and a picture of the element in every frame of the board, into `design/requests/<date>-<words>/`. |

The server's endpoints take names and numbers, never paths or commands. Only the scale and colours files, the boards
folder and the requests folder are ever written.

## `site-kit studio shoot [board]`

```
npx site-kit studio shoot [board] [--selector <css>] [--url <dev server>] [--out <dir>] [--dpr <n>] [--full]
```

This takes every frame of a board as a PNG, from the dev server, in a headless Chromium. With `--selector` each
picture is of that element (24px around it), and its font size and box are recorded. It writes the following under
`.site-kit/studio/shots/<board>/` by default:

- `<page>--<w>x<h>.png`
- `sheet.png`: every picture on one image, at one fixed scale, so a sheet before a change and one after it compare;
  it needs sharp
- `index.json`

The dev server comes from `--url`; otherwise a running one at the usual addresses; otherwise one started for the run
(the site's own Vite config; a site whose pages are generated, like qq, runs its predev step first). It exits 1 only
when no frame could be taken.

## For an agent: picking up requests

A request is a folder in `design/requests/` (the adapter's `studio.requests`):

- `request.md`: read it first.
- `request.json`: the same data, for scripts.
- `shots/`: what the person saw, one picture per frame.

1. **Read `request.md`.** The note says what the person wants. The selection says which element (the exact selector
   on its page, and its kind on other pages). It also lists the tokens it uses, with their values at the screen it was
   seen at, the rules that style it (file:line) and the template lines that write it. Look at the pictures in `shots/`.
2. **Decide where the change belongs.**
   - A size that should change everywhere the role is used belongs in the scale (`design/scale.json`: a role's two
     ends, on the ladder).
   - A colour belongs in the colours file.
   - A change to this element only belongs in its rule or its template.
   - Follow the site's CLAUDE.md. qq, for example, allows sizes only from the scale, colours only from the colours
     file, and type pairs at least ×1.125 apart.
3. **Make the change and build.** Run the site's tokens build (qq: `node build/tokens.mjs`). If it refuses, its
   message says which rule broke: change the plan, never the rule.
4. **Check it.** Run the request's `check` command, `npx site-kit studio shoot <board> --selector '<kind>'`.
   - Compare its `sheet.png` with the request's pictures, and the printed font sizes and boxes frame by frame.
   - Look for what the person did not ask for: a title that now wraps, a row that now scrolls sideways.
   - The studio's board shows the same thing live, if the person has it open.
5. **Report.** In the PR, give what changed, the numbers before and after at each screen (from the two shoots) and
   anything that moved that was not asked for. Then set `"status": "done"` (or `"declined"`, with why) in
   `request.json`.
6. **Changes to design values are the person's to accept.** Open a branch and a PR, as every change on these sites is.
