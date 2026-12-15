// Projects (comment 19; CONTRACTS.md §20): the list in ~/.site-kit/studio, a site adding itself, a folder that is not
// a site refused with why, and opening another site: its own `npm run studio` started detached (here a stand-in that
// serves the studio's api/state for its folder), found by the line the start prints, then reused while it runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { loadConfig } from "../lib/config.mjs";
import { createServer } from "../studio/server.mjs";
import { createProjects, projectId, startDetached } from "../studio/projects.mjs";

/** a folder that passes as a site: an adapter, node_modules/vite, and a `studio` script serving api/state */
function siteFolder(name) {
  const root = mkdtempSync(join(tmpdir(), `kit-proj-${name}-`));
  mkdirSync(join(root, "node_modules/vite"), { recursive: true });
  writeFileSync(join(root, "site-kit.config.mjs"), `export default { name: ${JSON.stringify(name)}, checks: { pages: [{ path: "" }], sizes: [{ w: 390, h: 844 }] } };\n`);
  writeFileSync(join(root, "studio.mjs"), `import http from "node:http";
const s = http.createServer((q, r) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ root: process.cwd(), name: ${JSON.stringify(name)} })); });
s.listen(0, "127.0.0.1", () => console.log("The studio: http://127.0.0.1:" + s.address().port + "/__studio/"));\n`);
  writeFileSync(join(root, "package.json"), JSON.stringify({ name, private: true, scripts: { studio: "node studio.mjs" } }));
  return root;
}

test("projects: the list, a site adding itself, a folder that is not a site, another site's studio started and reused", async () => {
  const home = mkdtempSync(join(tmpdir(), "kit-home-")), env = { ...process.env, SITE_KIT_HOME: home };
  const a = siteFolder("Site A"), b = siteFolder("Site B"), bad = mkdtempSync(join(tmpdir(), "kit-notsite-"));
  const started = [];
  const P = createProjects({ env, wait: 20000, startServer: (root) => { const s = startDetached(root); started.push(s); return s; } });
  try {
    const idA = P.here(a, { name: "Site A", url: null });
    assert.equal(idA, projectId(a));
    assert.deepEqual(JSON.parse(readFileSync(join(home, "studio/projects.json"), "utf8")).projects.map((p) => p.name), ["Site A"]);

    const no = P.add(bad);
    assert.equal(no.ok, false); assert.match(no.error, /no site-kit\.config\.mjs/);
    const added = P.add(b, "Site B");
    assert.equal(added.ok, true);
    assert.equal(P.add(b).project.id, added.project.id, "adding twice keeps one");

    let list = await P.list(a);
    assert.deepEqual(list.map((p) => [p.name, p.current, p.running]), [["Site A", true, null], ["Site B", false, null]]);

    const o = await P.open(added.project.id);
    assert.equal(o.ok, true, o.error); assert.equal(o.started, true);
    assert.match(o.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    list = await P.list(a);
    assert.equal(list.find((p) => p.name === "Site B").running, o.url, "listed as running");
    const again = await P.open(added.project.id);
    assert.deepEqual([again.started, again.url], [false, o.url], "a running studio is reused, not started twice");
    assert.equal(started.length, 1);

    // when it stops, the list says so and the next open starts it again
    process.kill(-started[0].pid, "SIGKILL");
    await new Promise((ok) => setTimeout(ok, 300));
    list = await P.list(a);
    assert.equal(list.find((p) => p.name === "Site B").running, null, "a stopped studio is not listed as running");
    const third = await P.open(added.project.id);
    assert.equal(third.started, true, "and the next open starts it again");
  } finally {
    for (const s of started) { try { process.kill(-s.pid, "SIGKILL"); } catch {} }
    for (const d of [home, a, b, bad]) rmSync(d, { recursive: true, force: true });
  }
});

test("projects through the studio's routes: GET lists this site as current; open of itself goes nowhere; remove", async () => {
  const home = mkdtempSync(join(tmpdir(), "kit-home-"));
  const a = siteFolder("Site A"), b = siteFolder("Site B");
  writeFileSync(join(a, "site-kit.config.mjs"), `export default { name: "Site A", checks: { pages: [{ path: "" }], sizes: [{ w: 390, h: 844 }] }, studio: { tokens: ["node", "-e", "0"] } };\n`);
  mkdirSync(join(a, "design"), { recursive: true });
  writeFileSync(join(a, "design/scale.json"), `{ "range": { "from": 320, "to": 1440 }, "ladder": { "steps": [[2, 24]] }, "type": { "roles": {} } }\n`);
  const P = createProjects({ env: { ...process.env, SITE_KIT_HOME: home } });
  const api = createServer(await loadConfig(a), { projects: P, baseUrl: () => "http://localhost:5199/" });
  const srv = http.createServer((req, res) => api.handle(req, res, req.url.split("?")[0].replace(/^\/api\//, "")));
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}/api/`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  try {
    const g = await (await fetch(base + "projects")).json();
    assert.equal(g.current, projectId(a));
    assert.deepEqual(g.projects.map((p) => [p.name, p.current]), [["Site A", true]]);
    assert.equal(JSON.parse(readFileSync(join(home, "studio/running.json"), "utf8"))[g.projects[0].root].url, "http://localhost:5199/", "this studio marks itself running");
    const add = await post("projects/add", { root: b });
    assert.equal(add.ok, true);
    assert.equal((await post("projects/add", { root: "/nowhere/at/all" })).status, 400);
    assert.equal((await post("projects/open", { id: projectId(a) })).current, true);
    assert.equal((await post("projects/remove", { id: projectId(a) })).status, 400, "the site open now stays");
    assert.equal((await post("projects/remove", { id: add.project.id })).ok, true);
    assert.equal((await (await fetch(base + "projects")).json()).projects.length, 1);
  } finally { srv.close(); api.close(); for (const d of [home, a, b]) rmSync(d, { recursive: true, force: true }); }
});

test("the CLI looks for a site's studio at the address it recorded, then on every port the start may take (independent review)", async () => {
  const { studioUrls } = await import("../studio/cli.mjs");
  const { mkdtempSync, mkdirSync, writeFileSync, realpathSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const home = mkdtempSync(join(tmpdir(), "sk-home-")), site = realpathSync(mkdtempSync(join(tmpdir(), "sk-site-")));
  mkdirSync(join(home, "studio"), { recursive: true });
  writeFileSync(join(home, "studio/running.json"), JSON.stringify({ [site]: { pid: 1, port: 5391, url: "http://localhost:5391/" } }));
  const was = process.env.SITE_KIT_HOME; process.env.SITE_KIT_HOME = home;
  try {
    const urls = studioUrls(site);
    assert.equal(urls[0], "http://localhost:5391/");
    assert.ok(urls.includes("http://localhost:5182/"), "the start's last port");
  } finally { if (was == null) delete process.env.SITE_KIT_HOME; else process.env.SITE_KIT_HOME = was; }
});
