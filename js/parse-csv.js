/**
 * CSV import for the Kindred schema.
 * Columns are matched by header name. See docs/schema.md and data/template.csv.
 */

import { normalize } from "./model.js";

export function parseCsvTable(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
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
  return rows.filter((cells) => cells.some((cell) => String(cell).trim() !== ""));
}

function splitList(value) {
  return String(value || "")
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function parseCsv(text) {
  const rows = parseCsvTable(text);
  if (!rows.length) {
    throw new Error("The CSV file is empty.");
  }
  const header = rows[0].map((cell) => cell.trim());
  if (!header.includes("recordType")) {
    throw new Error("CSV must include a recordType column. See data/template.csv.");
  }
  const indexOf = Object.fromEntries(header.map((name, index) => [name, index]));
  const cell = (row, name) => {
    const index = indexOf[name];
    if (index === undefined) return "";
    return (row[index] || "").trim();
  };

  const people = [];
  const marriages = [];
  const childLinks = [];
  const linksByPerson = new Map();

  for (const row of rows.slice(1)) {
    const type = cell(row, "recordType").toLowerCase();
    if (!type || type === "recordtype") continue;
    if (type === "person") {
      people.push({
        id: cell(row, "id"),
        firstName: cell(row, "firstName"),
        lastName: cell(row, "lastName"),
        displayName: cell(row, "displayName"),
        birthSurname: cell(row, "birthSurname"),
        sex: cell(row, "sex"),
        birthDate: cell(row, "birthDate"),
        deathDate: cell(row, "deathDate"),
        confirmed: cell(row, "confirmed"),
        notes: cell(row, "notes"),
        links: [],
      });
      continue;
    }
    if (type === "marriage") {
      marriages.push({
        id: cell(row, "id"),
        spouses: splitList(cell(row, "spouses")),
        startDate: cell(row, "startDate"),
        endDate: cell(row, "endDate"),
        status: cell(row, "status"),
      });
      continue;
    }
    if (type === "child") {
      childLinks.push({
        childId: cell(row, "childId"),
        parentIds: splitList(cell(row, "parentIds")),
        parentRoles: splitList(cell(row, "parentRoles")),
        marriageId: cell(row, "marriageId"),
      });
      continue;
    }
    if (type === "link") {
      const personId = cell(row, "id");
      const link = {
        type: cell(row, "linkType"),
        label: cell(row, "linkLabel"),
        url: cell(row, "linkUrl"),
      };
      if (!linksByPerson.has(personId)) linksByPerson.set(personId, []);
      linksByPerson.get(personId).push(link);
      continue;
    }
    throw new Error(`Unknown CSV recordType "${type}". Use person, marriage, child, or link.`);
  }

  for (const person of people) {
    person.links = linksByPerson.get(person.id) || [];
    linksByPerson.delete(person.id);
  }
  for (const [personId, links] of linksByPerson) {
    const existing = people.find((person) => person.id === personId);
    if (existing) existing.links.push(...links);
  }

  return normalize({ version: 1, people, marriages, childLinks });
}
