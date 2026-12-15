// Demo 9, part 1: two comments made in the studio as Tim makes them, on a scratch checkout of qq with this kit (its
// studio on :5460): one on a button in the home page's 1440 frame held in its hover state, one on an empty spot of the
// canvas. Prints their ids. Part 2 is a fresh agent with only the guide; part 3 (show-answers.mjs) pictures the answers.
import { chromium } from "/home/user/qq/node_modules/playwright/index.mjs";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const OUT = "/home/user/site-kit/round3/evidence/demos/09-comments-agent/fresh/", QQ = "/home/user/wt/qq-demo";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
const shot = async (n) => { await p.waitForTimeout(500); await p.screenshot({ path: OUT + n }); console.log("shot", n); };
const comments = () => { try { return readdirSync(QQ + "/design/studio/comments").filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(QQ + "/design/studio/comments/" + f, "utf8"))); } catch { return []; } };
const write = async (text) => {
  await p.waitForSelector(".ccompose textarea:focus", { timeout: 5000 });
  await p.keyboard.type(text); await p.keyboard.press("Enter");
  await p.waitForFunction(() => !document.querySelector(".ccompose"), null, { timeout: 8000 });
  for (let t = 0; t < 60; t++) { const c = comments().find((c) => c.thread[0].text === text); if (c) return c; await p.waitForTimeout(100); }
  throw new Error("no comment file for " + text);
};
// a point of an element of the home page's 1440 frame on the studio's screen (scrolled into the frame's view)
const pointOf = (sel, index = 0) => p.evaluate(([sel, index]) => {
  const { board } = window.__studio, f = board.live().find((x) => x.page === "" && x.w === 1440);
  const doc = f.doc(), el = doc.querySelectorAll(sel)[index];
  el.scrollIntoView({ block: "center", behavior: "instant" });
  board.zoomToFrames([f]);
  const er = el.getBoundingClientRect(), fr = f.el.getBoundingClientRect(), k = board.view.k;
  return { x: fr.left + (er.left + er.width / 2) * k, y: fr.top + (er.top + er.height / 2) * k };
}, [sel, index]);
try {
  await p.goto("http://localhost:5460/__studio/?canvas-page=site-home", { waitUntil: "load" });
  await p.waitForFunction(() => window.__studio?.board?.live().some((f) => f.page === "" && f.w === 1440 && f.doc()?.querySelector(".btn")), null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  // 1. a button held in its hover
  let pt = await pointOf(".promo .btn, .btn");
  await p.mouse.click(pt.x, pt.y);
  await p.click('#side-tabs [data-id="design"]');
  await p.waitForSelector('.dz [data-f="state"] .ctl-select', { timeout: 10000 });
  await p.click('.dz [data-f="state"] .ctl-select');
  await p.click('.ctl-pop [role=option]:has-text("Hover")');
  await p.waitForSelector(".dz-staterow.is-held");
  await shot("1-button-held-in-hover.png");
  await p.keyboard.press("Escape");
  await p.keyboard.press("c");
  pt = await pointOf(".promo .btn, .btn");
  await p.mouse.click(pt.x, pt.y);
  const a = await write("В наведении эта кнопка слишком тёмная: сделай её фон на шаг светлее, только в состоянии hover.");
  await shot("2-comment-on-held-button.png");
  // 2. an empty spot of the canvas: above the frames' row, left of the first
  await p.evaluate(() => window.__studio.canvas.fitAll?.() ?? window.__studio.board.fit());
  await p.waitForTimeout(800);
  const spot = await p.evaluate(() => { const fs = window.__studio.board.frames().map((f) => f.el.getBoundingClientRect()); const top = Math.min(...fs.map((r) => r.top)), left = Math.min(...fs.map((r) => r.left)); return { x: left + 120, y: Math.max(140, top - 90) }; });
  await p.keyboard.press("c");
  await p.mouse.click(spot.x, spot.y);
  const c = await write("Здесь, над страницами, положи короткую записку: какие три вещи на главной ты бы поменял первыми.");
  await shot("3-comment-on-empty-canvas.png");
  writeFileSync(OUT + "ids.json", JSON.stringify({ held: a.id, canvas: c.id }, null, 2));
  console.log(JSON.stringify({ held: { id: a.id, page: a.page, context: a.context }, canvas: { id: c.id, page: c.page, where: c.where, context: c.context } }, null, 1));
} finally { await b.close(); }
