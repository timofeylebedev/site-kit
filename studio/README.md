# studio

A live design tool for a site on the kit. It runs inside the site's own dev server, at `/__studio/`, and works the way
Figma does where it can: a canvas that zooms and pans, pages listed on the left, tools in a floating bar, the selected
thing's properties on the right. The difference is that every frame on the canvas is the real site, live, drawn by its
own CSS at the frame's size. Select anything in a frame and change it: its look in the **Design** tab, its place in
**Layers** or by dragging it, a component everywhere on the **Components** page, a size, a colour or a curve on the
**Tokens** page, an item's name in **Data**. Leave a comment, or one for Claude, and Claude answers beside it: in
words, or with drafts, options, new pages and objects of its own on the canvas.

Everything done in the studio is a **prototype** first. It is kept in the studio's own folder, `design/studio/`, which
git never tracks, apart from the site's code: the dev server shows it on every page, and the production build never
includes it. When the person chooses **Make it real**, the studio writes the token changes itself and sends the rest
to Claude as a request; a check in the browser then clears from the prototype what the code now does.

- **Start it** with `npm run studio` in the site (the site's copy of `bootstrap.mjs`, which runs `site-kit studio
  start`; see «Starting» below), or with `npm run dev`, which prints `➜ Studio: http://localhost:5173/__studio/` under
  Vite's own address.
- **Development only.** The plugin serves only (`apply: "serve"`); its second half, `apply: "build"`, only refuses a
  page that carries the dev-only source map. A site's production build does not change at all: `dist/` is the same
  byte for byte with and without the studio, with a prototype and canvas pages present, and right after a dev session
  (qq's pull requests show the comparison).
- **The working name is in one place.** `settings.mjs` holds `NAME` (Studio), `SLUG` (studio: the folder, the command
  and `.site-kit/studio/`) and `ROUTE` (`/__studio/`). Renaming the tool means changing those three.
- **How the parts agree** (the source map, anchors, ops, the canvas document, comments, the command line):
  `CONTRACTS.md`. The guide for an agent: `guide/README.md`.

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
  dir: "design/studio",                   // everything the studio writes as the person works; add it to .gitignore
  tokens: ["node", "build/tokens.mjs"],   // run after every token edit (default: `npm run tokens` when the site has it)
  templates: ["src/templates"],           // where markup is written: searched, and source-mapped in development
  components: ["src/styles/components", "src/templates/components.mjs"],   // what the Components page harvests
  sources: { "src/data/products.json": "data/products.csv (build/data.mjs)" }, // generated data: its true source
  system: (files) => [/* groups */],      // the rest of the system for the Tokens page (tokens/system.mjs says how)
  boards: "design/boards",                // boards: pages and screens, read by `shoot` and for the first canvas pages
  requests: "design/requests",            // what «Send to Claude» and «Make it real» write (committed with their PRs)
  query: "",                              // added to every frame's address (default: checks.query)
  board: "default",                       // the board used when none is named
},
```

The pages and screens are the checks' (`checks.pages`; a page with a `status` such as 404 is left out). The sizes come
from `paths.scale` and the colours from `colours.file`. Where an element's styles are written is found in
`paths.styles`. A board is `{ "name": "…", "pages": ["", "catalog/"], "sizes": "all" }`; `sizes` is either `"all"` or a
list of `{ "w": 390, "h": 844 }`.

An adapter may still name `prototype` and `comments` (the places a site used before the studio had its own folder):
named, they are kept. Otherwise the studio copies the work it finds there into `design/studio/` when that folder has
none yet, and says so in one line; the old files are left for git.

**The source map** (`srcmap/`, development only) marks every tag a template writes with where it is written
(`data-sk="src/templates/home.mjs:47:87"`) and a key that survives edits elsewhere (`data-sk-k`), and each item made
from the site's data with its file and place (`data-sk-item`). So the studio says «1 of 25 cards, from
data/products.csv», and a change stays on its element when the page is rebuilt, the list reordered or the element
moved. The build half of the plugin fails a build whose pages carry these marks.

## Starting

`npm run studio` runs the site's copy of `bootstrap.mjs` (qq: `build/studio.mjs`). It needs nothing but Node, because
after a `git pull` that moved the kit's pin, `node_modules` may still hold the older kit. In order, it:

1. makes `node_modules` hold the kit that `package-lock.json` names (reinstalling it when it does not, said in one
   line; the kit that was there is set aside and put back if the install fails, so the site still builds);
2. runs the site's `predev` step, when it has one (qq generates its pages there);
3. runs `site-kit studio start`, which:
   - copies work from the old places (`design/prototype/`, `design/comments/`) into `design/studio/`, once for good
     (`design/studio/.migrated` remembers it);
   - says when the site's copy of the bootstrap is not the kit's (copy it again);
   - stops a dev server of this same site left running on its ports (an older studio, an `npm run dev` left open),
     leaves another site's server alone and takes the next free port from 5173 (a server is seen on IPv4 and IPv6:
     on a Mac, Vite's «localhost» may listen on IPv6 only);
   - removes Playwright's lock when the install that left it has died, and stops an install that hangs;
   - installs a missing Chromium in the background (with Node 22 where this Playwright hangs unpacking on this Node),
     while the frames already work: only the pictures wait for it;
   - starts the site's Vite and opens the studio, printing its address.

Each thing it clears or installs is said in one line. `site-kit studio start [--port 5173] [--no-open]` runs step 3
alone.

Pictures (sleeping frames, Send to Claude, `shoot`, «make it real») need Playwright's Chromium once per computer. The
studio says so with the exact command when it is missing or an install was left half done.

## The canvas

The middle of the studio has three views, chosen at the top: **Canvas**, **Components** and **Tokens**.

The canvas is a set of **canvas pages**, listed in the **Pages** tab on the left. There is one for each page of the
site, and any number of the person's own; they can be reordered, renamed and duplicated without touching the site's
pages. A canvas page holds objects placed anywhere:

- **Frames**: a page of the site, live, at a size the person sets by dragging an edge (the page lays out again as it
  goes, so its fluid sizes follow) or from the site's screens in the Design tab, as Figma's frame presets. Each frame
  has its own history: ⌘← and ⌘→ go back and forward inside it. Only frames in view and at least 56px wide on screen
  are live (36 at most, 4 loading at a time); the others sleep as pictures the server takes.
- **Sections**, as in Figma: a region that groups objects.
- **Loose elements**: a piece of a site page copied out of a frame (⌥⌘C, or «Copy to the canvas» in the right-click
  menu) or dragged from Assets. It lives on the canvas at its own width, still drawn by the site's CSS as it was in
  the frame it came from, and keeps its anchor there, so it can be dragged back into a page.
- **Drawings**: rectangles, ellipses, polygons, stars, lines, arrows, pen and pencil paths, text, images and video.
  A rectangle, an ellipse or a text drawn inside a live frame becomes a real element of that page, in the prototype;
  drawn on the empty canvas it stays a canvas object. Pen, pencil, lines and arrows are canvas objects wherever they
  are drawn.
- **Comments**, pinned to an element, to a frame, or to a spot of the canvas.
- **Claude's objects**: notes, frames, diagrams of boxes and arrows, and free objects (a page of Claude's own HTML,
  CSS or SVG, run in a sandbox of its own).

The canvas is kept as small files in `design/studio/canvas/` (pages, objects, assets). A change on disk shows on the
open canvas within a second, which is how Claude's objects appear.

### The tool bar

A floating bar at the bottom, with Figma's tools and keys. A group shows the tool used last; its chevron lists the
others.

| Tool | Key | |
|---|---|---|
| Move | V | select and move objects; click into frames to select elements |
| Hand | H | pan |
| Scale | K | resize objects, a text's type size scaling with its box |
| Frame | F | a frame of the canvas page's site page, at the first screen 1280 wide or more |
| Section | ⇧S | a region that groups objects |
| Pen, Pencil | P, ⇧P | paths |
| Rectangle, Line, Arrow, Ellipse | R, L, ⇧L, O | shapes |
| Polygon, Star | | shapes, from the group's chevron |
| Image or video | ⇧⌘K | a file placed on the canvas |
| Text | T | |
| Comment | C | then click an element, a frame's name or a spot of the canvas |

### Moving around and selecting

- Pan with Space-drag, the middle button, two fingers on a trackpad, or the scroll wheel away from a frame (over a
  frame, the wheel scrolls its page). Zoom with ⌘-scroll or a pinch, ⌘+ and ⌘−; ⇧1 fits everything, ⇧2 zooms to the
  selection, ⇧0 is 100%.
- **Edit and live mode.** In edit mode (E, or ⌥1) a click selects an element; in live mode (E again, or ⌥2) the frames
  behave as the site, and the site's own keys are its own. Holding E peeks at the other mode.
- A click selects an element; the same element is marked in every frame of its page. ⇧-click adds or takes away.
  A drag on the empty canvas selects the objects it touches; with ⌘, the elements inside frames. ⌘-click picks the
  deepest element under the pointer, even under something laid over it. Esc (or ⇧↵) selects the parent, ↵ the first
  child, ⇥ and ⇧⇥ the next and the previous sibling.
- On elements: ⌘C, ⌘X, ⌘V (also onto another page; the HTML goes to the system clipboard), ⌘D duplicates, ⌥-drag
  duplicates where it is dropped, a drag moves (a line shows where, following the parent's flow), ⌥⌘G wraps in a
  container, Delete removes. On canvas objects: ⌘C, ⌘V, ⌘D duplicates, Delete, ⌘] and ⌘[ bring forward and send
  backward (with ⌥: to the front and to the back), ⇧⌘L locks, ⇧⌘H hides, the arrows nudge (⇧: by 10), ⌘A selects
  every object of the page.
- Holding ⌥ with an element selected and pointing at another shows the distances between them, each named by the
  space token it equals at the frame's screen («grid/gap · 24»), or marked off the system.
- **The right-click menu** has every action for what is under the pointer (an element of a frame, objects, or the
  empty canvas), each with its key: copy, paste, duplicate, «Copy to the canvas», wrap, select the parent, delete,
  arrange, lock, hide, a frame's back, forward and reload, «Go to main component» (⌥⌘M) on an instance, «Comment
  here», the zoom, and «Hide the panels».
- **⌘\\ hides every panel**, leaving only the canvas; ⌘\\ again brings them back. **?** lists every key.

## The panels

The left panel has four tabs:

- **Layers**: the site's components on top (in folders, each with how often it is used; a click goes to its main
  component, a drag puts it on the canvas or into a frame, and a folder's sets can be put on the canvas), and below
  them the page's tree, two-way with the canvas:
  BEM names, repeats grouped («25 × card»), collapse, search, drag to reorder or move into another element; hidden
  elements, and those shown only at some sizes, are marked. The line between the two parts can be dragged.
- **Pages**: the canvas pages (above).
- **Assets**: the site's components and icons, to drag onto the canvas or into a live frame.
- **Data**: the site's data files as tables, each named by its true source («data/products.csv»). Editing a cell is a
  prototype change: every card and page made from that item follows at once, and the source file changes only when
  it is made real. A row and the selection follow each other.

The right panel has three:

- **Design**: the selected elements' kind, layout, type, colour and fill, border and radius, visibility and custom
  properties, in the site's own terms. Each value shows its token as a chip with its value at the frame's screen;
  arrows step along the ladder; dragging a label scrubs; the palette comes first. Several elements: a value they
  differ in reads «Mixed». An element can be held in a state (hover, focus-visible, active, …) and edited in it. On an
  instance of a component, the tab shows what differs from the main component, with a reset for each and «Main ↗».
  With canvas objects selected, the tab shows their position, size, fill, stroke, a frame's screen and page, a
  section's name.
- **Inspect**: what sets the element's size and colour: its rules with file and line, the tokens they read (at the
  frame's screen and at every screen), inherited values, the template lines that write it, and «1 of 25 cards, from
  data/products.csv».
- **Comments**: every comment, by page, open, for Claude or resolved; a click opens its frame as it was seen.

**Components** (a view): every component of the site, harvested from its styles and templates, shown as live
instances of the real pages: its kinds (the sets of modifiers it is used with) in rows and the screens in columns,
with its states (hover, focus, …) shown without a pointer. Editing a component changes its rule everywhere, with
every kind in view. On the canvas, a component can also stand as a set: its variants in rows and its states in
columns, each cell a copy of a real instance drawn by the site's CSS.

## The Tokens page

Every token of the site's system, editable into the prototype. The side panels make way for it:

- the «Across the range» chart: every size role as a line over the screen's width, its two ends dragged (they snap to
  the ladder), the range's ends and the height rule; under it a strip of live frames of one page at a few screens,
  which follow every drag;
- type specimens at a chosen screen, space roles drawn to scale, the colours as swatches in their groups with the
  contrast pairs the site's rules check (each ratio, red when it fails);
- the rest of the system, as the adapter's `studio.system` reader lists it: faces and weights, easings drawn as curves
  (drag the handles, play the curve), durations, an entrance's or a countdown's numbers (played with the page's own
  function), fades, rings and opacities, layout steps on a ruler, conditions (switch each on or off to see the strip's
  frames under it), layers in their order, radii, ratios and strokes.

Every edit is checked by the site's own tokens build on a copy first; a refusal is shown with the build's reason and
nothing is kept. S shows or hides the chart under the canvas as well.

## Where an edit lands

| Where | What changes |
|---|---|
| the canvas, Layers, the Design tab | only the selected elements (an element op, by anchor) |
| a held state in the Design tab | the element in that state only |
| the Components page | the component's CSS rule, so every instance everywhere (a component op, by file and selector) |
| the Tokens page, the chart, a token chip | the site's token files (`design/scale.json`, `design/colors.json`, and the files the system reader names), checked by the tokens build on a copy first |
| the Data tab | one cell of one item, everywhere it is shown (a data op) |
| a shape or a text drawn into a frame | a new element of that page |

All of them are ops in `design/studio/prototype.json`. A value that is a token is recorded as the token; a value off
the system is allowed and marked (an orange dot, and «off the system» in «Make it real»). Canvas objects are not ops:
they are the canvas's own files and never become part of the site.

## Comments and Claude

C, then a click on an element, on a frame's name or on a spot of the canvas: a thread pinned there. A comment on an
element is found again after reloads and moves (it keeps the element's anchor). Each comment remembers what the person
saw: the frame, its page and size, edit or live mode, the scroll, a held state and the zoom; opening it from the panel
shows that frame scrolled and held again. Resolve, reopen, mark «for Claude». ⇧C (Send to Claude) writes a request
folder in `design/requests/` with pictures of the selected element at each page and screen of the open canvas
page's frames, and a comment for Claude.

Claude finds the comments for it on the command line, reads each with what the person saw, takes its picture, and
answers in the thread; its answer shows as a card beside the comment's pin. What it makes appears on the canvas at
once: drafts and options of a page or a section beside the original (marked new until looked at; keep one or discard),
new pages, and objects of its own placed next to the comment. An option that needs a shared change (a component, a
token) says so and waits for the person.

## Make it real

The pill at the top («Prototype · N») lists every change, by the person or by Claude (any one can be taken off).
«Make it real…» first shows, readably, what will change and where (file and line), and nothing is written until it is
confirmed. The studio writes the token changes itself; the rest goes to Claude as a request (a comment of kind
`make-real`); «Check now» compares the code with the prototype in a browser and clears from the prototype what was
made real. The prototype can be kept, changed, undone or thrown away.

## Undo and history

⌘Z and ⇧⌘Z undo and redo every change of the studio: the prototype's, the token files', and the canvas's. A step
Claude made is marked as Claude's, so the person's ⌘Z never takes it. A step whose file changed on disk since is
dropped, never written over.

Git never tracks `design/studio/`, so the studio never blocks a `git pull` or a checkout. Its history is kept instead
in a private ref, `refs/studio/work` (a second checkout made with `git worktree add` keeps its own,
`refs/studio/work-<its name>`): at most every 10 seconds after a change, the studio commits the folder there with
an index of its own, so `git status`, the index and every branch stay as they are.

```
npx site-kit studio history [--n 30]          the snapshots, newest first
npx site-kit studio restore <n | sha> [--dry-run]   the folder as it was in one (the state before is kept as a snapshot first)
```

`git push origin refs/studio/work` shares it, if wanted. Without git there is no history, and the studio works the
same.

## Projects

The site's name at the top left is a menu of the person's sites, with «Add a site…». Choosing another opens that
site's own studio, starting its dev server when none runs; each site's server keeps running until its own start
command stops it. The list is `~/.site-kit/studio/projects.json`; `site-kit studio projects`, `projects add <folder>
[--name "…"]` and `projects remove <id>` change it from the command line.

## On the command line

`npx site-kit studio --help` lists every command. The ones an agent uses:

| | |
|---|---|
| `comments [--open] [--claude]`, `comments <id>`, `reply`, `done`, `resolve`, `comment` | the comments (`guide/comments.md`) |
| `shoot --comment <id>` | a picture of what the person saw when they wrote that comment |
| `canvas pages`, `canvas page new`, `canvas ls`, `canvas add`, `canvas frame`, `canvas arrow`, `canvas note`, `canvas set`, `canvas rm`, `canvas shot` | the canvas: reading it, putting objects on it, a picture of a canvas page (`guide/canvas.md`) |
| `option`, `draft`, `page`, `options`, `keep`, `discard`, `need` | drafts, options, new pages (`guide/drafts.md`) |
| `real [--plan] [ids]`, `real check <id>` | making the prototype real (`guide/real.md`) |
| `proto [--json]`, `proto remove <ids>`, `proto clear`, `style`, `token`, `text` | the prototype's ops |
| `shoot [board] [--selector] [--page]` | pictures and measurements of every frame of a board (below) |
| `hovercheck [--pages] [--sizes]` | hovers and clicks every element of every page at every screen through the studio, before and after scrolling, and reports each element whose outline does not land on it |
| `history`, `restore <n>` | the snapshots of `design/studio/` |
| `start`, `projects` | starting the studio; the list of sites |

The canvas commands go through a running studio of the same site when there is one (at the address it recorded when it
started, or on 5173–5182; `--url` or `SITE_KIT_STUDIO_URL` names one elsewhere), so the canvas follows at once and each change is one undo step,
marked as Claude's; otherwise they write the canvas's files, and the studio shows them when it starts. The prototype's
commands (`style`, `token`, `text`, `draft`, `option`, `real`) go through a dev server: a running one, else one
started for the run. The comments commands write their files directly. Whichever way, an open studio shows the change
at once.

## `site-kit studio shoot`

```
npx site-kit studio shoot [board] [--selector <css>] [--page <path|draft:id>] [--url <dev server>] [--out <dir>] [--dpr <n>] [--full]
npx site-kit studio shoot --comment <id> [--out <file.png>] [--dpr <n>] [--url <dev server>] [--json]
```

The first takes every frame of a board as a PNG, from the dev server, in a headless Chromium. With `--selector` each
picture is of the first such element on the page (24px around it), its font size and box are recorded, and every
element of the kind on the page is counted, with how many take more than one line. It writes the following under
`.site-kit/studio/shots/<board>/` by default:

- `<page>--<w>x<h>.png`
- `sheet.png`: every picture on one image, at one fixed scale, so a sheet before a change and one after it compare;
  it needs sharp
- `index.json`

The second takes one picture of what the person saw when they wrote a comment: its page at that frame's size,
scrolled as it was, with a held state held again (by the page's own copy of the studio's code, so a dev server is
enough). It prints what it applied, then the file (`.site-kit/studio/shots/comments/<id>.png` by default). A comment
on a spot of the canvas is a picture of that canvas page, which needs the studio running.

The dev server comes from `--url`; otherwise a running one at the usual addresses; otherwise one started for the run
(the site's own Vite config; a site whose pages are generated, like qq, runs its predev step first). It exits 1 only
when no picture could be taken.

## For an agent

Start with `guide/README.md`: what comes to you from the studio and which guide covers it (comments, the canvas,
drafts and options, making it real). Requests from «Send to Claude» are below.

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
   - The studio shows the same thing live, if the person has it open.
6. **Run the site's checks before the PR** (qq: CLAUDE.md, «Before a PR»).
7. **Report.** Open a branch and a PR, as every change on these sites is, with the request's folder committed in it
   so the reviewer sees what was asked. In the PR give what changed, the numbers before and after at each screen
   (from the two shoots) and anything that moved that was not asked for. Set `"status": "done"` in `request.json`
   in that PR (or `"declined"`, with why, when the change is not made).
8. **Changes to design values are the person's to accept:** they merge the PR, or ask for another way.
