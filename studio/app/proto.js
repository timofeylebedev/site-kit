// The prototype on the studio's page (CONTRACTS.md §6, §8): its ops as the server keeps them, an edit applied at once in
// every live frame (each frame's applier, window.__skProto) and then sent to the server, previews while a value is
// scrubbed, and the server's news (an undo, an agent's CLI) followed into the frames.
//   app.proto = { ops, tokens, edit(op | [op], { label }), preview(spec), endPreview(), remove(ids), clear(), load(),
//                 on(fn), applyFrames() }
import { app, api, emit, on, toast } from "./state.js";
import { forPage, newId } from "../kit/proto/ops.js";
import { pageOf } from "./selection.js";

const subs = new Set();
const live = () => (app.board ? app.board.live() : []);
const skOf = (f) => { try { return f.win()?.__skProto || null; } catch { return null; } };

function notify() { for (const fn of subs) { try { fn(proto); } catch (e) { console.error(e); } } emit("proto", proto); }

/** each live frame takes the ops of its page now (its applier diffs the structure ops with what it has applied) */
function applyFrames(frames = live()) {
  for (const f of frames) {
    const sk = skOf(f); if (!sk) continue;
    const page = pageOf(f), was = sk.payload();
    // a draft's frame (its payload names a base page) takes its ops from the drafts part (drafts.js: CONTRACTS.md §8)
    const ops = was.base != null && proto.draftOps ? proto.draftOps(f, sk, page, was) : forPage(proto.ops, page);
    try { sk.apply({ ...was, gen: proto.gen, ops, tokensCss: proto.tokens.css ?? was.tokensCss, tokensMedia: proto.tokens.media ?? was.tokensMedia }); } catch (e) { console.error("studio: applying the prototype in a frame", e); }
  }
}

export const proto = {
  ops: [], gen: 0, tokens: { ok: true, message: null, css: null }, file: "",
  on(fn) { subs.add(fn); return () => subs.delete(fn); },
  async load() {
    const r = await api("proto");
    if (!r || !r.ops) return;
    proto.ops = r.ops; proto.gen = r.gen; proto.file = r.file; proto.tokens = r.tokens || proto.tokens;
    if (r.history) { app.state.history = r.history; emit("history"); }
    applyFrames(); notify();
  },
  /** add ops: shown in every frame at once, then kept by the server; a refusal (the tokens build) takes them back */
  async edit(ops, { label, by } = {}) {
    ops = [].concat(ops).map((o) => ({ ...o, id: o.id || newId(), label: o.label || label }));
    const tokenOps = ops.filter((o) => o.kind === "style" && o.scope === "token");
    proto.ops = [...proto.ops, ...ops];
    if (ops.length > tokenOps.length) applyFrames();
    const t0 = performance.now();
    const res = await api("proto/ops", { add: ops, label: label || ops[0].label, by });
    if (!res.ok) {
      const ids = new Set(ops.map((o) => o.id));
      proto.ops = proto.ops.filter((o) => !ids.has(o.id));
      applyFrames(); notify();
      toast(res.refused ? `The site's tokens build refuses «${label || ops[0].label}»; nothing was kept` : `Not kept: ${label || ops[0].label}`, { kind: "err", detail: res.message || res.error });
      return res;
    }
    if (res.history) { app.state.history = res.history; emit("history"); }
    app.metrics.lastProto = { ms: Math.round(performance.now() - t0), label };
    if (tokenOps.length) await proto.load(); else { proto.gen = res.gen; notify(); }
    return res;
  },
  /** values shown while a value is scrubbed, never kept: { ops: [style ops], vars: { "--x": "12px" } } */
  preview(spec) {
    for (const f of live()) {
      const sk = skOf(f); if (!sk) continue;
      const page = pageOf(f);
      const ops = (spec.ops || []).filter((o) => o.scope !== "element" || (o.targets || []).some((a) => a.page === page));
      try { sk.preview({ ...spec, ops }); } catch (e) { console.error(e); }
    }
    emit("proto-preview", spec);                                       // frames of other views (the components page)
  },
  endPreview() { for (const f of live()) { const sk = skOf(f); if (sk) try { sk.endPreview(); } catch {} } emit("proto-preview", null); },
  async remove(ids, { label } = {}) {
    const res = await api("proto/remove", { ids: [].concat(ids), label });
    if (res.history) { app.state.history = res.history; emit("history"); }
    await proto.load();
    return res;
  },
  async clear({ label = "Throw the prototype away" } = {}) {
    const res = await api("proto/clear", { label });
    if (res.history) { app.state.history = res.history; emit("history"); }
    await proto.load();
    return res;
  },
  applyFrames,
  /** the ops that touch this anchor's element (element and text ops on it, structure ops of it) */
  opsOn(anchor) {
    const same = (a) => a && anchor && a.page === anchor.page && (a.p && anchor.p ? a.p === anchor.p : a.k === anchor.k && (a.n || 0) === (anchor.n || 0) && JSON.stringify(a.items || []) === JSON.stringify(anchor.items || []));
    return proto.ops.filter((o) => (o.targets || []).some(same) || same(o.target));
  },
};
app.proto = proto;

// the server's news: the prototype changed (an undo, a redo, an agent): read it again
on("proto-gen", (g) => { if (g !== proto.gen) proto.load(); });
// a frame that comes alive has its page's payload from the server; it may be older than an edit still on its way
on("frame-live", (f) => applyFrames([f]));
