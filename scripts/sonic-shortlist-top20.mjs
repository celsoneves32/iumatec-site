#!/usr/bin/env node
// SONIC: local shortlisting only. No API calls, no Shopify/Supabase writes.
// All results require supplier cost/stock/shipping verification before any publish.
import fs from "node:fs";
import path from "node:path";

function arg(key) {
  const x = process.argv.find(v => v.startsWith("--" + key + "="));
  return x ? x.slice(key.length + 3) : "";
}
const masterPath = arg("master");
const mapPath = arg("shopify-map");
const mapReportPath = arg("map-report");
const outPath = arg("out");
const priceAuditOutPath = arg("price-audit-out");
if (!masterPath || !mapPath || !mapReportPath || !outPath) {
  console.error("Usage: node scripts/sonic-shortlist-top20.mjs --master=PATH --shopify-map=PATH --map-report=PATH --out=PATH");
  process.exit(2);
}
const paths = [masterPath, mapPath, mapReportPath].map(p => path.resolve(p));
const output = path.resolve(outPath);
if (paths.includes(output)) throw new Error("Output would overwrite source file");
if (priceAuditOutPath && (paths.includes(path.resolve(priceAuditOutPath)) || path.resolve(priceAuditOutPath)===output)) throw new Error("Price audit output would overwrite input or shortlist");
const load = (p) => {
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw new Error("Missing file: " + p);
  return JSON.parse(fs.readFileSync(p, "utf8"));
};
const master = load(paths[0]);
const shopify = load(paths[1]);
const mapReport = load(paths[2]);
if (!Array.isArray(master) || !Array.isArray(shopify)) {
  throw new Error("Master and Shopify export must be JSON arrays");
}
if (mapReport.variants !== shopify.length ||
    mapReport.productsWithMoreThan100Variants !== 0 ||
    mapReport.variantsWithoutSku < 0 ||
    !(shopify.length > 0) ||
    !mapReport.createdAt) {
  throw new Error("Shopify export report is inconsistent or incomplete");
}
const norm = v => String(v ?? "").trim().toUpperCase().replace(/\s+/g," ");
const txt = v => String(v ?? "").trim();
const digits = v => txt(v).replace(/\D/g, "");
const money = v => {
  if (v == null || txt(v) === "") return 0;
  const n = Number(txt(v).replace(",","."));
  return Number.isFinite(n) ? n : 0;
};
const vid = v => {
  const s = txt(v);
  return /^gid:\/\/shopify\/ProductVariant\/\d+$/.test(s) ? s :
    /^\d+$/.test(s) ? "gid://shopify/ProductVariant/" + s : "";
};
const ident = p => ({
  sku:norm(p.sku || p.variantSku || p.SKU || p.partNumber),
  ean:digits(p.ean || p.barcode || p.EAN),
  variant:vid(p.merchandiseId || p.shopifyVariantId || p.variantId),
});
function inc(m,k) { if(k)m.set(k,(m.get(k)||0)+1); }
const ms = new Map(), me = new Map(), mv = new Map();
for (const p of master) {
  const i=ident(p);inc(ms,i.sku);inc(me,i.ean);inc(mv,i.variant);
}
const ss=new Map(), se=new Map(), sv=new Map();
for (const p of shopify) {
  const i=ident(p);inc(ss,i.sku);inc(se,i.ean);inc(sv,i.variant);
}
const exclusions = {};
const reject = why => { exclusions[why]=(exclusions[why]||0)+1; };
const shortlist=[];
for (const p of master) {
  const i=ident(p);
  if (i.variant || !i.sku || !i.ean || !txt(p.litm || p.alltronSku)) {reject("identity-incomplete-or-linked");continue;}
  if (ms.get(i.sku)!==1 || me.get(i.ean)!==1) {reject("master-identity-duplicate");continue;}
  if (ss.has(i.sku) || se.has(i.ean)) {reject("already-or-ambiguous-in-shopify");continue;}
  // Do not infer identity equivalence from similar product titles alone.
  if (txt(p.selectedSupplier).toLowerCase()!=="alltron" ||
      txt(p.selectedStockSupplier).toLowerCase()!=="alltron") {reject("supplier-not-proven-alltron");continue;}
  if (p.packUnitReviewRequired===true) {reject("pack-unit-manual-review");continue;}
  const title=txt(p.fullTitle || p.title || p.name);
  const description=txt(p.description || p.description2 || p.longDescription);
  const category=txt(p.iumatecCategory?.main || (typeof p.iumatecCategory==="string" ? p.iumatecCategory : "") || p.category?.main || (typeof p.category==="string" ? p.category : "") || p.rawCategory?.cat1);
  const subcategory=txt(p.iumatecCategory?.sub || p.category?.sub || p.subcategory || p.rawCategory?.cat2);
  const categoryText=(category+" "+subcategory).trim();
  const skuPrefix=i.sku.split(" ")[0];
  const coreCategory=/(computer|pc|komponent|peripher|netzwerk|network|mobile|office|business|datenspeicher|storage|smart home|gaming)/i.test(categoryText);
  const coreSku=/^(PC|NO|MON|NWSW|NW|SW|GR|SSD|HD|RAM|CPU|MB|TA|TKM|IPAD|TC|LED|SO|KAS|KA|SMA|BU|USB|NET)/.test(skuPrefix);
  if (!coreCategory && !coreSku) {reject("outside-core-technology");continue;}
  if (/(lebensmittel|food|nahrung|alkohol|tabak|tobacco|waffe|weapon|chemical|gift card|gutschein)/i.test(title+" "+categoryText)) {reject("restricted-or-out-of-scope");continue;}
  if (!title || !description || !/^https?:\/\/\S+/.test(txt(p.image || p.images?.[0]))) {reject("content-incomplete");continue;}
  const stock=money(p.stockQty ?? p.stock);
  if (!Number.isInteger(stock) || stock<3) {reject("stock-below-3");continue;}
  const price=money(p.price), minimum=money(p.minimumSafePrice);
  const costNet=money(p.purchaseCostNet);
  const vat=money(p.vat), vatRate=vat>1?vat/100:(vat>0?vat:0.081);
  if (!(price>0 && minimum>0 && price+0.001>=minimum && costNet>0) ||
      !(vatRate>=0.02 && vatRate<=0.25)) {reject("price-cost-vat-incomplete");continue;}
  if (price > costNet * 8) {reject("cost-price-outlier");continue;}
  const costGross=money(p.purchaseCostInclVat);
  if (!(costGross > 0) || Math.abs(costGross - costNet*(1+vatRate)) > Math.max(0.10,costGross*0.04)) {
    reject("supplier-cost-vat-inconsistent");continue;
  }
  // This is a conservative estimate, not the actual carrier charge.
  // Shipping and dimensions must still be verified before any draft.
  const netSales=price/(1+vatRate);
  const reserve=5.90, fee=price*0.02+0.30;
  const profit=netSales-costNet-reserve-fee;
  const margin=netSales>0?profit/netSales:0;
  if (profit<2 || margin<0.10) {reject("independent-conservative-margin-check");continue;}
  if (!category || category==="[object Object]") {reject("category-unresolved");continue;}
  // Images are not downloaded here; image/license accuracy remains unverified.
  const selected={
    litm:txt(p.litm||p.alltronSku),
    sku:i.sku,ean:i.ean,title:title.slice(0,160),
    category,subcategory,stockSnapshot:stock,sellingPriceChf:price,
    purchaseCostNetSnapshotChf:costNet,minimumSafePriceChf:minimum,
    estimatedNetProfitChf:Number(profit.toFixed(2)),
    estimatedNetMarginPct:Number((margin*100).toFixed(2)),
    image:txt(p.image || p.images?.[0]),descriptionLength:description.length,
    manualChecks:["Confirm supplier stock and net cost TODAY",
      "Confirm Swiss fulfillment and shipping fees",
      "Verify image belongs to exact Alltron LITM",
      "Check packaging, weight, battery and legal restrictions",
      "Search Shopify by SKU/EAN/title again immediately before draft creation"],
    approvalStatus:"REVIEW_ONLY_NOT_APPROVED",
  };
  const family=(()=>{
    const t=(title+" "+categoryText).toLowerCase();
    if (/monitor|bildschirm|display/.test(t) || i.sku.startsWith("MON ")) return "Monitores";
    if (/notebook|laptop|thinkpad|macbook|aspire|yoga slim|vivobook|zenbook/.test(t) || i.sku.startsWith("NO ")) return "Portateis";
    if (/ipad|tablet|surface pro/.test(t) || i.sku.startsWith("IPAD ") || i.sku.startsWith("TC ")) return "Tablets";
    if (/ssd|speicher|harddisk|festplatte|storage|memory|ram/.test(t)) return "Armazenamento";
    if (/router|switch|wlan|wifi|netzwerk|network|access point/.test(t) || i.sku.startsWith("NW")) return "Rede";
    if (/tastatur|maus|keyboard|mouse|dock|usb|adapter|kabel|headset|webcam/.test(t) || /^(TA|KA|TKM|USB) /.test(i.sku)) return "Perifericos";
    if (/aktenvernichter|drucker|scanner|office|buero/.test(t) || i.sku.startsWith("BU ")) return "Escritorio";
    if (/grafikkarte|gpu|geforce|rtx|mainboard|cpu|prozessor/.test(t) || i.sku.startsWith("GR ")) return "Componentes";
    if (/desktop|imac|all-in-one|omnistudio|prodesk/.test(t) || i.sku.startsWith("PC ")) return "Desktops";
    return "Outros";
  })();
  const brand=txt(p.brand || title.split(/\s+/)[0]).toUpperCase();
  // Prefer profitable items with some headroom above 10% margin.
  // Stock never dominates the score; high-priced products get no automatic bonus.
  const quality=margin*100*2 + Math.min(stock,20)*0.35 +
    Math.min(profit,60)*0.10 + Math.min(description.length,300)/100 -
    Math.max(0,(price-1500)/1000);
  const reference=money(p.ecpr), original=money(p.originalPrice);
  const grossCost=costGross;
  const priceToCost=price/costNet;
  const flags=[];
  // ECPR is supplier's optional reference price, NOT a binding market price.
  // High margins are signals for review, not proof of an incorrect price.
  if (margin>=0.45) flags.push("margin-at-least-45-percent");
  if (priceToCost>=2.2) flags.push("retail-over-2.2x-net-cost");
  if (reference>0 && price>=reference*1.5) flags.push("retail-at-least-1.5x-supplier-reference");
  if (original>0 && price>=original*1.5) flags.push("retail-at-least-1.5x-previous-price");
  const anomaly={
    risk:flags.length ? "REVIEW_PRICE_ANOMALY" : "NO_RULE_BASED_ANOMALY",
    reasons:flags,
    supplierReferencePriceChf:reference>0?reference:null,
    previousPriceChf:original>0?original:null,
    priceToNetCostRatio:Number(priceToCost.toFixed(2)),
    supplierGrossCostChf:grossCost,
    marketPriceVerified:false,
    realShippingCostVerified:false,
  };
  shortlist.push({ ...selected,family,brand,reviewScore:Number(quality.toFixed(2)),priceAudit:anomaly });
}
shortlist.sort((a,b)=>b.reviewScore-a.reviewScore || b.stockSnapshot-a.stockSnapshot ||
  a.sku.localeCompare(b.sku));
const selectedTop=[];
const familyCount=new Map(),brandCount=new Map();
for (const item of shortlist) {
  if (selectedTop.length>=20) break;
  if (item.priceAudit.reasons.length) continue;
  if ((familyCount.get(item.family)||0)>=4) continue;
  if ((brandCount.get(item.brand)||0)>=4) continue;
  selectedTop.push(item);
  familyCount.set(item.family,(familyCount.get(item.family)||0)+1);
  brandCount.set(item.brand,(brandCount.get(item.brand)||0)+1);
}
const priceAudit={
  generatedAt:new Date().toISOString(),
  mode:"OFFLINE_READ_ONLY_PRICE_ANOMALY_SCREEN",
  source:"Master + Shopify identity export snapshot; ECPR is supplier reference, NOT verified market price",
  assumptions:{shippingReserveChf:5.90,shippingPolicyReview:"Current store shipping CHF 9.90, free from CHF 99; actual carrier and supplier shipping not verified"},
  eligibleBeforePriceAnomalyScreen:shortlist.length,
  withRuleBasedAnomaly:shortlist.filter(x=>x.priceAudit.reasons.length>0).length,
  withoutRuleBasedAnomaly:shortlist.filter(x=>x.priceAudit.reasons.length===0).length,
  flagsCount:Object.fromEntries(["margin-at-least-45-percent","retail-over-2.2x-net-cost","retail-at-least-1.5x-supplier-reference","retail-at-least-1.5x-previous-price"].map(flag=>[flag,shortlist.filter(x=>x.priceAudit.reasons.includes(flag)).length])),
  // All 1,217 candidates available for human comparison. This file is NOT an import feed.
  candidates:shortlist.map(x=>({
    litm:x.litm,sku:x.sku,ean:x.ean,title:x.title,category:x.category,
    family:x.family,brand:x.brand,stockSnapshot:x.stockSnapshot,
    sellingPriceChf:x.sellingPriceChf,purchaseCostNetSnapshotChf:x.purchaseCostNetSnapshotChf,
    minimumSafePriceChf:x.minimumSafePriceChf,estimatedNetProfitChf:x.estimatedNetProfitChf,
    estimatedNetMarginPct:x.estimatedNetMarginPct,priceAudit:x.priceAudit,
  })),
  approvedForPublication:0,
  authorizedPriceChanges:false,
  authorizedShopifyWrites:false,
};
if (priceAuditOutPath) {
  const dst=path.resolve(priceAuditOutPath);
  fs.mkdirSync(path.dirname(dst),{recursive:true});
  fs.writeFileSync(dst,JSON.stringify(priceAudit,null,2),"utf8");
}
const report={
  createdAt:new Date().toISOString(),
  mode:"OFFLINE_READ_ONLY",
  masterRows:master.length,shopifyVariants:shopify.length,
  shopifyExportedAt:mapReport.createdAt,
  snapshotNotLive:true,
  financialAssumptions:{vat:"product vat or 8.1% fallback",paymentPercent:2,paymentFixedChf:0.30,shippingReserveChf:5.90,netMarginMinimumPercent:10,netProfitMinimumChf:2},
  consideredAfterStrictFilters:shortlist.length,
  rejectedReasons:exclusions,
  diversification:{maxPerFamily:4,maxPerBrand:4,selectedByFamily:Object.fromEntries(familyCount)},
  priceAuditSummary:{screened:priceAudit.eligibleBeforePriceAnomalyScreen,
    flagged:priceAudit.withRuleBasedAnomaly,unflagged:priceAudit.withoutRuleBasedAnomaly,
    priceAuditFile:priceAuditOutPath?path.resolve(priceAuditOutPath):null},
  top20:selectedTop,
  approvedForPublication:0,
  authorizedShopifyWrites:false,
  note:"These products are NOT confirmed new or sellable. Supplier and Shopify identity must be rechecked immediately before any controlled draft operation.",
};
fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,JSON.stringify(report,null,2),"utf8");
console.log(JSON.stringify({output,priceAuditOutput:priceAuditOutPath?path.resolve(priceAuditOutPath):null,consideredAfterStrictFilters:report.consideredAfterStrictFilters,priceAuditSummary:report.priceAuditSummary,top20:report.top20.length,exclusions,approvedForPublication:0},null,2));
