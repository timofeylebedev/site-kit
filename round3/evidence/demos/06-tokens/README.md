# Demo 6: the rest of the system on the Tokens page (comments 44, 50, 51)

**Setup**
- qq was checked out at `2135f5d`, the tip of `claude/laughing-cerf-okg3nr-tokens`. That is the round-3 qq state with the tokens change of comment 51.
- I used that state, not the lead's qq branch, because the page's system groups come from the adapter's reader `studio.system` (`build/studio-system.mjs`), which exists only there.
- The kit is r3-tokens at `15168f4`. That is the lead's branch at `b89aa0c` (which holds the integrated `de841eb`), plus one fix this demo found (`b55a23e`) and evidence commits.
- The pictures were first taken at `85bc96c`. They were taken again at `15168f4`, with a window as tall as each section, because the tall sections had come out clipped.
- The studio ran on its own dev server on port 5338. I drove it with `demo.mjs` in Chromium 1243 at deviceScaleFactor 2, on a 1600 × 1000 window.
- The studio's page scrolls inside its own box, so a part out of view comes out blank. For each section picture (`03`, `05`, `08`, `09`, `11`) the window was made as tall as the section, then set back to 1000.

**A bug the demo found.** On the integrated kit `de841eb`, the «Faces and weights» section showed qq's `@font-face` CSS as text instead of its rows (`00-bug-faces-on-de841eb.png`). The style element that copies the site's faces into the studio's page used the id `tk-faces`, which round 3 gave to that section. So the section's rows were overwritten.
- The fix in `b55a23e` gives the sheet its own id.
- The test «the rest of the system (51) and motion (50)» now loads a face and checks that the section keeps its rows. It fails without the fix.
- The fixture site had no faces, so the bug was not seen before.

**The pictures** are in order:
- **The page:** `01-tokens-page.png`.
- **The strip:** `02-strip-catalog.png`, the strip of live frames on the catalog at the five screens.
- **The system's groups:** the `03-group-*.png` pictures:
  - faces and weights;
  - layers;
  - shapes;
  - layout steps and conditions;
  - motion with the hero's entrance and the digits;
  - effects with fades, opacities and focus rings.
- **A value:** the bold weight typed as 500.
  - `04-value-weight-bold-500-strip.png` shows every frame taking it while it is typed.
  - `05-value-kept.png` shows it kept in the prototype with Enter, and the row saying «was 700».
- **A step:** M typed as 50rem instead of 43rem.
  - In the 768 frame the catalog's cards go from two to a row (`06-step-before-strip.png`) to one (`07-step-M-50rem-strip.png`).
  - The other frames stay as they were. Esc put the step back.
  - `08-steps-ruler.png` shows the ruler.
- **The fade curves:** `09-fades.png`, the whole Effects section: the two opacities, each place's fade curve with its gradient drawn from it, and the four focus rings. The rings are read-only: they are read from the stylesheets. Each is a 2px inset line, thin at this scale.
- **The hero's entrance replayed:** `10-intro-0.png` to `10-intro-4.png`.
  - The «Play» of the entrance group calls the home page's own `qqIntro.play` with the settings of `design/intro.json`, as the page shows them.
  - The pictures were taken at about 0, 0.25, 0.6, 1.2 and 2.6 seconds after «Play». These are the waits the script asked for, not measured times, and each picture takes time to take. The parts start hidden and rise into place in every frame.
  - `11-intro-settings.png` shows the numbers.

**Hidden in the pictures.** The board's pictures of sleeping frames need the Chromium build of qq's own Playwright (1255), which this machine does not have. Its error toast lay over the strip, so toasts were hidden in these pictures; nothing else was.

**Cleanup**
- The demo took away the one op it kept, and the prototype held 0 ops at the end.
- `git status` of the checkout was clean.
- The dev server was stopped, and the temporary checkout was removed.
