/**
 * GEDCOM 5.5 / 5.5.1 lineage-linked reader.
 * Imports INDI and FAM records: NAME, SEX, BIRT, DEAT, FAMS, FAMC,
 * HUSB, WIFE, CHIL, MARR, DIV, plus OBJE/URL notes and emails when present.
 */

import {
  classifyUrl,
  extractUrls,
  labelForType,
  normalize,
  splitPersonalName,
} from "./model.js";

const MONTHS = {
  JAN: "01",
  FEB: "02",
  MAR: "03",
  APR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AUG: "08",
  SEP: "09",
  OCT: "10",
  NOV: "11",
  DEC: "12",
};

export function parseGedcomDate(raw) {
  let value = String(raw || "").trim();
  if (!value) return "";
  value = value.replace(/^(ABT|ABOUT|EST|CAL|BEF|AFT|FROM|TO|INT|BET)\.?\s+/i, "");
  value = value.split(/\s+AND\s+/i)[0].trim();
  let match = value.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(-?\d{3,4})$/);
  if (match && MONTHS[match[2].toUpperCase()]) {
    return `${match[3]}-${MONTHS[match[2].toUpperCase()]}-${match[1].padStart(2, "0")}`;
  }
  match = value.match(/^([A-Za-z]{3})\s+(-?\d{3,4})$/);
  if (match && MONTHS[match[1].toUpperCase()]) {
    return `${match[2]}-${MONTHS[match[1].toUpperCase()]}`;
  }
  match = value.match(/^(-?\d{3,4})$/);
  if (match) return match[1];
  match = value.match(/^(\d{4})[-/](\d{2})[-/](\d{2})$/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = value.match(/^(\d{4})[-/](\d{2})$/);
  if (match) return `${match[1]}-${match[2]}`;
  return "";
}

function bareId(pointer) {
  return String(pointer || "").replace(/^@/, "").replace(/@$/, "");
}

export function readGedcom(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const records = [];
  let current = null;
  const stack = [];

  for (const rawLine of source.split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const match = rawLine.match(/^(\d+)\s+(.*)$/);
    if (!match) continue;
    const level = Number(match[1]);
    const rest = match[2];
    if (level === 0) {
      const head = rest.match(/^(@[^@]+@)\s+(\S+)$/);
      current = {
        id: head ? bareId(head[1]) : "",
        tag: head ? head[2] : rest.split(/\s+/)[0],
        value: head ? "" : rest.split(/\s+/).slice(1).join(" "),
        children: [],
      };
      records.push(current);
      stack[0] = current;
      continue;
    }
    const parent = stack[level - 1];
    if (!parent) continue;
    const parts = rest.match(/^(\S+)(?:\s([\s\S]*))?$/);
    if (!parts) continue;
    const tag = parts[1];
    const value = parts[2] || "";
    if (tag === "CONC") {
      parent.value = `${parent.value || ""}${value}`;
      continue;
    }
    if (tag === "CONT") {
      parent.value = `${parent.value || ""}\n${value}`;
      continue;
    }
    const node = { tag, value, children: [] };
    parent.children.push(node);
    stack[level] = node;
  }

  const individuals = [];
  const families = [];
  for (const record of records) {
    if (record.tag === "INDI") individuals.push(record);
    if (record.tag === "FAM") families.push(record);
  }
  return { records, individuals, families };
}

function childrenByTag(node, tag) {
  return (node.children || []).filter((child) => child.tag === tag);
}

function firstChild(node, tag) {
  return childrenByTag(node, tag)[0] || null;
}

function childValue(node, tag) {
  return firstChild(node, tag)?.value || "";
}

function eventDate(node, tag) {
  const event = firstChild(node, tag);
  if (!event) return "";
  return parseGedcomDate(childValue(event, "DATE"));
}

function eventPlace(node, tag) {
  const event = firstChild(node, tag);
  if (!event) return "";
  return childValue(event, "PLAC");
}

function nameParts(indi) {
  const nameNode = firstChild(indi, "NAME");
  const full = nameNode?.value || "";
  const given = nameNode ? childValue(nameNode, "GIVN") : "";
  const surname = nameNode ? childValue(nameNode, "SURN") : "";
  const suffix = nameNode ? childValue(nameNode, "NSFX") : "";
  if (surname && given && given !== full) {
    return {
      firstName: given.trim(),
      lastName: [surname, suffix].filter(Boolean).join(" ").trim(),
      displayName: full.replace(/\//g, "").replace(/\s+/g, " ").trim(),
      birthSurname: "",
    };
  }
  const slash = full.match(/^(.*?)\s*\/([^/]*)\/\s*(.*)$/);
  if (slash) {
    const firstName = slash[1].trim();
    const lastName = [slash[2].trim(), slash[3].trim() || suffix].filter(Boolean).join(" ").trim();
    const displayName = [firstName, lastName].filter(Boolean).join(" ");
    return { firstName, lastName, displayName, birthSurname: "" };
  }
  return splitPersonalName(full);
}

function collectLinks(indi) {
  const links = [];
  const push = (url, labelHint) => {
    const clean = String(url || "").trim();
    if (!clean) return;
    const type = classifyUrl(clean, labelHint);
    links.push({
      type,
      label: labelHint || labelForType(type),
      url: clean,
    });
  };
  for (const email of childrenByTag(indi, "EMAIL")) push(`mailto:${email.value}`, "Email");
  for (const site of childrenByTag(indi, "WWW")) push(site.value, "Website");
  for (const objectNode of childrenByTag(indi, "OBJE")) {
    const file = childValue(objectNode, "FILE") || objectNode.value;
    const title = childValue(objectNode, "TITL");
    if (/^https?:\/\//i.test(file) || /^mailto:/i.test(file)) push(file, title || "Record");
  }
  const notes = [];
  for (const note of childrenByTag(indi, "NOTE")) {
    const text = note.value || "";
    const urls = extractUrls(text);
    let remainder = text;
    for (const url of urls) {
      const at = text.toLowerCase().indexOf(url.toLowerCase());
      const around = text.slice(Math.max(0, at - 40), at);
      push(url, labelForType(classifyUrl(url, around)));
      remainder = remainder.replace(url, " ");
    }
    const cleaned = remainder.replace(/\s+/g, " ").trim();
    if (cleaned) notes.push(cleaned);
  }
  return { links, notes };
}

export function parseGedcom(text) {
  const { individuals, families, records } = readGedcom(text);
  if (!individuals.length && !records.some((record) => record.tag === "HEAD")) {
    throw new Error("This does not look like a GEDCOM file.");
  }
  const head = records.find((record) => record.tag === "HEAD");
  const titleNode = head ? firstChild(head, "FILE") : null;
  const people = individuals.map((indi) => {
    const names = nameParts(indi);
    const sex = childValue(indi, "SEX");
    const { links, notes } = collectLinks(indi);
    const birthPlace = eventPlace(indi, "BIRT");
    const deathPlace = eventPlace(indi, "DEAT");
    const noteLines = [...notes];
    if (birthPlace) noteLines.push(`Birth place: ${birthPlace}`);
    if (deathPlace) noteLines.push(`Death place: ${deathPlace}`);
    const birthRaw = firstChild(indi, "BIRT");
    const deathRaw = firstChild(indi, "DEAT");
    const birthText = birthRaw ? childValue(birthRaw, "DATE") : "";
    const deathText = deathRaw ? childValue(deathRaw, "DATE") : "";
    const birthDate = parseGedcomDate(birthText);
    const deathDate = parseGedcomDate(deathText);
    if (birthText && !birthDate) noteLines.push(`Birth date: ${birthText}`);
    if (deathText && !deathDate) noteLines.push(`Death date: ${deathText}`);
    return {
      id: indi.id,
      ...names,
      sex,
      birthDate,
      deathDate,
      notes: noteLines.join("\n"),
      links,
      confirmed: true,
    };
  });

  const marriages = [];
  const childLinks = [];
  for (const family of families) {
    const husband = bareId(childValue(family, "HUSB"));
    const wife = bareId(childValue(family, "WIFE"));
    const spouses = [husband, wife].filter(Boolean);
    const children = childrenByTag(family, "CHIL").map((child) => bareId(child.value)).filter(Boolean);
    const married = Boolean(firstChild(family, "MARR"));
    const divorced = Boolean(firstChild(family, "DIV"));
    const annulled = Boolean(firstChild(family, "ANUL"));
    const currentFlag = childValue(family, "_CURRENT").toUpperCase();
    let status = "unknown";
    if (annulled) status = "annulled";
    else if (divorced) status = "divorced";
    else if (married) status = "married";
    else if (currentFlag === "N") status = "ex-partner";
    else if (currentFlag === "Y") status = "partnered";
    else if (spouses.length === 2) status = "unknown";
    let marriageId = "";
    if (spouses.length === 2) {
      marriageId = family.id;
      marriages.push({
        id: marriageId,
        spouses,
        startDate: eventDate(family, "MARR"),
        endDate: eventDate(family, "DIV") || eventDate(family, "ANUL"),
        status,
      });
    }
    const parentIds = [];
    const parentRoles = [];
    if (wife) {
      parentIds.push(wife);
      parentRoles.push("mother");
    }
    if (husband) {
      parentIds.push(husband);
      parentRoles.push("father");
    }
    for (const childId of children) {
      if (!parentIds.length) continue;
      childLinks.push({
        childId,
        parentIds: [...parentIds],
        parentRoles: [...parentRoles],
        marriageId,
      });
    }
  }

  return normalize({
    version: 1,
    title: titleNode?.value || "",
    people,
    marriages,
    childLinks,
  });
}
