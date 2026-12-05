import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {assertPriceWriteEvidence, assertPriceWriteRunEnabled} from "../scripts/sonic-price-write-evidence.mjs";
const now = Date.parse("2026-12-06T14:00:00Z");
const stamp = "2026-12-06T13:00:00Z";
const id = "gid://shopify/ProductVariant/12345";
const sku = "TEST SKU";
const approval = () => ({
  sku, merchandiseId:id, salePriceCHF:75, approved:true,
  marginVerified:true,checkoutVerified:true,paymentFeeVerified:true,
  supplierCostVerified:true,stockVerified:true,priceHistoryVerified:true,
  supplierVerifiedAt:stamp,marginVerifiedAt:stamp,checkoutVerifiedAt:stamp,
  paymentFeeVerifiedAt:stamp,stockVerifiedAt:stamp,priceHistoryVerifiedAt:stamp,
  supplierEvidenceId:"private/supplier123",marginEvidenceId:"private/margin123",
  checkoutEvidenceId:"private/checkout123",paymentFeeEvidenceId:"private/fee123",
  stockEvidenceId:"private/stock123",priceHistoryEvidenceId:"private/history123",
  stockQty:10,netProfitCHF:6,netMarginRate:0.14,
});
function fixture(row=approval()) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"iumatec-price-guard-"));
 const filepath=path.join(dir,"private-approval.json");
 fs.writeFileSync(filepath,JSON.stringify({mode:"MANUAL_VERIFIED_PRICE_WRITES",verifiedAt:stamp,approvals:[row]}));
 return {filepath,cleanup:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
test("writes default to disabled even when approval JSON exists",()=>{
 const f=fixture();try{
 assert.throws(()=>assertPriceWriteRunEnabled({env:{IUMATEC_PRIVATE_PRICE_APPROVAL_FILE:f.filepath},now}),/disabled/);
 assert.throws(()=>assertPriceWriteEvidence(id,75,sku,{env:{IUMATEC_PRIVATE_PRICE_APPROVAL_FILE:f.filepath},now}),/disabled/);
 }finally{f.cleanup()}
});
test("private approved variant, exact selling price and recent margin can pass",()=>{
 const f=fixture();try{
 const env={IUMATEC_PRICE_WRITES_ENABLED:"SIM",IUMATEC_PRIVATE_PRICE_APPROVAL_FILE:f.filepath};
 assert.equal(assertPriceWriteRunEnabled({env,now}),true);
 assert.equal(assertPriceWriteEvidence(id,75,sku,{env,now}),true);
 assert.throws(()=>assertPriceWriteEvidence(id,74,sku,{env,now}),/missing or duplicate/);
 assert.throws(()=>assertPriceWriteEvidence(id,75,"OTHER SKU",{env,now}),/SKU identity/);
 }finally{f.cleanup()}
});
test("stale, invalid, duplicated or insufficient approvals fail closed",()=>{
 for(const patch of [
  {netProfitCHF:1.99},{netMarginRate:0.0999},{stockQty:0},
  {paymentFeeVerified:false},{paymentFeeEvidenceId:""},
  {supplierVerifiedAt:"2026-12-04T10:00:00Z"},
  {netProfitCHF:Number.NaN},{netMarginRate:Infinity},
 ]) {
 const f=fixture({...approval(),...patch});try{
 const env={IUMATEC_PRICE_WRITES_ENABLED:"SIM",IUMATEC_PRIVATE_PRICE_APPROVAL_FILE:f.filepath};
 assert.throws(()=>assertPriceWriteEvidence(id,75,sku,{env,now}));
 }finally{f.cleanup()}
 }
 const f=fixture();try{
 fs.writeFileSync(f.filepath,JSON.stringify({mode:"MANUAL_VERIFIED_PRICE_WRITES",verifiedAt:stamp,approvals:[approval(),approval()]}));
 const env={IUMATEC_PRICE_WRITES_ENABLED:"SIM",IUMATEC_PRIVATE_PRICE_APPROVAL_FILE:f.filepath};
 assert.throws(()=>assertPriceWriteEvidence(id,75,sku,{env,now}),/duplicate/);
 }finally{f.cleanup()}
});
test("all three script entrypoints use the authorization gate",()=>{
 for (const [file,gate] of [
  ["scripts/safe-active-price-sync.mjs","assertPriceWriteRunEnabled"],
  ["scripts/reconcile-shopify-prices-from-supabase.mjs","assertPriceWriteRunEnabled"],
  ["scripts/fix-shopify-prices-by-merchandise-id.mjs","assertPriceWriteRunEnabled"],
 ]) {
 const source=fs.readFileSync(file,"utf8");
 assert.ok(source.includes(gate),file);
 assert.ok(source.includes("assertPriceWriteEvidence("),file);
 }
});
