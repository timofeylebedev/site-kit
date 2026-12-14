// site-kit studio option | draft | page | options | keep | discard | need: Claude's work on the canvas from any session
// (CONTRACTS.md §7; the agent's guide: studio/guide/drafts.md). They work on files, with or without a dev server;
// the studio, when it is open, shows what they make at once (its server watches the drafts' folder).
//
//   option <page> [section] [name]   an option of a page, or of one section of it (a CSS selector: .hero, main > section:nth-of-type(2))
//   draft <page> [name]              a draft of a whole page: a change to it, next to the original
//   page <path> [title] [--from <page>]   a new page, from the site's layout (a page as deep as it, or --from's, with <main> emptied)
//   options [page] [--json]          the drafts: id, kind, page, name, new or seen, kept, needs
//   keep <id> · discard <id>         keep one (the one to make real) · discard one (its folder and its prototype ops go)
//   need <id> "<text>" [--clear]     a shared change the draft would need (a component, a token): it waits for Tim
//
// Flags: --name <name>, --section <selector>, --by <who> (default claude), --url <dev server>, --json.
import { settingsOf, ROUTE, SLUG } from "../settings.mjs";
import { draftsStore, viteRootOf, normPage, looksLikeSelector } from "../drafts.mjs";

const USAGE = `site-kit ${SLUG} option <page> [section] [name]   an option of a page or of one section (a CSS selector)
site-kit ${SLUG} draft <page> [name]               a draft of a whole page
site-kit ${SLUG} page <path> [title] [--from <page>]   a new page from the site's layout
site-kit ${SLUG} options [page] [--json]           list the drafts, options and new pages
site-kit ${SLUG} keep <id> · discard <id>          keep one · discard one (nothing of it is left)
site-kit ${SLUG} need <id> "<text>" [--clear]      a shared change it would need, waiting for Tim
  <page>: as in the adapter's pages ("" or home, catalog/, coffee/keniya-kisii/)
  every one takes --url <dev server> (one not on 5173), so the open board follows at once`;

const VALUED = ["name", "section", "by", "url", "from"];
function parseArgs(args) {
  const pos = [], flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) { const k = a.slice(2); if (VALUED.includes(k)) { flags[k] = args[i + 1]; i++; } else flags[k] = true; }
    else pos.push(a);
  }
  return { pos, flags };
}

/** the running dev server, if there is one (the studio answers at its address): for the address to print */
async function serverOf(url) {
  const urls = url ? [url] : ["http://localhost:5173/", "http://localhost:5174/", "http://localhost:5175/", "http://127.0.0.1:5173/"];
  for (const u of urls) {
    try { const r = await fetch(new URL(ROUTE + "api/state", u.replace(/\/?$/, "/")), { signal: AbortSignal.timeout(1200) }); if (r.ok) return u.replace(/\/?$/, "/"); } catch {}
  }
  return null;
}

const label = (page) => page || "home";
const row = (d) => [d.id, d.kind, label(d.page), d.name, d.seen ? "seen" : "new", d.kept ? "kept" : "", d.needs?.length ? `needs: ${d.needs.join("; ")}` : ""].filter(Boolean).join("  ·  ");

export async function run(sub, args, cfg) {
  const { pos, flags } = parseArgs(args);
  const S = settingsOf(cfg);
  if (flags.help || sub === "help") { console.log(USAGE); return 0; }
  // making needs the pages as the dev server has them: its root (qq: src/, written by the page writer with the map)
  const making = ["option", "draft", "page"].includes(sub);
  const store = draftsStore(cfg, { viteRoot: making ? await viteRootOf(cfg.root, { warn: (m) => console.warn(m) }) : null, by: typeof flags.by === "string" ? flags.by : "claude" });
  const rel = (f) => (f.startsWith(S.root) ? f.slice(S.root.length + 1) : f);
  const fail = (e) => { console.error(`${SLUG} ${sub}: ${e.message}`); return 2; };

  const made = async (d, selector = null) => {
    if (flags.json) { console.log(JSON.stringify(d, null, 2)); return 0; }
    const folder = rel(`${store.dir}/${d.id}`);
    const main = d.files.includes("section.html") ? "section.html" : "index.html";
    const at = await serverOf(typeof flags.url === "string" ? flags.url : null);
    console.log(d.kind === "page" ? `${SLUG} ${sub}: a new page «${d.name}» at ${d.page} (the layout of ${label(d.from || "")})` : `${SLUG} ${sub}: ${d.kind} «${d.name}» of ${label(d.page)}${d.section ? ` (the section ${d.section.path})` : ""}`);
    console.log(`  folder   ${folder}/`);
    console.log(`  edit     ${folder}/${main}${d.kind === "option" && d.section ? " (only this section; the rest of the page stays the site's own)" : ""}`);
    console.log(`  styles   ${folder}/style.css (optional: its own rules, scoped to its markup; linked last)`);
    console.log(`  see it   ${at || "http://localhost:5173/"}${d.href}${at ? "" : "  (when the dev server runs: npm run dev)"}`);
    console.log(`  check    npx site-kit ${SLUG} shoot --page draft:${d.id}${d.section ? ` --selector '${selector || d.section.path}'` : ""}`);
    console.log(`  the studio shows it next to ${d.kind === "page" ? "the board's pages, marked new" : "the original"}; keep or discard: site-kit ${SLUG} keep|discard ${d.id}`);
    return 0;
  };

  try {
    if (sub === "option") {
      const [page, a, b] = pos;
      if (page == null) { console.log(USAGE); return 2; }
      let section = typeof flags.section === "string" ? flags.section : null, name = typeof flags.name === "string" ? flags.name : null;
      if (pos.length >= 3) { section = section || a; name = name || b; }
      else if (a != null) {
        // two words: a selector, or the option's name? A word that names an element of the page is a selector; a bare
        // word that is also a class there is refused, so «option home hero» never quietly makes a whole-page option
        const html = store.readPage(normPage(page));
        const plain = !/[.#\[\]>:*]/.test(a);                              // no selector's punctuation: maybe words of a name
        let isSection = false;
        if (looksLikeSelector(a)) {
          try { store.sectionOf(html, normPage(page), a); isSection = true; }
          catch (e) { if (!plain || /matches \d+ elements/.test(e.message) || a.trim().split(/\s+/).every((w) => looksLikeSelector(w))) throw e; }
        }
        if (isSection) section = section || a;
        else {
          if (!section && !name && /^[\w-]+$/.test(a) && new RegExp(`class="[^"]*\\b${a}\\b`).test(html)) throw new Error(`«${a}»: a section (the selector .${a}) or the option's name? Say which: site-kit ${SLUG} option ${page || "home"} .${a}   or   site-kit ${SLUG} option ${page || "home"} --name ${a}`);
          name = name || a;
        }
      }
      return made(store.createOption(page, section, name), typeof section === "string" ? section : null);
    }
    if (sub === "draft") {
      if (pos[0] == null) { console.log(USAGE); return 2; }
      return made(store.createDraft(pos[0], pos[1] || (typeof flags.name === "string" ? flags.name : null)));
    }
    if (sub === "page") {
      if (!pos[0]) { console.log(USAGE); return 2; }
      return made(store.createPage(pos[0], pos[1] || (typeof flags.name === "string" ? flags.name : null), { from: typeof flags.from === "string" ? flags.from : null }));
    }
    if (sub === "options") {
      const page = pos[0] != null ? normPage(pos[0]) : null;
      const all = store.list().filter((d) => page == null || d.page === page);
      if (flags.json) { console.log(JSON.stringify(all, null, 2)); return 0; }
      if (!all.length) { console.log(`${SLUG} options: none${page != null ? ` of ${label(page)}` : ""} (${rel(store.dir)}/)`); return 0; }
      for (const d of all) console.log(row(d));
      return 0;
    }
    if (sub === "keep" || sub === "discard") {
      if (!pos.length) { console.log(USAGE); return 2; }
      for (const id of pos) {
        const r = store[sub](id);
        console.log(sub === "keep" ? `${SLUG} keep: ${id} is kept (make it real: site-kit ${SLUG} real)` : `${SLUG} discard: ${id} is gone${[r.ops ? `${r.ops} prototype op${r.ops > 1 ? "s" : ""}` : "", r.comments ? `${r.comments} comment${r.comments > 1 ? "s" : ""}` : ""].filter(Boolean).join(" and ").replace(/^(.+)$/, " (and its $1)")}`);
      }
      return 0;
    }
    if (sub === "need") {
      const [id, text] = pos;
      if (!id || (text == null && !flags.clear)) { console.log(USAGE); return 2; }
      const d = store.need(id, flags.clear ? null : text);
      console.log(`${SLUG} need: ${row(d)}`);
      return 0;
    }
  } catch (e) { return fail(e); }
  console.log(USAGE);
  return 2;
}
