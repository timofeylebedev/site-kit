# 02 · A catalog card copied out of its frame, resized loose, dragged back into a page, undone

Kit: the lead branch after b1ba719, with the two fixes this demo found (below). Site: a scratch qq checkout at
bf1ff67 with this kit linked as `node_modules/site-kit`, its studio on port 5460. Driven with Playwright through the
studio's own UI with the real mouse and keyboard (`../scripts-01-03/demos.mjs`, written by the canvas builder, run and
completed by the lead); window 1600 × 1000 at deviceScaleFactor 2. The sentences below are the script's own
measurements (`../scripts-01-03/notes-N.txt`). Everything was undone at the end: the prototype back to 0 ops, «Tim's page» removed,
`design/studio/` holding nothing of the demo, `git status` clean (`../scripts-01-03/run.txt`).

## Measured

- Selected in the 1440 frame with the real mouse and Esc up to the card: article.card.card--third.card--light; copied out with ⌥⌘C (Control+Alt+C here). The loose object e-mxp86rlq01f7828bcc records vw 1440, vh 900; its page is laid out 1440 × 900 (innerWidth 1440) and clipped to the card's box 433 × 663.
- The card in its frame: 433 × 662.4 px, title 23.7857px, padding 0px; loose: 662.4 px tall, title 23.7857px, padding 0px (the script measured the shell's outer copy, 1440 wide, for the width: the card itself is the object's 433, as picture 03 shows).
- Resized loose by its right edge (real mouse): the object 433 × 663 → 593 × 663; the card inside, laid out by qq's CSS at the object's width, 593 × 862.4 px, title 23.7857px.
- Dragged by its name into the 1440 frame, dropped under «−10% на весь кофе» (the insertion line in picture 05): the canvas object is gone, the prototype got 1 op (a structure insert), the frame's page holds 6 → 7 cards.
- Undone with ⌘Z (Control+Z here) 4 times: the prototype back to 0 ops (0 before the card), no loose element left on the page (objects 3, 4 with the loose card), the frame's page 6 cards again.

Pictures: `01-card-selected-in-frame.png`, `02-loose-card-beside-its-frame.png`, `03-card-and-its-loose-copy-close.png`
(the card in its frame and its loose copy, the same 433 × 663), `04-loose-card-resized.png`,
`05-dragging-into-the-frame-insertion-line.png`, `06-card-back-in-the-home-page.png`, `07-all-undone.png`.

Found by this demo and fixed: a loose element resized by its edge kept its page's width and was only cut differently.
It now lays out again at the object's width by its own CSS, as an element resized in Figma does (the card above:
433 → 593 px wide, and 662 → 862 px tall, because the pack picture grows with it). The test is
`test/studio-loose.browser.test.mjs` «resized on the canvas…», and it fails without the fix. CONTRACTS §15 has the rule.

Seen, not fixed: in picture 06, the Design tab names the inserted copy's data item as the card it sits beside
(«item braziliya-santa-mariya»), not the coffee it was copied from. That line reads the item by its place among the
cards. It is listed as a known limit in the report.
