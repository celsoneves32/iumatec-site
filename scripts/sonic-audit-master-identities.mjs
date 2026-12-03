#!/usr/bin/env node
// SONIC identity audit: local, read-only, NO Shopify/Supabase API access or writes.
// Output includes only statistics and an intentionally small review sample.
import fs from "node:fs";
import path from "node:path";

function arg(name) {
  const x = process.argv.find(v => v.startsWith("--" + name + "="));
  return x ? x.slice(name.length + 3) : "";
}
const masterPath = arg("master");
const mapPath = arg("shopify-map");
const outPath = arg("out");
if (!masterPath || !outPath) {
  console.error("Usage: node scripts/sonic-audit-master-identities.mjs --master=PATH --out=PATH [--shopify-map=PATH]");
  process.exit(2);
}
const master = path.resolve(masterPath);
const out = path.resolve(outPath);
if (!fs.existsSync(master) || !fs.statSync(master).isFile()) {
  throw new Error("Missing staging master: " + master);
}
if (!fs.statSync(master).size) throw new Error("Empty staging master");
if (out === master) throw new Error("Output cannot overwrite master");
if (mapPath && !fs.existsSync(path.resolve(mapPath))) {
  throw new Error("Shopify identity map requested but missing: " + mapPath);
}
const txt = v => String(v ?? "").trim();
const norm = v => txt(v).toUpperCase().replace(/\s+/g," ");
const digits = v => txt(v).replace(/\D/g, "");
const money = v => {
  const n = Number(txt(v).replace(",","."));
  return Number.isFinite(n) ? n : 0;
};
const variant = v => {
  const s = txt(v);
  return /^gid:\/\/shopify\/ProductVariant\/\d+$/.test(s) ? s :
    /^\d+$/.test(s) ? "gid://shopify/ProductVariant/" + s : "";
};
const array = (p, label) => {
  const o = JSON.parse(fs.readFileSync(p, "utf8"));
  if (Array.isArray(o)) return o;
  for (const k of ["products","variants","rows","items","data"]) if (Array.isArray(o?.[k])) return o[k];
  throw new Error(label + " is not an array");
};
function identity(p) {
  return {
    id: variant(p.merchandiseId || p.shopifyVariantId || p.shopify_variant_id ||
      p.merchandise_id || p.variantId || (/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(txt(p.id)) ? p.id : "")),
    sku: norm(p.sku || p.variantSku || p.SKU || p.partNumber),
    ean: digits(p.ean || p.barcode || p.EAN),
  };
}
function put(map, value) {
  if (value) map.set(value, (map.get(value) || 0) + 1);
}
function images(p) {
  return [p.image, p.imageUrl, ...(Array.isArray(p.images) ? p.images : []),
    ...(Array.isArray(p.imageUrls) ? p.imageUrls : [])]
    .some(v => typeof v === "string" && /^https?:\/\/\S+$/i.test(v.trim()));
}
function checks(p) {
  const price = money(p.price);
  const minimum = money(p.minimumSafePrice);
  const stock = money(p.stockQty ?? p.stock);
  const failures = [];
  if (!(stock > 0) || !Number.isInteger(stock)) failures.push("stock-invalid-or-zero");
  if (!(price > 0)) failures.push("price-missing");
  if (!(minimum > 0)) failures.push("minimum-safe-price-missing");
  if (price > 0 && minimum > 0 && price + 0.001 < minimum) failures.push("below-minimum-safe-price");
  if (!images(p)) failures.push("image-missing");
  if (!txt(p.title || p.fullTitle || p.name)) failures.push("title-missing");
  if (!txt(p.description || p.description2 || p.longDescription)) failures.push("description-missing");
  if (!txt(p.litm || p.alltronSku)) failures.push("alltron-id-missing");
  return failures;
}
const masterRows = array(master, "Master");
const local = new Map(), localEan = new Map(), localIds = new Map();
for (const p of masterRows) {
  const i = identity(p);
  put(local, i.sku); put(localEan, i.ean); put(localIds, i.id);
}
const hasMap = Boolean(mapPath);
const mapRows = hasMap ? array(path.resolve(mapPath), "Shopify map") : [];
const remote = { id:new Map(), sku:new Map(), ean:new Map() };
for (const row of mapRows) {
  const i = identity(row);
  put(remote.id, i.id); put(remote.sku, i.sku); put(remote.ean, i.ean);
}
const counts = {
  masterRows: masterRows.length,
  linkedVariantInMaster: 0,
  linkedEligibleInMaster: 0,
  linkedBlockedInMaster: 0,
  noVariantInMaster: 0,
  noVariantEligibleInMaster: 0,
  noVariantBlockedInMaster: 0,
  duplicateOrAmbiguousMasterIdentity: 0,
  verifiedExistingViaMap: 0,
  unresolvedOrConflictingIdentity: 0,
  prospectForManualReview: 0,
  unverifiedWithoutShopifyMap: 0,
  blockedByCatalogRules: 0,
};
const reasons = {};
const samples = { existing:[], blocked:[], review:[], ambiguous:[] };
function sample(bucket, row, i, failures) {
  if (samples[bucket].length >= 15) return;
  samples[bucket].push({
    litm:txt(row.litm || row.alltronSku), sku:i.sku, ean:i.ean, variantId:i.id,
    title:txt(row.title || row.fullTitle || row.name).slice(0,120), reasons: failures,
  });
}
for (const p of masterRows) {
  const i = identity(p);
  const failed = checks(p);
  const eligible = failed.length === 0;
  if (i.id) {
    counts.linkedVariantInMaster++;
    if (eligible) counts.linkedEligibleInMaster++;
    else counts.linkedBlockedInMaster++;
  } else {
    counts.noVariantInMaster++;
    if (eligible) counts.noVariantEligibleInMaster++;
    else counts.noVariantBlockedInMaster++;
  }
  if (!eligible) {
    counts.blockedByCatalogRules++;
    for (const reason of failed) reasons[reason] = (reasons[reason] || 0) + 1;
    sample("blocked", p, i, failed);
    continue;
  }
  const masterCollision =
    (i.id && localIds.get(i.id) > 1) ||
    (i.sku && local.get(i.sku) > 1) ||
    (i.ean && localEan.get(i.ean) > 1);
  if (masterCollision) {
    counts.duplicateOrAmbiguousMasterIdentity++;
    sample("ambiguous",p,i,["master-identity-duplicate"]);
    continue;
  }
  if (!hasMap) {
    counts.unverifiedWithoutShopifyMap++;
    sample("review",p,i,["shopify-map-not-supplied"]);
    continue;
  }
  const matchingId = i.id ? remote.id.get(i.id) || 0 : 0;
  const matchingSku = i.sku ? remote.sku.get(i.sku) || 0 : 0;
  const matchingEan = i.ean ? remote.ean.get(i.ean) || 0 : 0;
  if (matchingId > 1 || matchingSku > 1 || matchingEan > 1 ||
      (i.id && !matchingId && (matchingSku || matchingEan))) {
    counts.unresolvedOrConflictingIdentity++;
    sample("ambiguous",p,i,["shopify-identity-conflict"]);
  } else if (matchingId || matchingSku || matchingEan) {
    counts.verifiedExistingViaMap++;
    sample("existing",p,i,[]);
  } else if (i.id || (!i.sku && !i.ean)) {
    // A variant ID absent from the map is not proof of a new product.
    counts.unresolvedOrConflictingIdentity++;
    sample("ambiguous",p,i,[i.id ? "master-variant-not-found-in-map" : "missing-match-key"]);
  } else {
    counts.prospectForManualReview++;
    sample("review",p,i,["not-found-in-map-manual-check-required"]);
  }
}
const report = {
  generatedAt:new Date().toISOString(),
  mode:"READ_ONLY_NO_NETWORK_NO_COMMERCIAL_WRITES",
  master,
  masterBytes:fs.statSync(master).size,
  shopifyMap:mapPath ? path.resolve(mapPath) : null,
  shopifyMapProvided:hasMap,
  shopifyMapRows:mapRows.length,
  counts,
  rejectionReasons:reasons,
  samples,
  warnings:[
    "Master-linked variant IDs are not independently verified without a current Shopify export.",
    "Missing from the Shopify map does not prove a product can be published.",
    "minimumSafePrice can originate from the same pricing logic as price; recheck true supplier cost, VAT, fees, shipping, pack size, image and fulfillment.",
    "The audit cannot prove that the local master or Shopify map is current or complete.",
  ],
  authorizedShopifyWrites: false,
  authorizedSupabaseWrites: false,
  approvedForPublication: 0,
};
fs.mkdirSync(path.dirname(out),{recursive:true});
fs.writeFileSync(out,JSON.stringify(report,null,2),"utf8");
console.log(JSON.stringify({report:out,counts,warnings:report.warnings,approvedForPublication:0},null,2));
