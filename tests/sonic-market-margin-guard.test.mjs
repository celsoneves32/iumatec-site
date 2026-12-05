import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
const script=path.resolve("scripts/sonic-market-margin-guard.mjs");
const base=(litm,sku,ean,price,cost)=>({
  litm,sku,ean,title:sku,sellingPriceChf:price,purchaseCostNetSnapshotChf:cost,stockSnapshot:10,
});
const comparison=(p,market)=>({alltronLitm:p.litm,sku:p.sku,alltronSnapshotCostNetChf:p.purchaseCostNetSnapshotChf,
  iumatecPriceChf:p.sellingPriceChf,marketObservedPriceChf:market,marketSourceUrl:"https://example.ch/item",
});
function run(items,comps){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sonic-market-"));
 try{
  const a=path.join(dir,"audit.json"),m=path.join(dir,"market.json"),out=path.join(dir,"out.json");
  fs.writeFileSync(a,JSON.stringify({mode:"OFFLINE_READ_ONLY_PRICE_ANOMALY_SCREEN",candidates:items}));
  fs.writeFileSync(m,JSON.stringify({comparisons:comps}));
  const r=spawnSync(process.execPath,[script,"--audit="+a,"--market="+m,"--out="+out],{encoding:"utf8"});
  return {r,report:fs.existsSync(out)?JSON.parse(fs.readFileSync(out,"utf8")):null};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
test("ASRock cannot match observed 159.90 with snapshot floor",()=>{
 const p=base("2245457","MON AR PG27QFT1B","4710483944864",259,133.87);
 const {r,report}=run([p],[comparison(p,159.90)]);
 assert.equal(r.status,0,r.stderr);
 assert.equal(report.results[0].decision,"COST_CANNOT_MATCH_MARKET");
 assert.ok(report.results[0].minimumSnapshotPriceChf>159.90);
 assert.equal(report.authorization.priceUpdates,0);
});
test("Cherry is potential reprice but NOT approved",()=>{
 const p=base("104214","TA CHE G84-5500LUMCH-0","4025112072710",207.1,101.36);
 const {r,report}=run([p],[comparison(p,135.85)]);
 assert.equal(r.status,0,r.stderr);
 assert.equal(report.results[0].decision,"POTENTIAL_REPRICE_REQUIRES_LIVE_VERIFICATION");
 assert.equal(report.results[0].authorizedPriceUpdate,false);
 assert.equal(report.results[0].authorizedShopifyDraft,false);
});
test("unknown market reference never becomes approved",()=>{
 const p=base("3","SKU","4710483944864",50,15);
 const {report}=run([p],[]);
 assert.equal(report.results[0].decision,"AWAIT_MARKET_REFERENCE");
});
test("rejects malformed EAN and mismatching sku/cost",()=>{
 const bad=base("1","BAD","601",250,100);
 const changed=base("2","OTHER","4025112072710",250,100);
 const marketRef=comparison(changed,210);marketRef.sku="NOT SAME";
 const {report}=run([bad,changed],[marketRef]);
 assert.equal(report.results[0].decision,"BLOCK_INVALID_GTIN");
 assert.equal(report.results[1].decision,"BLOCK_IDENTITY_OR_SNAPSHOT_MISMATCH");
});
test("market within 5 percent stays review-only",()=>{
 const p=base("1","TEST","4025112072710",140,70);
 const {report}=run([p],[comparison(p,139)]);
 assert.equal(report.results[0].decision,"PRICE_IN_MARKET_RANGE_REQUIRES_LIVE_VERIFICATION");
 assert.equal(report.authorization.publication,0);
});
test("rejects duplicate LITM in market evidence",()=>{
 const p=base("1","TEST","4025112072710",140,70);const c=comparison(p,139);
 const {r}=run([p],[c,c]);assert.notEqual(r.status,0);
});
