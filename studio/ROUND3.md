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

- Lead: the canvas document, the contracts, the start (46), the picker (31, 32, 34), the hover check (43), git safety,
  projects (19), integration.
- Builders: not started yet.

## Done and verified

- Baseline before any change: `npm test` 213 pass / 11 skipped; the browser suite 275 pass / 2 skipped (56 s).

## Next

1. Hover check: break down «no point of their own», ⌘-click's oracle (34), a real-mouse pass, the fixture's
   `pointer-events: none` row over the link.
2. Start obstacles reproduced on round 2.
3. `CONTRACTS.md` §9+, then the split.
