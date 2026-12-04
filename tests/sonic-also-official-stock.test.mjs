import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HEADER = "ProductID\tAvailableQuantity\tAvailableNextDate\tAvailableNextQuantity\tAvailabilityDate\tAvailabilityTime";
const row = (id, quantity, time = "193307") => `${id}\t${quantity}\t20261201\t999\t20261129\t${time}`;

function fixture(t, prices, stock) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "iumatec-also-fixture-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scripts = path.join(root, "scripts");
  const priceDir = path.join(root, "integrations/also/raw/pricelist-current");
  const stockDir = path.join(root, "integrations/also/raw/stock-current");
  const out = path.join(root, "integrations/also/out");
  for (const directory of [scripts, priceDir, stockDir, out]) fs.mkdirSync(directory, { recursive: true });
  for (const file of ["build-also-purchase-snapshot.mjs", "build-also-mpn-index.mjs"]) {
    fs.copyFileSync(path.resolve(HERE, "../scripts", file), path.join(scripts, file));
  }
  fs.writeFileSync(path.join(priceDir, "price.txt"), prices.join("\r\n") + "\r\n");
  if (stock !== null) fs.writeFileSync(path.join(stockDir, "stock.txt"), "\uFEFF" + [HEADER, ...stock].join("\r\n") + "\r\n");
  const env = { ...process.env };
  delete env.ALSO_PRICELIST_FILE;
  delete env.ALSO_STOCK_FILE;
  const run = (file) => spawnSync(process.execPath, [path.join(scripts, file)], { cwd: root, env, encoding: "utf8" });
  const read = (file) => JSON.parse(fs.readFileSync(path.join(out, file), "utf8"));
  return { root, out, run, read };
}

test("official quantity wins; zero and absent IDs never fall back to pricelist", (t) => {
  const f = fixture(t, ["1\tMPN-1\t100\t12.34", "2\tMPN-2\t100\t15", "3\tMPN-3\t50\t20"], [row("1", "101"), row("2", "0", "000000"), row("9", "5")]);
  const run = f.run("build-also-purchase-snapshot.mjs");
  assert.equal(run.status, 0, run.stderr);
  const s = f.read("also-purchase-snapshot.json");
  assert.equal(s.byProductId["1"].stock, 101);
  assert.equal(s.byProductId["1"].priceListStock, 100);
  assert.equal(s.byProductId["1"].stockEvidence.availableNextQuantity, 999);
  assert.equal(s.byProductId["1"].available, true);
  assert.equal(s.byProductId["2"].stock, 0);
  assert.equal(s.byProductId["2"].available, false);
  assert.equal(s.byProductId["2"].stockEvidence.availabilityTime, "000000");
  assert.equal(s.byProductId["3"].stock, 0);
  assert.equal(s.byProductId["3"].available, false);
  assert.equal(s.byProductId["3"].stockEvidence.status, "missing-product-id");
  assert.equal(s.byProductId["9"], undefined);
  assert.equal(s.summary.missingOfficialStock, 1);
  assert.equal(s.summary.quantityDifferences, 2);
  assert.equal(s.summary.stockIdsWithoutPrice, 1);
  assert.equal(s.source.stock.timezone, null);
  const indexRun = f.run("build-also-mpn-index.mjs");
  assert.equal(indexRun.status, 0, indexRun.stderr);
  const index = f.read("also-mpn-index.json");
  assert.equal(index.byMpn["MPN-1"].stock, 101);
  assert.equal(index.byMpn["MPN-3"].stockEvidence.status, "missing-product-id");
  assert.deepEqual(index.source, s.source);
  assert.equal(index.sourceGeneratedAt, s.generatedAt);
});

test("duplicate stock IDs fail without replacing an existing output", (t) => {
  const f = fixture(t, ["1\tMPN-1\t100\t12.34"], [row("1", "5"), row("1", "0")]);
  const output = path.join(f.out, "also-purchase-snapshot.json");
  fs.writeFileSync(output, "previous-output");
  const run = f.run("build-also-purchase-snapshot.mjs");
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /duplicate ProductID/);
  assert.equal(fs.readFileSync(output, "utf8"), "previous-output");
});

test("missing stock file fails closed", (t) => {
  const f = fixture(t, ["1\tMPN-1\t100\t12.34"], null);
  const run = f.run("build-also-purchase-snapshot.mjs");
  assert.notEqual(run.status, 0);
  assert.equal(fs.existsSync(path.join(f.out, "also-purchase-snapshot.json")), false);
});

test("malformed or negative quantities are rejected instead of truncated", (t) => {
  for (const value of ["10units", "-1", "3.4", "", "9007199254740992"]) {
    const f = fixture(t, ["1\tMPN-1\t100\t12.34"], [row("1", value)]);
    const run = f.run("build-also-purchase-snapshot.mjs");
    assert.notEqual(run.status, 0, value);
    assert.match(run.stderr, /invalid row/);
  }
});

test("MPN ambiguity remains excluded and index rejects legacy price-only snapshots", (t) => {
  const f = fixture(t, ["1\tSAME\t5\t1", "2\tSAME\t6\t2"], [row("1", "5"), row("2", "6")]);
  assert.equal(f.run("build-also-purchase-snapshot.mjs").status, 0);
  assert.equal(f.run("build-also-mpn-index.mjs").status, 0);
  const index = f.read("also-mpn-index.json");
  assert.equal(index.byMpn.SAME, undefined);
  assert.equal(index.ambiguousMpns.SAME.length, 2);
  fs.writeFileSync(path.join(f.out, "also-purchase-snapshot.json"), JSON.stringify({ schemaVersion: 1, byProductId: {} }));
  const rejected = f.run("build-also-mpn-index.mjs");
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /official stock.txt/);
});
