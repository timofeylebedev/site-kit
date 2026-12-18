// The components the pages share (as qq's components.mjs): a card of an item, a button.
import { esc, href } from "./util.mjs";

/** a card of one item of src/data/items.json: its name (the link to its page), a note and the price */
export function card(ctx, item) {
  // a special item has what qq's cards have over their link: a row laid over the card's top that lets clicks through
  // (pointer-events: none), and a badge over the name that takes them (the studio's hover check needs both)
  return `<article class="card${item.special ? " card--special" : ""}">${item.special ? `
  <div class="card__top"></div><span class="card__badge">Special</span>` : ""}
  <h3 class="card__name"><a class="card__link" href="${href(ctx, "about/")}">${esc(item.name)}</a></h3>
  <p class="card__note">${esc(item.note)}</p>
  <span class="card__price">${item.price} ₽</span>
</article>`;
}

/** a button: a link that looks like one; `light` on dark grounds */
export function button(ctx, label, to, { light = false } = {}) {
  return `<a class="btn${light ? " btn--light" : ""}" href="${href(ctx, to)}">${esc(label)}</a>`;
}
