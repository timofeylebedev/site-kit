// What a fresh agent needs to check its own diagram (round 3's demo 10 found it missing): `site-kit studio canvas
// shot <page>` takes a picture of a canvas page as the studio draws it, fitted, without panels. And what the
// command draws by default can be seen on the canvas's dark ground: arrows and text in #e8e8ea, as the UI's tools.
//   SITE_KIT_BROWSER=1 node --test test/studio-canvas-shot.browser.test.mjs
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { on, openStudio } from "./studio-harness.mjs";
import { loadConfig } from "../lib/config.mjs";
import { run } from "../studio/commands/canvas.mjs";

describe("a picture of a canvas page, for an agent", { skip: !on && "set SITE_KIT_BROWSER=1" }, () => {
  let s, cfg;
  before(async () => { s = await openStudio(); cfg = await loadConfig(s.root); }, { timeout: 120000 });
  after(async () => { await s?.close(); });

  /** the command as an agent runs it; → its printed lines */
  async function cli(...args) {
    const out = [], log = console.log, err = console.error;
    console.log = (...a) => out.push(a.join(" ")); console.error = (...a) => out.push("! " + a.join(" "));
    let code;
    try { code = await run("canvas", [...args, "--url", s.url], cfg); } finally { console.log = log; console.error = err; }
    assert.equal(code, 0, out.join("\n"));
    return out;
  }

  test("shot: the page fitted, without panels, as a PNG file; arrows and text light on the dark ground", { timeout: 120000 }, async () => {
    const pid = (await cli("page", "new", "Shot test")).at(-1);
    const a = (await cli("add", pid, "note", "--text", "One", "--x", "0", "--y", "0")).at(-1);
    const b = (await cli("add", pid, "note", "--text", "Two", "--near", a, "--side", "right", "--gap", "200")).at(-1);
    const arrow = (await cli("arrow", pid, "--from", a, "--to", b, "--label", "to the bag")).at(-1);
    const t = (await cli("add", pid, "text", "--text", "A title", "--x", "0", "--y", "-80", "--w", "400", "--h", "40")).at(-1);
    const objs = JSON.parse((await cli("ls", pid, "--json")).join("\n"));
    assert.equal(objs.find((o) => o.id === arrow).stroke, "#e8e8ea", "an arrow is light, as the UI's");
    assert.equal(objs.find((o) => o.id === t).color, "#e8e8ea", "a text is light, as the UI's");
    assert.match((await cli("pages")).at(-1), /through the studio at http/, "pages says it went through the studio");

    const out = join(s.root, "shot-test.png");
    const lines = await cli("shot", pid, "--out", out, "--w", "1200", "--h", "800");
    assert.equal(lines.at(-1), out, "it prints the file");
    assert.ok(existsSync(out));
    const png = readFileSync(out);
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)].map((v) => v > 0), [true, true]);

    // what it shows: the page's notes, fitted into the picture, and no panel
    const p = await s.context.newPage();
    try {
      await p.setContent(`<img src="data:image/png;base64,${png.toString("base64")}">`);
      const seen = await p.evaluate(async () => {
        const img = document.querySelector("img"); await img.decode();
        const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight), x = c.getContext("2d"); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, c.width, c.height).data;
        let yellow = 0, light = 0;
        for (let i = 0; i < d.length; i += 4) { if (d[i] > 230 && d[i + 1] > 200 && d[i + 2] < 160) yellow++; if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) light++; }
        return { w: c.width, h: c.height, yellow: yellow / (c.width * c.height), light };
      });
      assert.ok(seen.yellow > 0.02, `the notes fill part of the picture (${(seen.yellow * 100).toFixed(1)} %)`);
      assert.ok(seen.light > 50, "the light arrow and title are drawn");
    } finally { await p.close(); }
    // the studio as Tim left it: the picture's `?bare` is not kept
    assert.equal(await s.page.evaluate(() => document.body.classList.contains("bare")), false);
  });

  test("shot without a running studio says how to get one", async () => {
    const out = [], err = console.error; console.error = (...a) => out.push(a.join(" "));
    try { assert.equal(await run("canvas", ["shot", "site-home", "--url", "http://127.0.0.1:9/"], cfg), 1); } finally { console.error = err; }
    assert.match(out.join("\n"), /needs the studio running/);
  });
});
