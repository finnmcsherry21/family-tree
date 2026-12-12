import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { ancestryBreakdown, colorForOrigin, originFromPlace } from "../js/ancestry.js";
import { relationTo } from "../js/relation.js";
import { analyzeLayout } from "../js/geometry.js";
import { LAYOUT, layoutTree } from "../js/layout.js";
import { bloodRelativeIds, findOldestAncestor, mcsherryLineIds, siblingsOf } from "../js/model.js";

const family = JSON.parse(readFileSync(new URL("../data/family.json", import.meta.url), "utf8"));

function shares(result) {
  return Object.fromEntries(result.slices.map((slice) => [slice.label, slice.share]));
}

test("a birthplace is read as the country or region it names", () => {
  assert.equal(originFromPlace("Montgardon, Manche, Normandy, France"), "France");
  assert.equal(originFromPlace("Saint-Constant, La Prairie, Quebec, Canada"), "Québec / French");
  assert.equal(originFromPlace("St. Thomas, Elgin County, Ontario, Canada"), "Canada");
  assert.equal(originFromPlace("County Cork, Ireland"), "Ireland");
  assert.equal(originFromPlace("Belfast, Northern Ireland"), "Ireland");
  assert.equal(originFromPlace("Taunton, Bristol County, Massachusetts, USA"), "United States");
  assert.equal(originFromPlace("Mohawk River valley, New York (then New England frontier), USA"), "United States");
  assert.equal(originFromPlace("Algonquin territory (Trois-Rivières region), Quebec, Canada"), "Algonquin");
  assert.equal(originFromPlace("Ronse, East Flanders, Belgium"), "Belgium");
  assert.equal(originFromPlace("Palatinate, Germany"), "Germany");
  assert.equal(originFromPlace("Bradninch, Devon, England"), "Britain");
  assert.equal(originFromPlace(""), "Undocumented");
  assert.equal(colorForOrigin("Ireland"), "#10b981");
  assert.equal(colorForOrigin("Québec / French"), "#38bdf8");
  assert.equal(colorForOrigin("France"), "#f59e0b");
  assert.equal(colorForOrigin("United States"), "#f43f5e");
  assert.equal(colorForOrigin("Britain"), "#a78bfa");
  assert.equal(colorForOrigin("Canada"), "#14b8a6");
  assert.equal(colorForOrigin("Germany"), "#fb923c");
  assert.equal(colorForOrigin("Algonquin"), "#c026d3");
});

test("recorded parents split the chart, and a single recorded parent carries the line", () => {
  const doc = {
    people: [
      { id: "child", birthplace: "Boston, Massachusetts, USA" },
      { id: "father", birthplace: "Paris, France" },
      { id: "mother", birthplace: "County Cork, Ireland" },
      { id: "only", birthplace: "" },
      { id: "french", birthplace: "Lyon, France" },
      { id: "blank", birthplace: "" },
    ],
    childLinks: [
      { childId: "child", parentIds: ["father", "mother"] },
      { childId: "only", parentIds: ["french"] },
      { childId: "blank", parentIds: [] },
    ],
  };
  const both = ancestryBreakdown(doc, "child");
  assert.equal(shares(both).France, 0.5);
  assert.equal(shares(both).Ireland, 0.5);
  assert.equal(both.documentedShare, 1);
  assert.equal(both.slices.some((slice) => slice.label === "Undocumented"), false);
  const one = ancestryBreakdown(doc, "only");
  assert.equal(shares(one).France, 1);
  assert.ok(one.documentedShare > 0 && one.documentedShare < 1);
  const none = ancestryBreakdown(doc, "blank");
  assert.equal(none.slices.length, 0);
  assert.equal(none.documentedShare, 0);
});

test("a birthplace along the way does not replace an earlier documented origin", () => {
  const doc = {
    people: [
      { id: "child" },
      { id: "parent", birthplace: "Taunton, Massachusetts, USA" },
      { id: "grand", birthplace: "Paris, France" },
    ],
    childLinks: [
      { childId: "child", parentIds: ["parent"] },
      { childId: "parent", parentIds: ["grand"] },
    ],
  };
  const result = ancestryBreakdown(doc, "child");
  assert.equal(shares(result).France, 0.5);
  assert.equal(shares(result)["United States"], 0.5);
  assert.equal(result.documentedShare, 0.5);
});

test("Finn's chart shows known origins only, scaled to the full ring", () => {
  const result = ancestryBreakdown(family, "fe-START");
  assert.ok(result.documentedShare > 0 && result.documentedShare <= 1);
  assert.equal(result.slices.some((slice) => slice.label === "Undocumented"), false);
  assert.equal(result.slices.reduce((sum, slice) => sum + Math.round(slice.percent * 10), 0), 1000);
  const ireland = result.slices.find((slice) => slice.label === "Ireland");
  assert.ok(ireland && ireland.percent >= 18);
  assert.ok(result.documentedShare > 0.5);
  const labels = result.slices.map((slice) => slice.label);
  assert.ok(labels.includes("Québec / French"));
  assert.ok(labels.includes("United States"));
  assert.ok(labels.includes("France"));
  assert.ok(labels.includes("Germany"));
  assert.ok(labels.includes("Algonquin"));
  assert.ok(labels.includes("Belgium"));
  const germany = result.slices.find((slice) => slice.label === "Germany");
  assert.ok(germany.share > 0 && germany.percent > 1);
  const belgium = result.slices.find((slice) => slice.label === "Belgium");
  assert.ok(belgium.share > 0);
  const pierre = ancestryBreakdown(family, "r4-desjardins-105");
  assert.equal(shares(pierre).France, 1);
});

test("full siblings share both parents, and a different second parent is a half-sibling", () => {
  const doc = {
    people: [
      { id: "mom" }, { id: "dad" }, { id: "other" },
      { id: "finn" }, { id: "brother" }, { id: "half" }, { id: "lone" }, { id: "also" },
    ],
    childLinks: [
      { childId: "finn", parentIds: ["mom", "dad"] },
      { childId: "brother", parentIds: ["dad", "mom"] },
      { childId: "half", parentIds: ["mom", "other"] },
      { childId: "lone", parentIds: ["mom"] },
      { childId: "also", parentIds: ["mom"] },
    ],
  };
  const kinds = Object.fromEntries(siblingsOf(doc, "finn").map((row) => [row.id, row.kind]));
  assert.equal(kinds.brother, "full");
  assert.equal(kinds.half, "half");
  assert.equal(kinds.lone, "half");
  assert.equal(kinds.finn, undefined);
  const loneKinds = Object.fromEntries(siblingsOf(doc, "lone").map((row) => [row.id, row.kind]));
  assert.equal(loneKinds.also, "full");
  assert.equal(loneKinds.finn, "half");
});

test("the oldest ancestor is Finn's earliest-born direct ancestor", () => {
  const id = findOldestAncestor(family, "fe-START");
  const person = family.people.find((item) => item.id === id);
  assert.equal(person.id, "r9-higman-jean");
  assert.equal(person.displayName, "Jean (Johann) Higman");
  assert.equal(person.birthDate, "1460");
  const ancestors = new Set();
  const parents = new Map(family.people.map((item) => [item.id, []]));
  for (const link of family.childLinks) {
    if (parents.has(link.childId)) parents.set(link.childId, link.parentIds);
  }
  const queue = ["fe-START"];
  while (queue.length) {
    const current = queue.shift();
    for (const parentId of parents.get(current) || []) {
      if (ancestors.has(parentId)) continue;
      ancestors.add(parentId);
      queue.push(parentId);
    }
  }
  assert.equal(ancestors.has(id), true);
  for (const ancestorId of ancestors) {
    const year = Number(String(family.people.find((item) => item.id === ancestorId)?.birthDate || "").slice(0, 4));
    if (year) assert.ok(year >= 1460);
  }
});

test("blood relatives keep Finn's family and leave out married-in spouses", () => {
  const blood = bloodRelativeIds(family, "fe-START");
  for (const id of ["fe-START", "fe-G4MKU", "fe-MAEX6", "fe-XTZ6Z", "obit-thomas-spillane", "obit-ellen-spillane"]) {
    assert.equal(blood.has(id), true, id);
  }
  assert.equal(blood.has("fe-IOZMY"), false);
  assert.equal(blood.has("obit-betty-davis"), false);
});

test("the blood-relatives tree has no overlaps and solid parent lines", () => {
  const blood = bloodRelativeIds(family, "fe-START");
  const visible = new Set(family.people.filter((person) => blood.has(person.id)).map((person) => person.id));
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
  assert.equal(layout.cards.some((card) => card.id === "fe-IOZMY"), false);
  assert.equal(layout.cards.some((card) => card.id === "fe-START"), true);
});

test("the McSherry line keeps the paternal chain, McSherry siblings and children, and their spouses", () => {
  const line = mcsherryLineIds(family, "fe-START");
  for (const id of ["fe-START", "fe-G4MKU", "fe-MAEX6", "fe-BY9MG", "fe-NPNI4", "r26-barney-t-mcsherry", "fe-XTZ6Z"]) {
    assert.equal(line.has(id), true, id);
  }
  assert.equal(line.has("obit-thomas-spillane"), false);
  assert.equal(line.has("ie-john-spillane"), false);
  for (const id of ["r7-patrick-mcsharry-1853", "r7-bridget-rooney-mcsherry", "r7-james-mcsherry-1881", "r7-pat-mcsherry-1882", "r7-anna-delia-mcsherry-mahoney", "r7-philip-mcsherry-1887", "r7-edward-mahoney"]) {
    assert.equal(line.has(id), true, id);
  }
  assert.equal(relationTo(family, "r7-patrick-mcsharry-1853"), "3rd-great-grandfather");
  const visible = line;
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
  assert.equal(layout.lines.some((lineItem) => (lineItem.kind === "stem" || lineItem.kind === "bus") && lineItem.dashed), false);
});

test("Finn McSherry's brother is listed as a full sibling", () => {
  const finn = family.people.find((person) => person.id === "fe-START");
  const brother = family.people.find((person) => person.displayName === "Daley McSherry" || (person.firstName === "Daley" && person.lastName === "McSherry"));
  assert.ok(finn);
  assert.ok(brother);
  const row = siblingsOf(family, finn.id).find((item) => item.id === brother.id);
  assert.equal(row?.kind, "full");
});
