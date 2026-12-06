# SONIC Pricing Engine — direct price-write gate

**Scope:** 3 known Shopify product-variant PRICE update scripts:
- `scripts/safe-active-price-sync.mjs`: gated as soon as `--apply` is requested, before Supabase/Shopify operations. Also requires per-variant evidence just before direct Shopify price mutations.
- `scripts/reconcile-shopify-prices-from-supabase.mjs`: read-only default; `--apply` now gated at startup, and every Shopify price update requires exact evidence.
- `scripts/fix-shopify-prices-by-merchandise-id.mjs`: legacy unconditional writer; now fails immediately unless explicitly authorized, and checks each target price.

**This is NOT a complete Shopify-wide price policy.** Other routines including new product creation may write prices; review those before enabling any bulk sync. The gate checks locally supplied, independently approved attestations, not source invoices or actual Shopify payment costs; someone able to forge the private approval manifest could bypass it. Guard source and approval files accordingly.

## Default-deny behavior

No environment variables = NO price writes. Read-only runs of the first two scripts still work as before.

A specially authorized run needs BOTH:
1. `IUMATEC_PRICE_WRITES_ENABLED=SIM`
2. `IUMATEC_PRIVATE_PRICE_APPROVAL_FILE` pointing to an **absolute path**, ideally outside the checked-out repository, containing a manually reviewed, private approval manifest generated from fresh supplier feeds and verified checkout fees.

**Never commit** real supplier acquisition costs, payment data, audit reports or approval files. Do not set these variables in Vercel or scheduled GitHub Actions. Never automate the `SIM` authorization.

## Manifest schema (illustrative, no actual approval)

```json
{
  "mode": "MANUAL_VERIFIED_PRICE_WRITES",
  "verifiedAt": "2026-12-06T12:00:00Z",
  "approvals": [
    {
      "sku": "EXAMPLE SKU",
      "merchandiseId": "gid://shopify/ProductVariant/12345",
      "salePriceCHF": 75,
      "approved": true,
      "marginVerified": true,
      "checkoutVerified": true,
      "paymentFeeVerified": true,
      "supplierCostVerified": true,
      "stockVerified": true,
      "priceHistoryVerified": true,
      "supplierVerifiedAt": "2026-12-06T12:00:00Z",
      "marginVerifiedAt": "2026-12-06T12:00:00Z",
      "checkoutVerifiedAt": "2026-12-06T12:00:00Z",
      "paymentFeeVerifiedAt": "2026-12-06T12:00:00Z",
      "stockVerifiedAt": "2026-12-06T12:00:00Z",
      "priceHistoryVerifiedAt": "2026-12-06T12:00:00Z",
      "supplierEvidenceId": "private/audit-supplier",
      "marginEvidenceId": "private/audit-margin",
      "checkoutEvidenceId": "private/audit-checkout",
      "paymentFeeEvidenceId": "private/audit-payment",
      "stockEvidenceId": "private/audit-stock",
      "priceHistoryEvidenceId": "private/audit-history",
      "stockQty": 5,
      "netProfitCHF": 6,
      "netMarginRate": 0.13
    }
  ]
}
```

All six verification times and the manifest time must be within the last 24h. Each actual write must match exactly one `merchandiseId` and `salePriceCHF`; where the writer supplies a SKU it must match. Margin must be at least 0.10, profit >= CHF 2 and stock >0. Opaque evidence IDs are *pointers*, not cryptographic proof. Auditors must verify the private source records themselves.

**Do not use the example to authorize any real transaction.** Customer shipping standard is CHF 9.90, free >=CHF 99, bulky CHF59 as observed in the active Swiss Market. Actual Shopify payment fees remain unavailable through this connector; avoid approving prices until verified.

Tests: `node --test tests/sonic-price-write-evidence.test.mjs`.

## SONIC batch preflight (PR under review, 6 Dec 2026)

- In the active-price sync, **all** proposed increases must match a currently ACTIVE Shopify variant with exactly matching SKU; every target price must match recent independently approved private evidence **before any Supabase or Shopify price write**. A failed item stops the entire proposed price-increase batch rather than leaving prices changed in Supabase first. Shopify variants are re-read later to detect drift.
- In Supabase → Shopify reconciliation, a variant with zero/multiple candidate SKUs, or a mismatch with the live Shopify SKU, blocks the batch before the first price mutation.
- The common evidence guard refuses any write without an explicit nonempty SKU.
- The stock-only synchronizer no longer contains a Shopify price mutation at all; its read-only price discrepancy audit is retained.

**Limitations:** A batch preflight does not create an atomic cross-system transaction. Concurrent price/cost changes after preflight can still occur; source-of-truth fees and supplier costs must be independently verified. These gates do not authorize any commercial updates by themselves. No real price write or product creation was performed.
