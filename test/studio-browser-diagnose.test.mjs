// studio/browser.mjs: why the studio has no browser, and the exact command (npm test). Fake sites and fake browser
// folders, laid out as the site's playwright-core 1.56 lays them out (browsers.json, chromium_headless_shell-<rev>,
// INSTALLATION_COMPLETE, the install's lock <registry>/__dirlock): no real Playwright is needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diagnose as diagnoseOn, explainLaunch as explainLaunchOn, explain, short, registryDir, sh, isInstaller, unpackHangs } from "../studio/browser.mjs";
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
// the tests below are about the files and the lock, on a Node where installs unpack (the hang has its own tests)
const NODE = "22.12.0";
const diagnose = (cfg, o = {}) => diagnoseOn(cfg, { node: NODE, ...o });
const explainLaunch = (cfg, e, o = {}) => explainLaunchOn(cfg, e, { node: NODE, ...o });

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
  assert.match(short(d), /^Chromium build 1194 for this site's Playwright 1\.56\.0 is not installed in ~\/Library\/Caches\/ms-playwright\. Run: cd .* && npx playwright install chromium$/);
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
  // "0" is echoed as typed, in the diagnosis and after a failed launch alike
  const z = diagnose(s.cfg, { env: { PLAYWRIGHT_BROWSERS_PATH: "0" }, home: s.home, processes: none });
  assert.equal(z.wanted.registry, join(s.root, "node_modules/playwright-core/.local-browsers"));
  assert.equal(z.commands.at(-1), "PLAYWRIGHT_BROWSERS_PATH=0 npx playwright install chromium");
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
  assert.equal(short(d), `Chromium build 1194 for this site's Playwright 1.56.0 is not installed in ${s.reg}, and an interrupted install left a stale lock, ${p}: remove the lock, then install. Run: ${d.command}`);
  assert.deepEqual(d.commands, [`cd ${s.root}`, `rm -rf ${p}`, `PLAYWRIGHT_BROWSERS_PATH=${s.reg} npx playwright install chromium`]);
});

test("a fresh lock: an install is running now; wait for it (not stale)", () => {
  const s = site();
  lock(s.reg, Date.now() - 2000);
  const d = diagnose(s.cfg, { env: s.env, home: s.home, processes: () => [{ pid: 4242, command: "node …/playwright-core/cli.js install chromium" }] });
  assert.equal(d.problem, "no-browser");
  assert.equal(d.lock.stale, false);
  assert.match(d.message, /An install is running right now .*: wait until it finishes, then reload the studio/);
  assert.ok(!d.commands.some((c) => c.startsWith("rm ")), "a running install's lock is never removed");
  assert.match(d.message, /process 4242 \(node …\/playwright-core\/cli\.js install chromium\)/);
  // the one-line form says wait, and offers no second install (it would wait 10 minutes on this lock and stop)
  assert.match(short(d), /an install is running right now \(.*__dirlock\): wait for it to finish, then reload the studio\.$/);
  assert.doesNotMatch(short(d), /Run:|install chromium/);
});

test("a lock an install has held for half an hour: it hangs; stop it, remove the lock, install", () => {
  const s = site();
  const later = Date.now() + 30 * 60_000;                                   // half an hour on, still touched
  const p = lock(s.reg, later - 1000);
  const d = diagnose(s.cfg, { env: s.env, home: s.home, now: later, processes: () => [{ pid: 4242, command: "node oopDownloadBrowserMain.js" }] });
  assert.equal(d.problem, "stale-lock");
  assert.equal(d.lock.why, "hung");
  assert.deepEqual(d.commands.slice(1, 3), ["kill 4242", `rm -rf ${p}`]);
  assert.match(short(d), /stale lock, .*__dirlock: stop process 4242, remove the lock, then install\. Run: cd .* && kill 4242 && rm -rf /);
});

test("which processes are installs: Playwright's CLI and its download worker, not a file named like one", () => {
  for (const c of ["npm exec playwright install chromium", "npx playwright install chromium", "node /Users/tim/qq/node_modules/.bin/playwright install chromium",
    "node /x/node_modules/playwright-core/cli.js install chromium", "node /x/node_modules/playwright/cli.js install", "node /x/playwright-core/lib/server/registry/oopDownloadBrowserMain.js"])
    assert.ok(isInstaller(c), c);
  for (const c of ["tail -f playwright-install.log", "vim playwright.config.js", "node /x/node_modules/.bin/playwright test", "npm install playwright"])
    assert.ok(!isInstaller(c), c);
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
  assert.equal(b.commands.at(-1), `PLAYWRIGHT_BROWSERS_PATH=${s.reg} npx playwright install --force chromium`);
  assert.match(short(b), /^Chromium did not start: browserType\.launch: Target page.*\. Run: cd /);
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

// with a real Playwright (the kit's own) and Chromium: a launch that fails is explained, and once the browser is
// there the shooter takes pictures again after its retry window, without a new server
test("the shooter recovers when the browser appears", { skip: !(process.env.SITE_KIT_BROWSER === "1" && process.env.PLAYWRIGHT_CHROMIUM) && "set SITE_KIT_BROWSER=1 and PLAYWRIGHT_CHROMIUM" }, async () => {
  const http = await import("node:http");
  const server = http.createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><title>t</title><h1>Hello</h1>"); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const exe = process.env.PLAYWRIGHT_CHROMIUM, saved = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const empty = mkdtempSync(join(tmpdir(), "sk-nobrowser-"));
  process.env.PLAYWRIGHT_CHROMIUM = join(empty, "nothing-here");              // a browser that is not there
  const shooter = createShooter({ root: process.cwd() }, { baseUrl: () => url });
  try {
    assert.equal(await shooter.screen("", 400, 300), null);
    assert.equal(shooter.problem().problem, "no-browser");
    assert.match(shooter.why(), /PLAYWRIGHT_CHROMIUM points to .*nothing-here/);
    process.env.PLAYWRIGHT_CHROMIUM = exe;                                    // the browser is installed now
    assert.equal(await shooter.screen("", 400, 300), null, "within the retry window: not tried again");
    await new Promise((ok) => setTimeout(ok, 5200));
    const png = await shooter.screen("", 400, 300);
    assert.ok(png && png.length > 100, "a picture once the browser is there");
    assert.equal(shooter.why(), null);
    assert.equal(shooter.problem(), null);
  } finally {
    process.env.PLAYWRIGHT_CHROMIUM = exe;
    if (saved === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH; else process.env.PLAYWRIGHT_BROWSERS_PATH = saved;
    await shooter.close(); server.close();
  }
});

test("unpackHangs: Playwright before 1.60 on Node 24.16 and later (as measured)", () => {
  assert.equal(unpackHangs("1.56.0", "24.16.0"), true);
  assert.equal(unpackHangs("1.59.1", "26.15.0"), true);
  assert.equal(unpackHangs("1.56.0", "v26.13.1"), true);
  assert.equal(unpackHangs("1.56.0", "24.15.0"), false);
  assert.equal(unpackHangs("1.56.0", "22.23.5"), false);
  assert.equal(unpackHangs("1.60.0", "26.15.0"), false);
  assert.equal(unpackHangs("1.65.2", "26.15.0"), false);
  assert.equal(unpackHangs("?", "26.15.0"), false);
});

test("Node 26 with Playwright 1.56: the install runs with Node 22, and the message says why and what ends it", () => {
  const s = site();
  const d = diagnoseOn(s.cfg, { env: {}, platform: "darwin", home: s.home, node: "26.13.1", processes: none });
  assert.equal(d.problem, "no-browser");
  assert.equal(d.command, `cd ${s.root} && npx -y node@22 node_modules/playwright/cli.js install chromium`);
  assert.match(d.message, /On Node 26\.13\.1, Playwright 1\.56\.0 hangs while it unpacks a browser .*a Playwright of 1\.60 or later in the site ends it\./);
  const later = site({ playwright: "1.65.2" });
  const e = diagnoseOn(later.cfg, { env: {}, platform: "darwin", home: later.home, node: "26.13.1", processes: none });
  assert.equal(e.command, `cd ${later.root} && npx playwright install chromium`);
  assert.doesNotMatch(e.message, /hangs while it unpacks/);
});

test("Node 26 with Playwright 1.56 and an install running now: it will not finish; stop it, remove the lock, install with Node 22", () => {
  const s = site();
  const now = Date.now();
  const p = lock(s.reg, now - 2000);
  const running = () => [{ pid: 13115, command: "npm exec playwright install chromium-headless-shell" }, { pid: 13129, command: "node /x/playwright-core/lib/server/registry/oopDownloadBrowserMain.js" }];
  const d = diagnoseOn(s.cfg, { env: s.env, home: s.home, now, node: "26.13.1", processes: running });
  assert.equal(d.problem, "stale-lock");
  assert.deepEqual(d.commands.slice(1), ["kill 13115 13129", `rm -rf ${p}`, `PLAYWRIGHT_BROWSERS_PATH=${s.reg} npx -y node@22 node_modules/playwright/cli.js install chromium`]);
  assert.match(d.message, /on this Node it will not finish/);
  assert.match(short(d), /install with Node 22\./);
});
