import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {spawnSync} from "node:child_process";

const read=p=>fs.readFileSync(p,"utf8");
test("safe active sync preflights live Shopify identities AND evidence before first Supabase write",()=>{
 const s=read("scripts/safe-active-price-sync.mjs");
 const gate=s.indexOf("const preflightIds =");
 const check=s.indexOf("assertPriceWriteEvidence(planned.variantId");
 const backup=s.indexOf("const backupFile =",gate);
 const patch=s.indexOf("await patchSupabase(",backup);
 assert.ok(gate>0 && check>gate && backup>check && patch>backup);
 assert.match(s,/live\.sku !== planned\.sku/);
 assert.match(s,/live\.product\.status !== "ACTIVE"/);
});
test("reconciliation rejects multiple SKUs or mismatched live SKU before any Shopify price write",()=>{
 const s=read("scripts/reconcile-shopify-prices-from-supabase.mjs");
 const f=s.indexOf("async function applyMismatches(rows)");
 const preflight=s.indexOf("row.skus?.length !== 1",f);
 const evidence=s.indexOf("assertPriceWriteEvidence(row.variantId",preflight);
 const update=s.indexOf("await updateVariantPrice(row)",f);
 assert.ok(f>0 && preflight>f && evidence>preflight && update>evidence);
 assert.match(s,/shopifySku: text\(node\.sku\)/);
});
test("stock sync cannot mutate Shopify variant prices, even with stock apply flag",()=>{
 const s=read("scripts/sync-shopify-price-stock.mjs");
 assert.doesNotMatch(s,/mutation UpdateProtectedPrice/);
 assert.doesNotMatch(s,/async function updateVariantPrice\(/);
 assert.match(s,/if \(APPLY && !STOCK_ONLY\)/);
 assert.match(s,/this sync never writes Shopify prices/);
});
test("guard refuses missing SKU even when private approval file exists",()=>{
 const result=spawnSync(process.execPath,["--input-type=module","-e",
  'import {assertPriceWriteEvidence} from "./scripts/sonic-price-write-evidence.mjs";try {assertPriceWriteEvidence("gid://shopify/ProductVariant/123",75,"",{env:{IUMATEC_PRICE_WRITES_ENABLED:"SIM"},now:1000})} catch(e) {console.error(e.message);process.exit(7)}'
 ],{encoding:"utf8",timeout:10000});
 assert.equal(result.status,7);
 assert.match(result.stderr,/exact Shopify variant/);
});
