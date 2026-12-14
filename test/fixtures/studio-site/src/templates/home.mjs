// The home page: the hero (a title and three links from site.json), the list of items as cards, buttons.
import { page } from "./layout.mjs";
import { card, button } from "./components.mjs";
import { esc, href } from "./util.mjs";

export function render(ctx) {
  const { site, items } = ctx;
  return page(ctx, { title: "Home", body: `<section class="hero" data-ground="black">
  <div class="col">
    <h1 class="hero__title">${esc(site.hero.title)}</h1>
    <nav class="hero__links">${site.hero.links.map(([label, to]) => `<a class="hero__link" href="${href(ctx, to)}"><span class="hero__label">${esc(label)}</span></a>`).join("")}</nav>
  </div>
</section>
<section class="list" id="items" data-ground="paper">
  <div class="col">
    <h2 class="list__title">Coffee</h2>
    <div class="list__grid">${items.map((item) => card(ctx, item)).join("")}</div>
    <div class="list__more">${button(ctx, "All coffee", "about/")}</div>
  </div>
</section>
<section class="band" data-ground="black">
  <div class="col band__row">
    <p class="band__text">Roasted on Mondays, sent on Tuesdays.</p>
    ${button(ctx, "How we roast", "about/", { light: true })}
  </div>
</section>` });
}
