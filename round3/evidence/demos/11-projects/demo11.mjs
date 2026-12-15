// Demo 11: switching projects in the studio (comment 19): qq and a second site (a copy of the kit's test site).
import { makeSite } from "/home/user/site-kit/test/studio-harness.mjs";
import { chromium } from "/home/user/qq/node_modules/playwright/index.mjs";
import { writeFileSync } from "node:fs";
const OUT = "/home/user/site-kit/round3/evidence/demos/11-projects/";
const site = makeSite({ keep: true });
writeFileSync("/tmp/claude-0/s/288889322930/scratchpad/demo11-site.txt", site.root);
console.log("second site:", site.root);
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const shot = async (n) => { await p.waitForTimeout(600); await p.screenshot({ path: OUT + n }); console.log("shot", n, p.url()); };
const menu = async () => { await p.click("#project-btn"); await p.waitForSelector("[role=menu] [role=menuitem], [role=menu] button, .dropdown button", { timeout: 10000 }).catch(() => {}); };
try {
  await p.goto("http://localhost:5391/__studio/", { waitUntil: "load" });
  await p.waitForFunction(() => document.documentElement.dataset.skReady === "1", null, { timeout: 60000 });
  await p.waitForTimeout(2500);
  await menu(); await shot("1-menu-qq-alone.png");
  await p.getByText("Add a site…").click();
  await p.fill("#pj-root", site.root); await p.fill("#pj-name", "Test site");
  await shot("2-add-a-site.png");
  await p.click("#pj-ok"); await p.waitForTimeout(800); await shot("3-added.png");
  await menu(); await shot("4-menu-two-sites.png");
  const t0 = Date.now();
  await Promise.all([p.waitForURL((u) => !u.href.startsWith("http://localhost:5391/"), { timeout: 150000 }), p.getByText("Test site", { exact: true }).click()]);
  console.log("opened the test site's studio in", Math.round((Date.now() - t0) / 1000), "s:", p.url());
  await p.waitForFunction(() => document.documentElement.dataset.skReady === "1", null, { timeout: 60000 });
  await p.waitForTimeout(3000); await shot("5-test-site-studio.png");
  await menu(); await shot("6-menu-from-test-site.png");
  await Promise.all([p.waitForURL((u) => u.href.startsWith("http://localhost:5391/"), { timeout: 60000 }), p.getByText("QQ Coffee", { exact: true }).first().click()]);
  await p.waitForFunction(() => document.documentElement.dataset.skReady === "1", null, { timeout: 60000 });
  await p.waitForTimeout(2500); await shot("7-back-to-qq.png");
} finally { await b.close(); }
