// The site's one script: it writes a note into the about page in the browser (an element without a source map: the
// studio names it by a CSS path and labels it «written by a script»).
for (const el of document.querySelectorAll("[data-fill]")) {
  const p = document.createElement("p");
  p.className = "about__note";
  p.textContent = "Written by the site's script.";
  el.appendChild(p);
}

// What moves by itself (the about page): a tile rises once it is in the top 60% of the screen (qq's reel); while the
// turning cell is seen, every 1.5 s a new layer is drawn up over the old one, which then goes (qq's wall)
const rise = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { e.target.classList.remove("tile--wait"); rise.unobserve(e.target); } }, { rootMargin: "0px 0px -40% 0px" });
for (const t of document.querySelectorAll(".tile--wait")) rise.observe(t);
const turn = document.querySelector("[data-turn]");
if (turn) {
  const people = [["Lena", "Roaster"], ["Yura", "Green buyer"], ["Vlad", "Head of production"], ["Katya", "Cupping"]];
  let n = 0, timer = 0;
  const step = () => {
    const [name, role] = people[++n % people.length], old = turn.lastElementChild;
    const layer = document.createElement("div");
    layer.className = "turn__layer turn__layer--in";
    const b = document.createElement("b"); b.className = "turn__name"; b.textContent = name;
    const s = document.createElement("span"); s.className = "turn__role"; s.textContent = role;
    layer.append(b, s); turn.append(layer);
    layer.getBoundingClientRect();
    layer.classList.remove("turn__layer--in");
    setTimeout(() => old.remove(), 400);
  };
  new IntersectionObserver(([e]) => { clearInterval(timer); timer = e.isIntersecting ? setInterval(step, 1500) : 0; }).observe(turn);
}
