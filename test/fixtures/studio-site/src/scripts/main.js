// The site's one script: it writes a note into the about page in the browser (an element without a source map: the
// studio names it by a CSS path and labels it «written by a script»).
for (const el of document.querySelectorAll("[data-fill]")) {
  const p = document.createElement("p");
  p.className = "about__note";
  p.textContent = "Written by the site's script.";
  el.appendChild(p);
}
