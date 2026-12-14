// The selection (CONTRACTS.md §8): one or more elements of the board, each with its anchor (anchor.js), so the same
// elements are marked in every frame of their page and a change lands on them wherever they move.
//   app.sel = { items: [{ frame, el, anchor, info }], primary, set(items), add(item), toggle(item), clear(), item(frame, el) }
// It emits "selection" with app.selection: the primary item as round 1 had it ({ page, selector, kind, frameId, info,
// el, frame }) and every item in `items`.
import { app, emit, toast } from "./state.js";
import { inspect } from "./inspect.js";
import { anchorOf, sameAnchor, find, describe } from "../kit/anchor.js";

/** the page an element's frame shows (a draft's frame shows its page's anchors: the applier knows) */
export const pageOf = (frame) => { try { const p = frame.win()?.__skProto?.payload().page; if (p != null) return p; } catch {} return frame.page; };

// `info` (inspect.js: tokens, rules, templates) is read when something asks for it: a marquee of thirteen elements
// inspected all of them (0.1–0.3 s each on qq), and only the primary one is shown
function item(frame, el) {
  if (!el || !el.isConnected) return null;
  const page = pageOf(frame);
  let info;
  return {
    frame, el, page, anchor: anchorOf(el, page), about: describe(el),
    get info() {
      if (info === undefined) { try { info = inspect(frame, el); } catch (e) { console.error(e); toast("Could not read that element", { kind: "err", detail: String(e.message) }); info = { selector: "", kind: el.tagName.toLowerCase(), error: String(e.message) }; } }
      return info;
    },
  };
}

const legacy = (it, items) => it ? { page: it.frame.page, selector: it.info.selector, kind: it.info.kind, frameId: it.frame.id, info: it.info, el: it.el, frame: it.frame, anchor: it.anchor, about: it.about, items } : null;

function changed() {
  sel.primary = sel.items[sel.items.length - 1] || null;
  app.selection = legacy(sel.primary, sel.items);
  emit("selection", app.selection);
}

export const sel = {
  items: [], primary: null,
  item,
  has: (anchor) => sel.items.some((i) => sameAnchor(i.anchor, anchor)),
  /** select these (items, or [frame, el] pairs) */
  set(list) { sel.items = list.map((x) => (Array.isArray(x) ? item(...x) : x)).filter(Boolean); changed(); },
  add(it) { if (Array.isArray(it)) it = item(...it); if (!it || sel.has(it.anchor)) return; sel.items.push(it); changed(); },
  toggle(it) { if (Array.isArray(it)) it = item(...it); if (!it) return; const i = sel.items.findIndex((x) => sameAnchor(x.anchor, it.anchor)); if (i >= 0) sel.items.splice(i, 1); else sel.items.push(it); changed(); },
  clear() { if (!sel.items.length && !app.selection) return; sel.items = []; changed(); },
  /** after an edit or a reload: find each element again by its anchor (in its frame, else in any live frame of its page) */
  refresh(board) {
    if (!sel.items.length) return;
    const next = [];
    for (const it of sel.items) {
      const frames = [board.byId(it.frame.id), ...board.live().filter((f) => f.page === it.frame.page)].filter((f) => f && f.state === "live");
      for (const f of frames) { const doc = f.doc(); const el = doc && find(doc, it.anchor); if (el) { const n = item(f, el); if (n) next.push(n); break; } }
    }
    sel.items = next; changed();
  },
};
app.sel = sel;
