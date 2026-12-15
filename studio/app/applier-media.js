// A moved layout step or a forced condition in a page's own stylesheets (round 3, comments 44 and 51). A step a
// site names (`@container col (--M)`) is written into its pages as its width, so a step op of the prototype changes
// no declaration: the frame's container rules of that width are put back with the new one. Plain functions, no
// imports, no globals: the studio's strip imports them, and the applier has this file concatenated into its one
// classic script (studio/vite.js), as applier-hold.js and the others.
//
//   moveRules(sheets, { steps, conditions }) → restore()     steps { "43rem": "40rem" }; conditions { "(…)": "on" | "off" }
//   stepsOfMedia(media) → { "43rem": "40rem" }               a check's moved @custom-media ({ "--M": { from, to } })

const mediaNorm = (t) => String(t || "").replace(/\s+/g, "").toLowerCase();
/** the mediaOpposite of a range condition: (width >= 48em) ↔ (width < 48em) */
const mediaOpposite = (c) => { const m = mediaNorm(c).match(/^\((width|height)(>=|<=|>|<)([^)]+)\)$/); return m ? `(${m[1]}${{ ">=": "<", "<": ">=", ">": "<=", "<=": ">" }[m[2]]}${m[3]})` : null; };
const MEDIA_TRUE = "(min-width: 0px)", MEDIA_FALSE = "(max-width: -1px)";

/** every grouping rule of a list of stylesheets (container and media): [{ list, i, rule, kind, cond }] */
function mediaRules(sheets) {
  const out = [];
  const walk = (list) => {
    for (let i = 0; i < list.cssRules.length; i++) {
      const r = list.cssRules[i];
      const kind = r.constructor?.name === "CSSContainerRule" ? "container" : r.constructor?.name === "CSSMediaRule" ? "media" : null;
      if (kind) out.push({ list, i, rule: r, kind, cond: kind === "container" ? r.conditionText : r.media.mediaText });
      if (r.cssRules) walk(r);
      else if (r.styleSheet) { try { walk(r.styleSheet); } catch {} }      // an @import's sheet
    }
  };
  for (const sh of sheets) { let ok = true; try { void sh.cssRules; } catch { ok = false; } if (ok) walk(sh); }
  return out;
}

/**
 * the rules of these stylesheets moved, without touching anything else: the widths of container queries
 * (steps: { "43rem": "44rem" }) and conditions forced ({ "(width >= 48em)": "on" | "off" }). A rule's condition
 * cannot be set, so each is deleted and inserted again with the new one. → restore(): every rule back as it was.
 * Pure over the sheets given: the caller keeps the restore function (the strip: one per frame; the board's applier
 * may do the same with the payload's moved @custom-media).
 */
export function moveRules(sheets, { steps = {}, conditions = {} } = {}) {
  const widths = Object.entries(steps).filter(([a, b]) => a && b && a !== b);
  const conds = Object.entries(conditions).filter(([, v]) => v === "on" || v === "off").map(([c, v]) => ({ c: mediaNorm(c), o: mediaOpposite(c), v }));
  const done = [];                                                  // [{ list, rule (the new one), text (the old) }]
  if (widths.length || conds.length) for (const g of mediaRules([...sheets]).reverse()) {   // from the end: indexes stay good
    let cond = g.cond;
    if (g.kind === "container" && widths.length) for (const [a, b] of widths) cond = cond.replace(new RegExp(`(?<![\\d.])${a.replace(/[.]/g, "\\.")}`, "g"), b);
    if (g.kind === "media" && conds.length) {
      let t = mediaNorm(cond);
      for (const { c, o, v } of conds) {
        if (t.includes(c)) t = t.split(c).join(v === "on" ? MEDIA_TRUE : MEDIA_FALSE);
        if (o && t.includes(o)) t = t.split(o).join(v === "on" ? MEDIA_FALSE : MEDIA_TRUE);
      }
      if (t !== mediaNorm(cond)) cond = t;
    }
    if (cond === g.cond) continue;
    const text = g.rule.cssText, body = text.slice(text.indexOf("{"));
    // a container rule's conditionText holds its name in Chromium ("col (width >= 43rem)"); not everywhere
    const name = g.rule.containerName || "";
    const head = g.kind === "container" ? `@container ${name && !cond.trim().startsWith(name + " ") ? name + " " : ""}${cond}` : `@media ${cond}`;
    try { g.list.deleteRule(g.i); g.list.insertRule(head + " " + body, g.i); done.push({ list: g.list, rule: g.list.cssRules[g.i], text }); }
    catch { try { g.list.insertRule(text, g.i); } catch {} }
  }
  const restore = () => {
    for (const d of done.reverse()) {
      const i = [...d.list.cssRules].indexOf(d.rule); if (i < 0) continue;
      try { d.list.deleteRule(i); d.list.insertRule(d.text, i); } catch {}
    }
    done.length = 0;
  };
  restore.count = done.length;
  return restore;
}

/** the widths a check's moved @custom-media change: { "--M": { from: "(width >= 43rem)", to: "(width >= 40rem)" } } → { "43rem": "40rem" } */
export function stepsOfMedia(media) {
  const out = {};
  for (const m of Object.values(media || {})) {
    const a = String(m && m.from || "").match(/-?[\d.]+(?:rem|em|px)/g) || [], b = String(m && m.to || "").match(/-?[\d.]+(?:rem|em|px)/g) || [];
    if (a.length === b.length) a.forEach((x, i) => { if (x !== b[i]) out[x] = b[i]; });
  }
  return out;
}
