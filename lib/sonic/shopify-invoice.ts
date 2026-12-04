import { createHmac, timingSafeEqual } from "node:crypto";
import { shopChf } from "./purchase-economics.mjs";
import { toCents } from "./commercial.mjs";
import { invoiceAmountsMatch, type Invoice } from "./invoice";

type MoneyBag = { shopMoney: { amount: string; currencyCode: string } };
type Address = {
  name: string | null;
  company: string | null;
  address1: string | null;
  address2: string | null;
  zip: string | null;
  city: string | null;
  country: string | null;
  countryCodeV2: string | null;
};

export type ShopifyInvoiceOrder = {
  id: string;
  name: string;
  email: string | null;
  processedAt: string;
  test: boolean;
  cancelledAt: string | null;
  displayFinancialStatus: string;
  taxesIncluded: boolean;
  totalRefundedSet: MoneyBag;
  currentTotalPriceSet: MoneyBag;
  currentTotalTaxSet: MoneyBag;
  currentShippingPriceSet: MoneyBag;
  currentSubtotalPriceSet: MoneyBag;
  currentTaxLines: { rate: number; priceSet: MoneyBag }[];
  billingAddress: Address | null;
  shippingAddress: Address | null;
  lineItems: {
    pageInfo: { hasNextPage: boolean };
    nodes: { name: string; currentQuantity: number; quantity: number; originalTotalSet: MoneyBag }[];
  };
};

export const orderIdPattern = /^gid:\/\/shopify\/Order\/[1-9]\d{0,19}$/;
export const invoicePath = (orderId: string) => "shopify/" + orderId.split("/").pop() + ".pdf";

export function validSignature(raw: Buffer, signature: string | null, secret: string) {
  if (!signature || !/^[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
  return timingSafeEqual(createHmac("sha256", secret).update(raw).digest(), Buffer.from(signature, "base64"));
}

const money = "{ shopMoney { amount currencyCode } }";
const address = "{ name company address1 address2 zip city country countryCodeV2 }";
const query = `query SonicInvoiceOrder($id: ID!) {
  order(id: $id) {
    id name email processedAt test cancelledAt displayFinancialStatus taxesIncluded
    totalRefundedSet ${money}
    currentTotalPriceSet ${money}
    currentTotalTaxSet ${money}
    currentShippingPriceSet ${money}
    currentSubtotalPriceSet ${money}
    currentTaxLines { rate priceSet ${money} }
    billingAddress ${address}
    shippingAddress ${address}
    lineItems(first: 100) {
      pageInfo { hasNextPage }
      nodes { name currentQuantity quantity originalTotalSet ${money} }
    }
  }
}`;

export async function loadShopifyInvoiceOrder(id: string) {
  const domain = process.env.SHOPIFY_STORE_DOMAIN?.trim().toLowerCase();
  const version = process.env.SHOPIFY_ADMIN_API_VERSION || "2026-10";
  const token = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN;
  if (!domain || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain) ||
      !/^\d{4}-(01|04|07|10)$/.test(version) || !token) throw new Error("shopify_configuration");
  const response = await fetch(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query, variables: { id } }),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("shopify_http");
  const result = await response.json() as { data?: { order?: ShopifyInvoiceOrder }; errors?: unknown[] };
  if (result.errors?.length || result.data?.order?.id !== id) throw new Error("shopify_order_unavailable");
  return result.data.order;
}

type InvoiceResult = { invoice: Invoice; email: string | null } | { review: string };

export function prepareInvoice(
  order: ShopifyInvoiceOrder, seller: string[], vatNumber: string | undefined, issueDate: string,
): InvoiceResult {
  try {
    if (order.test || order.cancelledAt || order.displayFinancialStatus !== "PAID" ||
        shopChf(order.totalRefundedSet.shopMoney) > 0) return { review: "not-an-original-paid-order" };
    const recipient = order.billingAddress ?? order.shippingAddress;
    if (!recipient || !(recipient.name || recipient.company) || !recipient.address1 ||
        !recipient.zip || !recipient.city || !recipient.country ||
        order.shippingAddress?.countryCodeV2 !== "CH") return { review: "recipient-address" };
    const rawLines = order.lineItems.nodes;
    if (order.lineItems.pageInfo.hasNextPage || !rawLines.length ||
        rawLines.some(line => !line.name || !Number.isInteger(line.quantity) ||
          line.quantity <= 0 || line.quantity !== line.currentQuantity)) return { review: "order-lines-edited-or-incomplete" };
    if (!Number.isFinite(Date.parse(order.processedAt)) || !Number.isFinite(Date.parse(issueDate))) {
      return { review: "order-date" };
    }
    const taxLines = order.currentTaxLines.map(line => ({
      rate: line.rate, amount: shopChf(line.priceSet.shopMoney),
    }));
    if (taxLines.some(line => !Number.isFinite(line.rate) || line.rate < 0 || line.rate > 1)) {
      return { review: "invalid-tax-lines" };
    }
    const tax = shopChf(order.currentTotalTaxSet.shopMoney);
    if ((tax > 0 || taxLines.some(line => line.rate > 0)) && !vatNumber) return { review: "merchant-vat-number" };
    const lines = rawLines.map(line => ({
      title: line.name, quantity: line.quantity, total: shopChf(line.originalTotalSet.shopMoney),
    }));
    const subtotal = toCents(shopChf(order.currentSubtotalPriceSet.shopMoney));
    const discount = lines.reduce((sum, item) => sum + toCents(item.total), 0) - subtotal;
    if (discount < 0) return { review: "non-reconciling-subtotal" };
    const invoice: Invoice = {
      number: "IUM-" + order.id.split("/").pop(),
      orderName: order.name,
      orderDate: order.processedAt,
      date: issueDate,
      seller: vatNumber ? [...seller, "MWST-Nr. " + vatNumber] : seller,
      buyer: [recipient.company, recipient.name, recipient.address1, recipient.address2,
        recipient.zip + " " + recipient.city, recipient.country].filter(Boolean) as string[],
      taxesIncluded: order.taxesIncluded,
      taxLines,
      lines,
      shipping: shopChf(order.currentShippingPriceSet.shopMoney),
      discount: discount / 100,
      tax,
      total: shopChf(order.currentTotalPriceSet.shopMoney),
    };
    if (!invoiceAmountsMatch(invoice)) return { review: "non-reconciling-total" };
    const email = order.email?.trim();
    return { invoice, email: email && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email) ? email : null };
  } catch {
    return { review: "unsupported-order-amounts" };
  }
}
