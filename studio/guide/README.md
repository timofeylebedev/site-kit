# The studio, for an agent

The person designs in the studio (the site's dev server, `/__studio/`): a canvas of pages, each site page in frames
at its screen sizes. What they change on a page there is a **prototype**: ops in `design/studio/prototype.json` and
drafts in `design/studio/drafts/`, shown on every page of the dev server and never in the production build. The
canvas itself (pages, frames, notes, shapes, pictures) is `design/studio/canvas/`. Git never tracks `design/studio/`
(a site that still names round 2's places, `design/prototype/` and `design/comments/`, in its adapter keeps them).
Work for you arrives in one of these ways. Each has its own guide.

| What arrives | Where you see it | Read |
|---|---|---|
| A comment **for Claude** on the board: a question, a change, «make three options of the hero» | `npx site-kit studio comments --open --claude` | `comments.md` |
| A request to make something to look at: options of a section, a draft of a page, a new page | a comment for Claude, or the person in a session | `drafts.md` |
| **Make it real**: the prototype is to become the site's code | a comment for Claude of kind `make-real`, with a folder in `design/requests/` | `real.md` |
| «Send to Claude» with pictures | a folder in `design/requests/` (and a comment for Claude) | `../README.md`, «Picking up requests» |
| Something to explain or show: a diagram, a flow, a note beside a frame, a page of your own | a comment, or the person in a session | `canvas.md` |

The loop, whatever arrives:

1. **Read** the comment in full (`npx site-kit studio comments <id>`): the element in words, where its markup is
   written, the data item it comes from, the whole thread.
2. **Answer on the board.** Questions with `reply`. Something to look at as a draft, an option or a new page
   (`option`, `draft`, `page`): it appears beside the original at once, marked new. Small changes to one element as
   prototype ops (`style`, `text`). Never touch the site's templates, styles, data or tokens for a prototype.
3. **Shared changes wait.** If an option only works with a change to a component's rule or a token, do not make it:
   say so with `need <id> "<what>"`; the person decides.
4. **Making it real is the only time you write the site's code**, as the person would have written it by hand, then
   `real check <id>`: it compares the code with the prototype in a browser and clears what you made real.
5. **Close the thread**: `done <id> "<what changed>"` once it is made and checked, `resolve` when nothing changes.

Every command runs in the site's folder, with or without a dev server (the ones that write go through a running one,
so the board follows live; they find a studio of this site themselves (at the address it recorded, or on ports 5173–5182), and `--url
http://localhost:<port>/`, or `SITE_KIT_STUDIO_URL` once, names one on another port). `npx site-kit studio --help` lists them all. The
site's own rules (its CLAUDE.md) still hold: sizes from the scale, colours from the colours file, a branch and a PR for
code.

## Start here (a fresh agent)

1. `npx site-kit studio comments --open --claude`: what is waiting for you; when you were asked to answer the person's
   comments and that list is empty, `npx site-kit studio comments --open` (not every comment meant for you is marked
   «For Claude»). `npx site-kit studio comments <id>` for
   one, with what the person saw when they wrote it (the frame, its size, its scroll, a held hover), and
   `npx site-kit studio shoot --comment <id>` for a picture of exactly that.
2. `npx site-kit studio canvas pages`: the canvas as it is (its last line says whether it went through the running
   studio; if the person's studio is somewhere they cannot find (another machine, a port outside 5173–5182), `export SITE_KIT_STUDIO_URL=http://localhost:<port>/`
   first); `canvas ls <page>` for what is on a page.
3. Read the guide for what arrived (the table above), do it with the commands, answer on the canvas or in the thread.
4. Check what you made before you say so: `npx site-kit studio canvas shot <page>` for anything on the canvas (a
   picture of the page as the studio draws it), `npx site-kit studio shoot … --selector` for a page of the site.
