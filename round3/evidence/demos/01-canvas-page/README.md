# 01 · A canvas page of one's own: frames dragged, resized by an edge, a preset, 400 %

Kit: the lead branch after b1ba719, with the two fixes this demo found (below). Site: a scratch qq checkout at
bf1ff67 with this kit linked as `node_modules/site-kit`, its studio on port 5460. Driven with Playwright through the
studio's own UI with the real mouse and keyboard (`../scripts-01-03/demos.mjs`, written by the canvas builder, run and
completed by the lead); window 1600 × 1000 at deviceScaleFactor 2. The sentences below are the script's own
measurements (`../scripts-01-03/notes-N.txt`). Everything was undone at the end: the prototype back to 0 ops, «Tim's page» removed,
`design/studio/` holding nothing of the demo, `git status` clean (`../scripts-01-03/run.txt`).

## Measured

- A canvas page of its own, «Tim's page» (p-demomine), in the Pages tab; three frames of the home page on it: 320 × 568, 390 × 844, 1440 × 900.
- Each frame dragged by its name with the real mouse: Home 320 from (0, 0) to (100, 650); Home 390 from (420, 0) to (720, 350); Home 1440 from (910, 0) to (760, 550).
- The 320 frame dragged by its right edge (zoom 0.5): its page laid out at every step, width 320 → 460 → 600 → 740 → 880 → 1020 → 1160 → 1300 → 1440 px, the hero title 48 → 63 px, the size under it «1440 × 568»; kept at 1440 × 568.
- A preset applied to the 390 frame from the frame's properties: 768 × 1024 (preset «768x1024»).
- 400 %: the real Ctrl+wheel onto the heading «−10% на весь кофе» of the 1440 frame (the page scrolled to 0) until the zoom was 400 %; 1.5 s later the world had class moving false, will-change auto; frames in view: f-demo320 live, f-demo390 live, f-demo1440 live.

Pictures: `01-own-page-three-frames.png` (the page in the Pages tab, three home frames), `02-frames-dragged.png`,
`03-resizing-half-way.png` and `04-resized-to-1440.png` (the 320 frame dragged by its right edge to 1440, its page
laid out at every step), `05-preset-list.png` and `06-preset-applied.png`, `07-400-percent-canvas.png` and the crop
`08-crop-canvas-400.png` (the promo's heading at 400 %: the type is drawn by Chromium at that size, not a scaled
picture).

The script also took Chromium's own drawing at deviceScaleFactor 8 to compare sharpness (`09-crop-chromium-8x.png`),
but that reference landed on another part of the page (the hero's video), so its number is not evidence and is not
quoted. The measured sharpness evidence is `../../sharpness/`.
