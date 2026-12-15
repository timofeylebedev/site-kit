# studio

A live design tool for a site on the kit. It runs inside the site's own dev server, at `/__studio/`. The site's pages,
at its screens, stand side by side as live frames on a board that zooms and pans. Select anything on them and change
it: its look in the **Design** tab, its place in **Layers** or on the canvas, a component on the **Components** page, a
size or a colour on the **Tokens** page. Leave a comment, or one for Claude, and Claude answers on the board: with
words, or with drafts, options and new pages that appear beside the original.

Everything done in the studio is a **prototype** first. It is kept in the site's repo (`design/prototype/`), apart from
the code: the dev server shows it on every page, the production build never includes it. When the person chooses
**Make it real**, the studio writes the token changes itself and sends the rest to Claude as a request; a check in the
browser then clears from the prototype what the code now does.

- **Start it.** `npm run studio` in the site (or `npm run dev`: Vite prints `➜ Studio: http://localhost:5173/__studio/`
  under its own address). Pictures (snapshots of sleeping frames, requests, «make it real») need Playwright's
  Chromium once per computer: `npx playwright install chromium` (the studio says so, with the exact command, when it
  is missing or an install was left half done). Playwright before 1.60 hangs while it unpacks a browser on Node 24.16
  and later (the download reaches 100 % and nothing follows): use Playwright 1.60 or later in the site; until then
  the studio's command installs with Node 22 (`npx -y node@22 node_modules/playwright/cli.js install chromium`).
- **Development only.** The plugin serves only (`apply: "serve"`); its second half, `apply: "build"`, only refuses a
  page that carries the dev-only source map. A site's production build does not change at all: `dist/` is the same
  byte for byte with and without the studio, with a prototype present and right after a dev session (qq's PR shows the
  comparison).
- **The working name is in one place.** `settings.mjs` holds `NAME` (Studio), `SLUG` (studio: the folder, the command
  and `.site-kit/studio/`) and `ROUTE` (`/__studio/`). Renaming the tool means changing those three.
- **How the parts agree** (the source map, anchors, ops, the payload, the events): `CONTRACTS.md`.

## In a site

```js
// vite.config.js
import { studio } from "site-kit/studio/vite";
export default defineConfig(({ command, isPreview }) => {
  // a site whose pages are written by Node templates (qq) writes them with the source map only when Vite serves:
  // node --import site-kit/studio/srcmap/register.mjs build/pages.mjs (qq: writePages(dev) in its vite.config.js)
  return { plugins: [/* the site's own */, studio()] };
});
```

```js
// site-kit.config.mjs: everything is optional
studio: {
  tokens: ["node", "build/tokens.mjs"],   // run after every token edit (default: `npm run tokens` when the site has it)
  templates: ["src/templates"],           // where markup is written: searched, and source-mapped in development
  components: ["src/styles/components", "src/templates/components.mjs"],   // what the Components page harvests
  sources: { "src/data/products.json": "data/products.csv (build/data.mjs)" }, // generated data: its true source
  boards: "design/boards",                // boards: small JSON files, versioned with the site
  requests: "design/requests",            // what «Send to Claude» and «Make it real» write
  prototype: "design/prototype",          // the prototype: prototype.json, and drafts/ (Claude's options and pages)
  comments: "design/comments",            // one JSON file per comment
  query: "",                              // added to every frame's address (default: checks.query)
  board: "default",                       // the board opened first
},
```

The pages and screens are the checks' (`checks.pages`; a page with a `status` such as 404 is left out). The sizes come
from `paths.scale` and the colours from `colours.file`. Where an element's styles are written is found in
`paths.styles`. A board is `{ "name": "…", "pages": ["", "catalog/"], "sizes": "all" }`; `sizes` is either `"all"` or a
list of `{ "w": 390, "h": 844 }`. Boards are saved from the board menu (B).

**The source map** (`srcmap/`, development only) marks every tag a template writes with where it is written
(`data-sk="src/templates/home.mjs:47:87"`) and a key that survives edits elsewhere (`data-sk-k`), and each item made
from the site's data with its file and place (`data-sk-item`). So the studio says «1 of 25 cards, from
data/products.csv» and a change stays on its element when the page is rebuilt, the list reordered or the element
moved. The build half of the plugin fails a build whose pages carry these marks.

## Where an edit lands

| Where | What changes |
|---|---|
| the board, Layers, the Design tab | only the selected elements (an element op, by anchor) |
| the Components page | the component's CSS rule, so every instance everywhere (a component op, by file and selector) |
| the Tokens page, the scale's chart, a token chip | `design/scale.json` / `design/colors.json`, checked by the site's own tokens build on a copy first; a refusal is shown with the build's reason and nothing is kept |

All three are ops in `design/prototype/prototype.json`. A value that is a token is recorded as the token; a value off
the system is allowed and marked (an orange dot, and «off the system» in «Make it real»). Every op is one step of the
studio's undo, with every other change of the studio.

## What it does

| Part | How |
|---|---|
| Board | Each page is a row and each screen a live `<iframe>` at its real width and height, scaled to fit. Pinch, ⌘/Ctrl-scroll, Space-drag, the middle button or a trackpad move it. ⇧1 fits, ⇧2 zooms to the selection, ⇧0 is 100%. Only frames in view and at least 56px wide on screen are live (36 at most, loading 4 at a time); the rest sleep as pictures the server takes. An «any screen» frame per page follows the screen scrubbed on the chart. |
| Selection | Click selects (in edit mode; E switches to live and back, hold E to peek); the same element is marked in every frame of its page. ⇧-click adds; a drag on the empty canvas or ⌘-drag in a frame selects by a box. Esc (or ⇧↵) selects the parent, ↵ the first child, ⇥ / ⇧⇥ the next / previous sibling. |
| Structure | ⌘D duplicates, ⌥-drag duplicates to where it is dropped, a drag moves (an insertion line shows where, following the parent's flow), ⌘C / ⌘X / ⌘V copy, cut and paste (also onto another page; the HTML goes to the system clipboard), Delete removes. |
| Layers | The page's tree, two-way with the canvas: BEM names, repeats grouped («25 × card»), collapse, search, drag to reorder or move into another element; hidden elements and those shown only at some sizes are marked. |
| Design | The selected elements' layout, type, colour and fill, border and radius, visibility. Each value shows its token as a chip with the value at the frame's screen; arrows step along the ladder; drag a label to scrub; the palette comes first. Several elements: a value they differ in reads «Mixed». |
| Inspect | What sets the element's size and colour: its rules with file and line, the tokens they read (at the frame's screen and at every screen of the board), inherited values, the template lines that write it, and «1 of 25 cards, from data/products.csv». |
| Components | Every component of the site, harvested from its styles and templates: live instances with their modifiers and states, where each is used and how often. Editing a component changes its rule everywhere, with every variant in view. |
| Tokens | Type specimens and the «Across the range» chart, space roles to scale, colour swatches with their contrast pairs (ratio, pass or fail), the ladder. Edits go into the prototype through the tokens build; each token's uses jump to the elements on the board. |
| Comments | C, then click an element or a spot: a thread anchored to the page, the element and its source, kept in `design/comments/` and found again after reloads and moves. Resolve, reopen, mark «for Claude». ⇧C (Send to Claude) writes a request folder with pictures and a comment for Claude. Claude's answers appear live. |
| Claude's work | Drafts, options and new pages appear as rows of the board, under their page, marked «new» until looked at. Options stand beside the original; keep one or discard. An option that needs a shared change (a component, a token) says so and waits. |
| Make it real | The pill «Prototype · N» lists every change (remove any). «Make it real…» shows first, readably, what will change and where (file and line); nothing is written until it is confirmed. The studio writes the tokens; the rest goes to Claude as a request; «Check now» compares the code with the prototype in a browser and clears what was made real. The prototype can be kept, changed, undone or thrown away. |
| Undo | ⌘Z and ⇧⌘Z undo and redo every change of the studio, the prototype's and the token files' alike; a token step goes through the tokens build. A step whose file changed on disk since is dropped, never written over. |

The server's endpoints take names, ids and numbers, never paths or commands. Only the scale and colours files, the
boards, requests, prototype and comments folders are ever written by the studio itself.

## On the command line

`npx site-kit studio --help` lists every command. The ones an agent uses:

| | |
|---|---|
| `comments [--open] [--claude]`, `comments <id>`, `reply`, `done`, `resolve`, `comment` | the comments (`guide/comments.md`) |
| `option`, `draft`, `page`, `options`, `keep`, `discard`, `need` | drafts, options, new pages (`guide/drafts.md`) |
| `real [--plan] [ids]`, `real check <id>` | making the prototype real (`guide/real.md`) |
| `proto [--json]`, `proto remove <ids>`, `proto clear`, `style`, `token`, `text` | the prototype's ops |
| `shoot [board] [--selector] [--page]` | pictures and measurements of every frame (below) |

Commands that write go through the dev server, so the board follows at once: a running one (`--url` when it is not on
5173), else one started for the run.

## `site-kit studio shoot [board]`

```
npx site-kit studio shoot [board] [--selector <css>] [--url <dev server>] [--out <dir>] [--dpr <n>] [--full]
```

This takes every frame of a board as a PNG, from the dev server, in a headless Chromium. With `--selector` each
picture is of the first such element on the page (24px around it), its font size and box are recorded, and every
element of the kind on the page is counted, with how many take more than one line. It writes the following under
`.site-kit/studio/shots/<board>/` by default:

- `<page>--<w>x<h>.png`
- `sheet.png`: every picture on one image, at one fixed scale, so a sheet before a change and one after it compare;
  it needs sharp
- `index.json`

The dev server comes from `--url`; otherwise a running one at the usual addresses; otherwise one started for the run
(the site's own Vite config; a site whose pages are generated, like qq, runs its predev step first). It exits 1 only
when no frame could be taken.

## For an agent

Start with `guide/README.md`: what comes to you from the studio and which guide covers it (comments, drafts and
options, making it real). Requests from «Send to Claude» are below.

### Picking up requests

A request is a folder in `design/requests/` (the adapter's `studio.requests`):

- `request.md`: read it first.
- `request.json`: the same data, for scripts.
- `shots/`: what the person saw, one picture per frame.

1. **Read `request.md`.** The note says what the person wants. The selection says which element (the exact selector
   on its page, and its kind on other pages). For each token it uses, it gives the value at every screen of the board
   (a screen whose size is held by its height says so) and every rule in the site's CSS that reads it. It also lists
   the rules that style the element (file:line) and the template lines that write it. Look at the pictures in
   `shots/` (each at its screen's own pixel ratio).
2. **Shoot before you change anything.** Run the request's check command (in `request.md` and as `check` in
   `request.json`) with `--out <folder>/before`. It prints the element's font size and box per frame, and how many
   elements of its kind each page has and how many take more than one line.
3. **Decide where the change belongs.**
   - A size that should change everywhere the role is used belongs in the scale (`design/scale.json`: a role's two
     ends, on the ladder). Count the token's readers first: raising a token changes every rule that reads it.
   - A change to this element (or this kind of element) only: on a site where sizes come only from the scale, as on
     qq, that is a new role in the scale, read by the element's rule, with its pairs in `relations`. Elsewhere, its
     rule or its template.
   - A colour belongs in the colours file.
   - The note may ask for something the system cannot draw, such as a size that bends at one screen while every role
     is one straight line between the range's ends. Make the nearest change the system allows and say plainly in the
     PR what differs from the note.
   - Follow the site's CLAUDE.md. qq, for example, allows sizes only from the scale, colours only from the colours
     file, and type pairs at least ×1.125 apart.
4. **Make the change and build.** Run the site's tokens build (qq: `node build/tokens.mjs`). If it refuses, its
   message says which rule broke: change the plan, never the rule.
5. **Shoot again and compare.** The same command with `--out <folder>/after`.
   - Compare the two runs' printed numbers frame by frame, and the two `sheet.png` (the request's pictures are at
     other scales; compare them by eye only).
   - Look for what the person did not ask for: more elements on two lines (the counts), a title that now runs into a
     picture, a row that now scrolls sideways. The shoot pictures only the first element of its kind on each page;
     look at the others in the full screens (`shoot` without `--selector`) or measure them with a script.
   - The studio's board shows the same thing live, if the person has it open.
6. **Run the site's checks before the PR** (qq: CLAUDE.md, «Before a PR»).
7. **Report.** Open a branch and a PR, as every change on these sites is, with the request's folder committed in it
   so the reviewer sees what was asked. In the PR give what changed, the numbers before and after at each screen
   (from the two shoots) and anything that moved that was not asked for. Set `"status": "done"` in `request.json`
   in that PR (or `"declined"`, with why, when the change is not made).
8. **Changes to design values are the person's to accept:** they merge the PR, or ask for another way.
