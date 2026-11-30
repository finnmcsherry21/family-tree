#!/usr/bin/env node
/**
 * Geometry check for the family tree.
 * Fails if any cards overlap or any connector segments lie on the same
 * line and overlap. Prints how many connectors still cross; those crossings
 * are drawn with a hop in the browser.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { layoutTree, LAYOUT } from "../js/layout.js";
import { analyzeLayout } from "../js/geometry.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const familyPath = path.join(root, "data/family.json");
const samplePath = path.join(root, "data/sample.json");

function check(label, doc) {
  const hidden = layoutTree(doc, { includeUnconfirmed: false });
  const shown = layoutTree(doc, { includeUnconfirmed: true });
  const hiddenStats = analyzeLayout(hidden, LAYOUT.cardW, LAYOUT.cardH);
  const shownStats = analyzeLayout(shown, LAYOUT.cardW, LAYOUT.cardH);
  return {
    label,
    cards: hidden.cards.length,
    cardOverlaps: hiddenStats.cardOverlaps,
    collinearOverlaps: hiddenStats.collinearOverlaps,
    crossings: hiddenStats.crossings,
    withUnconfirmed: {
      cards: shown.cards.length,
      cardOverlaps: shownStats.cardOverlaps,
      collinearOverlaps: shownStats.collinearOverlaps,
      crossings: shownStats.crossings,
    },
  };
}

const family = JSON.parse(fs.readFileSync(familyPath, "utf8"));
const sample = JSON.parse(fs.readFileSync(samplePath, "utf8"));
const report = {
  family: check("family", family),
  sample: check("sample", sample),
};
console.log(JSON.stringify(report, null, 2));

const problems = [];
for (const result of Object.values(report)) {
  if (result.cardOverlaps) problems.push(`${result.label}: ${result.cardOverlaps} card overlaps`);
  if (result.collinearOverlaps) problems.push(`${result.label}: ${result.collinearOverlaps} collinear connector overlaps`);
  if (result.withUnconfirmed.cardOverlaps) problems.push(`${result.label} with unconfirmed: card overlaps`);
  if (result.withUnconfirmed.collinearOverlaps) problems.push(`${result.label} with unconfirmed: collinear connector overlaps`);
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
