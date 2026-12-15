// «Make it real» on the studio's server (CONTRACTS.md §6):
//
//   GET  real/plan?ids=o-1,o-2      what will change, in words and grouped (all of the prototype when ids is empty)
//   POST real/start { ids }         token ops written into the site's files and built (one journal step, undoable);
//                                   the rest becomes a request for Claude and a make-real comment. A refused token
//                                   build stops here: nothing changes, and the build's message is returned. Data ops
//                                   (47) are written into their true sources by the studio (studio/data.mjs); one it
//                                   cannot write goes to Claude with the rest
//   POST real/check { comment }     Claude's code checked in the browser; equal → the ops leave the prototype
//   POST real/withdraw              open requests whose ops left the prototype since say so (and close when empty);
//                                   the page asks after every change of the prototype while a request waits
import { plan, writeTokens, request, check, keptOptions, isToken, withdraw } from "../proto/real.mjs";
import { boardsOf, boardOf } from "../settings.mjs";
import { writeData } from "../data.mjs";
import { format } from "../proto/store.mjs";

export default function real(ctx) {
  const { S } = ctx;
  const store = () => ctx.extra?.store || ctx.store || null;                // a test may give its own
  const comments = () => ctx.extra?.comments || undefined;
  // an option made real is discarded through the drafts' store (studio/drafts.mjs), when the kit has it
  let draftsStore = null;
  import("../drafts.mjs").then((m) => { if (m.draftsStore) draftsStore = m.draftsStore(ctx.cfg); }).catch(() => {});
  const drafts = () => ctx.extra?.drafts || draftsStore || undefined;
  const idsOf = (v) => (Array.isArray(v) ? v : String(v || "").split(",")).map((s) => String(s).trim()).filter((s) => /^[\w.:-]{1,80}$/.test(s));
  const pick = async (ids) => {
    const st = store();
    const ops = st ? (await st.read()).ops || [] : [];
    return ids.length ? ops.filter((o) => ids.includes(o.id)) : ops;
  };
  // a component's instances are looked for on the pages of the board the studio opens first
  const componentPages = () => { const all = boardsOf(S); return boardOf(S, all[S.board] || all.default).pages; };
  const read = (f) => ctx.read(f);
  let busy = Promise.resolve();                                             // one make-real at a time (a double click)
  const one = (fn) => { const p = busy.then(fn, fn); busy = p.catch(() => {}); return p; };

  return {
    "GET real/plan": async (req, res, { q }) => {
      const ids = idsOf(q("ids"));
      const ops = await pick(ids);
      const P = await plan(S, ops, { read, options: keptOptions(S, ids) });
      return ctx.json(res, 200, { ok: true, ...P, empty: !P.items.length });
    },
    "POST real/start": async (req, res, { body }) => one(async () => {
      if (!store()) return ctx.json(res, 503, { ok: false, error: "the prototype's store is not running" });
      const ids = idsOf(body.ids);
      const ops = await pick(ids);
      const options = keptOptions(S, ids);
      if (!ops.length && !options.length) return ctx.json(res, 400, { ok: false, error: ids.length ? `none of ${ids.join(", ")} is in the prototype` : "the prototype is empty" });
      const t0 = Date.now();
      const tokens = await writeTokens(S, ops, { store: store(), commit: ctx.commit, changed: () => ctx.protoChanged?.() });
      if (!tokens.ok) return ctx.json(res, 200, { ok: false, tokens, message: tokens.message, history: ctx.history?.() });
      const data = await writeData(S, ops, { store: store(), commit: ctx.commit, format, changed: () => ctx.protoChanged?.() });
      const rest = ops.filter((o) => !isToken(o) && !data.removed.includes(o.id));
      const made = rest.length || options.length
        ? await request(S, rest, { store: store(), shooter: ctx.shooter, options, componentPages: componentPages(), log: ctx.log, comments: comments() })
        : null;
      ctx.send({ type: "real", tokens: tokens.removed, data: data.removed, request: made?.id || null, comment: made?.comment || null, gen: ctx.gen?.() });
      return ctx.json(res, 200, { ok: true, tokens, data, request: made, ms: Date.now() - t0, history: ctx.history?.() });
    }),
    "POST real/withdraw": async (req, res) => one(async () => {
      const r = await withdraw(S, { store: store(), comments: comments() });
      if (r.changed.length) ctx.send({ type: "comments", withdrawn: r.changed.map((x) => x.comment) });
      return ctx.json(res, 200, { ok: true, ...r });
    }),
    "POST real/check": async (req, res, { body }) => one(async () => {
      const id = String(body.comment || "");
      if (!/^[\w.-]{1,120}$/.test(id) || id.startsWith(".")) return ctx.json(res, 400, { ok: false, error: "name the comment: { comment: \"<id>\" }" });
      const r = await check(S, id, { store: store(), shooter: ctx.shooter, componentPages: componentPages(), comments: comments(), drafts: drafts() });
      if (r.ok) ctx.protoChanged?.();
      ctx.send({ type: "real-check", comment: id, ok: !!r.ok, made: r.ok ? (r.removed?.length || 0) + (r.discarded?.length || 0) : 0, gen: ctx.gen?.() });   // made: for the page's one toast
      return ctx.json(res, r.error ? 400 : 200, r);
    }),
  };
}
