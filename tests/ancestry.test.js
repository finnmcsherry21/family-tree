import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { ancestryBreakdown, colorForOrigin, originFromPlace } from "../js/ancestry.js";
import { siblingsOf } from "../js/model.js";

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
  assert.equal(originFromPlace(""), "Undocumented");
  assert.equal(colorForOrigin("Ireland"), "#10b981");
  assert.equal(colorForOrigin("Québec / French"), "#38bdf8");
  assert.equal(colorForOrigin("France"), "#f59e0b");
  assert.equal(colorForOrigin("United States"), "#f43f5e");
  assert.equal(colorForOrigin("Britain"), "#a78bfa");
  assert.equal(colorForOrigin("Canada"), "#14b8a6");
  assert.equal(colorForOrigin("Germany"), "#fb923c");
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
  assert.equal(one.documentedShare, 1);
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
  assert.equal(shares(result).France, 1);
  assert.equal(shares(result)["United States"], undefined);
  assert.equal(result.documentedShare, 1);
});

test("Finn's chart shows known origins only, scaled to the full ring", () => {
  const result = ancestryBreakdown(family, "fe-START");
  assert.ok(result.documentedShare > 0 && result.documentedShare <= 1);
  assert.equal(result.slices.some((slice) => slice.label === "Undocumented"), false);
  assert.equal(result.slices.reduce((sum, slice) => sum + Math.round(slice.percent * 10), 0), 1000);
  const labels = result.slices.map((slice) => slice.label);
  assert.ok(labels.includes("France") || labels.includes("Québec / French"));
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

test("Finn McSherry's brother is listed as a full sibling", () => {
  const finn = family.people.find((person) => person.id === "fe-START");
  const brother = family.people.find((person) => person.displayName === "Daley McSherry" || (person.firstName === "Daley" && person.lastName === "McSherry"));
  assert.ok(finn);
  assert.ok(brother);
  const row = siblingsOf(family, finn.id).find((item) => item.id === brother.id);
  assert.equal(row?.kind, "full");
});
