# 09 · A comment for Claude, answered by an agent from the command line

Kit: r3-panels at 0ed5ae9. Site: qq at ac5503f (worktree with this kit linked as node_modules/site-kit), studio on its own dev server (port 5322). Page: Home (`/`), frame 1440 × 900. The studio window is 1440 × 900 at deviceScaleFactor 2 (pictures 2880 × 1800).

Tim's comment was written in the studio (key «c», a click on the first card of «Рекомендуем», «For Claude» ticked): «Откуда берётся название кофе на карточке? Хочу поменять его.» The answer was given as an agent gives it, through the guide's command line in the qq worktree, not the UI:

    npx site-kit studio comments --open --claude --url http://localhost:5322/
    npx site-kit studio comments <id> --url http://localhost:5322/
    npx site-kit studio reply <id> "Название — колонка «Название» в data/products.csv …" --url http://localhost:5322/

- `1-tim-writes-for-claude.png`: the composer on the card with «For Claude» ticked.
- `2-claude-answer-beside-pin.png`: after the reply, the studio (opened again, the comments read from the server) shows Claude's answer beside the pin; the Comments tab counts it under «For Claude», «1 reply, last by Claude». The pin sits on the card's picture: a click on the title picks the picture under it.
- `3-thread-opened.png`: the thread opened: Tim's question and Claude's answer (where the name comes from: data/products.csv → build/data.mjs → src/data/products.json → card() in src/templates/components.mjs; the Data tab can try a new name; the slug and address follow the name; which name to put).

The comment was deleted after the pictures.

## Again, with a fresh agent that read only the guide (`fresh/`)

Kit: the lead branch at bf00585, linked into a scratch qq checkout at bf1ff67 (`/home/user/wt/qq-demo`), whose
studio ran on port 5460. Tim's two comments were made in the studio the way he makes them (`fresh/make-comments.mjs`):

- on the promo's «В каталог» button in the home page's 1440 frame, **held in hover** (Design → State → Hover), «В
  наведении эта кнопка слишком тёмная: сделай её фон на шаг светлее, только в состоянии hover.» (pictures 1, 2);
- on an empty spot of the canvas above the frames, «Здесь, над страницами, положи короткую записку: какие три вещи на
  главной ты бы поменял первыми.» (picture 3).

Neither was ticked «For Claude». A new agent was then told only that Tim had left comments, and to read
`node_modules/site-kit/studio/guide/README.md` and answer them. It saw nothing else from this session. In 7.5
minutes and 48 tool calls it did this:

- **The hover.** It read what Tim saw (`comments <id>`: the frame, 54 % zoom, scroll 860, `held: hover`) and took
  his picture (`shoot --comment`). It found the palette has no colour between cloud (#f6f6f6, the hover) and paper
  (white, the rest), so «one step lighter» would erase the hover. It made an option of the promo block, «Наведение
  светлее», whose hover is half way between, #fbfbfb (off the palette, said so). It checked the rest state
  pixel-identical on all nine screens and measured the hover in a browser. It recorded with `need` that making it
  real needs Tim's choice (a new colour, or an off-palette value in the shared `.btn--light:hover`, also used by
  «Подобрать»), and asked in the thread. Picture 4 is the thread as Tim opens it: the button in its frame, the
  answer beside it.
- **The note.** It checked its three suggestions against `data/site.json` and `src/templates/home.mjs`, put a note on
  the canvas tied to the comment (`canvas note … --comment`), checked it with `canvas shot`, and corrected itself in
  a second reply (the promo date is Tim's placeholder, not an expired offer; only two of the hero's links repeat the
  navbar at 1440). Picture 5 is the thread, picture 6 the note above the frames.

`fresh/show-answers.mjs` took pictures 4–6. The site's code was not touched (`git status` clean in the checkout).

What the agent found unclear in the guide, and what was done about it (kit commit after bf00585):

| What it hit | Done |
|---|---|
| Step 1's `--claude` list was empty: the comments were not marked «For Claude» | step 1 now says to list `--open` too |
| `style` could not change a state only (`.x:hover` failed; no flag) | `style … --state hover`, or a selector ending in `:hover`; a test that fails without it (`studio-core.browser.test.mjs`) |
| `real.md` said to check a hover with `shoot --selector`, which cannot hold one | it now says `shoot --comment` |
| `shoot --page` ignored `SITE_KIT_STUDIO_URL` and started its own dev server | every lookup, `shoot` included, goes through `studioUrls()`, which reads it first |
| A note keeps its 240 × 160 and cuts long text; pictures show photos not yet loaded | `canvas.md` says how to size a note for the person's zoom, and not to judge from an empty block |
| Claude's reply card on the canvas is drawn by the pin and covers a note placed there (picture 6) | left: a known limit in the report |
| A draft's shots are named after the draft, so before/after don't pair by name; `reply` cannot link an option | left: known limits in the report |

Undone after the pictures: the two comments, the option, the note and the shots; `git status` in the checkout clean.
