import approved from "@/config/weihnachtenApprovedDeals.json";

type ApprovedDeal = {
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
};

export type ChristmasOffer = {
  sku: string;
  merchandiseId: string;
  previousPrice: number;
  percent: number;
};

function cents(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 100) : 0;
}

/**
 * Display only. Never creates or modifies Shopify prices.
 * A promotion must be separately reviewed for supplier cost, taxes,
 * fees, shipping, margin, price history and checkout parity.
 */
export function approvedChristmasOffer(product: {
  sku?: string;
  merchandiseId?: string | null;
  price: number;
}, now = Date.now()): ChristmasOffer | null {
  const sku = String(product.sku || "").trim();
  const merchandiseId = String(product.merchandiseId || "").trim();
  const currentCents = cents(product.price);
  if (!sku || !merchandiseId || !currentCents) return null;

  for (const deal of (approved.deals || []) as ApprovedDeal[]) {
    if (deal.sku !== sku || deal.merchandiseId !== merchandiseId) continue;
    if (!deal.approved || !deal.priceHistoryVerified || !deal.marginVerified ||
      !deal.shopifyCheckoutVerified) continue;

    const start = Date.parse(deal.startsAt);
    const end = Date.parse(deal.endsAt);
    const verifiedAt = Date.parse(deal.verifiedAt);
    if (![start, end, verifiedAt].every(Number.isFinite) ||
      now < start || now >= end ||
      verifiedAt > now || now - verifiedAt > 24 * 60 * 60 * 1000) continue;

    const saleCents = cents(deal.salePrice);
    const beforeCents = cents(deal.previousPrice);
    if (currentCents !== saleCents || beforeCents <= saleCents) continue;

    const percent = Math.round((100 * (beforeCents - saleCents)) / beforeCents);
    if (percent < 1 || percent > 90) continue;

    return { sku, merchandiseId, previousPrice: beforeCents / 100, percent };
  }
  return null;
}

export function hasConfiguredChristmasOffers() {
  return ((approved.deals || []) as ApprovedDeal[]).some(d => d.approved === true);
}
