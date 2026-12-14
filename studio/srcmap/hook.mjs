// The exact source map, part 2: a Node module hook that instruments the site's template modules as they load (only in
// the process that writes the pages in development: studio/srcmap/register.mjs registers it). Which modules: the
// files under the adapter's studio.templates (default src/templates), and any listed in studio.srcmap.include.
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { relative, resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { instrument } from "./transform.mjs";

let root = process.cwd(), dirs = [], parse = null;

export async function initialize(data = {}) {
  root = data.root || root;
  dirs = (data.include || ["src/templates"]).map((d) => resolve(root, d));
  // the parser: Vite's own (the site has Vite: the studio runs in its dev server), else acorn
  const req = createRequire(resolve(root, "package.json"));
  try {
    const vite = await import(pathToFileURL(req.resolve("vite")).href);
    if (typeof vite.parseAst === "function") parse = (src) => vite.parseAst(src);
  } catch {}
  if (!parse) {
    try { const acorn = await import(pathToFileURL(req.resolve("acorn")).href); parse = (src) => acorn.parse(src, { ecmaVersion: "latest", sourceType: "module" }); } catch {}
  }
}

const wanted = (file) => /\.(m?js)$/.test(file) && dirs.some((d) => file === d || file.startsWith(d + sep));

export async function load(url, context, next) {
  const r = await next(url, context);
  if (!parse || !url.startsWith("file:")) return r;
  const file = fileURLToPath(url);
  if (!wanted(file)) return r;
  const source = r.source != null ? String(r.source) : readFileSync(file, "utf8");
  try {
    const { code } = instrument(source, relative(root, file).split(sep).join("/"), parse);
    return { ...r, format: r.format || "module", source: code, shortCircuit: true };
  } catch (e) {
    process.stderr.write(`studio source map: ${relative(root, file)} left as it is (${e.message})\n`);
    return r;
  }
}
