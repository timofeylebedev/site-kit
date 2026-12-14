// Helpers of the templates (as qq's src/templates/util.mjs): reading the data, escaping, links inside the site.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");

export const read = (p) => JSON.parse(readFileSync(resolve(root, p), "utf8"));
export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** a link inside the site, relative to the page (the site works at a domain's root or in a folder) */
export const href = (ctx, to) => (to.startsWith("#") ? to : (ctx.rel || "") + to);
