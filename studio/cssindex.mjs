// Where a CSS rule is written. In development Vite serves a site's stylesheet as one flattened sheet (its @imports
// put in, reprinted by lightningcss), so the browser's rules carry no file or line. This reads the source stylesheets
// instead and finds each rule there by its selector (and the @media / @container it sits in).
//
//   indexCss({ "<path>": text }) → [{ file, line, selector, selectors: [...], at: ["@media …"] }]
//   locate(index, selectorText, at?) → [{ file, line, selector, exact }]   best first

/** a selector as both the source and the browser's CSSOM write it: spaces, quotes and combinators made alike */
export function normSelector(s) {
  return String(s)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\[\s*([^\]=~|^$*\s]+)\s*([~|^$*]?=)\s*(["'])(.*?)\3\s*\]/g, "[$1$2$4]")   // [a="b"] → [a=b]
    .replace(/\[\s*([^\]=~|^$*\s]+)\s*([~|^$*]?=)\s*([^\]"'\s]+)\s*\]/g, "[$1$2$3]")
    .replace(/\s*([>+~])\s*/g, " $1 ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/::?(before|after)\b/g, "::$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** the parts of a selector list at its top level (commas inside :is() and :not() stay) */
export function splitList(s) {
  const out = []; let depth = 0, cur = "";
  for (const c of s) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (c === "," && depth === 0) { out.push(cur); cur = ""; } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => normSelector(x)).filter(Boolean);
}

const lineAt = (text, i) => { let n = 1; for (let k = 0; k < i; k++) if (text.charCodeAt(k) === 10) n++; return n; };

/** every style rule of the stylesheets, with its line and the at-rules around it (nesting resolved with &) */
export function indexCss(files) {
  const out = [];
  for (const [file, text] of Object.entries(files)) {
    // blank comments and strings' insides, keeping every offset
    const clean = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
    const stack = [];                                                       // { kind: "rule" | "at", text, selectors }
    let start = 0;
    for (let i = 0; i < clean.length; i++) {
      const c = clean[i];
      if (c === '"' || c === "'") { const q = c; i++; while (i < clean.length && clean[i] !== q) i += clean[i] === "\\" ? 2 : 1; continue; }
      if (c === ";") { start = i + 1; continue; }
      if (c === "{") {
        const raw = clean.slice(start, i), prelude = raw.trim();
        const at0 = start + raw.search(/\S|$/);
        if (prelude.startsWith("@")) stack.push({ kind: "at", text: prelude.replace(/\s+/g, " ") });
        else {
          const parent = [...stack].reverse().find((x) => x.kind === "rule");
          let sels = splitList(prelude);
          if (parent) sels = parent.selectors.flatMap((p) => sels.map((s) => (s.includes("&") ? s.replace(/&/g, p) : `${p} ${s}`))).map(normSelector);
          const entry = { file, line: lineAt(text, at0), selector: sels.join(", "), selectors: sels, at: stack.filter((x) => x.kind === "at").map((x) => x.text) };
          if (!/^(from|to|\d+%)/.test(prelude)) out.push(entry);           // keyframe steps are not rules
          stack.push({ kind: "rule", text: prelude, selectors: sels });
        }
        start = i + 1;
      } else if (c === "}") { stack.pop(); start = i + 1; }
    }
  }
  return out;
}

/** where a rule of the browser (its selectorText, and its at-rule conditions) is written, best match first */
export function locate(index, selectorText, at = []) {
  const want = splitList(selectorText), whole = want.join(", ");
  const cond = (e) => at.length === e.at.length && at.every((a, i) => normCond(a) === normCond(e.at[i]));
  const scored = [];
  for (const e of index) {
    let score = 0;
    if (e.selector === whole) score = 3;
    else if (want.some((s) => e.selectors.includes(s))) score = 2;
    if (!score) continue;
    if (cond(e)) score += 1;
    scored.push({ file: e.file, line: e.line, selector: e.selector, at: e.at, exact: e.selector === whole, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 3);
}
// a condition as the browser prints it and as it is written (custom media are put in by the build: compared loosely)
const normCond = (s) => String(s).replace(/^@(media|container)\s*/, "").replace(/\s+/g, " ").replace(/\(\s*/g, "(").replace(/\s*\)/g, ")").trim();

/** where a custom property is read (var(--name), not --name-more): [{ file, line, selector }], the rule found by the
 *  index as the last one that starts at or above the line */
export function usesOf(files, index, name) {
  const out = [], re = new RegExp(`var\\(\\s*${name.replace(/[-]/g, "\\-")}(?![\\w-])`);
  for (const [file, text] of Object.entries(files)) {
    const lines = text.split("\n");
    lines.forEach((l, i) => {
      if (!re.test(l)) return;
      const rule = index.filter((e) => e.file === file && e.line <= i + 1).pop();
      out.push({ file, line: i + 1, selector: rule ? rule.selector : null, at: rule ? rule.at : [] });
    });
  }
  return out;
}
