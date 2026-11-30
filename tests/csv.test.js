import assert from "node:assert/strict";
import test from "node:test";
import { parseCsv } from "../js/parse-csv.js";

const COLUMNS = ["recordType", "id", "firstName", "lastName", "sex", "birthDate", "deathDate", "confirmed", "notes", "spouses", "startDate", "endDate", "status", "childId", "parentIds", "parentRoles", "marriageId", "linkType", "linkLabel", "linkUrl", "displayName", "birthSurname"];

function csvEscape(value) {
  const text = value == null ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRow(fields) {
  return COLUMNS.map((column) => csvEscape(fields[column] || "")).join(",");
}

const CSV = [
  COLUMNS.join(","),
  csvRow({ recordType: "person", id: "p1", firstName: "Sample", lastName: "Person", sex: "female", birthDate: "1920-01-02", confirmed: "true", notes: "Note, with comma", displayName: "Sample Person", birthSurname: "Placeholder" }),
  csvRow({ recordType: "person", id: "p2", firstName: "Example", lastName: "Spouse", sex: "male", birthDate: "1918" }),
  csvRow({ recordType: "marriage", id: "m1", spouses: "p1|p2", startDate: "1940-05-06", endDate: "1960-01-01", status: "divorced" }),
  csvRow({ recordType: "child", childId: "c1", parentIds: "p1|p2", parentRoles: "mother|father", marriageId: "m1" }),
  csvRow({ recordType: "person", id: "c1", firstName: "Sample", lastName: "Child", sex: "unknown", birthDate: "1942-03-04", confirmed: "false" }),
  csvRow({ recordType: "link", id: "p1", linkType: "obituary", linkLabel: "Obituary", linkUrl: "https://example.com/obit" }),
  csvRow({ recordType: "link", id: "p1", linkType: "linkedin", linkLabel: "LinkedIn", linkUrl: "https://example.com/in" }),
].join("\n");

test("parses people, marriages, children, and links", () => {
  const doc = parseCsv(CSV);
  assert.equal(doc.people.length, 3);
  const person = doc.people.find((item) => item.id === "p1");
  assert.equal(person.firstName, "Sample");
  assert.equal(person.notes, "Note, with comma");
  assert.equal(person.birthSurname, "Placeholder");
  assert.equal(person.links.length, 2);
  assert.equal(person.links[0].type, "obituary");
  assert.equal(person.links[0].url, "https://example.com/obit");
  assert.equal(doc.marriages.length, 1);
  assert.deepEqual(doc.marriages[0].spouses, ["p1", "p2"]);
  assert.equal(doc.marriages[0].status, "divorced");
  assert.equal(doc.marriages[0].endDate, "1960-01-01");
  const child = doc.childLinks.find((link) => link.childId === "c1");
  assert.deepEqual(child.parentIds, ["p1", "p2"]);
  assert.deepEqual(child.parentRoles, ["mother", "father"]);
  assert.equal(child.marriageId, "m1");
  assert.equal(doc.people.find((item) => item.id === "c1").confirmed, false);
});

test("rejects a CSV without recordType", () => {
  assert.throws(() => parseCsv("name,birth\nSample,1900\n"), /recordType/);
});

test("handles quotes, blank lines, and a BOM", () => {
  const doc = parseCsv(`\uFEFFrecordType,id,firstName,linkType,linkLabel,linkUrl\n\nperson,p9,Sample\nlink,p9,,,,"https://example.com/a,b"\n`);
  assert.equal(doc.people[0].id, "p9");
  assert.equal(doc.people[0].links[0].url, "https://example.com/a,b");
});
