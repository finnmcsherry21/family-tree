/**
 * Relationship of a person to the focus person (Finn), computed from the graph.
 */

import { isEndedStatus, personLabel } from "./model.js";

const ORDINAL_WORDS = { 1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth" };

function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

function gender(sex, male, female, neutral) {
  if (sex === "male") return male;
  if (sex === "female") return female;
  return neutral;
}

function ancestorTerm(distance, sex) {
  if (distance <= 1) return gender(sex, "father", "mother", "parent");
  if (distance === 2) return gender(sex, "grandfather", "grandmother", "grandparent");
  if (distance === 3) return gender(sex, "great-grandfather", "great-grandmother", "great-grandparent");
  if (distance === 4) return gender(sex, "great-great-grandfather", "great-great-grandmother", "great-great-grandparent");
  const n = distance - 2;
  return gender(sex, `${ordinal(n)}-great-grandfather`, `${ordinal(n)}-great-grandmother`, `${ordinal(n)}-great-grandparent`);
}

function descendantTerm(distance, sex) {
  if (distance <= 1) return gender(sex, "son", "daughter", "child");
  if (distance === 2) return gender(sex, "grandson", "granddaughter", "grandchild");
  if (distance === 3) return gender(sex, "great-grandson", "great-granddaughter", "great-grandchild");
  if (distance === 4) return gender(sex, "great-great-grandson", "great-great-granddaughter", "great-great-grandchild");
  const n = distance - 2;
  return gender(sex, `${ordinal(n)}-great-grandson`, `${ordinal(n)}-great-granddaughter`, `${ordinal(n)}-great-grandchild`);
}

function collateralTerm(up, sex, half) {
  const prefix = half ? "half-" : "";
  if (up <= 2) return prefix + gender(sex, "uncle", "aunt", "uncle or aunt");
  if (up === 3) return prefix + gender(sex, "great-uncle", "great-aunt", "great-uncle or great-aunt");
  if (up === 4) return prefix + gender(sex, "great-granduncle", "great-grandaunt", "great-granduncle or great-grandaunt");
  if (up === 5) return prefix + gender(sex, "great-great-granduncle", "great-great-grandaunt", "great-great-granduncle or great-grandaunt");
  const n = up - 2;
  return prefix + gender(sex, `${ordinal(n)}-great-granduncle`, `${ordinal(n)}-great-grandaunt`, `${ordinal(n)}-great-granduncle or great-grandaunt`);
}

function nieceTerm(down, sex, half) {
  const prefix = half ? "half-" : "";
  if (down <= 2) return prefix + gender(sex, "nephew", "niece", "niece or nephew");
  if (down === 3) return prefix + gender(sex, "grandnephew", "grandniece", "grandniece or grandnephew");
  if (down === 4) return prefix + gender(sex, "great-grandnephew", "great-grandniece", "great-grandniece or great-grandnephew");
  return prefix + gender(sex, "great-great-grandnephew", "great-great-grandniece", "great-great-grandniece or great-great-grandnephew");
}

function cousinTerm(degree, removed) {
  const word = ORDINAL_WORDS[degree] || ordinal(degree);
  if (!removed) return `${word} cousin`;
  if (removed === 1) return `${word} cousin once removed`;
  if (removed === 2) return `${word} cousin twice removed`;
  if (removed === 3) return `${word} cousin three times removed`;
  return `${word} cousin ${removed} times removed`;
}

function stepTerm(distance, sex) {
  return `step-${ancestorTerm(distance, sex)}`;
}

export function buildKinship(doc) {
  const parentsOf = new Map();
  const childrenOf = new Map();
  for (const person of doc.people) {
    parentsOf.set(person.id, []);
    childrenOf.set(person.id, []);
  }
  for (const link of doc.childLinks || []) {
    const parents = (link.parentIds || []).filter((id) => parentsOf.has(id));
    if (!parentsOf.has(link.childId)) continue;
    parentsOf.set(link.childId, parents);
    for (const parentId of parents) childrenOf.get(parentId).push(link.childId);
  }
  const marriagesOf = new Map();
  for (const person of doc.people) marriagesOf.set(person.id, []);
  for (const marriage of doc.marriages || []) {
    for (const id of marriage.spouses) marriagesOf.get(id)?.push(marriage);
  }
  const byId = new Map(doc.people.map((person) => [person.id, person]));

  function ancestorDistances(id) {
    const dist = new Map();
    const queue = [[id, 0]];
    dist.set(id, 0);
    for (let index = 0; index < queue.length; index += 1) {
      const [current, distance] = queue[index];
      for (const parentId of parentsOf.get(current) || []) {
        const next = distance + 1;
        if (dist.has(parentId) && dist.get(parentId) <= next) continue;
        dist.set(parentId, next);
        queue.push([parentId, next]);
      }
    }
    return dist;
  }

  function sharedParents(a, b) {
    const set = new Set(parentsOf.get(a) || []);
    return (parentsOf.get(b) || []).filter((id) => set.has(id));
  }

  function siblingKind(a, b) {
    const shared = sharedParents(a, b);
    if (shared.length >= 2) return "full";
    if (shared.length === 1 && ((parentsOf.get(a) || []).length > 1 || (parentsOf.get(b) || []).length > 1)) {
      return "half";
    }
    return "full";
  }

  function nearestChildOf(startId, ancestorId, distances) {
    const target = distances.get(ancestorId);
    if (target == null || target < 1) return null;
    let current = startId;
    let guard = 0;
    while (distances.get(current) !== target - 1 && guard < 30) {
      const next = (parentsOf.get(current) || []).find((parentId) => distances.has(parentId) && distances.get(parentId) === distances.get(current) + 1);
      if (!next) return null;
      current = next;
      guard += 1;
    }
    return distances.get(current) === target - 1 ? current : null;
  }

  function bloodRelation(personId, focusId) {
    if (personId === focusId) return { text: "You", kind: "self", distance: 0 };
    const fromFocus = ancestorDistances(focusId);
    const fromPerson = ancestorDistances(personId);
    let best = null;
    for (const [ancestorId, up] of fromFocus) {
      if (!fromPerson.has(ancestorId)) continue;
      const down = fromPerson.get(ancestorId);
      const cost = up + down;
      const half = up > 0 && down > 0 ? (() => {
        const focusSide = nearestChildOf(focusId, ancestorId, fromFocus);
        const personSide = nearestChildOf(personId, ancestorId, fromPerson);
        if (!focusSide || !personSide || focusSide === personSide) return false;
        return siblingKind(focusSide, personSide) === "half";
      })() : false;
      const candidate = { ancestorId, up, down, cost, half, max: Math.max(up, down) };
      if (!best || candidate.cost < best.cost || (candidate.cost === best.cost && Number(candidate.half) < Number(best.half)) || (candidate.cost === best.cost && candidate.half === best.half && candidate.max < best.max)) {
        best = candidate;
      }
    }
    if (!best || (best.up === 0 && best.down === 0)) return null;
    const sex = byId.get(personId)?.sex;
    if (best.down === 0) return { text: ancestorTerm(best.up, sex), kind: "ancestor", distance: best.up, half: false };
    if (best.up === 0) return { text: descendantTerm(best.down, sex), kind: "descendant", distance: best.down, half: false };
    if (best.up === 1 && best.down === 1) {
      return { text: best.half ? "half-sibling" : "sibling", kind: "sibling", distance: 1, half: best.half };
    }
    if (best.down === 1) return { text: collateralTerm(best.up, sex, best.half), kind: "collateral", distance: best.up, half: best.half };
    if (best.up === 1) return { text: nieceTerm(best.down, sex, best.half), kind: "niece", distance: best.down, half: best.half };
    const degree = Math.min(best.up, best.down) - 1;
    const removed = Math.abs(best.up - best.down);
    return { text: cousinTerm(degree, removed), kind: "cousin", distance: degree + removed, half: false };
  }

  function spouseWord(marriage, sex) {
    const ended = isEndedStatus(marriage.status);
    if (ended) {
      if (sex === "female" && marriage.status !== "ex-partner") return "former wife";
      if (sex === "male" && marriage.status !== "ex-partner") return "former husband";
      if (sex === "female") return "former wife";
      if (sex === "male") return "former partner";
      return "former partner";
    }
    if (marriage.status === "married") return gender(sex, "husband", "wife", "spouse");
    return gender(sex, "husband or partner", "wife or partner", "partner");
  }

  function isDirectAncestorPhrase(text) {
    return /^(father|mother|parent|(?:\d+(?:st|nd|rd|th)-great-|great-great-|great-)?grand(?:father|mother|parent))$/.test(text)
      || /^(father|mother|parent)$/.test(text)
      || text === "grandfather" || text === "grandmother" || text === "grandparent"
      || /great-grandfather$/.test(text) || /great-grandmother$/.test(text) || /great-grandparent$/.test(text)
      || /^\d+(st|nd|rd|th)-great-grand/.test(text);
  }

  return { parentsOf, childrenOf, marriagesOf, byId, bloodRelation, spouseWord, isDirectAncestorPhrase, ancestorTerm };
}

export function relationTo(doc, personId, focusId = doc.focusId || "fe-START") {
  const kin = buildKinship(doc);
  const { marriagesOf, byId, bloodRelation, spouseWord, isDirectAncestorPhrase } = kin;
  const blood = new Map();
  for (const person of doc.people) {
    const relation = bloodRelation(person.id, focusId);
    if (relation) blood.set(person.id, relation);
  }

  function linkedPhrase(role, otherText, otherName) {
    if (otherText === "You") return `${role} of you`;
    if (!otherText.includes(" of ")) return `${role} of your ${otherText} ${otherName}`;
    return `${role} of ${otherName} (${otherText})`;
  }

  function describe(id, depth, seen) {
    if (blood.has(id)) return { text: blood.get(id).text, score: blood.get(id).distance, via: "blood" };
    if (depth > 4 || seen.has(id)) return null;
    seen.add(id);
    const sex = byId.get(id)?.sex;
    const options = [];
    for (const marriage of marriagesOf.get(id) || []) {
      const otherId = marriage.spouses.find((spouseId) => spouseId !== id);
      if (!otherId) continue;
      const other = describe(otherId, depth + 1, seen);
      if (!other) continue;
      const otherName = personLabel(byId.get(otherId));
      const word = spouseWord(marriage, sex);
      if (!isEndedStatus(marriage.status) && isDirectAncestorPhrase(other.text)) {
        const nth = other.text.match(/^(\d+)(?:st|nd|rd|th)-great/);
        const dist = nth ? Number(nth[1]) + 2
          : other.text.includes("great-great-grand") ? 4
            : other.text.includes("great-grand") ? 3
              : other.text.includes("grand") ? 2
                : 1;
        options.push({ text: stepTerm(dist, sex), score: 10 + dist, via: "step" });
      } else {
        options.push({ text: linkedPhrase(word, other.text, otherName), score: 18 + other.score, via: "spouse" });
      }
    }
    for (const parentId of kin.parentsOf.get(id) || []) {
      const parent = describe(parentId, depth + 1, seen);
      if (!parent) continue;
      const parentName = personLabel(byId.get(parentId));
      const role = gender(sex, "son", "daughter", "child");
      if (parent.text.startsWith("step-")) {
        options.push({ text: `${role} of your ${parent.text} ${parentName}`, score: 20, via: "step-child" });
      } else if (/^(son|daughter|child|grandson|granddaughter|grandchild) of your step-/.test(parent.text)) {
        const rest = parent.text.replace(/^(son|daughter|child|grandson|granddaughter|grandchild) of /, "");
        const next = /^(son|daughter|child) /.test(parent.text)
          ? gender(sex, "grandson", "granddaughter", "grandchild")
          : gender(sex, "great-grandson", "great-granddaughter", "great-grandchild");
        options.push({ text: `${next} of ${rest}`, score: 21, via: "step-grand" });
      } else {
        options.push({ text: linkedPhrase(role, parent.text, parentName), score: 40 + parent.score, via: "child" });
      }
    }
    for (const childId of kin.childrenOf.get(id) || []) {
      const child = describe(childId, depth + 1, seen);
      if (!child) continue;
      const childName = personLabel(byId.get(childId));
      const role = gender(sex, "father", "mother", "parent");
      options.push({ text: linkedPhrase(role, child.text, childName), score: 60 + child.score, via: "parent-of" });
    }
    seen.delete(id);
    options.sort((a, b) => a.score - b.score);
    return options[0] || null;
  }

  function ancestorThroughSpouse(id) {
    let best = null;
    for (const marriage of marriagesOf.get(focusId) || []) {
      const spouseId = marriage.spouses.find((spouseId) => spouseId !== focusId);
      if (!spouseId) continue;
      const relation = bloodRelation(id, spouseId);
      if (!relation || !isDirectAncestorPhrase(relation.text)) continue;
      const word = spouseWord(marriage, byId.get(spouseId)?.sex);
      const candidate = { text: `${relation.text} of your ${word}`, score: 11 + relation.distance };
      if (!best || candidate.score < best.score) best = candidate;
    }
    return best;
  }

  if (!byId.has(personId)) return "Not connected";
  if (blood.has(personId)) return blood.get(personId).text;
  const described = describe(personId, 0, new Set());
  const throughSpouse = ancestorThroughSpouse(personId);
  const chosen = [described, throughSpouse].filter(Boolean).sort((a, b) => a.score - b.score)[0];
  return chosen?.text || "Not connected";
}

export function relationsFor(doc, focusId = doc.focusId || "fe-START") {
  const map = {};
  for (const person of doc.people) map[person.id] = relationTo(doc, person.id, focusId);
  return map;
}
