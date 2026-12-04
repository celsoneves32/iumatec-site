import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const sku = "TA WL TASTATUR SET F03348";
const variant = "gid://shopify/ProductVariant/60122706968960";

function createFixture({ price = 19.9, oldFeed = false, staleHeader = false } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "iumatec-christmas-bridge-"));
  const pricePath = path.join(temp, "PreisdatenV2.xml");
  const articlePath = path.join(temp, "ArtikeldatenV2.xml");
  const productsPath = path.join(temp, "products.json");
  const output = path.join(temp, "out");
  const sourceDate = new Date(Date.now() - (staleHeader ? 3 * 24 * 3600 * 1000 : 3600 * 1000));
  const generationDate = [String(sourceDate.getUTCDate()).padStart(2,"0"),String(sourceDate.getUTCMonth()+1).padStart(2,"0"),sourceDate.getUTCFullYear()].join(".");
  const generationTime = [sourceDate.getUTCHours(),sourceDate.getUTCMinutes(),sourceDate.getUTCSeconds()].map(x=>String(x).padStart(2,"0")).join(":");
  const header = '<message_header generation_date="' + generationDate + '" generation_time="' + generationTime + '"/>';
  fs.writeFileSync(pricePath, '<?xml version="1.0"?><root>' + header + '<item><LITM>123456</LITM><EXPR>10.00</EXPR><INPR>10.81</INPR><ECPR>22</ECPR><VATR>8.1</VATR></item></root>');
  fs.writeFileSync(articlePath, '<?xml version="1.0"?><root>' + header + '<item><LITM>123456</LITM><LITT>' + sku + '</LITT><MITM>ABC123</MITM></item></root>');
  fs.writeFileSync(productsPath, JSON.stringify([{
    catalog_key: "LITM:123456", sku, ean: "", internal_number: "ABC123",
    price, stock_qty: 608, in_stock: true,
    merchandise_id: variant, shopify_variant_id: variant,
  }]));
  if (oldFeed) {
    const past = new Date(Date.now() - 3 * 24 * 3600 * 1000);
    fs.utimesSync(pricePath, past, past);
  }
  return {temp,pricePath,articlePath,productsPath,output};
}
function run(fix) {
  execFileSync(process.execPath, [
    "scripts/audit-alltron-current-profit.mjs", "--allow-small-fixture",
    "--christmas-cost-export", "--price-source=" + fix.pricePath,
    "--article-source=" + fix.articlePath,
    "--supabase-source=" + fix.productsPath,
    "--output-dir=" + fix.output,
  ], {cwd:root,timeout:30000,encoding:"utf8"});
  return {
    costs: JSON.parse(fs.readFileSync(path.join(fix.output,"weihnachten-candidate-costs.json"),"utf8")),
    blocked: JSON.parse(fs.readFileSync(path.join(fix.output,"weihnachten-candidate-blocked.json"),"utf8")),
  };
}
test("exports only exact variant+SKU supplier cost to private output", () => {
  const f=createFixture();
  try {
    const result=run(f);
    assert.equal(result.costs.length,1);
    assert.equal(result.costs[0].sku,sku);
    assert.equal(result.costs[0].merchandiseId,variant);
    assert.equal(result.costs[0].purchaseCostNetCHF,10);
    assert.ok(result.blocked.blocked.length>=26);
  } finally {fs.rmSync(f.temp,{recursive:true,force:true});}
});
test("blocks cost when supplier file is stale",()=>{
  const f=createFixture({oldFeed:true});
  try {
    const result=run(f);
    assert.equal(result.costs.length,0);
    assert.ok(result.blocked.blocked.some(x=>x.reason==="SUPPLIER_XML_GENERATION_STALE_OR_UNKNOWN"));
  }finally{fs.rmSync(f.temp,{recursive:true,force:true});}
});
test("blocks cost when Shopify sampled price and Supabase price disagree",()=>{
  const f=createFixture({price:25});
  try{
    const result=run(f);
    assert.equal(result.costs.length,0);
    assert.ok(result.blocked.blocked.some(x=>x.reason==="SHOPIFY_SUPABASE_PRICE_DISAGREEMENT"));
  }finally{fs.rmSync(f.temp,{recursive:true,force:true});}
});

test("blocks stale generation_date even when XML file was uploaded today",()=>{
  const f=createFixture({staleHeader:true});
  try {
    const result=run(f);
    assert.equal(result.costs.length,0);
    assert.ok(result.blocked.blocked.some(x=>x.reason==="SUPPLIER_XML_GENERATION_STALE_OR_UNKNOWN"));
  }finally{fs.rmSync(f.temp,{recursive:true,force:true});}
});
