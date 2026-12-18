// site-kit studio shoot [board] [--selector <css>] [--page <path|draft:id>] [--url <dev server>] [--out <dir>] [--dpr <n>] [--full]
// site-kit studio shoot --comment <id> [--out <file.png>] [--dpr <n>] [--url <dev server>] [--json]   (commands/comments.mjs)
//
// Every frame of a board as a PNG, the way the studio shows it: each page at each of the board's screens, in a
// headless Chromium, from the site's dev server. With --selector, the picture is of that element in every frame
// (a margin around it), as «Send to Claude» takes them; a frame where it is not found is listed, not failed. Writes
// <out>/<page>--<w>x<h>.png, a contact sheet (sheet.png, when sharp is installed) and index.json, under
// .site-kit/studio/shots/<board>/ by default. This is how an agent checks a change it made for a request.
//
// The dev server: --url, else a running one found at the usual addresses (it answers the studio's api/state), else
// one started here for the run (the site's own Vite, with its own vite.config; run the site's predev step first if
// its pages are generated, as qq's are: `npm run predev`).
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { options, NeedError } from "../lib/config.mjs";
import { settingsOf, boardsOf, boardOf, ROUTE, SLUG } from "./settings.mjs";
import { createShooter } from "./shooter.mjs";
import { homeDir } from "./projects.mjs";

const USAGE = `site-kit ${SLUG} shoot [board] [--selector <css>] [--page <path|draft:id>] [--url <dev server>] [--out <dir>] [--dpr <n>] [--full]
  every frame of a board (design/boards/<board>.json; default: the adapter's studio.board) as PNGs
site-kit ${SLUG} shoot --comment <id> [--out <file.png>] [--dpr <n>] [--url <dev server>] [--json]
  what the person saw when they wrote that comment: its page at the frame's size, scrolled as it was, a held state
  held again (a dev server is enough; a comment on the canvas needs the studio running); prints the file`;

const slugOf = (page) => (page.replace(/\/$/, "").replace(/[^a-z0-9]+/gi, "-") || "home").toLowerCase();

/** where this site's studio may be answering: the address it recorded when it started (~/.site-kit/studio/running.json),
 *  then every port the start may take (5173 and the nine after it) */
export function studioUrls(root) {
  const out = [];
  if (process.env.SITE_KIT_STUDIO_URL) out.push(process.env.SITE_KIT_STUDIO_URL.replace(/__studio\/?$/, "").replace(/\/?$/, "/"));
  try { const all = JSON.parse(readFileSync(join(homeDir(), "running.json"), "utf8")); let r = resolve(root); try { r = realpathSync(r); } catch {} if (all[r]?.url) out.push(all[r].url.replace(/__studio\/?$/, "")); } catch {}
  for (let p = 5173; p < 5183; p++) out.push(`http://localhost:${p}/`);
  out.push("http://127.0.0.1:5173/");
  return [...new Set(out)];
}

const real = (p) => { let r = resolve(p); try { r = realpathSync(r); } catch {} return r; };
/** the same site: a studio's api/state names its root; one that names another folder is another site's studio */
export const sameRoot = (a, b) => !a || !b || real(a) === real(b);

/** the first address where a studio answers; given the site's root, only this site's studio (another site's, or the
 *  main checkout's while working in a git worktree of it, is passed over) */
export async function findServer(urls, root = null) {
  for (const u of urls) {
    try {
      const r = await fetch(new URL(ROUTE + "api/state", u), { signal: AbortSignal.timeout(1500) });
      if (!r.ok) continue;
      if (root) { let st = {}; try { st = await r.json(); } catch {} if (!sameRoot(st.root, root)) continue; }
      return u;
    } catch {}
  }
  return null;
}

export async function startVite(root) {
  const req = createRequire(join(root, "package.json"));
  let vite;
  try { vite = await import(req.resolve("vite")); } catch { throw new NeedError(`${SLUG} shoot: no running dev server and no vite in the site; pass --url`); }
  // the site's own config decides the root (qq serves src/); a root given here would override it
  // a site whose pages are generated before the dev server (qq's predev) gets them generated, as `npm run dev` would
  let pkg = {}; try { pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")); } catch {}
  if (pkg.scripts?.predev) {
    const r = spawnSync("npm", ["run", "--silent", "predev"], { cwd: root, stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32" });
    if (r.status !== 0) throw new Error(`the site's predev step failed (npm run predev, exit ${r.status})`);
  }
  const configFile = ["vite.config.js", "vite.config.mjs", "vite.config.ts", "vite.config.mts"].map((f) => join(root, f)).find((f) => existsSync(f));
  const server = await vite.createServer({ ...(configFile ? { configFile } : { root }), logLevel: "error", server: { port: 0, strictPort: false, open: false } });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0];
  if (!url) { await server.close(); throw new NeedError(`${SLUG} shoot: the dev server did not say its address`); }
  return { url: url.replace(/\/?$/, "/"), close: () => server.close() };
}

async function sheetOf(root, shots, file, { elements = false, dpr = 1 } = {}) {
  let sharp;
  try { sharp = (await import(createRequire(join(root, "package.json")).resolve("sharp"))).default; } catch { return false; }
  const ok = shots.filter((s) => s.png);
  if (!ok.length) return false;
  // one fixed scale for every picture (½ for elements, ⅛ for screens, per CSS pixel), so sizes compare across frames
  // and between two runs: a sheet before a change and one after it are the same scale
  const GAP = 16, LABEL = 22, LW = elements ? 150 : 64;
  const metas = await Promise.all(ok.map((s) => sharp(s.png).metadata()));
  const f = (elements ? 0.5 : 0.125) / dpr;
  const thumbs = await Promise.all(ok.map(async (s, i) => {
    const tw = Math.max(1, Math.round(metas[i].width * f)), th = Math.max(1, Math.round(metas[i].height * f));
    return { ...s, buf: await sharp(s.png).resize({ width: tw, height: th }).png().toBuffer(), tw, th };
  }));
  const pages = [...new Set(thumbs.map((t) => t.page))];
  const rows = pages.map((p) => thumbs.filter((t) => t.page === p));
  const rowW = rows.map((r) => r.reduce((a, t) => a + Math.max(t.tw, LW) + GAP, GAP));
  const svgText = (text, w, size, fill) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${LABEL}"><text x="0" y="15" font-family="sans-serif" font-size="${size}" fill="${fill}">${String(text).replace(/[&<>]/g, "")}</text></svg>`);
  const rowH = rows.map((r) => LABEL + Math.max(...r.map((t) => t.th)) + LABEL);   // the page's title, the sizes, the pictures
  const width = Math.max(...rowW), height = GAP + rowH.reduce((a, b) => a + b + GAP, 0);
  const comp = [];
  let y = GAP;
  rows.forEach((r, i) => {
    comp.push({ input: svgText(`${r[0].title} · /${r[0].page}`, Math.max(200, rowW[i] - 2 * GAP), 13, "#fff"), left: GAP, top: y });
    let x = GAP;
    for (const t of r) {
      comp.push({ input: svgText(`${t.w}×${t.h}${t.box ? ` · ${Math.round(t.box.width)}×${Math.round(t.box.height)}` : ""}${t.font ? ` · ${t.font}` : ""}`, Math.max(t.tw, LW), 12, "#aaa"), left: x, top: y + LABEL });
      comp.push({ input: t.buf, left: x, top: y + 2 * LABEL });
      x += Math.max(t.tw, LW) + GAP;
    }
    y += rowH[i] + GAP;
  });
  await sharp({ create: { width, height, channels: 3, background: "#1e1e1e" } }).composite(comp).png().toFile(file);
  return true;
}

// the other commands live in studio/commands/<file>.mjs, each `export async function run(sub, args, cfg) → exit code`
// (CONTRACTS.md §7): comments, drafts and options, «make it real», the prototype
export const COMMANDS = { comments: "comments", reply: "comments", done: "comments", resolve: "comments", comment: "comments",
  option: "drafts", options: "drafts", draft: "drafts", page: "drafts", keep: "drafts", discard: "drafts", need: "drafts",
  real: "real", proto: "proto", style: "proto", token: "proto", text: "proto", hovercheck: "hovercheck",
  start: "start", history: "history", restore: "history", canvas: "canvas", projects: "projects" };

export async function run(args, cfg) {
  const [sub, ...rest] = args;
  if (COMMANDS[sub]) {
    let mod;
    try { mod = await import(`./commands/${COMMANDS[sub]}.mjs`); } catch (e) { if (e.code !== "ERR_MODULE_NOT_FOUND") throw e; console.error(`${SLUG} ${sub}: not here yet`); return 2; }
    return mod.run(sub, rest, cfg);
  }
  if (sub !== "shoot") {
    // every command's usage, each from its own module (a module prints its usage for --help)
    console.log(USAGE + "\n");
    const firsts = [...new Map(Object.entries(COMMANDS).map(([s, m]) => [m, s])).entries()];
    for (const [m, s] of firsts) { try { const mod = await import(`./commands/${m}.mjs`); await mod.run(s, ["--help"], cfg); console.log(""); } catch {} }
    console.log(`For an agent: node_modules/site-kit/${SLUG}/guide/README.md (then comments.md, drafts.md, real.md, canvas.md there)`);
    return sub && sub !== "help" && sub !== "--help" ? 2 : 0;
  }
  const opt = options(rest, ["selector", "url", "out", "dpr", "page", "comment"]);
  // --comment <id>: what the person saw when they wrote it, one picture (commands/comments.mjs); --out is a file here
  if (opt("comment") !== undefined) {
    const { shootComment } = await import("./commands/comments.mjs");
    return shootComment(cfg, { id: opt("comment"), out: typeof opt("out") === "string" ? opt("out") : null, dpr: opt("dpr", "1"), url: typeof opt("url") === "string" ? opt("url") : null, json: !!opt("json") });
  }
  const S = settingsOf(cfg);
  const id = rest[0] && !rest[0].startsWith("--") ? rest[0] : S.board;
  const all = boardsOf(S);
  if (!all[id]) { console.error(`${SLUG} shoot: no board «${id}» (${Object.keys(all).join(", ")}; ${S.boards}/)`); return 2; }
  if (all[id].error) { console.error(`${SLUG} shoot: ${S.boards}/${id}.json: ${all[id].error}`); return 2; }
  const board = boardOf(S, all[id]);
  // --page a[,b]: these pages instead of the board's; draft:<id> is a draft, an option or a new page (CONTRACTS.md §7)
  if (typeof opt("page") === "string") board.pages = opt("page").split(",").map((p) => p.trim()).map((p) => (p.startsWith("draft:") ? `${ROUTE.slice(1)}draft/${p.slice(6)}/` : p === "home" ? "" : p.replace(/^\/+/, "")));
  if (!board.pages.length || !board.sizes.length) { console.error(`${SLUG} shoot: the board «${id}» has no pages or no screens the adapter knows`); return 2; }
  const selector = typeof opt("selector") === "string" ? opt("selector") : null;
  const dpr = Math.max(0.25, Math.min(3, parseFloat(opt("dpr", "1")) || 1));
  const full = !!opt("full");
  const out = resolve(cfg.root, typeof opt("out") === "string" ? opt("out") : join(S.cache, "shots", id));

  let url = typeof opt("url") === "string" ? opt("url").replace(/\/?$/, "/") : null, own = null;
  if (!url) url = await findServer(studioUrls(cfg.root), cfg.root);
  if (!url) { own = await startVite(cfg.root); url = own.url; console.log(`${SLUG} shoot: started the dev server at ${url}`); }
  else console.log(`${SLUG} shoot: the dev server at ${url}`);

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  // a missing browser is said once, at the end, with its command
  const shooter = createShooter(cfg, { baseUrl: () => url, log: (m) => { if (!m.startsWith("shooter: no browser")) console.warn(m); } });
  const t0 = Date.now();
  const shots = [];
  try {
    const jobs = [];
    for (const page of board.pages) for (const z of board.sizes) {
      const title = (S.pages.find((p) => p.path === page) || {}).title || page || "Home";
      const name = `${slugOf(page)}--${z.w}x${z.h}.png`;
      jobs.push((async () => {
        const r = selector ? await shooter.element(page, z.w, z.h, selector, { dpr, pad: 24 }) : { png: await shooter.screen(page, z.w, z.h, { dpr, full }), found: null };
        const shot = { page, title, w: z.w, h: z.h, file: r && r.png ? name : null, png: r && r.png, missing: r && r.png ? null : !r || r.found == null ? shooter.why() || shooter.lastError() || "the page did not load" : r.found === false ? "not found" : "hidden (no size)", box: r?.box || null, font: r?.font || null, all: r?.all || null };
        if (shot.png) writeFileSync(join(out, name), shot.png);
        shots.push(shot);
        process.stdout.write(shot.file ? "." : "x");
      })());
    }
    await Promise.all(jobs);
    process.stdout.write("\n");
  } finally {
    await shooter.close();
    if (own) await own.close();
  }
  const order = (s) => board.pages.indexOf(s.page) * 1000 + board.sizes.findIndex((z) => z.w === s.w && z.h === s.h);
  shots.sort((a, b) => order(a) - order(b));
  const sheet = await sheetOf(cfg.root, shots, join(out, "sheet.png"), { elements: !!selector, dpr }).catch((e) => { console.warn(`${SLUG} shoot: no contact sheet (${e.message})`); return false; });
  const index = { board: id, name: board.name, selector, dpr, url, at: new Date().toISOString(), ms: Date.now() - t0, sheet: sheet ? "sheet.png" : null, shots: shots.map(({ png, ...s }) => s) };
  writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 2) + "\n");
  const missed = shots.filter((s) => !s.file);
  const rel = out.startsWith(cfg.root) ? out.slice(cfg.root.length + 1) : out;
  console.log(`${SLUG} shoot: ${shots.length - missed.length} of ${shots.length} frames of «${id}»${selector ? ` (${selector})` : ""} in ${((Date.now() - t0) / 1000).toFixed(1)} s → ${rel}/${sheet ? " (sheet.png: all of them on one picture)" : ""}`);
  if (selector) for (const page of board.pages) {
    const row = shots.filter((x) => x.page === page && x.file);
    if (!row.length) continue;
    console.log(`  ${row[0].title}: ${row.map((x) => `${x.w}×${x.h} ${x.font || "?"} (${Math.round(x.box.width)}×${Math.round(x.box.height)})`).join(" · ")}`);
    // the first one is pictured; the rest are counted: how many take more than one line at each screen
    const all = row.filter((x) => x.all);
    if (all.length) console.log(`    every match: ${all.map((x) => `${x.w}×${x.h} ${x.all.shown}${x.all.multi ? `, ${x.all.multi} on ${x.all.most > 2 ? "2–" + x.all.most : 2} lines` : ""}`).join(" · ")}`);
  }
  // no browser: once, in full, with the command (not the same long line under every frame)
  const why = shooter.why(), nobrowser = why ? missed.filter((m) => m.missing === why) : [];
  for (const m of missed) if (!nobrowser.includes(m)) console.log(`  ${m.title} ${m.w}×${m.h}: ${m.missing}`);
  if (nobrowser.length) console.log(`  ${nobrowser.length} frames without a picture: no browser.\n\n${shooter.explain().replace(/^(?!\s*$)/gm, "  ")}\n`);
  return missed.length === shots.length ? 1 : 0;
}

