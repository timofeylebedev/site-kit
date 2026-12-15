// The comments' routes (CONTRACTS.md §6, §7): the page reads and writes comments here; the CLI writes the same files
// directly (studio/commands/comments.mjs), and the server's watcher tells the page about those.
//
//   GET  api/comments[?open=1][&claude=1][&page=<path>][&id=<id>]   { comments (each with `place`, the element in
//                              words), broken, dir } (or { comment } for an id)
//   POST api/comments          { page, anchor, point, frame, where?, context?, text, by, forClaude, kind, ops }        a new comment
//                              { request: true, selection, board, note, page?, anchor?, point?, frame? }
//                                «Send to Claude»: the request folder, as api/request writes it, and a comment for
//                                Claude whose first entry is the note and whose `request` is that folder; with
//                                `command`, the one that fixes the browser when no picture could be taken
//   POST api/comments/reply    { id, text, by, ops }
//   POST api/comments/status   { id, status: "open" | "resolved" | "done" }
//   POST api/comments/update   { id, forClaude?, anchor?, point?, where? }      for Claude or not; a better anchor for the element
//
// After every write the page hears { type: "comments", id } on api/events (the watcher's { type: "files" } for the
// same file follows it: both mean «read the comments again»).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { commentsStore, CommentError, pageOf, cleanAnchor, placeOf } from "../comments.mjs";
import { writeRequest } from "../request.mjs";
import { indexCss, usesOf } from "../cssindex.mjs";

export default function comments(ctx) {
  const { S, json } = ctx;
  const store = commentsStore(S);
  let queue = Promise.resolve();
  // one write at a time: two answers to one comment never read the same thread
  const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };
  const fail = (res, e) => {
    if (e instanceof CommentError) return json(res, e.code, { ok: false, error: e.message });
    throw e;
  };
  const done = (res, c, extra = {}) => { ctx.send({ type: "comments", id: c.id }); return json(res, 200, { ok: true, comment: c, ...extra }); };

  // the site's stylesheets, read fresh for each request: «Send to Claude» lists every rule that reads each token
  const styles = () => {
    const out = {};
    const walk = (p) => {
      const a = ctx.abs(p);
      if (!existsSync(a)) return;
      if (statSync(a).isDirectory()) { for (const f of readdirSync(a).sort()) walk(join(p, f)); }
      else if (p.endsWith(".css")) out[p] = readFileSync(a, "utf8");
    };
    S.styles.forEach(walk);
    return out;
  };

  /** the selection of round 1's «Send to Claude» → the least anchor that names it (the page resolves better ones) */
  const anchorOfSelection = (sel) => sel && (sel.selector || sel.tag) ? {
    page: sel.page ?? "", k: null, path: sel.selector || null, tag: sel.tag || null,
    classes: Array.isArray(sel.classes) ? sel.classes : [], text: typeof sel.text === "string" ? sel.text.slice(0, 200) : null,
  } : null;

  return {
    "GET comments": async (req, res, { q }) => {
      try {
        if (q("id")) {
          const c = store.get(q("id"));
          return c ? json(res, 200, { comment: c }) : json(res, 404, { error: `no comment ${q("id")}` });
        }
        const { comments: all, broken } = store.scan();
        const open = q("open") === "1" || q("open") === "true", claude = q("claude") === "1" || q("claude") === "true";
        const page = q("page");
        const list = all.filter((c) => (!open || c.status === "open") && (!claude || c.forClaude) && (page == null || c.page === page));
        // `place`: the element in words, for the list (not stored: the anchor is the truth)
        return json(res, 200, { comments: list.map((c) => ({ ...c, place: placeOf(c) })), broken, dir: store.rel });
      } catch (e) { return fail(res, e); }
    },

    "POST comments": async (req, res, { body }) => {
      try {
        if (body.request !== true) return await serial(() => done(res, store.create({ ...body, request: undefined })));
        const sel = body.selection || null;
        const page = body.page ?? sel?.page ?? "";
        const anchor = body.anchor || anchorOfSelection(sel);
        // what the comment needs is checked before the pictures are taken, so a wrong page costs nothing
        cleanAnchor(anchor, pageOf(S, page));
        const files = styles(), index = indexCss(files);
        let scale = null; try { scale = JSON.parse(ctx.read(S.scale)); } catch {}
        const r = await writeRequest(ctx.cfg, S, ctx.shooter, body, { scale, column: S.column, uses: (name) => usesOf(files, index, name) });
        if (!r.ok) return json(res, 400, r);
        return await serial(() => done(res, store.create({
          page, anchor, point: body.point, frame: body.frame || sel?.frame || null, where: body.where, context: body.context,
          text: body.note, by: body.by, forClaude: true, kind: body.kind, ops: body.ops, request: r.dir,
        }), { request: r, command: ctx.shooter?.problem?.()?.command || null }));   // what makes the pictures work again
      } catch (e) { return fail(res, e); }
    },

    "POST comments/reply": async (req, res, { body }) => {
      try { return await serial(() => done(res, store.reply(body.id, { by: body.by, text: body.text, ops: body.ops }))); }
      catch (e) { return fail(res, e); }
    },

    "POST comments/update": async (req, res, { body }) => {
      try { return await serial(() => done(res, store.update(body.id, { forClaude: body.forClaude, anchor: body.anchor, point: body.point, where: body.where }))); }
      catch (e) { return fail(res, e); }
    },

    "POST comments/status": async (req, res, { body }) => {
      try { return await serial(() => done(res, store.status(body.id, body.status))); }
      catch (e) { return fail(res, e); }
    },
  };
}
