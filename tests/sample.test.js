import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { sample } from "../data/sample.js";

test("sample.js matches sample.json", () => {
  const json = JSON.parse(fs.readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  assert.deepEqual(json, sample);
});

test("sample data is obviously fictional", () => {
  const blob = JSON.stringify(sample).toLowerCase();
  assert.match(blob, /sample/);
  assert.match(blob, /example/);
  assert.equal(sample.people.some((person) => person.confirmed === false), true);
  assert.equal(sample.people.every((person) => /sample|example|unconfirmed/i.test(`${person.firstName} ${person.lastName}`)), true);
});
