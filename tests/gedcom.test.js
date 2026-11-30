import assert from "node:assert/strict";
import test from "node:test";
import { parseGedcom, parseGedcomDate } from "../js/parse-gedcom.js";

const GEDCOM = `0 HEAD
1 FILE Sample Family
1 GEDC
2 VERS 5.5
0 @I1@ INDI
1 NAME Sample /Person/
2 GIVN Sample
2 SURN Person
1 SEX M
1 BIRT
2 DATE 15 JAN 1920
2 PLAC Exampletown
1 DEAT
2 DATE ABT 1990
1 FAMS @F1@
1 OBJE
2 FILE https://www.findagrave.com/memorial/1
2 TITL Example grave
1 NOTE Obituary: https://example.com/obit
1 EMAIL sample@example.com
0 @I2@ INDI
1 NAME Example /Spouse/
1 SEX F
1 BIRT
2 DATE MAR 1922
1 FAMS @F1@
0 @I3@ INDI
1 NAME Sample /Child/
1 FAMC @F1@
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 MARR
2 DATE 1942
1 DIV
2 DATE JUN 1960
0 TRLR
`;

test("parses GEDCOM dates", () => {
  assert.equal(parseGedcomDate("15 JAN 1920"), "1920-01-15");
  assert.equal(parseGedcomDate("ABT 1990"), "1990");
  assert.equal(parseGedcomDate("MAR 1922"), "1922-03");
  assert.equal(parseGedcomDate("BET 1900 AND 1901"), "1900");
});

test("parses people, family links, and record URLs", () => {
  const doc = parseGedcom(GEDCOM);
  assert.equal(doc.title, "Sample Family");
  assert.equal(doc.people.length, 3);
  const person = doc.people.find((item) => item.id === "I1");
  assert.equal(person.firstName, "Sample");
  assert.equal(person.lastName, "Person");
  assert.equal(person.sex, "male");
  assert.equal(person.birthDate, "1920-01-15");
  assert.equal(person.deathDate, "1990");
  assert.match(person.notes, /Exampletown/);
  assert.ok(person.links.some((link) => link.type === "findagrave"));
  assert.ok(person.links.some((link) => link.type === "obituary" && link.url === "https://example.com/obit"));
  assert.ok(person.links.some((link) => link.url === "mailto:sample@example.com"));
  assert.equal(doc.marriages.length, 1);
  assert.equal(doc.marriages[0].status, "divorced");
  assert.equal(doc.marriages[0].startDate, "1942");
  assert.equal(doc.marriages[0].endDate, "1960-06");
  assert.deepEqual(doc.marriages[0].spouses, ["I1", "I2"]);
  const child = doc.childLinks.find((link) => link.childId === "I3");
  assert.deepEqual(child.parentIds, ["I2", "I1"]);
  assert.deepEqual(child.parentRoles, ["mother", "father"]);
  assert.equal(child.marriageId, "F1");
});

test("keeps a partnered couple when Family Echo marks _CURRENT", () => {
  const doc = parseGedcom(`0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Ada Sample
0 @I2@ INDI
1 NAME Ben Sample
0 @F1@ FAM
1 HUSB @I2@
1 WIFE @I1@
1 _CURRENT Y
0 TRLR
`);
  assert.equal(doc.marriages[0].status, "partnered");
  assert.equal(doc.people.length, 2);
});
