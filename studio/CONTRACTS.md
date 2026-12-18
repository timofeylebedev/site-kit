# The studio's contracts (rounds 2 and 3)

How the parts of the studio agree: the source map, the prototype and how it reaches every page, how an edit flows
from the panel to the prototype and through «make it real», comments, drafts and options. Each part keeps to its
files; a change to a contract here is the lead's. Round 3 (the canvas) adds §9 to §19; where it changes a round-2
section, the round-3 section says so and wins.

## 1. The source map (development only)

The site's page writer runs with `node --import site-kit/studio/srcmap/register.mjs` only when Vite serves (qq:
`vite.config.js`, `defineConfig(({ command, isPreview }) => …)`). A production build never loads it, so `dist/` is
byte for byte the same.

Every opening tag written in a template literal under `studio.templates` (plus `studio.srcmap.include`) gets, at the
end of the tag:

| attribute | value | |
|---|---|---|
| `data-sk` | `src/templates/home.mjs:47:87` | the locator: file, line, column of the `<`. Recomputed every build. |
| `data-sk-k` | `src/templates/home.mjs\|hero\|a.hero__link\|0` | the key: file, nearest named function, tag + static classes (≤3), its place among the tags of that function with that signature. Survives edits elsewhere in the file. |

The first tag of each item a template maps from the site's JSON data (`list.map(item => \`<li…>\`)`) also gets:

| attribute | value |
|---|---|
| `data-sk-item` | `src/data/products.json#/products/23` (file and JSON pointer) |
| `data-sk-ik` | `slug=keniya-nayvasha-pb` (the item's own key: slug, id, key, name, title; a list's first word `0=Каталог`) |

Not marked: `html head meta link script style title base noscript template source track br wbr` and the inside of an
SVG (path, g, use, …); nothing inside `<script>`/`<style>` text. Elements a script writes in the browser carry no
`data-sk`: they are named by a CSS path and labelled «written by a script».

The adapter may name where generated data comes from, so the panel and «make it real» point at the true source:
`studio.sources: { "src/data/products.json": "data/products.csv (build/data.mjs)" }`.

## 2. Anchors: which element a change belongs to

`studio/anchor.js` (plain ES module, browser and Node) is the only code that makes and resolves anchors.

```js
Anchor = {
  page: "",                         // the page's path as in checks.pages; "draft:<id>" for a draft or option
  k: "src/templates/home.mjs|hero|span|0",   // data-sk-k (null: written by a script)
  src: "src/templates/home.mjs:47:95",       // data-sk at the time (a hint, for people and «make it real»)
  items: [{ ptr: "data/site.json#/hero/links/2", ik: "0=Контакты" }],   // data items around it, outermost first
  n: 0,                             // its place among the elements of the page with the same k and items
  p: null,                          // "<op id>:<n>" for an element a prototype op made (data-sk-p)
  path: "section.hero > … > span",  // a CSS path: the fallback, and the only name of a script-written element
  tag: "span", classes: [], text: "Контакты",   // what it looked like: for people, and the last fallback
}
anchorOf(el, page) → Anchor          find(doc, anchor) → Element | null          findAll(doc, anchor) → Element[]
describe(el) → { name: "hero › link", repeat: { i: 2, of: 3, from: "data/site.json" } | null, script: bool }
```

`find` tries, in order: `p`; `k` + `items` (by `ik`, else `ptr`) + `n`; `path`; `tag`+`classes`+`text`. So a change
stays on its element when the list is reordered, a line is added above it, or it is moved by another op.

`n` is the element's place in the source, not on the page: before any op runs, the applier calls `stampPlaces(doc)`,
which writes `data-sk-n` on every source-mapped element and keeps, out of sight on the document, the items each element
stood in and every place that existed. An anchor is made and found against that stamp, so a move, a copy or a delete
by another op does not shift anyone else's `n`, and an element moved into another item keeps its own items. When the
place an anchor names was there in the source but is gone now (an op deleted it), `find` returns nothing: a style or
a comment on a deleted element never lands on its neighbour. A hit whose text differs from the anchor's, while exactly
one candidate has that text, gives way to that one (a rebuild that adds an element of the same `k` above it). This is
a heuristic: two elements of the same `k`, items and text, swapped by a rebuild, are not told apart. `path` and
`tag`+`classes`+`text` never resolve to an element an op made.

## 3. The prototype

Everything the studio and Claude change is a prototype first, kept in the site's repo apart from its code:

```
design/prototype/prototype.json        { "version": 1, "ops": [Op, …] }   in order; the last is applied last
design/prototype/drafts/<id>/          drafts, options and new pages (§7)
```

(`studio.prototype`, default `design/prototype`.) Only the server and the CLI write these files, through
`studio/proto/store.mjs`; agents use the CLI (`site-kit studio …`).

```js
Op = { id: "o-…", at: "<iso>", by: "studio" | "claude", label: "КОНТАКТЫ: colour → lavender", kind, … }

// a style: what scope decides where it lands
{ kind: "style", scope: "element",   targets: [Anchor, …], props }        // the board: only these elements
{ kind: "style", scope: "component", rule: { selector: ".btn", file, line, at: [] }, props }   // every instance
{ kind: "style", scope: "token",     token: { kind: "role", name: "type/h2", px: [24, 40] } }  // the system
                                     token: { kind: "colour", name: "lavender", value: "#b190ec" }
props = { "color": { value: "var(--c-lavender)", token: "lavender" } }     // token: the token the value is, if any;
                                                                            // off: true when off the ladder/palette
// structure (element scope; on the target's page)
{ kind: "structure", op: "duplicate", target: Anchor, to?: { parent: Anchor, before: Anchor | null } }
{ kind: "structure", op: "move",      target: Anchor, to: { parent: Anchor, before: Anchor | null } }
{ kind: "structure", op: "delete",    target: Anchor }
{ kind: "structure", op: "insert",    html: "<…>", to: { parent: Anchor, before: Anchor | null }, from?: Anchor }
{ kind: "text", target: Anchor, text: "…" }
```

Elements an op creates carry `data-sk-p="<op id>:<n>"`. Anchors on `draft:<id>` pages work the same way.

## 4. How the prototype reaches every page

The studio's Vite plugin injects, into every page the dev server serves (`transformIndexHtml`, serve only), before
`</body>`: the page's payload as JSON and `studio/app/applier.js`, a classic script, so it runs before the site's own
modules. So the board, a plain tab and `site-kit studio shoot` all see the same prototype. `?sk-proto=0` shows the page
without it; `?sk-proto-skip=o-1,o-2` without those ops (how «make it real» checks the code).

```js
Payload = { gen, page, ops: [Op…],     // element and structure ops of this page, component ops, in order
            tokensCss: ":root{--type-h2:…}",    // the declarations the token ops change (§5), appended last
            customMedia: { "--mouse": "(hover: hover) and (pointer: fine)" },   // the styles' @custom-media: a
                                                // component op names its at-rule as written; the page has it resolved
            base?, section?, without? }         // a draft's page (draft:<id>): its base page's ops come too (base),
                                                // but a section option's (section: true) leave out the ids in
                                                // `without`, those landing inside its own markup (data-sk-option)
```

`applier.js` resolves anchors with `anchor.js`; element styles go into one `<style data-sk-proto>` as
`[data-sk-s~="o-…"] { prop: value !important }`; component styles are set on the matching rule of the page's own
stylesheet (so `@container` overrides still win, as they would in the code); structure ops change the DOM and keep an
undo for each, so removing an op takes it back without a reload. It listens on Vite's socket for `site-kit:proto` and
fetches `api/proto/page?page=` again. In the page it exposes `window.__skProto = { apply(payload), preview(ops),
endPreview(), applied(), payload(), anchorOf, find }`: the studio calls it in its frames for instant feedback while a
value is scrubbed. A served page that a source-mapped page writer produced carries `data-sk…` attributes; the
plugin's build half (`buildGuard`) fails any build whose HTML has them. An anchor with `p` (an element an op made)
resolves only to that element or to nothing, never to a look-alike, so a change meant for a copy never lands on the
original once the copy's op is gone.

## 5. Tokens: checked on a copy

A token op is checked by the site's own tokens build run on a copy (`studio/proto/tokens.mjs`): the files in
`studio.tokensCopy` (default: the tokens command's files, the scale's and the colours' folders) are copied to
`.site-kit/studio/copy/`, every token op is applied there, the build runs there, and the declarations it changed
(`patch.mjs` `diffDecls`) become `tokensCss`. If the build refuses, the op is refused with the build's own message.
The site's own `scale.json`, `colors.json` and `tokens.gen.css` are not written until «make it real».

**The rest of the system (round 3, comments 50 and 51).** What is not a size role, a colour or the range lives where
the site keeps it; the adapter's reader `studio.system(files)` names it, as groups of tokens with each token's file and
the path of its value there (`studio/tokens/system.mjs` has the shape and the kinds the studio draws). Two op kinds
change them, checked on the copy like any token op and written by «Make it real» at the same path:
`{ kind: "value", name: "--z-nav", value: "60" }` and a layout step `{ kind: "step", name: "M", value: "44rem" }`.
`check()` also returns `media`: the `@custom-media` the ops moved, `{ "--M": { from, to } }`, which reaches every page
as `tokensMedia` in the payload (§4) and in `GET proto` (`tokens.media`); the applier moves the frames' container
queries that name that step (`moveSteps()`), so a step is seen on the board before it is real.

## 6. The flow of an edit

```
panel (Design tab, layers, canvas, components page, tokens page)
  → app/proto.js  edit({ … })          optimistic: every live frame's __skProto.preview / apply
  → POST api/proto/ops { add: [Op], label }      server: validate, tokens check (§5), write, journal
  → SSE { type: "proto", gen } to the studio; Vite socket `site-kit:proto` to every page
  → frames re-apply; undo/redo (api/undo, api/redo) step the journal of file texts, as in round 1
```

Server routes (`studio/routes/*.mjs`, each `export default function (ctx) { return { "<method> <path>": handler } }`):

| route | part |
|---|---|
| `GET proto`, `GET proto/page?page=`, `POST proto/ops`, `POST proto/remove`, `POST proto/clear` | core |
| `POST undo`, `POST redo`, `GET state`, `GET events` | core |
| `GET components`, `POST components/shots` | components page |
| `GET tokens/info[?proto=0]`, `GET tokens/uses?name=` (`{ uses, through }`) | tokens page |
| `GET comments`, `POST comments`, `POST comments/reply`, `POST comments/status` | comments |
| `GET drafts`, `POST drafts/seen`, `POST drafts/keep`, `POST drafts/discard`; pages at `/__studio/draft/<id>/` | drafts |
| `GET real/plan`, `POST real/start`, `POST real/check` | make it real |

`ctx = { S, cfg, root, abs, json, readBody, send(event), store, journal, tokens, shooter, watch(dir), log }`.

## 7. Comments, drafts, options (files are the interface)

```
design/comments/<id>.json   { id, created, by, page, anchor: Anchor | null, point: { x, y } | null, frame: { w, h },
                              forClaude: bool, status: "open" | "resolved" | "done", kind?: "make-real",
                              request?: "<design/requests/… folder>", ops?: ["o-…"],
                              thread: [{ id, at, by: "Tim" | "Claude", text, ops?: ["o-…"] }] }

design/prototype/drafts/<id>/draft.json
                            { id, kind: "draft" | "option" | "page", page, section: Anchor | null, name, by,
                              created, seen: bool, seenAt: ms, kept: bool, needs: ["…"] }   (seen: looked at since its files last changed)
                            + index.html (a whole page) or section.html (a section of `page`), and style.css
```

A draft is served at its page's own address, `/<page>?sk-draft=<id>` (`/__studio/draft/<id>/` redirects there),
through Vite's `transformIndexHtml`, so the site's relative addresses work. A section option is its base page with the
section's element replaced (marked `data-sk-option="<id>"`). On the board (`app/drafts.js`) each is a row; Keep emits
`"draft-keep"` draft; `app.drafts = { refresh, flush, list, rows, pending }`; proto.js asks `app.proto.draftOps(frame,
sk, page, payload)` for a draft frame's ops. The CLI:

```
site-kit studio comments [--open] [--claude]        site-kit studio reply <id> "<text>"   site-kit studio done <id>
site-kit studio option <page> [section] [name]      site-kit studio draft <page>          site-kit studio page <path> [title]
site-kit studio options [page]   site-kit studio keep <id>   site-kit studio discard <id>
site-kit studio real [--plan] [ids…]                site-kit studio real check <comment id>
site-kit studio proto [--json]                      site-kit studio shoot …
```

A make-real request (`design/requests/<id>/request.json`) keeps `clock` (its time, ms), `expect` (the ops' values
before and with the prototype, per page and screen) and `optionTrees` (each kept option's tree per screen, as it looked
then). `real check` loads every page on that clock (Playwright's `page.clock.setFixedTime`, through
`shooter.withPage(…, { clock })`), and compares an option made real with its kept tree: elements matched by place and
tag, then text and computed values; class names are the code's own.

## 8. The page (app/)

`app/shell.js` holds the registration points; parts never edit `main.js` or `index.html` beyond their slot.

```js
shell.view(id, { title, mount(el), show(), hide(), order })   // the middle: "board" (main.js), "components", "tokens"
shell.left(id, { title, mount(el), order })                   // the left panel: "layers"
shell.right(id, { title, mount(el), order })                  // the right panel: "design" (order 10), "inspect" (20)
shell.showView(id) · shell.showRight(id) · shell.currentView()
shell.key(combo, fn, { when, help, view = "board" | "*", frames }) // "mod+d", "shift+tab", "delete", "c"; fn returns
                                                              // false to pass; frames: also in live mode from a frame
shell.sheet("<part>.css")                                     // the part's own stylesheet, app/<part>.css
```

`app/selection.js` — `app.sel = { items: [{ frame, el, page, anchor, info, about }], primary, set(list), add(it),
toggle(it), clear(), item(frame, el), refresh(board), has(anchor) }`; list entries may be `[frame, el]`. It emits
`"selection"` with `app.selection` (the primary, round 1's shape, plus `items`). Esc / ↵ / ⇥ / ⇧⇥ (parent, first
child, next and previous sibling) are main.js's.

`app/proto.js` (emits `"proto-preview"` spec | null for frames outside the board) — `app.proto = { ops, gen, tokens: { ok, message, css }, edit(op | [op], { label, by }) → server answer,
preview({ ops, vars }), endPreview(), remove(ids), clear(), load(), on(fn), applyFrames(), opsOn(anchor) }`. `edit`
gives each op an id (`proto/ops.js` `newId`), applies it in every live frame at once, then posts it; a refusal takes
it back with a toast. It emits `"proto"` after every change. `app.undo("undo" | "redo")` steps the server's journal.

The board (`app.board`, `app/board.js`), what parts use:

```js
board.claim(({ frame, el, e, x, y }) => true)   // a pointerdown on a live frame in edit mode; true: the part has it
board.claimEmpty(({ e }) => true)               // a pointerdown on the empty canvas (else: pan)
board.setRows([{ id, page, url, title, badge, seen, note, after: page | null, sizes?, variant: true, actions }])
board.rows() · board.frameAt(clientX, clientY) · board.elementAt(frame, e) · board.pointIn(frame, e)
board.boxFor(frame, el, cls, tag) · board.over (screen-space layer) · frame.hl (the frame's own overlay, page space)
board.hoverAnchors([anchor]) · board.selectedIn(frame) · board.pageKey(frame) · board.live() · board.byId(id)
board.zoomToFrames([frame]) · board.reveal()
events: "pick" { frame, el, add }, "canvas-hover" { frame, el } | null, "row-click" { row, event }, "frame-live" frame,
        "view-shown" id, "server" (every SSE event of api/events, e.g. { type: "comments", id }), "proto-menu" button (the top bar's prototype pill), "left-added"
```

The parts' own handles, for tests and for each other:

```js
app.tokens      // tokens.js: the scale and colours as the prototype has them; panel.js and dock.js read it
app.dock        // dock.js: the scale's chart under the board; events "dock-draft", "dock-screen", "tokens-refused"
app.comments    // comments.js: { list(), focus(id), … }; posts api/comments/update; a thread's element says data-id
app.drafts      // drafts.js: { refresh, flush, list, rows, pending }; event "draft-keep"
app.structure   // structure.js: { move(frame, els, to, { duplicate }), duplicate, remove, copy, cut, paste, dropAt, clipboard }
app.layers      // layers.js (tree logic in layers-tree.js, no DOM globals): { rows, search, buildAll, expandAll, collapseAll, stats, frame, refresh }
app.real        // real.js: { menu, open, check, close, state() → { menu, stage, comment, kept, waiting } }
app.metrics     // timings: boardLoad, makeReal, lastStructure, lastMarquee, …
events: "component-target" { selector, file, line, at } (the Components page's rule, for the Design tab),
        "real-check" { comment, ok, made } (a check passed or not, from the page or the CLI)
```

«Make it real» posts `real/start` twice (the token ids first, then the rest), so the dialog shows true steps and a
refused token build stops before a request is made; `real/plan?ids=` re-reads the plan for the ticked ids. An op
written by the studio itself (a check, a make-real) says `by: "Studio"`.

The top bar has `#comment-btn` (comments part: the C tool) and `#proto-btn` (make it real: its menu). ⇧C opens Send to
Claude. Styles: each part's own `app/<part>.css`, loaded with `shell.sheet`, on the shared variables of `app.css`
(`--proto` the prototype, `--claude` Claude's work, `--off` off the system).

---

# Round 3: from a board to a canvas

## 9. The studio's own folder (changes §3 and §7's paths)

Everything the studio writes while a person works lives under **one folder no commit has ever tracked**, the adapter's
`studio.dir` (default `design/studio`), which the site's `.gitignore` names:

```
design/studio/prototype.json          §3's prototype (was design/prototype/prototype.json)
design/studio/drafts/<id>/            §7's drafts, options, new pages (was design/prototype/drafts/)
design/studio/comments/<id>.json      §7's comments (was design/comments/)
design/studio/canvas/pages/<id>.json  §10: one canvas page
design/studio/canvas/objects/<id>.json  §10: one object on a canvas page
design/studio/canvas/assets/<file>    images and videos placed on the canvas
```

`settingsOf` gives `S.dir`, and `S.prototype` (the folder of prototype.json and drafts/), `S.comments`, `S.canvas`
default inside it; an adapter that names `studio.prototype` or `studio.comments` keeps its own (round 2's sites).
`design/requests/` stays where it is (Claude commits each request with its PR); `design/boards/` stays tracked and is
read only to seed the default canvas pages (§10).

Why (measured, `ROUND3.md`): a tracked file the studio edits blocks `git pull` and `git pull --rebase`; an ignored file
at a path an older commit tracks is overwritten by a checkout of that commit and deleted on the way back; an ignored
file at a path no commit ever tracked survives all of it.

**Versioned without touching the branch** (`studio/history.mjs`): at most every 10 s after a change, the server writes
a commit of `design/studio/` to the private ref `refs/studio/work` (in a linked worktree `refs/studio/work-<its
name>`, so two checkouts never mix their snapshots; git plumbing with its own index file in
`.git/studio-index`, so `git status`, the index and every branch stay as they are). `site-kit studio history` lists
the snapshots, `site-kit studio restore <n | sha> [--dry-run]` writes one back (itself snapshotted first). No git, no
history: the studio works the same.

**Migration** (`studio/migrate.mjs`, run by the server and the start command): when `design/studio/prototype.json`
does not exist and round 2's `design/prototype/prototype.json` does, its ops are copied in (the old file is left
alone: git owns it); the same for `design/prototype/drafts/` and `design/comments/*.json`. One line says what moved.
It runs once: it leaves `design/studio/.migrated`, so a prototype undone to nothing or comments all deleted never come
back from round 2's old files.

## 10. The canvas document

A **canvas page** is a free surface of objects. There is one per page of the site by default, and any number of the
person's own. Coordinates are canvas pixels (1 = one CSS pixel of a frame at 100 %), y down, the origin anywhere.

```js
CanvasPage = { id: "p-…" | "site-<slug>", name: "Каталог", order: 3.5,       // order: sorted ascending; a move takes the midpoint
               site: "catalog/" | null,     // the site page it stands for (the default pages); null: the person's own
               created, by: "Tim" | "Claude" | "studio", view?: { x, y, k } }   // view: where it was left (optional)

Obj = { id: "f-…" | "s-…" | "e-…" | "o-…" …, page: "<canvas page id>", type, x, y, w, h,
        z: 12,                       // stacking among the page's objects, ascending; frames and sections default under shapes
        parent?: "<section id>",     // a section it sits in (moves with it)
        name?, locked?: bool, hidden?: bool, by: "Tim" | "Claude" | "studio", at: "<iso>" }
```

| `type` | its own fields | what it is |
|---|---|---|
| `frame` | `src: { page: "catalog/" } \| { draft: "<id>" } \| { set: "<component id>" }`, `path?: "catalog/?x=1"` (where it was navigated), `preset?: "390x844"` | a live page at w × h (§13); `set` is a component's states and variants (§13): laid out at 1440 wide on a 900-tall screen (as the page frames), its frame put as tall as the set (it hugs it, as a component set in Figma) |
| `element` | `src: { page, anchor: Anchor \| null, html: "<…>" \| null, from?: "component:<id>" \| "asset:<name>", vw?, vh?: <the size of the frame it came from> }`, `h` measured | a loose element (§15): drawn by `page`'s CSS, its page loaded `vw` × `vh` (the screen its fluid sizes, which count the height too, and its container queries saw), the element moved to the top left corner of its shell, the object clipping the frame to its own `w` × `h` (so it looks as it did there) |
| `section` | `fill?` | a region that holds objects (their `parent`) |
| `rect`, `ellipse` | `fill`, `stroke`, `strokeWidth`, `radius?` | |
| `polygon`, `star` | `sides` (3–12), `ratio?` (star's inner radius, 0–1), `fill`, `stroke`, `strokeWidth` | |
| `line`, `arrow` | `points: [[x, y], …]` (canvas coordinates), `stroke`, `strokeWidth`, `head: "end" \| "both" \| "none"`, `from?: { id, side? }`, `to?: { id, side? }`, `label?` (text at its middle) | an arrow tied to objects follows them |
| `path` | `d` (SVG path, the object's own coordinates), `stroke`, `strokeWidth`, `fill?`, `tool: "pen" \| "pencil"` | |
| `text` | `text`, `size`, `weight`, `color`, `font?`, `align?` | |
| `note` | `text`, `color?` | a sticky note (Claude's notes, a person's) |
| `image`, `video` | `src: "assets/<file>"` (in `canvas/assets/`) or a site URL | |
| `free` | `html?` or `file: "free/<id>.html"`, `title?` | anything a browser can draw, by Claude (§17): served from `canvas/objects/free/`, run in a sandboxed iframe |

Ids: a type letter, then time-sortable base-36 and four random hex (`f-mj3k2a9b1c2d`), unique in the folder; the
default pages' frames have the fixed ids `site-<slug>--<w>x<h>`.

**Default pages are virtual** until something on them changes: the server lists `site-<slug>` (named by the page's
title, ordered as `checks.pages`) with one frame per screen of the default board (`design/boards/default.json`'s
sizes, else the adapter's), laid out in a row 72 px apart, as round 2's board was. The first change to a default page
writes its page file and all its frames (with their fixed ids), then the change. A page file whose `site` page is no
longer in the adapter stays and says so.

The store (`studio/canvas/store.mjs`, Node only; the server and the CLI): `pages()`, `page(id) → { page, objects }`,
`apply(ops, { by, label }) → { ok, error?, changed: [{ file, before, after }] (the step), written: [files], made: [files], pages: [ids], ids: [object ids] }`, `newId(type)`. Each object and page is its own file,
written atomically (a temporary name that does not end in `.json`, then a rename). A file that does not parse is
listed with its error and left alone.

## 11. The canvas on the server

Routes (`studio/routes/canvas.mjs`):

| route | |
|---|---|
| `GET canvas` | `{ pages: [CanvasPage + { count, virtual }], gen }` |
| `GET canvas/page?id=` | `{ page, objects: [Obj] }` (a virtual page: its default frames) |
| `POST canvas/ops` `{ ops: [CanvasOp], label, by? }` | one undo step; `{ ok, pages, ids, gen, history }` (the pages and objects it touched) |
| `POST canvas/asset` `{ name, data: "<base64>" }` | an image or a video into `canvas/assets/` (its kind from the name's extension); `{ src }` (10 MB at most; a larger body is answered 413) |
| `GET canvas/free/<id>` | a free object's page, for its sandboxed iframe (CSP: no network but the site's origin) |

```js
CanvasOp = { put: Obj }                     // a new object, or one replaced whole (fields not given are dropped)
         | { set: { id, ...fields } }       // some fields of an object
         | { remove: "<id>" }               // an object (a section takes its children's parent away, not them)
         | { page: CanvasPage }             // a new page or its fields (rename, move: order)
         | { removePage: "<id>" }           // a page and every object on it
         | { duplicatePage: "<id>", as: { id?, name } }   // a page and its objects, new ids, arrows re-tied
```

Every change sends SSE `{ type: "canvas", page, ids, by, gen }` to the studio. A file changed on disk by anyone (an
agent writing the folder, an editor) is read again and sent the same way, so the open canvas follows within a second.

## 12. Undo (changes §6's journal)

Every step is `{ label, by, files: [{ file, before, after }] }` (per-object files make most steps one file). A step of
the prototype also keeps what it did as ops (`added`, `removed`), so it is undone by doing the opposite to the file
as it is now, not by putting back an old text: an agent's op written after Tim's never makes his step «changed on
disk». ⌘Z in the studio undoes the latest step by `studio` (Tim's) that can still be undone, and leaves Claude's alone
(Figma's rule: you undo your own). A step whose files changed on disk since is dropped from the journal, never written over: that ⌘Z answers
«<file> changed on disk since «<label>»; that step is dropped (git has the rest)», and the next ⌘Z undoes the step
before it. When git's HEAD moves (a checkout, a pull), the server drops the steps of files the move changed, silently, and
the next ⌘Z says so once.

## 13. The canvas on the page (changes §8's board)

`app/canvas/` owns the middle: the world (zoom, pan), the objects, the tools, the floating bar, the context menu, the
pages panel. Round 2's board API stays as a **facade** (`app.board`), so every part written against it keeps working:

```js
app.board.frames() → [Frame]   // the live and sleeping frames of the open canvas page (frames, loose elements, sets)
Frame = { id: "<object id>", obj, page: "catalog/" | "draft:<id>" | "set:<id>", w, h, kind: "frame" | "element" | "set",
          el, hit, hl, lab, state: "idle" | "loading" | "live", doc(), win(), path, x, y }
app.board.claim / claimEmpty / frameAt / elementAt / pointIn / boxFor / select / reveal / setPreview / endPreview /
          hoverAnchors / selectedIn / pageKey / zoomToFrames / fit / view / apply / setRows   // as §8
app.board.setBoard({ pages, sizes })   // kept for tests: opens a temporary (unsaved) canvas page of those frames
app.board.setRows(rows)                // drafts and options: frames placed under their page's frames on that page's
                                       // canvas page (a `frame` object with src.draft once moved by hand)
```

```js
app.canvas = {
  pages(), page(), open(id),                   // the canvas pages, the open one
  objects(), byId(id), selection() → [Obj], select(ids), put(objs, label), set(id, fields, label), remove(ids, label),
  tool(), setTool(name),                       // "move" | "hand" | "scale" | "frame" | "section" | "pen" | "pencil" |
                                               // "rect" | "line" | "arrow" | "ellipse" | "polygon" | "star" | "image" | "text" | "comment"
  menu: { add(section, (ctx) => [{ label, key?, run, disabled? }]) },   // the right-click menu's sections (§19)
  toCanvas(clientX, clientY) → { x, y }, toScreen(x, y),
}
events: "canvas-page" page, "canvas-objects" { page, ids }, "canvas-selection" [Obj], "tool" name
```

Two selections, as in Figma: **objects** on the canvas (frames, sections, shapes, loose elements; the right panel's
Design tab shows their properties: position, size, presets for a frame, fill and stroke for a shape) and **elements**
inside a live frame (`app.sel`, §8; the Design tab as in round 2). Selecting one clears the other.

**The Design tab and objects.** The Design tab is the panels' (`app/design.js`). When objects are selected and no
element is, it gives its body to the canvas: `app.canvas.props.render(el, objects)` (`app/canvas/props.js`, the
canvas's: position, size, the frame's presets and its site page, a section's name and fill, a shape's fill and stroke,
a text's type), with the same controls (`app/controls.js`, the panels': fields, scrubbable labels, custom dropdowns,
colour chips) so both read as one panel.

**Dragging onto the canvas** (Assets, Components): an HTML5 drag whose `dataTransfer` has the type
`application/x-sk-asset`, a JSON `{ kind: "component" | "icon" | "image", id, name, html, page }` (`page`: the site page
whose CSS draws it). The canvas takes the drop: on the empty canvas an `element` object (§15) with `src.from:
"<kind>:<id>"`; on a live frame an `insert` op at the insertion line.

**What a drawn object becomes** (Tim's default, kept): a rectangle, an ellipse, an image or a text drawn *inside a
live frame* becomes a real element of that page: a `structure` `insert` op (a `<div>`, a `<div>` rounded to an
ellipse, an `<img>`, a `<p>`) into the element under the point where the drag started, at the insertion place round
2's structure part computes there, with an element `style` op of its drawn width, height and fill (off the system,
marked, until the person picks tokens). It is then selected as an element and edited in the Design tab like any
other, and made real like any other change. A text drawn with T is typed into at once, as in Figma (Enter, Esc or a
click elsewhere ends it, and Esc keeps the text selected); the words are a `text` op of the new element, a step of their own, applied to the words the insert made, so its undo returns to «Text». Emptied, it sends nothing and keeps «Text». Drawn on the empty canvas it is a canvas object (§10), never part of the
site, until it is dragged into a frame (then the same insert). Pen, pencil, lines and arrows are canvas objects
wherever they are drawn.

A frame's address history (back and forward, comment 21) is the frame's own (`frame.history`, not saved); its current
address is saved as `path` when it differs from `src.page`.

A frame is sharp at every zoom: the world is not kept on its own compositing layer while still (`will-change` only
while a zoom or pan moves, then dropped), so Chromium draws the frames again at the zoom they are seen at.

## 14. The picker (fixes comments 31, 32, 34)

`app/pick.js` is the one code that says which element of a frame is under a point:

```js
pickAt(doc, x, y, { deep = false }) → Element | null
```

In edit mode every element of a frame's page is hittable and every `::before` / `::after` is not (a style the studio
puts in each frame while in edit mode, `<style data-sk-studio="pick">`; live mode takes it out), so a stretched link's
`::after` no longer hides the card under it and a row that lets clicks through (`pointer-events: none`) can be picked.
Anything inside an `<svg>` is its `<svg>`. **Deep** (⌘-click): of every element painted at the point, the deepest in
the page's tree (ties: the topmost), so what is laid over another never hides it.

The hover outline is drawn again on every scroll of the frame's page, for the element now under the pointer.

`window.__studio.qa` is the surface the hover check (`hovercheck.mjs`) and the tests use, so they do not depend on
the page's markup: `show(page, w, h) → frame id`, `hit(frame) → Element` (what takes the pointer over a frame),
`hoverBox(frame) → Element | null`, `selected() → Element | null`, `clear()`.

## 15. Loose elements

A loose element is an iframe of its page at `/<page>?sk-loose=<object id>`. The applier (§4), seeing `sk-loose`, lets
the page load and its scripts start, then finds the element (`src.anchor`, or inserts `src.html` where `src.from` says)
and moves it into a **shell**: a copy of each of its ancestors (the same tag, classes, `data-ground`, `data-tone`,
`lang`, `dir`) with their box neutralised (`display: block; margin: 0; padding: 0; border: 0; width: auto; height:
auto; min-height: 0; max-width: none; position: static; grid and flex reset`), so the grounds' colours and the
container queries of its `.col` still apply, at the frame's width. Everything else in `<body>` is removed. The frame's
height follows the shell's (`postMessage({ type: "sk-loose-size", id, h })` to the studio). The frame reads its object
from `GET canvas/object?id=` (§11). An anchor that finds nothing falls back to `src.html` (put in the page's column);
an object that is gone says so in the frame. (`studio/app/applier-loose.js`.) Its width is its own: the element is laid
out at the object's `w` (the page's own width when within a pixel of it), so resizing a loose element on the canvas
makes it lay out again by its own CSS, as an element resized in Figma; while the edge is dragged the canvas posts
`{ type: "sk-loose-w", id, w }` to the frame. The shell's first size report carries `first: true` (the page listens
from then), and the canvas sends the width again. Widened past `src.vw`, the frame's page is as wide as the object (its
fluid sizes are then that screen's), so the element is never cut at the old screen's edge. An element narrower than
the canvas's least object width (40) keeps its own width.

Dragging a loose element into a frame is a `structure` `insert` op (§3) with its `html` and `from: anchor`, on the
frame's page at the drop's place (the insertion line of round 2's structure part). The object is removed in the same
step.

## 16. Comments (adds to §7)

```js
{ …§7, where?: { canvas: "<canvas page id>", x, y }        // a spot on the canvas (comment 3)
              | { object: "<object id>", dx, dy },           // on an object (a shape, a section, a frame's label)
  context?: { frame: "<object id>", page, path, w, h, mode: "edit" | "live", scroll: { x, y }, state?: StateSpec,
              zoom } }   // what the person saw (comment 37)
StateSpec = { anchor: Anchor, state: "hover" | "focus-visible" | "active" | … }   // a state held in the frame (§18)
```

What the studio records (app/comments.js): on an element or a spot of a frame's page, every field (`path` is the
frame's `location.pathname + search`, `scroll` its window's scroll, `state` the state held in that frame, if any); on
a frame's label, `frame, page, w, h, mode, zoom`; on a spot of the canvas, `page: "canvas:<id>", mode, zoom`. The
server keeps only these fields, each of its kind (`cleanContext` in comments.mjs). A comment made from the command
line has none.

How an agent uses it (commands/comments.mjs):

- `site-kit studio comments <id>` prints it in words: `seen:` (the page, its address when it differs from the page's
  own, the frame's size, the mode, the zoom), `scrolled to`, `held:` (the state and its element), and the command
  below. A comment without it says `seen: not recorded`.
- `site-kit studio shoot --comment <id> [--out <file.png>] [--dpr 1] [--url] [--json]` takes its picture: the shooter
  (shooter.mjs `withPage`) opens `path` (else the comment's page) at `w × h` (else `frame`, else the widest of the
  adapter's sizes up to 1440) from a dev server of the site (`--url`, `SITE_KIT_STUDIO_URL`, a running one whose
  `api/state` names this root, else one started for it), adds the pick style in edit mode (§14; it paints nothing),
  scrolls to `scroll` (else the element into the middle), holds `state` with the page's own applier
  (`__skProto.hold(anchor, state)`, §18: no studio needed), finishes the transitions, and writes one PNG (default
  `.site-kit/studio/shots/comments/<id>.png`). It prints what it applied (the scroll reached, `held` or `NOT held` and
  why, the element's box in the picture), then the file; `--json` prints one object instead. A comment on the canvas
  (`page: "canvas:<id>"`) is `GET canvas/shot` of that page (§17), so it needs the running studio and says so; the
  picture is fitted, not at `zoom`.

A reply of Claude's shows next to its comment's pin (a card beside it, not only in the panel); a draft or object made
for a comment says `comment: "<id>"` and is placed next to the pin.

## 17. On the command line (adds to §7's list)

```
site-kit studio canvas pages                                list the canvas pages (virtual ones too)
site-kit studio canvas page new "<name>" [--after <id>]     a page of one's own; prints its id
site-kit studio canvas page rename|duplicate|remove <id> ["<name>"]
site-kit studio canvas ls <page>                            the objects of a page (id, type, x, y, w, h, name)
site-kit studio canvas add <page> <type> [--x --y --w --h] [--near <object id> [--side right|below|left|above] [--gap 80]]
                           [--text "…"] [--html <file>|-] [--src <file>] [--fill --stroke --name …]   prints the id
site-kit studio canvas frame <page> <site page> [--w --h | --preset 390x844] [--draft <id>] [--near …]
site-kit studio canvas arrow <page> --from <id> --to <id> [--label "…"]
site-kit studio canvas note <page> "<text>" [--near <id> --side below]
site-kit studio canvas set <id> field=value …               canvas rm <id> …
site-kit studio canvas shot <page> [--out <file.png>] [--w 1600 --h 1000]   a picture of the page as drawn (GET canvas/shot)
site-kit studio shoot --comment <id> [--out <file.png>]     what a comment's writer saw, one picture (§16)
site-kit studio history [--json]   ·   site-kit studio restore <n | sha> [--dry-run]
site-kit studio hovercheck [--pages] [--sizes] …            §14's check
```

They go through a running dev server of the same site (`api/state` names its `root`; another site's studio is never
used), as one undo step marked `by: "Claude"` (`--by` to change), so the canvas follows at once and the person's ⌘Z
never takes it; else they write the folder directly (the dev server's watcher sends it on when it starts). A new object
goes where nothing is: beside `--near`'s object (moved along that side past whatever is in the way), else under
everything on the page. `free` takes `--html <file>` or `-` (stdin): a page of the agent's own, sandboxed (§11). Text and
arrows default to #e8e8ea, as the UI's tools (the canvas is dark). `shot` needs the running studio: `GET
canvas/shot?page=&w=&h=&dpr=` opens the studio itself in the shooter's browser at `?canvas-page=<id>&bare` (that page,
fitted, no panels; `bare` from the address is not kept), waits for `html[data-sk-ready]` and the frames, and answers
the canvas's box as PNG.

## 18. A state held in a frame (comments 35, 23)

`__skProto.hold(anchor, state)` in a frame (the applier) makes the element show `:hover` (or `focus-visible`,
`active`, `focus-within`, `checked`, `open`) for good: the page's own rules for that state are copied into
`<style data-sk-hold>` with the pseudo-class replaced by `[data-sk-hold~="hover"]`, and the element is marked.
`hold(null)` lets go. An element op may say `state: "hover"`: its props then land in that state's rule copy (the
code it becomes: the element's modifier's `:hover` rule, `guide/real.md`). «Make it real»'s browser check cannot put a
page in a state, so such an op is reported as one it cannot check (never passed by a page at rest): look at it with
`site-kit studio shoot --comment <id>`.

## 19. Who owns what (round 3's three builders and the lead)

| part | files | comments |
|---|---|---|
| lead | `projects.mjs`, `routes/projects.mjs`, `server.mjs`, `settings.mjs`, `vite.js`, `proto/store.mjs`, `canvas/*.mjs`, `routes/canvas.mjs`, `commands/canvas.mjs`, `history.mjs`, `migrate.mjs`, `start.mjs`, `projects.mjs`, `app/pick.js`, `app/applier.js` (§15, §18 with the panels' builder), `hovercheck.mjs`, `state.js`, `CONTRACTS.md`, `guide/` | 46, 43, 31, 32, 34, 18, 19, 48 (CLI), the undo and git fixes, toasts |
| canvas | `app/canvas/*` (new), `app/board.js` (becomes the facade), `app/main.js`, `app/index.html`, `app/app.css`, `app/structure*.js` | 17, 33, 20, 36, 15, 49, 21, 45, 25, 42, 30, 4, 2, 5, 28, 29, 11 (top bar and menus) |
| panels | `app/design*.js`, `app/inspect.js`, `app/panel.js`, `app/layers*`, `app/components*`, `app/comments*`, `app/drafts*`, `app/real*`, `app/assets.js`, `app/data.js` (new), `components.mjs`, `comments.mjs`, `drafts.mjs`, `proto/real.mjs`, `request.mjs`, `routes/{components,comments,drafts,real}.mjs` | 1, 3 (pins anywhere), 12, 24, 47, 11 (panels), 26, 27, 6, 7, 8, 9, 10, 40, 41, 35, 23, 39, 13, 38, 14, 22 (its menu item), 37, the comment, menu, check, discard, request and Layers fixes |
| tokens | `app/tokens*`, `app/dock.js`, `scale/chart.js`, `proto/tokens.mjs`, `routes/tokens.mjs`, qq's tokens PR | 16, 44, 50, 51, the Tokens page's three fixes |

A builder who needs a change in a file another owns asks the lead, who changes the contract first.

## 20. Projects (comment 19) and the start (comment 46)

The studio lives in each site's own dev server. The person's sites are listed in `~/.site-kit/studio/projects.json`
(`{ projects: [{ id, name, root }] }`, added by hand in the studio or with `site-kit studio projects add <folder>`), and
the dev servers the studio started or found in `~/.site-kit/studio/running.json` (`{ <root>: { pid, port, url,
started } }`, each checked alive before use). The CLI's commands find this site's studio at the `url` recorded there,
then on ports 5173–5182 (the start's range), unless `--url` or `SITE_KIT_STUDIO_URL` names it (every command that
needs the studio's server, `shoot` included: `studioUrls()` in cli.mjs). A studio found that way must name this site's
root in `api/state` (`findServer(urls, root)`): another site's studio, or the main checkout's while an agent works in a
git worktree, is passed over; an address given with `--url` is taken as given. `site-kit studio style … --state hover`
(or a selector ending in `:hover`, `:focus`, `:focus-visible`, `:focus-within`, `:active`, `:checked`, `:disabled`)
writes an element op with `state` (§18); another word, a bare `--state`, two states that disagree, or `--state` with
`--component` (name the rule in its state instead) are refused.

```
GET  projects            { current: id, projects: [{ id, name, root, running: url | null, ok, why? }] }
POST projects/add        { root, name? }  → { ok, project } (a folder with site-kit.config.mjs and Vite; never a path outside it)
POST projects/open       { id } → { ok, url }   the site's dev server, started for it if none runs (detached, its own
                                                Vite, a free port from 5173 up), then the page goes there
POST projects/remove     { id }
```

Switching keeps each site's server running until the start command of that site stops it or the computer restarts;
the top bar's project menu (the canvas's UI) lists them, with «Add a site…».

`site-kit studio start` (`studio/start.mjs`, the lead's; a site's `npm run studio` runs it through a small bootstrap of
the site's own) clears what a used computer leaves behind, says what it did in one line each, and opens the studio:
an older studio or a dev server of this same site on its ports (stopped: it is ours), a foreign server (another port
is used), Playwright's lock left by a dead or hung install (removed, the hung install stopped), a kit in
`node_modules` that is not the one the lock names (reinstalled, by the site's bootstrap before the kit runs), a
Playwright that hangs on this Node (the browser installed with Node 22 in the background while the frames already
work).
