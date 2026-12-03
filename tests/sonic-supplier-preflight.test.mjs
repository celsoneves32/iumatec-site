import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

function fixture(fn) {
  const root = mkdtempSync(join(tmpdir(), "iumatec-preflight-"));
  try { return fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
}
const run = root => {
  const r = spawnSync(process.execPath, [resolve("scripts/sonic-supplier-preflight.mjs"), "--root=" + root],
    { encoding: "utf8", timeout: 10000 });
  return { code: r.status, report: JSON.parse(r.stdout), error: r.stderr };
};
function validFeeds(root) {
  const directory = join(root, "integrations", "alltron", "out", "sonic-daily-safe", "feeds");
  mkdirSync(directory, { recursive: true });
  for (const file of ["ArtikeldatenV2.xml", "PreisdatenV2.xml", "alltron-bilder-urls.csv",
    "alltron-energielabels.xml"]) writeFileSync(join(directory, file), "fresh-data");
  const masterPath = join(root, "integrations", "alltron", "out", "iumatec-master-catalog.json");
  writeFileSync(masterPath, "[]");
}
test("fails closed when feeds and master are missing", () => fixture(root => {
  const { code, report } = run(root);
  assert.equal(code, 2);
  assert.equal(report.eligibleForAutomaticShopifyWrites, false);
  assert.ok(report.warnings.includes("ALLTRON_FEEDS_MISSING_OR_STALE"));
  assert.ok(report.warnings.includes("MASTER_MISSING"));
}));
test("recognizes complete recent feeds without writing", () => fixture(root => {
  validFeeds(root);
  const { code, report } = run(root);
  assert.equal(code, 0);
  assert.equal(report.alltron.sources[0].complete, true);
  assert.equal(report.master.fresh, true);
  assert.equal(report.eligibleForAutomaticShopifyWrites, false);
}));
test("detects intentional write lock and refuses readiness", () => fixture(root => {
  validFeeds(root);
  const directory = join(root, "scripts");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "daily-alltron-pipeline.ps1"),
    'Fail "IUMATEC SAFETY: STEP 3, 3B e 5A bloqueados ate revisao final."');
  const { code, report } = run(root);
  assert.equal(code, 2);
  assert.equal(report.pipeline.intentionalWriteLock, true);
  assert.ok(report.warnings.includes("DAILY_PIPELINE_HAS_INTENTIONAL_WRITE_LOCK"));
}));
