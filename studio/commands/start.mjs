// site-kit studio start [--port 5173] [--no-open]
// The studio, started whatever the computer left behind (comment 46; studio/start.mjs says what it clears). A site's
// `npm run studio` runs it through the site's bootstrap (studio/bootstrap.mjs), which first makes node_modules hold the
// kit the lock names.
import { options } from "../../lib/config.mjs";
import { SLUG } from "../settings.mjs";
import { start } from "../start.mjs";

const USAGE = `site-kit ${SLUG} start [--port 5173] [--no-open]
  the site's dev server with the studio open: this site's leftover servers stopped, Playwright's stale lock cleared, a
  missing browser installed in the background, each said in one line`;

export async function run(sub, args, cfg) {
  if (args.includes("--help")) { console.log(USAGE); return 0; }
  const opt = options(args, ["port"]);
  const r = await start(cfg, { port: +opt("port", 5173) || 5173, open: !opt("no-open") });
  return r.done;
}
