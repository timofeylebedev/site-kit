// The Tokens view in Chromium, on a small site served by Vite with the studio: a role and a colour changed into the
// prototype, a refusal shown in its row with the build's reason (and a contrast pair red while the value is typed),
// undo, and the site's own files never written.
//   SITE_KIT_BROWSER=1 node --test test/studio-tokens.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const on = process.env.SITE_KIT_BROWSER === "1";
const CONTRAST = pathToFileURL(join(import.meta.dirname, "../studio/contrast.js")).href;

const SCALE = `{
  "range": { "from": 320, "to": 1440, "height": { "from": 360, "to": 920 } },
  "ladder": { "steps": [[2, 24], [4, 64], [8, 128]] },
  "type": {
    "roles": {
      "type/h1":   { "px": [32, 64], "use": "titles" },
      "type/body": { "px": [16, 18], "use": "text" }
    },
    "relations": { "min": 1.125, "pairs": [["type/h1", "type/body"]] }
  },
  "space": { "roles": { "gutter": { "px": [16, 40], "css": "--gutter", "use": "the page's margin" } } }
}
`;
const COLOURS = `{
  "colors": { "ink": "#222222", "ink-70": "#222222b3", "paper": "#ffffff", "lavender": "#b190ec" },
  "contrast": { "pairs": [["ink", "paper", 4.5], ["ink-70", "paper", 4.5]] }
}
`;
// the site's tokens build: its root from its own place; a size over 100 and a pair below its ratio refused
const BUILD = `import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ratio } from ${JSON.stringify(CONTRAST)};
const root = resolve(import.meta.dirname, "..");
const sc = JSON.parse(readFileSync(resolve(root, "design/scale.json"), "utf8"));
const co = JSON.parse(readFileSync(resolve(root, "design/colors.json"), "utf8"));
const roles = [...Object.entries(sc.type.roles).map(([n, r]) => ["--" + n.replace("/", "-"), r.px, true]), ...Object.entries(sc.space.roles).map(([n, r]) => [r.css, r.px, false])];
const errors = [];
for (const [css, px] of roles) for (const v of px) if (v > 100) errors.push(css + ": " + v + " is more than 100");
for (const [fg, bg, min] of co.contrast.pairs) { const k = ratio(co.colors[fg], co.colors[bg]); if (!(k >= min)) errors.push("colour " + fg + " on " + bg + ": " + k.toFixed(2) + ":1, less than " + min + ":1"); }
if (errors.length) throw new Error("design/ breaks its own rules:\\n  " + errors.join("\\n  "));
const f = (px, rem) => { const u = (v) => rem ? v / 16 + "rem" : v + "px"; return px[0] === px[1] ? u(px[0]) : "clamp(" + u(Math.min(...px)) + ", calc(" + u(px[0]) + " + (100vw - 20rem) * " + (px[1] - px[0]) + " / 1120), " + u(Math.max(...px)) + ")"; };
writeFileSync(resolve(root, "src/tokens.gen.css"), [":root {", ...roles.map(([c, px, rem]) => "  " + c + ": " + f(px, rem) + ";"), ...Object.entries(co.colors).map(([k, v]) => "  --c-" + k + ": " + v + ";"), "}", ""].join("\\n"));
`;

function site() {
  const root = mkdtempSync(join(tmpdir(), "sk-tokens-ui-"));
  for (const d of ["build", "design", "src"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "fixture", type: "module", private: true }));
  writeFileSync(join(root, "site-kit.config.mjs"), `export default {
  name: "Fixture",
  checks: { pages: [{ path: "", title: "Home" }], sizes: [{ w: 1280, h: 800 }, { w: 390, h: 844 }] },
  paths: { scale: "design/scale.json", styles: "src" },
  colours: { file: "design/colors.json" },
  css: { tokens: ["src/tokens.gen.css"] },
  studio: { tokens: ["node", "build/tokens.mjs"], templates: ["src"] },
};\n`);
  writeFileSync(join(root, "build/tokens.mjs"), BUILD);
  writeFileSync(join(root, "design/scale.json"), SCALE);
  writeFileSync(join(root, "design/colors.json"), COLOURS);
  writeFileSync(join(root, "src/style.css"), `@import "./tokens.gen.css";\nbody { margin: var(--gutter); font: var(--type-body) / 1.4 sans-serif; }\n.title { font-size: var(--type-h1); color: var(--c-ink); }\n.text { color: var(--c-ink-70); }\n.mark { background: var(--c-lavender); }\n`);
  writeFileSync(join(root, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title><link rel="stylesheet" href="/src/style.css"></head><body><h1 class="title">Fresh coffee</h1><p class="text">Some text <span class="mark">here</span>.</p></body></html>\n`);
  execFileSync(process.execPath, ["build/tokens.mjs"], { cwd: root });
  return root;
}
const sha = (root) => ["design/scale.json", "design/colors.json", "src/tokens.gen.css"].map((f) => createHash("sha256").update(readFileSync(join(root, f))).digest("hex")).join(" ");
const until = async (fn, ms = 15000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error("timed out: " + fn); await new Promise((ok) => setTimeout(ok, 50)); } };
const ops = (root) => { const p = join(root, "design/prototype/prototype.json"); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")).ops : []; };

test("the Tokens view: a role and a colour into the prototype, refusals in their rows, undo", { skip: !on && "set SITE_KIT_BROWSER=1", timeout: 120000 }, async () => {
  const root = site(), before = sha(root);
  const { createServer } = await import("vite");
  const { studio } = await import("../studio/vite.js");
  const server = await createServer({ root, configFile: false, logLevel: "silent", server: { port: 0, host: "127.0.0.1" }, plugins: [studio({ root })] });
  await server.listen();
  const base = server.resolvedUrls.local[0].replace(/\/$/, "");
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + "/__studio/");
    await page.waitForFunction(() => window.__studio, null, { timeout: 30000 });
    await page.click('#view-tabs button[data-id="tokens"]');
    await page.waitForSelector('.tk-row[data-role="type/h1"]', { timeout: 15000 });
    assert.equal(await page.locator(".tk-sw").count(), 4);
    assert.equal(await page.locator("#tk-pairs tbody tr").count(), 2);
    assert.ok(await page.locator("#tk-chart .zchart").count(), "the «Across the range» chart is on the page");

    // a role the build refuses: the reason in its row, nothing kept
    const h1 = '.tk-row[data-role="type/h1"]';
    await page.fill(`${h1} input[data-end="1"]`, "120");
    await page.press(`${h1} input[data-end="1"]`, "Enter");
    await page.waitForSelector(`${h1} .tk-refused:not([hidden])`, { timeout: 15000 });
    assert.match(await page.textContent(`${h1} .tk-refused`), /--type-h1: 120 is more than 100/);
    assert.deepEqual(ops(root), []);
    await page.keyboard.press("Escape");
    await page.waitForSelector(`${h1} .tk-refused`, { state: "hidden" });
    assert.equal(await page.inputValue(`${h1} input[data-end="1"]`), "64", "Esc puts the kept value back");

    // a role kept: an op of the prototype, the frames on its CSS, the site's files untouched
    await page.fill(`${h1} input[data-end="1"]`, "72");
    await page.press(`${h1} input[data-end="1"]`, "Enter");
    await until(() => ops(root).length === 1);
    await page.waitForFunction(() => document.querySelector('.tk-row[data-role="type/h1"] .tk-moved'), null, { timeout: 15000 });
    assert.deepEqual(ops(root).map((o) => o.token), [{ kind: "role", name: "type/h1", px: [32, 72] }]);

    // a colour that breaks a pair: red while it is typed, then refused with the build's reason
    const ink = '.tk-sw[data-colour="ink-70"]';
    await page.fill(`${ink} input[data-o="hex"]`, "#22222240");
    assert.equal(await page.locator("#tk-pairs tr.bad").count(), 1, "the pair goes red as the value is typed");
    await page.press(`${ink} input[data-o="hex"]`, "Enter");
    await page.waitForSelector(`${ink} .tk-refused:not([hidden])`, { timeout: 15000 });
    assert.match(await page.textContent(`${ink} .tk-refused`), /colour ink-70 on paper: \d\.\d\d:1, less than 4\.5:1/);
    assert.equal(await page.locator("#tk-pairs tr.bad").count(), 1, "the refused value's pair stays red beside its reason");
    assert.equal(ops(root).length, 1);
    await page.keyboard.press("Escape");

    // a colour kept
    const lav = '.tk-sw[data-colour="lavender"]';
    await page.fill(`${lav} input[data-o="hex"]`, "#c4a8f2");
    await page.press(`${lav} input[data-o="hex"]`, "Enter");
    await until(() => ops(root).length === 2);
    await page.waitForFunction(() => window.__studio.proto.ops.length === 2 && document.querySelector('.tk-sw[data-colour="lavender"] .tk-moved'), null, { timeout: 15000 });
    assert.deepEqual(ops(root).map((o) => o.token.kind), ["role", "colour"]);
    assert.equal(sha(root), before, "the site's scale, colours and token CSS are never written");

    // a key on the chart while an earlier edit is still being answered: the earlier answer keeps the newer edit
    let held = null;
    await page.route("**/api/proto/ops", async (route) => { const res = await route.fetch(); held = () => route.fulfill({ response: res }); });
    await page.fill(`${h1} input[data-end="1"]`, "76");
    await page.press(`${h1} input[data-end="1"]`, "Enter");
    await until(() => held);
    await page.focus('#tk-chart .hd[data-h="type/body|1"]');
    await page.keyboard.press("ArrowUp");
    await held();
    await page.unroute("**/api/proto/ops");
    // type/h1 set again replaces its earlier op (proto/store.mjs): the colour, then h1, then body
    await until(() => ops(root).length === 3);
    assert.deepEqual(ops(root).map((o) => o.token.kind), ["colour", "role", "role"]);
    assert.deepEqual(ops(root).slice(1).map((o) => o.token), [{ kind: "role", name: "type/h1", px: [32, 76] }, { kind: "role", name: "type/body", px: [16, 20] }]);
    await page.waitForFunction(() => window.__studio.proto.ops.length === 3, null, { timeout: 15000 });

    // the uses of a token
    await page.click(`${h1} .tk-uses-btn`);
    await page.waitForSelector(`${h1} [data-use]`);
    assert.match(await page.textContent(`${h1} [data-use]`), /\.title/);

    // undo all four steps (the journal keeps each): the prototype empty again, the values back
    await page.click(".tk-top h1");
    for (const n of [2, 2, 1, 0]) {
      await page.keyboard.press("Control+z");
      await page.waitForFunction((n) => window.__studio.proto.ops.length === n && !!window.__studio.app.state.history?.redo, n, { timeout: 15000 });
    }
    await until(() => ops(root).length === 0);
    await page.waitForFunction(() => document.querySelector('.tk-row[data-role="type/h1"] input[data-end="1"]').value === "64", null, { timeout: 5000 });
    assert.equal(sha(root), before);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});
