// Round 2's studio work moves into the studio's own folder (CONTRACTS.md §9): when `design/studio/prototype.json` is not
// there and round 2's `design/prototype/prototype.json` is, its ops are copied in; the same for the drafts
// (`design/prototype/drafts/`) and the comments (`design/comments/*.json`). The old files are left alone: git owns
// them. Runs in the server and in the start command; returns one line saying what moved, or null. It runs once: a mark,
// `<S.dir>/.migrated`, keeps a prototype undone to nothing (its file removed) or comments all deleted from coming back
// from round 2's old files at the next start.
import { existsSync, mkdirSync, readdirSync, copyFileSync, statSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";

const OLD = { prototype: "design/prototype", comments: "design/comments" };

const copyTree = (from, to) => {
  let n = 0;
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(from)) {
    const a = join(from, f), b = join(to, f);
    if (statSync(a).isDirectory()) n += copyTree(a, b);
    else if (!existsSync(b)) { copyFileSync(a, b); n++; }
  }
  return n;
};

export function migrate(S) {
  const abs = (p) => resolve(S.root, p);
  const moved = [];
  const usesNew = S.prototype !== OLD.prototype || S.comments !== OLD.comments;
  const mark = join(S.dir || "design/studio", ".migrated");
  if (!usesNew || existsSync(abs(mark))) return null;
  // only when the adapter uses the new places (an adapter that names round 2's places keeps them)
  if (S.prototype !== OLD.prototype) {
    const to = join(S.prototype, "prototype.json"), from = join(OLD.prototype, "prototype.json");
    if (!existsSync(abs(to)) && existsSync(abs(from))) { mkdirSync(abs(S.prototype), { recursive: true }); copyFileSync(abs(from), abs(to)); moved.push(`the prototype (${from})`); }
    const dTo = join(S.prototype, "drafts"), dFrom = join(OLD.prototype, "drafts");
    if (!existsSync(abs(dTo)) && existsSync(abs(dFrom))) { const n = copyTree(abs(dFrom), abs(dTo)); if (n) moved.push(`${n} draft file${n > 1 ? "s" : ""} (${dFrom}/)`); }
  }
  if (S.comments !== OLD.comments && existsSync(abs(OLD.comments))) {
    const have = existsSync(abs(S.comments)) && readdirSync(abs(S.comments)).some((f) => f.endsWith(".json"));
    const old = readdirSync(abs(OLD.comments)).filter((f) => f.endsWith(".json"));
    if (!have && old.length) { mkdirSync(abs(S.comments), { recursive: true }); for (const f of old) copyFileSync(abs(join(OLD.comments, f)), abs(join(S.comments, f))); moved.push(`${old.length} comment${old.length > 1 ? "s" : ""} (${OLD.comments}/)`); }
  }
  mkdirSync(abs(S.dir || "design/studio"), { recursive: true });
  writeFileSync(abs(mark), `round 2's work was looked for here once (${new Date().toISOString()})${moved.length ? ": " + moved.join(", ") : ": none"}\n`);
  return moved.length ? `${S.slug || "studio"}: moved round 2's work into ${S.dir}/ (never tracked by git): ${moved.join(", ")}; the old files are left for git` : null;
}
