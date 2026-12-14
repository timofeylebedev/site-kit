## Options, drafts and new pages

Tim asks for something to look at on the studio's board: «make three options of the hero», «add a section about
delivery to the home page», «make a page for gift sets». The request comes from a comment for Claude on the board
(`studio/guide/comments.md`) or from Tim in a session. What you make is a **prototype**: it lives in
`design/prototype/drafts/` (the adapter's `studio.prototype` + `/drafts`), apart from the site's code, and the studio
shows it on the board at once, with no reload. It becomes the site's code only when Tim keeps it and makes it real.
So never touch the site's templates, styles, data or tokens for this.

All commands run in the site's folder (`npx site-kit studio …`; inside the kit, `node bin/site-kit.mjs studio …`).
They work with or without a dev server.

### Which kind

| Tim asks for | make | the command |
|---|---|---|
| options of a section («three options of the hero») | one **option** per variant, of that section | `option <page> <selector> [name]` |
| options of a whole page | one **option** per variant, of the page | `option <page> [name]` |
| a change to an existing page («add a section about delivery to the home page») | a **draft** of that page | `draft <page> [name]` |
| a new page («a page for gift sets») | a **new page** | `page <path> [title] [--from <page>]` |

`<page>` is a page as the adapter lists it: `home` (or `/`, or `""`), `catalog/`, `coffee/keniya-kisii/`. The section is a CSS
selector that names exactly **one** element of the page: `.hero`, `.promo`, `main > section:nth-of-type(3)`,
`#business` (tag, `.class`, `#id`, `[attr]`, `[attr=value]`, `:nth-of-type(n)`, `:nth-child(n)`, spaces and `>`). If it
matches none or several, the command says so and lists them: pick one. A name is optional (`"Tight title"`, Russian
is fine; it is transliterated for the id). Without a name, options are lettered: the original is A, yours are B, C, D.

### Three options of the hero, start to end

```sh
npx site-kit studio option home .hero "Big title"
npx site-kit studio option home .hero "Countdown first"
npx site-kit studio option home .hero "Calm"
```

Each prints its folder, the file to edit, the address to see it and the command to check it:

```
studio option: option «Big title» of home (the section main#main > section.hero:nth-of-type(1))
  folder   design/prototype/drafts/home-hero-big-title/
  edit     design/prototype/drafts/home-hero-big-title/section.html (only this section; …)
  styles   design/prototype/drafts/home-hero-big-title/style.css (optional: …)
  see it   http://localhost:5173/?sk-draft=home-hero-big-title
  check    npx site-kit studio shoot --page draft:home-hero-big-title --selector '.hero'
```

Then, for each option:

1. **Edit `section.html`.** It is the section's own HTML as the page has it now, one element. Change it freely: words,
   order, which blocks are in it, classes. The rest of the page stays the site's own and is read fresh every time, so
   the option always sits in today's page. Keep the outer element (one root), and leave the `data-sk…` attributes
   where they are on what you keep: they tie the markup to its template for making it real later. New elements need
   none.
   **Tim sees every save at once**: the board shows the option the moment a file changes. Write `style.css` before a
   `section.html` that needs it (or work in a copy and move both in together), so he never looks at a half-made option.
   Keep the hooks the page's scripts use (the selectors in the site's scripts for this block; qq's `hero.js` reads
   `[data-hero]`, `.hero__links`, `[data-roast-*]`, …): an option that drops one breaks its entrance or its live parts,
   which a picture may not show.
2. **Style it in `style.css`** (create it when you need it). It is linked after the site's own styles, only on this
   option's page. Scope every rule to the option's markup, so it changes nothing else on the page: the page's `<html>`
   says `data-sk-draft="<id>"`, so `[data-sk-draft="home-hero-big-title"] .hero__title { … }` touches only this
   option's title. Use the site's tokens (`var(--type-h2)`, `var(--c-lavender)`, `var(--gutter)`) as the site's own CSS
   does; a value off the system is allowed in a prototype, but say so in your answer. The scope adds weight: such a
   rule beats the site's own container steps for the same element, so set the property again at each step where it
   must change. The file is served as written (no build step): plain CSS, no custom media; write the site's steps out
   as `@container` / `@media` queries. A class you rename leaves the site's rules for the old one behind, states
   included (`[hidden]`, `:has()`, `container-type`): carry over what you still need.
3. **Shared changes wait.** If the option only works with a change to something shared (a component's rule, a token, a
   template other pages use), do not make that change: it would change the original and every other page too. Write
   the option as far as it goes without it, and record what it would need:

   ```sh
   npx site-kit studio need home-hero-big-title "the shared .btn would need a smaller gap (--space-2)"
   ```

   The board shows the option's needs; Tim decides. (`need <id> --clear` empties the list.)
4. **Check it in a browser**, at every screen of the board:

   ```sh
   npx site-kit studio shoot --page draft:home-hero-big-title --selector '.hero'
   npx site-kit studio shoot --page home,draft:home-hero-big-title          # the original and the option, whole
   ```

   The pictures and a contact sheet land in `.site-kit/studio/shots/<board>/`. Look at them: the section must hold at
   320 px and at 2560 px, the text must not overflow, and nothing outside the section may have moved.

Rough is fine: an option is for Tim to compare and choose, not to ship. Make the options truly different from each
other (not three shades of one idea), and name each by its idea.

### A draft of a page

`npx site-kit studio draft home "Delivery section"` copies the whole page into `index.html` in the draft's folder.
Edit that copy (add the section where it goes, copying the markup of a similar section of the site so it looks like
the site), with `style.css` for anything new. The original page is untouched; the board shows the draft next to it.
The copy does not follow later changes to the page's templates: make a draft when the change is to the page as a whole,
an option of a section when it is to one section.

### A new page

`npx site-kit studio page gifts/ "Подарочные наборы"` starts `index.html` from the site's layout: a page of the site
as deep as the new one (here the first one-folder page, e.g. `catalog/`; `--from business/` picks another) with its
`<main>` emptied, so the head, the navbar and the footer are the site's own. Fill `<main>` with sections, copying the
markup of the site's sections (and their grounds: `data-ground` on each section) so the page looks like the site:
read it from the dev server's pages (`curl http://localhost:<port>/business/`) or from the templates that write them
(qq: `src/templates/blocks.mjs` for the shared blocks). Copied markup may keep its `data-sk…` attributes or lose them;
new markup needs none. `<main>` may take a class of the page's own. It is served at its own address
(`/gifts/?sk-draft=page-gifts`), and appears on the board in a row of its own, marked new until Tim has looked at it
(one of its frames on his screen for a moment: an open board does that, your commands do not). Check it whole with
`npx site-kit studio shoot --page draft:page-gifts --full` (each frame's whole page; a `--selector` shoot of the same
page writes the same file names, so give each its own `--out`).

### Listing, keeping, discarding

```sh
npx site-kit studio options [page]        # id · kind · page · name · new/seen · kept · needs   (--json for all of it)
npx site-kit studio keep <id>             # the one Tim chose: the other options of the same section are no longer kept
npx site-kit studio discard <id> [<id>…]  # the folder goes, with its prototype ops and comments: nothing of it is left
```

Keep and discard are Tim's choices (he makes them on the board); run them only when he asks. Making a kept option
real, so that the original's code becomes it, is `site-kit studio real` (the make-it-real guide).

### When you answer

Say which options you made (their ids and names, one line each on the idea), what each needs if anything, and that
they are on the board. Do not commit the drafts' folders unless Tim asks: they are a prototype.

### What is where

```
design/prototype/drafts/<id>/
  draft.json     { id, kind: "draft" | "option" | "page", page, section: anchor | null, name, by, created,
                   seen, kept, needs: [], from? }       written by the commands; edit only through them
  section.html   an option of a section: that element's HTML
  index.html     a draft, an option of a page, a new page: the whole page
  style.css      the draft's own styles (optional)
```

Served by the dev server at the page's own address with `?sk-draft=<id>` (`/?sk-draft=home-hero-b`,
`/catalog/?sk-draft=catalog-calm`, a new page at its own path), never by the production build; `/__studio/draft/<id>/`
redirects there. It goes through the site's own HTML transform, so icons, inlined scripts and the typesetter work as on
the real page, and the studio's prototype applies to it as `draft:<id>`. A change to its files reloads it on the board
by itself.
