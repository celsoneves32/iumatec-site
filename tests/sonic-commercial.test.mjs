import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { calculateOrderEconomics, protectedProductPrice, standardShipping } from "../lib/sonic/commercial.mjs";
import { estimatePurchase, reconcileOrder } from "../lib/sonic/purchase-economics.mjs";
import { planTracking } from "../integrations/suppliers/confirmed-tracking.mjs";

test("standard shipping applies at the inclusive CHF 99 threshold", () => {
  assert.deepEqual([0, 0.05, 98.99, 99, 120].map(value => standardShipping(value)), [0, 9.9, 9.9, 0, 0]);
  assert.equal(standardShipping(30, "FR"), null);
});

test("pricing handles the discontinuity when standard shipping becomes free", () => {
  const quote = { costNet: 76, vatRate: 0.081, supplierShipping: 8.90 };
  const lower = protectedProductPrice({ ...quote, currentPrice: 98.95 });
  const upper = protectedProductPrice({ ...quote, currentPrice: 99 });
  assert.equal(lower.price, 98.95);
  assert.ok(upper.price > 99);
  assert.equal(upper.price, upper.minimumSafe);
  assert.ok(Math.abs(upper.minimumSafe * 20 - Math.round(upper.minimumSafe * 20)) < 1e-8);
  assert.equal(protectedProductPrice({ ...quote, currentPrice: upper.price }).status, "current-price-safe");
});

test("margin guard uses exact cents at both minimums", () => {
  const order = { grossRevenue: 20, outputVat: 0, grossGoodsCost: 17,
    recoverableGoodsVat: 0, paymentFee: 1, shipments: [] };
  assert.deepEqual(calculateOrderEconomics(order), { netRevenue: 20, logistics: 0, profit: 2, margin: 0.1, safe: true });
  assert.equal(calculateOrderEconomics({ ...order, paymentFee: 1.01 }).safe, false);
  assert.equal(calculateOrderEconomics({ ...order, grossRevenue: 25, grossGoodsCost: 22 }).safe, false);
  assert.throws(() => calculateOrderEconomics({ ...order, outputVat: 20.01 }), /VAT/);
});

const order = {
  id: "gid://shopify/Order/101",
  name: "#101",
  queue: "READY",
  financialStatus: "PAID",
  fulfillmentStatus: "UNFULFILLED",
  destination: { country: "CH", zip: "4000", city: "Basel" },
  total: { currency: "CHF", currencyCode: "CHF", amount: "15.65" },
  finance: { outputVat: 0, taxKnown: true, paymentFee: 0.57 },
  items: [{
    lineItemId: "gid://shopify/LineItem/201",
    quantity: 1, title: "Testartikel", matched: true, ambiguous: false, standardShipping: true,
    master: { litm: "301" },
    supplier: { selected: "alltron", supplierSku: "301", costNet: 2.89, costGross: 3.12, stock: 5, directShip: false },
  }],
};

test("procurement is order-level, estimates each supplier shipment and requires freight quotes", () => {
  const alltron = { supplier: "alltron", items: order.items, purchaseCostGross: 3.12 };
  const also = { ...alltron, supplier: "also", purchaseCostGross: 0.50 };
  assert.equal(estimatePurchase(order, [alltron]).profit, 3.06);
  assert.equal(estimatePurchase(order, [alltron, also]).reason, "supplier-shipping-quote-required");
  assert.equal(estimatePurchase({ ...order, finance: {
    ...order.finance, shippingQuotes: { also: { reference: "QUOTE-1", grossCost: 4 } },
  } }, [alltron, also]).status, "BLOCKED");
});

test("real profit requires documented costs for every line, completed shipments and payment fees", () => {
  const evidence = {
    orderId: order.id, shipmentsFinal: true,
    lines: [{ lineItemId: order.items[0].lineItemId, quantity: 1, reference: "INV-1", grossCost: 3.12, recoverableVat: 0 }],
    shipments: [{ shipmentId: "SHIP-1", reference: "INV-2", grossCost: 8.4, recoverableVat: 0 }],
  };
  assert.equal(reconcileOrder(order).status, "PENDING");
  assert.equal(reconcileOrder(order, evidence).profit, 3.56);
  assert.equal(reconcileOrder({ ...order, finance: { ...order.finance, paymentFee: null } }, evidence).status, "REVIEW");
  assert.equal(reconcileOrder(order, { ...evidence, shipmentsFinal: false }).status, "REVIEW");
  assert.equal(reconcileOrder(order, { ...evidence, lines: [{ ...evidence.lines[0], quantity: 2 }] }).status, "REVIEW");
});

test("normal purchase-plan command enforces the margin guard and blocks incompatible orders", () => {
  const directory = mkdtempSync(join(tmpdir(), "sonic-purchase-"));
  try {
    const input = join(directory, "input.json");
    const output = join(directory, "output.json");
    writeFileSync(input, JSON.stringify({ orders: [
      order,
      { ...order, name: "#102", id: "gid://shopify/Order/102", total: { ...order.total, amount: "12.00" } },
      { ...order, name: "#103", id: "gid://shopify/Order/103", fulfillmentStatus: "ON_HOLD" },
    ] }));
    const result = spawnSync(process.execPath, [resolve("scripts/build-purchase-plan.mjs")], {
      env: { ...process.env, PURCHASE_PLAN_INPUT: input, PURCHASE_PLAN_OUTPUT: output }, encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    const plan = JSON.parse(readFileSync(output, "utf8"));
    assert.deepEqual(plan.purchaseOrders.map(item => item.status), ["READY_FOR_PURCHASE", "BLOCKED_MARGIN_GUARD"]);
    assert.equal(plan.blocked[0].reason, "order-status-or-shipping-destination-requires-review");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("tracking import requires the exact successful Shopify fulfillment and preserves existing tracking", () => {
  const receipt = {
    orderId: order.id, fulfillmentId: "gid://shopify/Fulfillment/401", supplier: "alltron",
    reference: "SHIPMENT-TEST", company: "Swiss Post",
    packages: [{ number: "01.00", url: "https://example.test/01.00" }],
  };
  const fulfillment = { id: receipt.fulfillmentId, status: "SUCCESS", trackingInfo: [] };
  assert.equal(planTracking(receipt, { ...order, fulfillments: [fulfillment] }).status, "READY");
  assert.throws(() => planTracking(receipt, { ...order, fulfillments: [] }), /fulfillment/);
  fulfillment.trackingInfo = [{ company: receipt.company, ...receipt.packages[0] }];
  assert.equal(planTracking(receipt, { ...order, fulfillments: [fulfillment] }).status, "ALREADY_PRESENT");
  assert.throws(() => planTracking({ ...receipt, company: "Another carrier" },
    { ...order, fulfillments: [fulfillment] }), /conflicts/);
});
