import assert from "node:assert/strict";
import test from "node:test";
import { applyPersonDraft, deletePerson, mergeDocuments, normalize } from "../js/model.js";

test("merge matches on id and keeps both sets of links", () => {
  const base = normalize({
    people: [{ id: "a", firstName: "Sample", lastName: "Person", links: [{ type: "other", label: "One", url: "https://example.com/1" }] }],
    marriages: [],
    childLinks: [],
  });
  const incoming = normalize({
    people: [
      { id: "a", firstName: "Sample", lastName: "Person", birthDate: "1901", links: [{ type: "obituary", label: "Obituary", url: "https://example.com/obit" }] },
      { id: "b", firstName: "Example", lastName: "Spouse" },
    ],
    marriages: [{ id: "m", spouses: ["a", "b"], status: "married", startDate: "1920" }],
    childLinks: [],
  });
  const merged = mergeDocuments(base, incoming);
  assert.equal(merged.people.length, 2);
  const person = merged.people.find((item) => item.id === "a");
  assert.equal(person.birthDate, "1901");
  assert.equal(person.links.length, 2);
  assert.equal(merged.marriages.length, 1);
});

test("replace-style normalize drops unknown spouse ids", () => {
  const doc = normalize({
    people: [{ id: "a", firstName: "Sample", lastName: "Person" }],
    marriages: [{ id: "m", spouses: ["a", "missing"], status: "married" }],
    childLinks: [{ childId: "a", parentIds: ["missing"], marriageId: "m" }],
  });
  assert.equal(doc.marriages.length, 0);
  assert.equal(doc.childLinks.length, 0);
});

test("editing a person rewrites partnerships and children", () => {
  const doc = normalize({
    people: [
      { id: "a", firstName: "Sample", lastName: "Person", sex: "female" },
      { id: "b", firstName: "Example", lastName: "Spouse", sex: "male" },
      { id: "c", firstName: "Sample", lastName: "Child" },
    ],
    marriages: [],
    childLinks: [],
  });
  const saved = applyPersonDraft(doc, {
    person: { id: "a", firstName: "Sample", lastName: "Person", sex: "female", confirmed: true, links: [] },
    parents: [],
    marriages: [{ spouseId: "b", status: "married", startDate: "1950" }],
    children: [{ childId: "c", marriageId: "" }],
  });
  assert.equal(saved.marriages.length, 1);
  assert.equal(saved.marriages[0].status, "married");
  const child = saved.childLinks.find((link) => link.childId === "c");
  assert.ok(child.parentIds.includes("a"));
  const removed = applyPersonDraft(saved, {
    person: saved.people.find((person) => person.id === "a"),
    parents: [],
    marriages: [],
    children: [],
  });
  assert.equal(removed.marriages.length, 0);
  assert.equal(deletePerson(removed, "b").people.some((person) => person.id === "b"), false);
});
