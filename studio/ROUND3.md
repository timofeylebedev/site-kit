# The studio, round 3: the working notes

Where round 3 stands, so a fresh session can pick it up from this file alone. The brief is Tim's «The studio, round 3:
from a board to a canvas» (51 comments, the round-2 limits, the start). Branch `claude/laughing-cerf-okg3nr` in both
site-kit and qq. Updated at every integration.

## Decisions so far

### Where the studio's own files live (the git question, and «never blocks git»)

Measured in a scratch repository (Dec 15):

- Round 2's obstacle reproduces exactly: a tracked `design/prototype/prototype.json` edited in the studio blocks
  `git pull` («Your local changes … would be overwritten by merge») and `git pull --rebase` («You have unstaged
  changes»).
- A file that is ignored **at a path no commit has ever tracked** survives `pull`, `pull --rebase` and a checkout of
  any branch, untouched.
- A file that is ignored at a path an **older commit tracks** (every qq commit before this round tracks
  `design/prototype/prototype.json`) is silently overwritten by a checkout of that commit and deleted on the way back.

So everything the studio writes as it works lives under **one root no commit has ever tracked, `design/studio/`**,
ignored by the site's `.gitignore`: `prototype.json`, `drafts/`, `comments/`, `canvas/`. Requests
(`design/requests/`) stay where they are: Claude commits each with its PR. Boards (`design/boards/`) stay tracked and
read-only for the studio (they seed the default canvas pages).

Versioned without touching the branch: on every change (debounced) the studio writes a commit of `design/studio/`
to the private ref `refs/studio/work` with git's plumbing and a temporary index (`GIT_INDEX_FILE`), so `git status`,
the index and every branch stay as they were (measured: 0 lines of status, the ref holds the files). `site-kit studio
history` lists those snapshots, `site-kit studio restore <n>` brings one back, and `git push origin refs/studio/work`
shares it if Tim wants.

The one step that no new code can take: Tim's Mac has `design/prototype/prototype.json` tracked and possibly edited.
Before he pulls the round-3 qq, the command block copies it to `design/studio/prototype.json` and restores the tracked
file; then the pull is clean (measured). The studio also migrates it on start when `design/studio/` has none.

### The canvas document

Per-object files in flat folders made before the dev server watches them (round 2 learned that Vite 8 never sees a
folder that appears later). Measured: a new or changed file under a watched folder is seen in 1–2 ms; 500 object files
are read in 2.7 ms.

```
design/studio/canvas/pages/<page id>.json      one canvas page: name, order, the site page it stands for (or none)
design/studio/canvas/objects/<object id>.json  one object: frame, section, element, shape, path, text, note, image, free…
design/studio/canvas/assets/                   images and videos placed on the canvas
```

The contract is `CONTRACTS.md` §9 onwards (written before anyone builds on it).

## Red evidence (round 2, unchanged, before any fix)

- `studio/hovercheck.mjs` (comment 43) on the kit's test site, round 2: 169 failures — the card's stretched link takes
  the hover and the click of everything under it (32: 71 hover, 71 click), and the outline after a scroll stays where it
  was 27 of 27 times (31). `round3/evidence/hovercheck-round2-fixture.json`.
- On qq's catalog at 390 × 844 with qq's round-2 kit (v0.2.1): 1,184 elements, hover right 304 of 1,205, click 279 of
  1,205, outline after a scroll 22 of 78; 1,883 failures, 850 of them the stretched card link, 51 an icon's `<use>`
  picked instead of its `<svg>`, 25 the select under the buy row's chevron. 114 s for that one frame (cloud).
  `round3/evidence/hovercheck-round2-qq-catalog-390x844.json`.

## Refused by the network (left as they are, as the brief says)

- `cdn.playwright.dev`, `playwright.download.prss.microsoft.com` (Playwright's browser downloads): the start's
  browser-install tests serve a real zip of the cloud's own Chromium from a local server (`PLAYWRIGHT_DOWNLOAD_HOST`),
  as round 2 did. The exact command that was refused: `npx playwright install chromium`.
- Node 26 is reachable (`npx -y node@26` → v26.15.0).

## Who does what

- Lead (branch `claude/laughing-cerf-okg3nr`): the canvas document, the contracts, the start (46), the picker (31, 32,
  34), the hover check (43), git safety, projects (19), the canvas CLI and the guide (48), loose elements' frame side
  (§15), toasts, integration.
- Canvas builder (local branch `r3-canvas`, worktree `/home/user/wt/sk-canvas`): the canvas and its tools, the top bar
  and menus, the picker wired, the hover check green on the fixture (0 failures, `round3/evidence/canvas/`).
- Panels builder (`r3-panels`, `/home/user/wt/sk-panels`): the panels, Layers, Assets, Data, Comments on the right,
  components, held states, the round-2 fixes of menus, checks, discard and requests.
- Tokens builder (`r3-tokens`, `/home/user/wt/sk-tokens`; qq `claude/laughing-cerf-okg3nr-tokens`): the Tokens page
  (16, 44, 50), comment 51's tokens PR, steps named through `@custom-media`.

## Done and verified (lead branch)

- Baseline before any change: `npm test` 213 pass / 11 skipped; the browser suite 275 pass / 2 skipped (56 s).
- The start on a used machine (46): both scenarios, every round-2 obstacle recreated, `round3/evidence/start/`
  (README there). Found on the way: `npm install` after a pull that moved the pin leaves the old kit's files and says
  «up to date» (the bootstrap removes `node_modules/site-kit` first); a test of the start stopped other Playwright
  installs on the machine (now only installs into its own browser folder count, f4609f3).
- Toasts go by themselves (65b763e; red on round 2's toasts, `test/studio-toast.browser.test.mjs`).
- The canvas CLI (§17, comment 48; `test/studio-canvas-cli.test.mjs`), projects (§20, comment 19;
  `test/studio-projects.test.mjs`), loose elements' frame side (§15; `test/studio-loose.browser.test.mjs`), the guide
  (`guide/canvas.md`, `guide/README.md` «Start here»).
- Loose elements keep the look of the frame they came from: the page loaded at the source frame's `vw` × `vh` (qq's
  sizes count the height too: at 1024 × 600 the column was 965 px, at 1024 × 800 952 px), the element held at its
  page's width in the shell's top left corner (7a06ff9); the canvas records vw/vh and clips (r3-canvas 74b6aa1; a
  `.btn` from a 1440 frame as tall loose as in its frame).
- Sharpness (18), `round3/evidence/sharpness/`: 100 % of Chromium's own drawing in both rounds, also on the stepped
  Retina path from the fitted board, moving and still: the cloud cannot reproduce Tim's pixelation. The likely cause,
  round 2's permanent `will-change`, is gone; tests that `.moving` always comes off (every way of zooming) and that a
  frame drawn as a picture goes live when large (r3-canvas tests 17, 18). On Tim's Mac: his to see.
- Integrated: r3-tokens c1bdcb4 (hooks done there: `isTokenFile` with `systemFiles(S)`, `tokensMedia` in the payload,
  the applier's `moveSteps()`; test «a step op moves the board's frames», red without the call) and r3-canvas d2c2989
  → 50ea850. `npm test` 249 pass / 0 fail / 16 skipped.
- qq pinned to 50ea850 (eb2ad3d); the build check `round3/evidence/builds/identical.sh` (four builds against main).

- Integrated r3-panels (00e00d9, then c7f8d99: demos 4, 5, 7, 8, 9, 12, the asset drop test, the fixes found through
  the demos) and r3-canvas (de841eb: the picker's retargeted ⌥ test, finite animations re-taken in the hover check).
  `npm test` 258 pass / 0 fail / 16 skipped; the panels and canvas browser files 35/35.
- The build check on 50ea850: all four builds identical to qq main (480 files), the studio session left 1 op, 2 canvas
  files and a comment, `git status` 0 (`round3/evidence/builds/result-50ea850.txt`).
- `site-kit studio canvas shot <page>` (a PNG of a canvas page through the running studio), `?canvas-page=` and
  `?bare` on the studio's address, `data-sk-ready` (2494be8; `test/studio-canvas-shot.browser.test.mjs`). Demo 10
  (an agent draws a diagram) twice: before the guide's fixes 16 objects in 7 minutes, after them 15 in 2 minutes with
  its own picture (`round3/evidence/demos/10-agent-diagram/`). Demo 11 (projects), `…/11-projects/`.
- Fixed after the panels builder's notes: hiding the panels closes a list open in them (eed62b8); a component set's
  frame hugs its set instead of cutting it at 900 px (72fedaa). Both with a test that fails without the fix.

- r3-tokens merged (27a007a, eb05c46): comment 51's evidence on qq's tokens branch (0 pixels and 0 values apart
  beyond noise at every page and screen; the HTML the same but for the hashed names; the audit's 64 problems the same
  as on main), demo 6, CONTRACTS §5 (a19196a).
- The independent review (16 findings) and its fixes, each with a test that fails without it: canvas ids checked and
  unique (e7437df), body limits, data files only, the free object sandboxed (a3c57dc), the migration once and
  snapshots per worktree (4966a7d), the start on IPv6 and a kit set aside during install (0b38b3f), the CLI's port
  range and CONTRACTS' shapes (24a5caf).
- Demo 8 found a real bug: a data edit did not follow into qq's cards because the typesetter puts word joiners into
  the text (08127f4, `test/studio-data-typeset.browser.test.mjs`); then the whole demo, Make it real included
  (`round3/evidence/demos/08-data-tab/`).
- r3-fixes merged: `site-kit studio comments <id>` says what was seen, `studio shoot --comment <id>`, the comments'
  folder in `design/studio/comments/`, the README rewritten. `npm test` 265 pass / 0 fail.
- Demo 9 again with a fresh agent that read only the guide (`round3/evidence/demos/09-comments-agent/fresh/`).

- A fresh agent's notes from demo 9 (b1ba719): a style in a state from the command line (`proto style '.x:hover'` or
  `--state hover`), the studio's address found the same way by every command (`SITE_KIT_STUDIO_URL` first), the guide
  (an empty `--claude` list → `comments --open`; check a hover with `shoot --comment`; a note sized for the zoom).
  Test in `studio-core.browser.test.mjs`, red without the change.
- Demos 1-3 on qq (723051e, `round3/evidence/demos/01-canvas-page/`, `02-loose-card/`, `03-drawing-tools/`), and the two
  bugs they found, each with a test red without its fix: a loose element resized on the canvas laid itself out again at
  its old width (now `sk-loose-w`, CONTRACTS §15); a text drawn with T inside a frame could not be typed into and its
  letters ran the shortcuts (now typed at once, one text op, CONTRACTS §13). `npm test` 265 pass / 0 fail; the browser
  suite 130/130.
- qq pinned to 723051e (03ba3e0): rules, build and check pass; all four builds identical to main
  (`round3/evidence/builds/result-723051e.txt`). `round3/COMMENTS.md`: every comment with where it is done.

- A second independent review of the code changed after the first (10 findings), fixed in 5ec8c52 and 4a81e00. Eight
  have a test that fails without the fix; two are fixed by reading, without a test of their own: a loose element
  directly under `<body>` or narrower than the canvas's 40 px resized, and the width sent again once a loose page
  starts listening (also the guard for Enter while a Japanese or Chinese input method is composing). The findings: a typed text's undo kept the typed words, an emptied text was left empty and Esc
  selected its parent; a loose element widened past its screen was cut; its width could be lost before its page
  listened; the command line could talk to another site's studio (a worktree's main checkout); `--state` was dropped
  with `--component`, unchecked and taken bare; «Make it real» passed a hover op with no code written; a restore took
  the migration's mark away; a path named `constructor` had no body limit.
- r3-canvas merged (a563079): the qq hover check, 21 pages × 9 screens, 189 frames, 0 failures
  (`round3/evidence/canvas/hovercheck-qq.txt`, kit 085fa5e); the check names what no pointer reaches; the stretched
  link's red and green on the test site; the review items.

- Comment 30 for elements (78564cd): an element's size label sits under it with a gap, as a frame's does; it sat above
  it, 2 px away, since round 2. Found while checking each comment's evidence before the report.
- The held-hover test waits for the frame's colour (873d727): CI, which runs two test files at a time, read it a
  moment early three times.

## Waiting for integration

- Nothing: every builder's branch is merged.

## Next

Done: the full suites on the final commit, the qq pin and its four builds, the tokens branch, the release branch, the
PR descriptions, the report. What waits for Tim is in the kit PR's description.
