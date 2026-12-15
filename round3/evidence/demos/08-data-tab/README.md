# 08 · The Data tab: selection both ways, a cell edited, the card follows

Kit: r3-panels at 42f3b5c. Site: qq at ac5503f (worktree with this kit linked as node_modules/site-kit), studio on its own dev server (port 5322). Page: Home (`/`), frame 1440 × 900; the table is qq's products (src/data/products.json). The studio window is 1440 × 900 at deviceScaleFactor 2 (pictures 2880 × 1800).

- `1-card-selects-row.png`: a card (Q-Optimistic) selected in the frame marks its row (row 1, q-optimistic) in the Data tab.
- `2-row-selects-card.png`: a click on row 3 (braziliya-santa-mariya) selects that coffee's card in the 1440 frame, the one being looked at.
- `3-cell-edited-card-follows.png`: its name cell edited to «Бразилия Санта Мария (новое имя)»; the card in the frame shows the new name at once.

The data edit was a prototype op and was removed after the picture; qq's data files were never written. Before 42f3b5c a row with nothing selected chose its card in the first frame holding it (the 320 one), not the frame in view.
