import { assessShipping } from "./shipping-policy.mjs";
import { recentSupplierSnapshot, standardShipping, toCents } from "../lib/sonic/commercial.mjs";
import { reconcileOrder, shopChf } from "../lib/sonic/purchase-economics.mjs";
import { buildAlsoOffer } from "../integrations/suppliers/also-offer.mjs";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";

import {
  selectSupplier,
} from "../integrations/suppliers/supplier-selector.mjs";

import {
  buildAlltronOffer,
} from "../integrations/suppliers/alltron-offer.mjs";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

const ROOT = process.cwd();

const DOMAIN = String(
  process.env.SHOPIFY_STORE_DOMAIN ||
    process.env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN ||
    "",
)
  .trim()
  .replace(/^https?:\/\//, "")
  .replace(/\/$/, "");

const TOKEN = String(
  process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || "",
).trim();

const API_VERSION = String(
  process.env.SHOPIFY_ADMIN_API_VERSION ||
    process.env.SHOPIFY_API_VERSION ||
    "2026-10",
).trim();

const MASTER_FILE = process.env.SONIC_ORDER_MASTER || path.join(
  ROOT,
  "integrations",
  "alltron",
  "out",
  "iumatec-master-catalog.json",
);

const OUT_DIR = path.join(
  ROOT,
  "integrations",
  "orders",
  "out",
);

const REPORT_FILE = process.env.SONIC_ORDER_REPORT || path.join(
  OUT_DIR,
  "paid-orders-audit.json",
);

const evidence = process.env.SONIC_ORDER_EVIDENCE
  ? JSON.parse(fs.readFileSync(process.env.SONIC_ORDER_EVIDENCE, "utf8"))
  : {};

const orderName = process.argv[2];
if (orderName && !/^#?\d+$/.test(orderName)) throw new Error("Usage: node scripts/audit-paid-orders.mjs [#order]");
const exactName = orderName ? "#" + orderName.replace(/^#/, "") : null;

if (!DOMAIN) {
  throw new Error("Missing SHOPIFY_STORE_DOMAIN");
}

if (!TOKEN) {
  throw new Error("Missing SHOPIFY_ADMIN_ACCESS_TOKEN");
}

if (!fs.existsSync(MASTER_FILE)) {
  throw new Error(
    `Master catalog não encontrado: ${MASTER_FILE}`,
  );
}

function txt(value) {
  return String(value ?? "").trim();
}

function num(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeSku(value) {
  return txt(value).toUpperCase();
}

function normalizeEan(value) {
  const barcode = txt(value);
  return /^(?:\d{8}|\d{12,14})$/.test(barcode) ? barcode : "";
}

function normalizeGid(value) {
  const text = txt(value);

  if (!text) return "";

  const match = text.match(/^gid:\/\/shopify\/ProductVariant\/(\d+)$/);

  return match ? match[1] : text;
}

function addIndex(map, key, product) {
  if (!key) return;

  const current = map.get(key) || [];
  current.push(product);
  map.set(key, current);
}

async function shopifyAdmin(query, variables = {}) {
  const response = await fetch(
    `https://${DOMAIN}/admin/api/${API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": TOKEN,
      },
      body: JSON.stringify({
        query,
        variables,
      }),
      signal: AbortSignal.timeout(60_000),
    },
  );

  const raw = await response.text();

  let json;

  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(
      `Shopify devolveu resposta não JSON (${response.status}): ${raw.slice(
        0,
        500,
      )}`,
    );
  }

  if (!response.ok) {
    throw new Error(
      `Shopify HTTP ${response.status}: ${JSON.stringify(
        json,
        null,
        2,
      )}`,
    );
  }

  if (json.errors?.length) {
    throw new Error(
      `Shopify GraphQL: ${JSON.stringify(
        json.errors,
        null,
        2,
      )}`,
    );
  }

  return json.data;
}

console.log("\n========== IUMATEC ORDER ENGINE ==========");
console.log("MODE: READ ONLY");
console.log(`Shopify API: ${API_VERSION}`);
console.log("==========================================\n");

console.log("A carregar master catalog...");

const products = JSON.parse(
  fs.readFileSync(MASTER_FILE, "utf8"),
);

if (!Array.isArray(products)) {
  throw new Error(
    "iumatec-master-catalog.json não contém um array.",
  );
}

console.log(`Master products: ${products.length}`);

const byVariant = new Map();
const bySku = new Map();
const byEan = new Map();

for (const product of products) {
  const variantKeys = [
    product.merchandiseId,
    product.shopifyVariantId,
    product.variantId,
  ]
    .map(normalizeGid)
    .filter(Boolean);

  for (const key of new Set(variantKeys)) {
    addIndex(byVariant, key, product);
  }

  const skuKeys = [
    product.sku,
    product.litm,
    product.alltronSku,
  ]
    .map(normalizeSku)
    .filter(Boolean);

  for (const key of new Set(skuKeys)) {
    addIndex(bySku, key, product);
  }

  const ean = normalizeEan(product.ean);

  if (ean) {
    addIndex(byEan, ean, product);
  }
}

function resolveProduct(line) {
  const variantId = normalizeGid(
    line.variant?.id,
  );

  const sku = normalizeSku(
    line.sku || line.variant?.sku,
  );

  const barcodes = [...new Set((line.variant?.barcodes?.nodes?.map(entry => entry.value) ??
    [line.variant?.barcode]).map(normalizeEan).filter(Boolean))];
  const barcode = barcodes.length === 1 ? barcodes[0] : "";
  const consistent = product => {
    const ids = [product.merchandiseId, product.shopifyVariantId, product.variantId]
      .map(normalizeGid).filter(Boolean);
    const ean = normalizeEan(product.ean);
    if (variantId && ids.some(id => id !== variantId)) return false;
    if (ean && barcodes.length && !barcodes.includes(ean)) return false;
    // Without a verified variant, require both SKU and barcode to match.
    return Boolean(
      (variantId && ids.includes(variantId)) ||
      (sku && ean && barcodes.includes(ean) &&
        [product.sku, product.litm, product.alltronSku].map(normalizeSku).includes(sku)),
    );
  };

  const attempts = [
    {
      type: "shopifyVariantId",
      key: variantId,
      map: byVariant,
    },
    {
      type: "sku",
      key: sku,
      map: bySku,
    },
    {
      type: "ean",
      key: barcode,
      map: byEan,
    },
  ];

  for (const attempt of attempts) {
    if (!attempt.key) continue;

    const candidates = (attempt.map.get(attempt.key) || []).filter(consistent);
    if (candidates.length === 1) {
      return { product: candidates[0], matchedBy: attempt.type, ambiguous: false };
    }
    if (candidates.length > 1) {
      return { product: null, matchedBy: attempt.type, ambiguous: true, candidates: candidates.length };
    }
  }

  return {
    product: null,
    matchedBy: "",
    ambiguous: false,
  };
}

const ORDERS_QUERY = `
  query PaidOrders(
    $first: Int!
    $query: String!
  ) {
    orders(
      first: $first
      query: $query
      sortKey: CREATED_AT
      reverse: true
    ) {
      nodes {
        id
        legacyResourceId
        name
        createdAt
        cancelledAt
        test
        displayFinancialStatus
        displayFulfillmentStatus

        taxesIncluded
        currentSubtotalPriceSet { shopMoney { amount currencyCode } }
        currentTotalPriceSet { shopMoney { amount currencyCode } }
        currentTotalTaxSet { shopMoney { amount currencyCode } }
        currentShippingPriceSet { shopMoney { amount currencyCode } }
        totalRefundedSet { shopMoney { amount currencyCode } }
        transactions { kind status fees { amount { amount currencyCode } } }
        shippingAddress { zip city countryCodeV2 }
        fulfillments { id status trackingInfo { company number url } }
        lineItems(first: 100) {
          pageInfo { hasNextPage }
          nodes {
            id
            title
            quantity
            currentQuantity
            sku

            variant {
              id
              sku
              ${API_VERSION >= "2026-10" ? "barcodes(first: 20) { nodes { value } }" : "barcode"}

              product {
                id
                title
                handle
              }
            }
          }
        }
      }
    }
  }
`;

console.log("\nA ler encomendas pagas da Shopify...");

const data = await shopifyAdmin(
  ORDERS_QUERY,
  {
    first: 50,
    query: exactName ? "name:" + exactName : "financial_status:paid",
  },
);

const orders = (data?.orders?.nodes || []).filter(order => !exactName || order.name === exactName);
if (exactName && orders.length !== 1) throw new Error("Exact Shopify order not found or ambiguous");

function financeFor(order) {
  try {
    const settled = order.transactions.filter(transaction =>
      transaction.status === "SUCCESS" && ["SALE", "CAPTURE"].includes(transaction.kind));
    const paymentFee = settled.length && settled.every(transaction => transaction.fees?.length)
      ? settled.flatMap(transaction => transaction.fees)
          .reduce((sum, fee) => sum + toCents(shopChf(fee.amount)), 0) / 100
      : null;
    return {
      outputVat: shopChf(order.currentTotalTaxSet.shopMoney),
      shippingCharged: shopChf(order.currentShippingPriceSet.shopMoney),
      taxKnown: true,
      taxesIncluded: order.taxesIncluded,
      subtotal: shopChf(order.currentSubtotalPriceSet.shopMoney),
      paymentFee,
      shippingQuotes: evidence[order.id]?.shippingQuotes,
    };
  } catch {
    return { taxKnown: false };
  }
}

/*
 * S? consideramos automaticamente process?veis pedidos:
 * - pagos (a query Shopify j? garante isso);
 * - n?o cancelados;
 * - ainda n?o fulfilled;
 * - que N?O estejam ON_HOLD.
 *
 * ON_HOLD exige sempre revis?o manual.
 */

function classifyOrder(order) {
  if (order.cancelledAt || order.test) {
    return "DONE";
  }

  if (
    order.displayFulfillmentStatus === "FULFILLED"
  ) {
    return "DONE";
  }

  /*
   * S? UNFULFILLED entra automaticamente.
   *
   * ON_HOLD, PARTIAL, SCHEDULED ou qualquer
   * estado desconhecido exige revis?o manual.
   */
  if (order.lineItems?.pageInfo?.hasNextPage || !order.lineItems?.nodes?.length ||
      order.lineItems.nodes.some(line => line.quantity !== line.currentQuantity) ||
      order.displayFinancialStatus !== "PAID" ||
      order.totalRefundedSet?.shopMoney?.currencyCode !== "CHF" ||
      Number(order.totalRefundedSet.shopMoney.amount) !== 0) return "REVIEW";

  if (order.displayFulfillmentStatus === "UNFULFILLED") {
    return "READY";
  }

  return "REVIEW";
}

const readyOrders = orders.filter(
  (order) => classifyOrder(order) === "READY",
);

const reviewOrders = orders.filter(
  (order) => classifyOrder(order) === "REVIEW",
);

const doneOrders = orders.filter(
  (order) => classifyOrder(order) === "DONE",
);

const report = {
  generatedAt: new Date().toISOString(),
  mode: "read-only",
  shopifyApiVersion: API_VERSION,

  summary: {
    paidOrdersRead: orders.length,
    readyOrders:
      readyOrders.length,
    reviewOrders:
      reviewOrders.length,
    doneOrders:
      doneOrders.length,
    lineItems: 0,
    matchedProducts: 0,
    unmatchedProducts: 0,
    ambiguousProducts: 0,
    selectedAlltron: 0,
    selectedAlso: 0,
    selectedNone: 0,
  },

  orders: [],
};

console.log(
  `Pagas encontradas: ${orders.length}`,
);

console.log(
  `READY:  ${readyOrders.length}`,
);

console.log(
  `REVIEW: ${reviewOrders.length}`,
);

console.log(
  `DONE:   ${doneOrders.length}`,
);

/*
 * READY e REVIEW s?o analisadas.
 *
 * REVIEW nunca significa autoriza??o
 * para encomendar ao fornecedor.
 */
for (const order of [
  ...readyOrders,
  ...reviewOrders,
  ...doneOrders,
]) {
  const money =
    order.currentTotalPriceSet?.shopMoney || {};

  console.log(
    "\n----------------------------------------",
  );

  console.log(
    `${order.name} | ${order.displayFinancialStatus} | ${order.displayFulfillmentStatus}`,
  );

  console.log(
    `Criada: ${order.createdAt}`,
  );

  console.log(
    `Total: ${money.amount || "?"} ${
      money.currencyCode || ""
    }`,
  );

  if (order.shippingAddress) {
    console.log(
      `Destino: ${
        order.shippingAddress.zip || ""
      } ${
        order.shippingAddress.city || ""
      } | ${
        order.shippingAddress.countryCodeV2 ||
        order.shippingAddress.country ||
        ""
      }`,
    );
  }

  const orderReport = {
    id: order.id,
    legacyResourceId:
      order.legacyResourceId,
    name: order.name,
    queue: classifyOrder(order),
    createdAt: order.createdAt,
    financialStatus:
      order.displayFinancialStatus,
    fulfillmentStatus: order.displayFulfillmentStatus,
    finance: financeFor(order),
    tracking: order.fulfillments ?? [],
    total: {
      amount: money.amount || null,
      currencyCode: money.currencyCode || null,
      currency: money.currencyCode || null,
    },
    destination: order.shippingAddress
      ? {
          zip:
            order.shippingAddress.zip ||
            null,
          city:
            order.shippingAddress.city ||
            null,
          country:
            order.shippingAddress
              .countryCodeV2 ||
            order.shippingAddress.country ||
            null,
        }
      : null,
    items: [],
  };

  for (
    const line of order.lineItems?.nodes || []
  ) {
    report.summary.lineItems++;

    const resolution =
      resolveProduct(line);

    console.log(
      `\n${line.quantity}x ${line.title}`,
    );

    console.log(
      `Shopify SKU: ${
        line.sku ||
        line.variant?.sku ||
        "-"
      }`,
    );

    console.log(
      `Variant: ${
        line.variant?.id || "-"
      }`,
    );

    let itemReport = {
      lineItemId: line.id,
      title: line.title,
      quantity: line.currentQuantity,
      shopifySku:
        line.sku ||
        line.variant?.sku ||
        null,
      shopifyVariantId:
        line.variant?.id || null,
      barcode:
        line.variant?.barcodes?.nodes?.[0]?.value || line.variant?.barcode || null,
      matched: false,
      ambiguous:
        Boolean(resolution.ambiguous),
      matchedBy:
        resolution.matchedBy || null,
      supplier: null,
    };

    if (!resolution.product) {
      if (resolution.ambiguous) {
        report.summary.ambiguousProducts++;

        console.log(
          `MASTER: AMBIGUO (${resolution.candidates} candidatos)`,
        );
      } else {
        report.summary.unmatchedProducts++;

        console.log(
          "MASTER: NÃO ENCONTRADO",
        );
      }

      orderReport.items.push(
        itemReport,
      );

      continue;
    }

    report.summary.matchedProducts++;

    const product =
      resolution.product;

    console.log(
      `MASTER: OK via ${resolution.matchedBy}`,
    );

    console.log(
      `LITM: ${
        product.litm ||
        product.alltronSku ||
        "-"
      }`,
    );

    console.log(
      `EAN: ${product.ean || "-"}`,
    );

    const offers = [];
    if (!product.packUnitReviewRequired && !String(product.priceSafetyStatus).startsWith("blocked")) {
      const alltron = buildAlltronOffer(product);
      if (/^\d+$/.test(alltron.supplierSku) &&
          (!product.selectedStockSupplier || product.selectedStockSupplier === "alltron") &&
          alltron.stock >= line.currentQuantity) offers.push(alltron);

      // A curated mapping, verified stock ownership and a documented freight quote
      // must agree before the ALSO adapter can be considered for this order.
      const alsoQuote = evidence[order.id]?.shippingQuotes?.also;
      if (process.env.IUMATEC_ALSO_ENABLED === "true" && alsoQuote?.reference &&
          Number.isFinite(alsoQuote.grossCost) && alsoQuote.grossCost >= 0 &&
          product.selectedSupplier === "also" && product.selectedStockSupplier === "also" &&
          recentSupplierSnapshot(product.alsoStockObservedAtMs) &&
          product.alsoProductId && String(product.alsoProductId) === String(product.selectedSupplierSku) &&
          String(product.alsoProductId) === String(product.selectedStockSupplierSku) &&
          num(product.stockQty) >= line.currentQuantity) {
        offers.push(buildAlsoOffer({
          productId: product.alsoProductId, costNet: product.purchaseCostNet,
          stock: product.stockQty, available: true,
        }, product));
      }
    }
    const selection = selectSupplier(offers);

    const supplier =
      selection.selectedSupplier || "";

    if (supplier === "alltron") {
      report.summary.selectedAlltron++;
    } else if (supplier === "also") {
      report.summary.selectedAlso++;
    } else {
      report.summary.selectedNone++;
    }

    console.log(
      `Fornecedor: ${
        supplier || "NENHUM"
      }`,
    );

    console.log(
      `Custo líquido: CHF ${num(
        selection.selectedPurchaseCostNet,
      ).toFixed(2)}`,
    );

    console.log(
      `Stock fornecedor: ${num(
        selection.selectedStock,
      )}`,
    );

    console.log(
      `Direct ship: ${
        selection.selectedDirectShip
          ? "sim"
          : "não"
      }`,
    );

    console.log(
      `Motivo: ${
        selection.selectionReason || "-"
      }`,
    );

    const shipping = assessShipping(product);
    itemReport = {
      ...itemReport,
      standardShipping: shipping.status === "SAFE" && !shipping.freight,
      matched: true,
      master: {
        litm:
          product.litm ||
          product.alltronSku ||
          null,
        sku: product.sku || null,
        ean: product.ean || null,
        masterPrice:
          num(product.price),
      },
      supplier: {
        selected:
          supplier || null,
        supplierSku: selection.selectedSupplierSku || null,
        costNet:
          num(
            selection.selectedPurchaseCostNet,
          ),
        costGross:
          num(
            selection
              .selectedPurchaseCostInclVat,
          ),
        stock:
          num(selection.selectedStock),
        directShip:
          Boolean(
            selection.selectedDirectShip,
          ),
        reason:
          selection.selectionReason ||
          null,
      },
    };

    orderReport.items.push(
      itemReport,
    );
  }

  if (orderReport.finance.taxKnown && orderReport.items.length &&
      (orderReport.finance.taxesIncluded || orderReport.finance.outputVat === 0) &&
      orderReport.destination?.country === "CH" && orderReport.items.every(item => item.standardShipping)) {
    orderReport.finance.expectedStandardShipping = standardShipping(orderReport.finance.subtotal);
  }
  orderReport.realEconomics = order.test || order.cancelledAt || order.lineItems?.pageInfo?.hasNextPage ||
    order.displayFinancialStatus !== "PAID" || Number(order.totalRefundedSet?.shopMoney?.amount) !== 0
    ? { status: "REVIEW", reason: "order-outside-automatic-reconciliation" }
    : reconcileOrder(orderReport, evidence[order.id]?.actual);

  report.orders.push(
    orderReport,
  );
}

fs.mkdirSync(
  path.dirname(REPORT_FILE),
  {
    recursive: true,
  },
);

fs.writeFileSync(
  REPORT_FILE,
  JSON.stringify(
    report,
    null,
    2,
  ),
  { encoding: "utf8", mode: 0o600 },
);

console.log(
  "\n==========================================",
);

console.log(
  "ORDER ENGINE AUDIT DONE",
);

console.log(
  "==========================================",
);

console.log(report.summary);

console.log(
  `\nReport: ${path.relative(
    ROOT,
    REPORT_FILE,
  )}`,
);

console.log(
  "\nREAD ONLY: nenhuma encomenda, stock ou fulfillment foi alterado.",
);
