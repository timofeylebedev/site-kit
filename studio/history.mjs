// The studio's work, versioned without touching the branch (CONTRACTS.md §9). The studio's own folder (S.dir, default
// design/studio) is never tracked, so git never blocks on it; its history is kept in a private ref instead,
// refs/studio/work (a linked worktree: refs/studio/work-<its name>), written with git's plumbing and an index file of its own (`git rev-parse --git-path
// studio-index`), so `git status`, the index and every branch stay exactly as they were. No git: no history, and the
// studio works the same.
//
//   snapshot(S, label) → { ok, sha, skipped? }       a commit of the folder now (skipped when nothing changed)
//   snapshots(S, n)    → [{ n, sha, time, label, files }]   newest first
//   restore(S, which, { dryRun }) → { ok, sha, write: [files], remove: [files] }   the folder as it was in a snapshot
//   createSnapshots(S, { log }) → { soon(label), now(label), close() }   at most one snapshot every 10 s after a change
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { resolve, join, relative, dirname } from "node:path";

export const REF = "refs/studio/work";
const ID = { GIT_AUTHOR_NAME: "Studio", GIT_AUTHOR_EMAIL: "studio@site-kit.invalid", GIT_COMMITTER_NAME: "Studio", GIT_COMMITTER_EMAIL: "studio@site-kit.invalid" };

const git = (root, args, { env = {}, input } = {}) => execFileSync("git", args, { cwd: root, encoding: "utf8", input, env: { ...process.env, ...env }, stdio: [input == null ? "ignore" : "pipe", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trim();
const tryGit = (root, args, o) => { try { return git(root, args, o); } catch { return null; } };

/** the ref of this checkout: REF in the main one; a linked worktree (git worktree add) keeps its own,
 *  refs/studio/work-<its name>, so two checkouts of one repository never mix their snapshots */
export function refOf(root) {
  const gd = tryGit(root, ["rev-parse", "--path-format=absolute", "--git-dir"]), cd = tryGit(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!gd || !cd || resolve(gd) === resolve(cd)) return REF;
  return `${REF}-${(gd.split(/[\\/]/).pop() || "worktree").replace(/[^A-Za-z0-9_-]+/g, "-")}`;
}

/** the repository the site is in, or null */
export const inGit = (root) => tryGit(root, ["rev-parse", "--is-inside-work-tree"]) === "true";

export function snapshot(S, label = "studio") {
  const root = S.root, dir = S.dir;
  if (!inGit(root)) return { ok: false, skipped: "not a git repository" };
  if (!existsSync(resolve(root, dir))) return { ok: true, skipped: "nothing yet" };
  const index = tryGit(root, ["rev-parse", "--path-format=absolute", "--git-path", "studio-index"]) || resolve(root, ".git", "studio-index");
  const env = { GIT_INDEX_FILE: index };
  try {
    git(root, ["read-tree", "--empty"], { env });
    git(root, ["add", "-A", "-f", "--", dir], { env });
    const tree = git(root, ["write-tree"], { env });
    const ref = refOf(root);
    const parent = tryGit(root, ["rev-parse", "-q", "--verify", ref + "^{commit}"]);
    if (parent && tryGit(root, ["rev-parse", parent + "^{tree}"]) === tree) return { ok: true, sha: parent, skipped: "unchanged" };
    const named = tryGit(root, ["config", "user.email"]) ? {} : ID;
    const sha = git(root, ["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", `${label}`.slice(0, 200)], { env: named });
    git(root, ["update-ref", "-m", "studio snapshot", ref, sha, ...(parent ? [parent] : [])]);
    return { ok: true, sha };
  } catch (e) { return { ok: false, error: String(e.stderr || e.message).trim().split("\n")[0] }; }
  finally { try { rmSync(index); } catch {} }
}

export function snapshots(S, n = 30) {
  if (!inGit(S.root)) return [];
  const ref = refOf(S.root);
  if (!tryGit(S.root, ["rev-parse", "-q", "--verify", ref])) return [];
  const out = tryGit(S.root, ["log", `-${n}`, "--format=%H%x09%ct%x09%s", ref]) || "";
  return out.split("\n").filter(Boolean).map((l, i) => {
    const [sha, t, label] = l.split("\t");
    const files = (tryGit(S.root, ["ls-tree", "-r", "--name-only", "--full-tree", sha]) || "").split("\n").filter(Boolean).length;
    return { n: i + 1, sha, time: new Date(+t * 1000).toISOString(), label, files };
  });
}

/** every file under a folder, relative to the site's root */
const walk = (root, dir) => { const out = []; const go = (d) => { let names = []; try { names = readdirSync(resolve(root, d)); } catch { return; } for (const f of names) { const p = join(d, f); const st = statSync(resolve(root, p)); if (st.isDirectory()) go(p); else out.push(p); } }; go(dir); return out; };

export function restore(S, which, { dryRun = false } = {}) {
  const root = S.root;
  if (!inGit(root)) return { ok: false, error: "the site is not in a git repository: there is no history" };
  const list = snapshots(S, 500);
  const pick = /^\d{1,3}$/.test(String(which)) ? list.find((x) => x.n === +which) : list.find((x) => x.sha.startsWith(String(which)));
  if (!pick) return { ok: false, error: `no snapshot ${which} (site-kit studio history lists them)` };
  const top = tryGit(root, ["rev-parse", "--show-prefix"]) || "";
  const names = (git(root, ["ls-tree", "-r", "--name-only", "--full-tree", pick.sha]) || "").split("\n").filter(Boolean).map((f) => f.startsWith(top) ? f.slice(top.length) : f);
  const want = new Set(names), have = walk(root, S.dir).filter((f) => !/\.tmp$/.test(f));
  // the migration's mark stays whatever the snapshot holds: else a snapshot older than it would bring round 2's files back
  const mark = join(S.dir || "design/studio", ".migrated").replace(/\\/g, "/");
  const remove = have.filter((f) => !want.has(f) && f.replace(/\\/g, "/") !== mark);
  const write = names.filter((f) => { let now = null; try { now = readFileSync(resolve(root, f)); } catch {} const then = execFileSync("git", ["show", `${pick.sha}:${top}${f}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 }); return !now || !now.equals(then); });
  if (dryRun) return { ok: true, sha: pick.sha, snapshot: pick, write, remove, dryRun: true };
  const before = snapshot(S, `before restoring ${pick.sha.slice(0, 7)}`);
  for (const f of write) { const then = execFileSync("git", ["show", `${pick.sha}:${top}${f}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 }); mkdirSync(dirname(resolve(root, f)), { recursive: true }); writeFileSync(resolve(root, f), then); }
  for (const f of remove) rmSync(resolve(root, f), { force: true });
  return { ok: true, sha: pick.sha, snapshot: pick, write, remove, before: before.sha || null };
}

/** at most one snapshot every `every` ms after a change (the server's) */
export function createSnapshots(S, { log = () => {}, every = 10000 } = {}) {
  let timer = null, last = 0, label = null, closed = false;
  const now = (l) => { timer = null; last = Date.now(); const r = snapshot(S, l || label || "studio"); label = null; if (!r.ok && r.error) log(`studio: the snapshot of ${S.dir} failed: ${r.error}`); return r; };
  return {
    soon(l) { if (closed) return; label = l || label; if (timer) return; timer = setTimeout(() => now(), Math.max(0, every - (Date.now() - last))); timer.unref?.(); },
    now,
    close() { closed = true; if (timer) { clearTimeout(timer); now(); } },
  };
}
