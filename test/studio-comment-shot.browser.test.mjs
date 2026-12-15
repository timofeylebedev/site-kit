// An agent sees exactly what the person saw when they wrote a comment (CONTRACTS.md §16): `site-kit studio shoot
// --comment <id>` opens the comment's page at its frame's size, scrolled as it was, with a held state held again, and
// writes one PNG. The comment is made in the studio as a person makes it (a button held in its hover, the frame
// scrolled), so the context and its anchor are the studio's own. A comment on the canvas is pictured through the
// running studio, and says so when there is none.
//   SITE_KIT_BROWSER=1 node --test test/studio-comment-shot.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { on, openStudio } from "./studio-harness.mjs";
import { loadConfig } from "../lib/config.mjs";
import { run } from "../studio/cli.mjs";

const HOME = { page: "", w: 1440 };
const INK = [45, 47, 51];                                     // the fixture's --c-ink: .btn:hover's background

describe("a picture of what a comment's writer saw", { skip: !on && "set SITE_KIT_BROWSER=1" }, () => {
  let s, cfg;
  const dir = () => join(s.root, "design/comments");
  const byText = (t) => (existsSync(dir()) ? readdirSync(dir()).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir(), f), "utf8"))) : []).find((c) => c.thread[0].text === t);
  const write = async (text) => {
    await s.page.waitForSelector(".ccompose textarea:focus", { timeout: 3000 });
    await s.page.keyboard.type(text);
    await s.page.keyboard.press("Enter");
    await s.page.waitForFunction(() => !document.querySelector(".ccompose"), null, { timeout: 5000 });
    for (let t = 0; t < 50 && !byText(text); t++) await new Promise((r) => setTimeout(r, 60));
    return byText(text);
  };
  /** the command as an agent runs it: { code, lines } */
  async function cli(...args) {
    const out = [], log = console.log, err = console.error;
    console.log = (...a) => out.push(a.join(" ")); console.error = (...a) => out.push("! " + a.join(" "));
    let code;
    try { code = await run(["shoot", ...args], cfg); } finally { console.log = log; console.error = err; }
    return { code, lines: out, json: (() => { try { return JSON.parse(out.filter((l) => l.startsWith("{")).at(-1)); } catch { return null; } })() };
  }
  /** a PNG's size from its header, and the colour of one CSS pixel of it (decoded by the browser) */
  const sizeOf = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];
  async function pixel(png, x, y) {
    const p = await s.context.newPage();
    try {
      await p.setContent(`<img src="data:image/png;base64,${png.toString("base64")}">`);
      return await p.evaluate(async ([x, y]) => {
        const img = document.querySelector("img"); await img.decode();
        const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight), g = c.getContext("2d"); g.drawImage(img, 0, 0);
        return [...g.getImageData(x, y, 1, 1).data.slice(0, 3)];
      }, [x, y]);
    } finally { await p.close(); }
  }
  const near = (a, b, d = 12) => a.every((v, i) => Math.abs(v - b[i]) <= d);

  // a free port, unless SK_TEST_PORT names one (a machine where each agent keeps to its own ports)
  before(async () => { s = await openStudio({ port: process.env.SK_TEST_PORT ? +process.env.SK_TEST_PORT : undefined }); cfg = await loadConfig(s.root); }, { timeout: 120000 });
  after(async () => { await s?.close(); });

  test("a comment on a button held in its hover, the frame scrolled: the page at that size and scroll, the hover shown", { timeout: 120000 }, async () => {
    await s.inFrame(HOME, (doc) => doc.defaultView.scrollTo({ top: 700, behavior: "instant" }));
    await s.clickIn(HOME, ".btn", { index: 0 });
    await s.page.click('#side-tabs [data-id="design"]');
    await s.page.waitForSelector('.dz [data-f="state"] .ctl-select');
    await s.page.click('.dz [data-f="state"] .ctl-select');
    await s.page.click('.ctl-pop [role=option]:has-text("Hover")');
    await s.page.waitForSelector(".dz-staterow.is-held");
    await s.press("c");
    await s.clickIn(HOME, ".btn", { index: 0 });
    const c = await write("The hover is too dark");
    assert.ok(c?.context?.state, "the comment kept the held hover");
    assert.ok(c.context.scroll.y > 0, "and a scroll");

    const file = join(s.root, "held.png");
    const r = await cli("--comment", c.id, "--url", s.url, "--out", file, "--json");
    assert.ok(r.json, `one JSON result: ${r.lines.join("\n")}`);
    assert.equal(r.code, 0, r.lines.join("\n"));
    assert.equal(r.json.file, file);
    assert.ok(existsSync(file));
    const png = readFileSync(file);
    assert.deepEqual(sizeOf(png), [1440, 900], "the frame's size, at 1×");
    assert.deepEqual(r.json.scroll, c.context.scroll, "scrolled as it was");
    assert.equal(r.json.state.held, true, `the hover held: ${r.lines.join("\n")}`);
    assert.equal(r.json.mode, "edit");
    const b = r.json.element;
    assert.ok(b && b.y >= 0 && b.y + b.h <= 900, `the button is in the picture: ${JSON.stringify(b)}`);
    // a point in the button's padding, left of its label: the hover's ink
    const held = await pixel(png, b.x + 4, b.y + Math.round(b.h / 2));
    assert.ok(near(held, INK), `the held hover's ink at the button (${held})`);

    // the same comment without the held state: the same place, not the hover's colour
    const plain = { ...c, id: c.id + "-2", context: { ...c.context } };
    delete plain.context.state;
    writeFileSync(join(dir(), plain.id + ".json"), JSON.stringify(plain, null, 2));
    const file2 = join(s.root, "plain.png");
    const r2 = await cli("--comment", plain.id, "--url", s.url, "--out", file2, "--json");
    assert.equal(r2.code, 0, r2.lines.join("\n"));
    assert.deepEqual(r2.json.element, b, "the button at the same place");
    const unheld = await pixel(readFileSync(file2), b.x + 4, b.y + Math.round(b.h / 2));
    assert.ok(!near(unheld, INK, 30), `without the state the button is not the hover's ink (${unheld})`);

    // plain words, the file last
    const words = await cli("--comment", c.id, "--url", s.url, "--out", file);
    assert.equal(words.code, 0);
    assert.equal(words.lines.at(-1), file, "it prints the file last");
    assert.match(words.lines.join("\n"), /held: hover, on btn/);
    assert.match(words.lines.join("\n"), /at 1440×900, the frame's size, edit mode/);
  });

  test("a comment from the command line (no context): the widest screen up to 1440, its element scrolled into view", { timeout: 60000 }, async () => {
    const { commentsStore } = await import("../studio/comments.mjs");
    const { settingsOf } = await import("../studio/settings.mjs");
    const c = commentsStore(settingsOf(cfg)).create({ page: "", anchor: { page: "", k: null, path: ".btn" }, text: "Is this one needed?", by: "Claude" });
    const r = await cli("--comment", c.id, "--url", s.url, "--out", join(s.root, "bare.png"), "--json");
    assert.equal(r.code, 0, r.lines.join("\n"));
    assert.deepEqual([r.json.w, r.json.h], [1440, 900]);
    assert.ok(r.json.notes.some((n) => /no frame recorded/.test(n)), r.json.notes.join("\n"));
    const b = r.json.element;
    assert.ok(b && b.y >= 0 && b.y + b.h <= 900, `scrolled into view: ${JSON.stringify(b)}`);
  });

  test("a comment on the canvas: the canvas page through the running studio; without one, it says how to get one", { timeout: 120000 }, async () => {
    const { commentsStore } = await import("../studio/comments.mjs");
    const { settingsOf } = await import("../studio/settings.mjs");
    const c = commentsStore(settingsOf(cfg)).create({ page: "canvas:site-home", where: { canvas: "site-home", x: 40, y: -60 }, context: { page: "canvas:site-home", mode: "edit", zoom: 0.5 }, text: "Put the options here" });
    const r = await cli("--comment", c.id, "--url", s.url, "--out", join(s.root, "canvas.png"), "--json");
    assert.equal(r.code, 0, r.lines.join("\n"));
    assert.deepEqual(sizeOf(readFileSync(join(s.root, "canvas.png"))), [1600, 1000]);
    const none = await cli("--comment", c.id, "--url", "http://127.0.0.1:9/");
    assert.equal(none.code, 1);
    assert.match(none.lines.join("\n"), /npm run studio/, "how to start it");
  });
});
