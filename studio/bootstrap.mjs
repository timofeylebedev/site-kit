#!/usr/bin/env node
// The start of a site's studio (comment 46): a site copies this file (qq: build/studio.mjs) and its `npm run studio`
// runs it. It needs nothing but Node, because the kit in node_modules may be the wrong one: after a `git pull` that
// moved the kit's pin, node_modules still holds the older kit until `npm install`, and an older kit cannot clear what
// this round's start clears.
//
//   1. the kit node_modules holds is the one package-lock.json names (else: npm install, said in one line)
//   2. the site's pages are generated (npm run predev, when the site has it)
//   3. site-kit studio start (studio/start.mjs): leftover servers, Playwright's lock, the browser, then Vite
//
// Arguments are passed on to `site-kit studio start` (--port 5173, --no-open). The kit's tests run this very file
// (test/studio-start.test.mjs); keep the site's copy the same (the kit's `studio start` says when it differs: it reads
// the file the site's `studio` script runs).
import { readFileSync, existsSync, rmSync, writeFileSync, renameSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { join } from "node:path";

const root = process.cwd();
const say = (s) => console.log(s);
const npm = process.env.SK_NPM || (process.platform === "win32" ? "npm.cmd" : "npm");
const read = (f) => { try { return JSON.parse(readFileSync(join(root, f), "utf8")); } catch { return null; } };
const sha = (r) => (r ? (r.match(/#([0-9a-f]{7,40})$/) || [null, r])[1].slice(0, 7) : "none");

// 1. the kit the lock names. npm's own record (node_modules/.package-lock.json) is not enough: after a pull that moved
// the kit's pin, `npm install` can answer «up to date», write the new commit into its record and leave the old kit's
// files in place (measured, Dec 2026). So the bootstrap keeps its own record of the kit it installed, and installs
// by removing the folder first, which npm always fills from the lock.
const want = read("package-lock.json")?.packages?.["node_modules/site-kit"]?.resolved || null;
const there = existsSync(join(root, "node_modules/site-kit/package.json"));
const have = there ? read("node_modules/.package-lock.json")?.packages?.["node_modules/site-kit"]?.resolved || "unknown" : null;
let mine = null; try { mine = readFileSync(join(root, "node_modules/.site-kit-installed"), "utf8").trim(); } catch {}
if (want && (!there || have !== want || mine !== want)) {
  say(!there ? `site-kit is not installed: installing ${sha(want)}, the kit the lock names…`
    : have !== want ? `node_modules holds site-kit ${sha(have)}, the lock names ${sha(want)}: installing it…`
    : `Installing site-kit ${sha(want)}, the kit the lock names (npm can leave an older kit in place after a pull)…`);
  // the kit there is set aside, not removed: if the install fails (offline), it is put back and the site still builds
  const kitDir = join(root, "node_modules/site-kit"), aside = join(root, "node_modules/.site-kit-before-install");
  rmSync(aside, { recursive: true, force: true });
  if (there) renameSync(kitDir, aside); else rmSync(kitDir, { recursive: true, force: true });
  const r = spawnSync(npm, ["install", "--no-audit", "--no-fund"], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  if (r.status !== 0 || !existsSync(join(kitDir, "package.json"))) {
    if (existsSync(aside)) { rmSync(kitDir, { recursive: true, force: true }); renameSync(aside, kitDir); }
    say(`npm install failed (exit ${r.status})${existsSync(aside) || there ? "; the kit that was there is back in place" : ""}. The studio cannot start with another kit than the lock names: run npm install and read its message.`);
    process.exit(1);
  }
  rmSync(aside, { recursive: true, force: true });
  writeFileSync(join(root, "node_modules/.site-kit-installed"), want + "\n");
  say(`Installed site-kit ${sha(want)}.`);
}

// 2. the pages, as `npm run dev` makes them
const pkg = read("package.json") || {};
if (pkg.scripts?.predev) {
  const r = spawnSync(npm, ["run", "--silent", "predev"], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  if (r.status !== 0) { say(`The site's predev step failed (npm run predev, exit ${r.status}): its message is above.`); process.exit(r.status || 1); }
}

// 3. the studio
const kit = join(root, "node_modules/site-kit/bin/site-kit.mjs");
const child = spawn(process.execPath, [kit, "studio", "start", ...process.argv.slice(2)], { cwd: root, stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { try { child.kill(sig); } catch {} });
child.on("exit", (code, sig) => process.exit(code ?? (sig ? 1 : 0)));
