import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

const MASTER_FILE = path.join(
  ROOT,
  "integrations",
  "alltron",
  "out",
  "iumatec-master-catalog.json",
);

const ALSO_INDEX_FILE = path.join(
  ROOT,
  "integrations",
  "also",
  "out",
  "also-mpn-index.json",
);

const OUT_FILE = path.join(
  ROOT,
  "integrations",
  "also",
  "out",
  "also-safe-supplier-overlay.json",
);

function text(value) {
  return String(value ?? "").trim();
}

function mpnKey(value) {
  return text(value).toUpperCase();
}

function validGtin(value) {
  if (!/^(?:\d{8}|\d{12,14})$/.test(value) || /^0+$/.test(value)) return false;
  const digits = [...value].map(Number);
  const checkDigit = digits.pop();
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 ? 1 : 3), 0);
  return (10 - sum % 10) % 10 === checkDigit;
}

const verifiedOffers = process.env.SONIC_ALSO_VERIFIED_OFFERS
  ? JSON.parse(fs.readFileSync(process.env.SONIC_ALSO_VERIFIED_OFFERS, "utf8"))
  : {};

console.log("A carregar master...");

const masterRaw = JSON.parse(
  fs.readFileSync(MASTER_FILE, "utf8"),
);

const products = Array.isArray(masterRaw)
  ? masterRaw
  : Array.isArray(masterRaw.products)
    ? masterRaw.products
    : [];

console.log("A carregar ALSO index...");

const alsoIndex = JSON.parse(
  fs.readFileSync(ALSO_INDEX_FILE, "utf8"),
);

if (alsoIndex.stockPolicy !== "official-stock-by-product-id" || !alsoIndex.source?.stock?.mtimeMs) {
  throw new Error("ALSO index requires an official stock snapshot");
}

const masterMpnCounts = new Map();

for (const product of products) {
  const mpn = mpnKey(
    product.internalNumber ??
    product.manufacturerPartNumber ??
    product.mpn ??
    product.partNumber,
  );

  if (!mpn) continue;

  masterMpnCounts.set(
    mpn,
    (masterMpnCounts.get(mpn) || 0) + 1,
  );
}

const byMpn = {};
const byAlsoProductId = {};

let safeMappings = 0;
let masterAmbiguousSkipped = 0;
let alsoAmbiguousSkipped = 0;
let noAlsoMatch = 0;
let duplicateAlsoProductId = 0;

for (const product of products) {
  const mpn = mpnKey(
    product.internalNumber ??
    product.manufacturerPartNumber ??
    product.mpn ??
    product.partNumber,
  );

  if (!mpn) continue;

  if (masterMpnCounts.get(mpn) !== 1) {
    masterAmbiguousSkipped++;
    continue;
  }

  if (alsoIndex.ambiguousMpns?.[mpn]) {
    alsoAmbiguousSkipped++;
    continue;
  }

  const also = alsoIndex.byMpn?.[mpn];

  if (!also) {
    noAlsoMatch++;
    continue;
  }

  const alsoProductId = text(also.productId);

  if (!alsoProductId) {
    continue;
  }

  if (byAlsoProductId[alsoProductId]) {
    duplicateAlsoProductId++;
    continue;
  }

  const verified = verifiedOffers[alsoProductId];
  const ean = text(verified?.ean);
  const expectedBrand = mpnKey(product.brand);
  const matchesEvidence = Boolean(
    validGtin(ean) && ean === text(product.ean ?? product.barcode) &&
    expectedBrand && mpnKey(verified.brand) === expectedBrand && mpnKey(verified.mpn) === mpn &&
    verified.packagingVerified === true && Number.isSafeInteger(verified.packUnits) &&
    verified.packUnits > 0 && text(verified.shippingQuoteReference) &&
    typeof verified.shippingCostGross === "number" &&
    Number.isFinite(verified.shippingCostGross) && verified.shippingCostGross >= 0,
  );

  const mapping = {
    mpn,

    master: {
      litm:
        product.litm ??
        product.alltronSku ??
        null,

      sku:
        product.sku ??
        null,

      ean:
        product.ean ??
        product.barcode ??
        null,

      title:
        product.fullTitle ??
        product.title ??
        null,
    },

    also: {
      productId: alsoProductId,
      ...(matchesEvidence ? {
        ean: text(verified.ean),
        packagingVerified: true,
        shippingQuoteReference: text(verified.shippingQuoteReference),
        shippingCostGross: verified.shippingCostGross,
      } : {}),

      manufacturerPartNumber:
        also.manufacturerPartNumber ??
        mpn,

      stock: Number(also.stock ?? 0),
      stockSource: also.stockEvidence?.status === "confirmed" ? "stock.txt" : null,
      observedAtMs: Math.min(alsoIndex.source.stock.mtimeMs, alsoIndex.source.mtimeMs),

      costNet:
        Number(also.costNet ?? 0),

      available:
        Boolean(also.available),
    },
  };

  byMpn[mpn] = mapping;
  byAlsoProductId[alsoProductId] = mpn;

  safeMappings++;
}

const output = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),

  mode: "SAFE_SUPPLIER_OVERLAY",

  safety: {
    shopifyWrites: false,
    catalogWrites: false,
    supplierWrites: false,
    networkCalls: false,
  },

  summary: {
    masterProducts: products.length,
    safeMappings,
    masterAmbiguousSkipped,
    alsoAmbiguousSkipped,
    noAlsoMatch,
    duplicateAlsoProductId,
  },

  byMpn,
};

fs.mkdirSync(
  path.dirname(OUT_FILE),
  { recursive: true },
);

fs.writeFileSync(
  OUT_FILE,
  `${JSON.stringify(output, null, 2)}\n`,
  "utf8",
);

console.log(
  "\n========== ALSO SAFE OVERLAY ==========",
);

console.log(
  `Master products:            ${products.length}`,
);

console.log(
  `Safe ALSO mappings:         ${safeMappings}`,
);

console.log(
  `Master ambiguous skipped:   ${masterAmbiguousSkipped}`,
);

console.log(
  `ALSO ambiguous skipped:     ${alsoAmbiguousSkipped}`,
);

console.log(
  `Duplicate ALSO ProductID:   ${duplicateAlsoProductId}`,
);

console.log(
  `Output: ${path.relative(ROOT, OUT_FILE)}`,
);

console.log(
  "SHOPIFY/CATALOG WRITES: DISABLED",
);

console.log(
  "=======================================\n",
);
