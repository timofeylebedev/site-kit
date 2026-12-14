// The pages of the site, written from the templates (src/templates) and the data (src/data) into src/ as plain HTML,
// which Vite then builds like any page (as qq's build/pages.mjs):
//
//   src/index.html         the home page
//   src/about/index.html   the about page
//
// vite.config.js runs it before dev and build, and again when a template or the data changes. Not committed.
import { writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { read } from "../src/templates/util.mjs";
import * as home from "../src/templates/home.mjs";
import * as about from "../src/templates/about.mjs";

const src = resolve(import.meta.dirname, "../src");

export function pages() {
  const site = read("src/data/site.json"), { items } = read("src/data/items.json");
  const base = { site, items };
  const out = [
    ["index.html", home.render({ ...base, page: "home", rel: "" })],
    ["about/index.html", about.render({ ...base, page: "about", rel: "../" })],
  ];
  if (existsSync(resolve(src, "about"))) rmSync(resolve(src, "about"), { recursive: true });
  for (const [path, html] of out) {
    mkdirSync(dirname(resolve(src, path)), { recursive: true });
    writeFileSync(resolve(src, path), html);
  }
  return out.map(([p]) => p);
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(`pages: ${pages().length} written`);
