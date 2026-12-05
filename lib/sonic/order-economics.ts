import { calculateOrderEconomics as calculate, commercialRules } from "./commercial.mjs";

export { commercialRules };

export type SupplierShipment = { supplier: string; grossCost: number; recoverableVat: number };
export type OrderEconomics = {
  grossRevenue: number;
  outputVat: number;
  grossGoodsCost: number;
  recoverableGoodsVat: number;
  paymentFee: number;
  shipments: SupplierShipment[];
};

export function calculateOrderEconomics(order: OrderEconomics) {
  return calculate(order);
}
