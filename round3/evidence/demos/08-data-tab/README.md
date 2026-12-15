# 08 · The Data tab: selection both ways, a cell edited, the card follows

Kit: r3-panels at 42f3b5c. Site: qq at ac5503f (worktree with this kit linked as node_modules/site-kit), studio on its own dev server (port 5322). Page: Home (`/`), frame 1440 × 900; the table is qq's products (src/data/products.json). The studio window is 1440 × 900 at deviceScaleFactor 2 (pictures 2880 × 1800).

- `1-card-selects-row.png`: a card (Q-Optimistic) selected in the frame marks its row (row 1, q-optimistic) in the Data tab.
- `2-row-selects-card.png`: a click on row 3 (braziliya-santa-mariya) selects that coffee's card in the 1440 frame, the one being looked at.
- `3-cell-edited-card-follows.png`: its name cell edited to «Бразилия Санта Мария (новое имя)»; the card in the frame shows the new name at once.

The data edit was a prototype op and was removed after the picture; qq's data files were never written. Before 42f3b5c a row with nothing selected chose its card in the first frame holding it (the 320 one), not the frame in view.

## The rest of demo 8: every page, then «Make it real» (lead, after the independent review)

The review found the first run short of the brief: one page, and nothing made real. `demo8-real.mjs` does the rest, on
a scratch checkout of qq's round-3 branch (bf1ff67) with the lead kit linked (08127f4 and later), its studio on port
5460, the studio window 1600 × 1000 at 2×. Pictures in `make-real/`.

- A canvas page of three frames at 1440 × 900: the home page, the catalog and Q-Optimistic's own page
  (`1-three-pages-before.png`).
- In the Data tab (`products.json › products`, source `data/products.csv` via `build/data.mjs`), row 1's name changed
  to «Q-Optimistic (новое имя)». Every frame showed it **83 ms** after Enter, read from each frame's text: the home's
  two cards, the catalog's two cards, and the coffee's own page (its heading and the line under it)
  (`2-name-changed-every-page.png`; `6-close-…`, `8-close-…` closer).
- **The first run of this found a bug.** Only the coffee's own page followed. qq's typesetter writes «Q-⁠Optimistic»
  with an invisible word joiner on the cards, so the text did not match letter for letter. Fixed in 08127f4, with
  `test/studio-data-typeset.browser.test.mjs`, which fails without the fix.
- «Make it real» (`3-make-it-real-dialog.png`): the studio wrote it in **127 ms** (`4-made-real.png`). `git diff` in
  the checkout (`git-diff.txt`): `data/products.csv`, that one cell of row 2; qq's own generators then rewrote
  `docs/next-output.md`, `docs/notion-fixes.md` and `docs/taste-output.md`, which quote the name.
- Not followed while it was a prototype: the heading «Q-Optimistic — впечатления» on the coffee's page. It is a
  sentence holding the name, outside the coffee's item element, and only a whole text is replaced outside an item.
- Undone: the canvas page removed through the studio, `git checkout -- data docs` in the checkout, no op left in the
  prototype, `git status` clean.
