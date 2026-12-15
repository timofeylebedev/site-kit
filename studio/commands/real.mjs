// site-kit studio real [--plan] [ids…] [--url <dev server>] [--json]
// site-kit studio real check <comment id> [--url <dev server>] [--json]
//
// «Make it real» from the command line, for Tim in a terminal and for an agent working on a request:
//   --plan          what will change, in words (all of the prototype, or the ops and kept options named)
//   (no --plan)     token ops written and built by the studio; the rest becomes a request and a comment for Claude
//   check <id>      the code checked in a browser against the prototype; equal → those ops leave the prototype
//
// The writes go through the dev server (one writer of the prototype, one journal, the board updated live): a
// running one (--url, SITE_KIT_STUDIO_URL, or the usual addresses), else one started here for the run, as shoot does.
// --plan needs no server: it reads the prototype's file.
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { options, NeedError } from "../../lib/config.mjs";
import { settingsOf, ROUTE, SLUG } from "../settings.mjs";
import { findServer, startVite, studioUrls } from "../cli.mjs";
import { plan, keptOptions } from "../proto/real.mjs";

const USAGE = `site-kit ${SLUG} real [--plan] [ids…] [--url <dev server>] [--json]
  make the prototype (or the ops named) real: tokens written by the studio, a request for Claude for the rest
site-kit ${SLUG} real check <comment id> [--url <dev server>] [--json]
  check Claude's code against the prototype; equal → those ops leave the prototype and the comment is done`;

const URLS = ["http://localhost:5173/", "http://localhost:5174/", "http://127.0.0.1:5173/", "http://localhost:4173/"];

async function server(cfg, opt) {
  const given = typeof opt("url") === "string" ? opt("url") : process.env.SITE_KIT_STUDIO_URL || null;
  if (given) return { url: given.replace(/\/?$/, "/"), close: async () => {} };
  const url = await findServer([...studioUrls(cfg.root), ...URLS], cfg.root);
  if (url) return { url, close: async () => {} };
  const own = await startVite(cfg.root);
  console.error(`${SLUG} real: started the dev server at ${own.url}`);
  return own;
}

async function call(base, method, path, body) {
  const r = await fetch(new URL(ROUTE + "api/" + path, base), method === "GET" ? {} : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
  let out; try { out = await r.json(); } catch { out = { ok: false, error: `${r.status} ${r.statusText}` }; }
  if (r.status === 404 && /no such endpoint/.test(out.error || "")) out.error = "the dev server's studio has no «make it real» (an older kit?)";
  return out;
}

export async function run(sub, args, cfg) {
  const opt = options(args, ["url"]);
  const words = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--url");
  const asJson = !!opt("json");
  const S = settingsOf(cfg);
  if (words[0] === "help" || opt("help")) { console.log(USAGE); return 0; }

  if (words[0] === "check") {
    const id = words[1];
    if (!id) { console.error(USAGE); return 2; }
    const srv = await server(cfg, opt);
    try {
      const r = await call(srv.url, "POST", "real/check", { comment: id });
      if (asJson) console.log(JSON.stringify(r, null, 2));
      else console.log(r.text || r.error || JSON.stringify(r));
      return r.ok ? 0 : 1;
    } finally { await srv.close(); }
  }

  const ids = words;
  if (opt("plan")) {
    // read-only: the prototype's file as it is, no server needed
    const file = resolve(S.root, S.prototype, "prototype.json");
    let ops = [];
    if (existsSync(file)) { try { ops = JSON.parse(readFileSync(file, "utf8")).ops || []; } catch (e) { throw new NeedError(`${S.prototype}/prototype.json: ${e.message}`); } }
    const picked = ids.length ? ops.filter((o) => ids.includes(o.id)) : ops;
    const P = await plan(S, picked, { options: keptOptions(S, ids) });
    if (asJson) console.log(JSON.stringify({ items: P.items, groups: P.groups }, null, 2));
    else process.stdout.write(P.text);
    const unknown = ids.filter((id) => !picked.some((o) => o.id === id) && !P.items.some((i) => i.id === id));
    if (unknown.length) console.error(`${SLUG} real: not in the prototype: ${unknown.join(", ")}`);
    return unknown.length ? 1 : 0;
  }

  const srv = await server(cfg, opt);
  try {
    const r = await call(srv.url, "POST", "real/start", { ids });
    if (asJson) { console.log(JSON.stringify(r, null, 2)); return r.ok ? 0 : 1; }
    if (!r.ok) { console.error(`${SLUG} real: ${r.message || r.error}`); return 1; }
    const t = r.tokens || {};
    if (t.written?.length) console.log(`Tokens written and built (${t.removed.length} op${t.removed.length === 1 ? "" : "s"} out of the prototype):\n${t.written.map((e) => `  ${e.file} ${e.path}: ${JSON.stringify(e.from)} → ${JSON.stringify(e.to)}`).join("\n")}`);
    if (r.request?.id) {
      console.log(`A request for Claude: ${r.request.dir}/request.md (${r.request.ops.length + (r.request.options?.length || 0)} change${r.request.ops.length + (r.request.options?.length || 0) === 1 ? "" : "s"}, ${r.request.pictures} picture${r.request.pictures === 1 ? "" : "s"}${r.request.expect ? "" : `; not measured: ${r.request.why}`})`);
      console.log(`The comment: ${S.comments}/${r.request.comment}.json — when the code is written: site-kit ${SLUG} real check ${r.request.comment}`);
    }
    if (!t.written?.length && !r.request?.id) console.log("Nothing changed.");
    return 0;
  } finally { await srv.close(); }
}
