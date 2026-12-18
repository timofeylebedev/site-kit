// Demo 8, the rest of it: a coffee's name changed in the Data tab follows on every page (home, catalog, the coffee's
// own page, side by side on a canvas page), then «Make it real» writes data/products.csv. Run against a scratch qq
// checkout with this kit linked (its studio on :5460); afterwards the checkout is put back (README).
import { chromium } from "/home/user/qq/node_modules/playwright/index.mjs";
import { execFileSync } from "node:child_process";
const OUT = "/home/user/site-kit/round3/evidence/demos/08-data-tab/make-real/", QQ = "/home/user/wt/qq-demo", BASE = "http://localhost:5460/__studio/";
const post = (p, b) => fetch(BASE + "api/" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
const PAGE = "p-demo8data01";
const frame = (id, src, x) => ({ put: { id, page: PAGE, type: "frame", x, y: 0, w: 1440, h: 900, src: { page: src }, name: src || "home" } });
console.log(await post("canvas/ops", { label: "Demo 8", by: "Claude", ops: [{ page: { id: PAGE, name: "Demo 8 · one coffee on three pages" } }, frame("f-demo8home01", "", 0), frame("f-demo8cata01", "catalog/", 1512), frame("f-demo8coff01", "coffee/q-optimistic/", 3024)] }));
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
const shot = async (n) => { await p.waitForTimeout(500); await p.screenshot({ path: OUT + n }); console.log("shot", n); };
const T = {};
try {
  await p.goto(BASE + "?canvas-page=" + PAGE, { waitUntil: "load" });
  await p.waitForFunction(() => document.documentElement.dataset.skReady === "1", null, { timeout: 60000 });
  await p.waitForFunction(() => window.__studio?.board?.frames().filter((f) => f.state === "live").length >= 3, null, { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.click('#left-tabs [data-id="data"]');
  await p.waitForFunction(() => window.__studio.app.data?.table(), null, { timeout: 20000 });
  const tables = await p.evaluate(() => window.__studio.app.data.tables());
  const id = tables.find((t) => /products\.json/.test(t));
  await p.evaluate((id) => window.__studio.app.data.open(id), id);
  await p.waitForTimeout(600);
  const t = await p.evaluate(() => window.__studio.app.data.table());
  const i = t.rows.findIndex((r) => r.key === "slug=q-optimistic" || JSON.stringify(r).includes("q-optimistic"));
  console.log("table", id, "row", i, "source", t.source?.file);
  const names = () => p.evaluate(() => window.__studio.board.live().map((f) => ({ page: f.page, n: [...f.doc().querySelectorAll("a, h1, h2, h3, .pstage__title")].filter((a) => /Optimistic/i.test(a.textContent)).map((a) => a.textContent.replace(/[\u2060\u00ad]/g, "").trim().replace(/\s+/g, " ")).slice(0, 3) })));
  console.log("before", JSON.stringify(await names()));
  await shot("1-three-pages-before.png");
  await p.evaluate((i) => window.__studio.app.data.edit(i, "name"), i);
  await p.waitForSelector(".dt-in:focus");
  const was = await p.inputValue(".dt-in");
  await p.keyboard.press("Control+a"); await p.keyboard.type(was + " (новое имя)");
  T.edit = Date.now(); await p.keyboard.press("Enter");
  // (the typesetter puts word joiners and no-break spaces into the name: compared without them)
  await p.waitForFunction((v) => window.__studio.board.live().every((f) => [...f.doc().querySelectorAll("*")].some((e) => e.childElementCount === 0 && e.textContent.replace(/[\u2060\u00ad]/g, "").replace(/\u00a0/g, " ").includes(v))), was + " (новое имя)", { timeout: 20000 });
  T.follow = Date.now() - T.edit;
  console.log("every frame follows in", T.follow, "ms; after", JSON.stringify(await names()));
  await shot("2-name-changed-every-page.png");
  await p.evaluate(() => window.__studio.app.real.open());
  await p.waitForSelector(".rdialog .ritem input");
  await shot("3-make-it-real-dialog.png");
  T.real = Date.now(); await p.click('.rdialog [data-act="go"]');
  await p.waitForFunction(() => window.__studio.app.real.state().stage === "done", null, { timeout: 30000 });
  T.realMs = Date.now() - T.real;
  await shot("4-made-real.png");
  await p.evaluate(() => window.__studio.app.real.close());
  const diff = execFileSync("git", ["-C", QQ, "diff", "--stat", "--", "."], { encoding: "utf8" }) + "\n" + execFileSync("git", ["-C", QQ, "diff", "-U0", "--", "data/products.csv"], { encoding: "utf8" });
  console.log("made real in", T.realMs, "ms\n" + diff);
  (await import("node:fs")).writeFileSync(OUT + "git-diff.txt", diff);
  await p.waitForTimeout(3000);
  await shot("5-after-real-still-there.png");
} finally { await b.close(); }
