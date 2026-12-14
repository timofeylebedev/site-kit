// Contrast, the way the site's tokens build measures it, for the tokens page (in the browser) and the server (in Node):
// plain ES module, no dependencies.
//
//   ratio(fg, bg) → number               the WCAG ratio of a colour over a ground, both #rrggbb or #rrggbbaa
//   pairsOf(colorsJson, cfg) → [{ fg, bg, min, fgValue, bgValue, ratio, ok, missing }]
//
// It follows qq's build/tokens.mjs exactly, so the page and the build never disagree on a pair near its line: the
// ground is laid over white and rounded to whole channels (a hex colour) before the text colour is laid over it; the
// sRGB curve bends at 0.03928 (WCAG 2.x's own figure); a pair passes when its ratio ≥ min (the build refuses
// !(ratio ≥ min), so a ratio that is not a number fails).

const rgba = (hex) => { const h = String(hex).slice(1); return [0, 2, 4, 6].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) : 255)); };

/** a colour with alpha over its ground, as it shows: [r, g, b] (not rounded) */
export const over = (fg, bg) => { const [r, g, b, a] = rgba(fg), [R, G, B] = rgba(bg), k = a / 255; return [r * k + R * (1 - k), g * k + G * (1 - k), b * k + B * (1 - k)]; };

/** the relative luminance of [r, g, b] (0 … 255) */
export const luminance = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);

const toHex = (rgb) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** the ratio of fg shown over bg (bg itself over white): 1 … 21 */
export function ratio(fg, bg) {
  const ground = over(bg, "#ffffff"), shown = over(fg, toHex(ground));
  const [a, b] = [luminance(shown), luminance(ground)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

/** whether a pair passes, as the build says it: a ratio that is not a number fails */
export const passes = (k, min) => k >= min;

/**
 * the contrast pairs the site's rules check, each with its ratio and whether it passes. By default the colours file's
 * `contrast.pairs` ([fg, bg, min], names of `colors`); the adapter's `studio.contrast(json)` may say otherwise and
 * return the pairs ([fg, bg, min] or { fg, bg, min }, names or colour values). `cfg` is the adapter's config, or
 * { contrast(json), colours: { name: value } } in the browser.
 */
export function pairsOf(json, cfg = {}) {
  const fn = typeof cfg?.studio?.contrast === "function" ? cfg.studio.contrast : typeof cfg?.contrast === "function" ? cfg.contrast : null;
  const raw = fn ? fn(json) || [] : (json?.contrast?.pairs || []);
  let values = cfg?.colours && typeof cfg.colours === "object" && !cfg.colours.file && !cfg.colours.read ? cfg.colours : null;
  if (!values && typeof cfg?.colours?.read === "function") { try { values = Object.fromEntries(cfg.colours.read(json).map((c) => [c.name, c.value])); } catch {} }
  if (!values) values = json?.colors || {};
  const value = (x) => (typeof x === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(x) ? x : values[x]);
  return raw.map((p) => {
    const [fg, bg, min] = Array.isArray(p) ? p : [p.fg, p.bg, p.min];
    const fgValue = value(fg), bgValue = value(bg);
    if (!fgValue || !bgValue) return { fg, bg, min, fgValue: fgValue || null, bgValue: bgValue || null, ratio: NaN, ok: false, missing: true };
    const k = ratio(fgValue, bgValue);
    return { fg, bg, min, fgValue, bgValue, ratio: Math.round(k * 100) / 100, exact: k, ok: passes(k, min), missing: false };
  });
}
