export const commercialRules = { customerShipping: 9.90, freeShippingFrom: 99, minimumProfit: 2, minimumMargin: 0.10, alltronShipping: 5.90, alltronDirect: 3 } as const;

export type SupplierShipment = { supplier: string; grossCost: number; recoverableVat: number };
export type OrderEconomics = { grossRevenue: number; outputVat: number; grossGoodsCost: number; recoverableGoodsVat: number; paymentFee: number; shipments: SupplierShipment[] };
export function calculateOrderEconomics(order: OrderEconomics) {
  const values = [order.grossRevenue, order.outputVat, order.grossGoodsCost, order.recoverableGoodsVat, order.paymentFee, ...order.shipments.flatMap(s => [s.grossCost,s.recoverableVat])];
  if (values.some(v => !Number.isFinite(v) || v < 0) || order.outputVat > order.grossRevenue || order.recoverableGoodsVat > order.grossGoodsCost || order.shipments.some(s => s.recoverableVat > s.grossCost)) throw new Error("Invalid financial inputs");
  const netRevenue = order.grossRevenue - order.outputVat;
  const logistics = order.shipments.reduce((sum,s) => sum + s.grossCost - s.recoverableVat,0);
  const profit = netRevenue - order.grossGoodsCost + order.recoverableGoodsVat - logistics - order.paymentFee;
  const margin = netRevenue > 0 ? profit / netRevenue : 0;
  return { netRevenue, logistics, profit, margin, safe: profit >= commercialRules.minimumProfit && margin >= commercialRules.minimumMargin };
}
