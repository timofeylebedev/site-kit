## Making the prototype real

Everything Tim does in the studio is a **prototype** first (`design/studio/prototype.json`, the adapter's
`studio.prototype`): the site's templates, styles, data and tokens do not change. When he chooses «Make it real», the
studio writes the token changes itself, through the site's own tokens build. For everything else it writes a request
for you: a folder `design/requests/make-real-<time>/` and a comment for Claude of kind `make-real`. You write the
site's code, as Tim would have written it by hand; the studio checks it in a browser and clears what you made real
from the prototype.

All commands run in the site's folder (`npx site-kit studio …`). The ones that write go through the dev server, so the
board follows at once: a running one (`--url http://localhost:<port>/` when it is not on 5173), else one started for
the run.

### 1. Find it

```bash
npx site-kit studio comments --open --claude      # make-real comments say kind: make-real
npx site-kit studio comments <id>                 # the thread, and request: design/requests/make-real-…
```

Tim can also ask in a session: «make the prototype real», or «make o-… real». Then start it yourself, and see what it
will do first:

```bash
npx site-kit studio real --plan [ids…]           # the list Tim reads: tokens, components, elements, structure, options
npx site-kit studio real [ids…]                  # tokens written and built; the rest becomes the request and comment
```

With no ids it is the whole prototype (and the kept options); `npx site-kit studio proto` lists the ops' ids.

### 2. Read the request

`request.md` first. «What will change» is the plan in words; «Each change» gives, per op:

- **where** it is written today: the template's `file:line` from the source map (refreshed from today's source, so it
  is right even if lines moved since Tim made the change), or the rule's `file:line` for a component;
- **the element in words** («hero › link «Контакты», 3 of 3, from data/site.json (0=Контакты)»): when it comes from
  a loop over data, which item, and where that data is written (`studio.sources` names a generated file's true source);
- **the values in the browser**, now → with the prototype, at the screens the check uses, and pictures in `shots/`;
- **clean code**: what the change should become (below), and the op itself as JSON.

`request.json` holds the same, plus `expect`: what the browser measured when the request was made. Read the site's
own `CLAUDE.md`: its rules win over the suggestions here.

### 3. Write the code

As Tim would by hand, never as a patch on top:

| the prototype says | the code becomes |
|---|---|
| a **token** (the tokens page) | nothing for you: the studio wrote it into `scale.json` / `colors.json` already |
| a **component** (the components page: every instance) | the declaration in the rule at the `file:line` given, next to its states and container steps |
| an **element** (the board: only this one) | a modifier class (`block__element--modifier`) on the tag at the template's `file:line`, with its rule in the block's stylesheet; for an element from data, a field of that item that the template turns into the modifier |
| **structure** (duplicate, move, delete, insert) | the markup in the template, or the items of the data list it maps |
| **text** | the template's text, or the item's field |
| a **kept option** | the original's template and styles write what the option shows (`section.html`, `style.css` of its draft) |

- Sizes and colours only from tokens (`var(--…)` of the scale and the colours). A value marked off the system is a
  decision to record (qq: `design/decisions.json`), never a bare literal.
- Never an inline style, never `!important`, never a selector by order (`:nth-child`), never a script that changes the
  page after it loads.
- Never edit generated files (qq: `src/index.html`, `src/catalog/`, …; generated data such as `src/data/products.json`):
  change their source, as the site's rules say.
- **Keep the element's key.** The source map names an element by its template file, function, tag and first three
  static classes, and the check finds it by that. Put a modifier in through a value, so the static classes stay as they
  were. qq's «Контакты» made lavender, the way it was made real:

  ```js
  // data/site.json: the item gets a modifier
  ["Контакты", "contacts/", "arrow-to-line", "accent"]
  // src/templates/home.mjs: the template writes it
  ${hero.links.map(([t, to, ic, mod]) => `<li data-hero-part><a class="hero__link${mod ? ` hero__link--${mod}` : ""}" href=…`)}
  ```
  ```css
  /* src/styles/sections/home.css, next to .hero__link */
  .hero__link--accent { color: var(--c-lavender); }
  ```

- **An option made real:** the original becomes it. Its `data-sk…` attributes in `section.html` say which template
  writes each part. The option's scoped rules (`[data-sk-draft="…"] .x`) become the block's own rules, named as the
  site names them (the original's `hero__…`, not the option's own names): the check matches elements by place and tag,
  not by class. Keep the hooks the site's scripts use (the selectors in its scripts for that block: qq's `hero.js`
  reads `[data-hero]`, `.hero__links`, …). The option was measured when the request was made, so editing the rules it
  was drawn over does not move what you are compared with; the other options of the same section may look broken
  after your change: say so in the thread (Tim discards them).
- **What belongs to the job:** what the site's own rules say goes with such a change (qq: `design/decisions.json` for
  what is decided on purpose, its adapter's probes and scenarios that name the old classes, CLAUDE.md lines about the
  block). Do not delete a decision Tim made: mark what changed in it.
- Do not touch the prototype (`prototype.json`) or remove its ops yourself, and do not mark the comment done by hand:
  the check does both.
- Run the site's own checks (qq: `npm run rules && npm run build && npm run check`). A build and the dev server
  write the same generated files: stop the dev server for the build (the board waits), or run the build in a copy, and
  start it again for the check.

### 4. Check it

```bash
npx site-kit studio real check <comment id>      # the command is at the end of request.md
```

The dev server must serve your code: the site's pages are rewritten when a template changes. The check loads each page
an op touches at four of the board's screens (the smallest, about 768, about 1440 and the largest) twice: with the
whole prototype, and with `?sk-proto-skip=<the request's ops>`, which is your code alone. On every element an op
touches it compares the computed values of every property the op sets. For structure it compares the container's
children (tag and classes) with what the prototype showed when the request was made. For a kept option it compares
the page's own code with the option as it looked when the request was made, element by element: tag, text and
layout (not class names). Every load runs on the request's own clock, so a countdown or today's date reads the same
in both.

- **All equal:** the ops leave the prototype (one step Tim can undo), the option is discarded, the comment is
  `done`, and the thread says what was checked. Say in one reply what you changed (files and lines).
- **Not yet:** the thread lists each difference, element by element, and nothing moves. Each line has one of three
  forms.
  - `color is X; the prototype shows Y`: your code gives another value. Look at the screen it names: a container step
    may override your rule there.
  - `not found on the page without the prototype`: the check could not tell your element is the one Tim changed,
    usually because its static classes or its place in the template changed. Put the modifier in through a value, as
    above, or keep the markup where it was.
  - `cannot be checked` takes one of four forms:
    - another op Tim kept sets the same property on the same element (`not checkable while o-… stays`): ask Tim in
      the thread;
    - the prototype never reached the element: ask Tim in the thread;
    - a state such as `:hover` that no browser check can enter: check it by eye with
      `npx site-kit studio shoot --comment <id>` (it holds the state the comment was written in, on the comment's own
      page; `shoot --selector` cannot hold one), say so in the thread, and leave the comment for Tim;
    - the page could not be loaded: the dev server or the browser. The message names it, for example
      `npx playwright install chromium`.

  Fix, run the check again. After three tries that still differ, stop and say in the thread what you tried and what
  remains (`npx site-kit studio reply <id> "…"`). If you are sure the check itself is wrong (it compares something
  that cannot be the same), say why in the thread and leave the comment open: Tim closes it with
  `npx site-kit studio done <id>`.
- Commit the code in a branch and PR as the site's rules say. The prototype's and comments' files are Tim's: commit
  them only if he asks.
