# The studio's contracts (round 2)

How the parts of the studio agree: the source map, the prototype and how it reaches every page, how an edit flows
from the panel to the prototype and through «make it real», comments, drafts and options. Each part keeps to its
files; a change to a contract here is the lead's.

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
