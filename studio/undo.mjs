// The studio's undo journal (CONTRACTS.md §12). A step is { label, by, head, files: [{ file, before, after }] }, a
// file's text before and after (null: it did not exist). Steps on the prototype also know what they did as ops, so
// they are undone by doing the opposite to the file as it is now (an agent's op written after a person's never makes
// the person's step «changed on disk»). ⌘Z undoes the latest step of the studio's (a person's) and leaves Claude's
// alone, as Figma undoes only your own. A step whose other files changed since is dropped with a note; when git's
// HEAD moved, the steps of files the move changed are dropped, and the next undo says so once.
import { execFileSync } from "node:child_process";

/** ops in a prototype text, or null when it does not parse */
const opsOf = (text) => { if (text == null) return []; try { const p = JSON.parse(text); return Array.isArray(p.ops) ? p.ops : []; } catch { return null; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** what a prototype step did: the ops it added and those it removed (with where they stood) */
export function protoDiff(before, after) {
  const a = opsOf(before), b = opsOf(after);
  if (!a || !b) return null;
  const inB = new Map(b.map((o) => [o.id, o])), inA = new Map(a.map((o) => [o.id, o]));
  const removed = a.map((o, i) => ({ op: o, index: i })).filter(({ op }) => !inB.has(op.id) || !same(inB.get(op.id), op));
  const added = b.filter((o) => !inA.has(o.id) || !same(inA.get(o.id), o));
  return { added, removed };
}

/** the prototype now, with a step's ops taken back (dir "undo") or done again ("redo"): ops it added are taken out
 *  (when they are still as it left them), ops it removed come back near where they stood. Returns the new ops, or null
 *  when the file does not parse. */
export function protoApply(nowText, diff, dir, format) {
  const now = opsOf(nowText);
  if (!now) return null;
  const out = (dir === "undo" ? diff.added : diff.removed.map((r) => r.op));
  const back = (dir === "undo" ? diff.removed : diff.added.map((op, i) => ({ op, index: Infinity + i })));
  let ops = now.filter((o) => !out.some((x) => x.id === o.id && same(x, o)));
  for (const r of back) {
    ops = ops.filter((o) => o.id !== r.op.id);
    const i = Number.isFinite(r.index) ? Math.min(r.index, ops.length) : ops.length;
    ops.splice(i, 0, r.op);
  }
  const p = JSON.parse(nowText || '{"version":1,"ops":[]}');
  return format({ version: p.version || 1, ops });
}

export const isClaude = (by) => /^claude$/i.test(String(by || ""));

/** HEAD's commit, or null outside git */
export function headOf(root) {
  try { return execFileSync("git", ["rev-parse", "-q", "--verify", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null; } catch { return null; }
}
/** the files that differ between two commits (relative to the repository's top) mapped to the site's root */
export function changedBetween(root, a, b) {
  try {
    const top = execFileSync("git", ["rev-parse", "--show-prefix"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const out = execFileSync("git", ["diff", "--name-only", a, b], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return new Set(out.split("\n").filter(Boolean).filter((f) => f.startsWith(top)).map((f) => f.slice(top.length)));
  } catch { return null; }
}

/**
 * createJournal({ root, read(file) → text | null, protoFile, format }) → {
 *   done, undone, record(step), pick(dir) → { step, notes } (the step to undo or redo now, after the drops), history(),
 *   texts(step, dir) → [{ file, text }] | { error }  what to write for it
 * }
 */
export function createJournal({ root, read, protoFile, format }) {
  const done = [], undone = [];
  let lastHead = headOf(root), headNote = null;
  /** git's HEAD moved since the last look: drop every step whose files the move changed */
  const checkHead = () => {
    const h = headOf(root);
    if (!h || h === lastHead) return;
    const was = lastHead; lastHead = h;
    if (!was) return;
    const moved = changedBetween(root, was, h);
    if (!moved) return;
    let n = 0;
    for (const list of [done, undone]) for (let i = list.length - 1; i >= 0; i--) if (list[i].files.some((f) => moved.has(f.file))) { list.splice(i, 1); n++; }
    if (n) headNote = `git's HEAD moved (a checkout or a pull): ${n} step${n > 1 ? "s" : ""} on files it changed ${n > 1 ? "were" : "was"} dropped`;
  };
  const record = (step) => {
    checkHead();
    const s = { label: step.label || "Edit", by: step.by || "studio", head: lastHead, files: step.files.filter((f) => f.before !== f.after) };
    if (!s.files.length) return;
    for (const f of s.files) if (f.file === protoFile) f.proto = protoDiff(f.before, f.after);
    done.push(s);
    // a person's new step ends what they could redo; Claude's steps leave it
    if (!isClaude(s.by)) for (let i = undone.length - 1; i >= 0; i--) if (!isClaude(undone[i].by)) undone.splice(i, 1);
  };
  /** the latest step of a person's that can be undone (dir "undo") or redone */
  const pick = (dir) => {
    checkHead();
    const from = dir === "undo" ? done : undone;
    const notes = [];
    if (headNote) { notes.push(headNote); headNote = null; }
    for (let i = from.length - 1; i >= 0; i--) {
      const s = from[i];
      if (isClaude(s.by)) continue;
      return { step: s, index: i, notes };
    }
    return { step: null, notes };
  };
  /** what to write to undo or redo a step, or why it cannot be */
  const texts = (s, dir) => {
    const key = dir === "undo" ? "after" : "before", put = dir === "undo" ? "before" : "after";
    const out = [], moved = [];
    for (const f of s.files) {
      const now = read(f.file);
      if (now === f[key]) { out.push({ file: f.file, text: f[put] }); continue; }
      if (f.proto) { const t = protoApply(now, f.proto, dir, format); if (t != null) { out.push({ file: f.file, text: t }); continue; } }
      moved.push(f.file);
    }
    return moved.length ? { error: `${moved.join(", ")} changed on disk since «${s.label}»; that step is dropped (git has the rest)` } : out;
  };
  const move = (dir, i) => { const from = dir === "undo" ? done : undone, to = dir === "undo" ? undone : done; const [s] = from.splice(i, 1); to.push(s); };
  const drop = (dir, i) => { (dir === "undo" ? done : undone).splice(i, 1); };
  return { done, undone, record, pick, texts, move, drop, checkHead };
}
