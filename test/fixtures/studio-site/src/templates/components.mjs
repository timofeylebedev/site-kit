// The components the pages share (as qq's components.mjs): a card of an item, a button.
import { esc, href } from "./util.mjs";

/** a card of one item of src/data/items.json: its name (the link to its page), a note and the price */
export function card(ctx, item) {
  return `<article class="card${item.special ? " card--special" : ""}">
  <h3 class="card__name"><a class="card__link" href="${href(ctx, "about/")}">${esc(item.name)}</a></h3>
  <p class="card__note">${esc(item.note)}</p>
  <span class="card__price">${item.price} ₽</span>
</article>`;
}

/** a button: a link that looks like one; `light` on dark grounds */
export function button(ctx, label, to, { light = false } = {}) {
  return `<a class="btn${light ? " btn--light" : ""}" href="${href(ctx, to)}">${esc(label)}</a>`;
}
