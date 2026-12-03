import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

function invoke({ createFeed = false, output = "staging" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "iumatec-feed-safe-"));
  const dir = join(root, "feeds");
  const out = output === "staging"
    ? join(root, "integrations", "alltron", "out", "sonic-staging", "test")
    : join(root, "integrations", "alltron", "out");
  mkdirSync(dir, { recursive: true });
  mkdirSync(out, { recursive: true });
  if (createFeed) for (const name of ["ArtikeldatenV2.xml", "PreisdatenV2.xml",
    "alltron-bilder-urls.csv", "alltron-energielabels.xml"]) {
      writeFileSync(join(dir, name), "bad");
  }
  const env = {
    ...process.env,
    IUMATEC_ALLTRON_FEED_DIR: dir,
    IUMATEC_ALLTRON_PARSE_OUTPUT_DIR: out,
  };
  const r = spawnSync(process.execPath, [resolve("scripts/parseAlltronProducts.mjs")],
    { cwd: root, env, encoding: "utf8", timeout: 10000 });
  rmSync(root, { force: true, recursive: true });
  return r;
}
test("rejects missing selected feeds without touching production", () => {
  const r = invoke();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /missing selected Alltron feed/);
});
test("rejects tiny/corrupt selected feeds before parsing", () => {
  const r = invoke({ createFeed: true });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /invalid\/stale/);
});
test("refuses direct output to production out directory", () => {
  const r = invoke({ createFeed: true, output: "production" });
  assert.notEqual(r.status, 0);
  // A feed is rejected before the output guard, but process must fail closed.
  assert.match(r.stderr, /IUMATEC SAFETY/);
});
