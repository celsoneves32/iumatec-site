/**
 * Fail-closed, display-only evidence gate for Christmas offers.
 * The public manifest contains non-sensitive attestations and opaque audit IDs,
 * NEVER supplier costs. No checkout or Shopify writes take place here.
 */
export type ChristmasApproval = {
  sku: string;
  merchandiseId: string;
  salePrice: number;
  previousPrice: number;
  startsAt: string;
  endsAt: string;
  verifiedAt: string;
  approved: boolean;
  priceHistoryVerified: boolean;
  marginVerified: boolean;
  shopifyCheckoutVerified: boolean;
  supplierVerifiedAt?: string;
  marginVerifiedAt?: string;
  checkoutVerifiedAt?: string;
  priceHistoryVerifiedAt?: string;
  stockVerifiedAt?: string;
  verifiedStockQty?: number;
  verifiedNetProfitCHF?: number;
  verifiedNetMarginRate?: number;
  supplierEvidenceId?: string;
  marginEvidenceId?: string;
  checkoutEvidenceId?: string;
  priceHistoryEvidenceId?: string;
  stockEvidenceId?: string;
  paymentFeeEvidenceId?: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const amountCents = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0
    ? Math.round(v * 100) : 0;
const evidence = (v: unknown): boolean =>
  typeof v === "string" && v.trim().length >= 8 && v.length <= 256;
function fresh(value: unknown, now: number): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms <= now && now - ms <= DAY_MS;
}
export function verifiedChristmasOffer(
  deal: ChristmasApproval,
  product: {sku?: string; merchandiseId?: string | null; price: number},
  now = Date.now(),
): {previousPrice: number; percent: number} | null {
  if (!Number.isFinite(now) || now < 0 ||
    !product.sku || !product.merchandiseId ||
    deal.sku !== product.sku || deal.merchandiseId !== product.merchandiseId) return null;
  if (deal.approved !== true || deal.marginVerified !== true ||
    deal.priceHistoryVerified !== true || deal.shopifyCheckoutVerified !== true) return null;
  if (![deal.verifiedAt, deal.supplierVerifiedAt, deal.marginVerifiedAt,
      deal.checkoutVerifiedAt, deal.priceHistoryVerifiedAt, deal.stockVerifiedAt]
      .every(v => fresh(v, now))) return null;
  if (![deal.supplierEvidenceId, deal.marginEvidenceId, deal.checkoutEvidenceId,
      deal.priceHistoryEvidenceId, deal.stockEvidenceId, deal.paymentFeeEvidenceId]
      .every(evidence)) return null;
  if (!Number.isInteger(deal.verifiedStockQty) || deal.verifiedStockQty! <= 0 ||
    typeof deal.verifiedNetProfitCHF !== "number" ||
    !Number.isFinite(deal.verifiedNetProfitCHF) ||
    deal.verifiedNetProfitCHF < 2 ||
    typeof deal.verifiedNetMarginRate !== "number" ||
    !Number.isFinite(deal.verifiedNetMarginRate) ||
    deal.verifiedNetMarginRate < 0.1 || deal.verifiedNetMarginRate > 1) return null;
  const start = Date.parse(deal.startsAt);
  const end = Date.parse(deal.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) ||
      start >= end || now < start || now >= end) return null;
  const sale = amountCents(deal.salePrice);
  const previous = amountCents(deal.previousPrice);
  if (!sale || previous <= sale || amountCents(product.price) !== sale) return null;
  const pct = Math.round(100 * (previous - sale) / previous);
  return pct >= 1 && pct <= 90 ? {previousPrice: previous / 100, percent: pct} : null;
}
