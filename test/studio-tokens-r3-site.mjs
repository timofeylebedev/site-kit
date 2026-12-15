// The studio's test site with the rest of a system (round 3: comments 50, 51): design/system.json and motion.json,
// the scale's steps, an entrance's numbers with a play hook, a reader `studio.system` in the adapter, and a tokens
// build that writes them all. Laid over a copy of the fixture with makeSite({ files }): the fixture itself is not
// touched (other tests fingerprint it).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { makeSite } from "./studio-harness.mjs";

const FIX = join(import.meta.dirname, "fixtures/studio-site");
const read = (p) => readFileSync(join(FIX, p), "utf8");

export const SYSTEM = {
  faces: { sans: { value: "system-ui, sans-serif", css: "--sans", use: "text" }, mono: { value: "ui-monospace, monospace", css: "--mono", use: "names" } },
  weights: { regular: { value: 400, use: "text" }, bold: { value: 700, use: "names" } },
  layers: { base: { value: 0, use: "the page" }, top: { value: 2, use: "a card's top fade" }, badge: { value: 3, use: "a card's badge" } },
  radii: { none: { value: "0", use: "corners" }, pill: { value: "999px", use: "pills" } },
  ratios: { square: { value: "1", use: "a square" }, card: { value: "4 / 5", use: "a card's picture" } },
  strokes: { hair: { value: 0.45, use: "a hairline" }, line: { value: 1, use: "a line" } },
};
export const MOTION = {
  easings: { out: { value: "cubic-bezier(0.16, 1, 0.3, 1)", use: "arriving" }, move: { value: "cubic-bezier(0.65, 0, 0.35, 1)", use: "travelling" } },
  durations: { in: { value: "0.2s", use: "a hover coming in" }, out: { value: "0.45s", use: "a hover going out" } },
};
export const INTRO = { block: { at: 0.1, duration: 0.6, lift: 24, curve: [0.16, 1, 0.3, 1] } };

const PREFIX = { faces: "--", weights: "--weight-", layers: "--z-", radii: "--radius-", ratios: "--ratio-", strokes: "--stroke-", easings: "--ease-", durations: "--t-" };
const KIND = { faces: "face", weights: "weight", layers: "layer", radii: "radius", ratios: "ratio", strokes: "stroke", easings: "easing", durations: "duration" };

// the adapter's reader, as text put into the adapter (kept small: the kit's contract, not qq's)
const READER = `(files) => {
      const PREFIX = ${JSON.stringify(PREFIX)}, KIND = ${JSON.stringify(KIND)};
      const groups = [];
      for (const [file, data] of [["design/system.json", files.json("design/system.json")], ["design/motion.json", files.json("design/motion.json")]]) {
        for (const [g, list] of Object.entries(data || {})) groups.push({ id: g, title: g[0].toUpperCase() + g.slice(1), kind: KIND[g], file,
          tokens: Object.entries(list).map(([k, t]) => ({ name: t.css || PREFIX[g] + k, value: t.value, use: t.use, path: [g, k, "value"] })) });
      }
      const sc = files.json("design/scale.json");
      groups.push({ id: "steps", title: "Steps", kind: "step", file: "design/scale.json", tokens: Object.entries(sc.steps || {}).map(([k, v]) => ({ name: "--" + k, value: v, path: ["steps", k] })) });
      groups.push({ id: "conditions", title: "Conditions", kind: "condition", tokens: [{ name: "--wide", value: "(width >= 48em)", use: "the about page's two columns" }] });
      const intro = files.json("design/intro.json");
      groups.push({ id: "intro", title: "Entrance", kind: "number", file: "design/intro.json", play: { page: "", call: "sfIntro.play" },
        tokens: Object.entries(intro.block).map(([k, v]) => ({ name: "block." + k, value: v, path: ["block", k] })) });
      // effects: a fade's curve (its colour, stops and reach as they are), an opacity, a ring read from a stylesheet
      const fx = files.json("design/effects.json");
      groups.push({ id: "fades", title: "Fades", kind: "fade", file: "design/effects.json",
        tokens: [{ name: "fade.card", css: "--fade-card", value: fx.fades.card.curve.join(", "), path: ["fades", "card", "curve"], extra: { color: "ink", stops: 8, reach: 1, vars: { "--fade-card": "ink" } } }] });
      groups.push({ id: "opacities", title: "Opacities", kind: "opacity", file: "design/effects.json", tokens: [{ name: "dim", value: fx.dim, path: ["dim"], use: "a dimmed picture" }] });
      groups.push({ id: "rings", title: "Rings", kind: "shadow", tokens: [{ name: ".btn:focus-visible", value: "inset 0 0 0 2px var(--c-ink)", use: "src/styles/components/btn.css" }] });
      return groups;
    }`;

// the build: the fixture's, and then the system's tokens and the steps as @custom-media
const BUILD_MORE = `
  const sys = read("design/system.json"), mo = read("design/motion.json");
  const PREFIX = ${JSON.stringify(PREFIX)};
  lines.push("", "  /* the system */");
  for (const data of [sys, mo]) for (const [g, list] of Object.entries(data)) for (const [k, t] of Object.entries(list)) lines.push(\`  \${t.css || PREFIX[g] + k}: \${t.value};\`);
  lines.push("}", "");
  for (const [k, v] of Object.entries(sc.steps || {})) lines.push(\`@custom-media --\${k} (width >= \${v});\`);
  lines.push("");`;

export function systemFiles() {
  const scale = JSON.parse(read("design/scale.json"));
  scale.steps = { M: "43rem", L: "58rem" };
  const cfg = read("site-kit.config.mjs").replace(`components: ["src/styles/components", "src/templates/components.mjs"],`, `components: ["src/styles/components", "src/templates/components.mjs"],\n    system: ${READER},`);
  const build = read("build/tokens.mjs").replace(`  lines.push("}", "");\n  writeFileSync(OUT`, `${BUILD_MORE}\n  writeFileSync(OUT`);
  if (cfg === read("site-kit.config.mjs") || build === read("build/tokens.mjs")) throw new Error("the fixture changed: the overlay of studio-tokens-r3-site.mjs no longer fits");
  const card = read("src/styles/components/card.css").replace("z-index: 2;", "z-index: var(--z-top);").replace("z-index: 3;", "z-index: var(--z-badge);");
  const btn = read("src/styles/components/btn.css").replace("transition: background-color 0.45s;", "transition: background-color var(--t-out) var(--ease-out);").replace("transition-duration: 0.2s;", "transition-duration: var(--t-in);");
  // a face the page loads (unused: never fetched): its rule is copied into the studio's page for the specimens
  const about = read("src/styles/sections/about.css") + "\n@media (width >= 48em) { .about { outline: 3px solid var(--c-lavender); } }\n@font-face { font-family: \"Fixture Face\"; src: url(\"/fonts/fixture-face.woff2\") format(\"woff2\"); }\n";
  return {
    "design/system.json": JSON.stringify(SYSTEM, null, 2) + "\n",
    "design/motion.json": JSON.stringify(MOTION, null, 2) + "\n",
    "design/intro.json": JSON.stringify(INTRO, null, 2) + "\n",
    "design/effects.json": JSON.stringify({ fades: { card: { curve: [0.5, 0, 0.5, 1] } }, dim: 0.6 }, null, 2) + "\n",
    "design/scale.json": JSON.stringify(scale, null, 2) + "\n",
    "site-kit.config.mjs": cfg,
    "build/tokens.mjs": build,
    "src/styles/components/card.css": card,
    "src/styles/components/btn.css": btn,
    "src/styles/sections/about.css": about,
  };
}

/** a copy of the fixture with the system laid over it, its tokens built */
export function systemSite() { return makeSite({ files: systemFiles() }); }
