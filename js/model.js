/**
 * Family tree document model.
 * See docs/schema.md for the version 1 schema.
 */

export const LINK_TYPES = [
  "obituary",
  "linkedin",
  "instagram",
  "x",
  "facebook",
  "findagrave",
  "source",
  "other",
];

export const MARRIAGE_STATUSES = [
  "married",
  "partnered",
  "divorced",
  "separated",
  "widowed",
  "annulled",
  "ex-partner",
  "unknown",
];

export const ENDED_STATUSES = new Set([
  "divorced",
  "separated",
  "annulled",
  "ex-partner",
]);

export const SEXES = ["male", "female", "unknown"];

export function emptyDocument() {
  return {
    version: 1,
    title: "",
    focusId: "",
    people: [],
    marriages: [],
    childLinks: [],
  };
}

export function newId(prefix) {
  const rand = Math.random().toString(36).slice(2, 8);
  const time = Date.now().toString(36);
  return `${prefix}-${time}-${rand}`;
}

export function splitPersonalName(full) {
  const displayName = String(full || "").replace(/\s+/g, " ").trim();
  if (!displayName) {
    return { firstName: "", lastName: "", displayName: "", birthSurname: "" };
  }
  let birthSurname = "";
  let base = displayName;
  const paren = displayName.match(/^(.*\S)\s+\(([^)]+)\)$/);
  if (paren) {
    base = paren[1].trim();
    birthSurname = paren[2].trim();
  }
  const parts = base.split(" ").filter(Boolean);
  if (parts.length <= 1) {
    return { firstName: parts[0] || "", lastName: "", displayName, birthSurname };
  }
  return {
    firstName: parts.slice(0, -1).join(" "),
    lastName: parts[parts.length - 1],
    displayName,
    birthSurname,
  };
}

export function personLabel(person) {
  if (!person) return "Unknown";
  const display = String(person.displayName || "").trim();
  if (display) return display;
  const joined = [person.firstName, person.lastName]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(" ");
  return joined || "Unnamed";
}

export function yearOf(date) {
  const match = /^(-?\d{3,4})/.exec(String(date || "").trim());
  return match ? match[1] : "";
}

export function formatDate(date) {
  const value = String(date || "").trim();
  if (!value) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const full = value.match(/^(-?\d{3,4})-(\d{2})-(\d{2})$/);
  if (full) {
    const month = months[Number(full[2]) - 1];
    if (month) return `${Number(full[3])} ${month} ${full[1]}`;
  }
  const monthOnly = value.match(/^(-?\d{3,4})-(\d{2})$/);
  if (monthOnly) {
    const month = months[Number(monthOnly[2]) - 1];
    if (month) return `${month} ${monthOnly[1]}`;
  }
  if (/^-?\d{3,4}$/.test(value)) return value;
  return value;
}

export function birthIsApproximate(person) {
  const date = String(person?.birthDate || "").trim();
  if (!/^\d{4}$/.test(date)) return false;
  const notes = String(person?.notes || "");
  return /birth year estimated|\bborn c\.|\bborn about\b|\babout \d{3,4}\b|\(c\.\s*\d{3,4}/i.test(notes);
}

export function formatBirth(person) {
  if (!person?.birthDate) return "";
  if (birthIsApproximate(person)) return `c. ${yearOf(person.birthDate)}`;
  return formatDate(person.birthDate);
}

export function lifespan(person) {
  const birth = yearOf(person?.birthDate);
  const death = yearOf(person?.deathDate);
  const birthLabel = birth ? (birthIsApproximate(person) ? `c. ${birth}` : birth) : "";
  if (birthLabel && death) return `${birthLabel}–${death}`;
  if (birthLabel) return birthLabel.startsWith("c. ") ? birthLabel : `b. ${birthLabel}`;
  if (death) return `d. ${death}`;
  return "";
}

export function classifyUrl(url, hint = "") {
  const haystack = `${url || ""} ${hint || ""}`.toLowerCase();
  if (/obituary|legacy\.com|echovita|tributearchive|dignitymemorial/.test(haystack)) return "obituary";
  if (haystack.includes("linkedin.com")) return "linkedin";
  if (haystack.includes("instagram.com")) return "instagram";
  if (/(^|\W)(x\.com|twitter\.com)/.test(haystack)) return "x";
  if (haystack.includes("facebook.com") || haystack.includes("fb.com")) return "facebook";
  if (haystack.includes("findagrave")) return "findagrave";
  return "other";
}

export function extractUrls(text) {
  const value = String(text || "");
  const found = value.match(/https?:\/\/[^\s<>"']+/gi) || [];
  return found.map((url) => url.replace(/[),.;]+$/, ""));
}

function asString(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function normSex(value) {
  const sex = asString(value).toLowerCase();
  if (sex === "m" || sex === "male") return "male";
  if (sex === "f" || sex === "female") return "female";
  if (!sex) return "unknown";
  if (SEXES.includes(sex)) return sex;
  return "unknown";
}

function normStatus(value) {
  const status = asString(value);
  if (!status) return "unknown";
  const lower = status.toLowerCase();
  return MARRIAGE_STATUSES.includes(lower) ? lower : status;
}

function normLinkType(value) {
  const type = asString(value).toLowerCase();
  return LINK_TYPES.includes(type) ? type : "other";
}

function normConfirmed(value, fallback = true) {
  if (typeof value === "boolean") return value;
  if (value === undefined || value === null || value === "") return fallback;
  const text = String(value).trim().toLowerCase();
  if (["false", "no", "0", "n"].includes(text)) return false;
  if (["true", "yes", "1", "y"].includes(text)) return true;
  return fallback;
}

export function normalizeLink(raw) {
  const link = raw || {};
  return {
    type: normLinkType(link.type),
    label: asString(link.label) || labelForType(normLinkType(link.type)),
    url: asString(link.url),
  };
}

/** Evidence for a person. Family Echo and other offline sources have a label and no URL. */
export function normalizeSource(raw) {
  const source = raw || {};
  const url = asString(source.url);
  return {
    label: asString(source.label) || asString(source.type) || "Source",
    url: /^https?:\/\//i.test(url) ? url : "",
    type: asString(source.type) || "Source",
  };
}

function normalizeSources(raw) {
  return Array.isArray(raw)
    ? raw.filter((source) => source && (asString(source.url) || asString(source.label))).map(normalizeSource)
    : [];
}

/** Record links that are not already listed as proof, so a URL is never shown twice. */
export function linksOutsideSources(person) {
  const cited = new Set((person?.sources || []).map((source) => source.url).filter(Boolean));
  return (person?.links || []).filter((link) => !cited.has(link.url));
}

export function labelForType(type) {
  const labels = {
    obituary: "Obituary",
    linkedin: "LinkedIn",
    instagram: "Instagram",
    x: "X",
    facebook: "Facebook",
    findagrave: "Find a Grave",
    source: "Source",
    other: "Link",
  };
  return labels[type] || "Link";
}

export function normalizePerson(raw) {
  const person = raw || {};
  const links = Array.isArray(person.links) ? person.links.map(normalizeLink).filter((link) => link.url || link.label) : [];
  return {
    id: asString(person.id) || newId("p"),
    firstName: asString(person.firstName),
    lastName: asString(person.lastName),
    displayName: asString(person.displayName),
    birthSurname: asString(person.birthSurname),
    sex: normSex(person.sex),
    birthDate: asString(person.birthDate),
    deathDate: asString(person.deathDate),
    confirmed: normConfirmed(person.confirmed, true),
    notes: asString(person.notes),
    links,
    proof: asString(person.proof),
    sources: normalizeSources(person.sources),
    birthplace: asString(person.birthplace) === "unknown" ? "" : asString(person.birthplace),
    birthplaceLat: coordOrNull(person.birthplaceLat),
    birthplaceLon: coordOrNull(person.birthplaceLon),
    birthplacePrecision: normPrecision(person.birthplacePrecision),
  };
}

function coordOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normPrecision(value) {
  const precision = asString(value).toLowerCase();
  if (precision === "city" || precision === "exact" || precision === "county" || precision === "state" || precision === "country" || precision === "region" || precision === "approximate") return precision;
  return "";
}

export function normalizeMarriage(raw) {
  const marriage = raw || {};
  const spouses = Array.isArray(marriage.spouses) ? marriage.spouses.map(asString).filter(Boolean) : [];
  return {
    id: asString(marriage.id) || newId("m"),
    spouses,
    startDate: asString(marriage.startDate),
    endDate: asString(marriage.endDate),
    status: normStatus(marriage.status),
  };
}

export function normalizeChildLink(raw) {
  const link = raw || {};
  const parentIds = Array.isArray(link.parentIds) ? link.parentIds.map(asString).filter(Boolean) : [];
  let parentRoles = Array.isArray(link.parentRoles) ? link.parentRoles.map(asString) : [];
  if (parentRoles.length < parentIds.length) {
    parentRoles = parentIds.map((_, index) => parentRoles[index] || "parent");
  }
  parentRoles = parentRoles.slice(0, parentIds.length).map((role) => {
    const value = role.toLowerCase();
    if (value === "mother" || value === "father" || value === "parent") return value;
    return "parent";
  });
  return {
    childId: asString(link.childId),
    parentIds,
    parentRoles,
    marriageId: asString(link.marriageId),
  };
}

export function normalize(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const people = Array.isArray(source.people) ? source.people.map(normalizePerson) : [];
  const seen = new Set();
  const uniquePeople = [];
  for (const person of people) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    uniquePeople.push(person);
  }
  const ids = new Set(uniquePeople.map((person) => person.id));
  const marriages = (Array.isArray(source.marriages) ? source.marriages.map(normalizeMarriage) : [])
    .map((marriage) => ({
      ...marriage,
      spouses: marriage.spouses.filter((id) => ids.has(id)),
    }))
    .filter((marriage) => marriage.spouses.length >= 2);
  const marriageIds = new Set(marriages.map((marriage) => marriage.id));
  const fixedLinks = (Array.isArray(source.childLinks) ? source.childLinks.map(normalizeChildLink) : [])
    .filter((link) => link.childId && ids.has(link.childId))
    .map((link) => {
      const pairs = link.parentIds
        .map((id, index) => ({ id, role: link.parentRoles[index] || "parent" }))
        .filter((pair) => ids.has(pair.id) && pair.id !== link.childId);
      const deduped = [];
      const seenParents = new Set();
      for (const pair of pairs) {
        if (seenParents.has(pair.id)) continue;
        seenParents.add(pair.id);
        deduped.push(pair);
      }
      return {
        childId: link.childId,
        parentIds: deduped.map((pair) => pair.id),
        parentRoles: deduped.map((pair) => pair.role),
        marriageId: marriageIds.has(link.marriageId) ? link.marriageId : "",
      };
    })
    .filter((link) => link.parentIds.length > 0);

  const onePerChild = [];
  const seenChildren = new Set();
  for (const link of fixedLinks) {
    if (seenChildren.has(link.childId)) continue;
    seenChildren.add(link.childId);
    onePerChild.push(link);
  }

  return {
    version: 1,
    title: asString(source.title),
    focusId: ids.has(asString(source.focusId)) ? asString(source.focusId) : "",
    people: uniquePeople,
    marriages,
    childLinks: onePerChild,
  };
}

function personKey(person) {
  return [person.firstName, person.lastName, person.birthDate]
    .map((part) => asString(part).toLowerCase())
    .join("|");
}

function samePair(left, right) {
  if (!left || !right || left.length < 2 || right.length < 2) return false;
  return left[0] === right[0] && left[1] === right[1] || left[0] === right[1] && left[1] === right[0];
}

export function mergeDocuments(base, incoming) {
  const doc = normalize(base);
  const extra = normalize(incoming);
  const byId = new Map(doc.people.map((person) => [person.id, person]));
  const byKey = new Map();
  for (const person of doc.people) {
    const key = personKey(person);
    if (key !== "||") byKey.set(key, person);
  }
  const idMap = new Map();
  for (const person of extra.people) {
    const key = personKey(person);
    const match = byId.get(person.id) || (key !== "||" ? byKey.get(key) : undefined);
    if (!match) {
      doc.people.push(person);
      byId.set(person.id, person);
      if (key !== "||") byKey.set(key, person);
      idMap.set(person.id, person.id);
      continue;
    }
    idMap.set(person.id, match.id);
    for (const field of ["firstName", "lastName", "displayName", "birthSurname", "birthDate", "deathDate", "notes"]) {
      if (person[field]) match[field] = person[field];
    }
    if (person.sex && person.sex !== "unknown") match.sex = person.sex;
    match.confirmed = person.confirmed;
    const urls = new Set(match.links.map((link) => link.url));
    for (const link of person.links) {
      if (link.url && !urls.has(link.url)) {
        match.links.push(link);
        urls.add(link.url);
      }
    }
    if (person.proof) match.proof = person.proof;
    const sourceKey = (source) => source.url || source.label;
    const cited = new Set(match.sources.map(sourceKey));
    for (const source of person.sources) {
      if (cited.has(sourceKey(source))) continue;
      match.sources.push(source);
      cited.add(sourceKey(source));
    }
  }
  const mapId = (id) => idMap.get(id) || id;
  const marriageKeys = new Map(doc.marriages.map((marriage) => [spouseKey(marriage.spouses), marriage]));
  for (const marriage of extra.marriages) {
    const spouses = marriage.spouses.map(mapId);
    const key = spouseKey(spouses);
    const existing = doc.marriages.find((item) => item.id === marriage.id) || marriageKeys.get(key);
    if (!existing) {
      const created = { ...marriage, spouses };
      doc.marriages.push(created);
      marriageKeys.set(key, created);
      continue;
    }
    existing.spouses = spouses;
    if (marriage.startDate) existing.startDate = marriage.startDate;
    if (marriage.endDate) existing.endDate = marriage.endDate;
    if (marriage.status && marriage.status !== "unknown") existing.status = marriage.status;
  }
  const childById = new Map(doc.childLinks.map((link) => [link.childId, link]));
  for (const link of extra.childLinks) {
    const childId = mapId(link.childId);
    const next = {
      ...link,
      childId,
      parentIds: link.parentIds.map(mapId),
      marriageId: link.marriageId,
    };
    const marriage = doc.marriages.find((item) => item.id === link.marriageId);
    if (!marriage) {
      const pair = spouseKey(next.parentIds);
      const found = [...marriageKeys.values()].find((item) => spouseKey(item.spouses) === pair);
      next.marriageId = found ? found.id : "";
    }
    childById.set(childId, next);
  }
  doc.childLinks = [...childById.values()];
  if (!doc.title && extra.title) doc.title = extra.title;
  if (!doc.focusId && extra.focusId) doc.focusId = mapId(extra.focusId);
  return normalize(doc);
}

function spouseKey(spouses) {
  return [...spouses].filter(Boolean).sort().join("|");
}

export function deletePerson(doc, personId) {
  const next = normalize(doc);
  next.people = next.people.filter((person) => person.id !== personId);
  if (next.focusId === personId) next.focusId = "";
  return normalize(next);
}

export function roleForSex(sex) {
  if (sex === "female") return "mother";
  if (sex === "male") return "father";
  return "parent";
}

export function applyPersonDraft(doc, draft) {
  const next = normalize(structuredClone(doc));
  const incoming = normalizePerson(draft.person || {});
  let person = next.people.find((item) => item.id === incoming.id);
  if (!person) {
    person = incoming;
    next.people.push(person);
  } else {
    person.firstName = incoming.firstName;
    person.lastName = incoming.lastName;
    person.displayName = incoming.displayName;
    person.birthSurname = incoming.birthSurname;
    person.sex = incoming.sex;
    person.birthDate = incoming.birthDate;
    person.deathDate = incoming.deathDate;
    person.confirmed = incoming.confirmed;
    person.notes = incoming.notes;
    person.links = incoming.links;
    person.proof = incoming.proof;
    person.sources = incoming.sources;
    person.birthplace = incoming.birthplace;
    person.birthplaceLat = incoming.birthplaceLat;
    person.birthplaceLon = incoming.birthplaceLon;
    person.birthplacePrecision = incoming.birthplacePrecision;
  }
  const id = person.id;

  next.childLinks = next.childLinks.filter((link) => link.childId !== id);
  const parentPairs = (draft.parents || [])
    .map((parent) => ({ id: asString(parent.id), role: asString(parent.role).toLowerCase() || "parent" }))
    .filter((parent) => parent.id && parent.id !== id);
  const uniqueParents = [];
  const seenParents = new Set();
  for (const parent of parentPairs) {
    if (seenParents.has(parent.id)) continue;
    seenParents.add(parent.id);
    uniqueParents.push(parent);
  }
  let parentMarriageId = asString(draft.parentMarriageId);
  if (uniqueParents.length >= 2) {
    const ids = uniqueParents.map((parent) => parent.id);
    const shared = next.marriages.find((marriage) => samePair(marriage.spouses, ids));
    if (shared) parentMarriageId = shared.id;
  }
  if (uniqueParents.length) {
    next.childLinks.push({
      childId: id,
      parentIds: uniqueParents.map((parent) => parent.id),
      parentRoles: uniqueParents.map((parent) => (
        parent.role === "mother" || parent.role === "father" ? parent.role : "parent"
      )),
      marriageId: parentMarriageId,
    });
  }

  const kept = new Set();
  for (const row of draft.marriages || []) {
    const spouseId = asString(row.spouseId);
    if (!spouseId || spouseId === id) continue;
    let marriage = row.id ? next.marriages.find((item) => item.id === row.id) : null;
    if (!marriage) {
      marriage = next.marriages.find((item) => samePair(item.spouses, [id, spouseId]));
    }
    if (!marriage) {
      marriage = {
        id: asString(row.id) || newId("m"),
        spouses: [id, spouseId],
        startDate: "",
        endDate: "",
        status: "unknown",
      };
      next.marriages.push(marriage);
    }
    marriage.spouses = [id, spouseId];
    marriage.startDate = asString(row.startDate);
    marriage.endDate = asString(row.endDate);
    marriage.status = normStatus(row.status);
    kept.add(marriage.id);
  }
  const removed = new Set(
    next.marriages.filter((marriage) => marriage.spouses.includes(id) && !kept.has(marriage.id)).map((marriage) => marriage.id),
  );
  next.marriages = next.marriages.filter((marriage) => !removed.has(marriage.id));
  for (const link of next.childLinks) {
    if (removed.has(link.marriageId)) link.marriageId = "";
  }

  const listed = new Map();
  for (const row of draft.children || []) {
    const childId = asString(row.childId);
    if (!childId || childId === id) continue;
    listed.set(childId, row);
  }
  for (const link of [...next.childLinks]) {
    if (!link.parentIds.includes(id)) continue;
    if (listed.has(link.childId)) continue;
    const pairs = link.parentIds
      .map((parentId, index) => ({ id: parentId, role: link.parentRoles[index] || "parent" }))
      .filter((pair) => pair.id !== id);
    link.parentIds = pairs.map((pair) => pair.id);
    link.parentRoles = pairs.map((pair) => pair.role);
    if (link.marriageId) {
      const marriage = next.marriages.find((item) => item.id === link.marriageId);
      if (!marriage || !marriage.spouses.every((spouseId) => link.parentIds.includes(spouseId))) {
        link.marriageId = "";
      }
    }
  }
  next.childLinks = next.childLinks.filter((link) => link.parentIds.length > 0);

  for (const [childId, row] of listed) {
    const marriage = next.marriages.find((item) => item.id === asString(row.marriageId) && item.spouses.includes(id));
    const parentIds = marriage ? [...marriage.spouses] : [id];
    if (!parentIds.includes(id)) parentIds.unshift(id);
    const roles = parentIds.map((parentId) => {
      const parent = next.people.find((item) => item.id === parentId);
      return roleForSex(parent?.sex);
    });
    let link = next.childLinks.find((item) => item.childId === childId);
    if (!link) {
      next.childLinks.push({
        childId,
        parentIds,
        parentRoles: roles,
        marriageId: marriage ? marriage.id : "",
      });
      continue;
    }
    if (marriage) {
      link.parentIds = parentIds;
      link.parentRoles = roles;
      link.marriageId = marriage.id;
      continue;
    }
    if (!link.parentIds.includes(id)) {
      link.parentIds.push(id);
      link.parentRoles.push(roleForSex(person.sex));
    }
  }

  return normalize(next);
}

export function marriagesOf(doc, personId) {
  return doc.marriages.filter((marriage) => marriage.spouses.includes(personId));
}

export function childLinkOf(doc, personId) {
  return doc.childLinks.find((link) => link.childId === personId) || null;
}

export function childrenOf(doc, personId) {
  return doc.childLinks.filter((link) => link.parentIds.includes(personId));
}

function parentMap(doc) {
  const ids = new Set((doc.people || []).map((person) => person.id));
  const parents = new Map((doc.people || []).map((person) => [person.id, []]));
  const children = new Map((doc.people || []).map((person) => [person.id, []]));
  for (const link of doc.childLinks || []) {
    const known = [...new Set(link.parentIds || [])].filter((id) => ids.has(id));
    if (parents.has(link.childId)) parents.set(link.childId, known);
    for (const id of known) children.get(id)?.push(link.childId);
  }
  return { parents, children };
}

function birthYearOf(person) {
  const year = Number(String(person?.birthDate || "").slice(0, 4));
  return year >= 1000 && year <= 2200 ? year : null;
}

export function findOldestAncestor(doc, personId = doc.focusId || "fe-START") {
  const { parents } = parentMap(doc);
  const byId = new Map((doc.people || []).map((person) => [person.id, person]));
  const depth = new Map([[personId, 0]]);
  const queue = [personId];
  while (queue.length) {
    const id = queue.shift();
    for (const parentId of parents.get(id) || []) {
      if (depth.has(parentId)) continue;
      depth.set(parentId, depth.get(id) + 1);
      queue.push(parentId);
    }
  }
  let best = null;
  for (const [id, generation] of depth) {
    if (id === personId) continue;
    const year = birthYearOf(byId.get(id));
    if (year == null) continue;
    const noted = /oldest documented blood ancestor/i.test(byId.get(id)?.notes || "");
    const betterYear = !best || year < best.year;
    const deeperTie = best && year === best.year && generation > best.generation;
    const sameSpot = best && year === best.year && generation === best.generation && noted && !best.noted;
    if (betterYear || deeperTie || sameSpot) best = { id, year, generation, noted };
  }
  return best ? best.id : "";
}

export function bloodRelativeIds(doc, personId = doc.focusId || "fe-START") {
  const { parents, children } = parentMap(doc);
  const ancestors = new Set([personId]);
  const up = [personId];
  while (up.length) {
    const id = up.pop();
    for (const parentId of parents.get(id) || []) {
      if (ancestors.has(parentId)) continue;
      ancestors.add(parentId);
      up.push(parentId);
    }
  }
  const blood = new Set(ancestors);
  const down = [...ancestors];
  while (down.length) {
    const id = down.pop();
    for (const childId of children.get(id) || []) {
      if (blood.has(childId)) continue;
      blood.add(childId);
      down.push(childId);
    }
  }
  return blood;
}

function isMcSherryName(person) {
  return /mcsherry/i.test(`${person?.lastName || ""} ${person?.birthSurname || ""}`);
}

export function mcsherryLineIds(doc, personId = doc.focusId || "fe-START") {
  const byId = new Map((doc.people || []).map((person) => [person.id, person]));
  const linkByChild = new Map();
  for (const link of doc.childLinks || []) linkByChild.set(link.childId, link);
  const chain = [];
  const seen = new Set();
  let current = personId;
  while (current && byId.has(current) && !seen.has(current)) {
    seen.add(current);
    chain.push(current);
    const link = linkByChild.get(current);
    if (!link) break;
    const explicit = (link.parentIds || []).find((id, index) => String(link.parentRoles?.[index] || "").toLowerCase() === "father");
    const male = (link.parentIds || []).find((id) => byId.get(id)?.sex === "male");
    current = explicit || male || "";
  }
  const ids = new Set(chain);
  const addSpouses = (id) => {
    for (const marriage of doc.marriages || []) {
      if (!marriage.spouses?.includes(id)) continue;
      for (const spouseId of marriage.spouses) if (byId.has(spouseId)) ids.add(spouseId);
    }
  };
  for (const id of chain) {
    addSpouses(id);
    for (const sibling of siblingsOf(doc, id)) {
      const person = byId.get(sibling.id);
      if (!isMcSherryName(person)) continue;
      ids.add(sibling.id);
      addSpouses(sibling.id);
    }
    for (const link of doc.childLinks || []) {
      if (!(link.parentIds || []).includes(id)) continue;
      const child = byId.get(link.childId);
      if (!isMcSherryName(child)) continue;
      ids.add(link.childId);
      addSpouses(link.childId);
    }
  }
  return ids;
}

export function siblingsOf(doc, personId) {
  const mine = childLinkOf(doc, personId);
  const myParents = [...new Set(mine?.parentIds || [])].filter(Boolean);
  if (!myParents.length) return [];
  const rows = [];
  for (const link of doc.childLinks) {
    if (link.childId === personId) continue;
    const theirs = [...new Set(link.parentIds || [])].filter(Boolean);
    const shared = myParents.filter((id) => theirs.includes(id));
    if (!shared.length) continue;
    const sameParents = myParents.length === theirs.length && myParents.every((id) => theirs.includes(id));
    const onlyChildOfOneParent = myParents.length === 1 && theirs.length === 1;
    rows.push({ id: link.childId, kind: sameParents || onlyChildOfOneParent ? "full" : "half" });
  }
  return rows;
}

export function isEndedStatus(status) {
  return ENDED_STATUSES.has(String(status || "").toLowerCase());
}
