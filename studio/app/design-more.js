// The Design tab's round-3 arithmetic, apart from the page (no DOM, no imports: the tests run it in Node): what kind of
// HTML element is selected (comment 7), which roles a gap and a size offer (8, 9), which properties an element's own
// changes set apart from its main component (39), and the custom properties (6).

const KIND = {
  a: "Link", button: "Button", img: "Image", picture: "Picture", svg: "Icon", video: "Video", canvas: "Canvas", iframe: "Frame",
  h1: "Heading 1", h2: "Heading 2", h3: "Heading 3", h4: "Heading 4", h5: "Heading 5", h6: "Heading 6",
  p: "Paragraph", span: "Text", strong: "Bold text", em: "Emphasis", b: "Bold text", i: "Italic", small: "Small text", br: "Line break",
  ul: "List", ol: "Numbered list", li: "List item", dl: "Description list", dt: "Term", dd: "Description",
  section: "Section", article: "Article", aside: "Aside", nav: "Navigation", header: "Header", footer: "Footer", main: "Main",
  div: "Container", figure: "Figure", figcaption: "Caption", blockquote: "Quote", hr: "Rule", table: "Table", tr: "Row", td: "Cell", th: "Header cell",
  form: "Form", label: "Label", input: "Input", select: "Select", option: "Option", textarea: "Text area", fieldset: "Fieldset", legend: "Legend",
  details: "Disclosure", summary: "Summary", dialog: "Dialog", time: "Time", address: "Address", body: "Page", html: "Document", template: "Template",
};

/**
 * the kind of an element in words, with what the tag says: { word: "Link", tag: "a", detail: "→ catalog/" }
 * el: { tag, attrs: { name: value } } (the page gives it from the element)
 */
export function elementKind({ tag, attrs = {} }) {
  tag = String(tag || "").toLowerCase();
  let word = KIND[tag] || (tag.includes("-") ? "Custom element" : tag.toUpperCase());
  let detail = "";
  if (tag === "a") { if (attrs.href == null) word = "Link without a page"; else detail = attrs.href; }
  if (tag === "input") { const t = attrs.type || "text"; word = { checkbox: "Checkbox", radio: "Radio button", range: "Slider", submit: "Submit button", search: "Search field", email: "E-mail field", tel: "Phone field", number: "Number field", hidden: "Hidden input" }[t] || "Text field"; detail = `type=${t}`; }
  if (tag === "button" && attrs.type) detail = `type=${attrs.type}`;
  if (tag === "img") detail = attrs.alt != null ? (attrs.alt ? `alt «${attrs.alt.slice(0, 40)}»` : "alt empty: decorative") : "no alt";
  if (attrs.role && !["presentation", "none"].includes(attrs.role)) detail = (detail ? detail + " · " : "") + `role=${attrs.role}`;
  return { word, tag, detail };
}

/** the roles a gap offers: the space roles whose name says gap (section/gap, grid/gap, grid/row-gap, text/gap …);
 *  all space roles only when the scale has no gap role */
export function gapRoles(roles) {
  const gaps = roles.filter((r) => r.kind === "space" && /gap/.test(r.name));
  return gaps.length ? gaps : roles.filter((r) => r.kind === "space");
}

/** the roles a width or height offers: sizes first (a role marked size, or named as a size: …/h, …/w, …/max, a
 *  photo, an icon, a logo, a stage), then the other spaces, each with its group */
export function sizeRoles(roles) {
  const isSize = (r) => r.kind === "size" || (r.kind === "space" && /\/(h|w|min-h|min-w|max|photo|icon|logo|stage|plus|fade)$/.test(r.name));
  return [
    ...roles.filter(isSize).map((r) => ({ ...r, group: "Sizes" })),
    ...roles.filter((r) => r.kind === "space" && !isSize(r)).map((r) => ({ ...r, group: "Spaces" })),
  ];
}

/**
 * what an element's own changes set (comment 39): every property of the element ops on it, the latest winning, each
 * with the op it comes from: [{ prop, value, token, off, op: id, state }]. A component's rule (scope "component")
 * is the main component itself, not a difference.
 */
export function overridesOf(ops) {
  const out = new Map();
  for (const o of ops) {
    if (o.kind !== "style" || o.scope !== "element" || !o.props) continue;
    for (const [prop, v] of Object.entries(o.props)) out.set(`${o.state || ""}|${prop}`, { prop, value: v.value, token: v.token || null, off: !!v.off, op: o.id, state: o.state || null, label: o.label || "" });
  }
  return [...out.values()];
}

/** the properties of an element's changes that the Design tab has no field for: its custom properties (comment 6) */
export const PANEL_PROPS = new Set(["display", "flex-direction", "justify-content", "align-items", "justify-items", "gap", "row-gap", "column-gap",
  "padding-top", "padding-right", "padding-bottom", "padding-left", "width", "height", "font-size", "font-weight", "text-transform", "letter-spacing",
  "color", "background-color", "border-width", "border-style", "border-color", "border-radius", "opacity"]);
export function customProps(ops) { return overridesOf(ops).filter((x) => !PANEL_PROPS.has(x.prop)); }

/** the props an op keeps when one is reset: null when nothing is left (the op goes) */
export function withoutProp(op, prop) {
  const props = { ...op.props }; delete props[prop];
  return Object.keys(props).length ? props : null;
}

/** a property name a person may type: a CSS property or a custom property */
export const isPropName = (s) => /^(--[\w-]+|-?[a-z][a-z-]*)$/.test(String(s || "").trim());

/** the CSS properties offered while a custom property's name is typed (the common ones; any valid name is taken) */
export const CSS_PROPS = ["align-content", "align-self", "aspect-ratio", "backdrop-filter", "background", "background-image", "background-position", "background-size",
  "border", "border-top", "border-right", "border-bottom", "border-left", "bottom", "box-shadow", "clip-path", "column-count", "cursor", "filter",
  "flex", "flex-basis", "flex-grow", "flex-shrink", "flex-wrap", "font-family", "font-style", "grid-area", "grid-column", "grid-row", "grid-template-columns",
  "grid-template-rows", "inset", "isolation", "left", "line-height", "margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "max-height", "max-width",
  "min-height", "min-width", "mix-blend-mode", "object-fit", "object-position", "order", "outline", "overflow", "overflow-x", "overflow-y", "place-items",
  "pointer-events", "position", "right", "rotate", "scale", "text-align", "text-decoration", "text-overflow", "text-wrap", "top", "transform", "transition",
  "translate", "vertical-align", "visibility", "white-space", "word-break", "z-index"];
