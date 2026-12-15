# 04 · A held hover state, an edit in it, what differs, reset

Kit: r3-panels at 3a2b3e0. Site: qq at ac5503f (worktree with this kit linked as node_modules/site-kit), studio on its own dev server (port 5322). Page: Home (`/`), its frame 1440 × 900 on the canvas. The studio window is 1440 × 900 at deviceScaleFactor 2 (pictures 2880 × 1800).

A qq card (the first card of «Рекомендуем», Q-Optimistic, `card --third --light`) is selected. Its Hover state is held from the Design tab's state menu, the fill is set to lavender in that state, and «Reset all» brings it back.

- `1-hover-held.png`: Hover held on the card; the state row is marked held and the card is drawn hovered in the frame.
- `2-edit-in-hover.png`: the fill set to lavender while Hover is held; the prototype counts one op («card: fill → lavender (hover)»).
- `3-what-differs.png`: the component section lists what differs from the main component: `background-color hover lavender`, with its own reset arrow and «Reset all». Above it, the set of the main component (its kinds as on the page, «4 more kinds in the Components view»).
- `4-reset-to-component.png`: after «Reset all» the list is gone and the section says the element is the same as the component; the op is removed.

Before these pictures the qq card offered no Hover: its hover is written `.card:hover .x` (for its insides). Fixed in 096b3e2 (a state written on a block for its insides is the block's state).
