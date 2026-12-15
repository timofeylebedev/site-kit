// Projects (comment 19; CONTRACTS.md §20): the person's sites, for the top bar's project menu. Each site keeps its own
// studio in its own dev server; opening another starts that site's studio if none runs, and the page goes there.
//
//   GET  api/projects                      { current, projects: [{ id, name, root, current, running: url | null, ok, why? }] }
//   POST api/projects/add     { root, name? }   → { ok, project }   a folder with site-kit.config.mjs and its packages
//   POST api/projects/open    { id }            → { ok, url, studio }   its studio, started for it if none runs
//   POST api/projects/remove  { id }            → { ok }   off the list (its files and its server are left alone)
import { createProjects, projectId } from "../projects.mjs";

export default function (ctx) {
  const P = () => ctx.projects || createProjects();
  const here = () => P().here(ctx.root, { name: ctx.cfg.name, url: ctx.baseUrl?.() || null });
  return {
    "GET projects": async (req, res) => {
      const current = here();
      return ctx.json(res, 200, { current, projects: await P().list(ctx.root) });
    },
    "POST projects/add": async (req, res, { body }) => {
      const r = P().add(body?.root, body?.name);
      return ctx.json(res, r.ok ? 200 : 400, r);
    },
    "POST projects/open": async (req, res, { body }) => {
      here();
      if (body?.id === projectId(ctx.root)) return ctx.json(res, 200, { ok: true, url: ctx.baseUrl?.() || null, studio: null, current: true });
      const r = await P().open(body?.id);
      if (!r.ok) return ctx.json(res, 400, r);
      return ctx.json(res, 200, { ...r, studio: new URL(ctx.S.route.replace(/^\//, ""), r.url).href });
    },
    "POST projects/remove": async (req, res, { body }) => {
      if (body?.id === projectId(ctx.root)) return ctx.json(res, 400, { ok: false, error: "this is the site open now" });
      const r = P().remove(body?.id);
      return ctx.json(res, r.ok ? 200 : 404, r);
    },
  };
}
