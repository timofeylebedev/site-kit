// The about page: a heading, a text, facts from site.json, a button; a note the site's script writes in the browser.
import { page } from "./layout.mjs";
import { button } from "./components.mjs";
import { esc } from "./util.mjs";

export function render(ctx) {
  const a = ctx.site.about;
  return page(ctx, { title: a.title, body: `<section class="about" data-ground="paper">
  <div class="col">
    <h1 class="about__title">${esc(a.title)}</h1>
    <p class="about__text">${esc(a.text)}</p>
    <dl class="facts">${a.facts.map((f) => `<div class="fact"><dt class="fact__label">${esc(f.label)}</dt><dd class="fact__value">${esc(f.value)}</dd></div>`).join("")}</dl>
    <div class="about__actions">${button(ctx, "Back home", "")}</div>
    <div class="about__script" data-fill></div>
  </div>
</section>` });
}
