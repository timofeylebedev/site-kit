// «Make it real» on the studio's page (CONTRACTS.md §6, §8): the prototype pill's menu, the dialog that shows what will
// change before anything does, its progress, and «Check now» (in the dialog, the menu and a make-real comment's thread).
//
//   the pill (#proto-btn, "proto-menu"): the changes (label, by Tim or Claude, × to take one off), the kept options,
//     the requests waiting for Claude, «Make it real…», «Throw the prototype away» (confirmed; one undo step)
//   the dialog: GET real/plan, grouped; every item a checkbox (unchecked ones stay in the prototype); «Make it real»
//     posts real/start twice when both kinds are picked: the token ops first (written by the studio, so a refused build
//     stops before a request is made), then the rest (the request, its pictures, the make-real comment): the steps
//     are real, not a spinner
//   «Check now»: POST real/check { comment }; the server's real-check event says how many changes left the prototype,
//     and that event alone makes the «Made real: N changes» toast (a check run from the CLI shows it too)
//
// It registers itself when main.js imports it; app.real = { menu, open, check, close } for tests and other parts.
import { app, api, on, emit, toast, esc } from "./state.js";
import { shell } from "./shell.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const byName = (by) => (/^claude$/i.test(by || "") ? "Claude" : by && !/^(studio|tim)$/i.test(by) ? by : "Tim");

let menu = null;              // { el, btn, confirm } while the pill's menu is open
let dlg = null;               // the dialog while open: { el, stage, plan, choice: Map, notes: Map, steps, comment, … }
let kept = [];                // kept options (drafts with kept: true)
let waiting = [];             // open make-real comments: requests Claude has not finished, or the check has not passed
const checking = new Set();   // comment ids being checked from this page
const timers = {};            // debounces: the plan read again, the comments read again

const ops = () => app.proto?.ops || [];
const sentIds = () => new Set(waiting.flatMap((c) => c.ops || []));
const numOf = (id) => { const l = app.comments?.list?.() || []; const i = l.findIndex((c) => c.id === id); return i < 0 ? null : i + 1; };
const commentName = (id) => (numOf(id) ? `comment #${numOf(id)}` : "the comment");

// ── what the server knows: kept options, open make-real comments ──
async function loadKept() {
  const r = await api("drafts").catch(() => null);
  kept = (r?.drafts || []).filter((d) => d.kept);
  fixPill(); if (menu) drawMenu();
}
async function loadWaiting() {
  const r = await api("comments?open=1").catch(() => null);
  waiting = (r?.comments || []).filter((c) => c.kind === "make-real" && c.status === "open");
  if (menu) drawMenu();
  if (dlg?.stage === "plan") drawDialog();
  injectThread();
}

/** the pill counts the kept options too: main.js hides it when the prototype has no ops, and an option alone would
 *  then have no way to be made real. Runs after main.js's own drawing ("proto" is emitted after its listeners). */
function fixPill() {
  const b = $("#proto-btn"); if (!b) return;
  const n = ops().length + kept.length;
  b.hidden = !n;
  $("#proto-n").textContent = `Prototype · ${n}`;
  if (kept.length) b.title = `The prototype: ${plural(ops().length, "change")} and ${plural(kept.length, "kept option")}, not yet in the code`;
}

// ── the pill's menu ──
function openMenu(btn = $("#proto-btn")) {
  if (menu) { closeMenu(); return; }
  const el = document.createElement("div");
  el.className = "menu rmenu"; el.setAttribute("role", "menu"); el.setAttribute("aria-label", "The prototype");
  el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); closeMenu(); btn.focus(); } });
  el.addEventListener("pointerdown", (e) => e.stopPropagation());
  document.body.appendChild(el);
  menu = { el, btn, confirm: false };
  btn.setAttribute("aria-expanded", "true");
  drawMenu();
  loadKept(); loadWaiting();
  setTimeout(() => ($("button", el) || el).focus(), 0);
}
function closeMenu() {
  if (!menu) return;
  menu.el.remove(); menu.btn.setAttribute("aria-expanded", "false"); menu = null;
}
function drawMenu() {
  if (!menu) return;
  const { el, btn } = menu, list = ops(), sent = sentIds();
  const dir = (app.proto?.file || "design/prototype/prototype.json").replace(/\/[^/]*$/, "/");
  el.innerHTML = `<h4>The prototype · ${plural(list.length, "change")}</h4>
    ${list.length ? `<ul class="rops">${list.map((o) => `<li class="rop${sent.has(o.id) ? " is-sent" : ""}">
      <span class="rop__dot by-${byName(o.by) === "Claude" ? "claude" : "tim"}" aria-hidden="true"></span>
      <span class="rop__label" title="${esc(o.id)}">${esc(o.label || o.kind)}</span>
      <span class="rop__by">${sent.has(o.id) ? "sent · " : ""}${esc(byName(o.by))}</span>
      <button type="button" class="rx" data-rm="${esc(o.id)}" aria-label="Take «${esc(o.label || o.id)}» off the prototype" title="Take it off (⌘Z brings it back)">×</button></li>`).join("")}</ul>`
      : `<p class="rmenu__empty">No changes.</p>`}
    ${kept.length ? `<h4>Kept options</h4><ul class="rops">${kept.map((d) => `<li class="rop"><span class="rop__dot by-claude" aria-hidden="true"></span>
      <span class="rop__label">${esc(d.name || d.id)}</span><span class="rop__by">/${esc(d.page || "")} · ${esc(byName(d.by))}</span></li>`).join("")}</ul>` : ""}
    ${waiting.length ? `<h4>Waiting for Claude</h4><ul class="rops">${waiting.map((c) => `<li class="rop rwait">
      <span class="rop__label">${esc(commentName(c.id))} · ${plural((c.ops || []).length, "change")}</span>
      <button type="button" class="rlink" data-open="${esc(c.id)}">Open</button>
      <button type="button" class="rlink" data-check="${esc(c.id)}"${checking.has(c.id) ? " disabled" : ""}>${checking.has(c.id) ? "Checking…" : "Check now"}</button></li>`).join("")}</ul>` : ""}
    <hr>
    <button type="button" role="menuitem" data-act="real"${list.length || kept.length ? "" : " disabled"}>Make it real…</button>
    ${menu.confirm ? `<div class="rconfirm" role="group" aria-label="Throw the prototype away?">
        <span>Throw away ${plural(list.length, "change")}?</span>
        <button type="button" class="rbtn danger" data-act="throw-yes">Throw away</button><button type="button" class="rbtn" data-act="throw-no">Keep</button></div>`
      : `<button type="button" role="menuitem" data-act="throw"${list.length ? "" : " disabled"}>Throw the prototype away</button>`}
    <p class="rmenu__note">Kept in <code>${esc(dir)}</code> until it is real · <kbd>⌘Z</kbd> undoes any of this</p>`;
  // under the pill, its right edge on the pill's
  // (a check that empties the prototype hides the pill: the menu stays where it was, never at the window's corner)
  const r = btn.getBoundingClientRect(), w = el.offsetWidth;
  if (!btn.hidden && btn.isConnected && (r.width || r.height)) menu.pos = { top: Math.round(r.bottom + 6), right: r.right };
  if (menu.pos) {
    el.style.top = `${menu.pos.top}px`;
    el.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, menu.pos.right - w)))}px`;
  }
  $$("[data-rm]", el).forEach((b) => (b.onclick = async () => {
    const op = ops().find((o) => o.id === b.dataset.rm);
    b.disabled = true;
    const res = await app.proto.remove([b.dataset.rm], { label: `Take off «${op?.label || b.dataset.rm}»` });
    if (!res?.ok) toast("Not taken off", { kind: "err", detail: res?.error || "" });
  }));
  $$("[data-open]", el).forEach((b) => (b.onclick = () => { closeMenu(); app.comments?.focus(b.dataset.open); }));
  $$("[data-check]", el).forEach((b) => (b.onclick = () => checkInDialog(b.dataset.check)));
  const act = (a, fn) => { const b = $(`[data-act="${a}"]`, el); if (b) b.onclick = fn; };
  act("real", () => { closeMenu(); openDialog(); });
  act("throw", () => { menu.confirm = true; drawMenu(); $('[data-act="throw-no"]', el)?.focus(); });
  act("throw-no", () => { menu.confirm = false; drawMenu(); });
  act("throw-yes", async () => {
    const n = ops().length;
    closeMenu();
    const res = await app.proto.clear();
    if (res?.ok === false) toast("The prototype was not thrown away", { kind: "err", detail: res.error || "" });
    else toast(`Prototype thrown away: ${plural(n, "change")} · ⌘Z brings it back`, { ms: 4000 });
  });
}

// ── the dialog ──
function openDialog({ plan = true } = {}) {
  closeDialog();
  const el = document.createElement("div");
  el.className = "modal rmodal";
  el.innerHTML = `<div class="dialog rdialog" role="dialog" aria-modal="true" aria-labelledby="rd-h" tabindex="-1">
    <header><h2 id="rd-h">Make it real</h2><p class="sub">What will change, before anything does. Nothing is written until you press «Make it real».</p></header>
    <div class="body rbody"><p class="rwait-line"><span class="spin"></span> Reading the prototype and the site's code…</p></div>
    <footer></footer></div>`;
  // the dialog is modal: the studio's keys (Space pans, ⌘Z undoes, E switches the mode) never reach the board behind
  // it. A key inside it goes on to its target and stops there; a key elsewhere (a redraw drops the focus to <body>) is
  // taken here. Esc closes it, but not while «Make it real» runs (its second step and the frames' update would be lost).
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (dlg?.stage !== "run") closeDialog(); return; }
    if (!el.contains(e.target)) { e.preventDefault(); e.stopPropagation(); $(".rdialog", el)?.focus(); }
  };
  const stop = (e) => e.stopPropagation();
  document.addEventListener("keydown", onKey, true);
  el.addEventListener("keydown", stop); el.addEventListener("keyup", stop);
  el.addEventListener("pointerdown", (e) => { e.stopPropagation(); if (e.target === el && dlg?.stage !== "run") closeDialog(); });
  document.body.appendChild(el);
  dlg = { el, onKey, stage: "plan", plan: null, choice: new Map(), notes: new Map(), steps: [], comment: null, result: null };
  setTimeout(() => $(".rdialog", el)?.focus(), 0);
  if (plan) loadPlan();
  if (!waiting.length) loadWaiting();
}
/** «Check now» from the menu: the answer in the dialog, as after «Make it real» (not a toast) */
function checkInDialog(id) {
  closeMenu();
  openDialog({ plan: false });
  dlg.stage = "wait"; dlg.comment = id;
  dlg.steps = [{ key: "wait", state: "wait", ms: null, text: `Checking ${commentName(id)}: Claude's code against the prototype, in the browser` }];
  $("#rd-h", dlg.el).textContent = "Check Claude's code";
  $(".rdialog .sub", dlg.el).textContent = "Each page the changes touch, loaded with and without them: the values must be equal.";
  drawDialog();
  return check(id);
}
function closeDialog() { if (!dlg) return; document.removeEventListener("keydown", dlg.onKey, true); dlg.el.remove(); dlg = null; }
/** after a redraw: the focus back inside the dialog (innerHTML took the focused element away) */
function keepFocus() { if (dlg && !dlg.el.contains(document.activeElement)) $(".rdialog", dlg.el)?.focus(); }

let planTimer = 0;
async function loadPlan() {
  if (!dlg) return;
  const r = await api("real/plan");
  if (!dlg) return;
  if (!r.ok) { $(".rbody", dlg.el).innerHTML = `<p class="rerr">The plan could not be read: ${esc(r.error || "?")}</p>`; return; }
  dlg.plan = r;
  drawDialog();
  notesFor();
}
/** a picked item may need one that is not picked (a style on a duplicate): the plan asked with the picked ids says so */
function notesFor() {
  clearTimeout(planTimer);
  planTimer = setTimeout(async () => {
    if (!dlg?.plan) return;
    const ids = picked().map((i) => i.id);
    if (!ids.length) { dlg.notes = new Map(); drawDialog(); return; }
    const r = await api(`real/plan?ids=${encodeURIComponent(ids.join(","))}`);
    if (!dlg || !r.ok) return;
    dlg.notes = new Map(r.items.map((i) => [i.id, i.notes || []]));
    if (dlg.stage === "plan") drawDialog();
  }, 120);
}
const items = () => dlg?.plan?.items || [];
/** checked: what Tim left ticked; by default every item but those already sent to Claude in a request */
const isOn = (i) => (dlg.choice.has(i.id) ? dlg.choice.get(i.id) : !sentIds().has(i.id) && !i.error);
const picked = () => items().filter(isOn);

function drawDialog() {
  if (!dlg) return;
  const body = $(".rbody", dlg.el), foot = $("footer", dlg.el);
  if (dlg.stage !== "plan") return drawProgress();
  if (!dlg.plan) return;
  const scroll = body.scrollTop;
  const sent = sentIds();
  const P = picked(), studio = P.filter((i) => i.writes === "studio"), claude = P.filter((i) => i.writes !== "studio");
  const tokS = studio.filter((i) => i.group !== "data"), dataS = studio.filter((i) => i.group === "data");
  const tokenFiles = [...new Set(tokS.flatMap((i) => (i.edits || []).map((e) => e.file.split("/").pop())))];
  const dataFiles = [...new Set(dataS.map((i) => String(i.where || "").replace(/ \(.*$/, "").split("/").pop()).filter(Boolean))];
  const studioSays = [
    tokS.length ? `${plural(tokS.length, "token change")}, into ${tokenFiles.map((f) => `<code>${esc(f)}</code>`).join(" and ") || "the tokens' files"} through the site's tokens build` : "",
    dataS.length ? `${plural(dataS.length, "data cell")}, into ${dataFiles.map((f) => `<code>${esc(f)}</code>`).join(" and ") || "the data's sources"} (only those cells)` : "",
  ].filter(Boolean);
  if (!items().length) {
    body.innerHTML = `<p class="rempty">Nothing to make real: the prototype is empty${kept.length ? "" : " and no option is kept"}.</p>`;
    foot.innerHTML = `<button type="button" class="btn" data-act="close">Close</button>`;
    $("[data-act=close]", foot).onclick = closeDialog;
    return;
  }
  body.innerHTML = `<div class="rsplit">
      <p><b class="rk rk--studio">Written now by the studio</b> ${studioSays.length ? `${studioSays.join("; ")}: one step, <kbd>⌘Z</kbd> undoes it.` : "nothing (no token change or data cell is picked)."}</p>
      <p><b class="rk rk--claude">Sent to Claude as a request</b> ${claude.length ? `${plural(claude.length, "change")}: Claude writes the clean code in the site's templates, data and stylesheets; the studio checks it in the browser, and only then do they leave the prototype.` : "nothing."}</p>
      <p class="rsplit__keep">Unticked items stay in the prototype, as they are.</p>
    </div>
    ${dlg.plan.groups.map((g) => `<section class="rgroup" data-group="${esc(g.id)}">
      <h3>${esc(g.title)}${g.about ? ` <span>${esc(g.about)}</span>` : ""}</h3>
      ${g.items.map((i) => {
        const on = isOn(i), notes = [...(dlg.notes.get(i.id) || i.notes || [])];
        const was = waiting.find((c) => (c.ops || []).includes(i.id));
        return `<div class="ritem${on ? "" : " is-off"}${i.error ? " is-err" : ""}" data-id="${esc(i.id)}">
          <input type="checkbox" id="ri-${esc(i.id)}" data-id="${esc(i.id)}"${on ? " checked" : ""}${i.error ? " disabled" : ""}>
          <div class="ritem__body">
            <label for="ri-${esc(i.id)}" class="ritem__title">${esc(i.title)}</label>
            <div class="ritem__meta">${i.where ? `<code>${esc(i.where)}</code>` : ""}${i.moved ? ` <span class="rmoved">moved: ${esc(i.moved)}</span>` : ""}${i.stale ? ` <span class="rstale">its place is not confirmed in today's code</span>` : ""}
              <span class="rby">${i.label && i.label !== i.title ? `«${esc(i.label)}» · ` : ""}by ${esc(byName(i.by))}</span>
              <span class="rwho ${i.writes === "studio" ? "rk--studio" : "rk--claude"}">${i.writes === "studio" ? "the studio writes it" : "Claude writes it"}</span></div>
            ${was ? `<p class="rnote">Already sent to Claude (${esc(commentName(was.id))}): tick it to send it again, or use «Check now» there.</p>` : ""}
            ${(i.edits || []).length ? `<ul class="redits">${i.edits.map((e) => `<li><code>${esc(e.file)}</code> ${esc(e.path)}: ${esc(JSON.stringify(e.from))} → <b>${esc(JSON.stringify(e.to))}</b></li>`).join("")}</ul>` : ""}
            ${i.elements && i.elements.length > 1 ? `<ul class="redits">${i.elements.map((e) => `<li>${esc(e.name || "")}${e.repeat ? `, ${esc(e.repeat)}` : ""}${e.src ? ` <code>${esc(e.src)}</code>` : ""}</li>`).join("")}</ul>` : ""}
            ${i.code ? `<pre class="rcode">${esc(i.code)}</pre>` : ""}
            ${notes.length ? `<ul class="rnotes">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
            ${i.error ? `<p class="rerr">Cannot: ${esc(i.error)}</p>` : ""}
          </div></div>`;
      }).join("")}</section>`).join("")}`;
  body.scrollTop = scroll;
  $$("input[type=checkbox]", body).forEach((c) => (c.onchange = () => { dlg.choice.set(c.dataset.id, c.checked); drawDialog(); notesFor(); $(`#ri-${CSS.escape(c.dataset.id)}`, body)?.focus(); }));
  const n = P.length;
  foot.innerHTML = `<span class="hint">${plural(n, "change")} of ${items().length} picked${sent.size ? ` · ${plural(waiting.length, "request")} waiting for Claude` : ""}</span>
    <button type="button" class="btn" data-act="close">Cancel</button>
    <button type="button" class="btn primary" data-act="go"${n ? "" : " disabled"}>Make it real</button>`;
  $("[data-act=close]", foot).onclick = closeDialog;
  $("[data-act=go]", foot).onclick = start;
  keepFocus();
}

/** the steps: tokens written, the request made with its pictures, waiting for Claude (then the check) */
async function start() {
  const P = picked(); if (!P.length) return;
  const tok = P.filter((i) => i.writes === "studio").map((i) => i.id), rest = P.filter((i) => i.writes !== "studio").map((i) => i.id);
  const nData = P.filter((i) => i.writes === "studio" && i.group === "data").length, nTok = tok.length - nData;
  const what = [nTok ? plural(nTok, "token change") : "", nData ? plural(nData, "data cell") : ""].filter(Boolean).join(" and ");
  const t0 = performance.now();
  dlg.stage = "run"; dlg.t0 = t0;
  dlg.steps = [
    { key: "tokens", state: tok.length ? "run" : "skip", text: tok.length ? `Writing ${what}${nTok ? " through the site's tokens build" : " into their sources"}…` : "No token change or data cell picked" },
    { key: "request", state: rest.length ? "todo" : "skip", text: rest.length ? `The request for Claude: ${plural(rest.length, "change")}, with pictures` : "Nothing for Claude" },
    { key: "wait", state: "todo", text: rest.length ? "Waiting for Claude" : "Done" },
  ];
  drawDialog();
  const step = (k) => dlg?.steps.find((s) => s.key === k);
  const fail = (k, text, detail) => { const s = step(k); if (!s) return; s.state = "err"; s.text = text; s.detail = detail || ""; dlg.stage = "error"; drawDialog(); };
  if (tok.length) {
    const r = await api("real/start", { ids: tok });
    if (!dlg) return;
    if (!r.ok) return fail("tokens", nTok ? "The site's tokens build refused the token changes: nothing was written, nothing was sent" : "The data cells were not written: nothing was sent", r.message || r.error);
    if (nTok) await tokensWritten(r);
    const files = [...new Set([...(r.tokens?.written || []), ...(r.data?.written || [])].map((w) => w.file))];
    const nVal = (r.tokens?.written?.length || 0), nCell = (r.data?.written?.length || 0);
    const said = [nVal ? plural(nVal, "token value") : "", nCell ? plural(nCell, "data cell") : ""].filter(Boolean).join(" and ") || "nothing";
    const into = files.map((f) => f.split("/").pop()).join(" and ");
    Object.assign(step("tokens"), { state: "done", ms: performance.now() - t0, text: nCell ? `Written by the studio: ${said} in ${into || "the site's files"}` : `Tokens written by the studio: ${plural(nVal, "value")} in ${into || "the tokens' files"}` });
    // a cell the studio could not write after all stays in the prototype: say so (it can go to Claude next time)
    if (r.data?.refused?.length) Object.assign(step("tokens"), { detail: r.data.refused.map((x) => `${x.id}: ${x.reason}`).join("\n") });
    if (!rest.length) {
      Object.assign(step("wait"), { state: "done", text: `Made real: ${what}` });
      dlg.stage = "done"; drawDialog();
      toast(`Made real: ${plural(tok.length, "change")} (${nTok && nData ? "tokens and data" : nData ? "data" : "tokens"}, written by the studio)`);
      return;
    }
  }
  Object.assign(step("request"), { state: "run", text: `Making the request for Claude: ${plural(rest.length, "change")}, and pictures of them at the site's screens…` });
  drawDialog();
  const t1 = performance.now();
  const r = await api("real/start", { ids: rest });
  if (!dlg) return;
  if (!r.ok || !r.request?.ok) return fail("request", "The request was not made: the changes stay in the prototype", r.message || r.error || r.request?.why);
  if (r.history) { app.state.history = r.history; }
  const q = r.request;
  Object.assign(step("request"), { state: "done", ms: performance.now() - t1, text: `Request made: <code>${esc(q.dir)}/</code> · ${plural(q.pictures || 0, "picture")}${q.expect ? "" : ` · ${q.options?.length && !(q.ops || []).length ? "the option is compared at the check" : `not measured (${esc(q.why || "no browser")})`}`}`, html: true });
  dlg.comment = q.comment;
  const ms = Math.round(performance.now() - t0);
  app.metrics.makeReal = { toWaiting: ms, tokens: tok.length, rest: rest.length, request: q.dir };
  Object.assign(step("wait"), { state: "wait", ms, text: "Waiting for Claude" });
  dlg.stage = "wait";
  await Promise.all([app.comments?.load?.(), loadWaiting()]);
  drawDialog();
}

/** after the studio wrote the tokens: the page's scale, colours and history follow, and the frames take the built
 *  values (the server keeps Vite's stylesheet update from the studio's frames when only values changed) */
async function tokensWritten(r) {
  const s = await api("state");
  if (s?.scale) { Object.assign(app.state, { scale: s.scale, colours: s.colours, history: s.history }); }
  else if (r.history) app.state.history = r.history;
  // «external»: the files changed under the dock's chart (its prototype key may have moved before the state came)
  for (const ev of ["external", "scale", "colours", "history"]) emitSafe(ev);
  const decls = (r.tokens?.patches || []).flatMap((p) => p.decls || []);
  for (const f of app.board?.live?.() || []) if (r.tokens?.hmr || !decls.length || !patchFrame(f, decls)) reloadSheets(f);
}
const emitSafe = (ev) => { try { emit(ev); } catch (e) { console.error(e); } };

/** set built declarations in a frame's stylesheets (the dock's way): false when a rule is not there */
function patchFrame(f, decls) {
  const doc = f.doc?.(); if (!doc) return false;
  const norm = (x) => String(x).replace(/\s+/g, " ").trim();
  const want = decls.map((d) => ({ ...d, sel: norm(d.selector), at: (d.at || []).map(norm), hit: false }));
  const walk = (rules, at) => {
    for (const r of rules) {
      if (r.selectorText != null && r.style) {
        const sel = norm(r.selectorText);
        for (const d of want) if (d.sel === sel && d.at.length === at.length && d.at.every((x, i) => x === at[i]) && r.style.getPropertyValue(d.prop) !== "") { r.style.setProperty(d.prop, d.value); d.hit = true; }
      }
      if (r.cssRules && r.selectorText == null) {
        const head = r.conditionText != null ? `@${r.constructor.name.replace(/^CSS|Rule$/g, "").toLowerCase()} ${r.conditionText}` : r.media ? `@media ${r.media.mediaText}` : null;
        walk(r.cssRules, head ? [...at, norm(head)] : at);
      }
    }
  };
  for (const sh of doc.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } walk(rules, []); }
  return want.every((d) => d.hit);
}
function reloadSheets(f) {
  const doc = f.doc?.(); if (!doc) return;
  for (const l of doc.querySelectorAll('link[rel="stylesheet"]')) {
    const u = new URL(l.href, doc.baseURI); if (u.origin !== location.origin) continue;
    u.searchParams.set("t", Date.now());
    const n = l.cloneNode(); n.href = u.href; n.addEventListener("load", () => l.remove()); n.addEventListener("error", () => l.remove()); l.after(n);
  }
}

function drawProgress() {
  const body = $(".rbody", dlg.el), foot = $("footer", dlg.el);
  const icon = { run: `<span class="spin"></span>`, done: "✓", err: "●", wait: "…", todo: "", skip: "–" };
  body.innerHTML = `<ol class="rsteps">${dlg.steps.map((s) => `<li class="rstep is-${s.state}" data-step="${s.key}"${s.ms != null ? ` data-ms="${Math.round(s.ms)}"` : ""}>
      <span class="rstep__ic" aria-hidden="true">${icon[s.state] || ""}</span>
      <div><span class="rstep__text">${s.html ? s.text : esc(s.text)}</span>${s.ms != null && s.state !== "wait" ? ` <span class="rstep__ms">${secs(s.ms)}</span>` : ""}
      ${s.key === "wait" && s.state === "wait" && s.ms != null ? `<p class="rstep__sub">Claude finds it as a comment for Claude: <button type="button" class="rlink" data-act="comment">open ${esc(commentName(dlg.comment))}</button>. When Claude has written the code, «Check now» compares it with the prototype in the browser. ${secs(s.ms)} from «Make it real».</p>` : ""}
      ${s.detail ? `<pre class="rdetail">${esc(s.detail)}</pre>` : ""}</div></li>`).join("")}</ol>
    ${dlg.result ? `<div class="rresult ${dlg.result.ok ? "is-ok" : "is-no"}">${dlg.result.ok ? `<b>Made real: ${plural(dlg.result.made, "change")}.</b> They left the prototype; the code shows them.` : `<b>Not yet.</b>`}${dlg.result.text ? `<pre class="rdetail">${esc(dlg.result.text)}</pre>` : ""}</div>` : ""}`;
  const busy = dlg.comment && checking.has(dlg.comment);
  foot.innerHTML = `<span class="hint">${dlg.stage === "wait" ? "You can close this: «Check now» is in the comment's thread and the prototype's menu too" : dlg.stage === "error" ? "Nothing more was done" : ""}</span>
    <button type="button" class="btn" data-act="close"${dlg.stage === "run" ? " disabled" : ""}>${dlg.stage === "done" ? "Done" : "Close"}</button>
    ${dlg.stage === "wait" ? `<button type="button" class="btn primary" data-act="check"${busy ? " disabled" : ""}>${busy ? `<span class="spin"></span> Checking…` : "Check now"}</button>` : ""}`;
  $("[data-act=close]", foot).onclick = closeDialog;
  const c = $("[data-act=check]", foot); if (c) c.onclick = () => check(dlg.comment);
  const o = $("[data-act=comment]", body); if (o) o.onclick = () => { const id = dlg.comment; closeDialog(); app.comments?.focus(id); };
  keepFocus();
}

// ── «Check now» ──
async function check(id) {
  if (!id || checking.has(id)) return null;
  checking.add(id);
  if (dlg && dlg.comment === id) dlg.result = null;                      // the last answer goes while the next is asked
  redrawChecks();
  const r = await api("real/check", { comment: id });
  checking.delete(id);
  const inDialog = dlg && dlg.comment === id;
  if (r.error && !inDialog) toast("The check did not run", { kind: "err", detail: r.error });
  else if (!r.ok && !r.error && !inDialog) toast(`Not yet: ${plural((r.diffs || []).length || 1, "difference")} from the prototype · the thread says which`, { kind: "err", detail: r.text || "" });
  if (dlg && dlg.comment === id) {
    if (r.ok) { dlg.result = { ok: true, made: (r.removed || []).length + (r.discarded || []).length, text: "" }; dlg.stage = "done"; Object.assign(dlg.steps.find((s) => s.key === "wait") || {}, { state: "done", text: `Checked: Claude's code shows what the prototype showed${r.ms ? ` (${secs(r.ms)})` : ""}` }); }
    else { dlg.result = { ok: false, text: r.error || r.text || "" }; const w = dlg.steps.find((s) => s.key === "wait"); if (w && r.error) Object.assign(w, { state: "err", text: "The check did not run" }); }
  }
  redrawChecks();
  loadWaiting();
  return r;
}
function redrawChecks() { if (menu) drawMenu(); if (dlg && dlg.stage !== "plan") drawDialog(); injectThread(); }

// ── «Check now» in a make-real comment's thread (comments.js draws the thread; this adds a row to it) ──
/** the comment of the open thread: its id (comments.js sets data-id); else its number in the head, its place in
 *  app.comments.list() */
function threadComment(el) {
  const list = app.comments?.list?.() || [];
  if (el.dataset.id) return list.find((c) => c.id === el.dataset.id) || null;
  const n = parseInt($(".cpop__head .cnum", el)?.textContent || "", 10);
  return list[n - 1] || null;
}
function injectThread() {
  const el = $(".cthread"); if (!el) return;
  const c = threadComment(el);
  const row = $(".rcheck", el);
  if (!c || c.kind !== "make-real" || c.status !== "open") { row?.remove(); return; }
  const busy = checking.has(c.id);
  const html = `<span>Claude writes the code; the studio compares it with the prototype in the browser.</span><button type="button" class="cbtn primary" data-real-check="${esc(c.id)}"${busy ? " disabled" : ""}>${busy ? "Checking…" : "Check now"}</button>`;
  if (row && row.dataset.html === html) return;
  const r = row || document.createElement("div");
  r.className = "rcheck"; r.dataset.html = html; r.innerHTML = html;
  if (!row) { const at = $(".cpop__status", el) || $(".cpop__head", el); at.after(r); }
  $("button", r).onclick = () => check(c.id);
}
let threadObs = null;
function watchThreads() {
  // the thread is a child of <body>, redrawn by innerHTML: watch the body for it, and the thread for its redraws
  new MutationObserver(() => {
    const el = $(".cthread");
    if (el && threadObs?.el !== el) {
      threadObs?.mo.disconnect();
      const mo = new MutationObserver(() => injectThread());
      mo.observe(el, { childList: true });
      threadObs = { el, mo };
    }
    if (el) injectThread();
  }).observe(document.body, { childList: true });
}

// ── start: registered when main.js imports this file ──
shell.sheet("real.css");
on("proto-menu", (btn) => openMenu(btn));
// an op taken off the prototype (×, thrown away, a draft discarded, ⌘Z of its edit) may be in a request waiting for
// Claude: the server withdraws it there (routes/real.mjs real/withdraw), so no request outlives what it asks for
let opIds = null;
function watchGone() {
  const now = new Set((app.proto?.ops || []).map((o) => o.id));
  const gone = opIds && [...opIds].some((id) => !now.has(id));
  opIds = now;
  if (!gone) return;
  clearTimeout(timers.withdraw);
  timers.withdraw = setTimeout(async () => {
    const r = await api("real/withdraw", {}).catch(() => null);
    for (const x of r?.changed || []) toast(x.closed ? `${commentName(x.comment)} closed: nothing left in it to make real` : `Taken out of ${commentName(x.comment)}: ${plural(x.withdrawn.length, "change")}`, { ms: 5000 });
    if (r?.changed?.length) loadWaiting();
  }, 250);
}
on("proto", () => {
  watchGone();
  fixPill();
  if (menu) drawMenu();
  if (dlg?.stage === "plan") { clearTimeout(timers.plan); timers.plan = setTimeout(loadPlan, 150); }   // live: an op added or taken off meanwhile
});
on("server", (ev) => {
  if (ev.type === "real") loadWaiting();
  if (ev.type === "real-check") {
    if (ev.ok) { toast(`Made real: ${plural(ev.made || 0, "change")}`, { ms: 5000 }); loadKept(); }   // an option made real is discarded
    if (ev.ok && dlg && dlg.comment === ev.comment && dlg.stage === "wait") { dlg.result = { ok: true, made: ev.made || 0, text: "" }; dlg.stage = "done"; Object.assign(dlg.steps.find((s) => s.key === "wait") || {}, { state: "done", text: "Checked: Claude's code shows what the prototype showed" }); drawDialog(); }
    loadWaiting();
  }
  if (ev.type === "comments") { clearTimeout(timers.comments); timers.comments = setTimeout(loadWaiting, 120); }
  if (ev.type === "drafts" || (ev.type === "files" && /\/drafts\//.test(ev.file || ""))) loadKept();
});
on("ready", () => {
  // a click outside the menu puts it away (the pill itself toggles it)
  addEventListener("pointerdown", (e) => { if (menu && !menu.el.contains(e.target) && !menu.btn.contains(e.target)) closeMenu(); }, true);
  watchThreads();
  loadKept(); loadWaiting();
});
app.real = { menu: openMenu, open: openDialog, check, close: () => { closeMenu(); closeDialog(); }, state: () => ({ menu: !!menu, stage: dlg?.stage || null, comment: dlg?.comment || null, kept: kept.length, waiting: waiting.map((c) => c.id) }) };
