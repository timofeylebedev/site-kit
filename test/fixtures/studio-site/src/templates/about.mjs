// The about page: a heading, a text, facts from site.json, a button; a note the site's script writes in the browser;
// below them what moves by itself, as qq's home does (the studio's hover check must measure the page as it is then):
// tiles that rise once they are well in view (qq's reel) and a cell that turns a new layer in (qq's wall).
import { page } from "./layout.mjs";
import { button } from "./components.mjs";
import { esc, href } from "./util.mjs";

const TILES = ["Kenya Kisii", "Ethiopia Bekele", "Brazil Santa Maria", "Colombia Alta", "Vietnam Mon", "Q Optimistic", "Rwanda Huye", "Peru Cajamarca", "Guatemala Antigua", "Costa Rica Tarrazu", "Panama Boquete", "Burundi Kayanza", "Uganda Elgon", "Yemen Haraz"];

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
</section>
<section class="moves" data-ground="paper">
  <div class="col">
    <h2 class="moves__title">What moves by itself</h2>
    <div class="moves__list">${TILES.map((t, i) => `<article class="tile tile--wait"><h3 class="tile__name"><a class="tile__link" href="${href(ctx, "")}">${esc(t)}</a></h3><p class="tile__note">Lot ${i + 1}</p></article>`).join("")}</div>
    <figure class="turn" data-turn><div class="turn__layer"><b class="turn__name">Lena</b><span class="turn__role">Roaster</span></div></figure>
  </div>
</section>` });
}
