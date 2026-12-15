# The canvas, for an agent

The studio is a canvas of pages, like a Figma file. Each page of the site has a canvas page of its own, with a frame
of the live page at each screen size. The person adds pages of their own and draws on them. You can too: a note, a
diagram of boxes and arrows, a frame of a page at a size, a picture, or a whole page of your own (HTML, SVG, a chart),
to explain or to show. All of it is **beside** the site, never in it.

## What is yours, and what it can never do

- Everything on the canvas lives in `design/studio/canvas/` (one JSON file per page and per object), which git never
  tracks. Nothing there reaches the build, the site's code or a pull request.
- What you add is marked `by: "Claude"`. The person's ⌘Z never undoes your steps (they undo their own); they can
  select and delete what you made like anything else.
- A **free object** (your own page) runs in a sandboxed frame with no network: scripts and styles inline or from the
  site's own origin, pictures and fonts as `data:` URLs or from the site, no `fetch`, no forms, no other hosts. Make
  it self-contained.
- Do not write the site's templates, styles, data or tokens to explain something. Draw it here.

## The commands

Run them in the site's folder. With the site's dev server running (the person's `npm run studio`), they go through it
and the open canvas shows each change at once; without it, they write the folder and the canvas picks it up when it
starts. They find a running studio of this site by themselves (the address it recorded, or ports 5173–5182); on another port, name it with
`--url http://localhost:<port>/` (on every command, or once as `SITE_KIT_STUDIO_URL`). `canvas pages` ends with which
it used: «(through the studio at …)» or «(no dev server … read from …)». `npx site-kit studio canvas --help` lists
every option.

```sh
npx site-kit studio canvas pages                                   # the pages: site-catalog /catalog/, … (a site page with its path, for `frame`) and the person's own
npx site-kit studio canvas ls site-catalog                         # what is on one: id, type, x, y, w, h, name
npx site-kit studio canvas ls site-catalog --json                  # the same, every field
```

Every command that makes something prints the new id on its last line (`set` prints `<id>: <fields>`, `rm`
`removed <id>`, `shot` the picture's file). Use the id for the next step:

```sh
P=$(npx site-kit studio canvas page new "Claude: the catalog menu")   # a page of your own for a piece of work
A=$(npx site-kit studio canvas add $P note --text "Catalog" --w 200 --h 100)
B=$(npx site-kit studio canvas add $P note --text "Coffee page" --w 200 --h 100 --near $A --side right --gap 140)
npx site-kit studio canvas arrow $P --from $A --to $B --label "a card opens"
npx site-kit studio canvas note $P "Why the menu moves: …" --near $A --side below
npx site-kit studio canvas frame $P catalog/ --preset 390x844 --near $B   # the live page, on your page
npx site-kit studio canvas add $P free --html diagram.html --name "Flow" --w 800 --h 500
npx site-kit studio canvas add $P image --src shot.png             # a picture (copied into the canvas's assets)
npx site-kit studio canvas set $A fill=#b190ec w=240               # change fields (a value that reads as JSON is JSON)
npx site-kit studio canvas rm $B                                   # an arrow tied to it lets go
npx site-kit studio canvas shot $P                                 # a picture of the page: look at it before you say it is done
```

Types for `add`: `note` (`--text`, `--color` for its paper; it shows its text: the box of a diagram), `text` (`--text`,
`--size`, `--color`), `rect`, `ellipse`, `polygon`, `star` (`--fill`, `--stroke`, `--sides`; a shape's `--name` is
its layer name, as in Figma, and is not drawn: to label a box, use a note, or a text on it), `section` (a region; give objects `--parent <section id>`), `image` and `video` (`--src` a file
or a path of the site), `free` (`--html <file>`, or `--html -` to read it from stdin), `element` (`--html`, `--page`:
markup drawn by that page's CSS, as a loose element). Every type takes `--w --h`. A line break in `--text` is a real
newline (`--text $'Catalog\ncatalog/'` in bash). Fields for `set`: an arrow's `label`, `stroke`, `strokeWidth`,
`head` (end, both, none), `from` / `to`; a note's `text`, `color`; any object's `x y w h name hidden`; `canvas ls
<page> --json` shows every field an object has.

**Sizes and colours.** Defaults: a note 240 × 160 on yellow paper, a text 360 × 40 at 24px, a rect 200 × 120,
`--gap` 80 beside `--near` (40 by a comment's pin). The canvas's ground is dark (#161718): text and arrows are
#e8e8ea by default, as the person's own tools draw them, and a colour you choose must read on that ground. An arrow's
label is small mono type on the ground at the arrow's middle: keep it to a few words, and leave the boxes room for it,
about 8 px a letter plus 60 (`--gap` 160 for a 12-letter label). A note does not grow to its text: give it `--w` and
`--h` for what it says (about 8 px a letter at 24 px type), and larger when the person reads the canvas zoomed out
(`comments <id>` names their zoom: at 8 % a 640-wide note is 51 px on their screen). Pictures (`canvas shot`,
`shoot --full`) can show a photo or a video not loaded yet: judge the page from the site's data and templates, not from
an empty block in a picture.

**Look at what you made.** `npx site-kit studio canvas shot <page>` writes a picture of the page as the studio draws
it, fitted, without the panels, at twice the window's size (`--out <file.png>`, `--w --h` for the window, default
1600 × 1000, `--dpr`; it needs the studio running). A long row fitted into 1600 gets small: give a wider window
(`--w 2400 --h 800`). Open the picture and check it reads before you tell the person it is there.

## Where things go

- A new object never covers another. `--near <id> --side right|below|left|above` puts it beside that object and,
  if something is in the way, further along that side. Without `--near` it goes under everything on the page.
  `--x --y` place it exactly.
- `--comment <id>` (on `add`, `note`, `frame`): the object answers that comment. It says so, and on the canvas it sits
  beside the comment's pin.
- Work for one request on a page of its own (`page new`) keeps the person's pages clean; a short answer next to what
  it is about can go on that page (a note `--near` the frame).
- The default frames of a site page have fixed ids: `site-<page>--<w>x<h>` (`site-catalog--390x844`, `site-home--1440x900`).

## A diagram

For a few boxes and arrows, the commands above are enough: notes for the boxes (they show their text), then
`arrow --from --to --label`, then `shot` to see it. Arrows follow their boxes when the person moves them.

For anything richer (a flow with many steps, a chart, a map of the site), write one self-contained HTML file and add
it as a free object:

```html
<!doctype html><meta charset="utf-8">
<style>body { margin: 0; font: 14px/1.4 system-ui, sans-serif }</style>
<svg viewBox="0 0 800 500" width="800" height="500"> … </svg>
```

Size the object to the drawing (`--w 800 --h 500`). Check how it looks before you say it is there: `canvas shot` of
its page, or `<the studio>/__studio/api/canvas/free/<id>` alone in a headless browser (the same page the canvas shows,
under the same rules).

## What the person's drawing becomes

The person draws too, and where it lands decides what it is: drawn inside a frame it becomes a real element of that
page (a prototype op, `drafts.md` and `real.md` apply); drawn on the empty canvas it is a canvas object; pen, pencil,
lines and arrows are always canvas objects. Their canvas objects are notes to you, not code to write: when a comment
points at one, read it with `canvas ls <page> --json`.

## Undo and history

The person's ⌘Z and ⇧⌘Z step through their own changes. The whole folder is also snapshotted in git's private ref
`refs/studio/work`: `npx site-kit studio history` lists the snapshots, `npx site-kit studio restore <n>` puts one back
(the state before is kept first). Never edit `design/studio/` by hand while the dev server runs: use the commands.
