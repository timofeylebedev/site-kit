// Edits of a hand-formatted JSON file as text: only the value at a path changes, every other byte (key order, aligned
// columns, one role per line, the $about notes) stays as it was. JSON.stringify would rewrite the whole file.
//
//   spans(text) → Map("<path as JSON>" → { start, end })   where each value of the document lies
//   setIn(text, path, value) → text                        a primitive value replaced (a number, a string, a boolean)
//   getIn(object, path) → value
//   findKey(object, key) → path | null                     the first place (depth first) where `key` holds a string

/** the position of every value in a JSON text, by its path (["type", "roles", "type/h2", "px", 0]) */
export function spans(text) {
  const out = new Map();
  let i = 0;
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const fail = (what) => { throw new Error(`jsonedit: ${what} at ${i}`); };
  const str = () => {
    const s = i; i++;
    while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    if (text[i] !== '"') fail("an unclosed string");
    i++;
    return JSON.parse(text.slice(s, i));
  };
  const value = (path) => {
    ws();
    const start = i, c = text[i];
    if (c === "{") {
      i++; ws();
      if (text[i] === "}") i++;
      else for (;;) {
        ws(); if (text[i] !== '"') fail("a key expected");
        const k = str(); ws();
        if (text[i] !== ":") fail("':' expected");
        i++; value([...path, k]); ws();
        if (text[i] === ",") { i++; continue; }
        if (text[i] === "}") { i++; break; }
        fail("',' or '}' expected");
      }
    } else if (c === "[") {
      i++; ws();
      if (text[i] === "]") i++;
      else for (let n = 0; ; n++) {
        value([...path, n]); ws();
        if (text[i] === ",") { i++; continue; }
        if (text[i] === "]") { i++; break; }
        fail("',' or ']' expected");
      }
    } else if (c === '"') str();
    else {
      const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 40));
      if (!m) fail("a value expected");
      i += m[0].length;
    }
    out.set(JSON.stringify(path), { start, end: i });
  };
  value([]);
  ws();
  if (i !== text.length) fail("text after the document");
  return out;
}

/** the text with the value at `path` replaced by `value` (a primitive); throws when the path is not in the document */
export function setIn(text, path, value) {
  if (value !== null && typeof value === "object") throw new Error("jsonedit: only a number, a string, a boolean or null can be set");
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`jsonedit: ${value} is not a number JSON can hold`);
  const at = spans(text).get(JSON.stringify(path));
  if (!at) throw new Error(`jsonedit: no value at ${path.join(".")}`);
  const old = text.slice(at.start, at.end);
  if (old.startsWith("{") || old.startsWith("[")) throw new Error(`jsonedit: ${path.join(".")} holds an object or a list, not a value`);
  return text.slice(0, at.start) + JSON.stringify(value) + text.slice(at.end);
}

export const getIn = (obj, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), obj);

/** the path of the first string value under `key` (depth first; keys starting with "$" are notes and skipped) */
export function findKey(obj, key, path = []) {
  if (!obj || typeof obj !== "object") return null;
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("$")) continue;
    if (k === key && typeof v === "string") return [...path, k];
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("$") || !v || typeof v !== "object" || Array.isArray(v)) continue;
    const p = findKey(v, key, [...path, k]);
    if (p) return p;
  }
  return null;
}
