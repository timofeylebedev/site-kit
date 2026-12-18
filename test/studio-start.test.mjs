// The start (comment 46; studio/start.mjs, studio/bootstrap.mjs): each obstacle round 2's start met on a used Mac,
// recreated here, and the one start command getting past it with one line that says what it did.
//   - a studio of this site from an older kit still running on 5173, other sites' dev servers on the next ports
//   - an install that hangs holding Playwright's lock; a lock left by a process that no longer exists
//   - Playwright 1.56 on Node 26 (it hangs unpacking): the install runs with Node 22
//   - node_modules holding an older kit than the lock names
//   - the studio's work uncommitted during a git pull
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, realpathSync, rmSync, symlinkSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { clearPorts, fixBrowser, kitMatchesLock, portTaken, listeners, bootstrapDiffers } from "../studio/start.mjs";
import { diagnose } from "../studio/browser.mjs";
import { migrate } from "../studio/migrate.mjs";
import { settingsOf } from "../studio/settings.mjs";
import { makeSite } from "./studio-harness.mjs";

const KIT = resolve(import.meta.dirname, "..");
const tmp = (p) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const hasLsof = spawnSync("lsof", ["-v"]).error == null;

/** a server process in a folder, as a dev server is: { pid, kill } (a studio answers api/state with its site) */
async function server(cwd, port, { site = null } = {}) {
  const code = `require("http").createServer((q, s) => { if (${JSON.stringify(!!site)} && q.url.startsWith("/__studio/api/state")) { s.setHeader("content-type", "application/json"); return s.end(JSON.stringify({ site: ${JSON.stringify(site)} })); } s.end("hi"); }).listen(${port}, "127.0.0.1");`;
  const p = spawn(process.execPath, ["-e", code], { cwd, stdio: "ignore" });
  for (let i = 0; i < 100 && !(await portTaken(port)); i++) await sleep(50);
  return { pid: p.pid, kill: () => { try { p.kill("SIGKILL"); } catch {} } };
}
/** n consecutive free ports */
async function freeRun(n) {
  for (let tries = 0; tries < 50; tries++) {
    const p = 20000 + Math.floor(Math.random() * 30000);
    let ok = true; for (let i = 0; i < n; i++) if (await portTaken(p + i)) { ok = false; break; }
    if (ok) return p;
  }
  throw new Error("no free ports");
}

test("ports: this site's old studio is stopped; other sites' servers are left alone and the studio takes the first free port", { skip: !hasLsof && "needs lsof" }, async () => {
  const site = tmp("sk-start-site-"), other = tmp("sk-start-other-");
  const P = await freeRun(4);
  const old = await server(site, P, { site: "QQ Coffee" });          // an older studio of this site on «5173»
  const a = await server(other, P + 1), b = await server(other, P + 2);   // other dev servers on «5174», «5175»
  try {
    assert.deepEqual(listeners(P).map((l) => [l.pid, l.cwd]), [[old.pid, site]]);
    const lines = [];
    const port = await clearPorts(site, { from: P, count: 4, say: (s) => lines.push(s), name: "QQ Coffee" });
    assert.equal(port, P, "the old studio's port is free again");
    assert.equal(alive(old.pid), false, "the old studio is stopped");
    assert.ok(alive(a.pid) && alive(b.pid), "the other sites' servers are left alone");
    assert.deepEqual(lines, [`Stopped a studio of this site left running on port ${P} (process ${old.pid}).`]);
    // another site on the first port too: the studio takes the next free one and says why
    const c = await server(other, P);
    try {
      const more = [];
      assert.equal(await clearPorts(site, { from: P, count: 4, say: (s) => more.push(s) }), P + 3);
      assert.equal(more.length, 1); assert.match(more[0], new RegExp(`^Ports ${P}–${P + 2} are used by other programs .*${other.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*: left alone; the studio takes ${P + 3}\\.$`));
    } finally { c.kill(); }
  } finally { old.kill(); a.kill(); b.kill(); rmSync(site, { recursive: true, force: true }); rmSync(other, { recursive: true, force: true }); }
});

/** a site with a Playwright of a given version (its package files only) and a registry folder of its own */
function pwSite(version) {
  const root = tmp("sk-start-pw-");
  writeFileSync(join(root, "package.json"), `{ "name": "s", "private": true }`);
  mkdirSync(join(root, "node_modules/playwright"), { recursive: true });
  mkdirSync(join(root, "node_modules/playwright-core"), { recursive: true });
  writeFileSync(join(root, "node_modules/playwright/package.json"), JSON.stringify({ name: "playwright", version, dependencies: { "playwright-core": version } }));
  writeFileSync(join(root, "node_modules/playwright-core/package.json"), JSON.stringify({ name: "playwright-core", version }));
  writeFileSync(join(root, "node_modules/playwright-core/browsers.json"), JSON.stringify({ browsers: [{ name: "chromium-headless-shell", revision: "1194", browserVersion: "141.0" }] }));
  const reg = join(root, "registry"); mkdirSync(reg);
  return { root, reg, env: { PLAYWRIGHT_BROWSERS_PATH: reg } };
}

test("Playwright: a lock left by a process that no longer exists is removed, then the browser installs in the background", async () => {
  const s = pwSite("1.65.2");
  try {
    mkdirSync(join(s.reg, "__dirlock"));
    const old = (Date.now() - 3600_000) / 1000; utimesSync(join(s.reg, "__dirlock"), old, old);
    const lines = [], installs = [];
    const r = fixBrowser({ root: s.root }, { say: (x) => lines.push(x), install: (root, cmd) => { installs.push(cmd); return ".site-kit/studio/install.log"; }, opts: { env: s.env, processes: () => [] } });
    assert.equal(existsSync(join(s.reg, "__dirlock")), false, "the lock is gone");
    assert.equal(r.installing, true);
    assert.match(lines[0], /^Removed the lock a Playwright install left when it stopped \(.*__dirlock\)\.$/);
    assert.match(lines[1], /^Installing Chromium for the studio's pictures in the background; the frames work meanwhile \(log: \.site-kit\/studio\/install\.log\)\.$/);
    assert.match(installs[0], /PLAYWRIGHT_BROWSERS_PATH=.* npx playwright install chromium$/);
  } finally { rmSync(s.root, { recursive: true, force: true }); }
});

test("Playwright: an install that hangs holding the lock is stopped, its lock removed, the browser installed again", async () => {
  const s = pwSite("1.65.2");
  // a real process whose command is an install (`… playwright/cli.js install chromium`) that never touches its lock
  const cli = join(s.root, "node_modules/playwright/cli.js");
  writeFileSync(cli, "setInterval(() => {}, 1000);\n");
  const hung = spawn(process.execPath, [cli, "install", "chromium"], { stdio: "ignore", env: { ...process.env, ...s.env } });
  // another site's install, into another folder, running at the same time: never stopped
  const elsewhere = join(s.root, "other-registry"); mkdirSync(elsewhere);
  const foreign = spawn(process.execPath, [cli, "install", "chromium"], { stdio: "ignore", env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: elsewhere } });
  try {
    await sleep(200);
    mkdirSync(join(s.reg, "__dirlock"));
    const old = (Date.now() - 120_000) / 1000; utimesSync(join(s.reg, "__dirlock"), old, old);
    const d = diagnose({ root: s.root }, { env: s.env });
    assert.equal(d.problem, "stale-lock"); assert.ok(d.lock.processes.some((p) => p.pid === hung.pid), "the hung install is found by its command");
    const lines = [], installs = [];
    fixBrowser({ root: s.root }, { say: (x) => lines.push(x), install: (root, cmd) => { installs.push(cmd); return ".site-kit/studio/install.log"; }, opts: { env: s.env } });
    await sleep(300);
    assert.equal(alive(hung.pid), false, "the hung install is stopped");
    assert.equal(alive(foreign.pid), true, "another folder's install is left alone");
    assert.ok(!d.lock.processes.some((p) => p.pid === foreign.pid), "and not counted as holding this lock");
    assert.equal(existsSync(join(s.reg, "__dirlock")), false);
    assert.match(lines[0], new RegExp(`^Stopped a Playwright install that hung \\(process ${hung.pid}\\) and removed its lock\\.$`));
    assert.equal(installs.length, 1);
  } finally { for (const p of [hung, foreign]) try { p.kill("SIGKILL"); } catch {} rmSync(s.root, { recursive: true, force: true }); }
});

test("Playwright 1.56 on Node 26: the install runs with Node 22, in the background, and says so", async () => {
  const s = pwSite("1.56.0");
  try {
    const lines = [], installs = [];
    fixBrowser({ root: s.root }, { say: (x) => lines.push(x), install: (root, cmd) => { installs.push(cmd); return ".site-kit/studio/install.log"; }, opts: { env: s.env, node: "26.15.0", processes: () => [] } });
    assert.match(installs[0], /npx -y node@22 node_modules\/playwright\/cli\.js install chromium$/);
    assert.match(lines[0], /in the background with Node 22 \(this Playwright hangs unpacking on this Node\)/);
    // a hanging install already running on this Node: stopped, as one that will never finish
    mkdirSync(join(s.reg, "__dirlock"));
    const more = [], again = [];
    fixBrowser({ root: s.root }, { say: (x) => more.push(x), kill: () => {}, install: (root, cmd) => { again.push(cmd); return "log"; }, opts: { env: s.env, node: "26.15.0", processes: () => [{ pid: 999999, command: "node node_modules/.bin/playwright install chromium" }] } });
    assert.match(more[0], /^Stopped a Playwright install that hung \(process 999999\)/);
    assert.match(again[0], /node@22/);
  } finally { rmSync(s.root, { recursive: true, force: true }); }
});

test("the bootstrap: node_modules holding an older kit than the lock names is reinstalled first, then predev, then the kit's start", async () => {
  const root = tmp("sk-start-boot-");
  try {
    const want = "git+ssh://git@github.com/timofeylebedev/site-kit.git#bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const have = "git+ssh://git@github.com/timofeylebedev/site-kit.git#aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "s", private: true, scripts: { predev: "node -e \"require('fs').writeFileSync('predev.txt','1')\"" } }));
    writeFileSync(join(root, "package-lock.json"), JSON.stringify({ packages: { "node_modules/site-kit": { resolved: want } } }));
    mkdirSync(join(root, "node_modules/site-kit/bin"), { recursive: true });
    writeFileSync(join(root, "node_modules/.package-lock.json"), JSON.stringify({ packages: { "node_modules/site-kit": { resolved: have } } }));
    writeFileSync(join(root, "node_modules/site-kit/package.json"), `{ "name": "site-kit", "version": "0.2.1" }`);
    // the kit's start, as a stand-in that says how it was called; npm, as one that installs the locked kit
    writeFileSync(join(root, "node_modules/site-kit/bin/site-kit.mjs"), `console.log("the old kit ran");`);
    mkdirSync(join(root, "kit-b/bin"), { recursive: true });
    writeFileSync(join(root, "kit-b/package.json"), `{ "name": "site-kit", "version": "0.3.0" }`);
    writeFileSync(join(root, "kit-b/bin/site-kit.mjs"), `console.log("kit start: " + process.argv.slice(2).join(" ") + " predev=" + require("fs").existsSync("predev.txt"));`.replace("require(\"fs\")", "(await import('node:fs'))"));
    const npm = join(root, "fake-npm.mjs");
    writeFileSync(npm, `#!/usr/bin/env node
import { writeFileSync, appendFileSync } from "node:fs"; import { execSync } from "node:child_process";
const a = process.argv.slice(2); appendFileSync("npm-calls.txt", a.join(" ") + "\\n");
if (a[0] === "install") { writeFileSync("node_modules/.package-lock.json", JSON.stringify({ packages: { "node_modules/site-kit": { resolved: ${JSON.stringify(want)} } } })); (await import("node:fs")).cpSync("kit-b", "node_modules/site-kit", { recursive: true }); }
if (a[0] === "run") execSync(JSON.parse(require("fs").readFileSync("package.json")).scripts[a.at(-1)]);
`.replace('require("fs").readFileSync', '(await import("node:fs")).readFileSync'));
    execFileSync("chmod", ["+x", npm]);
    const r = spawnSync(process.execPath, [join(KIT, "studio/bootstrap.mjs"), "--port", "5999", "--no-open"], { cwd: root, encoding: "utf8", env: { ...process.env, SK_NPM: npm } });
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trim().split("\n");
    assert.deepEqual(lines, ["node_modules holds site-kit aaaaaaa, the lock names bbbbbbb: installing it…", "Installed site-kit bbbbbbb.", "kit start: studio start --port 5999 --no-open predev=true"]);
    assert.deepEqual(readFileSync(join(root, "npm-calls.txt"), "utf8").trim().split("\n"), ["install --no-audit --no-fund", "run --silent predev"]);
    assert.equal(kitMatchesLock(root).ok, true);
    assert.equal(readFileSync(join(root, "node_modules/.site-kit-installed"), "utf8").trim(), want, "the bootstrap's own record");
    // what npm did on a real used machine: its record names the new kit, the old kit's files are still there; the
    // bootstrap's own record is what tells
    writeFileSync(join(root, "node_modules/site-kit/bin/site-kit.mjs"), `console.log("the old kit ran");`);
    rmSync(join(root, "node_modules/.site-kit-installed"));
    const r1 = spawnSync(process.execPath, [join(KIT, "studio/bootstrap.mjs"), "--no-open"], { cwd: root, encoding: "utf8", env: { ...process.env, SK_NPM: npm } });
    assert.deepEqual(r1.stdout.trim().split("\n"), ["Installing site-kit bbbbbbb, the kit the lock names (npm can leave an older kit in place after a pull)…", "Installed site-kit bbbbbbb.", "kit start: studio start --no-open predev=true"]);
    // the second start: nothing to install, one line less
    const r2 = spawnSync(process.execPath, [join(KIT, "studio/bootstrap.mjs"), "--no-open"], { cwd: root, encoding: "utf8", env: { ...process.env, SK_NPM: npm } });
    assert.deepEqual(r2.stdout.trim().split("\n"), ["kit start: studio start --no-open predev=true"]);
    // an install that fails (offline) puts the kit that was there back: the site still builds (independent review)
    rmSync(join(root, "node_modules/.site-kit-installed"));
    const offline = join(root, "offline-npm.mjs");
    writeFileSync(offline, `#!/usr/bin/env node\nprocess.exit(1);\n`); execFileSync("chmod", ["+x", offline]);
    const r3 = spawnSync(process.execPath, [join(KIT, "studio/bootstrap.mjs"), "--no-open"], { cwd: root, encoding: "utf8", env: { ...process.env, SK_NPM: offline } });
    assert.equal(r3.status, 1);
    assert.match(r3.stdout, /npm install failed \(exit 1\); the kit that was there is back in place/);
    assert.ok(existsSync(join(root, "node_modules/site-kit/bin/site-kit.mjs")), "the kit is still in node_modules");
    assert.ok(!existsSync(join(root, "node_modules/.site-kit-before-install")));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("git: the studio's work never blocks a pull; round 2's tracked prototype moves with one step before the pull", async () => {
  const base = tmp("sk-start-git-");
  const g = (cwd, ...a) => execFileSync("git", a, { cwd, stdio: "pipe" }).toString().trim();
  try {
    const up = join(base, "up"), mac = join(base, "mac");
    mkdirSync(join(up, "design/prototype"), { recursive: true });
    writeFileSync(join(up, "design/prototype/prototype.json"), `{\n  "version": 1,\n  "ops": []\n}\n`);
    writeFileSync(join(up, "readme.txt"), "one\n");
    g(up, "init", "-q", "-b", "main"); g(up, "config", "user.email", "t@example.com"); g(up, "config", "user.name", "T"); g(up, "add", "-A"); g(up, "commit", "-qm", "round 2");
    g(base, "clone", "-q", up, mac); g(mac, "config", "user.email", "t@example.com"); g(mac, "config", "user.name", "T");
    // round 2: Tim's studio edits the tracked prototype; upstream (round 3) stops tracking it and ignores the new folder
    writeFileSync(join(mac, "design/prototype/prototype.json"), `{\n  "version": 1,\n  "ops": [\n    {"id":"o-1","kind":"text","target":{"p":1},"text":"Tim's"}\n  ]\n}\n`);
    g(up, "rm", "-q", "design/prototype/prototype.json"); writeFileSync(join(up, ".gitignore"), "design/studio/\n"); g(up, "add", "-A"); g(up, "commit", "-qm", "round 3");
    const blocked = spawnSync("git", ["pull", "-q"], { cwd: mac, encoding: "utf8" });
    assert.notEqual(blocked.status, 0, "round 2's way: the pull is refused"); assert.match(blocked.stderr, /prototype\.json/);
    // the one step before the pull (the Mac commands of the report): keep the work in the studio's folder, give git its file
    mkdirSync(join(mac, "design/studio"), { recursive: true });
    cpSync(join(mac, "design/prototype/prototype.json"), join(mac, "design/studio/prototype.json"));
    g(mac, "checkout", "--", "design/prototype/prototype.json");
    assert.equal(spawnSync("git", ["pull", "-q"], { cwd: mac }).status, 0, "then the pull is clean");
    assert.match(readFileSync(join(mac, "design/studio/prototype.json"), "utf8"), /Tim's/, "and the work is there");
    // from now on: studio edits in design/studio never block a pull or a checkout
    writeFileSync(join(mac, "design/studio/prototype.json"), readFileSync(join(mac, "design/studio/prototype.json"), "utf8").replace("Tim's", "Tim's, later"));
    mkdirSync(join(mac, "design/studio/canvas/pages"), { recursive: true }); writeFileSync(join(mac, "design/studio/canvas/pages/p-mine000001.json"), "{}");
    writeFileSync(join(up, "readme.txt"), "two\n"); g(up, "commit", "-qam", "more");
    assert.equal(spawnSync("git", ["pull", "--rebase", "-q"], { cwd: mac }).status, 0);
    assert.equal(g(mac, "status", "--porcelain"), "", "git status is clean with studio work in place");
    g(mac, "checkout", "-q", "HEAD~2"); g(mac, "checkout", "-q", "main");
    assert.match(readFileSync(join(mac, "design/studio/prototype.json"), "utf8"), /later/);
    assert.ok(existsSync(join(mac, "design/studio/canvas/pages/p-mine000001.json")));
    // a Mac that skipped the step but pulled anyway another way (the old file still there): the studio moves it itself
    const fresh = join(base, "fresh"); mkdirSync(join(fresh, "design/prototype"), { recursive: true });
    writeFileSync(join(fresh, "design/prototype/prototype.json"), `{"version":1,"ops":[{"id":"o-2","kind":"text","target":{"p":1},"text":"x"}]}`);
    assert.match(migrate(settingsOf({ root: fresh })), /moved round 2's work/);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test("the whole start on the test site: an old studio on the port and another site's server next to it; the studio comes up", { skip: (!hasLsof && "needs lsof") || (() => { try { createRequire(join(KIT, "package.json")).resolve("vite"); return false; } catch { return "needs vite (the kit's peers)"; } })() }, async () => {
  const s = makeSite();
  const other = tmp("sk-start-other-");
  const P = await freeRun(3);
  const old = await server(s.root, P, { site: "Studio test site" });
  const next = await server(other, P + 1);
  const p = spawn(process.execPath, [join(KIT, "bin/site-kit.mjs"), "studio", "start", "--port", String(P), "--no-open"], { cwd: s.root, env: { ...process.env, PLAYWRIGHT_CHROMIUM: process.env.PLAYWRIGHT_CHROMIUM || "/nonexistent" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
  try {
    const t0 = Date.now();
    let ok = false;
    while (Date.now() - t0 < 60000) {
      try { const r = await fetch(`http://localhost:${P}/__studio/api/state`); if (r.ok && (await r.json()).name) { ok = true; break; } } catch {}
      await sleep(200);
    }
    assert.ok(ok, `the studio came up on ${P}:\n${out}`);
    assert.equal(alive(old.pid), false); assert.equal(alive(next.pid), true);
    assert.match(out, new RegExp(`Stopped a studio of this site left running on port ${P} \\(process ${old.pid}\\)\\.`));
    assert.match(out, new RegExp(`The studio: http://localhost:${P}/__studio/`));
  } finally { p.kill("SIGTERM"); old.kill(); next.kill(); await sleep(300); s.cleanup(); rmSync(other, { recursive: true, force: true }); }
});

test("a port is taken when anything listens on it, on IPv4 or on IPv6 (a Mac's Vite listens on ::1 only)", async (t) => {
  const net = await import("node:net");
  const listen = (host) => new Promise((ok, bad) => { const srv = net.createServer(); srv.once("error", bad); srv.listen(0, host, () => ok(srv)); });
  const v4 = await listen("127.0.0.1"), p4 = v4.address().port;
  assert.equal(await portTaken(p4), true);
  assert.equal(await portTaken(p4, ["::1"]), false, "asked only on IPv6, a server on IPv4 alone is not there");
  v4.close();
  let v6; try { v6 = await listen("::1"); } catch (e) { t.skip(`no IPv6 here (${e.code})`); return; }
  const p6 = v6.address().port;
  assert.equal(await portTaken(p6, ["127.0.0.1"]), false, "a server on ::1 alone: not seen on IPv4 (round 2's check)");
  assert.equal(await portTaken(p6), true, "seen by the start's check");
  v6.close();
});

test("the start says when the site's copy of the bootstrap is not the kit's", () => {
  const root = tmp("sk-start-copy-");
  try {
    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { studio: "node build/studio.mjs" } }));
    mkdirSync(join(root, "build"));
    writeFileSync(join(root, "build/studio.mjs"), readFileSync(join(KIT, "studio/bootstrap.mjs")));
    assert.equal(bootstrapDiffers(root), null);
    writeFileSync(join(root, "build/studio.mjs"), "// an older copy\n");
    assert.equal(bootstrapDiffers(root), "build/studio.mjs");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
