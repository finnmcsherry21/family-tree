import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runSearch } from "../js/search.js";

const family = JSON.parse(readFileSync(new URL("../data/family.json", import.meta.url), "utf8"));
const irishIds = [
  "ie-john-spillane",
  "ie-honora-revatto",
  "ie-william-spillane",
  "ie-william-revatto",
  "ie-john-wright",
  "ie-mary-kinsella",
  "ie-joseph-wright",
  "ie-james-kinsella",
];

test("the civil-register Irish ancestors and corrected births are in the tree", () => {
  assert.equal(family.people.length, 1070);
  assert.equal(family.people.some((person) => person.confirmed === false), false);
  const known = family.people.filter((person) => typeof person.birthplaceLat === "number" && typeof person.birthplaceLon === "number");
  assert.equal(known.length, 765);
  const thomas = family.people.find((person) => person.id === "obit-thomas-spillane");
  assert.equal(thomas.birthplace, "Ringabella, Ballyfeard, Kinsale, County Cork, Ireland");
  assert.equal(thomas.birthplacePrecision, "city");
  assert.ok(thomas.links.some((link) => link.url.includes("cibi-9113106")));
  const ellen = family.people.find((person) => person.id === "obit-ellen-spillane");
  assert.equal(ellen.birthDate, "1875-02-03");
  assert.match(ellen.birthplace, /Green Street, Wexford/);
  for (const id of irishIds) assert.ok(family.people.some((person) => person.id === id), id);
  const link = family.childLinks.find((item) => item.childId === "obit-thomas-spillane");
  assert.deepEqual(link.parentIds, ["ie-john-spillane", "ie-honora-revatto"]);
  for (const childId of ["obit-ellen-spillane", "r6-frances-m-wright-donovan", "r6-john-p-wright", "r6-anastasia-m-wright-makin"]) {
    const child = family.childLinks.find((item) => item.childId === childId);
    assert.deepEqual(child.parentIds, ["ie-john-wright", "ie-mary-kinsella"], childId);
  }
});

test("born in Ireland lists the Ringabella and Wexford ancestors", () => {
  const result = runSearch(family, { origin: "Ireland", sort: "name" });
  const ids = new Set(result.people.map((person) => person.id));
  for (const id of ["obit-thomas-spillane", "obit-ellen-spillane", ...irishIds]) {
    assert.equal(ids.has(id), true, id);
  }
  assert.ok(result.total >= 10);
});

test("French men who married are men born in France with a spouse", () => {
  const result = runSearch(family, { origin: "France", sex: "male", family: "married" });
  assert.ok(result.total > 0);
  for (const person of result.people) {
    assert.equal(person.sex, "male");
    assert.match(person.birthplace, /France/);
    assert.ok(family.marriages.some((marriage) => marriage.spouses.includes(person.id)));
  }
});

test("oldest woman in the United States is a single earliest match", () => {
  const result = runSearch(family, { origin: "United States", sex: "female", sort: "oldest", display: "top1" });
  assert.equal(result.people.length, 1);
  assert.ok(result.total >= 1);
  const year = Number(result.people[0].birthDate.slice(0, 4));
  for (const person of family.people) {
    if (person.sex !== "female" || !/USA|United States/.test(person.birthplace || "")) continue;
    const born = Number(String(person.birthDate || "").slice(0, 4));
    if (born) assert.ok(born >= year);
  }
});

test("blood relatives, military service, and most-children sort", () => {
  const blood = runSearch(family, { relationship: "blood" });
  assert.equal(blood.people.some((person) => person.id === "fe-START"), true);
  assert.equal(blood.people.some((person) => person.id === "fe-IOZMY"), false);
  const military = runSearch(family, { family: "military" });
  assert.equal(military.people.some((person) => person.id === "fe-YAP1B"), true);
  const children = runSearch(family, { sort: "children", display: "top1" });
  const top = children.people[0];
  const countOf = (id) => family.childLinks.filter((link) => link.parentIds.includes(id)).length;
  for (const person of family.people) assert.ok(countOf(person.id) <= countOf(top.id));
});

test("born before a year keeps only earlier births", () => {
  const result = runSearch(family, { bornBefore: "1700", sort: "oldest" });
  assert.ok(result.total > 0);
  for (const person of result.people) assert.ok(Number(person.birthDate.slice(0, 4)) < 1700);
  assert.equal(result.people[0].birthDate.slice(0, 4), "1460");
});
