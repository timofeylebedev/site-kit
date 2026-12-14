// The adapter of the studio's test site (test/fixtures/studio-site): a small site shaped like qq, for the studio's
// browser tests (test/studio-harness.mjs copies this folder and runs its dev server).
const PAGES = [
  { path: "", title: "Home", main: true },
  { path: "about/", title: "About" },
  { path: "no-such-page", title: "Not found", status: 404 },
];

export default {
  name: "Studio fixture",
  tag: "SF",
  lang: "en",

  paths: {
    dist: "dist",
    scale: "design/scale.json",
    styles: "src/styles",
    scripts: ["src/scripts", "src/templates"],
  },

  colours: {
    file: "design/colors.json",
    read: (c) => Object.entries(c.colors || {}).map(([name, value]) => ({
      name, value, css: `--c-${name}`,
      group: /^ink/.test(name) ? "ink" : /^white/.test(name) ? "white" : name === "lavender" ? "brand" : "ground",
      use: "",
    })),
    groups: [
      ["ink", "Ink", "One ink in alpha steps on light grounds.", "on-white"],
      ["ground", "Grounds", "Paper, cloud, black."],
      ["white", "White in alpha", "White in alpha steps on dark grounds."],
      ["brand", "Lavender", "The brand's one colour.", "white-on"],
    ],
  },
  css: { tokens: ["src/styles/base/tokens.gen.css"] },

  studio: {
    tokens: ["node", "build/tokens.mjs"],
    templates: ["src/templates"],
    boards: "design/boards",
    requests: "design/requests",
    prototype: "design/prototype",
    comments: "design/comments",
    components: ["src/styles/components", "src/templates/components.mjs"],
  },

  checks: {
    pages: PAGES,
    sizes: [
      { w: 390, h: 844, dpr: 2, touch: true },
      { w: 768, h: 1024, dpr: 1, touch: true },
      { w: 1440, h: 900, dpr: 1 },
    ],
  },
};
