// The tokens page's data (CONTRACTS.md §6):
//
//   GET tokens/info[?proto=0]   the roles (both ends, kind, use), the ladder, the relations, the colours with their
//                               groups, the contrast pairs with each ratio and pass or fail; the prototype's token ops
//                               applied (each value also says what the site's own is), or the site's own with proto=0
//                               `system`: the rest of the system, the adapter's groups (studio/tokens/system.mjs),
//                               each token with its value now and the site's own
//   GET tokens/uses?name=--x    the rules that read the token, with file, line, selector and at-rules; a rule that hands
//                               it to other custom properties (`--g-fg: var(--c-ink)`) lists them in `via`, and the
//                               rules that read that one are listed under `through` (two levels, so a colour reaches
//                               the elements through the grounds' --g-fg and --line)
//
// infoOf(...) is pure (the two files' JSON in, data out), so the same answer can be worked out for any values.
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { rolesOf, ladderOf, rangeOf, relationsOf, problemsOf, cssVarOf } from "../../scale/scale.js";
import { pairsOf } from "../contrast.js";
import { indexCss, usesOf } from "../cssindex.mjs";
import { applyTokenOps, tokenOpsOf } from "../proto/tokens.mjs";
import { systemOf } from "../tokens/system.mjs";

/** the colours of the colours file: the adapter's reader, else every entry of `colors` (group by the name's stem) */
export function coloursOf(json, readColours) {
  if (!json) return [];
  let list;
  if (typeof readColours === "function") { try { list = readColours(json); } catch { list = null; } }
  if (!list) list = Object.entries(json.colors || {}).map(([name, value]) => ({ name, value, css: `--c-${name}`, group: name.replace(/-\d+$/, "") }));
  return list.map((c) => ({ name: c.name, value: c.value, css: c.css || `--c-${c.name}`, group: c.group || "colours", use: c.use || "" }));
}

/**
 * everything the tokens page shows, from the scale's and the colours' JSON. `site` (optional) is the site's own pair
 * of JSON when these are the prototype's: each role and colour then says its site value and whether it moved.
 */
export function infoOf({ scale, colours, site = null, readColours = null, cfg = {} }) {
  const ladder = ladderOf(scale), lad = new Set(ladder), range = rangeOf(scale);
  const siteRoles = site ? new Map(rolesOf(site.scale).map((r) => [r.name, r])) : null;
  const roles = rolesOf(scale).map((r) => {
    const s = siteRoles?.get(r.name);
    return {
      name: r.name, kind: r.kind, group: r.group, css: cssVarOf(r), px: [...r.px], use: r.use || "",
      family: r.family || null, label: !!r.label, per: r.per || null, by: r.by || null,
      off: r.kind !== "size" && lad.size > 1 ? r.px.map((v) => !lad.has(v)) : [false, false],
      ...(site ? { site: s ? [...s.px] : null, moved: !s || s.px[0] !== r.px[0] || s.px[1] !== r.px[1] } : {}),
    };
  });
  const siteCols = site ? new Map(coloursOf(site.colours, readColours).map((c) => [c.name, c.value])) : null;
  const list = coloursOf(colours, readColours).map((c) => ({ ...c, ...(site ? { site: siteCols.get(c.name) ?? null, moved: siteCols.get(c.name) !== c.value } : {}) }));
  const groups = [...new Set(list.map((c) => c.group))];
  const values = Object.fromEntries(list.map((c) => [c.name, c.value]));
  const pairs = colours ? pairsOf(colours, { contrast: cfg?.studio?.contrast, colours: values }) : [];
  const t = scale?.type || {};
  return {
    range, ladder, steps: scale?.ladder?.steps || [],
    roles, relations: relationsOf(scale), problems: problemsOf(scale),
    lineHeight: t.lineHeight || null, tracking: t.tracking || null,
    colours: list, groups, pairs, failing: pairs.filter((p) => !p.ok).length,
  };
}

export default function tokensRoutes(ctx) {
  const { S, cfg, abs, json } = ctx;
  const readOr = (p) => { try { return readFileSync(abs(p), "utf8"); } catch { return null; } };
  // the prototype's ops: from the store when the server has one, else read from its file (the CLI, a test)
  const protoOps = () => {
    if (ctx.store?.tokenOps) { try { return ctx.store.tokenOps(); } catch {} }
    const t = readOr(join(S.prototype, "prototype.json"));
    if (!t) return [];
    try { return JSON.parse(t).ops || []; } catch { return []; }
  };

  // the site's stylesheets and their index, made again when a file is added, removed or changed
  let css = null;
  const styles = () => {
    const files = [];
    const walk = (p) => { if (!existsSync(abs(p))) return; const st = statSync(abs(p)); if (st.isDirectory()) { for (const f of readdirSync(abs(p)).sort()) walk(join(p, f)); } else if (p.endsWith(".css")) files.push([p, st.mtimeMs, st.size]); };
    S.styles.forEach(walk);
    const stamp = JSON.stringify(files);
    if (css?.stamp === stamp) return css;
    const texts = Object.fromEntries(files.map(([p]) => [p, readFileSync(abs(p), "utf8")]));
    return (css = { stamp, texts, index: indexCss(texts) });
  };
  // the properties a use's line declares with this token (`--g-fg: var(--c-ink)` → --g-fg), when they can be read
  const propsOf = (line, name) => {
    const esc = name.replace(/[-]/g, "\\-");
    return [...line.matchAll(new RegExp(`([\\w-]+)\\s*:[^;{}]*?var\\(\\s*${esc}(?![\\w-])`, "g"))].map((m) => m[1]);
  };
  const usesWith = (c, name) => usesOf(c.texts, c.index, name).map((u) => {
    const line = c.texts[u.file].split("\n")[u.line - 1] || "";
    const props = propsOf(line, name), via = props.filter((p) => p.startsWith("--"));
    return { ...u, prop: props[0] || null, props, ...(via.length ? { via } : {}), text: line.trim().slice(0, 200) };
  });

  return {
    "GET tokens/info": (req, res, { q }) => {
      const scaleText = S.scale ? readOr(S.scale) : null;
      if (!scaleText) return json(res, 404, { error: `no scale file (${S.scale || "paths.scale"})` });
      const coloursText = S.colours ? readOr(S.colours) : null;
      const site = { scale: JSON.parse(scaleText), colours: coloursText ? JSON.parse(coloursText) : null };
      const ops = q("proto") === "0" ? [] : tokenOpsOf(protoOps());
      let now = site, error = null, texts = null;
      if (ops.length) {
        const t = applyTokenOps({ scale: scaleText, colours: coloursText }, ops, S);
        if (t.error) error = t.error;
        else { now = { scale: JSON.parse(t.scale), colours: t.colours != null ? JSON.parse(t.colours) : null }; texts = t; }
      }
      const info = infoOf({ scale: now.scale, colours: now.colours, site: ops.length && !error ? site : null, readColours: S.readColours, cfg });
      // the rest of the system: as the prototype has it, each token with the site's own value beside it
      const own = systemOf(S, readOr);
      const sys = texts ? systemOf(S, (f) => (f === S.scale ? texts.scale : f === S.colours ? texts.colours : f in texts.files ? texts.files[f] : readOr(f))) : own;
      const siteValue = new Map(own.groups.flatMap((g) => g.tokens.map((t) => [g.id + " " + t.name, t.value])));
      const system = sys.groups.map((g) => ({ ...g, tokens: g.tokens.map((t) => { const v = siteValue.get(g.id + " " + t.name); return { ...t, site: v ?? null, moved: v != null && v !== t.value }; }) }));
      return json(res, 200, { scaleFile: S.scale, coloursFile: S.colours, proto: { ops: ops.length, error }, ...info, system, systemError: sys.error || null });
    },
    "GET tokens/uses": (req, res, { q }) => {
      const name = q("name") || "";
      if (!/^--[\w-]{1,80}$/.test(name)) return json(res, 400, { error: "name a custom property: --type-h2" });
      const c = styles();
      const uses = usesWith(c, name), through = {};
      const seen = new Set([name]);
      let next = [...new Set(uses.flatMap((u) => u.via || []))];
      for (let depth = 0; depth < 2 && next.length; depth++) {
        const more = [];
        for (const v of next) {
          if (seen.has(v)) continue;
          seen.add(v);
          through[v] = usesWith(c, v);
          more.push(...through[v].flatMap((u) => u.via || []));
        }
        next = [...new Set(more)];
      }
      return json(res, 200, { name, uses, through });
    },
  };
}
