// site-kit studio comments [<id>] [--open] [--claude] [--page <page>] [--json]
// site-kit studio reply <id> "<text>" [--ops o-1,o-2] [--by <name>]
// site-kit studio done <id> ["<text>"] [--ops …]       site-kit studio resolve <id> ["<text>"]
// site-kit studio comment <page> "<text>" [--selector '<css>'] [--claude] [--by <name>]
// site-kit studio shoot --comment <id> [--out <file.png>] [--dpr <n>] [--url <dev server>] [--json]   (studio/cli.mjs)
//
// The comments on the canvas from the command line: plain files in the studio's own folder, design/studio/comments/
// (the adapter's studio.comments; studio/comments.mjs), so these work without a dev server; when one runs, its watcher
// shows every change on the open canvas at once. An agent's answers are by Claude unless --by says otherwise. A
// comment keeps what the person saw when they wrote it (CONTRACTS.md §16 `context`): `comments <id>` says it in words
// and `shoot --comment <id>` takes the picture of it (shootComment below). The guide: studio/guide/comments.md.
import { existsSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { settingsOf, SLUG, ROUTE } from "../settings.mjs";
import { commentsStore, CommentError, placeOf, pageOf } from "../comments.mjs";

const USAGE = `site-kit ${SLUG} comments [<id>] [--open] [--claude] [--page <page>] [--json]   the comments (one in full with its id)
site-kit ${SLUG} reply <id> "<text>" [--ops o-1,o-2] [--by <name>]       answer in its thread (by Claude by default)
site-kit ${SLUG} done <id> ["<text>"]                                    the change is made and checked
site-kit ${SLUG} resolve <id> ["<text>"]                                 settled without a change
site-kit ${SLUG} comment <page> "<text>" [--selector '<css>'] [--claude] [--by <name>]
  pages are written as in the adapter («catalog/», or «/» for the home page); a draft is draft:<id>
  these read and write the comments folder directly (design/studio/comments/, the adapter's studio.comments; a running
  dev server shows each change at once); --url is accepted and not needed
site-kit ${SLUG} shoot --comment <id> [--out <file.png>] [--dpr <n>] [--url <dev server>] [--json]
  a picture of what the person saw when they wrote it: the page at that frame's size, scrolled as it was, a held
  state held again; prints the file (default .site-kit/${SLUG}/shots/comments/<id>.png)`;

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
  if (String(p).startsWith("canvas:")) return `the canvas page ${String(p).slice(7)}`;
  if (String(p).startsWith("set:")) return `the component set ${String(p).slice(4)}`;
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

const canvasOf = (c) => c.where?.canvas || (String(c.page).startsWith("canvas:") ? String(c.page).slice(7) : null);

/** what the person saw when they wrote it (CONTRACTS.md §16 `context`), in words: the page and frame, the mode, the
 *  scroll, a held state, the zoom; and the command that takes its picture */
export function seenLines(S, c) {
  const x = c.context || null, out = [];
  const zoom = x?.zoom ? `, the canvas at ${Math.round(x.zoom * 100)} %` : "";
  const mode = x?.mode ? `, in ${x.mode} mode` : "";
  const canvas = canvasOf(c);
  if (canvas) out.push(`  seen: the canvas page ${canvas}${mode}${zoom}`);
  else if (x) {
    const path = x.path && x.path !== "/" + (x.page ?? c.page) ? ` at ${x.path}` : "";
    const size = x.w ? `, in a frame ${x.w}×${x.h}` : c.frame ? `, in a frame ${c.frame.w}×${c.frame.h}` : "";
    out.push(`  seen: ${pageName(S, x.page ?? c.page)}${path}${size}${mode}${zoom}`);
    if (x.scroll) out.push(`  scrolled to ${x.scroll.x}, ${x.scroll.y} (the page's own pixels, from its top left)`);
    if (x.state) out.push(`  held: ${x.state.state}, on ${placeOf({ anchor: x.state.anchor })}`);
  } else out.push(`  seen: not recorded (made from the command line or before comments kept it)${c.frame ? `; the frame was ${c.frame.w}×${c.frame.h}` : ""}`);
  out.push(`  see it: npx site-kit ${SLUG} shoot --comment ${c.id}${canvas ? "   (needs the studio running)" : ""}`);
  return out;
}

function full(S, store, c) {
  const a = c.anchor;
  const out = [
    `${c.id}  ${c.status}${c.forClaude ? "  for Claude" : ""}${c.kind ? `  ${c.kind}` : ""}`,
    `  file: ${store.rel}/${c.id}.json`,
    `  page: ${pageName(S, c.page)}${c.frame ? `, seen at ${c.frame.w}×${c.frame.h}` : ""}`,
    ...seenLines(S, c),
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
      if (page == null || !words.length) { console.error(`usage: ${USAGE.split("\n").slice(4, 6).join("\n")}`); return 2; }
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

// ── shoot --comment <id>: the picture of what the person saw (CONTRACTS.md §16) ──

// edit mode changes one thing in a frame's page: what takes the pointer (studio/app/pick.js); nothing it paints
const PICK = "*{pointer-events:auto!important}*::before,*::after{pointer-events:none!important}";

/** the page a comment's frame showed, as the shooter opens it: { page, query } (the address without its leading /) */
function addressOf(S, c) {
  const x = c.context || {};
  if (x.path) { const u = new URL(x.path, "http://x/"); return { page: u.pathname.replace(/^\/+/, ""), query: u.search }; }
  const p = x.page ?? c.page;
  if (String(p).startsWith("draft:")) return { page: `${ROUTE.slice(1)}draft/${String(p).slice(6)}/`, query: "" };   // redirects to the draft
  if (String(p).startsWith("set:")) return null;
  return { page: p, query: "" };
}

/** the screen: the frame's own size; else the size the comment names; else the widest of the adapter's up to a desktop's */
function screenOf(S, c) {
  const x = c.context || {};
  if (x.w > 0 && x.h > 0) return { w: x.w, h: x.h, from: "the frame's size" };
  if (c.frame?.w > 0) return { w: c.frame.w, h: c.frame.h, from: "the frame's size" };
  const z = S.sizes.filter((s) => s.w <= 1440).sort((a, b) => b.w - a.w)[0] || S.sizes[0] || { w: 1440, h: 900 };
  return { w: z.w, h: z.h, from: "no frame recorded: the widest screen up to 1440" };
}

/**
 * site-kit studio shoot --comment <id> [--out <file.png>] [--dpr <n>] [--url <dev server>] [--json]
 * A comment on a page: that page at the frame's size, scrolled as it was, in its mode, with a held state held again,
 * from a dev server of the site (a running one, else one started for the shot): the page's own applier holds the state
 * (`__skProto.hold`, CONTRACTS.md §18), so the studio need not be open. A comment on the canvas: the studio's picture of
 * that canvas page (`canvas shot`), which needs the studio running. Prints what it did, then the file. → exit code
 */
export async function shootComment(cfg, { id, out = null, dpr = 1, url = null, json = false } = {}) {
  const S = settingsOf(cfg), store = commentsStore(S);
  const say = json ? (m) => console.error(m) : (m) => console.log(m);
  const fail = (m, code = 1) => { console.error(`${SLUG} shoot --comment: ${m}`); return code; };
  let c;
  try { c = store.get(id); } catch (e) { return fail(e.message, 2); }
  if (!c) return fail(`no comment ${id} in ${store.rel}/`);
  dpr = Math.max(0.25, Math.min(3, +dpr || 1));
  const file = resolve(cfg.root, out || resolve(S.cache, "shots", "comments", `${c.id}.png`));
  const { serverOf } = await import("./canvas.mjs");
  const given = url ? url.replace(/\/?$/, "/") : process.env.SITE_KIT_STUDIO_URL ? process.env.SITE_KIT_STUDIO_URL.replace(/\/?$/, "/") : null;
  const write = (png, info) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, png);
    if (json) console.log(JSON.stringify({ id: c.id, file, ...info }));
    else console.log(file);
    return 0;
  };

  // a spot on a canvas page: the studio draws that page; only the running studio can
  const canvas = canvasOf(c);
  if (canvas) {
    const at = given || await serverOf(S, null);
    if (!at) return fail(`${c.id} is on the canvas page ${canvas}: its picture needs the studio running (npm run studio, or --url <its address>)`);
    const w = 1600, h = 1000;
    let r;
    try { r = await fetch(new URL(ROUTE + `api/canvas/shot?page=${encodeURIComponent(canvas)}&w=${w}&h=${h}&dpr=${dpr}`, at), { signal: AbortSignal.timeout(120000) }); }
    catch (e) { return fail(`the studio at ${at} did not answer (${e.message}): is it running? (npm run studio, or --url <its address>)`); }
    if (!r.ok) { let e = `${r.status}`; try { e = (await r.json()).error || e; } catch {} return fail(`the studio at ${at}: ${e}`); }
    const where = c.where?.canvas ? ` (the comment's spot is at ${Math.round(c.where.x)}, ${Math.round(c.where.y)} of the page)` : "";
    say(`${SLUG} shoot --comment: the canvas page ${canvas} through the studio at ${at}, fitted into ${w}×${h}, not at the zoom it was seen at${where}`);
    return write(Buffer.from(await r.arrayBuffer()), { canvas, w, h, dpr, server: at });
  }

  const addr = addressOf(S, c);
  if (!addr) return fail(`${c.id} is on a component set (${c.page}) and names no address: open it in the studio`);
  const z = screenOf(S, c), x = c.context || {};
  const mode = x.mode || "edit";
  let base = given || await serverOf(S, null), own = null;
  const { startVite } = await import("../cli.mjs");
  const { createShooter } = await import("../shooter.mjs");
  if (!base) { try { own = await startVite(cfg.root); base = own.url; say(`${SLUG} shoot --comment: started the dev server at ${base}`); } catch (e) { return fail(e.message); } }
  const shooter = createShooter(cfg, { baseUrl: () => base, log: (m) => { if (!m.startsWith("shooter: no browser")) console.error(m); } });
  let shot = null;
  try {
    shot = await shooter.withPage(addr.page, z.w, z.h, async (page) => {
      const r = await page.evaluate(async ({ scroll, state, anchor, edit, pick }) => {
        const P = window.__skProto || null;
        if (edit) { const st = document.createElement("style"); st.setAttribute("data-sk-studio", "pick"); st.textContent = pick; (document.head || document.documentElement).appendChild(st); }
        const findEl = (a) => { if (!a) return null; if (P && P.find) return P.find(document, a); try { return a.path ? document.querySelector(a.path) : null; } catch { return null; } };
        const el = findEl(anchor);
        if (scroll) window.scrollTo({ left: scroll.x, top: scroll.y, behavior: "instant" });
        else if (el) el.scrollIntoView({ block: "center", behavior: "instant" });
        let held = null;
        if (state) {
          if (!P || !P.hold) held = { ok: false, why: "the page has no studio applier (is the studio's plugin in the site's vite.config?)" };
          else held = P.hold(state.anchor, state.state) ? { ok: true } : { ok: false, why: "its element is not on the page now" };
        }
        // a state's transition (a hover's colour easing in) ends before the picture; so does anything finite that runs
        const run = () => document.getAnimations().filter((a) => a.playState === "running");
        for (const a of run()) { if (a instanceof CSSTransition) try { a.finish(); } catch {} }
        const t0 = performance.now();
        while (run().some((a) => { const t = a.effect?.getComputedTiming?.(); return t && Number.isFinite(t.endTime); }) && performance.now() - t0 < 1500) await new Promise((ok) => setTimeout(ok, 50));
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const b = el ? el.getBoundingClientRect() : null;
        return { reached: { x: Math.round(scrollX), y: Math.round(scrollY) }, held, found: anchor ? !!el : null, box: b ? { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) } : null, applier: !!P };
      }, { scroll: x.scroll || null, state: x.state || null, anchor: c.anchor || null, edit: mode === "edit", pick: PICK });
      return { ...r, png: await page.screenshot({ type: "png" }) };
    }, { dpr, query: addr.query });
  } finally {
    await shooter.close();
    if (own) await own.close();
  }
  if (!shot) return fail(`no picture: ${shooter.why() || shooter.lastError() || "the page did not load"}${shooter.why() ? `\n\n${shooter.explain()}` : ""}`);

  // what was applied, in words: never a picture that silently lacks what was asked
  const notes = [];
  const where = `/${addr.page}${addr.query}`;
  notes.push(`${where} at ${z.w}×${z.h}${dpr !== 1 ? ` (×${dpr})` : ""}, ${z.from}, ${mode} mode${mode === "edit" ? " (only what takes the pointer differs from live: the picture is the same)" : ""}, from ${base}`);
  if (x.scroll) notes.push(`scrolled to ${shot.reached.x}, ${shot.reached.y}${shot.reached.x !== x.scroll.x || shot.reached.y !== x.scroll.y ? ` (asked for ${x.scroll.x}, ${x.scroll.y}: the page is shorter or narrower now)` : ""}`);
  else notes.push(c.anchor ? (shot.found ? `no scroll recorded: the element scrolled into the middle (${shot.reached.x}, ${shot.reached.y})` : "no scroll recorded: the top of the page") : "no scroll recorded: the top of the page");
  if (x.state) notes.push(shot.held?.ok ? `held: ${x.state.state}, on ${placeOf({ anchor: x.state.anchor })}` : `NOT held: ${x.state.state} (${shot.held?.why || "?"}); the picture shows the element without it`);
  if (c.anchor) notes.push(shot.found ? `the element: ${placeOf(c)}, at ${shot.box.x}, ${shot.box.y}, ${shot.box.w}×${shot.box.h} in the picture (CSS pixels)` : `the element: ${placeOf(c)}, not found on the page now`);
  if (/[?&]sk-loose=/.test(addr.query)) notes.push("a loose element: its page at the object's size; on the canvas it is laid out at the width of the frame it came from");
  if (x.zoom) notes.push(`the canvas was at ${Math.round(x.zoom * 100)} %: the picture is at the page's own size`);
  for (const n of notes) say(`  ${n}`);
  return write(shot.png, { page: addr.page, query: addr.query, w: z.w, h: z.h, dpr, mode, server: base, scroll: shot.reached, state: x.state ? { state: x.state.state, held: !!shot.held?.ok, why: shot.held?.why || null } : null, element: c.anchor ? (shot.found ? shot.box : null) : undefined, notes });
}
