import { normalizeSupplierOffer } from "./supplier-selector.mjs";

/**
 * Littlebit staging adapter.
 *
 * The Littlebit feed/API schema and permitted image usage have not yet been
 * verified. Callers must map their authorised data into these explicit fields.
 * This module performs no network, Shopify, Supabase or order writes.
 */
export function buildLittlebitOffer(record = {}) {
  const {
    supplierSku = "",
    ean = "",
    mpn = "",
    brand = "",
    costNet = null,
    costGross = null,
    stock = 0,
    vatRate = 0.081,
    shippingCostNet = 0,
    handlingCostNet = 0,
    deliveryDays = null,
  } = record;

  // Direct shipping must not be advertised until Littlebit confirms terms.
  return normalizeSupplierOffer({
    supplier: "littlebit",
    supplierSku,
    ean,
    mpn,
    brand,
    costNet,
    costGross,
    stock,
    vatRate,
    shippingCostNet,
    handlingCostNet,
    deliveryDays,
    directShip: false,
    raw: { source: "littlebit-staging", verified: false },
  });
}

/**
 * Fail closed until an actual file/API contract is reviewed.
 * This is intentionally never invoked by production synchronisation.
 */
export function assertLittlebitImportReady({
  feedSchemaVerified = false,
  pricingVerified = false,
  shippingTermsVerified = false,
  imageRightsVerified = false,
  productMatchingVerified = false,
} = {}) {
  const missing = Object.entries({
    feedSchemaVerified,
    pricingVerified,
    shippingTermsVerified,
    imageRightsVerified,
    productMatchingVerified,
  }).filter(([, verified]) => verified !== true).map(([field]) => field);

  if (missing.length) {
    throw new Error(`Littlebit import blocked: ${missing.join(", ")}`);
  }
  return true;
}
