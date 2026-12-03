#!/usr/bin/env node
/**
 * IUMATEC Christmas offer auditor: READ ONLY.
 * No Shopify, Supabase or supplier API writes, and no secret access.
 * Example:
 * node scripts/audit-weihnachten-candidates.mjs \
 *   --costs=private/costs-verified.json \
 *   --assumptions=private/checkout-economics-verified.json \
 *   --output=integrations/alltron/out/weihnachten-candidates-audit.json
 *
 * Supplier input JSON array must have:
 * sku, merchandiseId, purchaseCostNetCHF, supplierVerifiedAt, sourceReference
 * Optional VAT rate per row: supplierVatRate (otherwise assumptions VAT).
 *
 * Assumptions JSON must contain:
 * verifiedAt, vatRate, paymentRate, paymentFixedCHF,
 * supplierShippingGrossCHF, customerShippingGrossCHF,
 * freeShippingFromCHF, supplierShippingIncludesVat, vatRegistered,
 * minimumMarginRate, minimumProfitCHF.
 *
 * Strict matching: both sku AND variant must match.
 * Approvals / price history are deliberately never emitted as true.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const CANDIDATES = path.join(ROOT, "config", "weihnachtenDealCandidates2026.json");
function option(name) {
  const match = process.argv.slice(2).find(a => a.startsWith("--" + name + "="));
  return match ? match.slice(name.length + 3) : null;
}
function readJson(file) {
  return JSON.parse(fs.readFileSync(path.resolve(ROOT, file), "utf8"));
}
function cents(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}
function money(n) { return Number(n.toFixed(2)); }
function asDate(value) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : NaN;
}
function assert(cond, message) { if (!cond) throw new Error(message); }
function numberField(obj, key, min, max = Infinity) {
  const n = obj[key];
  assert(typeof n === "number" && Number.isFinite(n) && n >= min && n <= max,
    "Invalid or missing " + key);
  return n;
}
function verifiedRecently(value, label) {
  const now = Date.now(), age = now - asDate(value);
  assert(Number.isFinite(age) && age >= 0 && age <= 24 * 3600 * 1000,
    label + " must be freshly verified (within 24 hours)");
}
function assumptionsCheck(a) {
  verifiedRecently(a.verifiedAt, "Checkout assumptions");
  numberField(a, "vatRate", 0, 0.3);
  numberField(a, "paymentRate", 0, 0.2);
  numberField(a, "paymentFixedCHF", 0, 20);
  numberField(a, "supplierShippingGrossCHF", 0, 1000);
  numberField(a, "customerShippingGrossCHF", 0, 1000);
  numberField(a, "freeShippingFromCHF", 0, 10000);
  numberField(a, "minimumMarginRate", 0.1, 0.95);
  numberField(a, "minimumProfitCHF", 2, 10000);
  assert(typeof a.supplierShippingIncludesVat === "boolean", "Missing supplierShippingIncludesVat");
  assert(typeof a.vatRegistered === "boolean", "Missing vatRegistered");
}
function economics(priceCHF, purchaseNetCHF, a, supplierVatRate) {
  const chargedShipping = priceCHF < a.freeShippingFromCHF ? a.customerShippingGrossCHF : 0;
  const collected = priceCHF + chargedShipping;
  const rate = supplierVatRate ?? a.vatRate;
  const paymentFee = collected * a.paymentRate + a.paymentFixedCHF;
  const deliveryCost = a.vatRegistered && a.supplierShippingIncludesVat
    ? a.supplierShippingGrossCHF / (1 + rate)
    : a.supplierShippingGrossCHF;
  const revenue = a.vatRegistered ? collected / (1 + a.vatRate) : collected;
  const purchaseCost = a.vatRegistered ? purchaseNetCHF : purchaseNetCHF * (1 + rate);
  const profit = revenue - purchaseCost - deliveryCost - paymentFee;
  return { profitCHF: money(profit), rawProfitCHF: profit, marginRate: revenue > 0 ? profit / revenue : -Infinity };
}
function safe(priceCHF, purchaseNetCHF, a, supplierVatRate) {
  const x = economics(priceCHF, purchaseNetCHF, a, supplierVatRate);
  return x.rawProfitCHF + 1e-8 >= a.minimumProfitCHF &&
    x.marginRate + 1e-8 >= a.minimumMarginRate;
}
function bestDiscount(current, cost, a, supplierVatRate) {
  // 0.05 CHF increments; at most 25% price reduction; report still requires human approval.
  const currentCents = cents(current);
  const lower = Math.max(5, Math.ceil(currentCents * 0.75 / 5) * 5);
  for (let p = lower; p < currentCents; p += 5) {
    const gross = p / 100;
    if (safe(gross, cost, a, supplierVatRate)) {
      return { simulatedPriceCHF: gross, theoreticalDiscountPercent: money((1 - gross/current) * 100), ...economics(gross, cost, a, supplierVatRate) };
    }
  }
  return null;
}
const costsFile = option("costs");
const assumptionsFile = option("assumptions");
const outputFile = option("output");
assert(costsFile && assumptionsFile && outputFile,
  "Usage: --costs=FILE --assumptions=FILE --output=FILE (all required; no production writes)");
const a = readJson(assumptionsFile);
assumptionsCheck(a);
const candidates = readJson(CANDIDATES).products;
const costs = readJson(costsFile);
assert(Array.isArray(costs), "Cost input must be an array");

const byKey = new Map(), duplicates = new Set();
for (const row of costs) {
  const key = String(row.sku || "") + "|" + String(row.merchandiseId || "");
  if (byKey.has(key)) duplicates.add(key);
  byKey.set(key, row);
}
const rows = candidates.map(c => {
  const key = c.sku + "|" + c.merchandiseId;
  const cost = byKey.get(key);
  const base = { sku: c.sku, merchandiseId: c.merchandiseId,
    title: c.title, observedPriceCHF: c.observedPriceCHF,
    approved: false, shopifyCheckoutVerified: false, priceHistoryVerified: false };
  if (!cost || duplicates.has(key)) return { ...base, status: "BLOCKED_MISSING_OR_AMBIGUOUS_COST" };
  try {
    verifiedRecently(cost.supplierVerifiedAt, "Supplier cost");
    assert(typeof cost.sourceReference === "string" && cost.sourceReference.trim(),
      "Missing supplier source reference");
    const purchase = numberField(cost, "purchaseCostNetCHF", 0.01);
    const vatRate = cost.supplierVatRate === undefined ? undefined :
      numberField(cost, "supplierVatRate", 0, 0.3);
    const current = numberField(c, "observedPriceCHF", 0.01);
    assert(Number.isInteger(c.observedInventory) && c.observedInventory > 0,
      "Not in stock at Shopify sample");
    if (!safe(current, purchase, a, vatRate)) {
      return { ...base, status: "BLOCKED_CURRENT_PRICE_BELOW_PROTECTION",
        currentEconomics: economics(current, purchase, a, vatRate) };
    }
    const proposed = bestDiscount(current, purchase, a, vatRate);
    return { ...base, status: proposed ? "REVIEW_SIMULATION_ONLY" : "BLOCKED_NO_DISCOUNT_HEADROOM",
      currentEconomics: economics(current, purchase, a, vatRate),
      proposed, supplierVerifiedAt: cost.supplierVerifiedAt };
  } catch (e) {
    return { ...base, status: "BLOCKED_UNVERIFIED_COST_OR_INPUT", reason: String(e.message || e) };
  }
});
const report = { mode: "READ_ONLY_NO_PUBLISH", createdAt: new Date().toISOString(),
  candidateCount: candidates.length, offersApproved: 0,
  reminder: "Simulations are NOT discount approvals. Recheck Shopify live price, cost, shipping, VAT and price history before applying.",
  rows };
const target = path.resolve(ROOT, outputFile);
assert(!target.startsWith(path.resolve(ROOT, "config") + path.sep),
  "Refusing to overwrite site configuration");
assert(!fs.existsSync(target), "Refusing to overwrite existing report");
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(report,null,2) + "\n", "utf8");
console.log(JSON.stringify({ output: target, count: rows.length, statuses:
  rows.reduce((acc,r) => (acc[r.status]=(acc[r.status]||0)+1, acc), {}) },null,2));
