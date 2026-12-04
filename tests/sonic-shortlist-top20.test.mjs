import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
const script=path.resolve("scripts/sonic-shortlist-top20.mjs");
const good=(sku,ean,litm)=>({
  sku,ean,litm,title:"Lenovo USB-C Computer Adapter",description:"Quality notebook USB-C adapter with cable",
  image:"https://example.test/adapter.jpg",stockQty:12,price:80,minimumSafePrice:70,
  purchaseCostNet:55,purchaseCostInclVat:59.455,vat:0.081,selectedSupplier:"alltron",selectedStockSupplier:"alltron",
  packUnitReviewRequired:false,iumatecCategory:"Computer",
});
function run(rows,map=[],extra={}){
  const d=fs.mkdtempSync(path.join(os.tmpdir(),"sonic-shortlist-"));
  try{
    const master=path.join(d,"master.json"),shopify=path.join(d,"map.json"),mapReport=path.join(d,"map-report.json"),out=path.join(d,"top20.json");
    fs.writeFileSync(master,JSON.stringify(rows));fs.writeFileSync(shopify,JSON.stringify(map));
    fs.writeFileSync(mapReport,JSON.stringify({
      createdAt:new Date().toISOString(),variants:map.length,
      productsWithMoreThan100Variants:0,variantsWithoutSku:0,...extra,
    }));
    const r=spawnSync(process.execPath,[script,
      "--master="+master,"--shopify-map="+shopify,"--map-report="+mapReport,"--out="+out],
      {encoding:"utf8",timeout:10000});
    return {r,report:fs.existsSync(out)?JSON.parse(fs.readFileSync(out,"utf8")):null};
  }finally{fs.rmSync(d,{recursive:true,force:true});}
}
test("a single novel candidate is shortlisted but never approved",()=>{
  const {r,report}=run([good("NO LE ADAPTER A","7610000000001","1234")],[{sku:"EXISTING",barcode:"7610000009999",variantId:"gid://shopify/ProductVariant/900"}]);
  assert.equal(r.status,0,r.stderr);
  assert.equal(report.top20.length,1);
  assert.equal(report.top20[0].approvalStatus,"REVIEW_ONLY_NOT_APPROVED");
  assert.equal(report.approvedForPublication,0);
  assert.equal(report.authorizedShopifyWrites,false);
});
test("rejects SKU already in Shopify",()=>{
  const {report}=run([good("NO LE ADAPTER A","7610000000001","1234")],
    [{sku:"NO LE ADAPTER A",barcode:"7610000009999"}]);
  assert.equal(report.top20.length,0);
});
test("rejects duplicated master EAN and ambiguous identity",()=>{
  const {report}=run([good("NO LE ADAPTER A","7610000000001","1234"),
    good("NO LE ADAPTER B","7610000000001","1235")],[{sku:"OTHER"}]);
  assert.equal(report.top20.length,0);
});
test("rejects negative margins or pack risk",()=>{
  const a=good("NO LE ADAPTER A","7610000000001","1234");a.purchaseCostNet=78;
  const b=good("NO LE ADAPTER B","7610000000002","1235");b.packUnitReviewRequired=true;
  const {report}=run([a,b],[{sku:"OTHER"}]);
  assert.equal(report.top20.length,0);
});
test("requires complete Shopify map",()=>{
  const {r}=run([good("NO LE ADAPTER A","7610000000001","1234")],[{sku:"OTHER"}],
    {productsWithMoreThan100Variants:1});
  assert.notEqual(r.status,0);
});
test("does not select items lacking a confirmed Alltron supplier",()=>{
  const x=good("NO LE ADAPTER A","7610000000001","1234");x.selectedStockSupplier="also";
  const {report}=run([x],[{sku:"OTHER"}]);
  assert.equal(report.top20.length,0);
});

test("normalizes nested category objects into human-readable strings",()=>{
  const x=good("NO LE ADAPTER A","7610000000001","1234");
  x.iumatecCategory={main:"Computer",sub:"Zubehoer"};
  const {r,report}=run([x],[{sku:"OTHER"}]);
  assert.equal(r.status,0,r.stderr);
  assert.equal(report.top20[0].category,"Computer");
  assert.equal(report.top20[0].subcategory,"Zubehoer");
  assert.notEqual(report.top20[0].category,"[object Object]");
});
test("blocks inconsistent gross/net supplier costs",()=>{
  const x=good("NO LE ADAPTER A","7610000000001","1234");
  x.purchaseCostInclVat=10;
  const {report}=run([x],[{sku:"OTHER"}]);
  assert.equal(report.top20.length,0);
  assert.equal(report.rejectedReasons["supplier-cost-vat-inconsistent"],1);
});
test("limits top20 concentration per family and brand",()=>{
  const rows=Array.from({length:14},(_,i)=>{
    const x=good("NO LE ADAPTER "+i,String(7610000000000+i),"L"+i);
    x.title="Lenovo ThinkPad notebook "+i;
    return x;
  });
  const {r,report}=run(rows,[{sku:"OTHER"}]);
  assert.equal(r.status,0,r.stderr);
  assert.equal(report.top20.length,4);
  assert.equal(report.diversification.selectedByFamily.Portateis,4);
});

test("flags inflated prices without approving changes",()=>{
  const x=good("NO LE ADAPTER A","7610000000001","1234");
  x.price=239;x.minimumSafePrice=70;x.purchaseCostNet=52.08;x.purchaseCostInclVat=56.29848;x.ecpr=80;x.originalPrice=90;
  const {r,report}=run([x],[{sku:"OTHER"}]);
  assert.equal(r.status,0,r.stderr);
  assert.equal(report.consideredAfterStrictFilters,1);
  assert.equal(report.priceAuditSummary.flagged,1);
  assert.equal(report.top20.length,0);
  assert.equal(report.approvedForPublication,0);
});
test("does not mistake supplier ECPR for a verified market price",()=>{
  const x=good("NO LE ADAPTER A","7610000000001","1234");x.ecpr=90;
  const {r,report}=run([x],[{sku:"OTHER"}]);
  assert.equal(r.status,0,r.stderr);
  assert.equal(report.priceAuditSummary.unflagged,1);
  assert.equal(report.top20.length,1);
});
