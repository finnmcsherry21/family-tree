import assert from "node:assert/strict";
import test from "node:test";
import { parseEchoDate, parseFamilyEchoHtml } from "../js/parse-familyecho.js";

test("parses Family Echo packed dates without inventing a day", () => {
  assert.deepEqual(parseEchoDate("19200315"), { date: "1920-03-15", qualifier: "" });
  assert.deepEqual(parseEchoDate("19200000"), { date: "1920", qualifier: "" });
  assert.equal(parseEchoDate("19200300~").qualifier, "approximate");
  assert.equal(parseEchoDate("").date, "");
});

const HTML = `
<INPUT TYPE="hidden" ID="newscript" VALUE="
# Start of FamilyScript...
iAAA	^START	gm	sBBB	pSample Father	e sample@example.com	w https://www.linkedin.com/in/sample
iBBB	^START	gf	sAAA	pSample Mother (Placeholder)
iSTART	mBBB	fAAA	pSample Child
iCCC	^BBB	p___ Unknown
iDDD	mBBB	fAAA	p
pCCC BBB	e1
# ...end of FamilyScript
">
<INPUT TYPE="hidden" ID="gedcom" VALUE="
0 HEAD
1 FILE My Family
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Sample Father
1 SEX M
1 FAMS @F1@
0 @I2@ INDI
1 NAME Sample Mother (Placeholder)
1 SEX F
1 FAMS @F1@
1 FAMS @F2@
0 @I3@ INDI
1 NAME Sample Child
1 FAMC @F1@
0 @I4@ INDI
1 NAME ___ Unknown
1 FAMS @F2@
0 @I5@ INDI
1 NAME
1 FAMC @F1@
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 CHIL @I5@
1 _CURRENT Y
1 _PRIMARY Y
0 @F2@ FAM
1 HUSB @I4@
1 WIFE @I2@
1 _CURRENT N
1 _PRIMARY N
0 TRLR
">
<INPUT TYPE="hidden" ID="csv" VALUE="
ID,Full name,Ex-partner IDs
AAA,Sample Father,
BBB,Sample Mother (Placeholder),CCC
CCC,___ Unknown,BBB
START,Sample Child,
DDD,,
">
`;

test("converts a Family Echo HTML export", () => {
  const { doc, report } = parseFamilyEchoHtml(HTML);
  assert.equal(doc.people.length, 5);
  const father = doc.people.find((person) => person.id === "fe-AAA");
  const mother = doc.people.find((person) => person.id === "fe-BBB");
  const child = doc.people.find((person) => person.id === "fe-START");
  const unknown = doc.people.find((person) => person.id === "fe-CCC");
  const blank = doc.people.find((person) => person.id === "fe-DDD");
  assert.equal(father.firstName, "Sample");
  assert.equal(father.lastName, "Father");
  assert.equal(father.sex, "male");
  assert.equal(father.confirmed, true);
  assert.ok(father.links.some((link) => link.type === "linkedin"));
  assert.ok(father.links.some((link) => link.url === "mailto:sample@example.com"));
  assert.equal(mother.birthSurname, "Placeholder");
  assert.equal(mother.lastName, "Mother");
  assert.equal(child.confirmed, true);
  assert.equal(doc.focusId, "fe-START");
  assert.equal(unknown.confirmed, false);
  assert.equal(unknown.firstName, "___");
  assert.equal(blank.confirmed, false);
  assert.equal(blank.displayName, "");
  const current = doc.marriages.find((marriage) => marriage.status === "partnered");
  const former = doc.marriages.find((marriage) => marriage.status === "ex-partner");
  assert.ok(current.spouses.includes("fe-AAA"));
  assert.ok(current.spouses.includes("fe-BBB"));
  assert.ok(former.spouses.includes("fe-CCC"));
  assert.ok(former.spouses.includes("fe-BBB"));
  const childLink = doc.childLinks.find((link) => link.childId === "fe-START");
  assert.deepEqual(childLink.parentIds, ["fe-BBB", "fe-AAA"]);
  assert.deepEqual(childLink.parentRoles, ["mother", "father"]);
  assert.equal(childLink.marriageId, current.id);
  assert.equal(report.unconfirmed, 2);
  assert.ok(report.unmapped.some((line) => /birth dates/i.test(line)));
});
