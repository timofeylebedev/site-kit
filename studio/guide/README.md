# The studio, for an agent

The person designs in the studio (the site's dev server, `/__studio/`). What they do there is a **prototype**: ops in
`design/prototype/prototype.json` and drafts in `design/prototype/drafts/`, shown on every page of the dev server and
never in the production build. Work for you arrives in one of three ways. Each has its own guide.

| What arrives | Where you see it | Read |
|---|---|---|
| A comment **for Claude** on the board: a question, a change, «make three options of the hero» | `npx site-kit studio comments --open --claude` | `comments.md` |
| A request to make something to look at: options of a section, a draft of a page, a new page | a comment for Claude, or the person in a session | `drafts.md` |
| **Make it real**: the prototype is to become the site's code | a comment for Claude of kind `make-real`, with a folder in `design/requests/` | `real.md` |
| «Send to Claude» with pictures | a folder in `design/requests/` (and a comment for Claude) | `../README.md`, «Picking up requests» |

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
so the board follows live; `--url` names one that is not on 5173). `npx site-kit studio --help` lists them all. The
site's own rules (its CLAUDE.md) still hold: sizes from the scale, colours from the colours file, a branch and a PR for
code.
