// The components page's route (CONTRACTS.md §6): every component of the site, harvested from its stylesheets, its
// component templates and the pages the dev server serves (studio/components.mjs).
//
//   GET components            { built, ms, files, pages, components, functions, sig, cached, storage, query }
//   GET components?fresh=1    harvested again whatever the files say
//
// The harvest takes about half a second on qq (49 pages), so it is kept and built again only when a file it reads
// changed: a signature of the stylesheets, templates, scripts and pages (count, newest change, size), checked on every
// request. qq's dev server ignores the pages it writes, so the server's file watcher never hears about them; the
// signature does.
import { dirname } from "node:path";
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
  return {
    "GET components": async (req, res, { q }) => {
      // storage: what the site's audit puts into a browser before a page is measured (qq: a bag and favourites), so
      // the components page shows the parts a script draws from it (the bag's lines, its summary)
      try { return json(res, 200, { ...(await get(q("fresh") === "1")), storage: cfg.audit?.storage || null, query: S.query || "" }); }
      catch (e) { ctx.log(`${S.slug}: components: ${e.stack || e}`); return json(res, 500, { ok: false, error: e.message }); }
    },
  };
};
