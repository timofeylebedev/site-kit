// site-kit studio proto [--json]                         the prototype's ops (what is changed, not yet in the code)
// site-kit studio proto remove <o-id> [<o-id> …]         take ops out of the prototype
// site-kit studio proto clear                            throw the whole prototype away
// site-kit studio style <page> '<selector>' 'prop=value' … [--all] [--state hover] [--component] [--label "…"]
// site-kit studio token <role> <px at 320> <px at 1440>  ·  site-kit studio token <colour> <#hex>
// site-kit studio text <page> '<selector>' "<text>"
//
// Changes to the prototype from the command line (CONTRACTS.md §3), for an agent answering a comment or making an
// option: they go through the running dev server (its api/proto/ops), so the studio's undo journal has them and every
// open frame shows them at once; with no dev server running, one is started for the command. A selector is resolved
// to an anchor in the rendered page (the element's source and data item), so the change stays on its element when the
// page is rebuilt or the element moves. `--all`: every element the selector matches; `--state hover` (or a selector
// ending in «:hover», «:focus-visible», «:active»): the change shows only in that state; `--component`: the selector is a
// rule of the site's CSS and the change lands on that rule (every instance). A value that is one of the site's tokens
// is recorded as that token; any other value is allowed and marked off the system.
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { settingsOf, SLUG } from "../settings.mjs";
import { indexCss, locate } from "../cssindex.mjs";
import { rolesOf, cssVarOf, ladderOf } from "../../scale/scale.js";
import { findServer, startVite, studioUrls } from "../cli.mjs";

const USAGE = `site-kit ${SLUG} proto [--json]                     the prototype's ops
site-kit ${SLUG} proto remove <o-id> …              take ops out          site-kit ${SLUG} proto clear   all of it
site-kit ${SLUG} style <page> '<selector>' 'prop=value' … [--all] [--state hover] [--component [--at '@media (--name)']] [--label "…"]
site-kit ${SLUG} token <role> <px at the narrowest> <px at the widest>   ·   site-kit ${SLUG} token <colour> <#hex>
site-kit ${SLUG} text <page> '<selector>' "<text>"
  pages as in the adapter («catalog/», «/» for the home page); quote every prop=value (var(…) has parentheses);
  options: --url <dev server> (else a running one, else one is started), --json`;

function parse(args) {
  const pos = [], opt = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i], m = /^--([a-z]+)(?:=(.*))?$/.exec(a);
    if (!m) { pos.push(a); continue; }
    if (["url", "label", "by"].includes(m[1])) opt[m[1]] = m[2] != null ? m[2] : args[++i];
    else if (m[1] === "state") opt.state = m[2] != null ? m[2] : i + 1 < args.length ? args[++i] : true;   // bare: refused later
    else opt[m[1]] = true;
  }
  return { pos, opt };
}

const pageOf = (S, p) => {
  const bare = String(p ?? "").trim();
  if (/^draft:/.test(bare)) return bare;
  const b = bare.replace(/^\/+|\/+$/g, "");
  const path = b === "" || b === "home" ? "" : b + "/";
  const hit = S.pages.find((x) => x.path === path) || S.pages.find((x) => (x.title || "").toLowerCase() === bare.toLowerCase());
  if (!hit) throw new Error(`no page «${p}»: ${S.pages.map((x) => x.path || "/").join(", ")}`);
  return hit.path;
};

/** the site's tokens: colours by their custom property, roles by theirs, for recording a value as the token it is */
function tokensOf(S) {
  const out = new Map();
  try {
    const data = JSON.parse(readFileSync(join(S.root, S.colours), "utf8"));
    const list = S.readColours ? S.readColours(data) : Object.entries(data.colors || {}).map(([name, value]) => ({ name, value, css: `--c-${name}` }));
    for (const c of list) out.set(c.css, { token: c.name, kind: "colour" });
  } catch {}
  try { for (const r of rolesOf(JSON.parse(readFileSync(join(S.root, S.scale), "utf8")))) out.set(cssVarOf(r), { token: r.name, kind: "role" }); } catch {}
  return out;
}
function propsOf(S, words) {
  const toks = tokensOf(S), props = {};
  for (const w of words) {
    const i = w.indexOf("=");
    if (i < 1) throw new Error(`«${w}» is not prop=value`);
    const prop = w.slice(0, i).trim().toLowerCase(), value = w.slice(i + 1).trim();
    if (!/^-{0,2}[a-z][a-z0-9-]*$/.test(prop)) throw new Error(`«${prop}» is not a CSS property`);
    const vars = [...value.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]);
    const known = vars.map((v) => toks.get(v)).filter(Boolean);
    props[prop] = { value };
    if (known.length === 1 && vars.length === 1 && /^var\(--[\w-]+\)$/.test(value)) props[prop].token = known[0].token;
    else if (!/^(inherit|initial|unset|revert|auto|none|0|normal|transparent|currentcolor)$/i.test(value) && (!vars.length || known.length < vars.length)) props[prop].off = true;
  }
  return props;
}

function cssFiles(S) {
  const out = {};
  const walk = (p) => { const a = join(S.root, p); if (!existsSync(a)) return; if (statSync(a).isDirectory()) { for (const f of readdirSync(a).sort()) walk(join(p, f)); } else if (p.endsWith(".css")) out[p] = readFileSync(a, "utf8"); };
  (S.styles || []).forEach(walk);
  return out;
}

async function server(cfg, opt) {
  let url = typeof opt.url === "string" ? opt.url.replace(/\/?$/, "/") : null, own = null;
  if (!url) url = await findServer(studioUrls(cfg.root), cfg.root);
  if (!url) { own = await startVite(cfg.root); url = own.url; }
  return { url, close: async () => own && own.close() };
}
async function call(srv, S, path, body) {
  const r = await fetch(new URL(S.route + "api/" + path, srv.url), body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ ok: false, message: `the dev server answered ${r.status}` }));
}

const describeOp = (o) => {
  const where = o.targets ? o.targets.map((a) => `${a.page || "/"} ${a.path || a.k || a.p}`).join(", ") : o.target ? `${o.target.page || "/"} ${o.target.path || o.target.k || o.target.p}` : o.rule ? `${o.rule.selector} (${o.rule.file}:${o.rule.line})` : o.token ? `${o.token.name}` : "";
  const what = o.props ? Object.entries(o.props).map(([p, v]) => `${p}: ${v.value}${v.token ? ` [${v.token}]` : ""}${v.off ? " (off the system)" : ""}`).join("; ") : o.token ? (o.token.px ? o.token.px.join(" → ") + "px" : o.token.value) : o.op || (o.text != null ? `«${o.text}»` : "");
  return `${o.id}  ${o.kind}${o.scope ? "/" + o.scope : ""}${o.op ? "/" + o.op : ""}  by ${o.by}  ${o.label || ""}\n      ${where}${what ? " — " + what : ""}`;
};

export async function run(sub, args, cfg) {
  const S = settingsOf(cfg);
  const { pos, opt } = parse(args);
  if (opt.help) { console.log(USAGE); return 0; }
  let srv = null;
  try {
    if (sub === "proto" && !pos.length) {
      // reading needs no server: the file is the record
      const file = join(S.root, S.prototype, "prototype.json");
      const ops = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).ops || [] : [];
      if (opt.json) { console.log(JSON.stringify(ops, null, 2)); return 0; }
      if (!ops.length) { console.log(`The prototype is empty (${S.prototype}/prototype.json).`); return 0; }
      console.log(`The prototype: ${ops.length} op${ops.length === 1 ? "" : "s"} (${S.prototype}/prototype.json), in the order they apply\n`);
      for (const o of ops) console.log(describeOp(o));
      return 0;
    }
    const label = typeof opt.label === "string" ? opt.label : null, by = typeof opt.by === "string" ? opt.by : "claude";
    let ops;
    if (sub === "proto" && (pos[0] === "remove" || pos[0] === "clear")) {
      srv = await server(cfg, opt);
      const r = pos[0] === "clear" ? await call(srv, S, "proto/clear", { label: label || "Throw the prototype away" }) : await call(srv, S, "proto/remove", { ids: pos.slice(1), label });
      console.log(opt.json ? JSON.stringify(r) : pos[0] === "clear" ? `Removed ${r.removed || 0} ops.` : `Removed: ${(r.removed || []).map((o) => (o.id ? `${o.id} (${o.label || o.kind})` : o)).join(", ") || "none"}${r.missing?.length ? ` · not found: ${r.missing.join(", ")}` : ""}`);
      return 0;
    }
    if (sub === "style") {
      const [page, selector, ...words] = pos;
      if (page == null || !selector || !words.length) { console.error(USAGE); return 2; }
      const props = propsOf(S, words);
      if (opt.component && opt.state != null) { console.error(`${SLUG} style: --state is for an element; for a component, name its rule in that state (--component '${selector}:${typeof opt.state === "string" ? opt.state.replace(/^:/, "") : "hover"}')`); return 2; }
      if (opt.component) {
        // the rule as written: outside any at-rule, or inside the ones `--at` names («@media (--mouse)»); a selector
        // written only inside one at-rule is taken there
        const at = [].concat(opt.at || []).filter(Boolean), same = (x, y) => x.replace(/\s+/g, " ").trim() === y.replace(/\s+/g, " ").trim();
        const hits = locate(indexCss(cssFiles(S)), selector, at);
        const hit = hits.find((h) => h.at.length === at.length && h.at.every((c, i) => same(c, at[i]))) || (!at.length && hits.length && hits.every((h) => JSON.stringify(h.at) === JSON.stringify(hits[0].at)) ? hits[0] : null);
        if (!hit || !hit.file) { console.error(`${SLUG} style: no rule «${selector}»${at.length ? ` in ${at.join(" › ")}` : ""} in the site's CSS (${(S.styles || []).join(", ")})${hits.length ? `; found in: ${hits.map((h) => `${h.file}:${h.line}${h.at.length ? " " + h.at.join(" › ") : ""}`).join(", ")} (name one with --at)` : ""}`); return 1; }
        ops = [{ kind: "style", scope: "component", rule: { selector: hit.selector, file: hit.file, line: hit.line, at: hit.at }, props, label: label || `${selector}: ${Object.keys(props).join(", ")} (component)` }];
      } else {
        // --state hover: the change shows only in that state (and while a frame holds it, CONTRACTS.md §18)
        const STATES = ["hover", "focus", "focus-visible", "focus-within", "active", "checked", "disabled"];   // the applier's
        if (opt.state === true) { console.error(`${SLUG} style: --state needs one of: ${STATES.join(", ")}`); return 2; }
        let state = typeof opt.state === "string" ? opt.state.replace(/^:/, "") : null, sel = selector;
        const tail = new RegExp(`:(${STATES.join("|")})$`).exec(sel);
        if (tail && state && state !== tail[1]) { console.error(`${SLUG} style: «${selector}» ends in :${tail[1]} but --state says ${state}: say one`); return 2; }
        if (tail) { state = tail[1]; sel = sel.slice(0, tail.index); }
        if (state != null && !STATES.includes(state)) { console.error(`${SLUG} style: no state «${state}»: one of ${STATES.join(", ")}`); return 2; }
        ops = [{ kind: "style", scope: "element", targets: [{ page: pageOf(S, page), selector: sel, all: !!opt.all }], props, ...(state ? { state } : {}), label: label || `${sel}${state ? ":" + state : ""}: ${Object.entries(props).map(([p, v]) => `${p} → ${v.token || v.value}`).join(", ")}` }];
      }
    } else if (sub === "token") {
      const [name, a, b] = pos;
      if (!name || a == null) { console.error(USAGE); return 2; }
      if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(a)) ops = [{ kind: "style", scope: "token", token: { kind: "colour", name, value: a.toLowerCase() }, label: label || `${name} → ${a.toLowerCase()}` }];
      else {
        const px = [parseFloat(a), parseFloat(b ?? a)];
        if (!px.every(Number.isFinite)) { console.error(`${SLUG} token: a role takes two sizes in px (at the narrowest and the widest screen), a colour one #hex`); return 2; }
        const ladder = (() => { try { return ladderOf(JSON.parse(readFileSync(join(S.root, S.scale), "utf8"))); } catch { return []; } })();
        const offs = px.filter((x) => ladder.length && !ladder.includes(x));
        ops = [{ kind: "style", scope: "token", token: { kind: "role", name, px }, label: label || `${name}: ${px.join(" → ")}px${offs.length ? " (off the ladder)" : ""}` }];
      }
    } else if (sub === "text") {
      const [page, selector, text] = pos;
      if (page == null || !selector || text == null) { console.error(USAGE); return 2; }
      ops = [{ kind: "text", target: { page: pageOf(S, page), selector }, text, label: label || `${selector}: text → «${text.slice(0, 40)}»` }];
    } else { console.error(USAGE); return 2; }
    srv = await server(cfg, opt);
    const t0 = Date.now();
    const r = await call(srv, S, "proto/ops", { add: ops, label: ops[0].label, by });
    if (opt.json) { console.log(JSON.stringify(r, null, 2)); return r.ok ? 0 : 1; }
    if (!r.ok) {
      console.error(r.refused ? `${SLUG} ${sub}: the site's tokens build refuses it; nothing was kept:\n${r.message}` : `${SLUG} ${sub}: ${r.message || r.error || "not kept"}`);
      return 1;
    }
    for (const o of r.ops || []) console.log(`kept ${describeOp(o)}`);
    console.log(`(${Date.now() - t0} ms; the studio and every open page show it now; undo it in the studio with ⌘Z or \`${SLUG} proto remove ${(r.ops || []).map((o) => o.id).join(" ")}\`)`);
    return 0;
  } catch (e) {
    console.error(`${SLUG} ${sub}: ${e.message}`);
    return 2;
  } finally {
    if (srv) await srv.close();
  }
}
