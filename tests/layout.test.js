import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { LAYOUT, layoutTree } from "../js/layout.js";
import { sample } from "../data/sample.js";

function overlaps(a, b) {
  return a.x < b.x + LAYOUT.cardW &&
    b.x < a.x + LAYOUT.cardW &&
    a.y < b.y + LAYOUT.cardH &&
    b.y < a.y + LAYOUT.cardH;
}

test("places each confirmed person once and keeps spouses side by side", () => {
  const layout = layoutTree(sample, { includeUnconfirmed: false });
  const ids = layout.cards.map((card) => card.id);
  assert.equal(new Set(ids).size, ids.length);
  const expected = sample.people.filter((person) => person.confirmed).map((person) => person.id).sort();
  assert.deepEqual([...ids].sort(), expected);
  for (let i = 0; i < layout.cards.length; i += 1) {
    for (let j = i + 1; j < layout.cards.length; j += 1) {
      assert.equal(overlaps(layout.cards[i], layout.cards[j]), false, `${layout.cards[i].id} overlaps ${layout.cards[j].id}`);
    }
  }
  const byId = Object.fromEntries(layout.cards.map((card) => [card.id, card]));
  assert.equal(byId["p-former"].y, byId["p-parent"].y);
  assert.equal(byId["p-spouse"].y, byId["p-parent"].y);
  assert.ok(byId["p-former"].x < byId["p-parent"].x);
  assert.ok(byId["p-parent"].x < byId["p-spouse"].x);
  assert.ok(byId["p-half"].y > byId["p-parent"].y);
  assert.ok(byId["p-child"].y > byId["p-parent"].y);
  assert.ok(byId["p-grand"].y > byId["p-child"].y);
  assert.ok(byId["p-elder"].y < byId["p-parent"].y);
});

test("parent-to-child lines stay solid even for a former partnership", () => {
  const family = JSON.parse(fs.readFileSync(new URL("../data/family.json", import.meta.url), "utf8"));
  for (const doc of [sample, family]) {
    const layout = layoutTree(doc, { includeUnconfirmed: true });
    const childLines = layout.lines.filter((line) => line.kind === "stem" || line.kind === "bus");
    assert.ok(childLines.length > 0);
    assert.equal(childLines.some((line) => line.dashed), false);
  }
  const sampleLayout = layoutTree(sample, { includeUnconfirmed: false });
  const former = sampleLayout.lines.filter((line) => (line.kind === "union" || line.kind === "external") && line.dashed);
  assert.ok(former.length > 0);
});

test("can reveal an unconfirmed person", () => {
  const hidden = layoutTree(sample, { includeUnconfirmed: false });
  const shown = layoutTree(sample, { includeUnconfirmed: true });
  assert.equal(hidden.cards.some((card) => card.id === "p-unconfirmed"), false);
  assert.equal(shown.cards.some((card) => card.id === "p-unconfirmed"), true);
});

test("partners sit directly beside each other and children sit below their parents", () => {
  const family = JSON.parse(fs.readFileSync(new URL("../data/family.json", import.meta.url), "utf8"));
  for (const doc of [sample, family]) {
    const layout = layoutTree(doc, { includeUnconfirmed: true });
    const byId = Object.fromEntries(layout.cards.map((card) => [card.id, card]));
    const partnerCount = new Map();
    for (const marriage of doc.marriages) {
      for (const id of marriage.spouses) partnerCount.set(id, (partnerCount.get(id) || 0) + 1);
    }
    for (const marriage of doc.marriages) {
      const [a, b] = marriage.spouses.map((id) => byId[id]);
      if (!a || !b) continue;
      if (marriage.spouses.some((id) => partnerCount.get(id) > 2)) continue;
      assert.equal(a.y, b.y, `${marriage.id} partners share a row`);
      assert.ok(Math.abs(Math.abs(a.x - b.x) - (LAYOUT.cardW + LAYOUT.pairGap)) < 1, `${marriage.id} partners are adjacent`);
    }
    for (const link of doc.childLinks) {
      const child = byId[link.childId];
      for (const parentId of link.parentIds) {
        if (child && byId[parentId]) assert.ok(byId[parentId].y < child.y, `${link.childId} is below ${parentId}`);
      }
    }
  }
});
