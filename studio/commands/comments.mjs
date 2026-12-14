// site-kit studio comments [<id>] [--open] [--claude] [--page <page>] [--json]
// site-kit studio reply <id> "<text>" [--ops o-1,o-2] [--by <name>]
// site-kit studio done <id> ["<text>"] [--ops …]       site-kit studio resolve <id> ["<text>"]
// site-kit studio comment <page> "<text>" [--selector '<css>'] [--claude] [--by <name>]
//
// The comments on the canvas from the command line: plain files in design/comments/ (studio/comments.mjs), so these
// work without a dev server; when one runs, its watcher shows every change on the open board at once. An agent's
// answers are by Claude unless --by says otherwise. The guide for an agent: studio/guide/comments.md.
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { settingsOf, SLUG } from "../settings.mjs";
import { commentsStore, CommentError, placeOf, pageOf } from "../comments.mjs";

const USAGE = `site-kit ${SLUG} comments [<id>] [--open] [--claude] [--page <page>] [--json]   the comments (one in full with its id)
site-kit ${SLUG} reply <id> "<text>" [--ops o-1,o-2] [--by <name>]       answer in its thread (by Claude by default)
site-kit ${SLUG} done <id> ["<text>"]                                    the change is made and checked
site-kit ${SLUG} resolve <id> ["<text>"]                                 settled without a change
site-kit ${SLUG} comment <page> "<text>" [--selector '<css>'] [--claude] [--by <name>]
  pages are written as in the adapter («catalog/», or «/» for the home page); a draft is draft:<id>
  these read and write design/comments/ directly (a running dev server shows each change at once); --url is accepted and not needed`;

const VALUED = ["ops", "by", "selector", "page", "url"];   // --url: accepted as every studio command takes it; comments are files and need no server
const FLAGS = ["open", "claude", "json", "help"];

/** positional words and --options; a valued option takes the next word, even one that starts with a dash */
export function parseArgs(args) {
  const pos = [], opt = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") { pos.push(...args.slice(i + 1)); break; }
    const m = /^--([a-z]+)(?:=(.*))?$/.exec(a);
    if (!m) { pos.push(a); continue; }
    const [, k, inline] = m;
    if (VALUED.includes(k)) {
      const v = inline ?? args[++i];
      if (v == null) throw new CommentError(`--${k} needs a value`);
      opt[k] = v;
    } else if (FLAGS.includes(k)) opt[k] = true;
    else throw new CommentError(`no option --${k}`);
  }
  return { pos, opt };
}

const when = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return "?";
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d.getDate()} ${M[d.getMonth()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const oneLine = (s, n = 100) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const pageName = (S, p) => {
  if (String(p).startsWith("draft:")) return p;
  const hit = S.pages.find((x) => x.path === p);
  return `${hit?.title || "?"} (/${p})`;
};

function brief(S, c) {
  const last = c.thread.at(-1) || {};
  const head = `${c.id}  ${c.status}${c.forClaude ? "  for Claude" : ""}${c.kind ? `  ${c.kind}` : ""}`;
  const where = `  ${pageName(S, c.page)} · ${placeOf(c)}`;
  const n = c.thread.length;
  const said = `  ${last.by || "?"}, ${when(last.at)}${n > 1 ? ` (${n} entries)` : ""}: ${oneLine(last.text)}`;
  return [head, where, said].join("\n");
}

function full(S, store, c) {
  const a = c.anchor;
  const out = [
    `${c.id}  ${c.status}${c.forClaude ? "  for Claude" : ""}${c.kind ? `  ${c.kind}` : ""}`,
    `  file: ${store.rel}/${c.id}.json`,
    `  page: ${pageName(S, c.page)}${c.frame ? `, seen at ${c.frame.w}×${c.frame.h}` : ""}`,
    `  on: ${placeOf(c)}`,
  ];
  if (a) {
    if (a.src) out.push(`  written at: ${a.src}`);
    if (a.k) out.push(`  key: ${a.k}${a.n ? ` (#${a.n + 1} of its kind)` : ""}`);
    for (const i of a.items || []) out.push(`  from data: ${i.ptr || "?"}${i.ik ? ` (${i.ik})` : ""}${S.sources?.[String(i.ptr || "").split("#")[0]] ? ` ← ${S.sources[String(i.ptr).split("#")[0]]}` : ""}`);
    if (a.path) out.push(`  css path: ${a.path}`);
    if (a.p) out.push(`  made by prototype op: ${a.p}`);
  }
  if (c.point) out.push(`  point: ${c.point.x}, ${c.point.y}`);
  if (c.request) {
    out.push(`  request: ${c.request}/ (read ${c.request}/request.md first)`);
    const shots = resolve(S.root, c.request, "shots");
    if (existsSync(shots)) { const f = readdirSync(shots).filter((x) => x.endsWith(".png")).sort(); if (f.length) out.push(`  pictures: ${f.length} in ${c.request}/shots/ (${f.slice(0, 3).join(", ")}${f.length > 3 ? ", …" : ""})`); }
  }
  if (c.ops?.length) out.push(`  prototype ops: ${c.ops.join(", ")}`);
  out.push("", "  thread:");
  for (const e of c.thread) {
    out.push(`  [${e.id}] ${e.by}, ${when(e.at)}${e.ops?.length ? ` (ops ${e.ops.join(", ")})` : ""}`);
    for (const l of String(e.text).split("\n")) out.push(`    ${l}`);
  }
  if (c.status === "open") out.push("", `  answer: npx site-kit ${SLUG} reply ${c.id} "<text>" [--ops o-…]   then: npx site-kit ${SLUG} done ${c.id}`);
  return out.join("\n");
}

export async function run(sub, args, cfg) {
  const S = settingsOf(cfg);
  const store = commentsStore(S);
  try {
    const { pos, opt } = parseArgs(args);
    if (opt.help) { console.log(USAGE); return 0; }

    if (sub === "comments") {
      if (pos[0]) {
        const c = store.get(pos[0]);
        if (!c) { console.error(`${SLUG} comments: no comment ${pos[0]} in ${store.rel}/`); return 1; }
        console.log(opt.json ? JSON.stringify(c, null, 2) : full(S, store, c));
        return 0;
      }
      const page = opt.page != null ? pageOf(S, opt.page) : null;
      const { comments, broken } = store.scan();
      const list = comments.filter((c) => (!opt.open || c.status === "open") && (!opt.claude || c.forClaude) && (page == null || c.page === page));
      if (opt.json) { console.log(JSON.stringify(list, null, 2)); return 0; }
      const what = [opt.open && "open", opt.claude && "for Claude", page != null && `on ${pageName(S, page)}`].filter(Boolean).join(", ");
      if (!list.length) console.log(`${SLUG} comments: none${what ? ` (${what})` : ""} in ${store.rel}/`);
      else console.log(`${list.length} comment${list.length === 1 ? "" : "s"}${what ? ` (${what})` : ""} in ${store.rel}/\n\n${list.map((c) => brief(S, c)).join("\n\n")}`);
      for (const b of broken) console.warn(`  ${b.file}: could not read it (${b.error})`);
      return 0;
    }

    if (sub === "reply") {
      const [id, ...words] = pos;
      if (!id || !words.length) { console.error(`usage: ${USAGE.split("\n")[1]}`); return 2; }
      const c = store.reply(id, { by: opt.by || "Claude", text: words.join(" "), ops: opt.ops });
      console.log(`${SLUG} reply: ${c.id} [${c.thread.at(-1).id}] by ${c.thread.at(-1).by} → ${store.rel}/${c.id}.json${c.status === "open" ? "" : ` (${c.status})`}`);
      return 0;
    }

    if (sub === "done" || sub === "resolve") {
      const [id, ...words] = pos;
      if (!id) { console.error(`usage: ${USAGE.split("\n")[sub === "done" ? 2 : 3]}`); return 2; }
      if (!store.get(id)) throw new CommentError(`no comment ${id} in ${store.rel}/`, 404);
      if (words.length) store.reply(id, { by: opt.by || "Claude", text: words.join(" "), ops: opt.ops });
      const c = store.status(id, sub === "done" ? "done" : "resolved");
      console.log(`${SLUG} ${sub}: ${c.id} is ${c.status}${c.request ? ` (and ${c.request}/request.json)` : ""}`);
      return 0;
    }

    if (sub === "comment") {
      const [page, ...words] = pos;
      if (page == null || !words.length) { console.error(`usage: ${USAGE.split("\n").slice(4).join("\n")}`); return 2; }
      // without a dev server nothing can find the element yet: the selector is kept as the anchor's CSS path, which
      // the studio resolves (CONTRACTS.md §2: the path is a fallback the anchor's finder tries)
      const sel = typeof opt.selector === "string" ? opt.selector.trim() : null;
      const p = pageOf(S, page);
      const anchor = sel ? { page: p, k: null, path: sel } : null;
      const c = store.create({ page: p, anchor, text: words.join(" "), by: opt.by || "Claude", forClaude: !!opt.claude });
      console.log(`${SLUG} comment: ${c.id} on ${pageName(S, c.page)}${sel ? ` at ${sel}` : ""}${c.forClaude ? ", for Claude" : ""} → ${store.rel}/${c.id}.json`);
      return 0;
    }

    console.log(USAGE);
    return 2;
  } catch (e) {
    if (e instanceof CommentError) { console.error(`${SLUG} ${sub}: ${e.message}`); return e.code === 404 ? 1 : 2; }
    throw e;
  }
}
