// The exact source map, part 1: marks every element a template literal writes with where it is written. Run only in
// development, on the site's page writer (studio/srcmap/register.mjs); a production build never sees it.
//
//   instrument(source, file, parse) → source'      the module with two attributes added to every opening tag written
//                                                  in a template literal (the tag's own text, not a value put in it):
//     data-sk="<file>:<line>:<col>"     where the tag is written: a locator, recomputed on every build (lines move)
//     data-sk-k="<file>|<fn>|<sig>|<n>"      a key that survives edits elsewhere in the file: the nearest named function
//                                       around the tag, the tag and its static classes (a.hero__link), and its place
//                                       among the tags of that function with the same signature
//
// The attributes go at the end of the tag, before its «>», so a site's own HTML plugins that match a tag by its first
// attribute (qq: <svg data-icon=…>, <script data-inline src=…>) still match. Tags that are not drawn (head, script,
// style, the parts of an SVG) and anything inside a <script> or <style> text are left alone.

/** tags that are never marked: not drawn, or the inside of a drawing */
export const SKIP = new Set(["html", "head", "meta", "link", "script", "style", "title", "base", "noscript", "template", "source", "track", "br", "wbr", "param",
  "path", "g", "use", "symbol", "defs", "circle", "rect", "line", "polyline", "polygon", "ellipse", "clippath", "mask", "lineargradient", "radialgradient", "stop", "tspan", "pattern", "filter", "desc", "metadata"]);

/** the nearest named function around a node (its chain of ancestors), or "(module)" */
function fnName(chain) {
  for (let i = chain.length - 1; i >= 0; i--) {
    const n = chain[i];
    if (n.type === "FunctionDeclaration" && n.id) return n.id.name;
    if (n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression") {
      if (n.id) return n.id.name;
      const p = chain[i - 1];
      if (p && p.type === "VariableDeclarator" && p.id.type === "Identifier") return p.id.name;
      if (p && (p.type === "Property" || p.type === "MethodDefinition") && p.key && (p.key.name || p.key.value)) return String(p.key.name || p.key.value);
      if (p && p.type === "AssignmentExpression" && p.left.type === "Identifier") return p.left.name;
      if (p && p.type === "AssignmentExpression" && p.left.type === "MemberExpression" && p.left.property) return String(p.left.property.name || p.left.property.value);
    }
  }
  return "(module)";
}

/** line and column (1-based) of every offset, by binary search over the line starts */
function lineCol(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
  return (off) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= off) lo = m; else hi = m - 1; } return [lo + 1, off - starts[lo] + 1]; };
}

const attrEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/`/g, "&#96;").replace(/\$\{/g, "&#36;{").replace(/\\/g, "&#92;");

/**
 * The tags of one template literal: each with where it starts, where its «>» is (quasi and offset), its name and the
 * static part of its class attribute. A tag may run across quasis (`<a class="${x}" href="${y}">`); quotes are
 * followed across them.
 */
function tagsOf(src, quasis, exprs = []) {
  const out = [];
  let inRaw = null;                                                        // inside <script> / <style> text: its name
  let open = null;                                                         // a tag whose «>» is not found yet
  for (let qi = 0; qi < quasis.length; qi++) {
    const q = quasis[qi], raw = src.slice(q.start, q.end);
    let i = 0;
    if (open) {                                                            // the rest of a tag begun in an earlier quasi
      i = scanEnd(raw, 0, open);
      if (i < 0) { open.cls += open.inClass ? mark(exprs[qi]) : ""; continue; }  // the «>» is further on (another value between)
      open.end = { qi, off: q.start + i }; out.push(open); open = null; i++;
      if (inRaw) continue;
    }
    for (;;) {
      if (inRaw) {
        const close = raw.toLowerCase().indexOf("</" + inRaw, i);
        if (close < 0) break;
        inRaw = null; i = close + 2;
        continue;
      }
      const m = /<([a-zA-Z][\w-]*)(?=[\s>/]|$)/g;
      m.lastIndex = i;
      const hit = m.exec(raw);
      if (!hit) break;
      const name = hit[1].toLowerCase();
      const t = { name, start: q.start + hit.index, nameEnd: q.start + hit.index + hit[0].length, quote: null, cls: "", inClass: false, attr: "", end: null };
      const e = scanEnd(raw, hit.index + hit[0].length, t);
      if (name === "script" || name === "style") inRaw = name;
      if (e < 0) { if (t.inClass) t.cls += mark(exprs[qi]); open = t; break; }
      t.end = { qi, off: q.start + e }; out.push(t); i = e + 1;
    }
  }
  return out;
}

/** scans an opening tag from i for its «>» (outside quotes), collecting the static class text; -1 when not in this quasi */
function scanEnd(raw, i, t) {
  for (; i < raw.length; i++) {
    const c = raw[i];
    if (t.quote) {
      if (c === t.quote) { t.quote = null; t.inClass = false; }
      else if (t.inClass) t.cls += c;
      continue;
    }
    if (c === '"' || c === "'") { t.quote = c; t.inClass = /(^|\s)class\s*=\s*$/.test(t.attr); t.attr = ""; continue; }
    if (c === ">") return raw[i - 1] === "/" ? i - 1 : i;
    t.attr += c;
    if (t.attr.length > 40) t.attr = t.attr.slice(-40);
  }
  return -1;
}

/** a value that writes nothing or begins with a space whatever it is (`${mod ? ` x--${mod}` : ""}`): the class word
 *  before it stays whole, so `class="x${…}"` keeps «x» as a static class */
function spaced(e) {
  if (!e) return false;
  const str = (v) => typeof v === "string" && (v === "" || /^\s/.test(v));
  if (e.type === "Literal" || e.type === "StringLiteral") return str(e.value);
  if (e.type === "TemplateLiteral") { const first = e.quasis[0]?.value?.cooked ?? ""; return first === "" ? e.expressions.length === 0 : /^\s/.test(first); }
  if (e.type === "ConditionalExpression") return spaced(e.consequent) && spaced(e.alternate);
  if (e.type === "ParenthesizedExpression") return spaced(e.expression);
  return false;
}

/** what a value inside a class attribute adds to the static text: a mark that takes the word it touches out of the
 *  static classes («card--${mod}» is no class), after a space when the value is spaced («x${mod ? " x--a" : ""}»: x stays) */
const mark = (e) => (spaced(e) ? " \u0000" : "\u0000");

/** the static classes of a tag: the words of its class attribute that hold no value put in by the template */
const staticClasses = (cls) => cls.split(/\s+/).filter((w) => w && !w.includes("\u0000") && !w.includes("${") && /^[\w-]+$/.test(w));

export function instrument(source, file, parse) {
  const ast = parse(source);
  const lc = lineCol(source);
  const ins = [];
  const counts = new Map();                                                // fn|sig → how many so far
  const visit = (node, chain) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { for (const n of node) visit(n, chain); return; }
    if (typeof node.type !== "string") return;
    if (node.type === "TemplateLiteral") {
      const fn = fnName(chain);
      for (const t of tagsOf(source, node.quasis, node.expressions)) {
        if (SKIP.has(t.name)) continue;
        const classes = staticClasses(t.cls);
        const sig = t.name + classes.slice(0, 3).map((c) => "." + c).join("");
        const k = fn + "|" + sig, n = counts.get(k) || 0;
        counts.set(k, n + 1);
        const [line, col] = lc(t.start);
        const text = ` data-sk="${attrEsc(`${file}:${line}:${col}`)}" data-sk-k="${attrEsc(`${file}|${fn}|${sig}|${n}`)}"`;
        ins.push([t.end ? t.end.off : t.nameEnd, text]);
      }
    }
    const next = chain.concat(node);
    for (const key in node) {
      if (key === "type" || key === "start" || key === "end" || key === "range" || key === "loc") continue;
      const v = node[key];
      if (v && typeof v === "object") visit(v, next);
    }
  };
  visit(ast, []);
  ins.sort((a, b) => b[0] - a[0]);
  let out = source;
  for (const [off, text] of ins) out = out.slice(0, off) + text + out.slice(off);
  return { code: out, tags: ins.length };
}
