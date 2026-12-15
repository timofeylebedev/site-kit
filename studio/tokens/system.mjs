// The rest of a site's system (CONTRACTS.md §5, round 3): what is not a size role, a colour or the range — the faces
// and weights, the layers, the radii, ratios and strokes, the curves and times of its motion, its layout steps, its
// conditions, the numbers of an entrance or a countdown. The kit never names a site: the adapter says where each lives
// with a reader, `studio.system(files)`, that returns groups of tokens, each token with its file and the path of its
// value there:
//
//   studio: { system: (files) => [
//     { id: "layers", title: "Layers", kind: "layer", file: "design/system.json", note: "…",
//       tokens: [{ name: "--z-nav", value: "50", use: "the navbar", path: ["layers", "nav", "value"] }] },
//     { id: "steps", kind: "step", file: "design/scale.json", tokens: [{ name: "--M", value: "43rem", path: ["steps", "M"] }] },
//     { id: "intro", kind: "number", file: "design/intro.json", play: { page: "", call: "qqIntro.play" }, tokens: […] },
//   ] }
//
//   files.json(path) → the file's JSON (null when it is not there); files.text(path) → its text
//
// Kinds the studio draws: face, weight, layer, radius, ratio, stroke, easing, duration, step, condition, number, fade,
// shadow, opacity (any other is listed as values). A token without a path (a condition or a ring read from a
// stylesheet) is shown, not edited. A path may hold a list of numbers (a curve: [0.5, 0, 0.5, 1]): its value is
// written "0.5, 0, 0.5, 1" and set number by number.
//
// A token op names one by its name: { kind: "value", name: "--z-nav", value: "60" }, or a step { kind: "step",
// name: "M", value: "44rem" }. Its value is written at its path in its file (a number stays a number), the copy is
// built by the site's tokens build like any token op (proto/tokens.mjs), and «Make it real» writes the same edit.
//
//   systemOf(S, read) → { groups, error }            the adapter's groups, checked and with their files' values
//   findSystemToken(groups, t) → { group, token } | null
//   applySystemTokens(read, tokens, S) → { files: { file: text } } | { error }
//   systemEdits(S, t, R) → [{ file, path, from, to }]     for proto/real.mjs (R: { read, json })
//   systemFiles(S, read) → [file]                    the files the groups live in (the tokens check mirrors them)
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setIn, getIn } from "../jsonedit.mjs";

export const SYSTEM_KINDS = ["value", "step"];
const KINDS = new Set(["face", "weight", "layer", "radius", "ratio", "stroke", "easing", "duration", "step", "condition", "number", "fade", "shadow", "opacity", "value"]);
const isList = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "number");

/** a reader of the site's files: text and JSON, null when a file is not there */
export function filesOf(S, read) {
  const text = read || ((f) => { try { return readFileSync(resolve(S.root, f), "utf8"); } catch { return null; } });
  return { text, json: (f) => { const t = text(f); if (t == null) return null; try { return JSON.parse(t); } catch { return null; } } };
}

/** the adapter's groups, each token with its value as the file holds it now (the reader's own value when it has no path) */
export function systemOf(S, read) {
  if (!S || typeof S.system !== "function") return { groups: [], error: null };
  const files = filesOf(S, read);
  let raw;
  try { raw = S.system(files); } catch (e) { return { groups: [], error: `studio.system: ${e.message}` }; }
  if (!Array.isArray(raw)) return { groups: [], error: "studio.system returned no list of groups" };
  const groups = [];
  for (const g of raw) {
    if (!g || typeof g !== "object" || !Array.isArray(g.tokens)) continue;
    const kind = KINDS.has(g.kind) ? g.kind : "value";
    const data = g.file ? files.json(g.file) : null;
    const tokens = g.tokens.filter((t) => t && t.name).map((t) => {
      const path = Array.isArray(t.path) ? t.path.map((k) => (typeof k === "number" ? k : String(k))) : null;
      const at = path && data ? getIn(data, path) : undefined;
      const value = isList(at) ? at.join(", ") : at !== undefined && (typeof at !== "object" || at === null) ? at : t.value;
      const editable = !!(path && g.file && at !== undefined && (typeof at !== "object" || isList(at)));
      return { name: String(t.name), value: value == null ? "" : String(value), use: t.use || "", path, ...(t.css ? { css: t.css } : {}), editable, number: typeof at === "number", ...(isList(at) ? { list: at.length } : {}), ...(t.extra ? { extra: t.extra } : {}) };
    });
    groups.push({ id: String(g.id || g.title || kind), title: g.title || g.id || kind, kind, file: g.file || null, note: g.note || "", tokens, ...(g.play ? { play: { page: g.play.page ?? "", call: String(g.play.call || ""), args: g.play.args || null } } : {}) });
  }
  return { groups, error: null };
}

/** the token a value or step op names */
export function findSystemToken(groups, t) {
  if (!t || !t.name) return null;
  const names = t.kind === "step" ? [t.name, "--" + String(t.name).replace(/^--/, "")] : [t.name];
  for (const group of groups) {
    if (t.kind === "step" && group.kind !== "step") continue;
    const token = group.tokens.find((x) => names.includes(x.name));
    if (token) return { group, token };
  }
  return null;
}

/** what an op writes: the file, the path, the value as JSON will hold it (a number stays a number) */
function editOf(groups, t, files) {
  const hit = findSystemToken(groups, t);
  if (!hit) return { error: `no ${t.kind === "step" ? "step" : "token"} ${t.name} in the site's system (studio.system)` };
  const { group, token } = hit;
  if (!token.editable) return { error: `${t.name} is read from ${group.file || "a stylesheet"}, not a value the studio can write` };
  const v = t.value;
  if (v == null || (typeof v === "object")) return { error: `${t.name}: a value is a number or a text` };
  const from = getIn(files.json(group.file), token.path);
  let to;
  if (isList(from)) {
    to = (Array.isArray(v) ? v : String(v).split(/[\s,]+/).filter(Boolean)).map(Number);
    if (to.length !== from.length || !to.every(Number.isFinite)) return { error: `${t.name}: ${v} is not ${from.length} numbers` };
  } else if (typeof from === "number") {
    to = typeof v === "number" ? v : Number(String(v).trim());
    if (!Number.isFinite(to)) return { error: `${t.name}: ${v} is not a number` };
  } else {
    to = String(v).trim();
    if (!to) return { error: `${t.name}: an empty value` };
    if (/[;{}]/.test(to)) return { error: `${t.name}: ${to} is not one value` };
  }
  return { file: group.file, path: token.path, from, to };
}

/** the value and step ops applied, in order, to the texts of the files they name: { files: { file: text } } (changed only) */
export function applySystemTokens(read, tokens, S) {
  const base = filesOf(S, read);
  const texts = {};
  const now = { text: (f) => (f in texts ? texts[f] : base.text(f)), json: (f) => { const t = f in texts ? texts[f] : base.text(f); return t == null ? null : JSON.parse(t); } };
  const { groups, error } = systemOf(S, read);
  if (error) return { error };
  for (const t of tokens) {
    if (!SYSTEM_KINDS.includes(t.kind)) continue;
    const e = editOf(groups, t, now);
    if (e.error) return { error: e.error };
    try {
      let text = now.text(e.file);
      if (Array.isArray(e.to)) e.to.forEach((x, i) => { text = setIn(text, [...e.path, i], x); });
      else text = setIn(text, e.path, e.to);
      texts[e.file] = text;
    } catch (x) { return { error: x.message.replace(/^jsonedit: /, "") }; }
  }
  for (const [f, t] of Object.entries(texts)) if (t === base.text(f)) delete texts[f];
  return { files: texts };
}

/** «Make it real»'s edits of one value or step op, from the files as they are */
export function systemEdits(S, t, R) {
  const read = R?.read || null;
  const { groups, error } = systemOf(S, read);
  if (error) throw new Error(error);
  const e = editOf(groups, t, filesOf(S, read));
  if (e.error) throw new Error(e.error);
  if (Array.isArray(e.to)) return e.to.map((x, i) => ({ file: e.file, path: [...e.path, i], from: e.from[i], to: x })).filter((x) => x.from !== x.to);
  return e.from === e.to ? [] : [{ file: e.file, path: e.path, from: e.from, to: e.to }];
}

/** the files the system's groups live in */
export function systemFiles(S, read) {
  return [...new Set(systemOf(S, read).groups.filter((g) => g.file && g.tokens.some((t) => t.editable)).map((g) => g.file))];
}
