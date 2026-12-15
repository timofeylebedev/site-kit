## Comments on the canvas

Tim leaves comments in the studio: pinned to an element of a page in a frame, to a frame, or to a spot of the canvas,
with a thread. A comment marked **for Claude** is a task for you. Each one is a file,
`design/studio/comments/<id>.json` (the adapter's `studio.comments`), and you read and write them only with these
commands, run in the site's folder. They work with or without a dev server; when the studio is open, every answer and
status you write shows on the canvas at once.

### 1. Find the open comments for Claude

```bash
npx site-kit studio comments --open --claude          # a list: id, status, page, element in words, the last entry
npx site-kit studio comments --open --claude --json   # the same as JSON
```

Take them oldest first. `--page catalog/` narrows to one page (the home page is `/`).

### 2. Read one

```bash
npx site-kit studio comments <id>
```

It prints the page and the screen it was seen at, the element in words («hero › link «Контакты»»), where its markup is
written (`written at: src/templates/home.mjs:47:87`), the data item it comes from (`from data: …#/products/23`), its
CSS path, and the whole thread. Read the whole thread: the last entries may change the task.

- **`request:`** — the comment came from «Send to Claude»: read that folder's `request.md` first (the tokens the
  element uses, the rules that style it, the check command), and look at its pictures in `shots/` (the element in
  every frame of the board).
- **`kind: make-real`** — not a design change: Tim asks for the prototype to become the site's code (the «make it
  real» guide).
- A comment with no element (`on: the page` or `a spot at x, y`) is about the page as a whole, or the spot in the
  frame it names.

It also says what Tim saw when he wrote it, as the studio recorded it:

```
  seen: Catalog (/catalog/) at /catalog/?qqbox=1, in a frame 390×844, in live mode, the canvas at 50 %
  scrolled to 0, 1240 (the page's own pixels, from its top left)
  held: hover, on btn «В корзину»
  see it: npx site-kit studio shoot --comment c-20261215-1412-the-hover-is-too-dark
```

- **`seen:`** the page, its address in the frame when that differs from the page's own (a draft, a query), the
  frame's size, edit or live mode, and the canvas's zoom. A comment on a spot of the canvas names the canvas page. A
  comment made from the command line, or before comments kept this, says `not recorded`.
- **`scrolled to`** is how far the frame's page was scrolled. **`held:`** is a state Tim held the element in (hover,
  focus-visible, active, …) while he looked at it: the comment may be about that state, not about the element at rest.
- **`on:`** is the element the comment is pinned to.

To see it yourself, take its picture:

```bash
npx site-kit studio shoot --comment <id>                     # prints what it did, then the file
npx site-kit studio shoot --comment <id> --out before.png --dpr 2 --json
```

It opens the comment's page at that frame's size, scrolls it as it was, holds the state again, and writes one PNG (by
default `.site-kit/studio/shots/comments/<id>.png`; `--out` names the file). Before the file it prints what it did:
the size, the scroll it reached, whether the state was held, and where the element is in the picture, in CSS pixels.
A state that could not be held, because its element is no longer on the page, is said plainly (`NOT held`). Look at
the picture before you change anything, and take another the same way after your change.

- A dev server is enough, because the page's own copy of the studio's code holds the state: a running one of this
  site, `--url http://localhost:<port>/`, or one started for the picture. The studio need not be open.
- A comment on a spot of the canvas gives a picture of that canvas page through the running studio, fitted, not at
  the zoom Tim had. It needs the studio running, and says so when it is not.
- Edit and live mode look the same in a picture (edit mode only changes what takes the pointer), and the picture is
  at the page's own size, whatever the canvas's zoom was. A comment with no recorded frame is taken at the widest of
  the site's screens up to 1440, with its element scrolled into the middle.

### 3. Say you are on it (optional, for a long change)

```bash
npx site-kit studio reply <id> "Taking this: the link only, lavender from the palette."
```

Your entries are by Claude (`--by` names someone else). Write in the language Tim wrote in.

### 4. Make the change in the prototype, not in the site's code

Everything asked for on the canvas is a prototype first: never edit the site's templates, styles, data,
`scale.json` or `colors.json` for a comment. Tim makes the prototype real later, when he chooses.

- **A style of this one element** (the board's scope: only that element changes):

  ```bash
  npx site-kit studio style <page> '<selector>' 'color=var(--c-lavender)'
  ```

  A change in one state only (the comment says «on hover», or its `held:` line names a state): add `--state hover`
  (or end the selector in `:hover`); the op then shows only in that state, and while a frame holds it.

  Use the comment's page and its CSS path (or a tighter selector for the same element). The selector only finds the
  element once: the op keeps its anchor (where its markup is written and the data item it comes from, e.g.
  `slug=keniya-nayvasha-pb`), so the change follows that card when a filter or a new item moves it; the CSS path it
  prints is only the last fallback. Quote every `prop=value`
  (the shell reads the parentheses of `var(…)` otherwise). Prefer the site's tokens (`var(--c-…)`, `var(--type-…)`,
  its space roles; the adapter's colours and scale files list them); a value off the palette or the ladder is allowed
  and is marked off-system. It goes through the running dev server (`--url http://localhost:<port>/` for one on
  another port; with none, it starts one), the open studio shows it at once, and it prints the op's id:
  `kept o-mxnq2pq8a8e1 style/element …`. Keep that id for your answer; `npx site-kit studio proto` lists them all, and
  `npx site-kit studio proto remove <o-id>` takes one back.
- **Which scope.** «The name on the card» may mean this card or every card. Take the comment's element as the scope
  when the words point at it («this one», a pin on one item); when they name a kind of element, say in your answer
  which you did and offer the other. The scopes: one element (as above); `--all` every element made by the same line
  of the template (every card's name, on that page); `--component` the component's rule, everywhere (`--at
  '@media (--name)'` for a rule written inside an at-rule). Every card on every page is a shared change: ask first
  (the drafts guide, «Shared changes wait»).
- **Colours by ground.** A colour that passes on one ground fails on another: the site's colours file says which
  pairs must pass (qq: `design/colors.json` `pairs`, and its CLAUDE.md on grounds). Check the element's ground
  (`data-ground` / `data-tone` above it) and pick the token cleared for it (qq: `--c-lavender` on dark grounds,
  `--c-lavender-ink` on light ones). The studio's Tokens page shows the pairs; `style` does not warn.
- **Anything bigger** (new markup, a section, several elements, a new page) is a draft or an option, shown on the
  board next to the original:

  ```bash
  npx site-kit studio draft <page>                    # a changed copy of a page
  npx site-kit studio option <page> [section] [name]  # an option of a page or a section, beside the original
  npx site-kit studio page <path> [title]             # a new page
  ```

  Then edit the files the draft keeps in `design/studio/drafts/<id>/` (the drafts guide).

### 5. Check it with `shoot`

```bash
npx site-kit studio shoot --page <page> --selector '<selector>' --out .site-kit/studio/shots/<id> [--url http://localhost:<port>/]
```

It renders the element in every frame of the board (cropped to the element: shoot its parent too, e.g. the whole
card, to see it in context, before and after), as the studio shows it with the prototype, and prints its font
size and box per frame; look at `sheet.png`. If the comment has a request folder, compare with its `shots/`. (Without
a running dev server, `shoot` starts one; pass `--url http://localhost:<port>/` for one on another port.) If the change
is not right, change the op again before you answer. It shoots the board's pages only (`shoot <board>` names
another board of `design/boards/`): if the comment's page is not on the board, use a board that holds it.

### 6. Answer in the thread, then mark it done

```bash
npx site-kit studio reply <id> "Made the link lavender (--c-lavender), only this one; checked at all 9 screens." --ops o-1a2b
npx site-kit studio done <id>
```

Say what you changed, in Tim's words, and what you checked; `--ops` links the prototype ops you made, so the studio
can show them and «make it real» can find them. `done <id> "<text>"` answers and closes in one step.

- `npx site-kit studio resolve <id> ["<why>"]` — settled without a change (answered a question, or not needed).
- If you need Tim to decide something, ask in the thread with `reply` and leave the comment open.
- Made the change and also asked for an opinion («подходит?»)? Make it, give your opinion in the answer, and mark it
  `done`: his answer opens it again.
- If Tim answers a closed comment, it opens again: look for open comments, not only new ones.

### Leaving a comment yourself

```bash
npx site-kit studio comment <page> "<text>" [--selector '<css>'] [--claude]
```

For example, a question for Tim on the element it is about: `npx site-kit studio comment catalog/ "Two prices here:
which one stays?" --selector '.card__price'`. It appears on the canvas, pinned to that element.
