import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read=p=>fs.readFileSync(p,"utf8");
const candidates=JSON.parse(read("config/weihnachtenDealCandidates2026.json")).products;
const approved=JSON.parse(read("config/weihnachtenApprovedDeals.json")).deals;
const page=read("app/weihnachten/page.tsx");
const home=read("app/page.tsx");
const campaigns=read("config/seasonalCampaigns.ts");
const catalog=read("lib/christmasCatalog.ts");
test("seasonal header and homepage link to the Christmas gift guide",()=>{
 assert.match(campaigns,/id:"weihnachten-2026",enabled:true/);
 assert.match(campaigns,/title:"Weihnachten bei IUMATEC[^"]+",href:"\/weihnachten"/);
 assert.match(home,/href="\/weihnachten"/);
 assert.match(page,/id="geschenkfavoriten"/);
});
test("gift shortlist excludes duplicated identity and supplier stock anomalies",()=>{
 assert.equal(candidates.length,27);
 const blocked=["PC DE ZU TA KM5221WBKB-SWI","PC HP ZU TASTATUR 18H24AA","VI LO WEBCAM C920 REFRESH"];
 for(const sku of blocked) {
  assert.ok(candidates.some(p=>p.sku===sku));
  assert.ok(page.includes(JSON.stringify(sku)));
 }
 assert.match(page,/giftBySku\.get\(p\.sku\) === \(p\.merchandiseId \|\| p\.shopifyVariantId\)/);
 assert.match(page,/Number\(p\.stockQty \|\| 0\) > 0/);
});
test("gift guide uses dynamic priced catalog and never invents Christmas discounts",()=>{
 assert.deepEqual(approved,[]);
 assert.match(catalog,/query = query\.in\("sku", filters\.skus\.slice\(0, 24\)\)/);
 assert.match(page,/getChristmasProducts\(\{ skus: giftShortlist\.map\(p => p\.sku\) \}, 24\)/);
 assert.match(page,/price: Number\(product\.price\)/);
 assert.match(page,/Keine ungeprüften Rabatte/);
 assert.match(page,/verifiedOffers\.length > 0/);
});
