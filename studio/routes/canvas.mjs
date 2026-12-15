// The canvas document's routes (CONTRACTS.md §11): its pages, a page's objects, ops on them (one undo step each), the
// pictures and videos placed on it, and the pages of Claude's free objects, served for a sandboxed iframe.
//
//   GET  canvas                          { pages: [CanvasPage + { count, virtual }], broken, gen }
//   GET  canvas/page?id=                 { page, objects }
//   POST canvas/ops { ops, label, by? }  { ok, pages, ids, gen } (one undo step)
//   POST canvas/asset { name, data }     { ok, src } (base64, 10 MB at most)
//   GET  canvas/free/<id>                a free object's page (CSP: nothing from outside the site)
//   GET  canvas/assets/<file>            a picture or a video of the canvas
import { readFileSync, existsSync } from "node:fs";
import { mimeOf } from "../server.mjs";

const BY = { claude: "Claude", tim: "Tim", studio: "studio" };

export default (ctx) => {
  const { json, canvas } = ctx;
  const freeHead = `<!doctype html><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0}</style>`;
  return {
    "GET canvas": async (req, res) => { const p = canvas.pages(); return json(res, 200, { pages: p.pages, broken: p.broken, gen: ctx.cgen(), dir: canvas.dir }); },
    "GET canvas/page": async (req, res, { q }) => {
      const p = canvas.page(q("id") || "");
      return p ? json(res, 200, { ...p, gen: ctx.cgen() }) : json(res, 404, { ok: false, error: `no canvas page ${q("id")}` });
    },
    // a picture of a canvas page as the studio draws it, fitted, without panels (`site-kit studio canvas shot`, §17)
    "GET canvas/shot": async (req, res, { q }) => {
      const id = q("page") || "";
      if (!canvas.page(id)) return json(res, 404, { ok: false, error: `no canvas page ${id}` });
      if (!ctx.shooter) return json(res, 503, { ok: false, error: "no browser for pictures in this studio" });
      const w = Math.min(4000, Math.max(320, +q("w") || 1600)), h = Math.min(4000, Math.max(240, +q("h") || 1000));
      const png = await ctx.shooter.canvasPage(ctx.S.route.replace(/^\//, ""), `canvas-page=${encodeURIComponent(id)}&bare`, w, h, { dpr: Math.min(3, Math.max(1, +q("dpr") || 2)) });
      if (!png) return json(res, 502, { ok: false, error: `no picture: ${ctx.shooter.why() || ctx.shooter.lastError() || "the browser failed"}` });
      res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
      return res.end(png);
    },
    // one object (a loose element's frame asks for its own: CONTRACTS.md §15)
    "GET canvas/object": async (req, res, { q }) => {
      const id = q("id") || "";
      const m = /^(site-[a-z0-9-]+)--\d+x\d+$/.exec(id);
      for (const p of canvas.pages().pages) {
        if (m && p.id !== m[1]) continue;
        const o = canvas.page(p.id)?.objects.find((x) => x.id === id);
        if (o) return json(res, 200, { object: o, gen: ctx.cgen() });
      }
      return json(res, 404, { ok: false, error: `no object ${id}` });
    },
    "POST canvas/ops": async (req, res, { body }) => {
      const by = BY[String(body.by || "studio").toLowerCase()] || "studio";
      const label = String(body.label || "Canvas").slice(0, 160);
      const r = await ctx.serial(() => {
        const out = canvas.apply(body.ops || [], { by });
        if (!out.ok) return out;
        for (const c of out.written) ctx.own.set(c.file, c.after);
        if (out.changed.length) ctx.record(label, out.changed, { by });
        return out;
      });
      if (!r.ok) return json(res, 400, { ok: false, error: r.error });
      if (r.written.length) ctx.canvasFiles(r.written.map((c) => c.file), by);
      return json(res, 200, { ok: true, pages: r.pages, ids: r.ids, gen: ctx.cgen(), history: ctx.history() });
    },
    "POST canvas/asset": async (req, res, { body }) => {
      if (typeof body.data !== "string") return json(res, 400, { ok: false, error: "send { name, data: base64 }" });
      const buf = Buffer.from(body.data.replace(/^data:[^,]*,/, ""), "base64");
      const r = canvas.asset(String(body.name || "asset.png"), buf);
      return json(res, r.ok ? 200 : 400, r.ok ? { ok: true, src: r.src } : r);
    },
    // a free object's page: anything a browser can draw, isolated: the studio shows it in an iframe with
    // sandbox="allow-scripts" (no same origin: it cannot reach the studio's page or its API), and the policy lets it
    // load nothing from outside the site
    "GET canvas/free": async (req, res, { url }) => {
      const id = url.pathname.split("/").pop();
      const html = canvas.free(id);
      if (html == null) return json(res, 404, { ok: false, error: `no free object ${id}` });
      const origin = `http://${req.headers.host}`;
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
        "content-security-policy": `default-src 'none'; script-src 'unsafe-inline' ${origin}; style-src 'unsafe-inline' ${origin}; img-src data: blob: ${origin}; font-src data: ${origin}; media-src data: blob: ${origin}; connect-src 'none'; form-action 'none'; base-uri 'none'; sandbox allow-scripts`,   // opened on its own too, it runs on no origin of the studio's
        "x-content-type-options": "nosniff",
      });
      return res.end(/<html[\s>]/i.test(html) ? html : freeHead + html);
    },
    "GET canvas/assets": async (req, res, { url }) => {
      const file = canvas.assetPath(url.pathname.split("/").pop());
      if (!file || !existsSync(file)) return json(res, 404, { ok: false, error: "no such asset" });
      // served on the studio's own origin: a picture never runs a script there (an svg could)
      res.writeHead(200, { "content-type": mimeOf(file), "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox" });
      return res.end(readFileSync(file));
    },
  };
};
