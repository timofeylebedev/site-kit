// The exact source map, part 2: a Node module hook that instruments the site's template modules as they load (only in
// the process that writes the pages in development: studio/srcmap/register.mjs registers it, with
// module.registerHooks where Node has it, else module.register). Which modules: the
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

// what the module becomes: the same result, its source instrumented when it is one of the templates
function instrumented(url, r) {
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

// module.register (Node before 22.15 / 23.5): the hooks run in a worker thread, the module is loaded there
export async function load(url, context, next) {
  return instrumented(url, await next(url, context));
}

// module.registerHooks (Node 22.15 / 23.5 and later; module.register is deprecated from Node 26): the same, in the
// page writer's own thread and synchronously
export function loadSync(url, context, next) {
  return instrumented(url, next(url, context));
}
