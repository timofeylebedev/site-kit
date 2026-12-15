// Why the studio has no browser, in plain words, with the exact command that fixes it. The shooter (shooter.mjs)
// launches the site's own Playwright; when that fails, `diagnose()` says what is wrong: Playwright not installed,
// the browser of this Playwright version not downloaded (or only half), another version's browser there instead, an
// install running right now, or a lock an interrupted install left behind.
//
// Everything below follows the site's own playwright-core (read in 1.56.0; the layout is read from the files, not
// assumed, where it changes between versions):
//   - lib/server/registry/index.js `registryDirectory`: PLAYWRIGHT_BROWSERS_PATH (also npm_config_… and
//     npm_package_config_…, utils/env.js getFromENV); "0" → playwright-core/.local-browsers; a relative path against
//     INIT_CWD or the working folder; unset → ~/Library/Caches/ms-playwright (Mac), $XDG_CACHE_HOME or ~/.cache
//     (Linux), %LOCALAPPDATA% (Windows), each + "ms-playwright"
//   - a browser lives in <registry>/<name with _>-<revision>, the revision from playwright-core/browsers.json;
//     a headless launch uses "chromium-headless-shell" (server/chromium/chromium.js getExecutableName), so the
//     shooter needs chromium_headless_shell-<revision>. Its executable is chrome-mac/headless_shell in 1.56 and
//     chrome-headless-shell-<platform>/chrome-headless-shell in later versions: found by name, not by a table.
//   - a finished download writes INSTALLATION_COMPLETE into that folder (registry/browserFetcher.js); without it
//     Playwright counts the browser as not installed and downloads it again
//   - `playwright install chromium` installs chromium, chromium-headless-shell and ffmpeg (cli/program.js)
//   - install() takes a lock first: proper-lockfile (bundled in utilsBundleImpl) makes the directory
//     <registry>/__dirlock with mkdir, and the holder touches its mtime every 5 s (update = stale / 2, stale left at
//     its default, 10 s). Another install retries for about 10 minutes (20 retries, factor 1.27579) and then stops
//     with «An active lockfile is found at … remove lock manually with: rm -rf …». A lock untouched for over 10 s is
//     taken over by the next install when it can remove it; one it cannot remove (another user's folder), one dated
//     in the future, or one an install that hangs keeps touching, stops every install until it is removed.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { accessSync, constants, existsSync, readFileSync, readdirSync, readlinkSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";

const NAME = "chromium-headless-shell";
const STALE_MS = 10_000;                  // proper-lockfile's default `stale`: the holder touches the lock every 5 s
const HUNG_MS = 20 * 60_000;              // an install takes a minute or two; one holding the lock for 20 minutes hangs
const EXE = /^(headless_shell|chrome-headless-shell)(\.exe)?$/;
// a running install: `playwright install …` (npx, npm exec, node_modules/.bin, playwright-core's cli.js) or the
// download worker it forks (registry/oopDownloadBrowserMain.js); not a file that merely has both words in its name
const INSTALLER = /(?:^|[\s/])(?:playwright(?:-core)?(?:\/(?:lib\/cli\/)?cli\.js)?)\s+install(?:\s|$)|\/oopDownloadBrowserMain\.js\b/;
export const isInstaller = (command) => INSTALLER.test(command);
const procs = (ps) => ps.map((p) => `${p.pid} (${p.command.length > 90 ? p.command.slice(0, 89) + "…" : p.command})`).join(", ");

/** a path as a shell reads it (Tim's folders have spaces) */
export const sh = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`);
const tilde = (p, home) => (home && (p === home || p.startsWith(home + "/")) ? "~" + p.slice(home.length) : p);
const ago = (ms) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : ms < 90 * 60_000 ? `${Math.round(ms / 60_000)} min` : ms < 48 * 3600_000 ? `${Math.round(ms / 3600_000)} h` : `${Math.round(ms / 86400_000)} days`);

// how the site runs a package's command, by its lock file (Playwright itself asks npm_config_user_agent)
function runner(root) {
  if (existsSync(join(root, "pnpm-lock.yaml"))) return { exec: "pnpm exec", add: "pnpm add -D" };
  if (existsSync(join(root, "yarn.lock"))) return { exec: "yarn", add: "yarn add -D" };
  if (existsSync(join(root, "bun.lockb")) || existsSync(join(root, "bun.lock"))) return { exec: "bunx", add: "bun add -d" };
  return { exec: "npx", add: "npm install -D" };
}

/** where Playwright keeps its browsers, as registry/index.js decides it */
export function registryDir({ env = process.env, platform = process.platform, home = homedir(), core = null, cwd = process.cwd() } = {}) {
  const set = env.PLAYWRIGHT_BROWSERS_PATH ?? env.npm_config_playwright_browsers_path ?? env.npm_package_config_playwright_browsers_path;
  let dir;
  if (set === "0") dir = core ? join(core, ".local-browsers") : null;
  else if (set) dir = set;
  else if (platform === "darwin") dir = join(home, "Library", "Caches", "ms-playwright");
  else if (platform === "win32") dir = join(env.LOCALAPPDATA || join(home, "AppData", "Local"), "ms-playwright");
  else dir = join(env.XDG_CACHE_HOME || join(home, ".cache"), "ms-playwright");
  if (dir && !isAbsolute(dir)) dir = resolve(env.INIT_CWD || cwd, dir);
  return { dir, set: set ?? null };
}

// the executable inside a browser's folder, by name (a few levels down: chrome-mac/headless_shell)
function findExe(dir, depth = 3) {
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (!e.isDirectory() && EXE.test(e.name)) return join(dir, e.name);
  if (depth > 1) for (const e of entries) if (e.isDirectory() && !e.name.endsWith(".app")) { const f = findExe(join(dir, e.name), depth - 1); if (f) return f; }
  return null;
}

const runnable = (file, platform) => { try { accessSync(file, platform === "win32" ? constants.F_OK : constants.X_OK); return statSync(file).isFile(); } catch { return false; } };

// installs running now: `playwright install` and its download worker (registry/oopDownloadBrowserMain.js)
function installers() {
  if (process.platform === "win32") return [];
  try {
    const out = execFileSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\n").map((l) => l.trim().match(/^(\d+)\s+(.*)$/)).filter(Boolean)
      .map(([, pid, command]) => ({ pid: +pid, command }))
      .filter((p) => p.pid !== process.pid && INSTALLER.test(p.command));
  } catch { return []; }
}

// An install belongs to a lock only if it installs into that lock's folder: its own environment (PLAYWRIGHT_BROWSERS_PATH
// and the rest registryDir reads) and its own folder say where. Another site's install, into another folder, is never
// stopped (round 3: a test of the start stopped installs it did not start). An install whose environment cannot be
// read (another user's) belongs only when it runs inside the site's folder.
function envOf(pid) {
  if (process.platform === "linux") {
    try { return Object.fromEntries(readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").filter(Boolean).map((x) => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1)]; })); } catch { return null; }
  }
  if (process.platform === "darwin") {
    try {
      // ps -E prints the environment after the command, for one's own processes only (PATH is always in it)
      const out = execFileSync("ps", ["-wwE", "-o", "command=", "-p", String(pid)], { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] });
      if (!/(?:^|\s)PATH=/.test(out)) return null;
      const env = {};
      for (const m of out.matchAll(/(?:^|\s)([A-Za-z_][A-Za-z0-9_]*)=(\S*)/g)) env[m[1]] = m[2];
      return env;
    } catch { return null; }
  }
  return null;
}
function cwdOf(pid) {
  if (process.platform === "linux") { try { return readlinkSync(`/proc/${pid}/cwd`); } catch { return null; } }
  try { return execFileSync("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }).split("\n").find((l) => l.startsWith("n"))?.slice(1) || null; } catch { return null; }
}
/** the installs running now that install into `dir` (the lock's folder) for the site at `root` */
export function installersInto(dir, { root, platform = process.platform, home = homedir(), core = null, list = installers, env = envOf, cwd = cwdOf } = {}) {
  return list().filter((p) => {
    const e = env(p.pid), c = cwd(p.pid);
    if (!e) return !!(c && root && (resolve(c) + "/").startsWith(resolve(root) + "/"));
    const d = registryDir({ env: e, platform, home: e.HOME || home, core, cwd: c || "/" }).dir;
    return !!d && resolve(d) === resolve(dir);
  });
}

/** the lock an install holds, and whether it is stale */
export function lockOf(dir, { now = Date.now(), processes = installers } = {}) {
  const path = join(dir, "__dirlock");
  let st;
  try { st = statSync(path); } catch { return null; }
  const age = now - st.mtimeMs;
  const held = st.birthtimeMs > 0 ? now - st.birthtimeMs : null;
  const procs = processes();
  let removable = true;
  try { accessSync(dir, constants.W_OK); } catch { removable = false; }
  const why = age < -2000 ? "future" : age > STALE_MS ? "untouched" : held != null && held > HUNG_MS ? "hung" : null;
  return { path, age, held, stale: !!why, why, processes: procs, removable };
}

// Playwright before 1.60 hangs while it unpacks a browser on Node 24.16 and later: the download reaches 100 % and the
// install then waits for ever, holding its lock (measured, Dec 2026, a local server serving a real zip: 1.56.0 and
// 1.59.1 hang on Node 24.16.0 and 26.15.0; 1.56.0 on 24.15.0 and 1.60.0 on 26.15.0 unpack in seconds). The
// install then runs with Node 22 (npx -y node@22), and the message says that a later Playwright ends it.
export function unpackHangs(playwright, node = process.versions.node) {
  const [a, b] = String(playwright).split(".").map(Number);
  const [n, m] = String(node).replace(/^v/, "").split(".").map(Number);
  if (!(a === 1 && b < 60)) return false;
  return n > 24 || (n === 24 && m >= 16);
}

/**
 * diagnose(cfg) → { ok, executable, problem, message, command, commands, … }
 *   problem: "no-playwright" | "no-browser" | "stale-lock" | "launch-failed" | null
 *   command: one line to paste in a terminal (it starts with cd into the site's folder); commands: its steps
 * opts (for tests): env, platform, home, now, node (Node's version), processes () → [{ pid, command }]
 */
export function diagnose(cfg, opts = {}) {
  const { env = process.env, platform = process.platform, home = homedir(), now = Date.now(), node = process.versions.node, processes = installers } = opts;
  const root = cfg.root;
  let hangs = false;                        // set once the site's Playwright is known: unpackHangs()
  const run = runner(root);
  // line: the one-line form (a frame's «missing», Send to Claude's toast); `run` false when the answer is to wait
  const done = (problem, message, steps, extra = {}, line = "", { run: runIt = true } = {}) => {
    const commands = problem ? [`cd ${sh(root)}`, ...steps] : [];
    const command = commands.join(" && ");
    return { ok: !problem, executable: null, problem, message, command, commands, short: problem ? `${line}${runIt ? ` Run: ${command}` : ""}` : "", ...extra };
  };
  const install = (dir) => `${dir.set ? `PLAYWRIGHT_BROWSERS_PATH=${dir.set === "0" ? "0" : sh(dir.dir)} ` : ""}${hangs ? "npx -y node@22 node_modules/playwright/cli.js" : `${run.exec} playwright`} install chromium`;

  // 1. the site's own Playwright (a peer dependency of the kit)
  let pwPkg, core, version = "?", browsers = null;
  try { pwPkg = createRequire(join(root, "package.json")).resolve("playwright/package.json"); }
  catch {
    return done("no-playwright", "Playwright is not installed in this site, so the studio has no browser to take pictures with (sleeping frames, Send to Claude, shoot).",
      [`${run.add} playwright`, `${run.exec} playwright install chromium`], {}, "Playwright is not installed in this site.");
  }
  try {
    const corePkg = createRequire(pwPkg).resolve("playwright-core/package.json");
    core = dirname(corePkg);
    version = JSON.parse(readFileSync(corePkg, "utf8")).version;
    browsers = JSON.parse(readFileSync(join(core, "browsers.json"), "utf8")).browsers;
  } catch { /* an old or odd install: the launch's own error says the rest */ }
  hangs = unpackHangs(version, node);

  // 2. a browser of one's own: PLAYWRIGHT_CHROMIUM wins over Playwright's download
  const own = env.PLAYWRIGHT_CHROMIUM;
  const dir = registryDir({ env, platform, home, core });
  if (own) {
    if (runnable(own, platform)) return { ...done(null, `Chromium from PLAYWRIGHT_CHROMIUM: ${own}`, []), executable: own, version, install: install(dir) };
    return done("no-browser", `PLAYWRIGHT_CHROMIUM is set to ${own}, but there is no browser at that path. Point it at a Chromium that exists, or start the dev server without it to use Playwright's own browser, installed with:`,
      [install(dir)], { version, install: install(dir) }, `PLAYWRIGHT_CHROMIUM points to ${own}, where there is no browser: point it at one, or start the dev server without it and install Playwright's own.`);
  }

  // 3. Playwright's own download for this version
  const desc = browsers?.find((b) => b.name === NAME);
  if (!desc || !dir.dir) return done(null, "", [], { version, executable: null, unknown: true, install: install(dir) });   // nothing to check against: let the launch speak
  const rev = desc.revision;                // chromium has no per-platform revision overrides (only webkit and ffmpeg do)
  const folder = join(dir.dir, `${NAME.replace(/-/g, "_")}-${rev}`);
  const exe = findExe(folder);
  const complete = existsSync(join(folder, "INSTALLATION_COMPLETE"));
  const wanted = { version, revision: rev, browserVersion: desc.browserVersion || null, folder, registry: dir.dir };
  if (exe && complete && runnable(exe, platform)) return { ...done(null, `Chromium build ${rev} of Playwright ${version}: ${exe}`, []), executable: exe, version, wanted, install: install(dir) };

  const where = tilde(dir.dir, home);
  const others = (() => { try { return readdirSync(dir.dir).map((n) => n.match(/^chromium_headless_shell-(\d+)$/)?.[1]).filter((r) => r && r !== rev); } catch { return []; } })();
  let msg = `This site's Playwright ${version} takes pictures with Chromium build ${rev}${desc.browserVersion ? ` (Chrome ${desc.browserVersion})` : ""}, and it is not installed in ${where}.`;
  if (dir.set) msg += ` (That folder comes from PLAYWRIGHT_BROWSERS_PATH.)`;
  if (exe || existsSync(folder)) msg += ` Its folder is there but ${complete ? "has no browser in it" : "was never finished (no INSTALLATION_COMPLETE): an install was interrupted"}.`;
  if (others.length) msg += ` Build ${others.join(", ")} is there: it belongs to another version of Playwright and is not used.`;
  if (hangs) msg += ` On Node ${node}, Playwright ${version} hangs while it unpacks a browser (every Playwright before 1.60 does on Node 24.16 and later), so the install below runs with Node 22; a Playwright of 1.60 or later in the site ends it.`;

  // 4. the install's lock: one running now, or one left behind
  const lock = lockOf(dir.dir, { now, processes: opts.processes || (() => installersInto(dir.dir, { root, platform, home, core })) });
  const pids = lock?.processes.map((p) => p.pid) || [];
  const extra = { version, wanted, others, lock, install: install(dir) };
  const missing = `Chromium build ${rev} for this site's Playwright ${version} is not installed in ${where}`;
  if (lock && lock.stale) {
    const said = lock.why === "future" ? `it is dated ${ago(-lock.age)} in the future, so Playwright takes it for an install running now`
      : lock.why === "hung" ? `an install has held it for ${ago(lock.held)}${pids.length ? ` (process ${procs(lock.processes)})` : ""}: it hangs`
      : `last touched ${ago(lock.age)} ago${pids.length ? `, while an install is still running without touching it (process ${procs(lock.processes)}): it hangs` : ", and no install is running"}`;
    const rm = `${lock.removable ? "" : "sudo "}rm -rf ${sh(lock.path)}`;
    // what the lock does to the next install, as proper-lockfile decides it
    const blocks = !lock.removable ? "This user cannot remove it (the folder is not writable), so every install stops on it."
      : lock.why === "untouched" ? "The next install takes over a lock untouched for 10 s when it can, so removing it is safe."
      : "While it is there, every new install waits about 10 minutes and then stops with «An active lockfile is found».";
    return done("stale-lock", `${msg} An earlier install left its lock behind: ${tilde(lock.path, home)} (${said}). ${blocks} ${pids.length ? "Stop that install, remove" : "Remove"} the lock, then install:`,
      [...(pids.length ? [`kill ${pids.join(" ")}`] : []), rm, install(dir)], extra,
      `${missing}, and an interrupted install left a stale lock, ${lock.path}: ${pids.length ? `stop process ${pids.join(", ")}, ` : ""}remove the lock, then install.`);
  }
  if (lock && hangs) {
    const rm = `${lock.removable ? "" : "sudo "}rm -rf ${sh(lock.path)}`;
    return done("stale-lock", `${msg} An install is running right now (it holds ${tilde(lock.path, home)}${pids.length ? `, process ${procs(lock.processes)}` : ""}), and on this Node it will not finish. ${pids.length ? "Stop it, remove" : "Remove"} its lock, then install:`,
      [...(pids.length ? [`kill ${pids.join(" ")}`] : []), rm, install(dir)], extra,
      `${missing}; the install running now (${lock.path}) will not finish on Node ${node}: ${pids.length ? `stop process ${pids.join(", ")}, ` : ""}remove the lock, then install with Node 22.`);
  }
  if (lock) {
    return done("no-browser", `${msg} An install is running right now (it holds ${tilde(lock.path, home)}, touched ${ago(Math.max(0, lock.age))} ago${pids.length ? `, process ${procs(lock.processes)}` : ""}): wait until it finishes, then reload the studio (the dev server need not restart). If it was started for another site or does not finish, stop it${pids.length ? ` (kill ${pids.join(" ")})` : ""} and run:`,
      [install(dir)], extra, `${missing}; an install is running right now (${lock.path}): wait for it to finish, then reload the studio.`, { run: false });
  }
  return done("no-browser", `${msg} Install it (about 150 MB with the full Chromium), then reload the studio; the dev server need not restart:`, [install(dir)], extra, `${missing}.`);
}

/** why a launch failed: the static diagnosis if it finds something, else what Playwright said, with what to run */
export function explainLaunch(cfg, error, opts = {}) {
  const text = String(error?.message || error || "");
  const d = diagnose(cfg, opts);
  if (!d.ok) return { ...d, launchError: firstLines(text, 1) };
  const root = cfg.root, run = runner(root), env = opts.env || process.env;
  const install = (more = "") => (d.install || `${run.exec} playwright install chromium`).replace(/ install chromium$/, ` install${more} chromium`);
  const out = (problem, message, steps, line) => {
    const commands = [`cd ${sh(root)}`, ...steps], command = commands.join(" && ");
    return { ...d, ok: false, problem, message, commands, command, short: `${line} Run: ${command}`, launchError: firstLines(text, 3) };
  };
  const missing = text.match(/Executable doesn't exist at (\S+)/);
  if (missing) return out("no-browser", `Playwright ${d.version || ""} looked for its Chromium at ${missing[1]}, and it is not there. Install it, then reload the studio:`, [install()], `No Chromium at ${missing[1]}.`);
  if (/missing dependencies|missing libraries|error while loading shared libraries/i.test(text))
    return out("launch-failed", `Chromium is there but the system lacks libraries it needs: ${firstLines(text, 2)}. Install them:`, [`${run.exec} playwright install-deps chromium`], "Chromium lacks system libraries.");
  if (env.PLAYWRIGHT_CHROMIUM)
    return out("launch-failed", `The Chromium in PLAYWRIGHT_CHROMIUM (${env.PLAYWRIGHT_CHROMIUM}) did not start: ${firstLines(text, 3)}. Point PLAYWRIGHT_CHROMIUM at another, or start the dev server without it and use Playwright's own:`, [install()], `The Chromium in PLAYWRIGHT_CHROMIUM did not start: ${firstLines(text, 1)}.`);
  return out("launch-failed", `Chromium${d.executable ? ` (${d.executable})` : ""} is installed but did not start: ${firstLines(text, 3)}. Install it again:`, [install(" --force")], `Chromium did not start: ${firstLines(text, 1)}.`);
}

const firstLines = (s, n) => String(s).split("\n").map((l) => l.trim()).filter((l) => l && !/^[╔║╚=]+/.test(l)).slice(0, n).join(" ").slice(0, 400);

/** one line for a list of frames: the problem and, unless the answer is to wait, the command */
export const short = (d) => (d.ok ? "" : d.short || `${d.message.split(/(?<=\.)\s/)[0].replace(/[:.]$/, "")}. Run: ${d.command}`);
/** the whole of it, for a toast or a terminal */
export const explain = (d) => (d.ok ? "" : `${d.message}\n\n  ${d.command}`);
