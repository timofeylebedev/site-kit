# 07 · ⌥ distances: one named by a token, one off the system

Kit: r3-panels at 7b7de05. Site: qq at ac5503f (worktree with this kit linked as node_modules/site-kit), studio on its own dev server (port 5322). Page: Home (`/`), frame 1440 × 900. The studio window is 1440 × 900 at deviceScaleFactor 2 (pictures 2880 × 1800).

An element of «Рекомендуем» is selected and the pointer, with ⌥ held (a real pointer and key, not a call), goes over another; the studio draws the distances between them and names each by the scale's token when it is one, or marks it «off».

- `1-between-cards-grid-gap.png`: the first card selected, ⌥ over the next card: the gap is labelled `grid/gap · 23.6`, a token of design/scale.json at this width.
- `2-title-in-picture-named-and-off.png`: the card's title selected, ⌥ over the card's picture: `card/pad · 19.7` (above and to the left) and `control/h · 55.7` (to the right) are tokens; `494 · off`, from the title down to the picture's bottom, is off the system (drawn in the off colour).
