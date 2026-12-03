#!/usr/bin/env node
// IUMATEC supplier preflight: READ ONLY. No credentials, uploads or Shopify writes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  process.argv.find(arg => arg.startsWith("--root="))?.slice(7) ||
  path.dirname(path.dirname(fileURLToPath(import.meta.url))),
);
const now = Date.now();
const maxAgeHours = 36;
const feeds = [
  "ArtikeldatenV2.xml",
  "PreisdatenV2.xml",
  "alltron-bilder-urls.csv",
  "alltron-energielabels.xml",
];
const candidates = [
  path.join(root, "integrations", "alltron", "out", "sonic-daily-safe", "feeds"),
  path.join(root, "integrations", "alltron", "downloads"),
];
const stat = p => { try { return fs.statSync(p); } catch { return null; } };
const fresh = s => s && s.size > 0 && ((now - s.mtimeMs) / 3_600_000) <= maxAgeHours &&
  (now - s.mtimeMs) >= -300_000;

const sources = candidates.map(dir => {
  const files = feeds.map(name => {
    const file = path.join(dir, name);
    const s = stat(file);
    return {
      name,
      exists: Boolean(s?.isFile()),
      sizeBytes: s?.isFile() ? s.size : 0,
      modifiedAt: s?.isFile() ? s.mtime.toISOString() : null,
      fresh: Boolean(s?.isFile() && fresh(s)),
    };
  });
  return { directory: path.relative(root, dir), complete: files.every(f => f.fresh), files };
});
const active = sources.find(s => s.complete) || sources[0];

const masterFile = path.join(root, "integrations", "alltron", "out", "iumatec-master-catalog.json");
const master = stat(masterFile);
const dailyPipeline = path.join(root, "scripts", "daily-alltron-pipeline.ps1");
const pipelineText = stat(dailyPipeline)?.isFile() ? fs.readFileSync(dailyPipeline, "utf8") : "";
const hardStop = /Fail\s+["']IUMATEC SAFETY: STEP 3/i.test(pipelineText);
const unsafeApply = /"STEP 5A - SUPABASE STOCK -> SHOPIFY"/.test(pipelineText) &&
  /"--apply"/.test(pipelineText);
const warnings = [];
if (!sources.some(s => s.complete)) warnings.push("ALLTRON_FEEDS_MISSING_OR_STALE");
if (!master?.isFile()) warnings.push("MASTER_MISSING");
else if (!fresh(master)) warnings.push("MASTER_STALE");
if (hardStop) warnings.push("DAILY_PIPELINE_HAS_INTENTIONAL_WRITE_LOCK");
if (unsafeApply && !hardStop) warnings.push("REVIEW_DAILY_PIPELINE_LIVE_APPLY");
const report = {
  checkedAt: new Date().toISOString(),
  mode: "READ_ONLY_NO_NETWORK_NO_WRITES",
  root,
  alltron: { maxAgeHours, sources, selectedSource: active.directory },
  master: {
    exists: Boolean(master?.isFile()),
    sizeBytes: master?.isFile() ? master.size : 0,
    modifiedAt: master?.isFile() ? master.mtime.toISOString() : null,
    fresh: Boolean(master?.isFile() && fresh(master)),
  },
  pipeline: {
    exists: Boolean(pipelineText),
    intentionalWriteLock: hardStop,
    includesLiveApplySteps: unsafeApply,
  },
  eligibleForAutomaticShopifyWrites: false,
  warnings,
};
console.log(JSON.stringify(report, null, 2));
if (warnings.length) process.exitCode = 2;
