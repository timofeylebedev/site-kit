// The prototype's routes (CONTRACTS.md §4, §6): read it, a page's payload, add and remove ops. Every write goes
// through the store (one undoable step) and is announced to the studio and to every served page.
import { readFileSync } from "node:fs";

/** anchor.js as a classic script's body (its exports dropped), for a page that has no module loader to hand */
export const anchorScript = () => readFileSync(new URL("../anchor.js", import.meta.url), "utf8").replace(/^export\s+(?=(const|function|let)\b)/gm, "");

/** where the headless page opens for a target's page: a page the adapter lists (`{ path }`), or a draft, an option or a
 *  new page that exists (draft:<id> → its page with ?sk-draft=<id>, as shooterSnap and the board's frames open it).
 *  Anything else (an absolute address, a page the site does not have, a draft that is not there) is refused.
 *  getDraft(id) → the draft (drafts.mjs draftsStore().get) or null. */
export function targetPage(S, page, getDraft) {
  const p = String(page ?? "");
  const m = /^draft:([a-z0-9][a-z0-9-]{0,60})$/.exec(p);
  if (m) {
    const d = getDraft ? getDraft(m[1]) : null;
    if (!d) throw new Error(`no draft «${m[1]}»`);
    return { path: d.page || "", query: `sk-draft=${d.id}` };
  }
  if (!(S.pages || []).some((x) => x.path === p)) throw new Error(`no page «${p}» in the site: ${(S.pages || []).map((x) => x.path || "/").join(", ")} (or draft:<id>)`);
  return { path: p, query: "" };
}

export default (ctx) => {
  const { store, json } = ctx;
  let drafts = null;                                                        // studio/drafts.mjs, when a target is on a draft
  const getDraft = async (id) => { drafts ||= (await import("../drafts.mjs")).draftsStore(ctx.cfg); return drafts.get(id); };
  /** targets given by a selector (the CLI, an agent): made into anchors in a headless page of the dev server */
  async function resolveTargets(list) {
    const out = [];
    for (const t of list) {
      if (!t || typeof t !== "object") continue;
      if (t.k || t.p || (t.path && !t.selector)) { out.push(t); continue; }
      if (typeof t.selector !== "string") continue;
      const page = typeof t.page === "string" ? t.page : "";
      const d = page.startsWith("draft:") ? await getDraft(page.slice(6)).catch(() => null) : null;
      const at = targetPage(ctx.S, page, () => d);
      const z = ctx.S.sizes[0] || { w: 1280, h: 800 };
      const found = await ctx.shooter.evaluate(at.path, z.w, z.h, `(() => { ${anchorScript()}; const els = [...document.querySelectorAll(${JSON.stringify(t.selector)})]; return els.slice(0, ${t.all ? 200 : 1}).map((el) => anchorOf(el, ${JSON.stringify(page)})); })()`, { query: at.query });
      if (!found) throw new Error(`could not open ${page || "/"} to find ${t.selector} (${ctx.shooter.why() || ctx.shooter.lastError() || "no browser"})`);
      if (!found.length) throw new Error(`no ${t.selector} on ${page || "/"}`);
      out.push(...found);
    }
    return out;
  }
  return {
    "GET proto": async (req, res) => {
      const p = store.read(), t = await ctx.tokensCss();
      return json(res, 200, { gen: ctx.pgen(), file: store.file, ops: p.ops, tokens: { ok: t.ok !== false, message: t.message || null, css: t.css || "", media: t.media || {} }, history: ctx.history() });
    },
    "GET proto/page": async (req, res, { q }) => json(res, 200, await ctx.payload(q("page") || "")),
    "POST proto/ops": async (req, res, { body }) => {
      let ops = [].concat(body.add || []);
      if (!ops.length) return json(res, 400, { ok: false, message: "no ops" });
      try {
        for (const op of ops) {
          if (op.targets) op.targets = await resolveTargets(op.targets);
          if (op.target && op.target.selector) op.target = (await resolveTargets([op.target]))[0];
          if (op.to?.parent?.selector) op.to.parent = (await resolveTargets([op.to.parent]))[0];
          if (op.to?.before?.selector) op.to.before = (await resolveTargets([op.to.before]))[0];
        }
      } catch (e) { return json(res, 400, { ok: false, message: e.message }); }
      // a token change is checked by the site's own tokens build, on a copy, before it is kept (CONTRACTS.md §5)
      const tokenOps = ops.filter((o) => o.kind === "style" && o.scope === "token");
      if (tokenOps.length && ctx.tokens()) {
        const r = await ctx.tokens().check([...store.tokenOps(), ...tokenOps].map((o) => o.token));
        if (!r.ok) return json(res, 200, { ok: false, refused: true, message: r.message, history: ctx.history() });
      }
      const r = store.add(ops, String(body.label || ops[0].label || "Edit").slice(0, 160), { by: body.by === "claude" ? "claude" : "studio" });
      if (!r.ok) return json(res, 400, r);
      ctx.protoChanged();
      return json(res, 200, { ok: true, ops: r.ops, gen: ctx.pgen(), history: ctx.history() });
    },
    "POST proto/remove": async (req, res, { body }) => {
      const r = store.remove(body.ids || [], body.label);
      if (r.removed.length) ctx.protoChanged();
      return json(res, 200, { ...r, gen: ctx.pgen(), history: ctx.history() });
    },
    "POST proto/clear": async (req, res, { body }) => {
      const r = store.clear(body.label);
      if (r.removed) ctx.protoChanged();
      return json(res, 200, { ...r, gen: ctx.pgen(), history: ctx.history() });
    },
  };
};
