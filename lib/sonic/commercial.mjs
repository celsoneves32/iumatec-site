export const commercialRules = Object.freeze({
  customerShipping: 9.90,
  freeShippingFrom: 99,
  minimumProfit: 2,
  minimumMargin: 0.10,
  alltronShipping: 5.90,
  alltronDirect: 3,
  estimatedPaymentRate: 0.02,
  estimatedPaymentFixed: 0.30,
});

export function recentSupplierSnapshot(observedAtMs, now = Date.now()) {
  return typeof observedAtMs === "number" && observedAtMs <= now &&
    now - observedAtMs <= 36 * 3600_000;
}

export function toCents(amount) {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 ||
      !Number.isSafeInteger(Math.round(amount * 100))) {
    throw new Error("Invalid CHF amount");
  }
  return Math.round((amount + Number.EPSILON) * 100);
}

export function standardShipping(subtotal, country = "CH") {
  const cents = toCents(subtotal);
  if (country !== "CH") return null;
  return cents === 0 || cents >= commercialRules.freeShippingFrom * 100
    ? 0
    : commercialRules.customerShipping;
}

export function calculateOrderEconomics(order) {
  const revenue = toCents(order.grossRevenue);
  const outputVat = toCents(order.outputVat);
  const goods = toCents(order.grossGoodsCost);
  const goodsVat = toCents(order.recoverableGoodsVat);
  const fee = toCents(order.paymentFee);
  if (outputVat > revenue || goodsVat > goods) throw new Error("Invalid VAT amount");
  const logistics = order.shipments.reduce((sum, shipment) => {
    const gross = toCents(shipment.grossCost);
    const vat = toCents(shipment.recoverableVat);
    if (vat > gross) throw new Error("Invalid shipment VAT");
    return sum + gross - vat;
  }, 0);
  const net = revenue - outputVat;
  const profit = net - (goods - goodsVat) - logistics - fee;
  return {
    netRevenue: net / 100,
    logistics: logistics / 100,
    profit: profit / 100,
    margin: net > 0 ? profit / net : 0,
    safe: net > 0 && profit >= toCents(commercialRules.minimumProfit) &&
      profit * 100 >= net * (commercialRules.minimumMargin * 100),
  };
}

export function protectedProductPrice({ currentPrice, costNet, vatRate, supplierShipping }) {
  const rules = commercialRules;
  const cost = Math.ceil(costNet * 100 - 1e-8) / 100;
  const shipping = Math.ceil(supplierShipping * 100 - 1e-8) / 100;
  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 1 || !(cost > 0)) {
    throw new Error("Invalid pricing inputs");
  }
  toCents(cost);
  toCents(shipping);

  function check(price, shippingCharged) {
    // Conservatively round estimated VAT and fees up. Shipping carries the same VAT
    // assumption as the product for this catalogue calculation.
    const grossRevenue = (toCents(price) + toCents(shippingCharged)) / 100;
    return calculateOrderEconomics({
      grossRevenue,
      outputVat: Math.ceil(grossRevenue * vatRate / (1 + vatRate) * 100 - 1e-8) / 100,
      grossGoodsCost: cost,
      recoverableGoodsVat: 0,
      paymentFee: Math.ceil((grossRevenue * rules.estimatedPaymentRate +
        rules.estimatedPaymentFixed) * 100 - 1e-8) / 100,
      shipments: [{ grossCost: shipping, recoverableVat: 0 }],
    }).safe;
  }

  function floorFor(shippingCharged, lowerBound) {
    const baseCost = cost + shipping + rules.estimatedPaymentFixed;
    const minimumByMargin = baseCost /
      ((1 - rules.minimumMargin) / (1 + vatRate) - rules.estimatedPaymentRate) - shippingCharged;
    const minimumByProfit = (baseCost + rules.minimumProfit) /
      (1 / (1 + vatRate) - rules.estimatedPaymentRate) - shippingCharged;
    let cents = Math.ceil(Math.max(minimumByMargin, minimumByProfit, lowerBound) * 20 - 1e-8) * 5;
    while (!check(cents / 100, shippingCharged)) cents += 5;
    return { minimumSafe: cents / 100, minimumByMargin, minimumByProfit };
  }

  const paidShippingFloor = floorFor(rules.customerShipping, 0.05);
  const floor = currentPrice >= rules.freeShippingFrom ||
    paidShippingFloor.minimumSafe >= rules.freeShippingFrom
    ? floorFor(0, rules.freeShippingFrom)
    : paidShippingFloor;
  const keep = currentPrice > 0 && check(currentPrice, standardShipping(currentPrice));
  const price = keep ? currentPrice : floor.minimumSafe;
  return {
    ...floor,
    price,
    status: keep ? "current-price-safe" : "raised-to-protected-minimum",
    shippingReserve: shipping,
  };
}
