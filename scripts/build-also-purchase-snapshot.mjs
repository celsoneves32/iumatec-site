import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const RAW_DIR = path.join(
  ROOT,
  "integrations",
  "also",
  "raw",
  "pricelist-current",
);

const OUT_DIR = path.join(
  ROOT,
  "integrations",
  "also",
  "out",
);

const OUT_FILE = path.join(
  OUT_DIR,
  "also-purchase-snapshot.json",
);

function findPricelist() {
  if (process.env.ALSO_PRICELIST_FILE) {
    return path.resolve(process.env.ALSO_PRICELIST_FILE);
  }

  if (!fs.existsSync(RAW_DIR)) {
    throw new Error(
      `Diretorio ALSO nao encontrado: ${RAW_DIR}`,
    );
  }

  const files = fs
    .readdirSync(RAW_DIR, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.toLowerCase().endsWith(".txt"),
    )
    .map((entry) =>
      path.join(RAW_DIR, entry.name),
    );

  if (files.length !== 1) {
    throw new Error(
      `Esperava exatamente 1 TXT em ${RAW_DIR}; encontrei ${files.length}.`,
    );
  }

  return files[0];
}

function clean(value) {
  return String(value ?? "").trim();
}

function parseStock(value) {
  const text = clean(value);
  const parsed = Number(text);

  if (!/^\d+$/.test(text) || !Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
}

function parseMoney(value) {
  const parsed = Number(clean(value));

  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  return Math.round(parsed * 100) / 100;
}

// Official stock is authoritative; the pricelist quantity is retained only
// for comparison. Never replace an explicit zero with a pricelist quantity.
const STOCK_POLICY = "official-stock-by-product-id";
const STOCK_COLUMNS = [
  "ProductID", "AvailableQuantity", "AvailableNextDate",
  "AvailableNextQuantity", "AvailabilityDate", "AvailabilityTime",
];

async function readOfficialStock(file) {
  const byId = new Map();
  const dateCounts = {};
  const timeCounts = {};
  let headerSeen = false;
  let lineNumber = 0;
  const lines = readline.createInterface({
    input: fs.createReadStream(file, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  for await (const raw of lines) {
    lineNumber++;
    const line = raw.replace(/^\uFEFF/, "");
    if (!line.trim()) continue;
    const columns = line.split("\t").map(clean);
    if (!headerSeen) {
      if (columns.length !== STOCK_COLUMNS.length ||
          columns.some((value, i) => value !== STOCK_COLUMNS[i])) {
        throw new Error("ALSO stock.txt: unsupported header.");
      }
      headerSeen = true;
      continue;
    }

    const [productId, quantity, nextDate, nextQuantity, date, time] = columns;
    const stock = parseStock(quantity);
    const availableNextQuantity = parseStock(nextQuantity);
    if (columns.length !== STOCK_COLUMNS.length || !/^\d+$/.test(productId) ||
        stock === null || availableNextQuantity === null ||
        !/^\d{8}$/.test(date) || !/^(?:[01]\d|2[0-3])[0-5]\d[0-5]\d$/.test(time)) {
      throw new Error(`ALSO stock.txt: invalid row ${lineNumber}.`);
    }
    if (byId.has(productId)) {
      throw new Error(`ALSO stock.txt: duplicate ProductID ${productId}.`);
    }
    byId.set(productId, {
      stock,
      availableNextDate: nextDate || null,
      availableNextQuantity,
      availabilityDate: date,
      availabilityTime: time,
    });
    dateCounts[date] = (dateCounts[date] || 0) + 1;
    timeCounts[time] = (timeCounts[time] || 0) + 1;
  }
  if (!headerSeen || byId.size === 0) {
    throw new Error("ALSO stock.txt: empty stock feed.");
  }
  return { byId, dateCounts, timeCounts };
}

const inputFile = findPricelist();
const stat = fs.statSync(inputFile);
const stockFile = process.env.ALSO_STOCK_FILE
  ? path.resolve(process.env.ALSO_STOCK_FILE)
  : path.join(ROOT, "integrations", "also", "raw", "stock-current", "stock.txt");
const stockStat = fs.statSync(stockFile);
const officialStock = await readOfficialStock(stockFile);
let missingOfficialStock = 0;
let quantityDifferences = 0;

fs.mkdirSync(OUT_DIR, {
  recursive: true,
});

const byProductId = Object.create(null);
const duplicateProductIds = [];
const missingMpnProductIds = [];

let totalLines = 0;
let indexed = 0;
let available = 0;
let unavailable = 0;
let invalidRows = 0;
let missingMpn = 0;

const stream = fs.createReadStream(
  inputFile,
  {
    encoding: "utf8",
  },
);

const rl = readline.createInterface({
  input: stream,
  crlfDelay: Infinity,
});

for await (const rawLine of rl) {
  const line = rawLine.replace(/^\uFEFF/, "");

  if (!line.trim()) {
    continue;
  }

  totalLines++;

  const columns = line.split("\t");

  if (columns.length !== 4) {
    invalidRows++;
    continue;
  }

  const productId = clean(columns[0]);
  const manufacturerPartNumber =
    clean(columns[1]);

  const priceListStock = parseStock(columns[2]);
  const costNet = parseMoney(columns[3]);

  if (
    !productId ||
    priceListStock === null ||
    costNet === null
  ) {
    invalidRows++;
    continue;
  }

  if (byProductId[productId]) {
    duplicateProductIds.push(productId);
    continue;
  }

  if (!manufacturerPartNumber) {
    missingMpn++;
    missingMpnProductIds.push(productId);
  }

  const stockRecord = officialStock.byId.get(productId);
  const stock = stockRecord?.stock ?? 0;
  if (!stockRecord) missingOfficialStock++;
  else if (stock !== priceListStock) quantityDifferences++;

  const isAvailable =
    Boolean(stockRecord) &&
    stock > 0 &&
    costNet > 0;

  if (isAvailable) {
    available++;
  } else {
    unavailable++;
  }

  byProductId[productId] = {
    productId,
    manufacturerPartNumber:
      manufacturerPartNumber || null,
    stock,
    priceListStock,
    stockEvidence: {
      status: stockRecord ? "confirmed" : "missing-product-id",
      source: "stock.txt",
      availabilityDate: stockRecord?.availabilityDate ?? null,
      availabilityTime: stockRecord?.availabilityTime ?? null,
      timezone: null,
      availableNextDate: stockRecord?.availableNextDate ?? null,
      availableNextQuantity: stockRecord?.availableNextQuantity ?? null,
    },
    costNet,
    available: isAvailable,
  };

  indexed++;
}

const snapshot = {
  schemaVersion: 2,
  stockPolicy: STOCK_POLICY,

  generatedAt:
    new Date().toISOString(),

  supplier: "also",

  source: {
    file: path.relative(ROOT, inputFile),
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    stock: {
      file: path.relative(ROOT, stockFile),
      size: stockStat.size,
      mtimeMs: stockStat.mtimeMs,
      rows: officialStock.byId.size,
      dateCounts: officialStock.dateCounts,
      timeCounts: officialStock.timeCounts,
      timezone: null,
    },
  },

  summary: {
    totalLines,
    indexed,
    available,
    unavailable,
    invalidRows,
    missingMpn,
    duplicateProductIds:
      duplicateProductIds.length,
    missingOfficialStock,
    quantityDifferences,
    stockIdsWithoutPrice: [...officialStock.byId.keys()]
      .filter((id) => !Object.hasOwn(byProductId, id)).length,
  },

  missingMpnProductIds,
  duplicateProductIds,

  byProductId,
};

fs.writeFileSync(
  OUT_FILE,
  `${JSON.stringify(snapshot, null, 2)}\n`,
  "utf8",
);

console.log(
  "\n========== ALSO PURCHASE SNAPSHOT ==========",
);

console.log(
  `Source: ${path.relative(ROOT, inputFile)}`,
);

console.log(
  `Total lines: ${totalLines}`,
);

console.log(
  `Indexed: ${indexed}`,
);

console.log(
  `Available: ${available}`,
);

console.log(
  `Unavailable: ${unavailable}`,
);

console.log(
  `Invalid rows: ${invalidRows}`,
);

console.log(
  `Missing MPN: ${missingMpn}`,
);

console.log(
  `Duplicate ProductID: ${duplicateProductIds.length}`,
);

console.log(
  `Output: ${path.relative(ROOT, OUT_FILE)}`,
);

console.log(
  "============================================\n",
);
