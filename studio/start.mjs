// `site-kit studio start` (comment 46; CONTRACTS.md §20): the studio starts, every time, whatever the computer has left
// behind. It clears what it safely can and says what it did in one line each, then runs the site's own Vite with the
// studio open. A site's `npm run studio` runs it through the site's small bootstrap (studio/bootstrap.mjs, copied into
// the site), which first makes node_modules hold the kit the lock names: the kit that does all this must be the one
// running it.
//
//   1. round 2's studio work moves into the studio's own folder (migrate.mjs), once
//   2. ports from 5173: a dev server of this same site (an older studio, a `npm run dev` left open) is stopped; another
//      site's server is left alone and the studio takes the first free port
//   3. Playwright (pictures: sleeping frames, Send to Claude, shoot): a lock left by a dead install is removed; an
//      install that hangs is stopped and its lock removed; a missing browser is installed in the background (with
//      Node 22 where this Playwright hangs on this Node), while the frames already work
//   4. Vite, with the studio open in the browser
//
// Everything that touches the system is an option, so the tests can drive each step on a machine of their own.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync, rmSync, mkdirSync, openSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve, dirname } from "node:path";
import { createConnection } from "node:net";
import { settingsOf, ROUTE } from "./settings.mjs";
import { migrate } from "./migrate.mjs";
import { diagnose } from "./browser.mjs";

const run = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"] }); } catch (e) { return e.stdout || ""; } };
const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };

/** the processes listening on a TCP port: [{ pid, cwd, command }] (lsof, else Linux's /proc) */
export function listeners(port) {
  const pids = run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]).split("\n").map(Number).filter(Boolean);
  return [...new Set(pids)].filter((p) => p !== process.pid).map((pid) => {
    let cwd = null;
    const l = run("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]).split("\n").find((x) => x.startsWith("n"));
    if (l) cwd = l.slice(1);
    else try { cwd = realpathSync(`/proc/${pid}/cwd`); } catch {}
    const command = run("ps", ["-o", "command=", "-p", String(pid)]).trim();
    return { pid, cwd, command };
  });
}

const answers = (port, host) => new Promise((ok) => {
  const s = createConnection({ port, host });
  s.once("connect", () => { s.destroy(); ok(true); });
  s.once("error", () => ok(false));                                        // (refused, or no IPv6 on this machine)
  s.setTimeout(800, () => { s.destroy(); ok(false); });
});
/** something answers on a port (a server of any kind), on IPv4 or IPv6: on a Mac, Vite's «localhost» listens on ::1
 *  only, and a leftover studio there must be seen (independent review) */
export const portTaken = async (port, hosts = ["127.0.0.1", "::1"]) => {
  for (const h of [].concat(hosts)) if (await answers(port, h)) return true;
  return false;
};

/** a studio answers there: its site's name, or null */
async function studioAt(port) {
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    try { const r = await fetch(`http://${host}:${port}${ROUTE}api/state`, { signal: AbortSignal.timeout(1500) }); if (r.ok) { const j = await r.json(); return j.site || "a site"; } } catch {}
  }
  return null;
}

/** a process is this site's: it runs in the site's folder, or its command names it */
export const ofSite = (p, root) => { const r = real(root); return (p.cwd && real(p.cwd) === r) || (p.command && p.command.includes(r + "/node_modules/")); };

async function stop(pid, { wait = 4000 } = {}) {
  try { process.kill(pid, "SIGTERM"); } catch { return true; }
  const t0 = Date.now();
  while (Date.now() - t0 < wait) { try { process.kill(pid, 0); } catch { return true; } await new Promise((r) => setTimeout(r, 100)); }
  try { process.kill(pid, "SIGKILL"); } catch {}
  return true;
}

/** the ports: this site's servers stopped, the first free port chosen */
export async function clearPorts(root, { from = 5173, count = 10, say = console.log, find = listeners, kill = stop, taken = portTaken, name = null } = {}) {
  const foreign = [];
  for (let port = from; port < from + count; port++) {
    if (!(await taken(port))) continue;
    const ps = find(port);
    const ours = ps.filter((p) => ofSite(p, root));
    if (ours.length) {
      const studio = await studioAt(port);
      for (const p of ours) await kill(p.pid);
      say(`Stopped ${studio ? "a studio" : "a dev server"} of this site left running on port ${port} (process ${ours.map((p) => p.pid).join(", ")}).`);
      continue;
    }
    foreign.push({ port, who: ps[0]?.cwd || (await studioAt(port) ? "a studio of another site" : "another program") });
  }
  let port = from;
  while (await taken(port)) port++;
  if (port !== from && foreign.length) {
    const ps = foreign.map((f) => f.port);
    const range = ps.length > 1 ? `Ports ${ps[0]}–${ps.at(-1)} are` : `Port ${ps[0]} is`;
    say(`${range} used by ${ps.length > 1 ? "other programs" : "another program"} (${foreign.map((f) => `${f.port}: ${f.who}`).join("; ")}): left alone; the studio takes ${port}.`);
  }
  return port;
}

/** Playwright: a dead or hung install's lock cleared, a missing browser installed in the background */
export function fixBrowser(cfg, { say = console.log, diag = diagnose, kill = (pid) => { try { process.kill(pid, "SIGKILL"); } catch {} }, install = installInBackground, opts = {} } = {}) {
  let d = diag(cfg, opts);
  if (d.ok) return { ok: true, d };
  if (d.problem === "no-playwright") { say(`Playwright is not installed in this site, so the studio takes no pictures (the frames work). To add it: ${d.command}`); return { ok: false, d }; }
  if (d.problem === "stale-lock" && d.lock) {
    const pids = d.lock.processes.map((p) => p.pid);
    for (const pid of pids) kill(pid);
    if (d.lock.removable) {
      try { rmSync(d.lock.path, { recursive: true, force: true }); } catch {}
      say(pids.length ? `Stopped a Playwright install that hung (process ${pids.join(", ")}) and removed its lock.` : `Removed the lock a Playwright install left when it stopped (${d.lock.path}).`);
      d = diag(cfg, opts);
    } else { say(`Playwright's lock ${d.lock.path} belongs to another user: ${d.command}`); return { ok: false, d }; }
  }
  if (d.ok) return { ok: true, d };
  if ((d.problem === "no-browser" || d.problem === "stale-lock") && d.install) {
    if (d.lock && !d.lock.stale && d.lock.processes.length) { say(`A Playwright install is running (process ${d.lock.processes.map((p) => p.pid).join(", ")}): the pictures come when it ends; the frames work now.`); return { ok: false, d, waiting: true }; }
    const log = install(cfg.root, d.install);
    say(`Installing Chromium for the studio's pictures in the background${/node@22/.test(d.install) ? " with Node 22 (this Playwright hangs unpacking on this Node)" : ""}; the frames work meanwhile (log: ${log}).`);
    return { ok: false, d, installing: true };
  }
  say(d.short || d.message);
  return { ok: false, d };
}

/** the install, detached from the start (stopping the studio does not stop it), its output in a log */
export function installInBackground(root, command) {
  const dir = join(root, ".site-kit", "studio"); mkdirSync(dir, { recursive: true });
  const log = join(dir, "install.log");
  const fd = openSync(log, "w");
  const p = spawn("/bin/sh", ["-c", command], { cwd: root, detached: true, stdio: ["ignore", fd, fd], env: process.env });
  p.unref();
  return ".site-kit/studio/install.log";
}

/** the kit node_modules holds against the one the lock names: { ok, want, have } (studio/bootstrap.mjs does the same) */
export function kitMatchesLock(root) {
  const read = (f) => { try { return JSON.parse(readFileSync(join(root, f), "utf8")); } catch { return null; } };
  const lock = read("package-lock.json"), hidden = read("node_modules/.package-lock.json");
  const want = lock?.packages?.["node_modules/site-kit"]?.resolved || null;
  const have = hidden?.packages?.["node_modules/site-kit"]?.resolved || null;
  // npm's record can name the new kit while the old one's files are still there: the bootstrap's own record decides
  let mine = null; try { mine = readFileSync(join(root, "node_modules/.site-kit-installed"), "utf8").trim(); } catch {}
  return { ok: !want || (want === have && (mine == null || mine === want)), want, have, mine };
}

/** the site's own Vite, the studio opened; resolves with its exit code */
export function runVite(root, port, { open = true, stdio = "inherit", env = process.env } = {}) {
  const bin = resolve(dirname(createRequire(join(root, "package.json")).resolve("vite/package.json")), "bin", "vite.js");
  const args = [bin, "--port", String(port), "--strictPort", ...(open ? ["--open", ROUTE] : [])];
  const p = spawn(process.execPath, args, { cwd: root, stdio, env });
  const fwd = (sig) => () => { try { p.kill(sig); } catch {} };
  process.on("SIGINT", fwd("SIGINT")); process.on("SIGTERM", fwd("SIGTERM"));
  return { child: p, done: new Promise((ok) => p.on("exit", (code) => ok(code ?? 0))) };
}

/** the site's copy of the bootstrap (the file its `studio` script runs), when it is not the kit's: its path, else null */
export function bootstrapDiffers(root) {
  let script = ""; try { script = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts?.studio || ""; } catch {}
  const m = /\bnode\s+([\w./-]+\.mjs)\b/.exec(script);
  if (!m || !existsSync(join(root, m[1]))) return null;
  try { return readFileSync(join(root, m[1]), "utf8") === readFileSync(new URL("./bootstrap.mjs", import.meta.url), "utf8") ? null : m[1]; } catch { return null; }
}

export async function start(cfg, { port: from = 5173, open = true, say = console.log, vite = runVite, browser = fixBrowser, ports = clearPorts, stdio = "inherit" } = {}) {
  const S = settingsOf(cfg), root = cfg.root;
  const m = migrate(S); if (m) say(m.replace(/^[^:]+: /, "Moved: "));
  const k = kitMatchesLock(root);
  if (!k.ok) say(`node_modules holds another site-kit (${(k.have || "none").replace(/.*#/, "").slice(0, 7)}) than the lock names (${k.want.replace(/.*#/, "").slice(0, 7)}): run npm install (the site's npm run studio does it by itself).`);
  const b = bootstrapDiffers(root); if (b) say(`${b} differs from site-kit's studio/bootstrap.mjs: copy it again (cp node_modules/site-kit/studio/bootstrap.mjs ${b}).`);
  const port = await ports(root, { from, say, name: S.site });
  // the browser is checked while Vite starts: the frames never wait for it
  setTimeout(() => { try { browser(cfg, { say }); } catch (e) { say(`The browser check failed: ${e.message}`); } }, 0);
  say(`The studio: http://localhost:${port}${ROUTE}`);
  const v = vite(root, port, { open, stdio });
  return { port, ...v };
}
