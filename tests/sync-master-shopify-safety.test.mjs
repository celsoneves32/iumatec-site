import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve("scripts/sync-master-shopify.mjs");
function execute(overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), "iumatec-sonic-ci-"));
  const file = join(dir, "candidates.json");
  writeFileSync(file, "[]");
  const env = {
    ...process.env,
    SHOPIFY_STORE_DOMAIN: "example.myshopify.com",
    SHOPIFY_ADMIN_ACCESS_TOKEN: "test-placeholder",
    SYNC_INPUT_FILE: file,
  };
  // Explicitly sanitize inherited developer/CI opt-ins before tests.
  for (const k of ["SYNC_DRY_RUN", "SYNC_ALLOW_WRITES", "SYNC_ALLOW_PUBLICATION",
    "SYNC_LOCATION_ID", "SYNC_APPROVED_SKUS", "SYNC_MAX_PRODUCTS"]) delete env[k];
  Object.assign(env, overrides);
  try {
    return spawnSync(process.execPath, [script], { cwd: dir, env, encoding: "utf8", timeout: 15000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("default is safe dry-run and never needs Shopify API for empty batch", () => {
  const r = execute();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Dry run:\s*true/);
  assert.match(r.stdout, /Pending this run:\s*0/);
});

test("live writes fail closed without explicit write authorization", () => {
  const r = execute({ SYNC_DRY_RUN: "false" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /IUMATEC SAFETY: productSet creates or rewrites prices/);
});

test("live write remains blocked even when a write opt-in is supplied", () => {
  const r = execute({ SYNC_DRY_RUN: "false", SYNC_ALLOW_WRITES: "I_UNDERSTAND_SHOPIFY_WRITES" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /IUMATEC SAFETY: productSet creates or rewrites prices/);
});

test("live publication remains blocked even with location and broad approval", () => {
  const r = execute({
    SYNC_DRY_RUN: "false",
    SYNC_ALLOW_WRITES: "I_UNDERSTAND_SHOPIFY_WRITES",
    SYNC_LOCATION_ID: "gid://shopify/Location/123",
    SYNC_ALLOW_PUBLICATION: "I_APPROVE_SHOPIFY_PUBLICATION",
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /IUMATEC SAFETY: productSet creates or rewrites prices/);
});
