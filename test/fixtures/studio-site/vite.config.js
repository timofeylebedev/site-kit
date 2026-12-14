// The build of the studio's test site, shaped like qq's vite.config.js: the pages are written from templates and data
// first (build/pages.mjs); when Vite serves (never for a build) they are written with the studio's source map, and
// again when a template or the data changes. SK_FIXTURE_STUDIO=0 leaves the studio's plugin out (the tests build with
// and without it and compare dist/ byte for byte).
import { defineConfig } from "vite";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { studio } from "site-kit/studio/vite";

const root = import.meta.dirname;
const src = resolve(root, "src");
const dist = resolve(root, "dist");

// run in a fresh node, so a changed template is read again; in dev with the source map (site-kit studio/srcmap)
const SOURCE_MAP = ["--import", "site-kit/studio/srcmap/register.mjs"];
const writePages = (dev = false) => JSON.parse(execFileSync(process.execPath, [...(dev ? SOURCE_MAP : []), "-e",
  `import("./build/pages.mjs").then(m => process.stdout.write(JSON.stringify(m.pages())))`], { cwd: root, encoding: "utf8" }));

function pages() {
  return {
    name: "fixture-pages",
    configureServer(server) {
      const watched = [resolve(src, "templates"), resolve(src, "data")];
      server.watcher.add(watched);
      server.watcher.on("change", (file) => {
        if (watched.some((d) => file.startsWith(d))) {
          writePages(true);
          server.ws.send({ type: "full-reload" });
        }
      });
    },
  };
}

export default defineConfig(({ command, isPreview }) => {
  const list = writePages(command === "serve" && !isPreview);
  return {
    root: src,
    base: "./",
    publicDir: false,
    logLevel: process.env.SK_FIXTURE_LOG || "info",
    plugins: [pages(), ...(process.env.SK_FIXTURE_STUDIO === "0" ? [] : [studio()])],   // studio: development only (apply: "serve")
    server: { watch: { ignored: ["**/src/index.html", "**/src/about/**"] } },
    build: {
      outDir: dist,
      emptyOutDir: true,
      assetsInlineLimit: 0,
      rollupOptions: { input: Object.fromEntries(list.map((p) => [p.replace(/\/?index\.html$/, "") || "index", resolve(src, p)])) },
    },
  };
});
