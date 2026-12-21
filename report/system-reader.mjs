// Unified System Reader shared identically by Studio (studio/system/unified-reader.mjs)
// and site-kit (report/system-reader.mjs) (CONTRACTS-R7 §47.5, Comment 108).
//
// Zero external dependencies (Node.js built-ins only) so both Studio's System tab
// and site-kit's report/build.mjs + report/parts.mjs execute the EXACT same reading logic.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", ".site-kit", ".state", ".cache", ".next", ".nuxt",
  "coverage", "round4", "round5", "round6", "evidence", "worktrees", "mirrors", "mac",
]);

/** Canonical mapping of all 17 site-kit report tabs <-> Studio's System tab. */
export const REPORT_TABS = Object.freeze([
  { id: "what-needs-you", title: "What needs you", reportHash: "#needs", studioFolder: "rules", studioSub: "what-needs-you" },
  { id: "colour", title: "Colour", reportHash: "#system/colour", studioFolder: "colour", studioSub: null },
  { id: "type", title: "Type", reportHash: "#system/type", studioFolder: "type", studioSub: null },
  { id: "space", title: "Space", reportHash: "#system/space", studioFolder: "size-and-space", studioSub: "spaces" },
  { id: "layout", title: "Layout", reportHash: "#system/layout", studioFolder: "layout", studioSub: null },
  { id: "effects", title: "Effects", reportHash: "#system/shadows", studioFolder: "effects", studioSub: null },
  { id: "motion", title: "Motion", reportHash: "#system/motion", studioFolder: "motion", studioSub: null },
  { id: "icons", title: "Icons", reportHash: "#system/icons", studioFolder: "icons-and-pictures", studioSub: null },
  { id: "components", title: "Components", reportHash: "#system/components", studioFolder: "components", studioSub: "all" },
  { id: "behaviour", title: "Behaviour", reportHash: "#system/behaviour", studioFolder: "behaviour", studioSub: null },
  { id: "responsive", title: "Responsive", reportHash: "#system/responsive", studioFolder: "responsive", studioSub: null },
  { id: "health", title: "Health", reportHash: "#system/health", studioFolder: "health", studioSub: null },
  { id: "grammar", title: "Grammar", reportHash: "#system/grammar", studioFolder: "rules", studioSub: "grammar" },
  { id: "decisions", title: "Decisions", reportHash: "#system/decisions", studioFolder: "rules", studioSub: "decisions" },
  { id: "questions", title: "Questions", reportHash: "#system/questions", studioFolder: "rules", studioSub: "questions" },
  { id: "typesetter", title: "Typesetter", reportHash: "#typesetter", studioFolder: "type", studioSub: "typesetter" },
  { id: "history", title: "History", reportHash: "#history", studioFolder: "health", studioSub: "history" },
]);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── Pure Stylesheet Walker & Parsers (consumed directly by site-kit/report/parts.mjs) ──

/** Walks a stylesheet, keeping the selector each declaration is in (nesting included) and its line. */
export function walkCss(file, text, onDecl, onAt) {
  const src = String(text || "").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const stack = [], recs = [];
  let buf = "", bufLine = 1, line = 1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\n") line++;
    if (c === "{") {
      const head = buf.trim().replace(/\s+/g, " ");
      let rec = null;
      if (head.startsWith("@")) {
        rec = onAt
          ? onAt({ file, line: bufLine, head, inside: stack.filter((s) => !s.startsWith("@")).at(-1) || "" }) || null
          : null;
      } else if (recs.at(-1) && !recs.at(-1).first) {
        recs.at(-1).first = head;
      }
      stack.push(head);
      recs.push(rec);
      buf = "";
      bufLine = line;
    } else if (c === "}") {
      if (buf.trim()) onDecl(buf.trim(), stack, bufLine);
      stack.pop();
      recs.pop();
      buf = "";
      bufLine = line;
    } else if (c === ";") {
      onDecl(buf.trim(), stack, bufLine);
      buf = "";
      bufLine = line;
    } else {
      if (!buf.trim() && c.trim()) bufLine = line;
      buf += c;
    }
  }
}

export const selectorOf = (stack) => {
  const sels = stack.filter((s) => !s.startsWith("@"));
  return sels.reduce((acc, s) => (acc ? s.replace(/&/g, acc.split(",")[0].trim()) : s), "") || ":root";
};

const mediaOfStack = (stack) => stack.filter((s) => s.startsWith("@")).join(" ");
const shortPath = (f, stylesDir) => (stylesDir && f.startsWith(stylesDir + "/") ? f.slice(stylesDir.length + 1) : f);

/** Every box-shadow, text-shadow and drop-shadow filter: [{ prop, value, sel, media, file, line }]. */
export function shadowsOf(files, get, stylesDir = "src/styles") {
  const out = [];
  for (const f of files) {
    const text = get(f);
    if (!text) continue;
    walkCss(f, text, (decl, stack, line) => {
      const m = decl.match(/^(box-shadow|text-shadow|filter)\s*:\s*([\s\S]+)$/);
      if (!m) return;
      if (m[1] === "filter" && !/drop-shadow/.test(m[2])) return;
      const value = m[2].replace(/\s+/g, " ").trim();
      if (/^none$/.test(value)) return;
      out.push({ prop: m[1], value, sel: selectorOf(stack), media: mediaOfStack(stack), file: shortPath(f, stylesDir), line });
    });
  }
  return out;
}

/** Group shadows by value and mark new items against baseline. */
export function groupShadows(now, then = [], describe = () => ({})) {
  const shadows = [];
  for (const s of now) {
    let g = shadows.find((x) => x.prop === s.prop && x.value === s.value);
    if (!g) shadows.push((g = { prop: s.prop, value: s.value, uses: [], isNew: !then.some((t) => t.value === s.value) }));
    g.uses.push({ sel: s.sel, media: s.media, file: s.file, line: s.line, isNew: !then.some((t) => t.value === s.value && t.sel === s.sel) });
  }
  shadows.forEach((s) => {
    const d = describe(s) || {};
    s.painter = !!d.painter;
    s.name = d.name || s.uses[0].sel;
    s.ground = d.ground || "paper";
    for (const k of ["shape", "text", "bg"]) if (d[k] != null) s[k] = d[k];
  });
  return shadows;
}

/** Every @container query: [{ container, cond, resolved?, file, line, inside, first }]. */
export function stepsOf(files, get, stylesDir = "src/styles") {
  const out = [];
  const named = Object.fromEntries(
    files.flatMap((f) =>
      [...(get(f) || "").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/@custom-media\s+(--[\w-]+)\s+([^;]+);/g)]
        .map((m) => [m[1], m[2].trim()])
    )
  );
  for (const f of files) {
    const text = get(f);
    if (!text) continue;
    walkCss(f, text, () => {}, (at) => {
      if (!at.head.startsWith("@container")) return;
      const m = at.head.match(/^@container\s+([\w-]+\s+)?(.+)$/);
      if (!m) return;
      const cond = m[2].trim();
      const resolved = cond.replace(/\((--[\w-]+)\)/g, (all, n) => (named[n] ? `(${named[n]})` : all));
      const rec = {
        container: (m[1] || "").trim() || "(nearest)",
        cond,
        ...(resolved !== cond ? { resolved } : {}),
        file: shortPath(f, stylesDir),
        line: at.line,
        inside: at.inside,
        first: "",
      };
      out.push(rec);
      return rec;
    });
  }
  return out;
}

/** Container steps annotated with shared step names and baseline diffs. */
export function containerSteps(stepsNow, stepsThen = [], shared = {}) {
  const taken = new Set();
  return stepsNow.map((s) => {
    const v = ((s.resolved || s.cond).match(/([\d.]+(?:rem|em|px))/) || [])[1] || "";
    const key = (x) => (x.resolved || x.cond).replace(/\(\(([^()]*)\)\)/g, "($1)");
    const isNew = !stepsThen.some((t) => key(t) === key(s) && t.container === s.container);
    const was = isNew
      ? stepsThen.find(
          (t) =>
            t.file === s.file &&
            t.container === s.container &&
            t.first === s.first &&
            !taken.has(t) &&
            !stepsNow.some((n) => key(n) === key(t) && n.container === t.container)
        )
      : null;
    if (was) taken.add(was);
    return {
      ...s,
      value: v,
      px: /rem$/.test(v) ? parseFloat(v) * 16 : /px$/.test(v) ? parseFloat(v) : null,
      em: /\dem$/.test(v),
      step: shared[v] || "own",
      isNew,
      was: was ? was.cond : null,
    };
  });
}

/** Custom media queries (`@custom-media --name (cond); /* note *\/`). */
export const mediaOf = (text) =>
  [...(text || "").matchAll(/@custom-media\s+(--[\w-]+)\s+([^;]+);\s*(?:\/\*\s*([^*]*?)\s*\*\/)?/g)].map((m) => ({
    name: m[1],
    cond: m[2].trim(),
    note: (m[3] || "").trim(),
  }));

/** CSS colour custom properties (`{ "ink-60": "rgb(...)" }`). */
export function cssColours(texts, seed = {}) {
  const out = { ...seed };
  for (const t of texts) {
    for (const m of (t || "").matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\))\s*;/g)) {
      out[m[1]] ??= m[2];
    }
  }
  return out;
}

const num = (s) => parseFloat(s);

/** `linear(0, 0.18 0.2%, ..., 1)` -> `[[t, v]]`. */
export function linearPoints(args) {
  const parts = args.split(",").map((p) => p.trim().split(/\s+/));
  const pts = parts.map(([v, at]) => [at != null ? num(at) / 100 : null, num(v)]);
  if (pts.length && pts[0][0] == null) pts[0][0] = 0;
  if (pts.length && pts.at(-1)[0] == null) pts.at(-1)[0] = 1;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i][0] == null) {
      let j = i;
      while (pts[j][0] == null) j++;
      const a = pts[i - 1][0], b = pts[j][0];
      for (let k = i; k < j; k++) pts[k][0] = a + ((b - a) * (k - i + 1)) / (j - i + 1);
    }
  }
  return pts;
}

const curveOf = (value) => {
  const b = value.match(/cubic-bezier\(\s*([^)]*)\)/);
  if (b) {
    const bez = b[1].split(",").map(num);
    return bez.length === 4 && bez.every(Number.isFinite) ? { bez } : null;
  }
  const l = value.match(/linear\(\s*([^)]*)\)/);
  if (l && l[1].includes(",")) return { linear: linearPoints(l[1]) };
  return null;
};

const secs = (v) => {
  const m = String(v).match(/^(-?[\d.]+)(m?s)$/);
  return m ? (m[2] === "ms" ? num(m[1]) / 1000 : num(m[1])) : null;
};

/**
 * Curves and durations extracted directly from CSS & JS code.
 * Returns `[{ type: "curves", items }, { type: "durations", rows, max }]`.
 */
export function motionFromCode(css, js = {}) {
  const curves = [], rows = [], seen = new Set();
  for (const [file, text] of Object.entries(css || {})) {
    for (const m of text.matchAll(/(--[\w-]+)\s*:\s*([^;]+);[ \t]*(?:\/\*\s*([\s\S]*?)\s*\*\/)?/g)) {
      const [, name, value, note] = m, c = curveOf(value);
      if (c && !seen.has(name)) {
        seen.add(name);
        curves.push({
          name: name.replace(/^--/, ""),
          cssVar: name,
          ...c,
          use: (note || "").replace(/\s+/g, " "),
          code: `${name}: ${value.trim().length > 60 ? value.trim().slice(0, 57) + "…" : value.trim()}`,
          file,
        });
      }
      const s = secs(value.trim());
      if (s != null && !seen.has(name)) {
        seen.add(name);
        rows.push({ group: "tokens", name, s, kind: "transition", file });
      }
    }
    walkCss(file, text, (decl, stack) => {
      const m = decl.match(/^(transition|animation|transition-duration|animation-duration)\s*:\s*([\s\S]+)$/);
      if (!m) return;
      for (const part of m[2].split(/,(?![^(]*\))/)) {
        const t = part.trim().split(/\s+/).map(secs).find((v) => v != null);
        if (t == null || t <= 0) continue;
        const what = m[1].startsWith("animation") ? "animation" : part.trim().split(/\s+/)[0];
        const key = `${selectorOf(stack)} ${what} ${t}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({
          group: file,
          name: `${selectorOf(stack).slice(0, 40)} · ${what}`,
          s: t,
          kind: m[1].startsWith("animation") && /infinite/.test(part) ? "loop" : "transition",
        });
      }
    });
  }
  for (const [file, text] of Object.entries(js || {})) {
    for (const m of text.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*["'`](cubic-bezier\([^)]*\))["'`];?[ \t]*(?:\/\/\s*(.*))?/g)) {
      const c = curveOf(m[2]);
      if (c && !seen.has(m[1])) {
        seen.add(m[1]);
        curves.push({ name: m[1], ...c, use: (m[3] || "").trim(), code: `${file}: ${m[2]}`, file });
      }
    }
  }
  rows.sort((a, b) => (a.group === "tokens" ? -1 : b.group === "tokens" ? 1 : a.group.localeCompare(b.group)));
  return [
    { type: "curves", title: "Curves", sub: "Every curve the stylesheets name in a custom property or a script keeps in a constant.", items: curves },
    { type: "durations", title: "Durations", sub: "Times named in custom properties, and every time written in a transition or an animation.", rows, max: Math.min(2, Math.max(0.5, ...rows.map((r) => r.s))) },
  ].filter((b) => (b.items || b.rows).length);
}

// ── File System Helpers for Full Canonical System Read ──

function safeJson(absPath, fallback = null) {
  try {
    if (!absPath || !existsSync(absPath)) return fallback;
    return JSON.parse(readFileSync(absPath, "utf8"));
  } catch {
    return fallback;
  }
}

function safeText(absPath) {
  try {
    if (!absPath || !existsSync(absPath)) return null;
    return readFileSync(absPath, "utf8");
  } catch {
    return null;
  }
}

function collectFiles(absRoot, dirs, exts, maxFiles = 200) {
  const out = [];
  const seen = new Set();
  const walk = (dir, depth) => {
    if (depth > 6 || out.length >= maxFiles || !existsSync(dir)) return;
    let st;
    try { st = statSync(dir); } catch { return; }
    if (!st.isDirectory()) {
      if (!exts || exts.has(extname(dir).toLowerCase())) {
        const rel = relative(absRoot, dir).split(sep).join("/");
        if (!seen.has(rel)) { seen.add(rel); out.push(rel); }
      }
      return;
    }
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const d of entries) {
      if (out.length >= maxFiles) break;
      if (SKIP_DIRS.has(d.name) || d.name.startsWith(".")) continue;
      const full = join(dir, d.name);
      if (d.isDirectory()) walk(full, depth + 1);
      else if (!exts || exts.has(extname(d.name).toLowerCase())) {
        const rel = relative(absRoot, full).split(sep).join("/");
        if (!seen.has(rel)) { seen.add(rel); out.push(rel); }
      }
    }
  };
  for (const d of dirs) walk(resolve(absRoot, d), 0);
  return out.sort();
}

function tryGitShow(absRoot, spec) {
  try {
    return execFileSync("git", ["-C", absRoot, "show", spec], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    });
  } catch {
    return null;
  }
}

/**
 * Canonical Unified System Reader (shared identically by Studio & site-kit report).
 * Produces the full system model covering all 17 report tabs.
 */
export function readUnifiedSystem({
  root = ".",
  styles = null,
  scripts = null,
  scaleFile = "design/scale.json",
  coloursFile = "design/colors.json",
  decisionsFile = "design/decisions.json",
  questionsFile = "design/questions.json",
  mediaFile = null,
  cssTokenFiles = null,
  readAtBase = null,
  describeShadow = () => ({}),
  sharedSteps = {},
  typeRoleSpec = {},
  cssVarsSeed = {},
} = {}) {
  const absRoot = resolve(root);
  const readRel = (rel) => safeText(resolve(absRoot, rel));

  const stylesList = Array.isArray(styles) && styles.length
    ? styles.map((s) => String(s).replace(/\/$/, ""))
    : ["src/styles", "ui", "studio/app", "styles", "css"].filter((d) => existsSync(join(absRoot, d)));
  const primaryStylesDir = stylesList[0] || "src/styles";

  const isCss = (f) => f.endsWith(".css") && !f.endsWith(".gen.css");
  const cssFilesNow = collectFiles(absRoot, stylesList.length ? stylesList : ["."], new Set([".css"])).filter(isCss);
  const cssMap = Object.fromEntries(cssFilesNow.map((f) => [f, readRel(f) || ""]));

  const scriptDirs = Array.isArray(scripts) && scripts.length
    ? scripts
    : ["src/scripts", "ui", "studio/app"].filter((d) => existsSync(join(absRoot, d)));
  const jsFilesNow = collectFiles(absRoot, scriptDirs, new Set([".js", ".mjs", ".ts", ".tsx"]), 120);
  const jsMap = Object.fromEntries(jsFilesNow.map((f) => [f, readRel(f) || ""]));

  // 1. Scale, type, space
  const scale = safeJson(scaleFile ? resolve(absRoot, scaleFile) : null, null);
  const scaleThen = readAtBase && scaleFile ? JSON.parse(readAtBase(scaleFile) || "{}") : {};
  const roleDiff = (kind, name, r) => {
    if (!readAtBase) return { isNew: false, was: null };
    const was = scaleThen[kind]?.roles?.[name];
    if (!was) return { isNew: true, was: null };
    const pick = (x) => ({ px: x.px, per: x.per || null, by: x.by || null });
    return { isNew: false, was: same(pick(was), pick(r)) ? null : pick(was) };
  };
  const typeRoles = Object.entries(scale?.type?.roles || {}).map(([name, r]) => ({
    name, ...r, ...(typeRoleSpec[name] || {}), ...roleDiff("type", name, r),
  }));
  const spaceRoles = Object.entries(scale?.space?.roles || {}).map(([name, r]) => ({
    name, ...r, ...roleDiff("space", name, r),
  }));
  const removedRoles = (kind) =>
    readAtBase ? Object.keys(scaleThen[kind]?.roles || {}).filter((n) => !scale?.[kind]?.roles?.[n]) : [];

  // 2. Shadows, container steps, page steps, CSS vars, layers, radii, keyframes
  const cssFilesThen = readAtBase ? cssFilesNow : [];
  const shNow = shadowsOf(cssFilesNow, (f) => cssMap[f], primaryStylesDir);
  const shThen = readAtBase ? shadowsOf(cssFilesThen, (f) => readAtBase(f), primaryStylesDir) : [];
  const shadows = groupShadows(shNow, shThen, describeShadow);

  const stepsNow = stepsOf(cssFilesNow, (f) => cssMap[f], primaryStylesDir);
  const stepsThen = readAtBase ? stepsOf(cssFilesThen, (f) => readAtBase(f), primaryStylesDir) : [];
  const containers = containerSteps(stepsNow, stepsThen, sharedSteps);

  const detectedMediaFile = mediaFile || cssFilesNow.find((f) => /(?:^|\/)media\.css$/.test(f)) || null;
  const mediaNowText = detectedMediaFile ? readRel(detectedMediaFile) : Object.values(cssMap).join("\n");
  const mediaThen = readAtBase && detectedMediaFile ? mediaOf(readAtBase(detectedMediaFile)) : [];
  const pageSteps = mediaOf(mediaNowText).map((m) => ({
    ...m,
    isNew: readAtBase ? !mediaThen.some((t) => t.name === m.name) : false,
    was: readAtBase ? ((mediaThen.find((t) => t.name === m.name && t.cond !== m.cond) || {}).cond || null) : null,
  }));

  const tokenTexts = Array.isArray(cssTokenFiles) && cssTokenFiles.length
    ? cssTokenFiles.map((f) => readRel(f)).filter(Boolean)
    : Object.values(cssMap);
  const cssVars = cssColours(tokenTexts, cssVarsSeed);

  // Extract layers, radii, keyframes, and custom properties in one fast sweep
  const layers = [];
  const radii = [];
  const keyframes = [];
  const grounds = new Set();
  for (const [file, text] of Object.entries(cssMap)) {
    for (const m of text.matchAll(/\[data-(?:ground|theme)=["']?([a-z0-9_-]+)["']?\]/gi)) {
      grounds.add(m[1].toLowerCase());
    }
    walkCss(
      file,
      text,
      (decl, stack, line) => {
        const m = decl.match(/^([\w-]+)\s*:\s*([\s\S]+)$/);
        if (!m) return;
        const prop = m[1].toLowerCase(), value = m[2].trim();
        if (prop === "z-index" && value !== "auto") {
          layers.push({ value, selector: selectorOf(stack), file: shortPath(file, primaryStylesDir), line });
        } else if (prop === "border-radius" && value !== "0" && value !== "0px" && value !== "none") {
          radii.push({ value, selector: selectorOf(stack), file: shortPath(file, primaryStylesDir), line });
        }
      },
      (at) => {
        const kf = at.head.match(/^@keyframes\s+([\w-]+)/i);
        if (kf) keyframes.push({ name: kf[1], file: shortPath(file, primaryStylesDir), line: at.line });
      }
    );
  }

  // 3. Motion from code
  const motionBlocks = motionFromCode(cssMap, jsMap);

  // 4. Decisions & Questions
  const decJson = safeJson(decisionsFile ? resolve(absRoot, decisionsFile) : null, { decisions: [] });
  const decisions = Array.isArray(decJson) ? decJson : (decJson?.decisions || []);
  const qJson = safeJson(questionsFile ? resolve(absRoot, questionsFile) : null, { questions: [] });
  const questions = Array.isArray(qJson) ? qJson : (qJson?.questions || []);

  // 5. Checks state & History (from local .site-kit/out or report-data git branch)
  const localState = safeJson(join(absRoot, ".site-kit/out/state.json"), null)
    || safeJson(join(absRoot, ".site-kit/report/state.json"), null)
    || safeJson(join(absRoot, "design/report/state.json"), null);
  let checksState = localState;
  if (!checksState) {
    const raw = tryGitShow(absRoot, "origin/report-data:latest/state.json")
      || tryGitShow(absRoot, "report-data:latest/state.json");
    if (raw) { try { checksState = JSON.parse(raw); } catch {} }
  }

  let history = safeJson(join(absRoot, ".site-kit/report/history.json"), null)
    || safeJson(join(absRoot, "design/report/history.json"), null)
    || [];
  if (!history.length) {
    const raw = tryGitShow(absRoot, "origin/report-data:history/index.json")
      || tryGitShow(absRoot, "report-data:history/index.json");
    if (raw) { try { history = JSON.parse(raw); } catch {} }
  }

  // 6. What needs you (failing rules, open/reopened questions, decisions needing review)
  const openQuestions = questions.filter((q) => q && q.status !== "answered" && q.status !== "dropped");
  const failingChecks = (checksState?.needs || []).filter((n) => n.severity === "fail" || n.severity === "error");
  const warnings = (checksState?.needs || []).filter((n) => n.severity === "warn");
  const placeholders = decisions.filter((d) => d && d.kind === "placeholder");
  const whatNeedsYou = {
    total: failingChecks.length + openQuestions.length,
    failing: failingChecks,
    warnings,
    openQuestions,
    placeholders,
    checksCommit: checksState?.commit || null,
  };

  // 7. Colours file (if JSON exists)
  const coloursRaw = safeJson(coloursFile ? resolve(absRoot, coloursFile) : null, null);

  return {
    version: 1,
    root: absRoot,
    cssFiles: cssFilesNow,
    colours: {
      raw: coloursRaw,
      cssVars,
      grounds: grounds.size ? [...grounds] : ["light", "dark"],
    },
    cssVars,
    scale: scale
      ? {
          range: scale.range,
          ladder: scale.ladder,
          relations: scale.type?.relations,
          lineHeight: scale.type?.lineHeight,
          tracking: scale.type?.tracking,
          aliases: scale.type?.aliases,
        }
      : null,
    type: typeRoles,
    space: spaceRoles,
    removed: { type: removedRoles("type"), space: removedRoles("space") },
    shadows,
    containers,
    pageSteps,
    motion: {
      blocks: motionBlocks,
      curves: motionBlocks.find((b) => b.type === "curves")?.items || [],
      durations: motionBlocks.find((b) => b.type === "durations")?.rows || [],
      keyframes,
    },
    layers,
    shape: { radii },
    decisions,
    questions,
    checks: checksState,
    history: Array.isArray(history) ? history : [],
    whatNeedsYou,
    reportTabs: REPORT_TABS,
  };
}
