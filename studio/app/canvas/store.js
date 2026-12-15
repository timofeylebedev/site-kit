// The canvas document as the page reads and writes it (CONTRACTS.md §10, §11): GET canvas, GET canvas/page?id=,
// POST canvas/ops. When the dev server has no canvas routes yet (a kit without studio/canvas/), an in-page stand-in
// (standin.js, this browser's localStorage) answers the same calls, so the canvas works the same; the real server is
// found by asking once, so nothing changes in this file when it is there.
import { api, app } from "../state.js";
import { standin } from "./standin.js";

let real = null;
async function detect() {
  if (real != null) return real;
  const r = await api("canvas").catch(() => null);
  real = !!(r && Array.isArray(r.pages));
  return real;
}

export const cstore = {
  /** true when the server keeps the canvas (else the stand-in) */
  isReal: () => real === true,
  async pages() { return (await detect()) ? api("canvas") : standin.pages(); },
  async page(id) { return (await detect()) ? api("canvas/page?id=" + encodeURIComponent(id)) : standin.page(id); },
  /** one undo step: { ok, objects, pages, gen } */
  async ops(ops, { label = "Canvas", by = "studio" } = {}) {
    if (await detect()) return api("canvas/ops", { ops, label, by });
    return standin.ops(ops, { label, by });
  },
  async asset(file) {
    const data = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = bad; r.readAsDataURL(file); });
    if (await detect()) return api("canvas/asset", { name: file.name, type: file.type, data });
    return { ok: true, src: `data:${file.type};base64,${data}` };            // the stand-in keeps it inline
  },
  /** the address of an image or video placed on the canvas */
  assetUrl: (src) => (/^assets\//.test(src || "") ? `${app.route}api/canvas/${src}` : src),
  /** the stand-in's own undo (the server's journal does it once the routes are there) */
  undo: (dir) => (real ? null : standin.undo(dir)),
  canUndo: (dir) => !real && standin.canUndo(dir),
};
