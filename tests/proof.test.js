import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { family } from "../data/family.js";
import { linksOutsideSources, mergeDocuments, normalize, normalizeSource } from "../js/model.js";

const real = JSON.parse(fs.readFileSync(new URL("../data/family.json", import.meta.url), "utf8"));

test("the tree passed 1,000 people with at least 250 new verified relatives", () => {
  assert.equal(real.people.length, family.people.length);
  const added = real.people.filter((person) => person.id.startsWith("r27-"));
  assert.equal(real.people.length - added.length, 752);
  assert.ok(added.length >= 250, `added ${added.length}`);
  assert.ok(real.people.length >= 1000);
  assert.equal(new Set(real.people.map((person) => person.id)).size, real.people.length);
});

test("every person has a proof summary and at least one source", () => {
  for (const person of real.people) {
    assert.equal(typeof person.proof, "string", person.id);
    assert.ok(person.proof.trim().length > 20, `${person.id} proof`);
    assert.ok(Array.isArray(person.sources) && person.sources.length > 0, `${person.id} sources`);
    for (const source of person.sources) {
      assert.ok(source.label, `${person.id} source label`);
      assert.ok(source.type, `${person.id} source type`);
      assert.equal(typeof source.url, "string", `${person.id} source url`);
      if (source.url) assert.match(source.url, /^https?:\/\//, `${person.id} ${source.url}`);
    }
    const urls = person.sources.map((source) => source.url).filter(Boolean);
    assert.equal(new Set(urls).size, urls.length, `${person.id} repeats a source URL`);
  }
});

test("every new relative cites a clickable WikiTree profile", () => {
  for (const person of real.people.filter((item) => item.id.startsWith("r27-"))) {
    assert.ok(person.sources.some((source) => source.type === "WikiTree" && /^https:\/\/www\.wikitree\.com\/wiki\//.test(source.url)), person.id);
    assert.match(person.proof, /WikiTree/);
  }
});

test("family relationships are intact: no broken, duplicate, or circular links", () => {
  const ids = new Set(real.people.map((person) => person.id));
  const marriageIds = new Set(real.marriages.map((marriage) => marriage.id));
  for (const marriage of real.marriages) {
    assert.equal(marriage.spouses.length, 2, marriage.id);
    assert.notEqual(marriage.spouses[0], marriage.spouses[1], marriage.id);
    for (const id of marriage.spouses) assert.ok(ids.has(id), `${marriage.id} -> ${id}`);
  }
  const parents = new Map();
  for (const link of real.childLinks) {
    assert.ok(ids.has(link.childId), link.childId);
    assert.equal(parents.has(link.childId), false, `duplicate child link ${link.childId}`);
    assert.ok(link.parentIds.length >= 1 && link.parentIds.length <= 2, link.childId);
    for (const id of link.parentIds) {
      assert.ok(ids.has(id), `${link.childId} -> ${id}`);
      assert.notEqual(id, link.childId);
    }
    if (link.marriageId) assert.ok(marriageIds.has(link.marriageId), link.marriageId);
    parents.set(link.childId, link.parentIds);
  }
  const state = new Map();
  const visit = (id) => {
    if (state.get(id) === 1) assert.fail(`cycle at ${id}`);
    if (state.get(id) === 2) return;
    state.set(id, 1);
    for (const parent of parents.get(id) || []) visit(parent);
    state.set(id, 2);
  };
  for (const id of ids) visit(id);
});

test("mapped birthplaces have valid coordinates and unmapped ones have none", () => {
  for (const person of real.people) {
    if (person.birthplace) {
      assert.equal(typeof person.birthplaceLat, "number", person.id);
      assert.equal(typeof person.birthplaceLon, "number", person.id);
      assert.ok(Math.abs(person.birthplaceLat) <= 90 && Math.abs(person.birthplaceLon) <= 180, person.id);
    } else {
      assert.equal(person.birthplaceLat, null, person.id);
      assert.equal(person.birthplaceLon, null, person.id);
    }
  }
  assert.equal(real.people.filter((person) => person.birthplace).length, 765);
});

test("normalize keeps proof and sources, and drops unsafe source URLs", () => {
  const doc = normalize({
    people: [{
      id: "a",
      firstName: "Sample",
      lastName: "Person",
      proof: "Matched to a sample record.",
      sources: [
        { label: "Sample profile", url: "https://example.com/profile", type: "WikiTree" },
        { label: "Offline export", url: "", type: "Family Echo" },
        { label: "Bad", url: "javascript:alert(1)", type: "Record" },
        { label: "", url: "" },
      ],
      links: [
        { type: "source", label: "Sample profile", url: "https://example.com/profile" },
        { type: "obituary", label: "Obituary", url: "https://example.com/obit" },
      ],
    }],
  });
  const person = doc.people[0];
  assert.equal(person.proof, "Matched to a sample record.");
  assert.deepEqual(person.sources, [
    { label: "Sample profile", url: "https://example.com/profile", type: "WikiTree" },
    { label: "Offline export", url: "", type: "Family Echo" },
    { label: "Bad", url: "", type: "Record" },
  ]);
  assert.deepEqual(linksOutsideSources(person).map((link) => link.url), ["https://example.com/obit"]);
  assert.deepEqual(normalizeSource(null), { label: "Source", url: "", type: "Source" });
  const blank = normalize({ people: [{ id: "b", firstName: "Blank", lastName: "Person" }] }).people[0];
  assert.equal(blank.proof, "");
  assert.deepEqual(blank.sources, []);
});

test("merging keeps existing proof and adds new sources without duplicates", () => {
  const base = normalize({
    people: [{ id: "a", firstName: "Sample", lastName: "Person", proof: "Original proof.", sources: [{ label: "One", url: "https://example.com/1", type: "Record" }] }],
  });
  const incoming = normalize({
    people: [{ id: "a", firstName: "Sample", lastName: "Person", sources: [{ label: "One again", url: "https://example.com/1", type: "Record" }, { label: "Two", url: "https://example.com/2", type: "Record" }] }],
  });
  const merged = mergeDocuments(base, incoming).people[0];
  assert.equal(merged.proof, "Original proof.");
  assert.deepEqual(merged.sources.map((source) => source.url), ["https://example.com/1", "https://example.com/2"]);
});

test("the detail panel renders a Proof & Sources section and hides empty sections", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /proofSection\(person\)/);
  assert.match(app, /text: "Proof & Sources"/);
  assert.match(app, /class: "source-pill"/);
  assert.doesNotMatch(app, /No parents recorded|No siblings recorded|No partnerships recorded/);
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(css, /\.source-pill/);
  assert.match(css, /\.proof-text/);
});
