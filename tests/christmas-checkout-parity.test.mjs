import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
test("detects existing documented shipping threshold mismatch without writes", () => {
  const report = JSON.parse(execFileSync(process.execPath, ["scripts/check-christmas-checkout-parity.mjs"], {encoding:"utf8"}));
  assert.equal(report.policyPublished.standardShippingCHF, 9.9);
  assert.equal(report.policyPublished.freeShippingFromCHF, 99);
  assert.equal(report.policyPublished.agbFreeShippingFromCHF, 99);
  assert.equal(report.status, "REVIEW_REQUIRED");
  assert.ok(report.findings.includes("MASTER_SHIPPING_THRESHOLD_MISMATCH"));
  assert.ok(report.findings.includes("AUDIT_DEFAULT_SHIPPING_THRESHOLD_MISMATCH"));
  assert.ok(report.findings.includes("PAYMENT_FEE_ASSUMPTIONS_MISMATCH"));
  assert.equal(report.discountsApproved, 0);
});
test("strict audit fails closed while payment and shipping economics disagree", () => {
  const res = spawnSync(process.execPath, ["scripts/check-christmas-checkout-parity.mjs","--strict"], {encoding:"utf8"});
  assert.equal(res.status, 1);
});
