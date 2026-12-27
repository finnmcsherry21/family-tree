import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { ancestryBreakdown } from "../js/ancestry.js";
import { analyzeLayout } from "../js/geometry.js";
import { LAYOUT, layoutTree } from "../js/layout.js";
import { createFakeServer, isRealFamilyFile } from "../scripts/serve-fake.mjs";

const fixturePath = new URL("./fixtures/fake-family.json", import.meta.url);
const realPath = new URL("../data/family.json", import.meta.url);

test("the crawl fixture is fictional, mapped, and multi-origin", () => {
  const fake = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
  const real = JSON.parse(fs.readFileSync(realPath, "utf8"));
  assert.equal(fake.synthetic, true);
  assert.equal(fake.title, "Fictional crawl family");
  assert.equal(fake.focusId, "fake-riley");
  assert.ok(fake.people.length < 40);
  assert.equal(fake.people.some((person) => person.id.startsWith("fe-")), false);
  assert.equal(real.people.length, 1070);
  assert.equal(real.people.some((person) => person.id === "fe-START"), true);

  const mapped = fake.people.filter((person) => typeof person.birthplaceLat === "number");
  assert.ok(mapped.length >= 8);
  const places = new Set(mapped.map((person) => person.birthplace));
  for (const place of ["Cork, Ireland", "Paris, France", "Montreal, Quebec, Canada", "Munich, Bavaria, Germany", "Edinburgh, Scotland", "Toronto, Ontario, Canada", "Boston, Massachusetts, USA"]) {
    assert.equal(places.has(place), true, place);
  }
  assert.equal(fake.marriages.some((marriage) => marriage.status === "divorced"), true);
  assert.equal(fake.marriages.some((marriage) => marriage.status === "ex-partner"), true);

  const origins = new Set(ancestryBreakdown(fake, "fake-riley").slices.map((slice) => slice.label));
  for (const origin of ["Ireland", "France", "Québec / French", "United States", "Britain", "Canada", "Germany"]) {
    assert.equal(origins.has(origin), true, origin);
  }

  const layout = layoutTree(fake, { includeUnconfirmed: true });
  const stats = analyzeLayout(layout, LAYOUT.cardW, LAYOUT.cardH);
  assert.equal(stats.cardOverlaps, 0);
  assert.equal(stats.collinearOverlaps, 0);
  const childLines = layout.lines.filter((line) => line.kind === "stem" || line.kind === "bus");
  assert.ok(childLines.length > 0);
  assert.equal(childLines.every((line) => line.dashed === false), true);
});

test("the fake server substitutes the fixture and hides the real family file", async () => {
  assert.equal(isRealFamilyFile(fileURLToPath(realPath)), true);
  const server = createFakeServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const response = await fetch(`http://127.0.0.1:${port}/data/family.json`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-family-source"), "fake");
    const doc = await response.json();
    assert.equal(doc.title, "Fictional crawl family");
    assert.equal(doc.people.some((person) => person.id === "fe-START"), false);

    const moduleResponse = await fetch(`http://127.0.0.1:${port}/data/family.js`);
    const source = await moduleResponse.text();
    assert.match(source, /export const family = /);
    assert.equal(source.includes("fe-START"), false);
    assert.equal(source.includes("Fictional crawl family"), true);

    const notables = await fetch(`http://127.0.0.1:${port}/data/notables.json`);
    const notableText = await notables.text();
    assert.equal(notableText.includes("fake-riley"), true);
    assert.equal(notableText.includes("Higman"), false);
    assert.equal(notableText.includes("fe-MAEX6"), false);

    const index = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(index.status, 200);
    assert.match(await index.text(), /Kindred/);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
