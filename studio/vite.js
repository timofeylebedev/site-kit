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
const DIRS = { app: resolve(KIT, "studio/app"), scale: resolve(KIT, "scale"), kit: resolve(KIT, "studio") };
// the kit's own browser modules the page may load from studio/ itself (the rest of that folder is the server's)
const KIT_MODULES = new Set(["anchor.js", "contrast.js", "proto/ops.js"]);

/** the page a served HTML file is: "/catalog/index.html" → "catalog/"; a draft says so in a meta tag */
export function pageOf(html, path) {
  const m = /<meta name="sk-page" content="([^"]*)"/.exec(html);
  if (m) return m[1];
  return String(path || "/").split("?")[0].replace(/^\//, "").replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "/");
}
/** JSON that is safe inside a <script> element */
const scriptJSON = (v) => JSON.stringify(v).replace(/</g, "\\u003c");

export function studio(options = {}) {
  let api = null, base = null, logger = console;
  const frames = new WeakSet();                                              // the HMR sockets of the studio's frames
  const ready = (async () => {
    const { loadConfig } = await import("../lib/config.mjs");
    return loadConfig(options.root || process.env.SITE_KIT_ROOT || process.cwd());
  })();
  ready.catch(() => {});                                                     // reported when the dev server starts
  return [{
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
    // the prototype in every page the dev server serves (CONTRACTS.md §4): its payload and the applier, before </body>,
    // after the site's own HTML plugins; so the board, a plain tab and `shoot` all see what the prototype makes
    transformIndexHtml: {
      order: "post",
      async handler(html, hctx) {
        if (!api) return html;
        const page = pageOf(html, hctx.path || hctx.originalUrl);
        let data;
        try { data = await api.payload(page); } catch (e) { logger.warn(`${NAME}: the prototype for /${page}: ${e.message}`); return html; }
        const tags = `<script id="sk-proto-data" type="application/json">${scriptJSON(data)}</script><script src="${ROUTE}applier.js" data-route="${ROUTE}"></script>`;
        return /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, tags + "</body>") : html + tags;
      },
    },
    async configureServer(server) {
      logger = server.config.logger;
      let cfg;
      try { cfg = await ready; } catch (e) { logger.warn(`${NAME}: off (${e.message})`); return; }
      api = createServer(cfg, { baseUrl: () => base, log: (m) => logger.warn(m), hot: (data) => server.ws.send({ type: "custom", event: "site-kit:proto", data }) });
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
        // a draft, an option or a new page at its page's own address, /<page>?sk-draft=<id> (CONTRACTS.md §7)
        const atPage = !url.startsWith(ROUTE) && /[?&]sk-draft=/.test(url);
        if (!url.startsWith(ROUTE) && !atPage) return next();
        if (!base) setBase();
        // a malformed escape (/__studio/%) throws here, inside an async middleware: answered, never thrown
        let path = null;
        if (!atPage) try { path = decodeURIComponent(url.slice(ROUTE.length).split("?")[0]); } catch { res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }); res.end("a malformed address"); return; }
        if (path?.startsWith("api/")) return api.handle(req, res, path.slice(4));
        // drafts, options and new pages (CONTRACTS.md §7): studio/drafts.mjs serves them through Vite's own HTML transform
        if (atPage || path.startsWith("draft/")) {
          let drafts = null;
          try { drafts = await import("./drafts.mjs"); } catch (e) { if (e.code !== "ERR_MODULE_NOT_FOUND") logger.warn(`${NAME}: drafts: ${e.message}`); }
          if (drafts?.serve) return drafts.serve({ server, api, req, res, path: atPage ? null : path.slice(6), cfg });
          res.writeHead(404); res.end("no drafts here yet"); return;
        }
        // the applier, as one classic script: anchor.js (its exports dropped) and app/applier.js, in one scope
        if (path === "applier.js") {
          // with the panels' parts (CONTRACTS.md §18, comment 47): a state held in a frame, a data cell changed; and a loose
          // element alone in its frame (§15)
          const opt = (f) => readFile(resolve(DIRS.app, f), "utf8").catch(() => "");
          const [anchor, applier, hold, data, loose, media] = await Promise.all([readFile(resolve(DIRS.kit, "anchor.js"), "utf8"), readFile(resolve(DIRS.app, "applier.js"), "utf8"), opt("applier-hold.js"), opt("applier-data.js"), opt("applier-loose.js"), opt("applier-media.js")]);
          const plain = (t) => t.replace(/^export\s+(?=(const|function|let|async\s+function|class)\b)/gm, "");
          res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
          res.end(`(function () {\n${plain(anchor)}\n${plain(hold)}\n${plain(data)}\n${plain(loose)}\n${plain(media)}\n${applier}\n})();\n`);
          return;
        }
        // the page and its modules: only files inside studio/app/ and scale/, and the kit's browser modules
        const [dir, ...rest] = path === "" ? ["app", "index.html"] : path.split("/");
        const root = DIRS[dir];
        const file = root && (dir !== "kit" || KIT_MODULES.has(rest.join("/"))) && resolve(root, rest.join("/"));
        if (!file || !(file === root || file.startsWith(root + sep))) { res.writeHead(404); res.end("not found"); return; }
        try {
          let body = await readFile(file);
          if (file.endsWith("index.html")) body = Buffer.from(String(body).replaceAll("{{ROUTE}}", ROUTE).replaceAll("{{NAME}}", NAME));
          res.writeHead(200, { "content-type": mimeOf(file), "cache-control": "no-store" });
          res.end(body);
        } catch { res.writeHead(404); res.end("not found"); }
      });
    },
  }, buildGuard()];
}

/** The build's guard (changes no byte of a build): a page that carries the source map's attributes was written by a
 *  dev server (a site that writes its pages, as qq does, rewrites them when its data changes, and a build started while
 *  the dev server runs can read them half-way). Such a page never ships: the build stops and says what to do. */
const SOURCE_MAP_ATTR = /<[a-z][^>]*\sdata-sk(?:-k|-item|-ik)?="/i;
export function buildGuard() {
  return {
    name: "site-kit-studio-guard",
    apply: "build",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (SOURCE_MAP_ATTR.test(html)) throw new Error(`${ctx.path}: this page was written by the dev server with the studio's source map (data-sk attributes). Stop the dev server, or let it finish rewriting the pages, and run the build again.`);
      },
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
