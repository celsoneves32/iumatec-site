import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const runner = path.resolve("scripts/sonic-rebuild-master-staging.mjs");
const source = fs.readFileSync(runner, "utf8");

test("staging runner never enables Shopify or Supabase writes", () => {
  assert.match(source, /STAGING_ONLY_ALLTRON_NO_SHOPIFY_NO_SUPABASE_WRITES/);
  assert.match(source, /IUMATEC_ALSO_ENABLED:\s*"false"/);
  assert.doesNotMatch(source, /"--apply"|--stock-only|shopifyFetch|supabaseHeaders/);
});
test("staging runner requires all four current supplier feeds", () => {
  for (const name of ["ArtikeldatenV2.xml", "PreisdatenV2.xml",
    "alltron-bilder-urls.csv", "alltron-energielabels.xml"]) {
    assert.ok(source.includes(name), name + " missing from feed requirements");
  }
  assert.match(source, /36\s*\*\s*3600_000/);
});
test("isolated runner path and report are within sonic-staging", () => {
  assert.match(source, /path\.join\(OUT,\s*"sonic-staging"\)/);
  assert.match(source, /path\.join\(stage,\s*"workspace"\)/);
  assert.match(source, /readyForLiveWrites:\s*false/);
});
