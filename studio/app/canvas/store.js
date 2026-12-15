// The canvas document as the page reads and writes it (CONTRACTS.md §10, §11): GET canvas, GET canvas/page?id=,
// POST canvas/ops (one undo step each), POST canvas/asset. The server's SSE `{ type: "canvas" }` says what changed.
import { api, app } from "../state.js";

export const cstore = {
  pages: () => api("canvas"),
  page: (id) => api("canvas/page?id=" + encodeURIComponent(id)),
  /** one undo step: { ok, pages, ids, gen, history } or { error } */
  ops: (ops, { label = "Canvas", by = "studio" } = {}) => api("canvas/ops", { ops, label, by }),
  async asset(file) {
    const data = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = bad; r.readAsDataURL(file); });
    return api("canvas/asset", { name: file.name, type: file.type, data });
  },
  /** the address of an image or video placed on the canvas ("assets/<file>"), or a site URL as it is */
  assetUrl: (src) => (/^assets\//.test(src || "") ? `${app.route}api/canvas/${src}` : src || ""),
  freeUrl: (id) => `${app.route}api/canvas/free/${encodeURIComponent(id)}`,
};
