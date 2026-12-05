import approved from "@/config/weihnachtenApprovedDeals.json";
import { verifiedChristmasOffer, type ChristmasApproval } from "./christmasDealSafety";

export type ChristmasOffer = {
  sku: string;
  merchandiseId: string;
  previousPrice: number;
  percent: number;
};

/** Display only; cannot change Shopify prices. No offers without recent,
 * documented supplier, margin, shipping/payment, stock and price-history proof. */
export function approvedChristmasOffer(product: {
  sku?: string;
  merchandiseId?: string | null;
  price: number;
}, now = Date.now()): ChristmasOffer | null {
  for (const deal of (approved.deals || []) as ChristmasApproval[]) {
    const offer = verifiedChristmasOffer(deal, product, now);
    if (offer) return {
      sku: deal.sku, merchandiseId: deal.merchandiseId, ...offer,
    };
  }
  return null;
}

export function hasConfiguredChristmasOffers() {
  return ((approved.deals || []) as ChristmasApproval[]).some(d => d.approved === true);
}
