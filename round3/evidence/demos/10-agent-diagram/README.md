# Demo 10: an agent draws a diagram (comment 48)

A fresh agent got only the task and where the guide is: «on the studio's canvas, make a page «Как заказать кофе» and
draw how a visitor orders coffee on this site … read `node_modules/site-kit/studio/guide/README.md` (its section
«Start here») and the guide files it points you to. Use only what the guide tells you to use.» It knew nothing else
of the studio. qq's studio was running on port 5391.

**Run 1, the guide as it was (kit 50ea850)** — `run1-before-fixes.png`, the studio as Tim would see the page. The agent
made the page and 16 objects in about 7 minutes (40 steps), but had to read the kit's source and write its own
Playwright script, and it found real faults:

- a rectangle's `--name` is not drawn (a layer name, as in Figma), yet the guide's example built a diagram from rects;
- the command drew text and arrows in #111111 on the dark canvas (the UI's own tools draw #e8e8ea);
- an arrow's label let the line show through its word spaces (a 6px halo; a mono space is 7.2px);
- there was no way to see a canvas page, and several options were named only by `--help`.

Fixed in 2494be8: `site-kit studio canvas shot <page>` (a picture of the page as the studio draws it, fitted, without
panels; `GET canvas/shot`; test `studio-canvas-shot.browser.test.mjs`), #e8e8ea defaults, an 18px halo, and the guide
rewritten where it misled (notes for boxes, sizes and colours, the port, what each command prints).

**Run 2, the fixed guide (kit 2494be8)** — `run2.png`, the agent's own `canvas shot`. A second fresh agent, the same
brief: 7 steps, 6 labelled arrows and 2 notes on one row, in about 2 minutes (18 steps), reading no source and
checking its picture before reporting. Its notes on the guide (the port wording in README.md, how to break a line, an
arrow's fields, how much room a label needs, the shot's scale, the site pages' paths) were fixed after it, in the
same commit as this file.

Both pages were removed afterwards (`canvas page remove`); qq's `design/studio` held nothing of them.
