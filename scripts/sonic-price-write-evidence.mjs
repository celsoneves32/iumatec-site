import fs from "node:fs";
import path from "node:path";

/**
 * Default-deny authorization for direct Shopify price writes.
 * A private, independently reviewed approval file must match EXACT variant and price.
 * This only verifies attestations; it cannot independently audit supplier invoices.
 * Store the approval file outside git and never commit sensitive costs.
 */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const validId = (v) => typeof v === "string" && /^gid:\/\/shopify\/ProductVariant\/\d+$/.test(v);
const moneyCents = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 100) : null;
const fresh = (v, now) => {
  if (typeof v !== "string" || !v.trim()) return false;
  const stamp = Date.parse(v);
  return Number.isFinite(stamp) && stamp <= now && now - stamp <= MAX_AGE_MS;
};
const ref = (v) => typeof v === "string" && v.trim().length >= 8 && v.length <= 256;

export function assertPriceWriteRunEnabled(options = {}) {
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now();
  if (env.IUMATEC_PRICE_WRITES_ENABLED !== "SIM") {
    throw new Error("IUMATEC PRICE SAFETY: price writes disabled; read-only audit is allowed");
  }
  const filepath = String(env.IUMATEC_PRIVATE_PRICE_APPROVAL_FILE || "").trim();
  if (!filepath || !path.isAbsolute(filepath) || !fs.existsSync(filepath)) {
    throw new Error("IUMATEC PRICE SAFETY: private absolute approval file required");
  }
  const parsed = JSON.parse(fs.readFileSync(filepath, "utf8"));
  if (parsed?.mode !== "MANUAL_VERIFIED_PRICE_WRITES" || !Array.isArray(parsed.approvals) ||
    !fresh(parsed.verifiedAt, now)) {
    throw new Error("IUMATEC PRICE SAFETY: invalid or stale private manifest");
  }
  return true;
}

export function assertPriceWriteEvidence(variantId, price, sku, options = {}) {
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now();
  if (env.IUMATEC_PRICE_WRITES_ENABLED !== "SIM") {
    throw new Error("IUMATEC PRICE SAFETY: price writes disabled; read-only audit is allowed");
  }
  if (!validId(variantId) || moneyCents(price) === null || !Number.isFinite(now) ||
      typeof sku !== "string" || !sku.trim()) {
    throw new Error("IUMATEC PRICE SAFETY: exact Shopify variant and positive target price required");
  }
  const filepath = String(env.IUMATEC_PRIVATE_PRICE_APPROVAL_FILE || "").trim();
  if (!filepath || !path.isAbsolute(filepath) || !fs.existsSync(filepath)) {
    throw new Error("IUMATEC PRICE SAFETY: private absolute approval file required");
  }
  const parsed = JSON.parse(fs.readFileSync(filepath, "utf8"));
  if (parsed?.mode !== "MANUAL_VERIFIED_PRICE_WRITES" || !Array.isArray(parsed.approvals)) {
    throw new Error("IUMATEC PRICE SAFETY: invalid private approval manifest");
  }
  if (!fresh(parsed.verifiedAt, now)) {
    throw new Error("IUMATEC PRICE SAFETY: stale overall verification");
  }
  const matches = parsed.approvals.filter(row =>
    row?.merchandiseId === variantId && moneyCents(row.salePriceCHF) === moneyCents(price));
  if (matches.length !== 1) {
    throw new Error("IUMATEC PRICE SAFETY: missing or duplicate exact variant+price approval");
  }
  const row = matches[0];
  if (typeof sku === "string" && sku.trim() && row.sku !== sku.trim()) {
    throw new Error("IUMATEC PRICE SAFETY: SKU identity mismatch");
  }
  if (row.approved !== true || row.marginVerified !== true || row.checkoutVerified !== true ||
      row.paymentFeeVerified !== true || row.supplierCostVerified !== true ||
      row.stockVerified !== true || row.priceHistoryVerified !== true) {
    throw new Error("IUMATEC PRICE SAFETY: independent approvals missing");
  }
  for (const field of ["supplierVerifiedAt", "marginVerifiedAt", "checkoutVerifiedAt",
    "paymentFeeVerifiedAt", "stockVerifiedAt", "priceHistoryVerifiedAt"]) {
    if (!fresh(row[field], now)) throw new Error("IUMATEC PRICE SAFETY: stale " + field);
  }
  for (const field of ["supplierEvidenceId", "marginEvidenceId", "checkoutEvidenceId",
    "paymentFeeEvidenceId", "stockEvidenceId", "priceHistoryEvidenceId"]) {
    if (!ref(row[field])) throw new Error("IUMATEC PRICE SAFETY: missing " + field);
  }
  if (!Number.isInteger(row.stockQty) || row.stockQty < 1 ||
      typeof row.netProfitCHF !== "number" || !Number.isFinite(row.netProfitCHF) ||
      row.netProfitCHF < 2 ||
      typeof row.netMarginRate !== "number" || !Number.isFinite(row.netMarginRate) ||
      row.netMarginRate < 0.1 || row.netMarginRate > 1) {
    throw new Error("IUMATEC PRICE SAFETY: stock, net profit or margin below minimum");
  }
  return true;
}
