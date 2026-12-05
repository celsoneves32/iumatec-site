#!/usr/bin/env node
// SONIC MARKET GUARD - read-only decision support; no Shopify, Supabase or supplier API writes.
// Market comparisons and supplier costs are snapshots. NO product is auto-approved.
import fs from "node:fs";
import path from "node:path";

function flag(name) { const a=process.argv.find(x=>x.startsWith("--"+name+"=")); return a?.slice(name.length+3)||""; }
const auditPath=flag("audit"), comparisonsPath=flag("market"), outPath=flag("out");
if (!auditPath || !comparisonsPath || !outPath) {
  console.error("Usage: node scripts/sonic-market-margin-guard.mjs --audit=PATH --market=PATH --out=PATH");
  process.exit(2);
}
const inputPaths=[auditPath,comparisonsPath].map(x=>path.resolve(x));
const output=path.resolve(outPath);
if (inputPaths.includes(output)) throw new Error("Cannot overwrite input");
const load=p=>JSON.parse(fs.readFileSync(p,"utf8"));
const audit=load(inputPaths[0]), market=load(inputPaths[1]);
if (!Array.isArray(audit.candidates) || !Array.isArray(market.comparisons)) throw new Error("Invalid input shape");
if (audit.mode!=="OFFLINE_READ_ONLY_PRICE_ANOMALY_SCREEN") throw new Error("Expected offline price anomaly audit");
const norm=v=>String(v??"").trim().toUpperCase().replace(/\s+/g," ");
const n=v=>Number(v);
const round=v=>Math.round((v+Number.EPSILON)*100)/100;
function validGtin(s) {
  const x=String(s??"").trim();
  if (![8,12,13,14].includes(x.length)||! /^\d+$/.test(x)) return false;
  const arr=x.split("").map(Number), check=arr.pop();
  let sum=0;
  for(let i=arr.length-1,weight=3;i>=0;i--,weight=weight===3?1:3)sum+=arr[i]*weight;
  return (10-(sum%10))%10===check;
}
function margins(price,cost,shipping=5.90) {
  const sales=price/1.081;
  const fee=price*0.02+0.30;
  const profit=sales-cost-shipping-fee;
  return {profit:round(profit),marginPercent:round(profit/sales*100)};
}
function floor(cost,shipping=5.90) {
  // 10% profit margin on revenue net of VAT, payment fee 2% incl VAT and CHF 0.30.
  const rate=1/1.081;
  const minForMargin=(cost+shipping+0.30)/(rate*0.9-0.02);
  const minForProfit=(cost+shipping+0.30+2)/(rate-0.02);
  return round(Math.ceil(Math.max(minForMargin,minForProfit)*100)/100);
}
const byLitm=new Map();
for(const m of market.comparisons) {
  const litm=String(m.alltronLitm??"").trim();
  if(!litm || byLitm.has(litm))throw new Error("Duplicated or missing market LITM "+litm);
  byLitm.set(litm,m);
}
const results=[];const counts={};
const add=(r)=>{results.push(r);counts[r.decision]=(counts[r.decision]||0)+1;};
for(const item of audit.candidates) {
  const m=byLitm.get(String(item.litm).trim());
  const base={
    litm:String(item.litm),sku:item.sku,title:item.title,ean:item.ean,
    currentPriceChf:item.sellingPriceChf,costNetSnapshotChf:item.purchaseCostNetSnapshotChf,
    alltronStockSnapshot:item.stockSnapshot,
    marketPriceChf:m?.marketObservedPriceChf??null,
    marketSourceUrl:m?.marketSourceUrl??null,
    sourceNote:m?.sourceNote??null,
    independentMarketVerification:false,
    liveSupplierCostVerified:false,
    liveSupplierStockVerified:false,
    realShippingCostVerified:false,
    identityRevalidatedInShopify:false,
    authorizedPriceUpdate:false,authorizedShopifyDraft:false,authorizedPublication:false,
  };
  if(!validGtin(item.ean)) { add({...base,decision:"BLOCK_INVALID_GTIN",reason:"EAN/UPC failed checksum or length test"});continue; }
  if(!m) { add({...base,decision:"AWAIT_MARKET_REFERENCE",reason:"No model-specific Swiss reference supplied"});continue; }
  if(norm(m.sku)!==norm(item.sku) ||
    !Number.isFinite(n(m.alltronSnapshotCostNetChf)) ||
    Math.abs(n(m.alltronSnapshotCostNetChf)-n(item.purchaseCostNetSnapshotChf))>0.02 ||
    Math.abs(n(m.iumatecPriceChf)-n(item.sellingPriceChf))>0.02) {
    add({...base,decision:"BLOCK_IDENTITY_OR_SNAPSHOT_MISMATCH",reason:"Market reference and Alltron/Shopify snapshot do not reconcile"});continue;
  }
  const offered=n(m.marketObservedPriceChf),cost=n(item.purchaseCostNetSnapshotChf);
  if (!(offered>0 && cost>0 && /^https:\/\//i.test(String(m.marketSourceUrl??"")))) {
    add({...base,decision:"BLOCK_INVALID_MARKET_REFERENCE",reason:"Market price, cost or source missing"});continue;
  }
  const safeFloor=floor(cost);
  const simulated=margins(offered,cost);
  const delta=round((item.sellingPriceChf/offered-1)*100);
  const candidate={...base,minimumSnapshotPriceChf:safeFloor,atMarketProfitChf:simulated.profit,
    atMarketMarginPercent:simulated.marginPercent,currentAboveMarketPct:delta};
  if (offered<safeFloor-0.005) {
    add({...candidate,decision:"COST_CANNOT_MATCH_MARKET",reason:"Snapshot supplier cost cannot support market price and minimum 10% margin; DO NOT lower automatically"});
  } else if (delta>5) {
    add({...candidate,decision:"POTENTIAL_REPRICE_REQUIRES_LIVE_VERIFICATION",reason:"Mathematically possible at snapshot cost, but market offer, supplier stock/cost and real shipping remain unverified"});
  } else {
    add({...candidate,decision:"PRICE_IN_MARKET_RANGE_REQUIRES_LIVE_VERIFICATION",reason:"Snapshot price within 5% of market; still requires live checks"});
  }
}
const report={
  createdAt:new Date().toISOString(),
  mode:"OFFLINE_READ_ONLY_MARKET_MARGIN_GUARD",
  sourceAuditCreatedAt:audit.generatedAt||null,marketEvidenceCreatedAt:market.createdAtUtc||null,
  assumptions:{swissVatPercent:8.1,paymentFeePercent:2,paymentFixedChf:0.30,shippingReserveCostChf:5.90,
    customerShippingChargeChf:9.90,freeShippingFromChf:99,minimumMarginPercent:10,minimumProfitChf:2,
    note:"Shipping reserve is unverified cost, distinct from customer shipping charge; customer shipping revenue excluded."},
  auditedCandidates:audit.candidates.length,providedMarketComparisons:market.comparisons.length,
  counts,results,
  authorization:{shopifyDrafts:0,priceUpdates:0,publication:0},
  warning:"A mathematically possible reprice does not authorize any commercial write. Confirm exact SKU/GTIN, fresh Alltron cost & stock, Swiss market checkout offer, tax/fees and real shipping first.",
};
fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,JSON.stringify(report,null,2));
console.log(JSON.stringify({output,auditedCandidates:report.auditedCandidates,providedMarketComparisons:report.providedMarketComparisons,counts,authorizedWrites:0},null,2));
