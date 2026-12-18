// The components page's route (CONTRACTS.md §6): every component of the site, harvested from its stylesheets, its
// component templates and the pages the dev server serves (studio/components.mjs).
//
//   GET components            { built, ms, files, pages, components, functions, sig, cached, storage, query }
//   GET components?fresh=1    harvested again whatever the files say
//   GET assets/icons          { icons: [{ name, file, svg }] }   the site's icon files (comment 24): every .svg in a
//                             folder named icons under src/ (or the adapter's studio.icons folders), the Assets tab's
//
// The harvest takes about half a second on qq (49 pages), so it is kept and built again only when a file it reads
// changed: a signature of the stylesheets, templates, scripts and pages (count, newest change, size), checked on every
// request. qq's dev server ignores the pages it writes, so the server's file watcher never hears about them; the
// signature does.
import { dirname, join, relative, basename } from "node:path";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { harvest, signatureOf } from "../components.mjs";

export default (ctx) => {
  const { S, cfg, json } = ctx;
  const P = cfg.paths || {};
  const options = { pagesDir: P.pages ?? dirname([].concat(P.styles || S.styles)[0]), scripts: [].concat(P.scripts || []), dist: P.dist || "dist" };
  let cache = null, building = null;
  const get = async (fresh) => {
    const sig = signatureOf(S, options);
    if (!fresh && cache && cache.sig === sig) return { ...cache, cached: true };
    if (building && building.sig === sig) return building.p;
    const p = harvest(S, options).then((r) => { cache = { ...r, sig }; return { ...cache, cached: false }; }).finally(() => { building = null; });
    building = { sig, p };
    return p;
  };
  /** the icon files: .svg in folders called icons (src/assets/icons on qq), at most 400, each at most 16 KB */
  const iconDirs = () => {
    const named = [].concat(cfg.studio?.icons || []).map((d) => join(S.root, d)).filter((d) => existsSync(d));
    if (named.length) return named;
    const out = [], walk = (dir, depth) => {
      if (depth > 5 || out.length > 20) return;
      let list = []; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const d of list) if (d.isDirectory() && !d.name.startsWith(".") && d.name !== "node_modules") {
        const p = join(dir, d.name);
        if (/^icons?$/i.test(d.name)) out.push(p); else walk(p, depth + 1);
      }
    };
    walk(join(S.root, "src"), 0);
    return out;
  };
  const clean = (svg) => svg.replace(/<\?xml[^>]*>|<!--[\s\S]*?-->/g, "").replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+="[^"]*"/gi, "").trim();
  return {
    "GET assets/icons": async (req, res) => {
      try {
        const icons = [];
        for (const dir of iconDirs()) for (const f of readdirSync(dir).sort()) {
          if (!f.endsWith(".svg") || icons.length >= 400) continue;
          const file = join(dir, f);
          if (statSync(file).size > 16384) continue;
          icons.push({ name: basename(f, ".svg"), file: relative(S.root, file), svg: clean(readFileSync(file, "utf8")) });
        }
        return json(res, 200, { icons });
      } catch (e) { return json(res, 500, { ok: false, error: e.message }); }
    },
    "GET components": async (req, res, { q }) => {
      // storage: what the site's audit puts into a browser before a page is measured (qq: a bag and favourites), so
      // the components page shows the parts a script draws from it (the bag's lines, its summary)
      try { return json(res, 200, { ...(await get(q("fresh") === "1")), storage: cfg.audit?.storage || null, query: S.query || "" }); }
      catch (e) { ctx.log(`${S.slug}: components: ${e.stack || e}`); return json(res, 500, { ok: false, error: e.message }); }
    },
  };
};
