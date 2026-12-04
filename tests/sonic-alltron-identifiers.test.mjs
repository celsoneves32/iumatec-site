import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import iconv from "iconv-lite";

test("Alltron joins costs without altering leading zeros, decimal-looking MPN or text", t => {
  const root = mkdtempSync(join(tmpdir(), "sonic-alltron-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const inputs = join(root, "integrations", "alltron", "downloads");
  mkdirSync(inputs, { recursive: true });
  const declaration = '<?xml version="1.0" encoding="Windows-1252"?>';
  const articles = `<items><item><LITM>00123</LITM><part_number><LITT>TEST A</LITT>
    <MITM>825.160</MITM><EITM>0192545863971</EITM></part_number>
    <part_description><DESC>Bürogerät – Weiss</DESC></part_description>
    <additional_information><STQU>0</STQU><GWGH>1.25</GWGH></additional_information></item>
    <item><LITM>000124</LITM><part_number><LITT>TEST B</LITT>
    <MITM>00123</MITM><EITM>0012345678905</EITM></part_number>
    <part_description><DESC>Testartikel</DESC></part_description>
    <additional_information><STQU>-3</STQU></additional_information></item></items>`;
  const prices = `<prices><item><LITM>00123</LITM><price><EXPR>20.87</EXPR>
    <INPR>22.56</INPR><VATR>8.10</VATR></price></item><item><LITM>000124</LITM>
    <price><EXPR>19.50</EXPR><INPR>21.08</INPR></price></item></prices>`;
  writeFileSync(join(inputs, "ArtikeldatenV2.xml"), iconv.encode(declaration + articles, "windows-1252"));
  writeFileSync(join(inputs, "PreisdatenV2.xml"), iconv.encode(declaration + prices, "windows-1252"));
  const env = { ...process.env };
  delete env.IUMATEC_ALLTRON_FEED_DIR;
  delete env.IUMATEC_ALLTRON_PARSE_OUTPUT_DIR;
  const result = spawnSync(process.execPath, [resolve("scripts/parseAlltronProducts.mjs")], {
    cwd: root, env, encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const items = JSON.parse(readFileSync(join(root, "integrations/alltron/out/iumatec-tech-catalog.json"), "utf8"));
  assert.deepEqual(items.map(item => [
    item.litm, item.internalNumber, item.ean, item.expr, item.stock, item.inStock,
  ]), [
    ["00123", "825.160", "0192545863971", 20.87, 0, false],
    ["000124", "00123", "0012345678905", 19.5, -3, false],
  ]);
  assert.equal(items[0].title, "Bürogerät – Weiss");
  assert.equal(items[0].vat, 8.1);
  assert.equal(items[0].weight, 1.25);
});
