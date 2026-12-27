import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { ancestryBreakdown } from "../js/ancestry.js";
import { analyzeLayout } from "../js/geometry.js";
import { LAYOUT, layoutTree } from "../js/layout.js";
import { birthIsApproximate, bloodRelativeIds, findOldestAncestor, formatBirth, lifespan, mcsherryLineIds } from "../js/model.js";
import { notableCards } from "../js/notables.js";
import { relationTo } from "../js/relation.js";

const family = JSON.parse(fs.readFileSync(new URL("../data/family.json", import.meta.url), "utf8"));
const notables = JSON.parse(fs.readFileSync(new URL("../data/notables.json", import.meta.url), "utf8"));
const notablesModule = fs.readFileSync(new URL("../data/notables.js", import.meta.url), "utf8");

function filteredLayout(ids) {
  const visible = new Set(family.people.filter((person) => ids.has(person.id)).map((person) => person.id));
  const doc = {
    ...family,
    people: family.people.filter((person) => visible.has(person.id)),
    marriages: family.marriages.filter((marriage) => marriage.spouses.every((id) => visible.has(id))),
    childLinks: family.childLinks
      .filter((link) => visible.has(link.childId))
      .map((link) => ({ ...link, parentIds: link.parentIds.filter((id) => visible.has(id)) }))
      .filter((link) => link.parentIds.length),
  };
  return layoutTree(doc, { includeUnconfirmed: true });
}

function assertClean(layout) {
  const report = analyzeLayout(layout, LAYOUT.cardW, LAYOUT.cardH);
  assert.equal(report.cardOverlaps, 0);
  assert.equal(report.collinearOverlaps, 0);
  assert.equal(layout.lines.some((line) => (line.kind === "stem" || line.kind === "bus") && line.dashed), false);
}

test("every notable person is in the tree and the files stay in sync", () => {
  assert.equal(notables.length, 59);
  assert.match(notablesModule, /export const notables = /);
  const ids = new Set(family.people.map((person) => person.id));
  for (const notable of notables) assert.equal(ids.has(notable.id), true, notable.id);
  assert.equal(family.people.length, 1070);
  assert.equal(family.people.filter((person) => person.confirmed === false).length, 0);
  assert.equal(family.people.filter((person) => typeof person.birthplaceLat === "number").length, 765);
});

test("notable cards use the saved bio and the relation for whoever is viewing", () => {
  const asFinn = notableCards(family, notables, "fe-START");
  assert.equal(asFinn.length, 59);
  const marie = asFinn.find((card) => card.id === "r11-marie-miteouamigoukoue");
  assert.equal(marie.category, "Indigenous Ancestor");
  assert.equal(marie.years, "c. 1631–1699");
  assert.equal(marie.relation, "10th-great-grandmother");
  assert.match(marie.bio, /Algonquin woman/);
  assert.equal(asFinn.find((card) => card.id === "r11-bergevin-angelique-M-M-M").relation, "10th-great-grandmother");
  const jean = asFinn.find((card) => card.id === "r9-higman-jean");
  assert.equal(jean.years, "c. 1460–1500");
  assert.equal(jean.category, "Oldest Ancestor");
  assert.equal(jean.relation, "17th-great-grandfather");
  assert.match(jean.bio, /German-born printer/);
  const mike = asFinn.find((card) => card.id === "fe-MAEX6");
  assert.equal(mike.years, "b. 1968");
  assert.equal(mike.relation, "father");
  const asKelli = notableCards(family, notables, "fe-XTZ6Z");
  assert.equal(asKelli.find((card) => card.id === "fe-MAEX6").relation, relationTo(family, "fe-MAEX6", "fe-XTZ6Z"));
  assert.equal(asKelli.find((card) => card.id === "r9-higman-jean").relation, "16th-great-grandfather of your husband or partner");
  const printers = notableCards(family, notables, "fe-START", "renaissance");
  assert.equal(printers.some((card) => card.id === "r9-higman-jean"), true);
  assert.equal(printers.some((card) => card.id === "fe-MAEX6"), false);
  assert.equal(notableCards({ people: [{ id: "fake-riley" }] }, [
    { id: "fake-riley", name: "Fictional Riley", years: "b. 1980", category: "Sample", group: "modern", bio: "Synthetic." },
    { id: "fe-MAEX6", name: "Hidden", years: "", category: "", group: "modern", bio: "" },
  ], "fake-riley").length, 1);
});

test("estimated years read as approximate, and Jean Higman is the oldest ancestor", () => {
  const jean = family.people.find((person) => person.id === "r9-higman-jean");
  assert.equal(birthIsApproximate(jean), true);
  assert.equal(formatBirth(jean), "c. 1460");
  assert.equal(lifespan(jean), "c. 1460–1500");
  assert.equal(findOldestAncestor(family, "fe-START"), "r9-higman-jean");
  const uppey = family.people.find((person) => person.id === "r12-sarah-uppey");
  assert.equal(birthIsApproximate(uppey), true);
  assert.equal(formatBirth(uppey), "c. 1628");
  assert.equal(lifespan(uppey), "c. 1628");
  const mike = family.people.find((person) => person.id === "fe-MAEX6");
  assert.equal(birthIsApproximate(mike), false);
  assert.equal(lifespan(mike), "b. 1968");
  const labels = ancestryBreakdown(family, "fe-START").slices.map((slice) => slice.label);
  assert.equal(labels.includes("Germany"), true);
  assert.equal(labels.includes("France"), true);
});

test("the full tree, Kelli's blood relatives, and the McSherry line still have no overlaps", () => {
  assertClean(layoutTree(family, { includeUnconfirmed: true }));
  assertClean(filteredLayout(bloodRelativeIds(family, "fe-START")));
  assertClean(filteredLayout(bloodRelativeIds(family, "fe-XTZ6Z")));
  assertClean(filteredLayout(mcsherryLineIds(family, "fe-START")));
  assert.equal(layoutTree(family, { includeUnconfirmed: true }).cards.length, 1070);
  const daniel = notableCards(family, notables, "fe-START").find((card) => card.id === "r14-wt-boone-34");
  assert.equal(daniel.relation, "8th-great-granduncle");
  assert.equal(daniel.name, "Daniel Boone");
  assert.equal(notableCards(family, notables, "fe-XTZ6Z").find((card) => card.id === "r14-wt-boone-34").relation, "7th-great-granduncle");
  const squire = notableCards(family, notables, "fe-START").find((card) => card.id === "r12-squire-boone");
  assert.equal(squire.relation, "9th-great-grandfather");
  assert.equal(squire.category, "Pioneer");
  assert.match(squire.bio, /Daniel Boone/);
  const asKelliBoone = notableCards(family, notables, "fe-XTZ6Z");
  assert.equal(asKelliBoone.find((card) => card.id === "r12-squire-boone").relation, "8th-great-grandfather");
  assert.equal(asKelliBoone.find((card) => card.id === "r12-leonard-ronsse").relation, "great-great-grandfather");
  assert.equal(asKelliBoone.find((card) => card.id === "r12-phillip-hamman-sr").relation, "4th-great-grandfather");
  const frontier = notableCards(family, notables, "fe-START", "frontier");
  assert.equal(frontier.some((card) => card.id === "r12-sarah-boone"), true);
  assert.equal(frontier.some((card) => card.id === "r12-john-rotterdam"), false);
  const marguerite = notableCards(family, notables, "fe-START").find((card) => card.id === "r13-wt-tenard-5");
  assert.equal(marguerite.relation, "10th-great-grandmother");
  assert.equal(marguerite.category, "Fille du Roi");
  assert.equal(notableCards(family, notables, "fe-XTZ6Z").find((card) => card.id === "r13-wt-powell-539").relation, "9th-great-grandfather");
  assert.equal(notableCards(family, notables, "fe-START", "new-france").some((card) => card.id === "r13-wt-lauzon-14"), true);
  const picard = family.people.find((person) => person.id === "r5-picard-82");
  const michelle = family.people.find((person) => person.id === "r11-bourdeau-barbe-M-F-M");
  assert.equal(picard.displayName, "Marie Anne Picard");
  assert.equal(michelle.displayName, "Michelle Picard");
  assert.notEqual(picard.birthDate, michelle.birthDate);
});
