// studio/browser.mjs: why the studio has no browser, and the exact command (npm test). Fake sites and fake browser
// folders, laid out as the site's playwright-core 1.56 lays them out (browsers.json, chromium_headless_shell-<rev>,
// INSTALLATION_COMPLETE, the install's lock <registry>/__dirlock): no real Playwright is needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diagnose, explainLaunch, explain, short, registryDir, sh } from "../studio/browser.mjs";
import { createShooter } from "../studio/shooter.mjs";
import Module from "node:module";

// a site without Playwright must not find a global one (the cloud's NODE_PATH holds one): look only in the fake sites
delete process.env.NODE_PATH;
Module._initPaths();

const BROWSERS = { browsers: [
  { name: "chromium", revision: "1194", installByDefault: true, browserVersion: "141.0.7390.37" },
  { name: "chromium-headless-shell", revision: "1194", installByDefault: true, browserVersion: "141.0.7390.37" },
] };
const none = () => [];

// a site with the given Playwright (or none), and an empty browsers folder
function site({ playwright = "1.56.0", name = "site" } = {}) {
  const base = mkdtempSync(join(tmpdir(), "sk-browser-"));
  const root = join(base, name);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "fake", type: "module" }));
  if (playwright) {
    mkdirSync(join(root, "node_modules/playwright"), { recursive: true });
    writeFileSync(join(root, "node_modules/playwright/package.json"), JSON.stringify({ name: "playwright", version: playwright, main: "index.js" }));
    mkdirSync(join(root, "node_modules/playwright-core"), { recursive: true });
    writeFileSync(join(root, "node_modules/playwright-core/package.json"), JSON.stringify({ name: "playwright-core", version: playwright }));
    writeFileSync(join(root, "node_modules/playwright-core/browsers.json"), JSON.stringify(BROWSERS));
  }
  const home = join(base, "home");
  const reg = join(base, "browsers");
  mkdirSync(reg, { recursive: true });
  return { cfg: { root }, root, home, reg, env: { PLAYWRIGHT_BROWSERS_PATH: reg } };
}
// a downloaded browser: the 1.56 layout (chrome-mac/headless_shell) or a later one, finished or not
function browser(reg, { rev = "1194", parts = ["chrome-mac", "headless_shell"], complete = true } = {}) {
  const dir = join(reg, `chromium_headless_shell-${rev}`);
  mkdirSync(join(dir, ...parts.slice(0, -1)), { recursive: true });
  const exe = join(dir, ...parts);
  writeFileSync(exe, "#!/bin/sh\n"); chmodSync(exe, 0o755);
  if (complete) writeFileSync(join(dir, "INSTALLATION_COMPLETE"), "");
  return exe;
}
// the install's lock, as proper-lockfile makes it: a directory, its mtime the last time its holder touched it
function lock(reg, mtime) {
  const p = join(reg, "__dirlock");
  mkdirSync(p);
  utimesSync(p, mtime / 1000, mtime / 1000);
  return p;
}

test("no Playwright in the site: install it, then its browser", () => {
  const s = site({ playwright: null });
  const d = diagnose(s.cfg, { env: {}, home: s.home, processes: none });
  assert.equal(d.ok, false);
  assert.equal(d.problem, "no-playwright");
  assert.deepEqual(d.commands, [`cd ${s.root}`, "npm install -D playwright", "npx playwright install chromium"]);
  assert.equal(d.command, `cd ${s.root} && npm install -D playwright && npx playwright install chromium`);
});

test("the browser is missing: which build, where, and the command (in the default folder on a Mac)", () => {
  const s = site();
  const d = diagnose(s.cfg, { env: {}, platform: "darwin", home: s.home, processes: none });
  assert.equal(d.problem, "no-browser");
  assert.equal(d.wanted.registry, join(s.home, "Library/Caches/ms-playwright"));
  assert.equal(d.wanted.folder, join(s.home, "Library/Caches/ms-playwright/chromium_headless_shell-1194"));
  assert.match(d.message, /Playwright 1\.56\.0 .*Chromium build 1194 \(Chrome 141\.0\.7390\.37\).*not installed in ~\/Library\/Caches\/ms-playwright\./);
  assert.equal(d.command, `cd ${s.root} && npx playwright install chromium`);
  assert.match(explain(d), /\n\n  cd .* && npx playwright install chromium$/);
  assert.match(short(d), /^This site's Playwright 1\.56\.0 .* Run: cd .* && npx playwright install chromium$/);
  assert.doesNotMatch(short(d), /\n/);
});

test("PLAYWRIGHT_BROWSERS_PATH: its folder, and the command carries it (a terminal may not have it)", () => {
  const s = site();
  const d = diagnose(s.cfg, { env: s.env, home: s.home, processes: none });
  assert.equal(d.problem, "no-browser");
  assert.match(d.message, /comes from PLAYWRIGHT_BROWSERS_PATH/);
  assert.equal(d.commands.at(-1), `PLAYWRIGHT_BROWSERS_PATH=${s.reg} npx playwright install chromium`);
  // "0": inside playwright-core; a relative path: from the folder npm was started in
  assert.equal(registryDir({ env: { PLAYWRIGHT_BROWSERS_PATH: "0" }, core: "/x/playwright-core" }).dir, "/x/playwright-core/.local-browsers");
  assert.equal(registryDir({ env: { PLAYWRIGHT_BROWSERS_PATH: "pw", INIT_CWD: "/site" } }).dir, "/site/pw");
  assert.equal(registryDir({ env: { npm_config_playwright_browsers_path: "/b" } }).dir, "/b");
  assert.equal(registryDir({ env: { XDG_CACHE_HOME: "/c" }, platform: "linux" }).dir, "/c/ms-playwright");
});

test("installed: the 1.56 layout and a later one are both found", () => {
  const s = site();
  const exe = browser(s.reg);
  const d = diagnose(s.cfg, { env: s.env, home: s.home, processes: none });
  assert.equal(d.ok, true);
  assert.equal(d.problem, null);
  assert.equal(d.executable, exe);
  const t = site();
  const later = browser(t.reg, { parts: ["chrome-headless-shell-linux64", "chrome-headless-shell"] });
  assert.equal(diagnose(t.cfg, { env: t.env, home: t.home, processes: none }).executable, later);
});

test("an interrupted download (no INSTALLATION_COMPLETE) is not installed", () => {
  const s = site();
  browser(s.reg, { complete: false });
  const d = diagnose(s.cfg, { env: s.env, home: s.home, processes: none });
  assert.equal(d.problem, "no-browser");
  assert.match(d.message, /never finished \(no INSTALLATION_COMPLETE\): an install was interrupted/);
});

test("another version's browser is there: said, and not used", () => {
  const s = site();
  browser(s.reg, { rev: "1243", parts: ["chrome-headless-shell-linux64", "chrome-headless-shell"] });
  const d = diagnose(s.cfg, { env: s.env, home: s.home, processes: none });
  assert.equal(d.problem, "no-browser");
  assert.deepEqual(d.others, ["1243"]);
  assert.match(d.message, /Build 1243 is there: it belongs to another version of Playwright/);
});

test("a stale lock (untouched for a minute, no install running): the path to remove, then the install", () => {
  const s = site();
  const p = lock(s.reg, Date.now() - 60_000);
  const d = diagnose(s.cfg, { env: s.env, home: s.home, processes: none });
  assert.equal(d.problem, "stale-lock");
  assert.equal(d.lock.stale, true);
  assert.equal(d.lock.why, "untouched");
  assert.match(d.message, /left its lock behind: .*__dirlock \(last touched 60 s ago, and no install is running\)/);
  assert.match(d.message, /removing it is safe/);
  assert.deepEqual(d.commands, [`cd ${s.root}`, `rm -rf ${p}`, `PLAYWRIGHT_BROWSERS_PATH=${s.reg} npx playwright install chromium`]);
});

test("a fresh lock: an install is running now; wait for it (not stale)", () => {
  const s = site();
  lock(s.reg, Date.now() - 2000);
  const d = diagnose(s.cfg, { env: s.env, home: s.home, processes: () => [{ pid: 4242, command: "node …/playwright-core/cli.js install chromium" }] });
  assert.equal(d.problem, "no-browser");
  assert.equal(d.lock.stale, false);
  assert.match(d.message, /An install is running right now .*process 4242\): wait until it finishes/);
  assert.ok(!d.commands.some((c) => c.startsWith("rm ")), "a running install's lock is never removed");
});

test("a lock an install has held for half an hour: it hangs; stop it, remove the lock, install", () => {
  const s = site();
  const later = Date.now() + 30 * 60_000;                                   // half an hour on, still touched
  const p = lock(s.reg, later - 1000);
  const d = diagnose(s.cfg, { env: s.env, home: s.home, now: later, processes: () => [{ pid: 4242, command: "node oopDownloadBrowserMain.js" }] });
  assert.equal(d.problem, "stale-lock");
  assert.equal(d.lock.why, "hung");
  assert.deepEqual(d.commands.slice(1, 3), ["kill 4242", `rm -rf ${p}`]);
});

test("a lock dated in the future is stale too", () => {
  const s = site();
  lock(s.reg, Date.now() + 3600_000);
  const d = diagnose(s.cfg, { env: s.env, home: s.home, processes: none });
  assert.equal(d.problem, "stale-lock");
  assert.equal(d.lock.why, "future");
  assert.match(d.message, /every new install waits about 10 minutes and then stops with «An active lockfile is found»/);
});

test("a lock this user cannot remove: sudo", { skip: process.getuid?.() === 0 && "root can remove anything" }, () => {
  const s = site();
  lock(s.reg, Date.now() - 60_000);
  chmodSync(s.reg, 0o555);
  try {
    const d = diagnose(s.cfg, { env: s.env, home: s.home, processes: none });
    assert.equal(d.problem, "stale-lock");
    assert.match(d.commands[1], /^sudo rm -rf /);
  } finally { chmodSync(s.reg, 0o755); }
});

test("a folder with spaces is quoted in the command", () => {
  const s = site({ name: "qq website" });
  const d = diagnose(s.cfg, { env: {}, platform: "darwin", home: s.home, processes: none });
  assert.equal(d.commands[0], `cd '${s.root}'`);
  assert.equal(sh("it's"), `'it'\\''s'`);
});

test("PLAYWRIGHT_CHROMIUM: used when it is there, explained when it is not", () => {
  const s = site();
  const own = browser(join(s.reg, "..", "own"), { rev: "1", parts: ["chrome"] });
  assert.equal(diagnose(s.cfg, { env: { PLAYWRIGHT_CHROMIUM: own }, home: s.home, processes: none }).executable, own);
  const d = diagnose(s.cfg, { env: { PLAYWRIGHT_CHROMIUM: "/nowhere/chrome" }, home: s.home, processes: none });
  assert.equal(d.problem, "no-browser");
  assert.match(d.message, /PLAYWRIGHT_CHROMIUM is set to \/nowhere\/chrome, but there is no browser at that path/);
});

test("a launch that fails: Playwright's own path when files look fine, else launch-failed with a reinstall", () => {
  const s = site();
  browser(s.reg);
  const opts = { env: s.env, home: s.home, processes: none };
  const a = explainLaunch(s.cfg, new Error("browserType.launch: Executable doesn't exist at /x/headless_shell\n╔═══╗"), opts);
  assert.equal(a.problem, "no-browser");
  assert.match(a.message, /looked for its Chromium at \/x\/headless_shell/);
  const b = explainLaunch(s.cfg, new Error("browserType.launch: Target page, context or browser has been closed\nmore"), opts);
  assert.equal(b.problem, "launch-failed");
  assert.match(b.command, /npx playwright install --force chromium$/);
  const t = site();                                                         // nothing installed: the diagnosis wins
  assert.equal(explainLaunch(t.cfg, new Error("Executable doesn't exist at /y"), { env: t.env, home: t.home, processes: none }).problem, "no-browser");
});

test("the shooter carries the diagnosis: why() is one line with the command, problem() the whole, logged once", async () => {
  const s = site({ playwright: null });
  const logs = [];
  const shooter = createShooter(s.cfg, { baseUrl: () => "http://localhost:1/", log: (m) => logs.push(m) });
  assert.equal(await shooter.snap("", 390, 844, 1), null);
  assert.equal(await shooter.snap("catalog/", 390, 844, 1), null);
  assert.equal(shooter.problem().problem, "no-playwright");
  assert.match(shooter.why(), /^Playwright is not installed in this site.* Run: cd .* && npm install -D playwright && npx playwright install chromium$/);
  assert.match(shooter.explain(), /\n\n  cd /);
  assert.equal(logs.length, 1);
  await shooter.close();
});
