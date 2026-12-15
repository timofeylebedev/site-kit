# Round 3: each of Tim's 51 comments, where it is done and what shows it

Paths are in site-kit unless they say qq. A test named here fails on the code before the change, unless it says
otherwise. «Demo N» is a recording on qq in `round3/evidence/demos/`, driven through the studio's own UI with
Playwright. The kit's unit tests (`npm test`) and browser tests (`test/*.browser.test.mjs`) all pass at the PR's last
commit; the counts are in the PR description.

## It starts, every time, and it's tested

**46. `npm run studio` always starts.** `studio/start.mjs` and `studio/bootstrap.mjs`; qq's `build/studio.mjs` is a
copy of the bootstrap, and the start says when the copy differs. Before anything else it does four things:

- It installs the kit the lock names when `node_modules` holds another. The old kit is set aside and put back if the
  install fails.
- It stops this site's leftover studio or dev servers and leaves other sites' servers alone. A port counts as taken
  on IPv4 or IPv6.
- It removes a Playwright lock left by a dead process, and stops an install that hangs.
- With Playwright 1.56 on Node 26, it installs the browser with Node 22, in the background.

It says what it did in one line each, and the frames work while the browser installs. Each of round 2's obstacles
is a test in `test/studio-start.test.mjs`, and each was recreated on a used copy of qq and started with the one
command: `round3/evidence/start/` (README there). The IPv6 half of the port test is skipped in the cloud, which
has no IPv6. On a Mac, Vite listens on `::1`, so that half is yours to see.

**43. The hover and click check.** `studio/hovercheck.mjs`, run as `site-kit studio hovercheck`. On every page at
every screen it does three things to every element:

- It hovers the element and checks the outline lands on it.
- It clicks the element and checks it is the one selected.
- It scrolls the page and checks the outline follows.

It also checks ⌘-click, Esc and a real mouse. It stays in the kit (`test/studio-hovercheck.browser.test.mjs`).

- Red on round 2, on the kit's test site: 169 failures. Of these, the stretched card link took 71 hovers and 71
  clicks (comment 32), and the outline stayed behind after a scroll 27 of 27 times (comment 31). The record is
  `round3/evidence/hovercheck-round2-fixture.json`.
- Red on qq's catalog at 390 × 844 with round 2's kit: 1,883 failures in one frame
  (`round3/evidence/hovercheck-round2-qq-catalog-390x844.json`).
- Green on all 21 qq pages at all nine screens, 189 frames, 0 failures (kit `085fa5e`, the canvas branch before its
  last merge): hover 50,364 of 50,364, click 50,364 of 50,364, the outline after a scroll 4,202 of 4,202, ⌘-click
  2,896 of 2,896, Esc 6,532 of 6,532, a real mouse 9,588 of 9,588. One line per page and screen:
  `round3/evidence/canvas/hovercheck-qq.txt`.
  Again on the final kit (`d805aeb`), on the home page, the catalog, a coffee and about at 390 × 844 and 1440 × 900:
  8 frames, 0 failures, hover and click 4,520 of 4,520 each (`round3/evidence/canvas/hovercheck-qq-d805aeb.txt`).

## Bugs

**31. The outline follows a scroll.** `studio/app/canvas/engine.js`: a scroll inside the page, the window's or a
box's, redraws the outline. Red and green: the hover check above. On qq, every page and screen passed the «outline
after a scroll» step.

**32. Elements under a stretched link can be hovered and selected.** `studio/app/pick.js`: in edit mode the picker
style removes `::before` and `::after` from hit testing. The card's stretched title link is one of these, so
everything under it is its own. Test: `test/studio-pick.browser.test.mjs`, «pick: every part of a card with a
stretched link is its own». Red and green as in 43; on qq's catalog at 390 × 844, 1,205 of 1,205 hovers are right
(`round3/evidence/canvas/hovercheck-qq-catalog-390x844.json`). The hover check now also lists, by name, every element
no pointer reaches and every one only ⌘-click reaches (`unreachable`, `underOnly`), and a test on the test site's
cards is red with round 2's picker (hover 30 of 54) and green now (`hovercheck-stretched-link-red-green.txt`).

Two consequences you might reverse:
- A plain click on a card's title now selects the element under the pointer (its picture, or on a Special card the
  row laid over the link), and ⌘-click reaches the link.
- An element lying wholly under a row that lets clicks through, at the same depth, has no pointer route in edit mode:
  129 such elements on qq's catalog at 390 × 844. They are reached from Layers, or with Esc from a child.

**34. ⌘-click selects the deepest element.** `studio/app/pick.js`; the same test as 32.

**18. Frames sharp at zoom.** `studio/app/canvas/engine.js`: the world is no longer kept on its own layer
(`will-change` is gone when still), and a frame shown as a picture goes live once it is large on screen. There are
tests in `test/studio-canvas-r3.browser.test.mjs` («sharpness (18)», two), and demo 1 shows 400 % with sharp type.
In the cloud, Chromium drew 100 % of its own sharpness in both rounds (`round3/evidence/sharpness/`). So the cloud
could not reproduce the blur you saw, and whether it is gone on your Mac is yours to see.

## The canvas

**17. Frames dragged freely, their properties in the right panel; pages are free canvases.** `studio/canvas/`
(the store, one JSON file per page and per object in `design/studio/canvas/`), `studio/app/canvas/`. Test: «a frame is
selected and dragged by its name…» (`studio-canvas-r3.browser.test.mjs`). Demo 1.

**33. A frame resized by its edge, sizes live; the nine screens as presets.** Test: «a frame resized by its edge lays
its page out at every step… presets». Demo 1: 320 → 1440 with the hero's title following, 48 → 63 px, and the
768 × 1024 preset applied.

**20. Canvas pages: every site page, reorder, rename, duplicate.** `studio/app/canvas/pages.js`. Test: «Pages: every
site page and one's own; add, rename, duplicate, reorder; the site's pages untouched». Demo 1 makes «Tim's page».

**36. Loose elements on the canvas, drawn by the site's CSS, back into a page.** `studio/app/applier-loose.js`,
`studio/app/canvas/loose.js`. Tests: `test/studio-loose.browser.test.mjs` and «an element copied out of its frame
sits loose…». Demo 2: a catalog card copied out at its 433 × 663 is resized loose, laying out again at 593 px.
It is then dragged back into the home page frame (6 → 7 cards) and undone. The resize was fixed this round: before,
a resized loose element kept its width and was only cut differently.

**15. Copy any element to another place.** The same code and tests as 36. ⌥⌘C copies it out of its frame. Paste and
duplicate are in the right-click menu (45).

**3. Comments anywhere.** `studio/app/comments.js`, `studio/comments.mjs`. Tests: «a click on the empty canvas: a spot
of the canvas page…», «a click on a frame's label…», «a comment on an empty spot of the canvas belongs to the open
page». Demo 9.

**49. The floating bar, every tool with its key.** `studio/app/canvas/tools.js`. Tests: «the floating bar has every
tool with its key…» and «the rest of the bar…». Demo 3 shows two things. Drawn on the empty canvas, a rectangle, a
pencil line, a pen path, an arrow and a text stay canvas objects. Drawn inside a frame, a rectangle and a text become
elements of the page. A text drawn in a frame is now typed into at once (fixed this round; before, it could not be
typed into and the letters went to the shortcuts).

**21. Back and forward inside a frame, straight arrows.** Test: «a frame has its own history: back and forward with
straight arrows».

**45. One right-click menu with every action.** `studio/app/canvas/menu.js`. Test: «right-click on an element: one
menu with every action and its key…».

**22. «Go to main component» in that menu.** The same test as 45, and «a click shows the main component; ⌥⌘M on a
selected instance does too». Demo 4.

**25. Shortcuts for edit and live.** ⌥1 edit, ⌥2 live. Test: «keys: ⌥2 live, ⌥1 edit…».

**42. One key hides every panel.** ⌘\. Tests: «keys: … ⌘\ hides every panel…» and «hiding the panels (⌘\) closes a
list open in them». Demo 12.

**30. The size label under a selection has a gap between it and the outline.** A frame's size sits under it, centred,
8 px below its outline; an element's size («184 × 53») does the same, centred under it with a gap of about 6 px, and
goes above the element only where the frame's foot leaves no room (`studio/app/app.css`, `studio/app/canvas/engine.js`).
In round 2 an element's size sat above it, 2 px from its outline. Test: «a frame is selected and dragged…» measures
both labels; with round 2's placement it fails (the element's label 36 px above its outline instead of under it). I
read the comment as asking for a gap, as in Figma; if you meant the opposite, it is one value in each of those files.

**4. No dots on the canvas.** Test: «it opens on the home page's canvas page: … no dots…».

## Panels, tabs, chrome

**1. Comments: a tab of the right panel.** Test: «the Comments panel is a tab of the right panel, shown when C is
pressed».

**2. Pages: a tab of the left panel.** Test: «it opens on the home page's canvas page: … Pages is a tab».

**12. Components and layers in a vertical split.** Test: «the components sit on top of the layers, in folders with All
(12, 14); the line between them is dragged».

**24. The Assets tab: icons and components, dragged onto the canvas.** `studio/app/assets.js`. Tests: «the Assets tab
(24)…», «a component dragged from the Assets tab: on the empty canvas a canvas object, inside a frame a real element»,
«an asset dragged from the panels…». Demo 5.

**47. The Data tab.** `studio/app/data.js`, `studio/data.mjs`. Tests: «a data op (47): every card with the item follows
at once…», `test/studio-data-r3.test.mjs`. There is also `test/studio-data-typeset.browser.test.mjs`, for a bug that
demo 8 found: qq's typesetter puts invisible word joiners into names, and the cards did not follow. Demo 8: a coffee's
name edited and followed on the home, catalog and coffee pages in 83 ms. «Make it real» then changed row 2 of qq's
`data/products.csv` in 127 ms, and everything was undone.

**19. Projects dropdown, with a way to add one.** `studio/projects.mjs`, `studio/app/projects.js`. Tests: «the project
menu (11, 19)…», `test/studio-projects.test.mjs`. Demo 11: a second site added, opened, and back.

**11. Every control custom.** `studio/app/controls.js`. Tests: «no native select or colour picker in the panels (11)…»,
«Inspect says where each value comes from (41)…; no native colour picker».

**5. No separators in the top bar.** Test: «it opens on the home page's canvas page: … separators…».

**26. No separators in the Design panel.** Test: «no native select … no separators in the Design tab (26)…».

**27. No frame row above the layers' search.** `studio/app/layers.js`. Test: «it opens on the home page's canvas page:
… no frame row above the layers' search» (added at the end of the round; it checks that round 2's row is not there).

**28. No board status text.** Test: «it opens on the home page's canvas page: … board status».

**29. No «Studio» logo.** The same test.

## Editing and inspecting

**6. A custom CSS property on any element.** Test: «a custom CSS property on the selected element (6)…».

**7. The element's HTML kind.** Test: «no native select … the element's kind (7)». The Design tab heads the element with
its kind and tag, for example «Article `<article>`».

**8. Gap shows only gap tokens.** Tests: «a gap offers only the gap roles (comment 8)…», «a flex container's gap lists
only the gap tokens (8)».

**9. Width and height show tokens.** Test: «width and height list the scale's tokens (9)…».

**10. ⌥ measurements.** Test: «⌥ measurements (10, 40)…». Demo 7.

**40. ⌥ distances as tokens, off-system ones marked.** The same test. Demo 7: `grid/gap · 23.6` between two cards, and
`494 · off` for a distance that is no token.

**41. Inspect says where each value comes from.** Test: «Inspect says where each value comes from (41)…».

**35. A state picked, held and edited.** `studio/app/applier-hold.js`. Test: «a held hover (35): the frame holds it, the
panel reads it, an edit lands in that state only». Demo 4. From the command line, too, since the end of the round:
`site-kit studio style … --state hover` (test in `studio-core.browser.test.mjs`).

**23. A component's states and variants in the right panel.** Test: «the component of the selection (23, 39)…».
Demo 4.

**39. What differs from the main component, with reset.** The same test, and demo 4: `background-color hover lavender`
listed, then «Reset all».

## Components

**13. All components on the canvas.** Tests: ««Sets on the canvas» puts the folder's sets as src:{set} frames on the
open page (13, 38)», «a component's set drawn by the site at a width…». Demo 5: 47 set frames.

**38. Each as a set of its real states and variants, at its widths.** The same tests. A set's frame is as tall as its
set; demo 5 was taken before this fix, and its card set was cut at 900 px. The test is in
`studio-panels-canvas-r3.browser.test.mjs`.

**14. Folders, one of them All.** Test: «the components sit on top of the layers, in folders with All…». Demo 5. On qq
every component is in one folder, «Components», because qq keeps all its component rules in one directory. The
folders come from the CSS files' directories.

## Tokens

**16. No side panels on the Tokens tab.** Test: «Tokens, round 3: the page alone (16)…».

**44. The chart and a strip of live frames that follow a drag.** The same test. Demo 6.

**50. Motion and effects (partly done).** `studio/app/tokens/`. Test: «Tokens, round 3: the rest of the system (51) and motion
(50)…». Demo 6 shows three things:

- `--ease-out` is changed as a curve, and a hover is played with it.
- The hero's entrance is replayed from `intro.json` with a changed stagger.
- The Effects section shows each place's fade curve with its gradient, the two opacities and the four focus rings.
  The rings are read from the stylesheets and cannot be edited there.

Not finished:

- The countdown's segment timings from `digits.json` are shown, but there is no live preview and no test.
- qq's intro and fade tuners in `design/` still exist. Their settings are in the studio, but the folders were not
  removed in this round.
- A long easing is cut off in its field.
- The ring swatches are thin.

**51. The rest of the system; hand-written values become tokens.** In the kit: the Tokens tab shows the range and the
height rule, the faces and weights, the steps (named through `@custom-media`), the conditions, the layers and the
shapes. In qq: its own PR (the tokens branch). There, 0 pixels and 0 computed values differ beyond noise on every
page at every screen, and the HTML is the same apart from the hashed CSS and main JS file names
(`round3/evidence/tokens/` and the qq PR). The conditions are shown, but they cannot be edited in the studio.

## Claude

**37. A comment remembers its frame, size, mode, scroll and state; the answer appears next to it.** `studio/comments.mjs`
(`context`), `site-kit studio comments <id>` (what was seen) and `site-kit studio shoot --comment <id>` (a picture of
exactly that). Tests: «a comment remembers what was seen, a held hover included…», «Claude's answer shows as a card
beside its pin…», `test/studio-comment-context.test.mjs`, `test/studio-comment-shot.browser.test.mjs`. Demo 9: a
fresh agent that had read only the guide opened both of Tim's comments, one on a button held in hover and one on the
empty canvas. It answered both, with an option of the block and a note on the canvas, and its answers show beside
the comments.

**48. Claude can create anything on the canvas.** `site-kit studio canvas …` (`studio/commands/canvas.mjs`), and a
free object that runs its own HTML in a sandbox. Tests: `test/studio-canvas-cli.test.mjs`, «Claude's free object is
isolated…», «an arrow's label…». Demo 10: a fresh agent drew a diagram of ordering coffee, 15 objects in 2 minutes,
with its own picture to check it.
