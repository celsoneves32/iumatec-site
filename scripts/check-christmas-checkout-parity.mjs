#!/usr/bin/env node
/**
 * Read-only checkout parity diagnostic for IUMATEC.
 * No external API requests, no credentials, no Shopify writes.
 * --strict returns exit code 1 when public shipping differs from pricing engines.
 */
import fs from "node:fs";
import path from "node:path";
const root = process.cwd();
const src = (file) => fs.readFileSync(path.join(root, file), "utf8");
const number = (raw) => Number(raw.replace(",", "."));
const publicShipping = src("app/versand/page.tsx");
const checkoutTerms = src("app/agb/page.tsx");
const master = src("scripts/build-master-catalog.mjs");
const audit = src("scripts/audit-alltron-current-profit.mjs");
function required(text, re, label) {
  const match = text.match(re);
  if (!match) throw new Error("Cannot determine " + label + "; fail closed");
  return number(match[1]);
}
const publicRate = required(publicShipping, /Standardversand kostet CHF\s*([0-9]+(?:[.,][0-9]{1,2})?)/, "published standard shipping");
const publicThreshold = required(publicShipping, /Bestellwert von CHF\s*([0-9]+(?:[.,][0-9]{1,2})?)/, "published free shipping threshold");
const termsThreshold = required(checkoutTerms, /Ab einem Bestellwert von\s*CHF\s*([0-9]+(?:[.,][0-9]{1,2})?)/, "terms free shipping threshold");
const masterThreshold = required(master, /const FREE_SHIPPING_FROM\s*=\s*([0-9.]+)/, "master free shipping threshold");
const auditThreshold = required(audit, /const FREE_SHIPPING_FROM\s*=\s*finite\([\s\S]{0,160}?process\.env\.AUDIT_FREE_SHIPPING_FROM,\s*([0-9.]+)/, "audit default shipping threshold");
const masterPaymentRate = required(master, /const PAYMENT_RATE\s*=\s*([0-9.]+)/, "master payment rate");
const masterPaymentFixed = required(master, /const PAYMENT_FIXED\s*=\s*([0-9.]+)/, "master fixed fee");
const auditPaymentRate = required(audit, /const PAYMENT_RATE\s*=\s*finite\(process\.env\.AUDIT_PAYMENT_RATE,\s*([0-9.]+)\)/, "audit default payment rate");
const auditPaymentFixed = required(audit, /const PAYMENT_FIXED\s*=\s*finite\(process\.env\.AUDIT_PAYMENT_FIXED,\s*([0-9.]+)\)/, "audit default fixed fee");
const findings = [];
if (termsThreshold !== publicThreshold) findings.push("PUBLIC_AGB_SHIPPING_THRESHOLD_MISMATCH");
if (masterThreshold !== publicThreshold) findings.push("MASTER_SHIPPING_THRESHOLD_MISMATCH");
if (auditThreshold !== publicThreshold) findings.push("AUDIT_DEFAULT_SHIPPING_THRESHOLD_MISMATCH");
if (masterPaymentRate !== auditPaymentRate || masterPaymentFixed !== auditPaymentFixed)
  findings.push("PAYMENT_FEE_ASSUMPTIONS_MISMATCH");
const result = {
  status: findings.length ? "REVIEW_REQUIRED" : "INTERNAL_VALUES_ALIGNED_NOT_CHECKOUT_VERIFIED",
  policyPublished: { standardShippingCHF: publicRate, freeShippingFromCHF: publicThreshold, agbFreeShippingFromCHF: termsThreshold },
  scriptDefaults: {
    master: {freeShippingFromCHF: masterThreshold, paymentRate: masterPaymentRate, paymentFixedCHF: masterPaymentFixed},
    audit: {freeShippingFromCHF: auditThreshold, paymentRate: auditPaymentRate, paymentFixedCHF: auditPaymentFixed}
  },
  findings,
  discountsApproved: 0,
  reminder: "Live Shopify shipping profiles, payment fees, supplier shipping, VAT and price history require external verification. Never infer them from these defaults."
};
console.log(JSON.stringify(result, null, 2));
if (process.argv.includes("--strict") && findings.length) process.exitCode = 1;
