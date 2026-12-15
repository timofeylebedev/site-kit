// site-kit studio history [--n 30]          the snapshots of the studio's folder (refs/studio/work), newest first
// site-kit studio restore <n | sha> [--dry-run]   the folder as it was in one (the state before it is kept first)
// The studio's folder (design/studio) is never tracked by git; the dev server keeps its history in a private ref
// (studio/history.mjs, CONTRACTS.md §9).
import { options } from "../../lib/config.mjs";
import { SLUG, settingsOf } from "../settings.mjs";
import { snapshots, restore, snapshot, REF } from "../history.mjs";

const USAGE = `site-kit ${SLUG} history [--n 30]
  the snapshots of the studio's own folder, newest first (git's private ref ${REF}; in a linked worktree ${REF}-<its name>)
site-kit ${SLUG} restore <n | sha> [--dry-run]
  put the folder back as it was in a snapshot (the state before is kept as a snapshot first)`;

export async function run(sub, args, cfg) {
  if (args.includes("--help")) { console.log(USAGE); return 0; }
  const S = settingsOf(cfg), opt = options(args, ["n"]);
  if (sub === "history") {
    snapshot(S, "site-kit studio history");
    const list = snapshots(S, +opt("n", 30) || 30);
    if (!list.length) { console.log(`No snapshots of ${S.dir}/ yet (they start with the first change in the studio; the site must be in git).`); return 0; }
    for (const s of list) console.log(`${String(s.n).padStart(3)}  ${s.sha.slice(0, 7)}  ${s.time.replace("T", " ").slice(0, 16)}  ${s.files} files  ${s.label}`);
    console.log(`\nPut one back: site-kit ${SLUG} restore <n> (--dry-run first shows what changes)`);
    return 0;
  }
  const which = args.find((a) => !a.startsWith("--"));
  if (!which) { console.error(USAGE); return 2; }
  const r = restore(S, which, { dryRun: !!opt("dry-run") });
  if (!r.ok) { console.error(`${SLUG} restore: ${r.error}`); return 1; }
  const what = `${r.write.length} file${r.write.length === 1 ? "" : "s"} written, ${r.remove.length} removed`;
  if (r.dryRun) { console.log(`Restoring ${r.sha.slice(0, 7)} («${r.snapshot.label}», ${r.snapshot.time}) would mean: ${what}`); for (const f of r.write) console.log(`  write   ${f}`); for (const f of r.remove) console.log(`  remove  ${f}`); return 0; }
  console.log(`Restored ${r.sha.slice(0, 7)} («${r.snapshot.label}»): ${what}. The state before is snapshot ${r.before ? r.before.slice(0, 7) : "(none: nothing had changed)"}.`);
  return 0;
}
