// The typesetter's Vite plugin in the dev server: one line per page and per change of its findings (npm test). The dev
// server transforms a page on every request (the studio's board asks for one page in many frames) and again after
// every template change; round 1 printed the same line each time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { typeset } from "../typeset/vite.js";

const ROOT = join(process.cwd(), "site-src");
const page = (body) => `<!doctype html><html lang="ru"><head><title>t</title></head><body>${body}</body></html>`;
const QUOTES = page(`<p>Кофе "Эфиопия" и чай</p>`);                         // straight quotes: two spots
const QUOTES_MOVED = page(`<h1>Новое выше</h1>\n\n<p>Кофе "Эфиопия" и чай</p>`);    // the same spots, elsewhere
const MORE = page(`<p>Кофе "Эфиопия" и чай</p><p>Кофе - это вкусно</p>`);    // one more finding (a hyphen for a dash)
const CLEAN = page(`<p>Кофе «Эфиопия» и чай</p>`);

// a plugin as Vite runs it: configResolved first, then transformIndexHtml per request; console.warn captured
async function plugin(options) {
  const p = typeset(options);
  await p.configResolved({ root: ROOT });
  const lines = [];
  const run = (html, file) => {
    const warn = console.warn;
    console.warn = (s) => lines.push(String(s));
    try { return p.transformIndexHtml.handler(html, { filename: join(ROOT, file) }); }
    finally { console.warn = warn; }
  };
  return { run, lines };
}

test("the same page loaded again and again prints one line", async () => {
  const { run, lines } = await plugin({});
  for (let i = 0; i < 6; i++) run(QUOTES, "index.html");                  // six frames of the board
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^typeset: index\.html — \d+ spots/);
});

test("two pages: one line each, named by their path", async () => {
  const { run, lines } = await plugin({});
  for (let i = 0; i < 3; i++) { run(QUOTES, "index.html"); run(QUOTES, "catalog/index.html"); }
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^typeset: index\.html /);
  assert.match(lines[1], /^typeset: catalog\/index\.html /);             // not «index.html» for every page
});

test("a template edited above the findings moves them: nothing again", async () => {
  const { run, lines } = await plugin({});
  run(QUOTES, "index.html");
  run(QUOTES_MOVED, "index.html");
  run(QUOTES_MOVED, "index.html");
  assert.equal(lines.length, 1);
});

test("a change of the findings prints one new line", async () => {
  const { run, lines } = await plugin({});
  run(QUOTES, "index.html");
  run(MORE, "index.html"); run(MORE, "index.html");
  assert.equal(lines.length, 2);
  assert.notEqual(lines[0], lines[1]);
});

test("clean, then the same finding back: it is new and printed again", async () => {
  const { run, lines } = await plugin({});
  run(QUOTES, "index.html");
  run(CLEAN, "index.html"); run(CLEAN, "index.html");
  assert.equal(lines.length, 1);                                         // a clean page prints nothing
  run(QUOTES, "index.html");
  assert.equal(lines.length, 2);
});

test("warn: false is silent; warn: \"error\" stops every time", async () => {
  const quiet = await plugin({ warn: false });
  quiet.run(QUOTES, "index.html"); quiet.run(MORE, "index.html");
  assert.equal(quiet.lines.length, 0);
  const strict = await plugin({ warn: "error" });
  for (let i = 0; i < 2; i++) assert.throws(() => strict.run(QUOTES, "index.html"), /typeset: .*index\.html — \d+ spots a proofreader would change/);
  assert.doesNotThrow(() => strict.run(CLEAN, "index.html"));
});

test("the page's text is still typeset every time", async () => {
  const { run } = await plugin({});
  const a = run(QUOTES, "index.html"), b = run(QUOTES, "index.html");
  assert.equal(a, b);
  assert.match(a, /и чай/);
});
