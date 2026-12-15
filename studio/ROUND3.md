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

## Waiting for integration

- r3-panels: 47 (Data tab, writeData), 41, 10/40 and its fixes (d9cfa9c, c60b090); the asset drop onto the canvas
  test at integration.
- The qq hover check: 21 pages × 9 screens; home had 9 failures (390 × 844, 844 × 390, 768 × 1024), being fixed.

## Next

1. Merge r3-panels; full unit and browser suites; the hover check green on every qq page at every screen.
2. The 12 demos with pictures, then undo them; the four byte-identical builds on the final pin; the tokens PR; the
   release branch (steps ready).
3. The independent review; the advisor; the report.
