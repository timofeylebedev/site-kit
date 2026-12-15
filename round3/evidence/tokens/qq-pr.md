# The rest of the system as tokens: layout steps by name, motion.json, system.json

Branch `claude/laughing-cerf-okg3nr-tokens`, off main `db405c2`. This is the qq half of the studio's round 3, comment 51: everything the studio's Tokens page can now show and change is a named value in a file. **Nothing visible changes**: section «What was measured» proves it page by page and screen by screen.

## What changed

**1. Layout steps by name** (`e76e2e6`)
- The 80 container queries name the column's step instead of writing its width: `@container col (--M)`, and below a step `col not (--M)`.
- The widths come from `design/scale.json` `steps`: S 22rem, M 43rem, L 58rem, max 1520px.
- How it works:
  - `containerSteps()` in `build/plugins.js` is a plain Vite `transform` of the CSS. In dev and in the build it writes each name's width into the query before Vite's CSS step. So the built CSS has the widths in, exactly as before.
  - `build/tokens.mjs` also writes the names into `tokens.gen.css` as `@custom-media --S/--M/--L/--max`, for the tools that read them: site-kit's checks and the studio.
  - Why not lightningcss's custom-media? It resolves `@custom-media` only in `@media`, not in `@container` conditions, and a container query cannot read a `var()`. A lightningcss visitor was tried first and dropped for a plain text transform of the CSS, which does the same in dev and in the build.
- `build/rules.mjs` rule 3 now says every container query names a step and no `@media` uses one.

**2. Motion and the rest of the system as tokens** (`f00c198`)
- `design/motion.json` holds the curves (`--ease-out/move/leave/glass`) and the times (`--t-in` 0.2s, `--t-out` 0.45s, `--t-move`, `--t-step`, `--t-rise`, `--t-wait`).
- `design/system.json` holds:
  - the faces (`--sans`, `--mono`);
  - the weights (`--weight-regular/medium/bold`);
  - 14 layers (`--z-under` … `--z-skip`);
  - the radii (`none`, `pill`, `dot`);
  - 7 ratios;
  - 5 strokes.
- `build/tokens.mjs` writes them all into `tokens.gen.css` and checks them. For example, two layers at one height are refused, and a weight must be a number the fonts have.
- 167 values in the styles became `var()`s:

  | Kind | Count |
  |---|---|
  | z-index | 53 |
  | font weights (also in the `font` shorthand) | 66 |
  | radii | 19 |
  | aspect ratios | 24 |
  | stroke widths | 5 |

- `motion.css` keeps reduced motion and the page transitions. Its `:root` moved to motion.json.
- `--t-intro` is gone: nothing read it (the hero reads `design/intro.json`). The `hero-intro` decision now names intro.json.
- Rules:
  - New rule 13, «System values only from tokens». A z-index, font-weight, aspect-ratio, stroke-width or border-radius must be a `var()` of its kind; `@font-face` keeps its numbers.
  - Rule 4 accepts `var(--radius-*)`.
  - **Rule 5 is now «Motion only from motion.json»**, so its id changed (`qq.motion-only-from-motion-json`). The report shows it as a new rule, and the old one goes.
- `CLAUDE.md` and `design/README.md` say «thirteen rules» and describe the two files.

**3. The studio's reader** (`2135f5d`)
- `build/studio-system.mjs`, named in the adapter as `studio.system`, tells the studio's Tokens page where each value lives:
  - the two files above, and the steps;
  - the conditions of `media.css` (shown and forced in the frames, not edited);
  - the hero's entrance (played by the page's own `qqIntro.play`);
  - the countdown's digits and the opacity of their unlit segments;
  - the fades' curves;
  - the focus rings (inset shadows, shown).
- The build does not read it.

## What was measured

All of it compares main's build with this branch's. Scripts and results are in site-kit's `round3/evidence/tokens/`.

- **The bytes.**
  - Of 480 files each, 330 are the same.
  - The main script is renamed with the same bytes. Vite counts the names of the CSS files a script imports into its hash, so a new stylesheet renames it.
  - The stylesheet differs.
  - All 49 pages and their 98 `.br`/`.gz` differ only inside those two names: with the old names put back they are byte for byte the same.
  - After the first commit alone, the whole `dist/` was byte for byte main's.
- **The pictures.** All 21 pages and the 404 were shot at the 9 screens, 396 pictures, each page whole and its first screen at its pixel ratio. 3,588,173 computed values were read too, among them layers, weights, faces, radii, ratios, strokes, opacities and times.
  - **The result: 0 pixels and 0 values differ beyond what two runs of main's own build differ by.**
  - The footer's flame is an animated SVG on its own clock, so it differs run to run inside its box on every page. It is counted apart.
  - Outside the flame, two runs of main differ in 3 pictures. This branch differs from main in 1 picture: 11 anti-aliased pixels on the home page's arrows at 390 3×. Two more runs of this branch give one picture identical to main and one identical to that first run.
  - The 13 computed values left are buy-button opacities read mid-fade, the same elements that differ between runs of main.
- **Reduced motion.** Home, the catalog, a coffee and the bag at 390 and 1440 with «reduce motion»: 16 of 16 pictures and all 199,036 values are the same. In the built CSS the reduced-motion override still comes after the times it sets to 0.
- **Checks.**
  - `npm run rules`: the 13 rules hold. The kit's `tokens-wired` reports the same 4 unused colours as main.
  - `npm run build` and `npm run check` are ok.
  - `npm run audit` (Chromium): 64 problems, the same with this kit and this browser on main's build.
    - The same audit run on main's build and on this branch's, for the three pages that have problems (home, account, beans), gives the same 64, page by page and kind by kind:
      - 50 «text cut off» in the home page's wall of facts;
      - 4 axe label mismatches on `.promo__code`;
      - 10 targets under 24px on the profile's taste map.
    - None of them comes from this PR. CI's Chromium audit of the round-3 qq branch (`bf1ff67`) reports the same 64, so the audit job is red before this PR too. That is worth its own look: the 4600px «cuts» in the wall of facts look like a measuring artefact.

## Look at

- Nothing on the preview should look different. The rules (`build/rules.mjs` 3, 5 and 13) and the files `design/motion.json` and `design/system.json` are what to read.
- **The kit pin.** site-kit v0.2.1 checks a step by its width, so it does not see the named queries (its layout-steps check counts 0 of them instead of 80), and the report's steps come out empty. The kit's round 3 reads them through `@custom-media`. Raise the pin when round 3 is released, in its own PR, before or with this one.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_015nVDNhPmCKVwuUH6aWdQPT
