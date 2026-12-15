// The prototype's ops, shared by the server (proto/store.mjs) and the studio's page (app/proto.js): which pages an op
// belongs to, and what a page's applier needs. Plain ES module, no DOM, no Node.

/** the pages an op belongs to (its anchors' pages); null for component and token ops, which belong to every page */
export function pagesOf(op) {
  if (op.kind === "style" && op.scope !== "element") return null;
  if (op.kind === "data") return null;                                      // a data cell: every page that shows the item
  const out = new Set();
  for (const a of [].concat(op.targets || [], op.target || [], op.to?.parent || [], op.to?.before || [])) if (a && a.page != null) out.add(a.page);
  if (op.page != null) out.add(op.page);
  return [...out];
}

/** the ops a page's applier applies: its element, text and structure ops and every component op, in order (token ops
 *  reach a page as CSS the server builds: CONTRACTS.md §5). base: a draft's page also takes its base page's ops */
export function forPage(ops, page, base = null) {
  return ops.filter((o) => { if (o.kind === "style" && o.scope === "token") return false; const ps = pagesOf(o); return ps === null || ps.includes(page) || (base != null && ps.includes(base)); });
}

/** a new op id, made where the op is made (the page applies it in its frames before the server has answered) */
export const newId = () => "o-" + Date.now().toString(36) + Math.random().toString(16).slice(2, 6);
