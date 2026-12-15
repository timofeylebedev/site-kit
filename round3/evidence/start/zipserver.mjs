// Playwright's download host, here: any …/builds/chromium/<rev>/<name>.zip → a real Chromium zip (old.zip has the
// chrome-linux/headless_shell layout of Playwright 1.56, new.zip the chrome-headless-shell-linux64 of later ones)
import http from "node:http"; import { createReadStream, statSync, appendFileSync } from "node:fs"; import { join } from "node:path";
const dir = process.argv[2], port = +process.argv[3];
http.createServer((q, s) => {
  appendFileSync(join(dir, "requests.log"), `${new Date().toISOString()} ${q.url}\n`);
  // Playwright 1.56: builds/chromium/<rev>/chromium-headless-shell-linux.zip; later: Chrome for Testing,
  // builds/cft/<version>/linux64/chrome-linux64.zip and …/chrome-headless-shell-linux64.zip
  const m = /\/builds\/chromium\/(\d+)\/chromium-headless-shell-linux\.zip$/.exec(q.url);
  const cft = /\/builds\/cft\/[\d.]+\/linux64\/(chrome|chrome-headless-shell)-linux64\.zip$/.exec(q.url);
  const full = /\/builds\/chromium\/\d+\/chromium-linux\.zip$/.test(q.url);
  const ff = /\/builds\/ffmpeg\/\d+\/ffmpeg-linux\.zip$/.test(q.url);
  if (!m && !cft && !ff && !full) { s.statusCode = 404; return s.end("no"); }
  const f = join(dir, ff ? "ffmpeg.zip" : full ? "chromium-linux.zip" : m ? (+m[1] < 1200 ? "old.zip" : "new.zip") : cft[1] === "chrome" ? "cft-chrome.zip" : "new.zip");
  s.writeHead(200, { "content-type": "application/zip", "content-length": statSync(f).size });
  createReadStream(f).pipe(s);
}).listen(port, "127.0.0.1");
