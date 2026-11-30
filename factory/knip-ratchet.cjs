#!/usr/bin/env node
// knip ratchet for the software-factory gate.
//
//   node factory/knip-ratchet.cjs <knip.json> <baseline.json>            check: fail on new items
//   node factory/knip-ratchet.cjs <knip.json> <baseline.json> --write    refresh the baseline
//
// Each finding is one key "kind|file|name". The gate fails only on keys missing from the
// baseline, so removing an old unused export never fails. Refreshing the baseline is an
// operator action: both files are factory protected paths.
"use strict";
const fs = require("fs");

const [outPath, basePath, flag] = process.argv.slice(2);
let report;
try {
  report = JSON.parse(fs.readFileSync(outPath, "utf8"));
} catch {
  console.error("FAIL: knip did not produce JSON output");
  process.exit(1);
}

const items = new Set();
for (const f of report.files || []) items.add(`files|${f}|`);
for (const issue of report.issues || []) {
  for (const [kind, list] of Object.entries(issue)) {
    if (kind === "files" || !Array.isArray(list)) continue;
    for (const entry of list) {
      const name = Array.isArray(entry) ? entry.map((e) => e.name).join("+") : entry && entry.name;
      if (name) items.add(`${kind}|${issue.file}|${name}`);
    }
  }
  if (Array.isArray(issue.files) && issue.files.length) items.add(`files|${issue.file}|`);
}

if (flag === "--write") {
  fs.writeFileSync(basePath, JSON.stringify([...items].sort(), null, 2) + "\n");
  console.log(`knip baseline written: ${items.size} items -> ${basePath}`);
  process.exit(0);
}

const baseline = new Set(fs.existsSync(basePath) ? JSON.parse(fs.readFileSync(basePath, "utf8")) : []);
const added = [...items].filter((i) => !baseline.has(i)).sort();
const fixed = [...baseline].filter((i) => !items.has(i)).length;
if (added.length) {
  console.error(`FAIL: knip found ${added.length} new unused or unlisted item(s):`);
  for (const a of added) console.error("  " + a.split("|").filter(Boolean).join("  "));
  console.error("Remove them. Only the operator refreshes factory/knip-baseline.json.");
  process.exit(1);
}
console.log(`knip: 0 new items (${items.size} known; ${fixed} baseline item(s) now fixed)`);
