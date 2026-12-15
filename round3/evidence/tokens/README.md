# Round 3, comment 51: the qq tokens PR changes nothing visible

The qq branch `claude/laughing-cerf-okg3nr-tokens`, three commits off qq main `db405c2`, checked against main:
- `e76e2e6`: layout steps by name;
- `f00c198`: the rest of the system as tokens;
- `2135f5d`: the studio's reader.

Both builds were made with `npm run build`, and every file was compared. The scripts are in this folder:
- `dist-diff.mjs`: the bytes;
- `shoot.mjs`: the pictures and the computed values;
- `boxes.mjs`: where the footer's animated flame is drawn;
- `compare.mjs`: the comparison.

## 1. The bytes (`dist-diff.json`)

The builds have 480 files each, with these results:

| Files | Result |
|---|---|
| Other files (pictures, fonts, scripts, data) | All 330 are byte for byte the same |
| `main-Voilsz0S.js` → `main-BTBpqAke.js` | Same bytes under a new name |
| The stylesheet | Renamed (`main-CntBkAac.css` → `main-RRIujfiW.css`), and its bytes differ |
| HTML pages | All 49 differ only inside the two hashed names |
| Their `.br` and `.gz` (unpacked) | All 98 differ only inside the two hashed names |

`dist-diff.mjs` proves the last two rows in two ways:
- every differing byte lies inside one of the two names;
- with the old names put back, every page is identical.

Why the script is renamed: Vite's `vite:css-post` adds the names of the CSS files a chunk imports to that chunk's hash (`augmentChunkHash`). So when the stylesheet changes, the script gets a new name with the same bytes.

The first commit, `e76e2e6`, also gave an identical stylesheet (the widths are written in by the build, below). Its whole `dist/` was byte for byte the same as main's.

## 2. The pictures and the computed values (`compare-*.json`)

**Pictures.** Every page of the adapter (21 pages and the 404) was shot at all 9 screens: 330 page loads and 396 pictures.
- Each page is shot whole at dpr 1, plus its first screen at the screen's own pixel ratio.
- The clock is fixed, the page is scrolled to its foot and back, transitions are finished, and fonts and pictures are loaded.

**Computed values.** For every element and its `::before`/`::after`, 17 computed values were read: 211,069 elements and 3,588,173 values. The values are:
- z-index;
- font weight, family and size;
- line height and letter spacing;
- radii and aspect ratio;
- stroke width and opacity;
- the transition's and the animation's times and curves, and the animation's name.

**What is not the same run to run.** The noise floor comes from two runs of main's build (before-a and before-b), with nothing changed between them:
- **The footer's flame.** It is an animated SVG (SMIL) in an `<img>`, on its own clock, which Playwright's page clock does not reach. So it is in a different frame on every run. Its box is measured on each page and screen (`boxes.mjs`, `flame-boxes.json`). Pixels inside that box are counted apart from the rest. The box was measured on both builds, and all 396 boxes are the same before and after. The reduced-motion pass (below) shows the still flame, so there the footer is compared with no mask at all.
- **Anti-aliasing in a few 3× first screens.** The arrow icons and the checkout's lines fall a few levels apart, at most 13 of 255.
- **Opacities read mid-transition.** The card buy buttons fade in on a transition that runs in real time, and their opacity is read while it runs. The catalog's rise delay is the same kind of value.

| | main vs main (two runs) | main vs this branch |
|---|---|---|
| Pictures identical outside the flame | 393 of 396 | 395 of 396 |
| Pixels differing outside the flame | 117 in 3 pictures (max Δ 11) | 11 in 1 picture (max Δ 13) |
| Pixels differing inside the flame | 87,732 in 200 pictures | 115,255 in 200 pictures |
| Computed values differing | 40, in 9 files: buy-button opacity and the catalog's rise delay | 13, in 3 files: buy-button opacity only |

**The one picture left: `home--390x844--top@3x.png`.** Its 11 pixels are on the arrow icons' diagonals. I reshot it four more times:
- two more runs of main (before-c, before-d) are identical to before-a there;
- two more runs of this branch (after2, after3) give both variants: after2 is identical to all four main runs, and after3 is identical to the first after run.

So the same build gives either picture; the difference is not the CSS's. Re-runs of main show the same kind of difference on other pages too: before-c differs from before-a in two checkout 3× first screens, by up to 112 pixels (max Δ 11).

**The 13 values left.** They are the same fading buy buttons, the same elements whose opacity differs between two runs of main. The other values agree.

**Result:** 0 pixels and 0 values differ beyond what two runs of main's own build differ by.

**Reduced motion** (`compare-reduced-motion.json`). Home, the catalog, a coffee and the bag were shot at 390×844 and 1440×900 with «reduce motion»:
- 16 of 16 pictures and all 199,036 values are identical to a run of main's build;
- one other run of main differed in one picture, by up to Δ 9 across the whole screen;
- in the built CSS, the `:root` with `--t-in: .2s` (offset 5861) comes before the `@media (prefers-reduced-motion: reduce)` override that sets it to 0s (offset 6675), as on main.

## 3. The audit

`npm run audit` on the branch (Chromium, this kit) (21 pages at its 12 sizes) found 64 problems.

I then ran the same audit on main's build and on the branch's, for the three pages with problems (home, account, beans). Both give the same 64, page by page and kind by kind:
- 50 «text cut off» in the home page's wall of facts;
- 4 axe `label-content-name-mismatch` on `.promo__code`;
- 10 targets under 24px on the profile's taste map.

So none of the 64 comes from the tokens change. They are not this machine's either: CI's own Chromium audit of the lead's qq branch (`bf1ff67`, run 49635771869, with the pinned kit) reports the same 64 problems. The kit's `audit/` is unchanged since v0.2.1.

## 4. The studio's hover and click check (`hovercheck-qq.json`)

`site-kit studio hovercheck` was run on qq's dev server with this kit, on the home page and the catalog at 390×844 and 1440×900. The catalog at 390×844, the one frame measured in round 2, gives the same counts as round 2 (`../hovercheck-round2-qq-catalog-390x844.json`):

| Count | Result |
|---|---|
| Tested | 1205 |
| Hover | 304 |
| Click | 279 |
| Covered | 571 |
| Outline after a scroll | 22 of 78 |

So it is no worse. The new kinds of the check (⌘-click 0 of 221 and the real mouse) belong to comment 43, not to this work.

## 5. The pictures of the Tokens page (`shots/`, dpr 2)

These are from `test/studio-tokens-r3.browser.test.mjs` with `SK_SHOTS`:
- the chart and the strip of live frames while dragging (44);
- motion: a curve playing, and the effects and the entrance (50);
- the breakpoints, the conditions, the layers, the shapes, and the faces and weights (51).
