// Unified system reader tests for site-kit 0.4.0 (shared identically with Studio's System tab).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  REPORT_TABS,
  readUnifiedSystem,
  shadowsOf,
  stepsOf,
  mediaOf,
  cssColours,
  motionFromCode,
} from "../report/system-reader.mjs";
import * as parts from "../report/parts.mjs";
import { buildReport } from "../report/build.mjs";
import { fixtureSite } from "./fixtures/report/make.mjs";

test("report/parts.mjs delegates stylesheet and motion reading to report/system-reader.mjs", () => {
  assert.equal(parts.shadowsOf, shadowsOf);
  assert.equal(parts.stepsOf, stepsOf);
  assert.equal(parts.mediaOf, mediaOf);
  assert.equal(parts.cssColours, cssColours);
  assert.equal(parts.motionFromCode, motionFromCode);
  assert.equal(parts.readUnifiedSystem, readUnifiedSystem);
  assert.equal(parts.REPORT_TABS, REPORT_TABS);
  assert.equal(REPORT_TABS.length, 17);
});

test("readUnifiedSystem reads a fixture site and buildReport emits Copy share link button + reportTabs", async () => {
  const { root, cfg } = await fixtureSite();
  try {
    const unified = readUnifiedSystem({
      root,
      styles: [cfg.paths.styles],
      scaleFile: cfg.paths.scale,
      decisionsFile: cfg.paths.decisions,
      questionsFile: cfg.paths.questions,
    });
    assert.equal(unified.version, 1);
    assert.equal(unified.reportTabs.length, 17);
    assert.ok(Array.isArray(unified.type) && unified.type.length > 0);
    assert.ok(Array.isArray(unified.shadows));

    const out = join(root, "dist/report");
    const { report } = await buildReport(cfg, { out, quiet: true });
    assert.equal(report.meta.readerVersion, 1);
    assert.equal(report.meta.reportTabs.length, 17);
    const html = readFileSync(join(out, "index.html"), "utf8");
    assert.match(html, /Copy share link/);
    assert.match(html, /data-copy-share-link="1"/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
