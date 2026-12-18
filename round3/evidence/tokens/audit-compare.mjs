// The audit of main's build and of the branch's on the pages that have problems, problems counted by page and kind.
//   node audit-compare.mjs <dist> <label>   (qq's adapter at /home/user/wt/qq-tokens; edit the paths to rerun)
import { loadConfig } from "/home/user/wt/sk-tokens/lib/config.mjs";
import { audit } from "/home/user/wt/sk-tokens/audit/audit.mjs";
const [dist, label] = process.argv.slice(2);
const cfg = await loadConfig("/home/user/wt/qq-tokens");
cfg.paths = { ...cfg.paths, dist };
cfg.audit = { ...cfg.audit, pages: [{ path: "" }, { path: "account/" }, { path: "account/beans/" }] };
const lines = [];
const r = await audit(cfg, { log: (m) => lines.push(String(m)) });
const probs = r.failures;
console.log(label, "problems:", probs.length);
const kinds = {}; for (const l of probs) { const k = l.replace(/^(\/\S*) .*?: (text cut off|target under 24px|axe [\w-]+|[^:]+).*/, "$1 $2"); kinds[k] = (kinds[k] || 0) + 1; }
console.log(JSON.stringify(kinds));
