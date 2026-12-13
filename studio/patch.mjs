// What a tokens build changed in the stylesheets, as declarations the studio can set in each frame's CSSOM.
//
// Vite answers a changed stylesheet by swapping the site's whole sheet in every page it serves: in the board, 24
// frames on one renderer thread, each re-parsing it and restyling its page (2.7 s in the cloud for one edit). When a
// build changed only the values of declarations that were there before (a role's ends, a colour, the range), the
// studio sets those values in each frame's CSSOM instead, a restyle per frame and no parse, and keeps Vite's update
// from those frames (the module is still invalidated, so a reload has the new sheet). Anything else (a rule or a
// declaration added or taken away) goes the usual way.
//
//   declsOf(css)        → Map("<at> | … :: <selector> :: <property>" → value)   comments dropped, nesting kept as at
//   diffDecls(a, b)     → [{ at: [...], selector, prop, value }] | null          null: not only values changed

/** every declaration of a stylesheet, keyed by its at-rules, its selector and its property */
export function declsOf(css) {
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, "");
  const out = new Map(), stack = [];
  let buf = "", i = 0, quote = null, depth = 0;
  const flush = (decl) => {
    const s = decl.trim(); if (!s) return;
    const c = s.indexOf(":"); if (c < 1) return;
    const sel = stack.filter((x) => x.kind === "rule").map((x) => x.text).join(" & ");
    if (!sel) return;
    const at = stack.filter((x) => x.kind === "at").map((x) => x.text);
    out.set(`${at.join(" | ")} :: ${sel} :: ${s.slice(0, c).trim()}`, s.slice(c + 1).trim());
  };
  for (; i < text.length; i++) {
    const ch = text[i];
    if (quote) { buf += ch; if (ch === quote && text[i - 1] !== "\\") quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; buf += ch; continue; }
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth > 0) { buf += ch; continue; }
    if (ch === "{") {
      const head = buf.trim().replace(/\s+/g, " ");
      stack.push({ kind: head.startsWith("@") ? "at" : "rule", text: head });
      buf = "";
    } else if (ch === "}") { flush(buf); buf = ""; stack.pop(); }
    else if (ch === ";") {
      if (!stack.length) buf = "";                                        // @import …; at the top
      else { flush(buf); buf = ""; }
    } else buf += ch;
  }
  return out;
}

/** the declarations whose values changed from a to b, or null when anything else changed */
export function diffDecls(a, b) {
  const A = declsOf(a), B = declsOf(b);
  if (A.size !== B.size) return null;
  const out = [];
  for (const [k, v] of B) {
    if (!A.has(k)) return null;
    if (A.get(k) === v) continue;
    const [at, selector, prop] = k.split(" :: ");
    out.push({ at: at ? at.split(" | ") : [], selector, prop, value: v });
  }
  return out;
}
