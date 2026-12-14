// Drafts, options and new pages on the board (CONTRACTS.md §6, §7): the list, and what Tim does with them there.
// Agents make them with the CLI (studio/commands/drafts.mjs), by files; the server's watcher tells the board
// ({ type: "files" } for design/prototype/drafts/**). Each write here also says { type: "drafts" }.
//
//   GET  api/drafts                      { drafts: [draft.json + files, url, title] }   oldest first
//   POST api/drafts/seen     { id }      looked at: no longer marked new
//   POST api/drafts/keep     { id }      the one to make real (the other options of its page or section: not kept)
//   POST api/drafts/discard  { id }      the folder goes, and the prototype's ops and the comments on its page
import { draftsStore, ID } from "../drafts.mjs";

export default function (ctx) {
  const store = () => draftsStore(ctx.cfg, { by: "studio" });
  const write = (fn) => async (req, res, { body }) => {
    const id = body?.id;
    if (!ID.test(String(id || ""))) return ctx.json(res, 400, { ok: false, error: "a draft's id: lowercase letters, digits and dashes" });
    let r;
    try { r = fn(store(), id); } catch (e) { return ctx.json(res, 404, { ok: false, error: e.message }); }
    if (r.ops) ctx.protoChanged?.();                                        // a discard took ops off the prototype: the pages hear it
    ctx.send({ type: "drafts", id });
    return ctx.json(res, 200, { ok: true, draft: r.id && r.kind ? r : null, ...(r.ops != null ? { ops: r.ops, comments: r.comments } : {}), drafts: store().list() });
  };
  return {
    "GET drafts": (req, res) => ctx.json(res, 200, { drafts: store().list() }),
    "POST drafts/seen": write((s, id) => s.seen(id)),
    "POST drafts/keep": write((s, id) => s.keep(id)),
    "POST drafts/discard": write((s, id) => s.discard(id)),
  };
}
