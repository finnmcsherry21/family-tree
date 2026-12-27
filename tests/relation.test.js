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
});

const round4 = {
  "r4-yelle-25": "6th-great-grandfather",
  "r4-berthiaume-279": "6th-great-grandmother",
  "r4-lussie-4": "6th-great-grandfather",
  "r4-dussault-297": "6th-great-grandmother",
  "r4-beaulieu-681": "6th-great-grandfather",
  "r4-groulx-163": "6th-great-grandmother",
  "r4-payfer-10": "6th-great-grandfather",
  "r4-robineau-53": "6th-great-grandmother",
  "r4-diel-130": "7th-great-grandfather",
  "r4-caille-82": "7th-great-grandmother",
  "r4-berthiaume-10": "7th-great-grandfather",
  "r4-dupaul-6": "7th-great-grandmother",
  "r4-lussier-169": "7th-great-grandfather",
  "r4-desjardins-110": "7th-great-grandmother",
  "r4-dussault-281": "7th-great-grandfather",
  "r4-prou-125": "7th-great-grandmother",
  "r4-beaulieu-384": "7th-great-grandfather",
  "r4-boudrias-12": "7th-great-grandmother",
  "r4-groulx-162": "7th-great-grandfather",
  "r4-devoyau-24": "7th-great-grandmother",
  "r4-payfer-4": "7th-great-grandfather",
  "r4-ethier-242": "7th-great-grandmother",
  "r4-robineau-23": "7th-great-grandfather",
  "r4-prouix-2": "7th-great-grandmother",
  "r4-diel-50": "8th-great-grandfather",
  "r4-boyer-684": "8th-great-grandmother",
  "r4-caille-51": "8th-great-grandfather",
  "r4-babeu-9": "8th-great-grandmother",
  "r4-berthiaume-15": "8th-great-grandfather",
  "r4-bouvier-8": "8th-great-grandmother",
  "r4-dupaul-3": "8th-great-grandfather",
  "r4-bouvier-4": "8th-great-grandmother",
  "r4-lussier-69": "8th-great-grandfather",
  "r4-senecal-148": "8th-great-grandmother",
  "r4-desjardins-105": "8th-great-grandfather",
  "r4-brien-132": "8th-great-grandmother",
  "r4-dussault-102": "8th-great-grandfather",
  "r4-constantineau-3": "8th-great-grandmother",
  "r4-robineau-24": "8th-great-grandfather",
  "r4-maranda-76": "8th-great-grandmother",
};

test("the forty round-four ancestors exist, match their relations, and the tree has 765 mapped birthplaces", () => {
  assert.equal(Object.keys(round4).length, 40);
  assert.equal(family.people.length, 1070);
  assert.equal(family.people.some((person) => person.confirmed === false), false);
  const known = family.people.filter((person) => person.birthplace && typeof person.birthplaceLat === "number" && typeof person.birthplaceLon === "number");
  assert.equal(known.length, 765);
  for (const [id, expected] of Object.entries(round4)) {
    const person = family.people.find((item) => item.id === id);
    assert.ok(person, id);
    assert.ok(person.birthplace && person.birthplaceLat != null, `${id} birthplace`);
    assert.ok((person.links || []).some((link) => link.url), `${id} source`);
    assert.equal(relationTo(family, id), expected, person.displayName || id);
  }
  assert.equal(relationTo(family, "r4-desjardins-105"), "8th-great-grandfather");
  assert.equal(relationTo(family, "r4-robineau-24"), "8th-great-grandfather");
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
