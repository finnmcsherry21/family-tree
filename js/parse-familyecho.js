/**
 * Convert a Family Echo "download HTML" export into a Kindred document.
 * The export embeds FamilyScript, GEDCOM 5.5.1, and Family Echo's own CSV.
 * Nothing is invented: empty dates stay empty, and partnership status follows
 * the source ("Partner" / ex-partner), not a guessed marriage.
 */

import { readGedcom } from "./parse-gedcom.js";
import { classifyUrl, normalize, splitPersonalName } from "./model.js";

function decodeEntities(value) {
  return String(value || "").replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (all, entity) => {
    const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
    if (entity[0] === "#") {
      const code = entity[1] === "x" || entity[1] === "X"
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return named[entity] ?? all;
  });
}

function unescapeScript(value) {
  return decodeEntities(value).replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\\\/g, "\\");
}

export function extractFamilyEchoField(html, id) {
  const source = String(html || "");
  const idAt = source.indexOf(`ID="${id}"`);
  if (idAt < 0) return "";
  const valueAt = source.indexOf('VALUE="', idAt);
  if (valueAt < 0) return "";
  const start = valueAt + 'VALUE="'.length;
  const end = source.indexOf('">', start);
  if (end < 0) return "";
  return source.slice(start, end);
}

function parseFamilyScript(script) {
  const people = new Map();
  const partnerships = [];
  for (const line of String(script || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split("\t");
    const head = parts[0];
    const kind = head.charAt(0);
    const rest = head.slice(1);
    const fields = {};
    for (const token of parts.slice(1)) {
      if (!token) continue;
      const key = token.charAt(0);
      fields[key] = unescapeScript(token.slice(1));
    }
    if (kind === "i") people.set(rest, fields);
    else if (kind === "p") partnerships.push({ ids: rest.split(/\s+/).filter(Boolean), fields });
  }
  return { people, partnerships };
}

function parseEchoCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const source = String(text || "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(field);
      field = "";
      continue;
    }
    if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    if (char === "\r") continue;
    field += char;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  const useful = rows.filter((cells) => cells.some((cell) => cell.trim()));
  if (!useful.length) return [];
  const header = useful[0].map((cell) => cell.trim());
  return useful.slice(1).map((cells) => {
    const record = {};
    header.forEach((name, index) => {
      record[name] = (cells[index] || "").trim();
    });
    return record;
  });
}

export function parseEchoDate(raw) {
  const value = String(raw || "").trim();
  if (!value) return { date: "", qualifier: "" };
  if (/^-?\d{3,4}(-\d{2}){0,2}$/.test(value)) return { date: value, qualifier: "" };
  let body = value;
  let qualifier = "";
  if (body.endsWith("~")) {
    qualifier = "approximate";
    body = body.slice(0, -1);
  } else if (body.endsWith(">")) {
    qualifier = "before";
    body = body.slice(0, -1);
  } else if (body.endsWith("<")) {
    qualifier = "after";
    body = body.slice(0, -1);
  }
  if (body.includes("-")) {
    const start = parseEchoDate(body.split("-")[0]);
    return { date: start.date, qualifier: qualifier || "range" };
  }
  let bce = false;
  if (body.startsWith("B")) {
    bce = true;
    body = body.slice(1);
  }
  const match = body.match(/^(\d{4,})(\d{2})(\d{2})$/);
  if (!match) return { date: "", qualifier, raw: value };
  const yearNumber = Number(match[1]);
  const year = bce ? `-${yearNumber}` : String(yearNumber);
  if (match[2] === "00") return { date: year, qualifier };
  if (match[3] === "00") return { date: `${year}-${match[2]}`, qualifier };
  return { date: `${year}-${match[2]}-${match[3]}`, qualifier };
}

function sexFrom(value) {
  const sex = String(value || "").trim().toLowerCase();
  if (sex === "m" || sex === "male") return "male";
  if (sex === "f" || sex === "female") return "female";
  return "unknown";
}

function nameFromScript(fields) {
  const given = String(fields.p || "").trim();
  const surname = String(fields.l || "").trim();
  const birthSurname = String(fields.q || "").trim();
  let displayName = given;
  if (surname && given && !given.endsWith(` ${surname}`) && given !== surname) {
    displayName = `${given} ${surname}`.trim();
  }
  const split = splitPersonalName(displayName);
  if (surname) {
    split.firstName = given;
    split.lastName = surname;
    split.displayName = displayName;
  }
  if (birthSurname) split.birthSurname = birthSurname;
  return split;
}

function identityConfirmed(displayName) {
  const name = String(displayName || "").trim();
  if (!name) return false;
  const { firstName } = splitPersonalName(name);
  if (!firstName || firstName === "___" || firstName.startsWith("___")) return false;
  return true;
}

function pairKey(a, b) {
  return [a, b].sort().join("|");
}

function gedName(indi) {
  const name = (indi.children || []).find((child) => child.tag === "NAME");
  return String(name?.value || "").replace(/\s+/g, " ").trim();
}

function gedSex(indi) {
  const sex = (indi.children || []).find((child) => child.tag === "SEX");
  return sexFrom(sex?.value);
}

function pointer(value) {
  return String(value || "").replace(/^@/, "").replace(/@$/, "");
}

export function parseFamilyEchoHtml(html) {
  const scriptText = extractFamilyEchoField(html, "newscript");
  const gedcomText = extractFamilyEchoField(html, "gedcom");
  const csvText = extractFamilyEchoField(html, "csv");
  if (!scriptText.trim() && !gedcomText.trim()) {
    throw new Error("No Family Echo FamilyScript or GEDCOM data was found in that HTML file.");
  }

  const unmapped = [];
  const warnings = [];
  const { people: scriptPeople, partnerships } = parseFamilyScript(scriptText);
  const ged = gedcomText.trim() ? readGedcom(gedcomText) : { individuals: [], families: [] };
  const csvRows = parseEchoCsv(csvText);

  const scriptList = [...scriptPeople.entries()].map(([id, fields]) => ({ id, fields }));
  const childIdsByParent = new Map();
  for (const [id, fields] of scriptPeople) {
    for (const parentId of [fields.m, fields.f]) {
      if (!parentId) continue;
      if (!childIdsByParent.has(parentId)) childIdsByParent.set(parentId, []);
      childIdsByParent.get(parentId).push(id);
    }
  }

  const scriptSignature = (id) => {
    const fields = scriptPeople.get(id);
    const mother = fields.m ? scriptPeople.get(fields.m) : null;
    const father = fields.f ? scriptPeople.get(fields.f) : null;
    const spouse = fields.s ? scriptPeople.get(fields.s) : null;
    const kids = (childIdsByParent.get(id) || []).map((childId) => scriptPeople.get(childId)?.p || "").sort();
    return [
      fields.p || "",
      mother?.p || "",
      father?.p || "",
      spouse?.p || "",
      kids.join("|"),
    ].join("||");
  };

  const gedIndividuals = ged.individuals.map((indi) => ({
    record: indi,
    id: indi.id,
    name: gedName(indi),
    sex: gedSex(indi),
  }));

  const gedById = new Map(gedIndividuals.map((person) => [person.id, person]));
  const gedFamilies = ged.families.map((family) => {
    const value = (tag) => {
      const node = (family.children || []).find((child) => child.tag === tag);
      return node ? pointer(node.value) : "";
    };
    const flags = (tag) => {
      const node = (family.children || []).find((child) => child.tag === tag);
      return String(node?.value || "").trim().toUpperCase();
    };
    return {
      id: family.id,
      husb: value("HUSB"),
      wife: value("WIFE"),
      children: (family.children || []).filter((child) => child.tag === "CHIL").map((child) => pointer(child.value)),
      current: flags("_CURRENT"),
      primary: flags("_PRIMARY"),
    };
  });

  const gedChildren = new Map();
  const gedSpouse = new Map();
  for (const family of gedFamilies) {
    const spouses = [family.husb, family.wife].filter(Boolean);
    if (spouses.length === 2 && family.current !== "N") {
      gedSpouse.set(family.husb, family.wife);
      gedSpouse.set(family.wife, family.husb);
    }
    for (const childId of family.children) {
      if (!gedChildren.has(childId)) gedChildren.set(childId, { mother: family.wife, father: family.husb });
    }
  }

  const gedSignature = (id) => {
    const person = gedById.get(id);
    const parents = gedChildren.get(id) || {};
    const mother = parents.mother ? gedById.get(parents.mother) : null;
    const father = parents.father ? gedById.get(parents.father) : null;
    const spouse = gedSpouse.get(id) ? gedById.get(gedSpouse.get(id)) : null;
    const kids = gedFamilies
      .flatMap((family) => family.children.filter(() => family.husb === id || family.wife === id).map((childId) => gedById.get(childId)?.name || ""))
      .sort();
    return [person?.name || "", mother?.name || "", father?.name || "", spouse?.name || "", kids.join("|")].join("||");
  };

  const scriptBySig = new Map();
  for (const person of scriptList) {
    const signature = scriptSignature(person.id);
    if (!scriptBySig.has(signature)) scriptBySig.set(signature, []);
    scriptBySig.get(signature).push(person.id);
  }
  const gedToScript = new Map();
  const usedScript = new Set();
  for (const person of gedIndividuals) {
    const matches = (scriptBySig.get(gedSignature(person.id)) || []).filter((id) => !usedScript.has(id));
    if (matches.length === 1) {
      gedToScript.set(person.id, matches[0]);
      usedScript.add(matches[0]);
    }
  }
  for (const person of gedIndividuals) {
    if (gedToScript.has(person.id)) continue;
    const sameName = scriptList.filter((item) => (item.fields.p || "") === person.name && !usedScript.has(item.id));
    if (sameName.length === 1) {
      gedToScript.set(person.id, sameName[0].id);
      usedScript.add(sameName[0].id);
    }
  }

  const unmatchedGed = gedIndividuals.filter((person) => !gedToScript.has(person.id));
  const unmatchedScript = scriptList.filter((person) => !usedScript.has(person.id));
  if (gedIndividuals.length && unmatchedGed.length) {
    warnings.push(`Could not match ${unmatchedGed.length} GEDCOM people to FamilyScript ids.`);
    for (const person of unmatchedGed) {
      unmapped.push(`GEDCOM person ${person.id} (${person.name || "blank name"}) was not matched to a FamilyScript id.`);
    }
  }
  if (gedIndividuals.length && unmatchedScript.length && unmatchedGed.length) {
    for (const person of unmatchedScript) {
      unmapped.push(`FamilyScript person ${person.id} (${person.fields.p || "blank name"}) had no GEDCOM match.`);
    }
  }

  const scriptToGed = new Map();
  for (const [gedId, scriptId] of gedToScript) scriptToGed.set(scriptId, gedId);

  const people = [];
  for (const [id, fields] of scriptPeople) {
    const names = nameFromScript(fields);
    const gedPerson = gedById.get(scriptToGed.get(id) || "");
    const sex = fields.g ? sexFrom(fields.g) : (gedPerson?.sex || "unknown");
    if (fields.g && gedPerson?.sex && gedPerson.sex !== "unknown" && sexFrom(fields.g) !== gedPerson.sex) {
      warnings.push(`Sex mismatch for ${names.displayName || id}: FamilyScript ${fields.g}, GEDCOM ${gedPerson.sex}. Kept FamilyScript.`);
    }
    const birth = parseEchoDate(fields.b);
    const death = parseEchoDate(fields.d);
    const notes = [];
    if (fields.N) notes.push(`Nickname: ${fields.N}`);
    if (fields.T) notes.push(`Title: ${fields.T}`);
    if (fields.J) notes.push(`Suffix: ${fields.J}`);
    if (fields.v) notes.push(`Birth place: ${fields.v}`);
    if (fields.y) notes.push(`Death place: ${fields.y}`);
    if (fields.Z) notes.push(`Cause of death: ${fields.Z}`);
    if (fields.U) notes.push(`Burial place: ${fields.U}`);
    if (fields.j) notes.push(`Profession: ${fields.j}`);
    if (fields.E) notes.push(`Company: ${fields.E}`);
    if (fields.I) notes.push(`Interests: ${fields.I}`);
    if (fields.A) notes.push(`Activities: ${fields.A}`);
    if (fields.a) notes.push(`Address: ${fields.a}`);
    if (fields.C) notes.push(`Other contact: ${fields.C}`);
    if (fields.t) notes.push(`Home tel: ${fields.t}`);
    if (fields.k) notes.push(`Work tel: ${fields.k}`);
    if (fields.u) notes.push(`Mobile: ${fields.u}`);
    if (fields.S) notes.push(`Skype: ${fields.S}`);
    if (birth.qualifier) notes.push(`Birth date marked ${birth.qualifier} in Family Echo.`);
    if (death.qualifier) notes.push(`Death date marked ${death.qualifier} in Family Echo.`);
    if (birth.raw) notes.push(`Birth date: ${birth.raw}`);
    if (death.raw) notes.push(`Death date: ${death.raw}`);
    if (fields.z === "1") notes.push("Marked deceased in Family Echo.");
    if (fields.o) notes.push(fields.o);
    const links = [];
    const addLink = (url, label) => {
      const clean = String(url || "").trim();
      if (!clean) return;
      const href = clean.includes("://") || clean.startsWith("mailto:") || clean.startsWith("tel:")
        ? clean
        : (clean.includes("@") ? `mailto:${clean}` : clean);
      links.push({ type: classifyUrl(href, label), label, url: href });
    };
    if (fields.e) addLink(fields.e, "Email");
    if (fields.w) addLink(fields.w, "Website");
    if (fields.B) addLink(fields.B, "Blog");
    if (fields.P) addLink(fields.P, "Photo site");
    people.push({
      id: `fe-${id}`,
      firstName: names.firstName,
      lastName: names.lastName,
      displayName: names.displayName,
      birthSurname: names.birthSurname,
      sex,
      birthDate: birth.date,
      deathDate: death.date,
      confirmed: true,
      notes: notes.join("\n"),
      links,
    });
  }

  const echoId = (scriptId) => (scriptId ? `fe-${scriptId}` : "");
  const marriages = [];
  const seenPairs = new Set();

  const addMarriage = (scriptA, scriptB, status, id) => {
    if (!scriptA || !scriptB || scriptA === scriptB) return;
    if (!scriptPeople.has(scriptA) || !scriptPeople.has(scriptB)) return;
    const key = pairKey(scriptA, scriptB);
    if (seenPairs.has(key)) return;
    seenPairs.add(key);
    marriages.push({
      id,
      spouses: [echoId(scriptA), echoId(scriptB)],
      startDate: "",
      endDate: "",
      status,
    });
  };

  for (const family of gedFamilies) {
    const left = gedToScript.get(family.husb);
    const right = gedToScript.get(family.wife);
    if (!left || !right) continue;
    const status = family.current === "N" ? "ex-partner" : "partnered";
    addMarriage(left, right, status, `fe-${family.id}`);
  }

  for (const [id, fields] of scriptPeople) {
    if (!fields.s || !scriptPeople.has(fields.s)) continue;
    const other = scriptPeople.get(fields.s);
    if (other.s && other.s !== id) {
      warnings.push(`Spouse pointer ${id} → ${fields.s} is not mutual.`);
    }
    addMarriage(id, fields.s, "partnered", `fe-union-${pairKey(id, fields.s).replace("|", "-")}`);
  }

  for (const partnership of partnerships) {
    const [a, b] = partnership.ids;
    const code = partnership.fields.e || "";
    const type = partnership.fields.g || "";
    let status = "partnered";
    if (code === "1" || type === "d" || type === "a" || type === "s") status = type === "s" ? "separated" : (type === "a" ? "annulled" : "ex-partner");
    if (type === "m") status = "married";
    addMarriage(a, b, status, `fe-pair-${pairKey(a, b).replace("|", "-")}`);
  }

  for (const row of csvRows) {
    const self = row.ID;
    const extras = String(row["Ex-partner IDs"] || "").split(/[|;,\s]+/).filter(Boolean);
    for (const other of extras) {
      addMarriage(self, other, "ex-partner", `fe-ex-${pairKey(self, other).replace("|", "-")}`);
    }
  }

  const marriageByPair = new Map();
  for (const marriage of marriages) {
    const [a, b] = marriage.spouses;
    marriageByPair.set(pairKey(a, b), marriage.id);
  }

  const childLinks = [];
  for (const [id, fields] of scriptPeople) {
    const parentIds = [];
    const parentRoles = [];
    if (fields.m && scriptPeople.has(fields.m)) {
      parentIds.push(echoId(fields.m));
      parentRoles.push("mother");
    }
    if (fields.f && scriptPeople.has(fields.f)) {
      parentIds.push(echoId(fields.f));
      parentRoles.push("father");
    }
    if (!parentIds.length) continue;
    const marriageId = parentIds.length === 2 ? (marriageByPair.get(pairKey(parentIds[0], parentIds[1])) || "") : "";
    childLinks.push({
      childId: echoId(id),
      parentIds,
      parentRoles,
      marriageId,
    });
  }

  for (const [id, fields] of scriptPeople) {
    if ((fields.m && !scriptPeople.has(fields.m)) || (fields.f && !scriptPeople.has(fields.f))) {
      unmapped.push(`Parent pointer for ${fields.p || id} points at a missing person.`);
    }
  }

  const linked = new Set();
  for (const marriage of marriages) {
    for (const spouseId of marriage.spouses) linked.add(spouseId);
  }
  for (const link of childLinks) {
    linked.add(link.childId);
    for (const parentId of link.parentIds) linked.add(parentId);
  }
  for (const person of people) {
    person.confirmed = identityConfirmed(person.displayName) && linked.has(person.id);
  }

  const focus = scriptPeople.has("START") ? "fe-START" : (people[0]?.id || "");
  const doc = normalize({
    version: 1,
    title: "My Family",
    focusId: focus,
    people,
    marriages,
    childLinks,
  });

  const confirmed = doc.people.filter((person) => person.confirmed).length;
  const hasDates = doc.people.some((person) => person.birthDate || person.deathDate);
  const hasLinks = doc.people.some((person) => person.links.length);
  if (!hasDates) {
    unmapped.push("No birth dates or death dates are present in the Family Echo export.");
  }
  if (!hasLinks) {
    unmapped.push("No emails, websites, social links, obituaries, or notes with URLs are present in the export.");
  }
  unmapped.push("Family Echo layout anchors (the ^ up-person on each FamilyScript line) are drawing hints, not relationships, so they were not imported.");

  const reasons = {};
  for (const person of doc.people) {
    if (person.confirmed) continue;
    if (!person.displayName) {
      reasons[person.id] = "No name was recorded in the Family Echo export.";
    } else if (splitPersonalName(person.displayName).firstName.startsWith("___")) {
      reasons[person.id] = "The given name is Family Echo's unknown-name placeholder (___).";
    } else {
      reasons[person.id] = "The source does not tie this person to anyone by parent, child, or partnership.";
    }
  }

  return {
    doc,
    unconfirmed: {
      version: 1,
      people: doc.people.filter((person) => !person.confirmed).map((person) => ({
        ...person,
        reason: reasons[person.id] || "",
      })),
      reasons,
    },
    report: {
      people: doc.people.length,
      confirmed,
      unconfirmed: doc.people.length - confirmed,
      marriages: doc.marriages.length,
      childLinks: doc.childLinks.length,
      partnered: doc.marriages.filter((marriage) => marriage.status === "partnered").length,
      exPartner: doc.marriages.filter((marriage) => marriage.status === "ex-partner").length,
      withSex: doc.people.filter((person) => person.sex !== "unknown").length,
      withBirthSurname: doc.people.filter((person) => person.birthSurname).length,
      warnings,
      unmapped,
      reasons,
    },
  };
}
