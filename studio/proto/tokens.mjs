// The tokens check on a copy (CONTRACTS.md §5): a token op of the prototype (a role's two ends, a colour, the range)
// is checked by the site's own tokens build, run on a copy of its files in .site-kit/studio/copy/<pid>-<n>/ (one per
// checker, so the dev server and a CLI run never build in one copy), so a value that breaks the system is refused
// with the build's own reason, and the site's scale.json, colors.json and token CSS are never written. What the build
// changed in the copy's token CSS becomes the declarations the pages lay over their own.
//
//   createTokens(S, { log }) → { check(tokenOps) → Promise<{ ok, message, css, changed, media, ms, cached }>, close() }
//                                      media: the @custom-media the ops moved, { "--M": { from, to } } (a step: the
//                                      frames' own CSS has the width written in, so no declaration changes)
//   applyTokenOps(texts, ops, S) → { scale, colours, files } | { error }   the ops applied to the two files' texts; the
//                                      value and step ops (studio/tokens/system.mjs) to the files they name: `files`
//   tokenOpsOf(ops) → [token]                                          the token parts of a prototype's ops, in order
//   cssOfDecls(decls) → ":root{--a:1px}@media …{:root{…}}"
//
// What the copy holds: `studio.tokensCopy` (a file; a folder, its own files; "folder/**", everything under it), or by
// default the files of the tokens command, the files directly in the scale's and the colours' folders, and the site's
// package.json. They are real copies, never links: Node resolves a linked script to its real place, and a build that
// finds its root from its own file (qq's build/tokens.mjs) would then write the site's real CSS. Only node_modules is
// a link, so a build that imports packages still finds them. The folders of the token CSS outputs are made empty.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, rmSync, symlinkSync, lstatSync, copyFileSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { setIn, findKey } from "../jsonedit.mjs";
import { declsOf, diffDecls } from "../patch.mjs";
import { buildMessage } from "../server.mjs";
import { applySystemTokens, systemFiles, SYSTEM_KINDS } from "../tokens/system.mjs";

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const num = (v) => Math.round(v * 100) / 100;

/** the token parts of a prototype's ops (a whole op `{ kind: "style", scope: "token", token }`, or a token itself) */
export function tokenOpsOf(ops) {
  const out = [];
  for (const op of [].concat(ops || [])) {
    if (!op || typeof op !== "object") continue;
    if (op.kind === "style") { if (op.scope === "token" && op.token) out.push(op.token); continue; }
    if (op.kind === "role" || op.kind === "colour" || op.kind === "range" || SYSTEM_KINDS.includes(op.kind)) out.push(op);
  }
  return out;
}

/** where a role lives in a scale: the path of its px, by its name ("type/h2") or its custom property ("--type-h2") */
function rolePath(sc, name) {
  const groups = Object.entries(sc || {}).filter(([k, v]) => !k.startsWith("$") && v && typeof v === "object" && v.roles && typeof v.roles === "object");
  for (const [g, v] of groups) if (v.roles[name] && Array.isArray(v.roles[name].px)) return [g, "roles", name, "px"];
  if (String(name).startsWith("--")) for (const [g, v] of groups) for (const [n, r] of Object.entries(v.roles)) {
    if (r && Array.isArray(r.px) && (r.css || "--" + n.replace(/\//g, "-")) === name) return [g, "roles", n, "px"];
  }
  return null;
}

/** where a colour lives in the colours file: the adapter's reader may say (it may return { path }), else the first key */
function colourPath(data, name, S) {
  if (S && typeof S.readColours === "function") {
    try { const c = S.readColours(data).find((x) => x.name === name); if (c?.path) return c.path; } catch {}
  }
  return findKey(data, name);
}

/**
 * every token op applied, in order, to the texts of the scale and the colours files (only the values' characters
 * change); { error } names the first op that cannot be applied
 */
export function applyTokenOps(texts, ops, S = {}) {
  let { scale, colours } = texts;
  const files = {};
  for (const t of tokenOpsOf(ops)) {
    try {
      if (SYSTEM_KINDS.includes(t.kind)) {
        // the rest of the system: its value at its path in its file (the scale's own steps among them)
        const base = texts.read || ((f) => { try { return readFileSync(resolve(S.root || ".", f), "utf8"); } catch { return null; } });
        const read = (f) => (f === S.scale ? scale : f === S.colours ? colours : f in files ? files[f] : base(f));
        const r = applySystemTokens(read, [t], S);
        if (r.error) return { error: r.error };
        for (const [f, text] of Object.entries(r.files)) { if (f === S.scale) scale = text; else if (f === S.colours) colours = text; else files[f] = text; }
      } else if (t.kind === "role") {
        if (!Array.isArray(t.px) || t.px.length !== 2 || !t.px.every(Number.isFinite)) return { error: `${t.name}: a role's ends are two numbers` };
        const p = rolePath(JSON.parse(scale), t.name);
        if (!p) return { error: `no role ${t.name} in ${S.scale || "the scale"}` };
        scale = setIn(setIn(scale, [...p, 0], num(t.px[0])), [...p, 1], num(t.px[1]));
      } else if (t.kind === "colour") {
        if (colours == null) return { error: "the adapter names no colours file" };
        if (!HEX.test(t.value || "")) return { error: `${t.value} is not a colour (#rrggbb or #rrggbbaa)` };
        const p = colourPath(JSON.parse(colours), t.name, S);
        if (!p) return { error: `no colour ${t.name} in ${S.colours || "the colours file"}` };
        colours = setIn(colours, p, t.value.toLowerCase());
      } else if (t.kind === "range") {
        for (const k of ["from", "to"]) if (t[k] != null) {
          if (!Number.isFinite(t[k])) return { error: `range.${k}: ${t[k]} is not a number` };
          scale = setIn(scale, ["range", k], num(t[k]));
        }
        if (t.height) for (const k of ["from", "to"]) if (t.height[k] != null) {
          if (!Number.isFinite(t.height[k])) return { error: `range.height.${k}: ${t.height[k]} is not a number` };
          scale = setIn(scale, ["range", "height", k], num(t.height[k]));
        }
      } else return { error: `a token op of kind ${t.kind} is not known` };
    } catch (e) { return { error: e.message.replace(/^jsonedit: /, "") }; }
  }
  return { scale, colours, files };
}

/** declarations as CSS text, each in its selector and its at-rules, in the order given */
export function cssOfDecls(decls) {
  const groups = new Map();
  for (const d of decls) {
    const key = JSON.stringify([d.at || [], d.selector]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(`${d.prop}:${d.value}`);
  }
  let out = "";
  for (const [key, list] of groups) {
    const [at, selector] = JSON.parse(key);
    out += at.map((a) => `${a}{`).join("") + `${selector}{${list.join(";")}}` + "}".repeat(at.length);
  }
  return out;
}

/** the declarations of b that are new or changed against a (diffDecls when only values changed; looser otherwise) */
function changedDecls(a, b) {
  const strict = diffDecls(a, b);
  if (strict) return strict;
  const A = declsOf(a), out = [];
  for (const [k, v] of declsOf(b)) {
    if (A.get(k) === v) continue;
    const [at, selector, prop] = k.split(" :: ");
    out.push({ at: at ? at.split(" | ") : [], selector, prop, value: v });
  }
  return out;
}

let made = 0;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

export function createTokens(S, { log = () => {}, timeout = 30000 } = {}) {
  const root = S.root;
  const abs = (p) => resolve(root, p);
  // a folder of its own for each checker (the dev server, a CLI run), so two processes never build in one copy; the
  // folders of processes that have ended are cleared
  const base = join(S.cache, "copy");
  const copy = join(base, `${process.pid}-${++made}`);
  try { for (const f of readdirSync(base)) { const pid = +f.split("-")[0]; if (!(pid > 0) || (pid !== process.pid && !alive(pid))) rmSync(join(base, f), { recursive: true, force: true }); } } catch {}
  const inCopy = (p) => join(copy, p);
  const outputs = S.tokensCss || [];

  // ── the command, run in the copy: `node <script>` directly when it is that (30 ms on qq against 108 through npm) ──
  const pkg = () => { try { return JSON.parse(readFileSync(abs("package.json"), "utf8")); } catch { return {}; } };
  const command = () => {
    if (S.tokens) return [].concat(S.tokens);
    const script = pkg().scripts?.tokens;
    if (!script) return null;
    const words = script.trim().split(/\s+/);
    if (words[0] === "node" && words.length >= 2 && !/[;&|<>$`]/.test(script)) return words;   // a plain `node file args`
    return ["npm", "run", "--silent", "tokens"];
  };

  // ── what the copy mirrors ──
  const filesOf = (entry) => {
    const recursive = /\/\*\*$/.test(entry), rel = entry.replace(/\/\*\*$/, "").replace(/\/$/, "") || ".";
    const p = abs(rel);
    if (!existsSync(p)) return [];
    if (!statSync(p).isDirectory()) return [rel];
    const out = [];
    const walk = (d) => {
      for (const f of readdirSync(abs(d)).sort()) {
        const r = d === "." ? f : join(d, f);
        if (f === "node_modules" || f === ".git" || f === ".site-kit") continue;
        const st = statSync(abs(r));
        if (st.isDirectory()) { if (recursive) walk(r); } else out.push(r);
      }
    };
    walk(rel);
    return out;
  };
  const mirrored = () => {
    let entries;
    if (S.tokensCopy) entries = S.tokensCopy;
    else {
      const cmd = command() || [];
      entries = [
        ...cmd.slice(1).filter((a) => !a.startsWith("-") && existsSync(abs(a)) && statSync(abs(a)).isFile()),
        ...[S.scale, S.colours].filter(Boolean).map((f) => dirname(f) + "/"),
      ];
    }
    const set = new Set(["package.json", ...entries.flatMap(filesOf), ...systemFiles(S)].filter((f) => existsSync(abs(f))));
    for (const o of outputs) set.delete(o);                                  // the outputs are the build's to write
    return [...set];
  };

  // ── the copy: made once, refreshed by mtime and size; the scale and colours always written from the real text + ops ──
  let ready = false;
  const stamps = new Map();                                                  // file → "mtime:size" last copied
  const prepare = () => {
    if (!ready) {
      rmSync(copy, { recursive: true, force: true });
      mkdirSync(copy, { recursive: true });
      const nm = abs("node_modules");
      if (existsSync(nm)) try { symlinkSync(nm, inCopy("node_modules"), "dir"); } catch (e) { log(`tokens check: node_modules not linked (${e.message})`); }
      ready = true; stamps.clear();
    }
    const list = mirrored();
    for (const f of list) {
      if (f === S.scale || f === S.colours) continue;
      const st = statSync(abs(f)), stamp = `${st.mtimeMs}:${st.size}`;
      if (stamps.get(f) === stamp && existsSync(inCopy(f))) continue;
      const to = inCopy(f);
      mkdirSync(dirname(to), { recursive: true });
      try { if (lstatSync(to).isSymbolicLink()) rmSync(to); } catch {}
      copyFileSync(abs(f), to);
      stamps.set(f, stamp);
    }
    for (const o of outputs) mkdirSync(dirname(inCopy(o)), { recursive: true });
    return list;
  };

  const run = (cmd) => new Promise((done) => {
    const t0 = performance.now();
    const [bin, ...args] = cmd;
    let p;
    try { p = spawn(bin === "node" ? process.execPath : bin, args, { cwd: copy, env: { ...process.env, INIT_CWD: copy } }); }
    catch (e) { return done({ ok: false, infra: true, ms: performance.now() - t0, message: `could not run ${cmd.join(" ")}: ${e.message}` }); }
    let out = "", late = false;
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
    // a build that does not start or does not end has given no verdict: { infra: true }, never cached
    const timer = setTimeout(() => { late = true; p.kill(); }, timeout);
    p.on("error", (e) => { clearTimeout(timer); done({ ok: false, infra: true, ms: performance.now() - t0, message: `could not run ${cmd.join(" ")}: ${e.message}` }); });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (late) return done({ ok: false, infra: true, ms: performance.now() - t0, message: `the tokens build took more than ${timeout / 1000} s (${cmd.join(" ")})` });
      done(code === 0 ? { ok: true, ms: performance.now() - t0, out } : { ok: false, ms: performance.now() - t0, message: buildMessage(out) });
    });
  });

  const readOr = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
  const hash = (s) => createHash("sha1").update(s).digest("hex");

  /** one build in the copy with these texts of the scale and the colours; { ok, message, css: { output: text }, ms } */
  const build = async (texts) => {
    const cmd = command();
    if (!cmd) return { ok: false, message: "the site has no tokens build (studio.tokens, or an npm script «tokens»)", ms: 0 };
    prepare();
    if (S.scale) { mkdirSync(dirname(inCopy(S.scale)), { recursive: true }); if (readOr(inCopy(S.scale)) !== texts.scale) writeFileSync(inCopy(S.scale), texts.scale); }
    if (S.colours && texts.colours != null) { mkdirSync(dirname(inCopy(S.colours)), { recursive: true }); if (readOr(inCopy(S.colours)) !== texts.colours) writeFileSync(inCopy(S.colours), texts.colours); }
    // the system's files: the ops' texts, or the site's own (an earlier check may have left its edit in the copy)
    for (const f of systemFiles(S)) {
      if (f === S.scale || f === S.colours) continue;
      const want = texts.files?.[f] ?? readOr(abs(f));
      if (want == null) continue;
      mkdirSync(dirname(inCopy(f)), { recursive: true });
      if (readOr(inCopy(f)) !== want) writeFileSync(inCopy(f), want);
    }
    for (const o of outputs) rmSync(inCopy(o), { force: true });            // never diff what an earlier build left
    const b = await run(cmd);
    if (!b.ok) return b;
    const css = {};
    for (const o of outputs) {
      const t = readOr(inCopy(o));
      if (t == null) return { ok: false, ms: b.ms, message: `the tokens build ran in the copy but wrote no ${o}` };
      css[o] = t;
    }
    return { ok: true, ms: b.ms, css };
  };

  // ── checks: one at a time, cached by the ops' token parts and a stamp of the real inputs ──
  const cache = new Map();                                                   // key → Promise<result>
  const LIMIT = 64;
  let queue = Promise.resolve();
  const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };
  let baseline = null;                                                       // { key, css } a no-ops build, when the site has no token CSS yet

  const inputs = () => {
    const scale = S.scale ? readOr(abs(S.scale)) : null;
    const colours = S.colours ? readOr(abs(S.colours)) : null;
    const real = Object.fromEntries(outputs.map((o) => [o, readOr(abs(o))]));
    const others = mirrored().filter((f) => f !== S.scale && f !== S.colours).map((f) => { const st = statSync(abs(f)); return `${f}:${st.mtimeMs}:${st.size}`; });
    return { scale, colours, real, stamp: hash(JSON.stringify([scale, colours, real, others, command()])) };
  };

  const check = async (ops) => {
    const t0 = performance.now();
    const tokens = tokenOpsOf(ops);
    const key0 = JSON.stringify(tokens);
    const result = await serial(async () => {
      if (!S.scale || !existsSync(abs(S.scale))) return { ok: false, message: `no scale file (${S.scale || "paths.scale"})` };
      const inp = inputs();
      const key = inp.stamp + key0;
      if (cache.has(key)) { const r = await cache.get(key); cache.delete(key); cache.set(key, Promise.resolve(r)); return { ...r, cached: true }; }
      const work = (async () => {
        const texts = applyTokenOps({ scale: inp.scale, colours: inp.colours }, tokens, S);
        if (texts.error) return { ok: false, message: texts.error, css: "", changed: [] };
        const b = await build(texts);
        if (!b.ok) return { ok: false, message: b.message, css: "", changed: [], buildMs: b.ms, ...(b.infra ? { infra: true } : {}) };
        const decls = [], media = {};
        for (const o of outputs) {
          let before = inp.real[o];
          if (before == null) {                                              // the site has not built its tokens yet: a no-ops build is the base
            if (baseline?.key !== inp.stamp + o) {
              const z = await build({ scale: inp.scale, colours: inp.colours });
              if (!z.ok) return { ok: false, message: `the site's own tokens do not build: ${z.message}`, css: "", changed: [], infra: true };
              baseline = { key: inp.stamp + o, css: z.css[o] };
            }
            before = baseline.css;
          }
          decls.push(...changedDecls(before, b.css[o]));
          // a moved @custom-media (a layout step: no declaration changes): its condition before and after
          const cm = (t) => Object.fromEntries([...String(t || "").matchAll(/@custom-media\s+(--[\w-]+)\s+([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
          const A = cm(before), B = cm(b.css[o]);
          for (const [k, v] of Object.entries(B)) if (A[k] != null && A[k] !== v) media[k] = { from: A[k], to: v };
        }
        return { ok: true, message: "", css: cssOfDecls(decls), changed: [...new Set(decls.filter((d) => d.prop.startsWith("--")).map((d) => d.prop))], decls, media, buildMs: b.ms };
      })().catch((e) => ({ ok: false, infra: true, message: `the tokens check failed: ${e.message}`, css: "", changed: [] }));
      cache.set(key, work);
      while (cache.size > LIMIT) cache.delete(cache.keys().next().value);
      const r = await work;
      if (r.infra) cache.delete(key);                                        // no verdict: the next check tries again
      return { ...r, cached: false };
    });
    return { ...result, ms: Math.round((performance.now() - t0) * 10) / 10 };
  };

  return { check, copy, mirrored, close: () => { cache.clear(); rmSync(copy, { recursive: true, force: true }); ready = false; } };
}
