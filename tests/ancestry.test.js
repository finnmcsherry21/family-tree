import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { ancestryBreakdown, originFromPlace } from "../js/ancestry.js";

const family = JSON.parse(readFileSync(new URL("../data/family.json", import.meta.url), "utf8"));

function shares(slices) {
  return Object.fromEntries(slices.map((slice) => [slice.label, slice.share]));
}

test("a birthplace is read as the country or region it names", () => {
  assert.equal(originFromPlace("Montgardon, Manche, Normandy, France"), "France");
  assert.equal(originFromPlace("Saint-Constant, La Prairie, Quebec, Canada"), "Québec / French");
  assert.equal(originFromPlace("St. Thomas, Elgin County, Ontario, Canada"), "Canada");
  assert.equal(originFromPlace("County Cork, Ireland"), "Ireland");
  assert.equal(originFromPlace("Taunton, Bristol County, Massachusetts, USA"), "United States");
  assert.equal(originFromPlace("Mohawk River valley, New York (then New England frontier), USA"), "United States");
  assert.equal(originFromPlace(""), "Undocumented");
});

test("each parent is half, and a missing parent stays undocumented", () => {
  const doc = {
    people: [
      { id: "child", birthplace: "Boston, Massachusetts, USA" },
      { id: "father", birthplace: "Paris, France" },
      { id: "mother", birthplace: "County Cork, Ireland" },
      { id: "only", birthplace: "" },
      { id: "french", birthplace: "Lyon, France" },
    ],
    childLinks: [
      { childId: "child", parentIds: ["father", "mother"] },
      { childId: "only", parentIds: ["french"] },
    ],
  };
  const both = shares(ancestryBreakdown(doc, "child"));
  assert.equal(both.France, 0.5);
  assert.equal(both.Ireland, 0.5);
  const one = shares(ancestryBreakdown(doc, "only"));
  assert.equal(one.France, 0.5);
  assert.equal(one.Undocumented, 0.5);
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
  const slices = shares(ancestryBreakdown(doc, "child"));
  assert.equal(slices.France, 0.25);
  assert.equal(slices.Undocumented, 0.75);
  assert.equal(slices["United States"], undefined);
});

test("Finn's chart uses only documented lines and the shares add to one", () => {
  const slices = ancestryBreakdown(family, "fe-START");
  const total = slices.reduce((sum, slice) => sum + slice.share, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.equal(slices.reduce((sum, slice) => sum + slice.percent, 0), 100);
  const labels = slices.map((slice) => slice.label);
  assert.ok(labels.includes("France") || labels.includes("Québec / French"));
  assert.ok(labels.includes("Undocumented") || labels.includes("United States"));
  assert.ok(slices.every((slice) => slice.percent > 0));
  const pierre = shares(ancestryBreakdown(family, "r4-desjardins-105"));
  assert.equal(pierre.France, 1);
});
