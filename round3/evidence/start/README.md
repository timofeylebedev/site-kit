# The start on a used machine (comment 46)

A clone of qq from GitHub, put into the state Tim's Mac was in during round 2, then started with the one command a
person runs, `npm run studio`. Each obstacle is also a kit test in `test/studio-start.test.mjs`.

The cloud cannot reach Playwright's download servers, so a small local server, `zipserver.mjs`, stands in for them
(`PLAYWRIGHT_DOWNLOAD_HOST`). It serves real Chromium zips at the paths Playwright 1.56 and 1.65 ask for. The other
sites are two copies of the kit's test site, `others.mjs`.

| Obstacle (round 2)                                        | How it was recreated                                                 | What the start printed (file)                                                                 |
|-----------------------------------------------------------|----------------------------------------------------------------------|-----------------------------------------------------------------------------------------------|
| Uncommitted studio edits during `git pull`                | a token edit in round 2's tracked `design/prototype/prototype.json`  | round 2: the pull fails (`1-pull-round2.txt`); after the transition step it passes and keeps the edit (`2-pull-round3.txt`) |
| `node_modules` holds an older kit than the lock names     | `npm ci` on round 2's lock (kit v0.2.1), then the pull that moved the pin           | «node_modules holds site-kit d0ce59d, the lock names e3185e4: installing it…» (`3-start.txt`)  |
| An old studio still on 5173                               | round 2's studio left running                                        | «Stopped a studio of this site left running on port 5173» (`3-start.txt`, `8-start-node26.txt`) |
| Other dev servers on 5174 and 5175                        | `others.mjs 5174 5175` (another site)                                | left alone: they still answered 200 after every start                                         |
| A stale lock from a dead install                          | `mkdir registry/__dirlock`, touched «2 hours ago», no process    | «Removed the lock a Playwright install left when it stopped» (`3-start.txt`)                  |
| A failed install                                          | the stand-in host missing a file (`4-start-again.txt`)               | the next start installs again (`5-start-retry.txt`); the picture comes without a restart (`6-picture.txt`, `snap-after-install.jpg`) |
| Playwright 1.56 with Node 26, a hung install holding the lock | `hang.sh`: Playwright 1.56.0's own install on Node 26.15.0; it stops at «extracting archive» (`7-hung-install.txt`) | «Stopped a Playwright install that hung (process 29152, 29163) and removed its lock.» and «Installing Chromium … with Node 22» (`8-start-node26.txt`); the install's log (`8b-install-log-node22.txt`); a picture from the same running studio (`9-picture-node26.txt`, `snap-node26.jpg`) |

The hung install's own record ends «exit 137»: the start stopped it (SIGKILL), 55 s after it began unpacking (19:08:20 → 19:09:15).
