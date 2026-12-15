// Projects (comment 19; CONTRACTS.md §20): the person's sites, and the switch between them. The studio lives in each
// site's own dev server, with that site's own kit, so a switch never mixes two sites: the list is a file in the
// person's home, and opening another site starts that site's own studio (its `npm run studio`, detached, with no
// browser of its own) unless one already runs, then the page goes there.
//
//   ~/.site-kit/studio/projects.json   { projects: [{ id, name, root }] }
//   ~/.site-kit/studio/running.json    { "<root>": { pid, port, url, started } }   (checked alive before use)
//
// SITE_KIT_HOME moves ~/.site-kit (the tests). A site with a running studio adds itself to both on start.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, openSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, basename } from "node:path";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { ROUTE } from "./settings.mjs";

export const homeDir = (env = process.env) => join(env.SITE_KIT_HOME || join(homedir(), ".site-kit"), "studio");
const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };
const writeJson = (f, v) => { mkdirSync(join(f, ".."), { recursive: true }); const t = `${f}.${process.pid}.tmp`; writeFileSync(t, JSON.stringify(v, null, 2) + "\n"); renameSync(t, f); };
export const projectId = (root) => createHash("sha1").update(real(root)).digest("hex").slice(0, 10);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/** what makes a folder a site the studio can open: an adapter and Vite of its own; null, or why not */
export function notASite(root) {
  if (!root || !existsSync(root)) return "there is no such folder";
  if (!["site-kit.config.mjs", "site-kit.config.js"].some((f) => existsSync(join(root, f)))) return "it has no site-kit.config.mjs (not a site of the kit)";
  if (!existsSync(join(root, "node_modules/vite")) && !existsSync(join(root, "node_modules/site-kit"))) return "its packages are not installed (run npm install in it)";
  return null;
}

export function createProjects({ env = process.env, fetchImpl = fetch, startServer = startDetached, wait = 90_000 } = {}) {
  const dir = homeDir(env), listFile = join(dir, "projects.json"), runFile = join(dir, "running.json");
  const list = () => (readJson(listFile, { projects: [] }).projects || []).filter((p) => p && p.id && p.root);
  const save = (projects) => writeJson(listFile, { projects });
  const runs = () => readJson(runFile, {});

  /** a studio answering at `url` for exactly this root, else false */
  async function answers(url, root) {
    try {
      const r = await fetchImpl(new URL(ROUTE + "api/state", url), { signal: AbortSignal.timeout(1500) });
      if (!r.ok) return false;
      const st = await r.json();
      return !!st.root && real(st.root) === real(root);
    } catch { return false; }
  }
  /** the running studio of a root: its url, or null (a dead entry is dropped) */
  async function runningOf(root) {
    const all = runs(), r = all[real(root)];
    if (!r) return null;
    if ((r.pid && !alive(r.pid)) || !(await answers(r.url, root))) { delete all[real(root)]; writeJson(runFile, all); return null; }
    return r.url;
  }

  return {
    dir,
    /** this server's own site: listed and marked running (called when a studio starts) */
    here(root, { name, url, pid = process.pid } = {}) {
      const r = real(root), projects = list();
      if (!projects.some((p) => real(p.root) === r)) { projects.push({ id: projectId(r), name: name || basename(r), root: r }); save(projects); }
      else if (name) { const p = projects.find((x) => real(x.root) === r); if (p.name !== name && p.name === basename(r)) { p.name = name; save(projects); } }
      if (url) { const all = runs(); all[r] = { pid, port: +new URL(url).port || null, url, started: new Date().toISOString() }; writeJson(runFile, all); }
      return projectId(r);
    },
    async list(current) {
      const out = [];
      for (const p of list()) {
        const why = notASite(p.root);
        const here = !!current && real(p.root) === real(current);       // the site asking is running: it is this studio
        out.push({ ...p, current: here, running: here ? runs()[real(p.root)]?.url || null : why ? null : await runningOf(p.root), ok: !why, ...(why ? { why } : {}) });
      }
      return out;
    },
    add(root, name) {
      if (!root || typeof root !== "string") return { ok: false, error: "a folder" };
      const r = real(root.replace(/^~(?=\/|$)/, homedir()));
      const why = notASite(r);
      if (why) return { ok: false, error: `${r}: ${why}` };
      const projects = list();
      let p = projects.find((x) => real(x.root) === r);
      if (!p) { p = { id: projectId(r), name: String(name || basename(r)).slice(0, 80), root: r }; projects.push(p); save(projects); }
      return { ok: true, project: p };
    },
    remove(id) {
      const projects = list(), p = projects.find((x) => x.id === id);
      if (!p) return { ok: false, error: `no project ${id}` };
      save(projects.filter((x) => x.id !== id));
      return { ok: true };
    },
    /** the site's studio: the running one, else its own `npm run studio`, started detached; resolves with its url */
    async open(id) {
      const p = list().find((x) => x.id === id);
      if (!p) return { ok: false, error: `no project ${id}` };
      const why = notASite(p.root);
      if (why) return { ok: false, error: `${p.root}: ${why}` };
      const now = await runningOf(p.root);
      if (now) return { ok: true, url: now, started: false };
      const s = startServer(p.root);
      const until = Date.now() + wait;
      while (Date.now() < until) {
        const url = s.url();
        if (url && (await answers(url, p.root))) {
          const all = runs(); all[real(p.root)] = { pid: s.pid, port: +new URL(url).port || null, url, started: new Date().toISOString() }; writeJson(runFile, all);
          return { ok: true, url, started: true, log: s.log };
        }
        if (s.exited()) return { ok: false, error: `its studio stopped while starting: see ${s.log}` };
        await new Promise((ok) => setTimeout(ok, 300));
      }
      return { ok: false, error: `its studio did not answer within ${Math.round(wait / 1000)} s: see ${s.log}` };
    },
  };
}

/** a site's own `npm run studio`, detached (it outlives this studio), no browser opened; its output in a log */
export function startDetached(root) {
  const dir = join(root, ".site-kit", "studio"); mkdirSync(dir, { recursive: true });
  const log = join(dir, "server.log");
  const fd = openSync(log, "w");
  let pkg = {}; try { pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")); } catch {}
  const args = pkg.scripts?.studio ? ["run", "studio", "--", "--no-open"] : ["exec", "--", "site-kit", "studio", "start", "--no-open"];
  const child = spawn(process.platform === "win32" ? "npm.cmd" : "npm", args, { cwd: root, detached: true, stdio: ["ignore", fd, fd], env: { ...process.env, BROWSER: "none" } });
  let done = false; child.on("exit", () => { done = true; });
  child.unref();
  return {
    pid: child.pid, log,
    exited: () => done,
    // the start says «The studio: http://localhost:P/__studio/» once its port is known
    url: () => { const m = /The studio: (http:\/\/[^\s]+?)\/__studio\//.exec(readFileSync(log, "utf8")); return m ? m[1] + "/" : null; },
  };
}
