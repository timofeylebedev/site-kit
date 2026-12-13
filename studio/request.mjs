// «Send to Claude»: a request an agent can pick up. One folder per request in the site (studio.requests, default
// design/requests/<id>/):
//   request.json   { id, created, status: "open", note, selection: { page, selector, classes, tokens, rules, template,
//                    frame }, board: { pages, sizes }, scale: { file }, shots: [{ page, w, h, file | missing }] }
//   request.md     the same in words, for a person or an agent reading it first
//   shots/<page>--<w>x<h>.png   the selected element in every frame of the board
// What an agent does with it: studio/README.md, «For an agent: picking up requests».
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const slugOf = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9а-яё]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "request";
const pageSlug = (p) => (p || "home").replace(/\/$/, "").replace(/\//g, "-") || "home";
const pad = (n) => String(n).padStart(2, "0");

export async function writeRequest(cfg, S, shooter, body, { scale } = {}) {
  const note = String(body.note || "").trim();
  if (!note) return { ok: false, error: "a request needs a note" };
  const sel = body.selection || null;
  const now = new Date();
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const translit = note.replace(/[а-яё]/gi, "");                          // ids stay ASCII; a Russian note gives its date only
  const id = `${stamp}-${slugOf(translit) === "request" || !translit.trim() ? "request" : slugOf(translit)}`;
  const dir = resolve(cfg.root, S.requests, id);
  mkdirSync(join(dir, "shots"), { recursive: true });
  const pages = (body.board?.pages || []).filter((p) => S.pages.some((x) => x.path === p));
  const sizes = body.board?.sizes === "all" || !body.board?.sizes ? S.sizes : body.board.sizes;
  const shots = [];
  const t0 = Date.now();
  const jobs = [];
  for (const page of pages.length ? pages : [sel?.page ?? ""]) for (const z of sizes) {
    jobs.push((async () => {
      const name = `${pageSlug(page)}--${z.w}x${z.h}.png`;
      // the selected element on its own page; on the others the first element of its kind
      const which = sel ? (page === sel.page ? sel.selector : sel.kind || sel.selector) : null;
      const r = await shooter.element(page, z.w, z.h, which, { dpr: Math.min(2, z.dpr || 1) });
      if (r && r.png) { writeFileSync(join(dir, "shots", name), r.png); shots.push({ page, w: z.w, h: z.h, file: `shots/${name}` }); }
      else shots.push({ page, w: z.w, h: z.h, missing: !r ? shooter.why() || "no picture" : r.found === false ? "not on this page" : "not shown at this size" });
    })());
  }
  await Promise.all(jobs);
  const order = (a, b) => pages.indexOf(a.page) - pages.indexOf(b.page) || a.w - b.w || a.h - b.h;
  shots.sort(order);
  const req = {
    id, created: now.toISOString(), status: "open", note,
    site: S.site,
    selection: sel ? { page: sel.page, title: S.pages.find((p) => p.path === sel.page)?.title, selector: sel.selector, kind: sel.kind || null, tag: sel.tag, text: sel.text, classes: sel.classes, frame: sel.frame, tokens: sel.tokens, rules: sel.rules, template: sel.template } : null,
    board: { name: body.board?.name || null, pages, sizes: sizes.map((z) => ({ w: z.w, h: z.h })) },
    files: { scale: S.scale, colours: S.colours, tokens: S.tokens ? [].concat(S.tokens).join(" ") : null },
    shots,
    check: `npx site-kit studio shoot${body.board?.id ? " " + body.board.id : ""}${sel?.kind || sel?.selector ? ` --selector '${(sel.kind || sel.selector).replace(/'/g, "\\'")}'` : ""}`,
  };
  writeFileSync(join(dir, "request.json"), JSON.stringify(req, null, 2) + "\n");
  const tok = (sel?.tokens || []).map((t) => `- \`${t.css}\`${t.role ? ` (${t.role})` : ""}: ${t.now ?? t.value ?? ""}${t.kind === "colour" ? "" : "px"} at ${sel.frame?.w}×${sel.frame?.h}${t.prop ? ` — used by \`${t.prop}\`` : ""}`).join("\n");
  const rules = (sel?.rules || []).map((r) => `- \`${r.selector}\`${r.at?.length ? ` in ${r.at.join(" ")}` : ""} — ${r.file ? `${r.file}:${r.line}` : "source not found"}`).join("\n");
  const tpl = (sel?.template || []).map((t) => `- ${t.file}:${t.line} (found by ${t.by}): \`${t.text}\``).join("\n");
  const md = `# Request ${id}

**Note:** ${note}

${sel ? `## The selection

- Page: \`${sel.page || "/"}\` (${req.selection.title || ""}), seen at ${sel.frame?.w}×${sel.frame?.h}
- Element: \`${sel.selector}\`${sel.text ? ` — «${String(sel.text).slice(0, 80)}»` : ""}
- Its kind on other pages (pictures, the check): \`${sel.kind || sel.selector}\`
- Classes: ${(sel.classes || []).map((c) => `\`${c}\``).join(" ") || "none"}

### Tokens it uses
${tok || "- none found"}

### The rules that style it
${rules || "- none found"}

### Where its markup is written (candidates)
${tpl || "- not found"}
` : "No element was selected: the note is about the board as a whole.\n"}
## Pictures

${shots.map((s) => `- ${s.page || "/"} at ${s.w}×${s.h}: ${s.file ? `[${s.file}](${s.file})` : s.missing}`).join("\n")}

## Checking a change

\`${req.check}\` renders every frame of the board to PNGs (\`.site-kit/${S.slug}/shots/\`); look at them before you report.
Sizes come from \`${S.scale}\`${S.colours ? `, colours from \`${S.colours}\`` : ""}; both are built by \`${req.files.tokens || "the site's tokens build"}\`.
`;
  writeFileSync(join(dir, "request.md"), md);
  const notFound = shots.filter((s) => !s.file && /^not /.test(s.missing)).length;
  return { ok: true, id, dir: `${S.requests}/${id}`, shots: shots.filter((s) => s.file).length, missing: notFound, failed: shots.filter((s) => !s.file).length - notFound, why: shooter.why() || shooter.lastError() || null, ms: Date.now() - t0 };
}
