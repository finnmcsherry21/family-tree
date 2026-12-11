/**
 * Combinable people search. Every filter narrows the same set, then a sort and a display mode
 * decide what is returned.
 */

import { originFromPlace } from "./ancestry.js";
import { bloodRelativeIds, siblingsOf } from "./model.js";

export const EMPTY_QUERY = {
  relationship: "any",
  sex: "any",
  origin: "any",
  place: "",
  era: "any",
  bornAfter: "",
  bornBefore: "",
  family: "any",
  sort: "oldest",
  display: "list",
};

const MILITARY = /soldier|militia|regiment|\barmy\b|\bnavy\b|wwi|wwii|world war|\bwar\b|veteran|service of the king/i;

export function birthYear(person) {
  const year = Number(String(person?.birthDate || "").slice(0, 4));
  return year >= 1000 && year <= 2200 ? year : null;
}

function deathYear(person) {
  const year = Number(String(person?.deathDate || "").slice(0, 4));
  return year >= 1000 && year <= 2200 ? year : null;
}

function ancestorDepths(doc, focusId) {
  const parents = new Map((doc.people || []).map((person) => [person.id, []]));
  for (const link of doc.childLinks || []) {
    if (parents.has(link.childId)) parents.set(link.childId, link.parentIds || []);
  }
  const depth = new Map([[focusId, 0]]);
  const queue = [focusId];
  while (queue.length) {
    const id = queue.shift();
    for (const parentId of parents.get(id) || []) {
      if (depth.has(parentId)) continue;
      depth.set(parentId, depth.get(id) + 1);
      queue.push(parentId);
    }
  }
  return depth;
}

function originMatches(person, origin) {
  if (!origin || origin === "any") return true;
  const place = person.birthplace || "";
  const labeled = originFromPlace(place);
  if (origin === "England") return labeled === "Britain" || (/\bengland\b/i.test(place) && !/new england/i.test(place));
  if (origin === "United States") return labeled === "United States";
  return labeled === origin;
}

function eraMatches(year, era) {
  if (!era || era === "any") return true;
  if (year == null) return false;
  if (era === "before-1700") return year < 1700;
  if (era === "1700s") return year >= 1700 && year <= 1799;
  if (era === "1800s") return year >= 1800 && year <= 1899;
  if (era === "1900-1949") return year >= 1900 && year <= 1949;
  if (era === "1950+") return year >= 1950;
  return true;
}

export function describeQuery(query) {
  const bits = [];
  const relationship = {
    blood: "blood relatives",
    ancestors: "direct ancestors",
    inlaws: "in-laws",
    living: "living people",
    deceased: "deceased people",
  }[query.relationship];
  if (relationship) bits.push(relationship);
  if (query.sex === "female") bits.push("women");
  if (query.sex === "male") bits.push("men");
  if (query.origin && query.origin !== "any") bits.push(`born in ${query.origin}`);
  if (query.place) bits.push(`matching “${query.place}”`);
  if (query.era === "before-1700") bits.push("born before 1700");
  if (query.era === "1700s") bits.push("born 1700–1799");
  if (query.era === "1800s") bits.push("born 1800–1899");
  if (query.era === "1900-1949") bits.push("born 1900–1949");
  if (query.era === "1950+") bits.push("born 1950 or later");
  if (query.bornAfter) bits.push(`born after ${query.bornAfter}`);
  if (query.bornBefore) bits.push(`born before ${query.bornBefore}`);
  const family = {
    married: "who married",
    unmarried: "with no marriage recorded",
    children: "with children",
    siblings: "with siblings",
    military: "with military or war service",
  }[query.family];
  if (family) bits.push(family);
  return bits.length ? bits.join(", ") : "everyone in the tree";
}

export function runSearch(doc, query = {}) {
  const focusId = doc.focusId || "fe-START";
  const filters = { ...EMPTY_QUERY, ...query };
  const blood = bloodRelativeIds(doc, focusId);
  const depths = ancestorDepths(doc, focusId);
  const childCount = new Map();
  for (const link of doc.childLinks || []) {
    for (const parentId of link.parentIds || []) childCount.set(parentId, (childCount.get(parentId) || 0) + 1);
  }
  const married = new Set();
  for (const marriage of doc.marriages || []) {
    for (const id of marriage.spouses || []) married.add(id);
  }
  const siblingCount = new Map();
  const matches = [];
  for (const person of doc.people || []) {
    if (filters.relationship === "blood" && !blood.has(person.id)) continue;
    if (filters.relationship === "ancestors" && !(depths.get(person.id) > 0)) continue;
    if (filters.relationship === "inlaws" && blood.has(person.id)) continue;
    if (filters.relationship === "living" && person.deathDate) continue;
    if (filters.relationship === "deceased" && !person.deathDate) continue;
    if (filters.sex !== "any" && person.sex !== filters.sex) continue;
    if (!originMatches(person, filters.origin)) continue;
    if (filters.place) {
      const haystack = `${person.birthplace || ""} ${person.lastName || ""} ${person.birthSurname || ""} ${person.displayName || ""}`.toLowerCase();
      if (!haystack.includes(String(filters.place).trim().toLowerCase())) continue;
    }
    const year = birthYear(person);
    if (!eraMatches(year, filters.era)) continue;
    const after = Number(filters.bornAfter);
    const before = Number(filters.bornBefore);
    if (filters.bornAfter && (year == null || year <= after)) continue;
    if (filters.bornBefore && (year == null || year >= before)) continue;
    if (filters.family === "married" && !married.has(person.id)) continue;
    if (filters.family === "unmarried" && married.has(person.id)) continue;
    if (filters.family === "children" && !childCount.get(person.id)) continue;
    if (filters.family === "siblings") {
      if (!siblingCount.has(person.id)) siblingCount.set(person.id, siblingsOf(doc, person.id).length);
      if (!siblingCount.get(person.id)) continue;
    }
    if (filters.family === "military" && !MILITARY.test(person.notes || "")) continue;
    matches.push(person);
  }
  const siblingTotal = (id) => {
    if (!siblingCount.has(id)) siblingCount.set(id, siblingsOf(doc, id).length);
    return siblingCount.get(id);
  };
  const lifespan = (person) => {
    const born = birthYear(person);
    const died = deathYear(person);
    return born != null && died != null ? died - born : null;
  };
  matches.sort((a, b) => {
    if (filters.sort === "name") return (a.displayName || a.firstName || "").localeCompare(b.displayName || b.firstName || "");
    if (filters.sort === "youngest") return (birthYear(b) ?? -9999) - (birthYear(a) ?? -9999);
    if (filters.sort === "longest") return (lifespan(b) ?? -1) - (lifespan(a) ?? -1);
    if (filters.sort === "children") return (childCount.get(b.id) || 0) - (childCount.get(a.id) || 0);
    if (filters.sort === "siblings") return siblingTotal(b.id) - siblingTotal(a.id);
    if (filters.sort === "generation") return (depths.get(b.id) || 0) - (depths.get(a.id) || 0);
    return (birthYear(a) ?? 9999) - (birthYear(b) ?? 9999);
  });
  const total = matches.length;
  const people = filters.display === "top1" ? matches.slice(0, 1) : matches;
  return { total, people, summary: describeQuery(filters) };
}
