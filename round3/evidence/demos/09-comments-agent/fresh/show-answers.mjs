// Demo 9, part 3: the fresh agent's answers pictured where Tim reads them: each comment opened from the studio (its
// frame, scroll and held state brought back), its thread with Claude's replies, and the note on the canvas.
import { chromium } from "/home/user/qq/node_modules/playwright/index.mjs";
import { readFileSync } from "node:fs";
const OUT = "/home/user/site-kit/round3/evidence/demos/09-comments-agent/fresh/";
const ids = JSON.parse(readFileSync(OUT + "ids.json", "utf8"));
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
const shot = async (n) => { await p.waitForTimeout(800); await p.screenshot({ path: OUT + n }); console.log("shot", n); };
try {
  await p.goto("http://localhost:5460/__studio/?canvas-page=site-home", { waitUntil: "load" });
  await p.waitForFunction(() => window.__studio?.board?.live().some((f) => f.page === "" && f.w === 1440 && f.doc()?.querySelector(".btn")), null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__studio.app.comments.load?.());
  await p.waitForTimeout(500);
  await p.evaluate((id) => window.__studio.app.comments.focus(id), ids.held);
  await p.waitForTimeout(1500);
  await shot("4-answer-to-the-held-button.png");
  const t1 = await p.evaluate(() => document.querySelector(".cthread, .cpop, [data-thread]")?.innerText ?? "");
  console.log("thread 1:\n" + t1);
  await p.keyboard.press("Escape");
  await p.evaluate((id) => window.__studio.app.comments.focus(id), ids.canvas);
  await p.waitForTimeout(1500);
  await shot("5-note-and-answer-on-the-canvas.png");
  const t2 = await p.evaluate(() => document.querySelector(".cthread, .cpop, [data-thread]")?.innerText ?? "");
  console.log("thread 2:\n" + t2);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  await shot("6-the-note-above-the-frames.png");
} finally { await b.close(); }
