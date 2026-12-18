// site-kit studio projects [add <folder> [--name "…"] | remove <id>]   the person's sites for the studio's project
// menu (comment 19; CONTRACTS.md §20; studio/projects.mjs). The list is ~/.site-kit/studio/projects.json; a site whose
// studio is running adds itself.
import { SLUG } from "../settings.mjs";
import { createProjects } from "../projects.mjs";
import { options } from "../../lib/config.mjs";

const USAGE = `site-kit ${SLUG} projects                      the sites the studio can switch between, and which run now
site-kit ${SLUG} projects add <folder> [--name "…"]   add a site (a folder with site-kit.config.mjs and its packages)
site-kit ${SLUG} projects remove <id>             take one off the list (its files and its server are left alone)`;

export async function run(sub, args, cfg) {
  if (args.includes("--help")) { console.log(USAGE); return 0; }
  const P = createProjects(), opt = options(args, ["name"]);
  const pos = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--name");
  if (pos[0] === "add") {
    const r = P.add(pos[1], opt("name"));
    if (!r.ok) { console.error(`${SLUG} projects add: ${r.error}`); return 1; }
    console.log(`${r.project.id}  ${r.project.name}  ${r.project.root}`);
    return 0;
  }
  if (pos[0] === "remove") {
    const r = P.remove(pos[1]);
    if (!r.ok) { console.error(`${SLUG} projects remove: ${r.error}`); return 1; }
    console.log(`removed ${pos[1]}`);
    return 0;
  }
  if (pos.length) { console.error(USAGE); return 2; }
  if (cfg?.root) P.here(cfg.root, { name: cfg.name });
  const list = await P.list(cfg?.root);
  for (const p of list) console.log(`${p.id}  ${p.current ? "▸" : " "} ${p.name.padEnd(24)} ${p.running ? p.running : p.ok ? "not running" : p.why}  ${p.root}`);
  console.log(`(the list: ${P.dir}/projects.json)`);
  return 0;
}
