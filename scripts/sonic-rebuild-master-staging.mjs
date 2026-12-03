#!/usr/bin/env node
// SONIC: build an isolated, Alltron-only comparison master without touching live data.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, "integrations", "alltron", "out");
const FEEDS = path.join(OUT, "sonic-daily-safe", "feeds");
const STAGING_ROOT = path.join(OUT, "sonic-staging");
const REQUIRED = ["ArtikeldatenV2.xml", "PreisdatenV2.xml",
  "alltron-bilder-urls.csv", "alltron-energielabels.xml"];
const OPTIONAL_INPUTS = [
  "iumatec-catalog-live.json",
  "winning-products.json",
  "iumatec-catalog-sellable.json",
  "iumatec-catalog-filtered.json",
  "iumatec-catalog-enriched.json",
];

const maxAge = 36 * 3600_000;
const now = Date.now();
for (const name of REQUIRED) {
  const full = path.join(FEEDS, name);
  if (!fs.existsSync(full)) throw new Error("Missing fresh feed: " + name);
  const s = fs.statSync(full);
  const age = now - s.mtimeMs;
  if (!s.isFile() || s.size < 100_000 || age > maxAge || age < -300_000) {
    throw new Error("Stale, small or invalid Alltron feed: " + name);
  }
}
if (!fs.existsSync(path.join(ROOT, "node_modules"))) {
  throw new Error("Missing node_modules; install project dependencies first");
}
const id = new Date().toISOString().replace(/[:.]/g, "-");
const stage = path.join(STAGING_ROOT, "master-compare-" + id);
const parsed = path.join(stage, "parsed");
const workspace = path.join(stage, "workspace");
const sandboxOut = path.join(workspace, "integrations", "alltron", "out");
const reportFile = path.join(stage, "run-report.json");
fs.mkdirSync(sandboxOut, { recursive: true });

const report = {
  checkedAt: new Date().toISOString(),
  mode: "STAGING_ONLY_ALLTRON_NO_SHOPIFY_NO_SUPABASE_WRITES",
  sourceDirectory: FEEDS,
  stage,
  alsoEnabled: false,
  originalMasterUnchanged: true,
  copiedLegacyInputs: [],
  missingLegacyInputs: [],
  steps: [],
};
function save() { fs.writeFileSync(reportFile, JSON.stringify(report, null, 2)); }
function run(label, script, cwd, env) {
  console.log("\n=== " + label + " ===");
  const child = spawnSync(process.execPath, ["--max-old-space-size=8192", script], {
    cwd, env, stdio: "inherit", timeout: 25 * 60_000,
  });
  const result = { label, exitCode: child.status, signal: child.signal, error: child.error?.message };
  report.steps.push(result);
  save();
  if (child.error || child.status !== 0) throw new Error(label + " failed: " + JSON.stringify(result));
}
try {
  run("Parse fresh Alltron feeds into isolated staging", path.join(ROOT, "scripts", "parseAlltronProducts.mjs"),
    ROOT, {
      ...process.env,
      IUMATEC_ALLTRON_FEED_DIR: FEEDS,
      IUMATEC_ALLTRON_PARSE_OUTPUT_DIR: parsed,
    });
  const freshTech = path.join(parsed, "iumatec-tech-catalog.json");
  if (!fs.existsSync(freshTech) || fs.statSync(freshTech).size < 100_000) {
    throw new Error("Fresh parsed technical catalog missing or too small");
  }
  fs.copyFileSync(freshTech, path.join(sandboxOut, "iumatec-tech-catalog.json"));
  for (const name of OPTIONAL_INPUTS) {
    const source = path.join(OUT, name);
    if (!fs.existsSync(source)) {
      report.missingLegacyInputs.push(name);
      continue;
    }
    fs.copyFileSync(source, path.join(sandboxOut, name));
    report.copiedLegacyInputs.push(name);
  }
  save();
  run("Build Alltron-only comparison master in isolated workspace",
    path.join(ROOT, "scripts", "build-master-catalog.mjs"), workspace, {
      ...process.env,
      IUMATEC_ALSO_ENABLED: "false",
    });
  const master = path.join(sandboxOut, "iumatec-master-catalog.json");
  if (!fs.existsSync(master) || fs.statSync(master).size < 100_000) {
    throw new Error("Staged comparison master missing or too small");
  }
  report.result = {
    stagedMasterPath: master,
    stagedMasterBytes: fs.statSync(master).size,
    currentMasterPath: path.join(OUT, "iumatec-master-catalog.json"),
    currentMasterBytes: fs.existsSync(path.join(OUT, "iumatec-master-catalog.json"))
      ? fs.statSync(path.join(OUT, "iumatec-master-catalog.json")).size : null,
    readyForLiveWrites: false,
  };
  report.finishedAt = new Date().toISOString();
  save();
  console.log("\nSONIC staged master complete. Report: " + reportFile);
} catch (error) {
  report.failure = error.message;
  save();
  console.error("SONIC staging failed safely: " + error.message);
  process.exitCode = 1;
}
