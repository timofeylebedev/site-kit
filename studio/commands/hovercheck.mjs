// site-kit studio hovercheck [--url <dev server>] [--pages home,catalog/] [--sizes 390x844,…] [--out <dir>]
//                            [--steps <n>] [--no-click] [--no-deep]
// Every element of every page, at every screen, hovered and clicked through the studio's canvas, before and after
// scrolling: the outline must land on it (studio/hovercheck.mjs says how it is judged). Exit 1 on any failure.
import { options } from "../../lib/config.mjs";
import { SLUG } from "../settings.mjs";
import { findServer, startVite } from "../cli.mjs";
import { hovercheck, parsePages, parseSizes, outDir } from "../hovercheck.mjs";

const USAGE = `site-kit ${SLUG} hovercheck [--url <dev server>] [--pages home,catalog/] [--sizes 390x844,1440x900] [--out <dir>] [--steps <n>] [--no-click] [--no-deep]
  hover and click every element of every page at every screen, through the studio, before and after scrolling`;

export async function run(sub, args, cfg) {
  if (args.includes("--help")) { console.log(USAGE); return 0; }
  const opt = options(args, ["url", "pages", "sizes", "out", "steps", "wheel"]);
  let url = typeof opt("url") === "string" ? opt("url").replace(/\/?$/, "/") : null, own = null;
  if (!url) url = await findServer(["http://localhost:5173/", "http://localhost:5174/", "http://127.0.0.1:5173/"]);
  if (!url) { own = await startVite(cfg.root); url = own.url; console.log(`${SLUG} hovercheck: started the dev server at ${url}`); }
  else console.log(`${SLUG} hovercheck: the dev server at ${url}`);
  const out = outDir(cfg, opt("out"));
  try {
    const r = await hovercheck(cfg, { url, pages: parsePages(opt("pages")), sizes: parseSizes(opt("sizes")), out, steps: +opt("steps", 40) || 40, wheel: +opt("wheel", 6) || 6, click: !opt("no-click"), deep: !opt("no-deep") });
    const s = r.summary;
    console.log(`\n${r.ok ? "✓" : "✗"} ${s.frames} frames, ${s.elements} elements: hover ${s.hover}/${s.tested}, click ${s.click}/${s.tested}, outline after a scroll ${s.wheel.ok}/${s.wheel.tried}, ⌘-click ${s.deep.ok}/${s.deep.tried}, Esc ${s.esc.ok}/${s.esc.tried}, real mouse ${s.mouse.ok}/${s.mouse.tried}; ${s.covered} with no point of their own (${s.why.filled || 0} filled by children, ${s.why.under || 0} under another, ${s.why.unreachable || 0} unreachable); ${s.fails} failures${s.fails ? ` (${Object.entries(s.byKind).map(([k, n]) => `${k} ${n}`).join(", ")})` : ""} in ${(s.ms / 1000).toFixed(0)} s → ${out}/hovercheck.json`);
    if (s.errors.length) console.log(`  errors in the studio: ${s.errors.join(" · ")}`);
    return r.ok ? 0 : 1;
  } finally { if (own) await own.close(); }
}
