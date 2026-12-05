const orderId = /^gid:\/\/shopify\/Order\/[1-9]\d*$/;
const fulfillmentId = /^gid:\/\/shopify\/Fulfillment\/[1-9]\d*$/;

export function planTracking(receipt, order) {
  if (!orderId.test(receipt?.orderId) || !fulfillmentId.test(receipt?.fulfillmentId) ||
      !["alltron", "also"].includes(receipt.supplier) || !receipt.reference?.trim() ||
      !receipt.company?.trim() || !Array.isArray(receipt.packages) ||
      !receipt.packages.length || receipt.packages.length > 20) {
    throw new Error("Missing shipment evidence");
  }
  const packages = new Map();
  for (const entry of receipt.packages) {
    const number = entry.number?.trim();
    const url = new URL(entry.url);
    if (!number || !/^[a-zA-Z0-9 ._/-]{1,100}$/.test(number) || packages.has(number) ||
        url.protocol !== "https:" || url.username || url.password) {
      throw new Error("Invalid or duplicate tracking details");
    }
    packages.set(number, url.toString());
  }
  if (order?.id !== receipt.orderId || order.test || order.cancelledAt) {
    throw new Error("Receipt does not match an active order");
  }
  const fulfillment = order.fulfillments.find(entry => entry.id === receipt.fulfillmentId);
  if (!fulfillment || fulfillment.status !== "SUCCESS") throw new Error("Confirmed Shopify fulfillment required");

  const company = receipt.company.trim();
  const existing = fulfillment.trackingInfo;
  if (existing.length) {
    const equal = existing.length === packages.size && existing.every(entry =>
      entry.company === company && packages.get(entry.number) === entry.url);
    if (!equal) throw new Error("Existing Shopify tracking conflicts with the receipt");
    return { status: "ALREADY_PRESENT" };
  }
  return {
    status: "READY",
    variables: {
      id: receipt.fulfillmentId,
      tracking: { company, numbers: [...packages.keys()], urls: [...packages.values()] },
    },
  };
}
