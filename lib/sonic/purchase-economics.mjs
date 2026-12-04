import { calculateOrderEconomics, commercialRules, toCents } from "./commercial.mjs";

export function shopChf(money) {
  if (money?.currencyCode !== "CHF" || !/^\d+(?:\.\d{1,2})?$/.test(String(money.amount))) {
    throw new Error("Missing CHF Shopify amount");
  }
  return toCents(Number(money.amount)) / 100;
}

export function estimatePurchase(order, purchaseOrders) {
  try {
    const { outputVat, paymentFee, taxKnown, shippingQuotes = {} } = order.finance ?? {};
    const grossRevenue = shopChf(order.total);
    if (!taxKnown) return { status: "REVIEW", reason: "missing-order-tax" };
    const shipments = purchaseOrders.map((purchase) => {
      const quote = shippingQuotes[purchase.supplier];
      if (quote?.reference && Number.isFinite(quote.grossCost)) {
        return { grossCost: quote.grossCost, recoverableVat: 0 };
      }
      if (purchase.supplier !== "alltron" || !purchase.items.every(item => item.standardShipping === true)) {
        throw new Error("supplier-shipping-quote-required");
      }
      return { grossCost: commercialRules.alltronShipping + commercialRules.alltronDirect, recoverableVat: 0 };
    });
    const economics = calculateOrderEconomics({
      grossRevenue,
      outputVat,
      grossGoodsCost: purchaseOrders.reduce((sum, purchase) => sum + purchase.purchaseCostGross, 0),
      recoverableGoodsVat: 0,
      paymentFee: paymentFee ?? (Math.ceil((grossRevenue * commercialRules.estimatedPaymentRate +
        commercialRules.estimatedPaymentFixed) * 100 - 1e-8) / 100),
      shipments,
    });
    return { status: economics.safe ? "PASS" : "BLOCKED", ...economics };
  } catch (error) {
    return { status: "REVIEW", reason: error.message === "supplier-shipping-quote-required"
      ? error.message : "missing-or-invalid-cost-input" };
  }
}

export function reconcileOrder(order, actual) {
  if (!actual) return { status: "PENDING", reason: "supplier-invoice-and-shipping-cost-required" };
  try {
    if (!order.finance?.taxKnown || order.finance.paymentFee == null ||
        actual.orderId !== order.id || !actual.shipmentsFinal ||
        !Array.isArray(actual.lines) || !Array.isArray(actual.shipments) ||
        !actual.shipments.length || actual.lines.length !== order.items.length ||
        new Set(actual.lines.map(line => line.lineItemId)).size !== actual.lines.length ||
        new Set(actual.shipments.map(shipment => shipment.shipmentId)).size !== actual.shipments.length ||
        actual.shipments.some(shipment => !shipment.reference?.trim() || !shipment.shipmentId?.trim())) {
      throw new Error("Incomplete accounting evidence");
    }
    const costs = order.items.map((item) => {
      const line = actual.lines.find(entry => entry.lineItemId === item.lineItemId);
      if (!line?.reference?.trim() || line.quantity !== item.quantity ||
          toCents(line.recoverableVat) > toCents(line.grossCost)) {
        throw new Error("Invalid line evidence");
      }
      return line;
    });
    return {
      status: "RECONCILED",
      ...calculateOrderEconomics({
        grossRevenue: shopChf(order.total),
        outputVat: order.finance.outputVat,
        grossGoodsCost: costs.reduce((sum, line) => sum + toCents(line.grossCost), 0) / 100,
        recoverableGoodsVat: costs.reduce((sum, line) => sum + toCents(line.recoverableVat), 0) / 100,
        paymentFee: order.finance.paymentFee,
        shipments: actual.shipments,
      }),
    };
  } catch {
    return { status: "REVIEW", reason: "incomplete-or-inconsistent-accounting-evidence" };
  }
}
