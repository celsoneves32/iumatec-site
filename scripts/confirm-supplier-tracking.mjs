import dotenv from "dotenv";
import fs from "node:fs/promises";
import { planTracking } from "../integrations/suppliers/confirmed-tracking.mjs";

dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ quiet: true });

const [file, option, ...extra] = process.argv.slice(2);
if (!file || extra.length || (option && option !== "--apply")) {
  throw new Error("Usage: node scripts/confirm-supplier-tracking.mjs <private-receipt.json> [--apply]");
}
const apply = option === "--apply";
if (apply && process.env.SONIC_TRACKING_APPLY !== "true") throw new Error("Tracking apply is disabled");
const domain = process.env.SHOPIFY_STORE_DOMAIN?.trim().toLowerCase();
const version = process.env.SHOPIFY_ADMIN_API_VERSION || "2026-10";
const token = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN;
if (!domain || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain) ||
    !/^\d{4}-(01|04|07|10)$/.test(version) || !token) throw new Error("Missing Shopify Admin configuration");

async function admin(query, variables) {
  const response = await fetch(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Shopify Admin HTTP " + response.status);
  const result = await response.json();
  if (result.errors?.length || !result.data) throw new Error("Shopify Admin GraphQL error");
  return result.data;
}

const receipt = JSON.parse(await fs.readFile(file, "utf8"));
const readOrder = () => admin(`query ConfirmTracking($id: ID!) {
  order(id: $id) {
    id test cancelledAt
    fulfillments { id status trackingInfo { company number url } }
  }
}`, { id: receipt.orderId });

const { order } = await readOrder();
const plan = planTracking(receipt, order);
if (!apply || plan.status === "ALREADY_PRESENT") {
  console.log(plan.status + (apply ? "" : " (dry run)"));
} else {
  const result = await admin(`mutation ConfirmTracking($id: ID!, $tracking: FulfillmentTrackingInput!) {
    fulfillmentTrackingInfoUpdate(fulfillmentId: $id, trackingInfoInput: $tracking, notifyCustomer: false) {
      fulfillment { id }
      userErrors { message }
    }
  }`, plan.variables);
  if (result.fulfillmentTrackingInfoUpdate?.userErrors?.length ||
      result.fulfillmentTrackingInfoUpdate?.fulfillment?.id !== receipt.fulfillmentId) {
    throw new Error("Tracking update rejected by Shopify");
  }
  const current = await readOrder();
  if (planTracking(receipt, current.order).status !== "ALREADY_PRESENT") {
    throw new Error("Tracking update needs reconciliation");
  }
  console.log("TRACKING_CONFIRMED");
}
