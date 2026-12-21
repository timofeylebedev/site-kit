// The pure parts of the report's build: reading stylesheets, text and records into the shapes the page draws.
// Stylesheet & motion reading is delegated to ./system-reader.mjs (shared identically with Studio's System tab).
// No file system, no git: build.mjs hands them text. Tested in test/report.test.mjs and test/system-reader.test.mjs.
export {
  walkCss as walk,
  selectorOf,
  shadowsOf,
  groupShadows,
  stepsOf,
  containerSteps,
  mediaOf,
  cssColours,
  linearPoints,
  motionFromCode,
  readUnifiedSystem,
  REPORT_TABS,
} from "./system-reader.mjs";

export const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── the rounds' texts: the system shows only what is now ──────────────────────────────────────────────────────────
// old values and relative dates out of the measured texts of a round
export const nowOnly = (html) => typeof html !== "string" ? html : html
  .replace(/<span class='was'>[^<]*<\/span>\s*/g, "")
  .replace(/\s*\((?:was|before:?) [^()]*\)/g, "")                     // «(was 0.8s / 18%)»
  .replace(/,\s*was [\d.]+(?:px)?(?=[,;.)]|$)/g, "")                    // «31 at 390, was 36»
  .replace(/\s*\((?:today|since today)\)/g, "")
  .replace(/;\s*[^;()]*\bbefore\)/g, ")")                               // «(…; 700, 24 → 32 before)»
  .replace(/\s+since today(?=[.,;)])/g, "")
  .replace(/\btoday's\b/g, "the")
  .replace(/\b[Ss]ince today,?\s*/g, "");
export const cleanAll = (o) => {
  if (Array.isArray(o)) return o.map(cleanAll);
  if (o && typeof o === "object") { for (const k of Object.keys(o)) if (k !== "sweep") o[k] = cleanAll(o[k]); return o; }
  return nowOnly(o);
};

// ── the measured parts from a record of the checks ─────────────────────────────────────────────────────────────────
/** the responsive map from the record's sweep: one row per layout state (`mapRows`: { "@nav": "Navbar" }) */
export function mapFromSweep(widthRows, mapRows = {}) {
  const rows = widthRows.slice().sort((a, b) => a.w - b.w);
  return Object.entries(mapRows).map(([key, label]) => {
    const now = [];
    for (const r of rows) { const v = r[key]; if (v == null) continue; const last = now.at(-1); if (last && last.label === String(v)) last.to = r.w + 10; else { if (last) last.to = r.w; now.push({ from: r.w, to: r.w + 10, label: String(v) }); } }
    if (now.length) now.at(-1).to = Math.max(now.at(-1).to, 1920);
    return { label, now };
  }).filter((r) => r.now.length);
}

/** a responsive picture when no round described one: every number the probes measured, by the adapter's groups */
export function pictureFromSweep(sweep, spec = {}) {
  const keys = [...new Set(sweep.width.flatMap((r) => Object.keys(r)))].filter((k) => !k.startsWith("@") && k !== "w" && k !== "h" && k !== "overflow" && sweep.width.some((r) => typeof r[k] === "number"));
  const groups = spec.groups || { measured: { label: "Measured", keys } };
  return {
    type: "picture", groups, order: spec.order || Object.keys(groups), labels: spec.labels || {},
    axes: {
      width: { label: "By width", x: "w", note: "Screen width (px)", tip: "{x}px wide", ticks: [320, 390, 768, 1024, 1440, 1920], solid: [320, 1440] },
      height: { label: "By height", x: "h", note: "Screen height (px)", tip: "× {x}", ticks: [400, 600, 800, 920, 1100], solid: [] },
    },
    sweep: { after: { width: sweep.width, height: sweep.height } },
  };
}

/** how a screen's height maps to the size it counts as, from the scale's range (when no round drew it) */
export const heightLineOf = (range) => ({
  type: "heightLine", title: "The screen's size",
  from: { h: range.height.from, v: range.from, label: `${range.height.from} tall · ${range.from}` },
  to: { h: range.height.to, v: range.to, label: `${range.height.to} tall · ${range.to}` },
  range: [Math.max(0, range.height.from - 60), range.height.to + 180], vTicks: [range.from, range.to],
  note: `Screen size by its height, for a wide window. Flat below ${range.height.from} and above ${range.height.to}.`,
});

// ── the typesetter's rules, as its README writes them (one table per language) ───────────────────────────────────
export function typesetRules(readme) {
  const rulesBy = {};
  let lang = null;
  for (const ln of (readme || "").split("\n")) {
    const h = ln.match(/^### (.+)/);
    if (h) { lang = /Any/.test(h[1]) ? "*" : /Russian/.test(h[1]) ? "ru" : /English/.test(h[1]) ? "en" : null; continue; }
    if (/^## /.test(ln)) lang = null;
    const m = lang && ln.match(/^\| ([\w-]+(?: \(join\))?) \| ([^|]+) \| (.+) \|$/);
    if (m && m[1] !== "rule") (rulesBy[lang] ||= []).push({ name: m[1].replace(" (join)", ""), join: / \(join\)/.test(m[1]), strength: m[2].trim(), example: m[3].trim() });
  }
  return rulesBy;
}

// ── whose measurements these are (layer 2) ──────────────────────────────────────────────────────────────────────────
/**
 * where the checks' state came from, in plain words. `local`: the state was in the checks' out folder; `commit` the
 * commit it measured; `head` the commit being built; `ref` the branch being built.
 * → { from, whose, own }
 */
export function whoseState({ local, commit = "", head = "", ref = "", main = "main" }) {
  const c = commit.slice(0, 7), h = head.slice(0, 7);
  const own = !!(c && h && c === h);
  if (local) return own ? { from: "this build", whose: `measured on this commit (${c})`, own }
    : { from: `a local run of ${c || "an unknown commit"}`, whose: `measured in a local run on ${c || "an unknown commit"}, not on this commit (${h})`, own };
  const onMain = !ref || ref === main;
  return { from: `the last deploy of ${main}`, whose: own ? `measured on this commit (${c})` : onMain ? `measured on ${main} at ${c}, an earlier commit than this one (${h})` : `measured on ${main} at ${c}, before this change (${ref} at ${h})`, own };
}

// ── pictures of the blocks (layer 3) ─────────────────────────────────────────────────────────────────────────────────
/**
 * The pictures of the blocks for the page: the adapter's blocks, each with its latest pictures (if any) and the files
 * that changed since they were taken. `index`: shots/index.json (the kept one with this run's put in: mergeShots);
 * `hashNow(path)`: the file's git blob sha now; `isFresh(id, file)`: whether a picture is this run's (from: "local", in
 * the checks' out folder) or kept (from: "data", on the data branch). A picture kept from an older run because the last
 * one could not take it (`old`) has its own date and counts as possibly out of date.
 */
export function blockShots(blocks = [], index, hashNow, isFresh = () => false) {
  const out = {};
  for (const b of blocks) {
    const e = index?.blocks?.[b.id];
    if (!e) { out[b.id] = { sizes: [] }; continue; }
    const changed = Object.entries(e.files || {}).filter(([p, sha]) => hashNow(p) !== sha).map(([p]) => p);
    out[b.id] = { taken: e.taken || null, commit: e.commit || null, changed,
      sizes: (e.sizes || []).map((s) => {
        const file = String(s.file).replace(/^shots\//, "");
        return { w: s.w, h: s.h, file, from: isFresh(b.id, s.file) ? "local" : "data", ...(s.old ? { old: true, taken: s.taken || null } : {}) };
      }) };
  }
  return out;
}
