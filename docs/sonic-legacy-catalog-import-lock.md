# SONIC — Legacy Shopify catalog importer write lock

This change closes previously identified direct product/price write paths in IUMATEC's legacy Shopify/Alltron catalog tooling.

## Covered scripts

| Path | Previous risk | New default |
| --- | --- | --- |
| `scripts/sync-master-shopify.mjs` | `productSet` creates/updates product, variants, stock and price; existing write gates did not validate verified purchase economics | Dry run; reject all live productSet until reviewed per-item margin workflow |
| `scripts/sync-master-shopify-348.mjs` | Imported 348 products using live writes by default | Dry run; explicit `SYNC_DRY_RUN=false` fails before network |
| `scripts/sync-master-shopify-missing-29.mjs` | Imported 29 products using live writes by default | Dry run; explicit `SYNC_DRY_RUN=false` fails before network |
| `scripts/create-products-shopify.mjs` | Unconditionally created ACTIVE products, set price and SKU, and rewrote local catalog | Default dry run only with local count, live operations refused |
| `integrations/alltron/runBulkImport.ts` (`runBulkProductCreate`) | Starts Shopify bulk product creation without independently verified margin per item | Reject bulk product create before network |

**Scope:** Code-level default-deny within these known entry points. Not an organization-wide Shopify permission policy, nor proof that every dynamic or archived script was audited.

## What is deliberately unchanged

- No live Shopify updates, inventory/price changes, publication or supplier import was executed.
- `scripts/sync-shopify-price-stock.mjs` already rejects `--apply` without `--stock-only`, and stock permission remains separately gated. A future stock-only sync must retain that lock.
- `scripts/safe-active-price-sync.mjs` and `scripts/reconcile-shopify-prices-from-supabase.mjs` received per-variant private evidence gates in PR #28.
- Financial thresholds: margin >=10%, net profit >= CHF 2; customer shipping CHF9.90, free >=CHF99 in the active Swiss Market.
- Payment processing fees and supplier shipping costs are **still unverified**. Do not equate mere `minimumSafePrice` stored in an old JSON with actual current margin.
- Importer `scripts/sync-master-shopify.mjs` remains available to audit in dry-run; enabling product creation later requires new, independently audited per-item pricing approval and re-review, **not** deleting this lock for a fast release.

## Validation

`node --test tests/sonic-legacy-import-lock.test.mjs`

GitHub CI checks syntax and attempts to execute the legacy importers with `SYNC_DRY_RUN=false`, ensuring they fail before Shopify writes.

## Further checks

Audit any other scripts that call `productSet`, `productVariantsBulkUpdate`, `productCreate` or `bulkOperationRunMutation`, including archive/backup copies and service-triggered paths. A direct Shopify Admin user can still change product prices outside these scripts.
