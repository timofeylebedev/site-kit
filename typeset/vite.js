// The typesetter as a Vite plugin (`import { typeset } from "site-kit/typeset/vite"`): where the lines of the page's
// texts may break, no-break spaces and word joiners by the language of each text (README.md). Letters you can see are
// never changed: what a proofreader would change (straight quotes, a hyphen for a dash, a look-alike letter) is listed
// when the site is built, and `site-kit typeset --lint <page>` shows it all.
//
//   typeset()                        the settings from cfg.typeset of the site's site-kit.config.mjs, if there is one
//   typeset({ pages, warn, lang, off, spacesOnly })
//     pages       which pages: file names (["index.html"]), a RegExp or a function (path) => boolean; default every page
//     warn        true (default): one line per page with findings, and again only when that page's findings change
//                 (the dev server rewrites pages on every template change and the studio's board loads a page in
//                 many frames: an unchanged page prints nothing again) · false: silent · "error": the build stops
//                 on a finding
//     lang, off, spacesOnly   as in typesetHtml (html.js)
import { relative } from "node:path";
import { typesetHtml, settings } from "./html.js";

// what a page's findings are, without where they are: a template edited above them moves their lines, not them
const signature = (findings) => findings.map((f) => `${f.check}|${f.text}|${f.fix ?? ""}`).sort().join("\n");

export function typeset(options) {
  let opts = options, root = process.cwd();
  const said = new Map();                                                 // page file → signature of the last line printed
  const wanted = (file) => {
    const pages = opts?.pages;
    if (!pages) return true;
    if (typeof pages === "function") return pages(file);
    if (pages instanceof RegExp) return pages.test(file);
    return [].concat(pages).some((p) => file === p || file.endsWith("/" + p));
  };
  return {
    name: "site-kit-typeset",
    async configResolved(config) {
      if (config?.root) root = config.root;
      if (opts) return;
      // no options given: the site's adapter, when the build runs in the site's root
      try { const { loadConfig } = await import("../lib/config.mjs"); opts = (await loadConfig()).typeset || {}; }
      catch { opts = {}; }
    },
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (!wanted(ctx.filename)) return html;
        const { html: out, report } = typesetHtml(html, settings(opts));
        const findings = report.flatMap((r) => r.findings);
        if (findings.length && opts?.warn === "error")
          throw new Error(`typeset: ${relative(process.cwd(), ctx.filename)} — ${findings.length} spots a proofreader would change (site-kit typeset --lint ${relative(process.cwd(), ctx.filename)})`);
        if (opts?.warn !== false) {
          const sig = signature(findings), was = said.get(ctx.filename);
          if (!findings.length) said.delete(ctx.filename);              // clean now: a finding that comes back is new
          else if (sig !== was) {
            said.set(ctx.filename, sig);
            // the page as its address names it (Vite's root): «catalog/index.html», not every page's «index.html»
            const file = relative(process.cwd(), ctx.filename), r = relative(root, ctx.filename);
            const page = r && !r.startsWith("..") ? r : file;
            console.warn(`typeset: ${page} — ${findings.length} spots a proofreader would change (site-kit typeset --lint ${file})`);
          }
        }
        return out;
      }
    }
  };
}
