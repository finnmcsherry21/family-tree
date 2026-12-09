import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { relationTo } from "../js/relation.js";
import { applyPersonDraft, normalize } from "../js/model.js";

const family = JSON.parse(readFileSync(new URL("../data/family.json", import.meta.url), "utf8"));

const cases = {
  "fe-START": "You",
  "fe-MAEX6": "father",
  "fe-XTZ6Z": "mother",
  "fe-G4MKU": "sibling",
  "fe-SJFUZ": "first cousin",
  "fe-D3BQ6": "great-grandfather",
  "obit-hormidas-yelle": "3rd-great-grandfather",
  "obit-betty-davis": "step-grandmother",
  "obit-terri": "half-aunt",
  "fe-IOZMY": "former wife of your uncle Kevin McSherry",
  "fe-L0JI0": "first cousin once removed",
  "fe-VYI1B": "great-uncle",
  "r26-louise-dufour-yelle": "wife of your great-granduncle Raymond Paul Yelle",
  "obit-harold-watkins": "father of Wanda W. Yelle (Watkins) (wife or partner of your great-uncle Paul J. Yelle)",
};

const newRelatives = {
  "r3-andre-diel-yelle": "5th-great-grandfather",
  "r3-marie-josephte-lussier": "5th-great-grandmother",
  "r3-joseph-beaulieu": "5th-great-grandfather",
  "r3-cecile-payfer": "5th-great-grandmother",
  "r3-eugene-joseph-yelle": "great-great-granduncle",
  "r3-yvonne-yelle-sutton": "great-great-grandaunt",
  "r3-harry-l-sutton": "husband of your great-great-grandaunt Yvonne Sutton (Yelle)",
  "r3-barbara-sutton-oneil": "first cousin three times removed",
  "r3-henry-yelle-1901": "great-great-granduncle",
  "r3-hector-demers": "husband of your great-grandaunt Yvette Demers (Yelle)",
  "r3-richard-p-demers": "first cousin twice removed",
};

test("the eleven new relatives are in the tree and match their relations", () => {
  assert.equal(Object.keys(newRelatives).length, 11);
  for (const [id, expected] of Object.entries(newRelatives)) {
    const person = family.people.find((item) => item.id === id);
    assert.ok(person, id);
    assert.equal(relationTo(family, id), expected, person.displayName || id);
  }
  const known = family.people.filter((person) => person.birthplace && person.birthplaceLat != null);
  assert.equal(family.people.length, 203);
  assert.equal(known.length, 51);
});

test("relation to Finn matches the checked family cases", () => {
  for (const [id, expected] of Object.entries(cases)) {
    assert.equal(relationTo(family, id), expected, id);
  }
});

test("someone with no path to Finn is not connected", () => {
  const doc = {
    ...family,
    people: [...family.people, { id: "stranger", firstName: "Stranger", lastName: "Example", sex: "unknown" }],
  };
  assert.equal(relationTo(doc, "stranger"), "Not connected");
  assert.equal(relationTo(doc, "missing"), "Not connected");
});

test("a half-sibling shares one parent and is not a full sibling", () => {
  const doc = normalize({
    focusId: "finn",
    people: [
      { id: "finn", firstName: "Finn", sex: "male" },
      { id: "mom", firstName: "Mom", sex: "female" },
      { id: "dad", firstName: "Dad", sex: "male" },
      { id: "other", firstName: "Other", sex: "male" },
      { id: "half", firstName: "Half", sex: "female" },
    ],
    marriages: [],
    childLinks: [
      { childId: "finn", parentIds: ["mom", "dad"] },
      { childId: "half", parentIds: ["mom", "other"] },
    ],
  });
  assert.equal(relationTo(doc, "half", "finn"), "half-sibling");
  assert.equal(relationTo(doc, "mom", "finn"), "mother");
});

test("birthplace coordinates survive normalize and editing", () => {
  const doc = normalize({
    people: [{
      id: "a",
      firstName: "Sample",
      lastName: "Person",
      birthplace: "Taunton, Massachusetts",
      birthplaceLat: 41.9,
      birthplaceLon: -71.09,
      birthplacePrecision: "city",
    }, {
      id: "b",
      firstName: "Unknown",
      birthplace: "unknown",
      birthplaceLat: null,
      birthplaceLon: null,
    }],
    marriages: [],
    childLinks: [],
  });
  const known = doc.people.find((person) => person.id === "a");
  assert.equal(known.birthplace, "Taunton, Massachusetts");
  assert.equal(known.birthplaceLat, 41.9);
  assert.equal(known.birthplacePrecision, "city");
  assert.equal(doc.people.find((person) => person.id === "b").birthplace, "");
  const saved = applyPersonDraft(doc, {
    person: { ...known, lastName: "Renamed" },
    parents: [],
    marriages: [],
    children: [],
  });
  const updated = saved.people.find((person) => person.id === "a");
  assert.equal(updated.birthplaceLat, 41.9);
  assert.equal(updated.lastName, "Renamed");
});
