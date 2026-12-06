import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {spawnSync} from "node:child_process";
const files=[
  "scripts/sync-master-shopify.mjs",
  "scripts/sync-master-shopify-348.mjs",
  "scripts/sync-master-shopify-missing-29.mjs",
  "scripts/create-products-shopify.mjs",
];
test("legacy importers default to dry-run and explicitly refuse live writes",()=>{
  for (const file of files) {
    const source=fs.readFileSync(file,"utf8");
    assert.match(source,/process\.env\.SYNC_DRY_RUN \|\| "true"/,file);
    assert.match(source,/if \(!DRY_RUN\) throw new Error\("IUMATEC SAFETY:/,file);
    const r=spawnSync(process.execPath,[file],{
      env:{...process.env,SYNC_DRY_RUN:"false",SHOPIFY_STORE_DOMAIN:"test.invalid",SHOPIFY_ADMIN_ACCESS_TOKEN:"test-only"},
      encoding:"utf8",timeout:10000
    });
    assert.notEqual(r.status,0,file);
    assert.match(r.stderr,/IUMATEC SAFETY:/,file);
  }
});
test("legacy standalone creator does not mutate catalog file during dry-run",()=>{
  const text=fs.readFileSync("scripts/create-products-shopify.mjs","utf8");
  const dry=text.indexOf("if (DRY_RUN) {");
  const create=text.indexOf("await createProduct(product)");
  assert.ok(dry>=0 && dry<create);
  assert.match(text,/console\.log\("IUMATEC READ-ONLY:/);
});
test("bulk Alltron mutator refuses before Shopify API request",()=>{
  const text=fs.readFileSync("integrations/alltron/runBulkImport.ts","utf8");
  const start=text.indexOf("export async function runBulkProductCreate(");
  const end=text.indexOf("export async function getCurrentBulkMutationStatus",start);
  const segment=text.slice(start,end);
  assert.ok(segment.indexOf('throw new Error("IUMATEC SAFETY:')<segment.indexOf("await shopifyAdminFetch"));
});
