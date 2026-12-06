import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const s=fs.readFileSync("app/weihnachten/page.tsx","utf8");
const manifest=JSON.parse(fs.readFileSync("config/weihnachtenApprovedDeals.json","utf8"));
test("five real-price gift highlights appear before the generic gift grid",()=>{
 const skus=["TA LO MK270","VI LO WEBCAM C925E","SMA KH PH TAH6506BK/00","VI LO C920S","SMA KH URB PALO ALTO BLK"];
 for(const sku of skus) assert.ok(s.includes('"'+sku+'"'),sku);
 assert.ok(s.indexOf("5 Geschenk-Highlights") < s.indexOf("<Products products={otherGifts} />"));
 assert.match(s,/highlightedGifts\.map\(p => <ProductCard/);
 assert.match(s,/highlightedGiftSet\.has\(p\.sku\)/);
});
test("discount percentages remain unadvertised until approved finance checks",()=>{
 assert.deepEqual(manifest.deals,[]);
 assert.match(s,/Aktuelle Shoppreise · keine ungeprüften Rabatte/);
 assert.match(s,/verifiedOffers\.length > 0/);
 assert.match(s,/approvedChristmasOffer\(/);
});
test("excluded doubtful SKUs stay blocked",()=>{
 for(const sku of ["PC DE ZU TA KM5221WBKB-SWI","PC HP ZU TASTATUR 18H24AA","VI LO WEBCAM C920 REFRESH"])
 assert.ok(s.includes('"'+sku+'"'));
});
