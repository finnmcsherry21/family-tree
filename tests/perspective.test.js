import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { relationTo } from "../js/relation.js";
import { analyzeLayout } from "../js/geometry.js";
import { LAYOUT, layoutTree } from "../js/layout.js";
import { bloodRelativeIds } from "../js/model.js";
import { runSearch } from "../js/search.js";

const family = JSON.parse(readFileSync(new URL("../data/family.json", import.meta.url), "utf8"));
const kelli = "fe-XTZ6Z";

test("Kelli's perspective makes Finn her son and her parents her parents", () => {
  assert.equal(relationTo(family, kelli, kelli), "You");
  assert.equal(relationTo(family, "fe-START", kelli), "son");
  assert.equal(relationTo(family, "fe-RNVUE", kelli), "father");
  assert.equal(relationTo(family, "fe-PSI7K", kelli), "mother");
  assert.equal(relationTo(family, "fe-YAP1B", kelli), "grandfather");
  assert.equal(relationTo(family, "fe-JRUWL", kelli), "grandfather");
  assert.equal(relationTo(family, "fe-YAP1B", "fe-START"), "great-grandfather");
});

test("blood relatives of Kelli include her son and father, not her husband", () => {
  const blood = bloodRelativeIds(family, kelli);
  assert.equal(blood.has("fe-START"), true);
  assert.equal(blood.has("fe-RNVUE"), true);
  assert.equal(blood.has("fe-PSI7K"), true);
  assert.equal(blood.has("fe-YAP1B"), true);
  assert.equal(blood.has("fe-MAEX6"), false);
  const search = runSearch(family, { relationship: "blood" }, kelli);
  const ids = new Set(search.people.map((person) => person.id));
  assert.equal(ids.has("fe-START"), true);
  assert.equal(ids.has("fe-MAEX6"), false);
  const visible = blood;
  const doc = {
    ...family,
    people: family.people.filter((person) => visible.has(person.id)),
    marriages: family.marriages.filter((marriage) => marriage.spouses.every((id) => visible.has(id))),
    childLinks: family.childLinks
      .filter((link) => visible.has(link.childId))
      .map((link) => ({ ...link, parentIds: link.parentIds.filter((id) => visible.has(id)) }))
      .filter((link) => link.parentIds.length),
  };
  const layout = layoutTree(doc, { includeUnconfirmed: true });
  const report = analyzeLayout(layout, LAYOUT.cardW, LAYOUT.cardH);
  assert.equal(report.cardOverlaps, 0);
  assert.equal(report.collinearOverlaps, 0);
  assert.equal(layout.lines.some((line) => (line.kind === "stem" || line.kind === "bus") && line.dashed), false);
});
