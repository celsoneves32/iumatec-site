import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const s=fs.readFileSync("app/weihnachten/page.tsx","utf8");
const manifest=JSON.parse(fs.readFileSync("config/weihnachtenApprovedDeals.json","utf8"));
test("Christmas gift guide keeps curated products and valid offers",()=>{
  assert.match(s,/getChristmasProducts\(\{ skus: giftShortlist\.map\(p => p\.sku\) \}, 24\)/);
  assert.match(s,/approvedChristmasOffer\(/);
  assert.match(s,/verifiedOffers\.length > 0/);
  assert.deepEqual(manifest.deals,[]);
});
test("Christmas landing limits parallel catalog queries and product cards",()=>{
  assert.ok(!s.includes("categoryProducts"));
  assert.match(s,/return unique\(products, 6\)/);
  assert.match(s,/Promise\.all\(budgets\.map/);
  assert.match(s,/Five small catalog queries instead of nine/);
  assert.ok(s.includes("categories.map(c => {"));
});
test("shipping and supplier-stock safety disclosures remain present",()=>{
  assert.match(s,/excludedGiftSkus/);
  assert.match(s,/CHF 9\.90, kostenlos ab CHF 99/);
  assert.match(s,/Keine ungeprüften Rabatte/);
});
