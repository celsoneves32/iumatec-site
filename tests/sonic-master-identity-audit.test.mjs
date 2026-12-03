import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
const script=path.resolve("scripts/sonic-audit-master-identities.mjs");
function row(id, sku, ean, stock=5, price=40, min=32){
  return {litm:"L-"+sku,sku,ean,merchandiseId:id,title:"Product "+sku,
    description:"Test product",stock,price,minimumSafePrice:min,
    images:["https://example.test/a.jpg"]};
}
function run(rows,map) {
  const d=fs.mkdtempSync(path.join(os.tmpdir(),"sonic-identity-"));
  const master=path.join(d,"master.json"),out=path.join(d,"report.json"),mp=path.join(d,"map.json");
  try{
    fs.writeFileSync(master,JSON.stringify(rows));
    if(map!==undefined)fs.writeFileSync(mp,JSON.stringify(map));
    const args=[script,"--master="+master,"--out="+out];
    if(map!==undefined)args.push("--shopify-map="+mp);
    const p=spawnSync(process.execPath,args,{encoding:"utf8",timeout:10000});
    assert.equal(p.status,0,p.stderr);
    return JSON.parse(fs.readFileSync(out,"utf8"));
  }finally{fs.rmSync(d,{recursive:true,force:true});}
}
test("never approves publication and requires independent Shopify map",()=>{
  const r=run([row("","SKU-A","7612345678901")]);
  assert.equal(r.counts.noVariantEligibleInMaster,1);
  assert.equal(r.counts.unverifiedWithoutShopifyMap,1);
  assert.equal(r.counts.prospectForManualReview,0);
  assert.equal(r.approvedForPublication,0);
});
test("separates linked eligible, blocked and prospective unlinked",()=>{
  const rs=[
    row("gid://shopify/ProductVariant/123","LINKED","7610000000001"),
    row("gid://shopify/ProductVariant/124","BLOCKED","7610000000002",0),
    row("","NEW-1","7610000000003"),
  ];
  const r=run(rs,[{merchandiseId:"gid://shopify/ProductVariant/123",sku:"LINKED",ean:"7610000000001"}]);
  assert.equal(r.counts.linkedEligibleInMaster,1);
  assert.equal(r.counts.linkedBlockedInMaster,1);
  assert.equal(r.counts.prospectForManualReview,1);
  assert.equal(r.counts.verifiedExistingViaMap,1);
  assert.equal(r.approvedForPublication,0);
});
test("blocks duplicate master EAN even when SKUs differ",()=>{
  const r=run([row("","SKU-A","7610000000003"),row("","SKU-B","7610000000003")],[]);
  assert.equal(r.counts.duplicateOrAmbiguousMasterIdentity,2);
  assert.equal(r.counts.prospectForManualReview,0);
});
test("does not mistake generic product ID for Shopify variant",()=>{
  const x=row("","SKU-A","7610000000003");x.id="12345";
  const r=run([x],[]);
  assert.equal(r.counts.noVariantInMaster,1);
});
test("blocks remote SKU ambiguity",()=>{
  const r=run([row("","SKU-A","7610000000003")],[{sku:"SKU-A"},{sku:"SKU-A"}]);
  assert.equal(r.counts.unresolvedOrConflictingIdentity,1);
  assert.equal(r.counts.prospectForManualReview,0);
});
