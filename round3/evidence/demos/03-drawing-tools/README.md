# 03 · The floating bar: shapes on the canvas stay canvas objects; drawn in a frame they become elements

Kit: the lead branch after b1ba719, with the two fixes this demo found (below). Site: a scratch qq checkout at
bf1ff67 with this kit linked as `node_modules/site-kit`, its studio on port 5460. Driven with Playwright through the
studio's own UI with the real mouse and keyboard (`../scripts-01-03/demos.mjs`, written by the canvas builder, run and
completed by the lead); window 1600 × 1000 at deviceScaleFactor 2. The sentences below are the script's own
measurements (`../scripts-01-03/notes-N.txt`). Everything was undone at the end: the prototype back to 0 ops, «Tim's page» removed,
`design/studio/` holding nothing of the demo, `git status` clean (`../scripts-01-03/run.txt`).

## Measured

- On the empty canvas, each with its key and the real mouse: R a rectangle, ⇧P a pencil line, P a pen path (two corners, a curve, closed on its first point), ⇧L an arrow from the rectangle, T a text typed in. They are canvas objects of the page: rect o-mxp8752l02ed9ad5c5; path (pencil) o-mxp875f203daff22c3; path (pen) o-mxp875iw04be1acf2f; arrow o-mxp875nv0594b8b338; text t-mxp875r406a1af0ee3.
- In the 1440 frame the same R and drag made an element of the page, not a canvas object (rectangles on the canvas before 1, after 1): the prototype got 2 ops (insert and style); the new div (180 × 90, rgb(217, 217, 217)) is selected (picture 02 shows it in the Layers tab).
- In the frame, T and a drag then typing made a text element of the page (<p>, Apercu 15.9286px), not a canvas object (texts on the canvas before 1, after 1); the prototype got 2 ops.

Pictures: `01-rect-pencil-pen-arrow-text.png` (on the empty canvas), `02-rect-in-frame-is-an-element-layers.png` (a
rectangle drawn in the 1440 frame, now a `div` of the page, selected), `03-text-in-frame-is-an-element.png`.

Found by this demo and fixed: a text drawn with T inside a frame was inserted as a «Text» paragraph that could not be
typed into, and the letters typed went to the studio's shortcuts (an L switched to Live). It is now typed into at once,
as in Figma; Enter, Esc or a click elsewhere ends it, and the words are a text op of the new element. The test is in
`test/studio-canvas-r3.browser.test.mjs` «the floating bar…», and it fails without the fix. CONTRACTS §13 has the rule.
