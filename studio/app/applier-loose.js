// A loose element (CONTRACTS.md §15; comments 36, 15): one element of a page, alone in its frame on the canvas, still
// drawn by its page's CSS. The page loads and its scripts start as usual; then the element is moved into a shell: a
// copy of each of its ancestors (the same tag, classes, ground, tone, language and direction) whose boxes are made
// neutral, so the grounds' colours and the container queries of its `.col` still apply at the frame's width. The rest
// of <body> goes, except what draws other things (the icon sprite, scripts, styles). The frame's height follows the
// shell's: postMessage({ type: "sk-loose-size", id, h }) to the studio. Part of the applier (one classic script).

const LOOSE_KEEP = new Set(["script", "style", "link", "template", "noscript"]);
const LOOSE_ATTRS = ["class", "data-ground", "data-tone", "lang", "dir", "data-page"];
const LOOSE_NEUTRAL = "display:block;margin:0;padding:0;border:0;width:auto;height:auto;min-height:0;min-width:0;max-width:none;max-height:none;position:static;inset:auto;transform:none;overflow:visible;grid-template:none;grid-area:auto;flex:none;gap:0;box-shadow:none;";

/** move `el` into a shell of copies of its ancestors; everything else in the body goes. → the shell */
export function looseShell(doc, el) {
  const chain = [];
  for (let p = el.parentElement; p && p !== doc.body && p !== doc.documentElement; p = p.parentElement) chain.unshift(p);
  const shell = doc.createElement("div");
  shell.setAttribute("data-sk-loose-shell", "");
  shell.style.cssText = "display:flow-root;margin:0;padding:0;";
  let at = shell;
  for (const a of chain) {
    const c = doc.createElement(a.localName);
    for (const n of LOOSE_ATTRS) if (a.hasAttribute(n)) c.setAttribute(n, a.getAttribute(n));
    c.style.cssText = LOOSE_NEUTRAL;
    at.appendChild(c); at = c;
  }
  // the icons' sprite and anything else that only holds definitions stays where it is
  const keep = (n) => n.nodeType === 1 && (LOOSE_KEEP.has(n.localName) || n.querySelector?.("symbol, defs") || n.localName === "svg" && !n.getBoundingClientRect().width);
  at.appendChild(el);
  for (const n of [...doc.body.childNodes]) if (!keep(n)) n.remove();
  doc.body.appendChild(shell);
  const st = doc.createElement("style");
  st.setAttribute("data-sk-loose", "");
  st.textContent = "html,body{margin:0!important;padding:0!important;height:auto!important;min-height:0!important;overflow:hidden!important}html{scroll-behavior:auto!important}";
  doc.head.appendChild(st);
  doc.documentElement.setAttribute("data-sk-loose", "");
  return shell;
}

/** the frame's height follows the shell's, told to the studio (the canvas) */
export function looseSize(win, shell, id) {
  let last = -1;
  const say = () => { const h = Math.ceil(shell.getBoundingClientRect().height); if (h !== last) { last = h; try { win.parent.postMessage({ type: "sk-loose-size", id, h }, "*"); } catch {} } };
  new win.ResizeObserver(say).observe(shell);
  say();
}

/** a loose element's object from the studio, then its element alone in the frame; a note when it cannot be found */
export async function looseStart(doc, win, id, route) {
  if (doc.readyState !== "complete") await new Promise((ok) => win.addEventListener("load", ok, { once: true }));
  await new Promise((ok) => win.requestAnimationFrame(() => ok()));      // the page's own scripts have run their first frame
  let o = null;
  try { const r = await win.fetch(`${route}api/canvas/object?id=${encodeURIComponent(id)}`, { cache: "no-store" }); if (r.ok) o = (await r.json()).object; } catch {}
  const src = (o && o.src) || {};
  let el = src.anchor ? find(doc, src.anchor) : null;
  if (!el && src.html) {
    // a copied element whose place is gone, or an asset: its html, put where the page's column would hold it
    const t = doc.createElement("template"); t.innerHTML = String(src.html).trim();
    el = t.content.firstElementChild;
    if (el) (doc.querySelector("main .col, .col, main") || doc.body).appendChild(el);
  }
  if (!el) {
    const p = doc.createElement("p");
    p.textContent = o ? "This element is no longer on its page." : "This loose element is not on the canvas any more.";
    p.style.cssText = "font:13px/1.4 system-ui,sans-serif;color:#888;margin:12px";
    el = p; doc.body.appendChild(p);
  }
  const shell = looseShell(doc, el);
  looseSize(win, shell, id);
  return { el, shell };
}
