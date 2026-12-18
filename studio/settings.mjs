// The studio's settings for a site: its name and address (one place, so the working name is easy to change), and
// what it reads from the site's adapter (site-kit.config.mjs): `studio` for its own fields, the checks' pages and
// sizes, the scale and the colours. The kit never names a site.
//
//   studio: {
//     tokens: ["node", "build/tokens.mjs"],   // the site's tokens build, run after every edit (default: npm run tokens)
//     templates: ["src/templates"],           // where the markup is written (searched for an element's classes)
//     boards: "design/boards",                // the boards, small JSON files versioned with the site
//     requests: "design/requests",            // what «Send to Claude» writes
//     query: "",                              // added to every frame's address (default: checks.query)
//     board: "default",                       // the board opened first
//     dir: "design/studio",                   // round 3: everything the studio writes while a person works, in one folder no
//                                             // commit tracks (prototype.json, drafts/, comments/, canvas/), CONTRACTS.md §9
//     prototype: "design/prototype",          // round 2's place of the prototype (prototype.json, drafts/): named, it is kept
//     comments: "design/comments",            // round 2's place of the comments: named, it is kept
//     sources: { "src/data/products.json": "data/products.csv (build/data.mjs)" },   // generated data → its source
//     tokensCopy: ["build/tokens.mjs", "design/"],   // what the tokens check copies (default: worked out)
//     components: ["src/styles/components", "src/templates/components.mjs"],   // where the components are
//   }
import { resolve, join } from "node:path";
import { readFileSync, existsSync, readdirSync } from "node:fs";

/** the working name of the tool, its address on the dev server and its CLI command: change them here */
export const NAME = "Studio";
export const SLUG = "studio";
export const ROUTE = `/__${SLUG}/`;

export const DEFAULT_BOARD = { name: "Default", pages: null, sizes: "all" };

export function settingsOf(cfg) {
  const s = cfg.studio || {};
  const pages = (cfg.checks?.pages || [{ path: "", title: "Home" }]).filter((p) => !p.status).map((p) => ({ path: p.path, title: p.title }));
  const sizes = (cfg.checks?.sizes || []).map((z) => ({ w: z.w, h: z.h, dpr: z.dpr || 1, touch: !!z.touch }));
  return {
    name: NAME, slug: SLUG, route: ROUTE,
    root: cfg.root,
    site: cfg.name || "the site",
    tokens: s.tokens || null,
    templates: [].concat(s.templates || "src/templates"),
    styles: [].concat(cfg.paths?.styles || "src/styles"),
    boards: s.boards || "design/boards",
    requests: s.requests || "design/requests",
    dir: s.dir || "design/studio",                                      // the studio's own folder, never tracked (CONTRACTS.md §9)
    prototype: s.prototype || s.dir || "design/studio",                 // the prototype: prototype.json and drafts/ (§3, §9)
    comments: s.comments || `${s.dir || "design/studio"}/comments`,     // comments on the canvas (§7, §9)
    canvas: s.canvas || `${s.dir || "design/studio"}/canvas`,           // the canvas document: pages/, objects/, assets/ (§10)
    system: typeof s.system === "function" ? s.system : null,   // the adapter's reader of the rest of the system (studio/tokens/system.mjs)
    sources: s.sources || {},                                           // generated data → its true source (§1)
    tokensCopy: s.tokensCopy ? [].concat(s.tokensCopy) : null,          // what the tokens check mirrors (§5); null: worked out
    componentFiles: [].concat(s.components || []),                      // where the components are (components page); [] : worked out
    cache: resolve(cfg.root, ".site-kit", SLUG),
    query: s.query != null ? s.query : cfg.checks?.query || "",
    board: s.board || "default",
    scale: cfg.paths?.scale || "design/scale.json",
    colours: typeof cfg.colours === "object" && cfg.colours ? cfg.colours.file : null,
    readColours: typeof cfg.colours === "object" && cfg.colours && typeof cfg.colours.read === "function" ? cfg.colours.read : null,
    tokensCss: [].concat(cfg.css?.tokens || []),
    column: cfg.report?.column || null,
    pages, sizes,
  };
}

/** the boards of the site: { id: { name, pages, sizes } } from its boards folder, with a default when it has none */
export function boardsOf(S) {
  const dir = resolve(S.root, S.boards), out = {};
  if (existsSync(dir)) for (const f of readdirSync(dir).sort()) if (f.endsWith(".json")) { try { out[f.slice(0, -5)] = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch (e) { out[f.slice(0, -5)] = { name: f, error: e.message }; } }
  if (!out.default) out.default = { name: "Default", pages: S.pages.slice(0, 3).map((p) => p.path), sizes: "all" };
  return out;
}

/** a board's pages (only the site's) and screens ("all", or [{ w, h }]) as lists */
export function boardOf(S, b) {
  const pages = (b.pages || [S.pages[0]?.path || ""]).filter((p) => S.pages.some((x) => x.path === p));
  const sizes = b.sizes === "all" || !b.sizes ? S.sizes : b.sizes.map((z) => S.sizes.find((x) => x.w === z.w && x.h === z.h) || { w: z.w, h: z.h, dpr: 1 });
  return { name: b.name || null, pages, sizes };
}
