// The frame of every page: <head>, the navbar, the footer, the site's one stylesheet and script.
import { esc, href } from "./util.mjs";

export function page(ctx, { title, body }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(ctx.site.name)}</title>
<link rel="stylesheet" href="/styles/main.css">
<script type="module" src="/scripts/main.js"></script>
</head>
<body>
${navbar(ctx)}
<main id="main">
${body}
</main>
${footer(ctx)}
</body>
</html>
`;
}

function navbar(ctx) {
  return `<header class="nav" data-ground="paper">
  <div class="col nav__row">
    <a class="nav__brand" href="${href(ctx, "")}">${esc(ctx.site.name)}</a>
    <nav class="nav__links">${ctx.site.nav.map((n) => `<a class="nav__link${n.id === ctx.page ? " nav__link--here" : ""}" href="${href(ctx, n.href)}">${esc(n.label)}</a>`).join("")}</nav>
  </div>
</header>`;
}

function footer(ctx) {
  return `<footer class="foot" id="contacts" data-ground="black">
  <div class="col">
    <p class="foot__note">${esc(ctx.site.name)} · a site for the studio's tests</p>
  </div>
</footer>`;
}
