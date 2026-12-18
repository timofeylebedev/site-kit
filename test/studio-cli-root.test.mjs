// The command line talks only to this site's studio (the second independent review): another site's studio, or the
// main checkout's while an agent works in a git worktree of it, answers api/state too, with another root, and is
// passed over; an address given with --url is taken as given.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findServer, sameRoot } from "../studio/cli.mjs";

const studio = (root) => new Promise((ok) => {
  const s = createServer((req, res) => { if (req.url.endsWith("api/state")) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ root })); } else { res.statusCode = 404; res.end(); } });
  s.listen(0, "127.0.0.1", () => ok({ s, url: `http://127.0.0.1:${s.address().port}/` }));
});

test("findServer: given the site's root, another site's studio is passed over; without it the first that answers", async () => {
  const base = mkdtempSync(join(tmpdir(), "sk-root-")), mine = join(base, "qq"), other = join(base, "qq-main");
  mkdirSync(mine); mkdirSync(other);
  const a = await studio(other), b = await studio(mine);
  try {
    assert.equal(await findServer([a.url, b.url], mine), b.url, "this site's studio, not the one that answered first");
    assert.equal(await findServer([a.url], mine), null, "only another site's studio: none");
    assert.equal(await findServer([a.url, b.url]), a.url, "no root given: the first that answers (an address given by hand)");
    assert.equal(await findServer([b.url], join(mine, ".")), b.url, "the same folder written another way");
  } finally { a.s.close(); b.s.close(); }
});

test("sameRoot: a studio that names no root (an older one) is not refused", () => {
  assert.ok(sameRoot(undefined, "/x"));
  assert.ok(!sameRoot("/x/a", "/x/b"));
});
