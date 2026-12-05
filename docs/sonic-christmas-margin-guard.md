# SONIC Margin Guard — Christmas 2026

**Scope:** only public display of discount badges and struck-through reference prices. This is **not** a Shopify Admin price-write policy. It does not update products, suppliers, stock, shipping or payments.

The Christmas approval manifest remains empty. No deals are approved.

## Approval checklist (all must be documented)

- Exact current Shopify `sku`, `merchandiseId` and selling price; approved `salePrice` must match the displayed price.
- Fresh (<24h) supplier feed cost, stock >0, checkout/shipping, payment-fee and VAT verification.
- Fresh (<24h) independent margin calculation: `verifiedNetMarginRate >= 0.10` and `verifiedNetProfitCHF >= 2.00`; calculations must cover purchase cost, Swiss tax treatment, supplier/customer shipping, payment fee and fixed cost. **The displayed fields are attestations only; financial evidence stays in private audit storage.**
- Approved reference price and applicable historical-price compliance.
- For each item: `supplierVerifiedAt`, `marginVerifiedAt`, `checkoutVerifiedAt`, `priceHistoryVerifiedAt`, `stockVerifiedAt`, and the umbrella `verifiedAt`. All timestamps must be ISO dates within 24h, not in the future.
- Six opaque, non-sensitive pointers to privately retained audit records: `supplierEvidenceId`, `marginEvidenceId`, `checkoutEvidenceId`, `priceHistoryEvidenceId`, `stockEvidenceId`, `paymentFeeEvidenceId`. Do not include purchase prices, personal data or credentials in these IDs.
- `verifiedStockQty` must be a positive integer. `approved`, `marginVerified`, `shopifyCheckoutVerified`, `priceHistoryVerified` must explicitly be `true`.
- Promotion window valid, with sale price lower than validated reference price.

A reviewer must independently validate the audit record before marking the flags true. The guard checks completeness, freshness, product identity and minimum attestations; **it cannot establish the authenticity of audit evidence itself**, or stop a direct Shopify Admin write. Keep the independent Pricing Engine margin guard in force.

## Known blockers (6 Dec 2026)

- Real Shopify payment fees are not readable with existing connector permissions; do not mark `paymentFeeEvidenceId` valid from the assumed 2% + CHF 0.30 or 3.15% + CHF 0.35.
- Latest supplied Alltron cost feed generated 2 Dec 2026: older than 24h.
- Shopify Markets Swiss shipping config: standard CHF 9.90, free >=CHF 99, bulky CHF 59 (verified through read-only Admin GraphQL); historical merchant-owned profile says CHF49 but is not governing checkout while market-driven shipping is active.
- Avoid presenting 25% theoretical discount as actual price reduction before reference-price verification.

## Read-only checks

`npx tsx --test tests/christmas-margin-evidence.test.ts`

CI runs on PRs touching the Christmas guard. Do not copy private supplier data to GitHub.
