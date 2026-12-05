import test from "node:test";
import assert from "node:assert/strict";
import {verifiedChristmasOffer, type ChristmasApproval} from "../lib/christmasDealSafety";

const now = Date.parse("2026-12-06T12:00:00Z");
const verifiedAt = "2026-12-06T11:00:00Z";
const product = {sku:"EXAMPLE SKU",merchandiseId:"gid://shopify/ProductVariant/123",price:75};
const approved = (): ChristmasApproval => ({
  ...product, salePrice:75, previousPrice:100,
  startsAt:"2026-12-05T00:00:00Z",endsAt:"2026-12-24T00:00:00Z",
  approved:true,marginVerified:true,priceHistoryVerified:true,shopifyCheckoutVerified:true,
  verifiedAt,supplierVerifiedAt:verifiedAt,marginVerifiedAt:verifiedAt,
  checkoutVerifiedAt:verifiedAt,priceHistoryVerifiedAt:verifiedAt,stockVerifiedAt:verifiedAt,
  verifiedStockQty:5,verifiedNetProfitCHF:6,verifiedNetMarginRate:0.13,
  supplierEvidenceId:"private-audit/alltron-123",marginEvidenceId:"private-audit/margin-123",
  checkoutEvidenceId:"private-audit/checkout-123",priceHistoryEvidenceId:"private-audit/history-123",
  stockEvidenceId:"private-audit/stock-123",paymentFeeEvidenceId:"private-audit/fees-123",
});
test("complete recent evidence can display a badge without changing prices",()=>{
  assert.deepEqual(verifiedChristmasOffer(approved(),product,now),{previousPrice:100,percent:25});
});
test("fail closed on any missing approval, source evidence or freshness",()=>{
  for(const key of ["approved","marginVerified","priceHistoryVerified","shopifyCheckoutVerified"] as const){
    const row=approved();row[key]=false;
    assert.equal(verifiedChristmasOffer(row,product,now),null,key);
  }
  for(const key of ["supplierEvidenceId","marginEvidenceId","checkoutEvidenceId",
    "priceHistoryEvidenceId","stockEvidenceId","paymentFeeEvidenceId"] as const){
    const row=approved();row[key]="";assert.equal(verifiedChristmasOffer(row,product,now),null,key);
  }
  for(const key of ["verifiedAt","supplierVerifiedAt","marginVerifiedAt","checkoutVerifiedAt",
    "priceHistoryVerifiedAt","stockVerifiedAt"] as const){
    const row=approved();row[key]="2026-12-04T11:00:00Z";
    assert.equal(verifiedChristmasOffer(row,product,now),null,key);
  }
});
test("insufficient margin, profit or stock cannot display discount",()=>{
  for(const change of [{verifiedNetProfitCHF:1.99},{verifiedNetMarginRate:0.0999},
    {verifiedStockQty:0},{verifiedNetProfitCHF:Number.NaN},{verifiedNetMarginRate:1.1}]){
    assert.equal(verifiedChristmasOffer({...approved(),...change},product,now),null);
  }
});
test("reject ambiguous identity, stale or mismatched price and invalid dates",()=>{
  assert.equal(verifiedChristmasOffer(approved(),{...product,price:76},now),null);
  assert.equal(verifiedChristmasOffer(approved(),{...product,merchandiseId:"gid://other"},now),null);
  assert.equal(verifiedChristmasOffer(approved(),product,Date.parse("2026-12-24T00:00:00Z")),null);
  assert.equal(verifiedChristmasOffer({...approved(),previousPrice:75},product,now),null);
  assert.equal(verifiedChristmasOffer({...approved(),endsAt:"2026-12-04T00:00:00Z"},product,now),null);
});
