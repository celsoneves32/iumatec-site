import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
test("confirms CHF 99 shipping threshold parity but blocks unverified payment fees", () => {
  const report = JSON.parse(execFileSync(process.execPath, ["scripts/check-christmas-checkout-parity.mjs"], {encoding:"utf8"}));
  assert.equal(report.policyPublished.standardShippingCHF, 9.9);
  assert.equal(report.policyPublished.freeShippingFromCHF, 99);
  assert.equal(report.policyPublished.agbFreeShippingFromCHF, 99);
  assert.equal(report.status, "REVIEW_REQUIRED");
  assert.equal(report.scriptDefaults.master.freeShippingFromCHF, 99);
  assert.ok(!report.findings.includes("MASTER_SHIPPING_THRESHOLD_MISMATCH"));
  assert.equal(report.scriptDefaults.audit.freeShippingFromCHF, 99);
  assert.ok(!report.findings.includes("AUDIT_DEFAULT_SHIPPING_THRESHOLD_MISMATCH"));
  assert.ok(report.findings.includes("PAYMENT_FEE_ASSUMPTIONS_MISMATCH"));
  assert.equal(report.discountsApproved, 0);
});
test("strict audit still fails closed while payment fees disagree", () => {
  const res = spawnSync(process.execPath, ["scripts/check-christmas-checkout-parity.mjs","--strict"], {encoding:"utf8"});
  assert.equal(res.status, 1);
});
