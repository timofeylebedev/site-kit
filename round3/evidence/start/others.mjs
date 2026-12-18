// two other sites' dev servers (copies of the kit's test site) on the given ports, as a used Mac has
import { makeSite } from "/home/user/site-kit/test/studio-harness.mjs";
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
for (const port of process.argv.slice(2)) {
  const s = makeSite({ keep: true });
  spawn(process.execPath, [join(dirname(s.require.resolve("vite/package.json")), "bin/vite.js"), "--port", port, "--strictPort"], { cwd: s.root, stdio: "ignore" });
  console.log(`other site ${s.root} on ${port}`);
}
setInterval(() => {}, 1e9);
