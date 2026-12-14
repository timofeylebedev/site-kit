## Comments on the canvas

Tim leaves comments on the studio's board: pinned to an element (or a spot) of a page, with a thread. A comment
marked **for Claude** is a task for you. Each one is a file, `design/comments/<id>.json` (the adapter's
`studio.comments`), and you read and write them only with these commands, run in the site's folder. They work with or
without a dev server; when the studio is open, every answer and status you write shows on the board at once.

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

  Use the comment's page and its CSS path (or a tighter selector for the same element). Quote every `prop=value`
  (the shell reads the parentheses of `var(…)` otherwise). Prefer the site's tokens (`var(--c-…)`, `var(--type-…)`,
  its space roles; the adapter's colours and scale files list them); a value off the palette or the ladder is allowed
  and is marked off-system. It goes through the running dev server (`--url http://localhost:<port>/` for one on
  another port; with none, it starts one), the open studio shows it at once, and it prints the op's id:
  `kept o-mxnq2pq8a8e1 style/element …`. Keep that id for your answer; `npx site-kit studio proto` lists them all, and
  `npx site-kit studio proto remove <o-id>` takes one back.
- **Anything bigger** (new markup, a section, several elements, a new page) is a draft or an option, shown on the
  board next to the original:

  ```bash
  npx site-kit studio draft <page>                    # a changed copy of a page
  npx site-kit studio option <page> [section] [name]  # an option of a page or a section, beside the original
  npx site-kit studio page <path> [title]             # a new page
  ```

  Then edit the files the draft keeps in `design/prototype/drafts/<id>/` (the drafts guide).

### 5. Check it with `shoot`

```bash
npx site-kit studio shoot --selector '<selector>' --out .site-kit/studio/shots/<id>
```

It renders the element in every frame of the board, as the studio shows it with the prototype, and prints its font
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
- If Tim answers a closed comment, it opens again: look for open comments, not only new ones.

### Leaving a comment yourself

```bash
npx site-kit studio comment <page> "<text>" [--selector '<css>'] [--claude]
```

For example, a question for Tim on the element it is about: `npx site-kit studio comment catalog/ "Two prices here:
which one stays?" --selector '.card__price'`. It appears on the board, pinned to that element.
