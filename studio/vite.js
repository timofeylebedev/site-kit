// The studio as a Vite plugin: `import { studio } from "site-kit/studio/vite"`, then `plugins: [..., studio()]`. It
// lives on the site's own dev server (`npm run dev`) at /__studio/, and only there: `apply: "serve"` keeps it out of
// the production build, which does not change at all (the site's dist/ is the same with and without it).
//
//   studio()                 the settings from `studio` in the site's site-kit.config.mjs (studio/README.md)
//   studio({ root })         the site's root, when the dev server does not start there
//
// The page is plain ES modules served from the kit (studio/app/, scale/), with no Vite client: a full reload the site
// asks for (a template changed) reloads the frames, never the board, its zoom or its selection.
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { createServer, mimeOf } from "./server.mjs";
import { ROUTE, NAME } from "./settings.mjs";

const KIT = resolve(import.meta.dirname, "..");
const DIRS = { app: resolve(KIT, "studio/app"), scale: resolve(KIT, "scale") };

export function studio(options = {}) {
  let api = null, base = null, logger = console;
  const frames = new WeakSet();                                              // the HMR sockets of the studio's frames
  const ready = (async () => {
    const { loadConfig } = await import("../lib/config.mjs");
    return loadConfig(options.root || process.env.SITE_KIT_ROOT || process.cwd());
  })();
  ready.catch(() => {});                                                     // reported when the dev server starts
  return {
    name: "site-kit-studio",
    apply: "serve",
    // a stylesheet whose new values the studio set in its frames itself: invalidated (a reload has it), not sent to
    // those frames; every other page of the site (another tab, a phone) gets the update Vite would have sent
    async handleHotUpdate(ctx) {
      if (!api) return;
      const r = await api.hotUpdate(ctx.file, ctx.read);
      if (!r) return;
      const seen = new Set();
      const drop = (m) => { if (!m || seen.has(m)) return; seen.add(m); ctx.server.moduleGraph.invalidateModule(m, new Set(), ctx.timestamp, true); for (const i of m.importers || []) drop(i); };
      ctx.modules.forEach(drop);
      const updates = cssUpdates(ctx.modules, ctx.timestamp);
      if (updates.length) for (const c of ctx.server.ws.clients) if (!frames.has(c.socket)) c.send({ type: "update", updates });
      return r;
    },
    async configureServer(server) {
      logger = server.config.logger;
      let cfg;
      try { cfg = await ready; } catch (e) { logger.warn(`${NAME}: off (${e.message})`); return; }
      api = createServer(cfg, { baseUrl: () => base, log: (m) => logger.warn(m) });
      const setBase = () => { const u = server.resolvedUrls?.local?.[0]; if (u) base = u.replace(/\/?$/, "/"); };
      server.httpServer?.once("listening", () => setTimeout(() => {
        setBase();
        if (base) logger.info(`  ➜  ${NAME}: ${base.replace(/\/$/, "")}${ROUTE}`, { timestamp: false });
      }, 0));
      server.ws.on("site-kit:studio-frame", (_data, client) => { if (client?.socket) frames.add(client.socket); });
      server.watcher.add(api.watched());
      server.watcher.on("change", (f) => api.onFile(f));
      server.watcher.on("add", (f) => api.onFile(f));
      server.watcher.on("unlink", (f) => api.onFile(f));                    // a draft discarded by the CLI: the board hears it
      server.httpServer?.once("close", () => api.close());
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || "";
        if (url === ROUTE.slice(0, -1)) { res.writeHead(302, { location: ROUTE }); res.end(); return; }
        if (!url.startsWith(ROUTE)) return next();
        if (!base) setBase();
        const path = decodeURIComponent(url.slice(ROUTE.length).split("?")[0]);
        if (path.startsWith("api/")) return api.handle(req, res, path.slice(4));
        // drafts, options and new pages (CONTRACTS.md §7): studio/drafts.mjs serves them through Vite's own HTML transform
        if (path.startsWith("draft/")) {
          let drafts = null;
          try { drafts = await import("./drafts.mjs"); } catch (e) { if (e.code !== "ERR_MODULE_NOT_FOUND") logger.warn(`${NAME}: drafts: ${e.message}`); }
          if (drafts?.serve) return drafts.serve({ server, api, req, res, path: path.slice(6), cfg });
          res.writeHead(404); res.end("no drafts here yet"); return;
        }
        // the page and its modules: only files inside studio/app/ and scale/
        const [dir, ...rest] = path === "" ? ["app", "index.html"] : path.split("/");
        const root = DIRS[dir];
        const file = root && resolve(root, rest.join("/"));
        if (!file || !(file === root || file.startsWith(root + sep))) { res.writeHead(404); res.end("not found"); return; }
        try {
          let body = await readFile(file);
          if (file.endsWith("index.html")) body = Buffer.from(String(body).replaceAll("{{ROUTE}}", ROUTE).replaceAll("{{NAME}}", NAME));
          res.writeHead(200, { "content-type": mimeOf(file), "cache-control": "no-store" });
          res.end(body);
        } catch { res.writeHead(404); res.end("not found"); }
      });
    },
  };
}

/** the updates Vite sends for a changed stylesheet: each linked sheet that takes it in (a css-update, its link swapped),
 *  each sheet a script imports (a js-update: CSS modules accept themselves). The changed file itself, when another
 *  sheet @imports it, is not linked and gets no update of its own. */
export function cssUpdates(mods, timestamp) {
  const out = new Map(), seen = new Set();
  const base = { timestamp, explicitImportRequired: false, isWithinCircularImport: false };
  const up = (m) => {
    if (!m || seen.has(m)) return; seen.add(m);
    const url = m.url || "", importers = [...(m.importers || [])];
    const cssIn = importers.filter((i) => /\.css($|\?)/.test(i.url || ""));
    const jsIn = importers.filter((i) => !cssIn.includes(i));
    if (/[?&]direct\b/.test(url) || !importers.length) out.set(url, { type: "css-update", path: url, acceptedPath: url, ...base });
    if (jsIn.length) out.set(url + " js", { type: "js-update", path: url, acceptedPath: url, ...base });
    cssIn.forEach(up);
  };
  [...mods].forEach(up);
  return [...out.values()];
}
