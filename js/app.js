import { sample } from "../data/sample.js";
import { layoutTree, LAYOUT } from "./layout.js";
import { relationTo } from "./relation.js";
import { ancestryBreakdown, colorForOrigin } from "./ancestry.js";
import { bloodRelativeIds, findOldestAncestor } from "./model.js";
import { createBirthplaceMap } from "./map.js";
import { connectorPaths } from "./geometry.js";
import {
  applyPersonDraft,
  childLinkOf,
  childrenOf,
  siblingsOf,
  deletePerson,
  formatDate,
  isEndedStatus,
  lifespan,
  marriagesOf,
  mergeDocuments,
  newId,
  normalize,
  personLabel,
  MARRIAGE_STATUSES,
  LINK_TYPES,
  labelForType,
} from "./model.js";
import { parseCsv } from "./parse-csv.js";
import { parseGedcom } from "./parse-gedcom.js";
import { parseFamilyEchoHtml } from "./parse-familyecho.js";

const STORAGE_KEY = "kindred.v1";
const SHOW_KEY = "kindred.showUnconfirmed";

const state = {
  doc: null,
  origin: "sample",
  dirty: false,
  selectedId: null,
  showUnconfirmed: localStorage.getItem(SHOW_KEY) === "1",
  bloodOnly: false,
  layout: null,
  view: { tx: 40, ty: 40, scale: 1 },
  fitted: false,
};

const viewport = document.querySelector("#viewport");
const world = document.querySelector("#world");
const panel = document.querySelector("#panel");
const searchInput = document.querySelector("#search");
const searchResults = document.querySelector("#search-results");
const showUnconfirmed = document.querySelector("#show-unconfirmed");
const editor = document.querySelector("#editor");
const importer = document.querySelector("#importer");

let draft = null;
let pendingImport = null;
let birthMap = null;
let searchIndex = -1;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "html") node.innerHTML = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

function personById(id) {
  return state.doc.people.find((person) => person.id === id) || null;
}

function statusLabel(status) {
  const labels = {
    married: "Married",
    partnered: "Partner",
    divorced: "Divorced",
    separated: "Separated",
    widowed: "Widowed",
    annulled: "Annulled",
    "ex-partner": "Ex-partner",
    unknown: "Partnership",
  };
  return labels[status] || status || "Partnership";
}

function visiblePeople() {
  return state.doc.people.filter((person) => state.showUnconfirmed || person.confirmed !== false);
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ origin: state.origin, doc: state.doc }));
  state.dirty = true;
  renderStatus();
}

function renderStatus() {
  const people = state.doc.people;
  const hidden = people.filter((person) => person.confirmed === false).length;
  const shown = state.showUnconfirmed ? people.length : people.length - hidden;
  const where = state.dirty ? "Edited copy saved in this browser." : (
    state.origin === "sample" ? "Showing the fictional sample." : "Loaded from the family file. Edits stay in this browser until you export."
  );
  const hiddenText = hidden ? ` ${hidden} unconfirmed ${state.showUnconfirmed ? "shown" : "hidden"}.` : "";
  const bloodText = state.bloodOnly && state.layout ? ` Showing ${state.layout.cards.length} blood relatives.` : "";
  document.querySelector("#status-line").textContent = `${shown} people.${hiddenText}${bloodText} ${where}`;
  document.querySelector("#subtitle").textContent = state.doc.title || "Family tree";
  const banner = document.querySelector("#banner");
  if (state.origin === "sample") {
    banner.hidden = false;
    banner.textContent = "Example data only. Every person in this tree is fictional. Import your own file when you are ready.";
  } else {
    banner.hidden = true;
    banner.textContent = "";
  }
}

function layoutSource() {
  if (!state.bloodOnly) return state.doc;
  const blood = bloodRelativeIds(state.doc, state.doc.focusId || "fe-START");
  const visible = new Set(state.doc.people.filter((person) => blood.has(person.id) && (state.showUnconfirmed || person.confirmed !== false)).map((person) => person.id));
  return {
    ...state.doc,
    people: state.doc.people.filter((person) => visible.has(person.id)),
    marriages: state.doc.marriages.filter((marriage) => marriage.spouses.every((id) => visible.has(id))),
    childLinks: state.doc.childLinks
      .filter((link) => visible.has(link.childId))
      .map((link) => ({ ...link, parentIds: (link.parentIds || []).filter((id) => visible.has(id)) }))
      .filter((link) => link.parentIds.length),
  };
}

function renderTree(refit) {
  state.layout = layoutTree(layoutSource(), { includeUnconfirmed: state.bloodOnly ? true : state.showUnconfirmed });
  world.replaceChildren();
  world.style.width = `${state.layout.width}px`;
  world.style.height = `${state.layout.height}px`;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("id", "edges");
  svg.setAttribute("width", state.layout.width);
  svg.setAttribute("height", state.layout.height);
  for (const path of connectorPaths(state.layout.lines)) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", "path");
    node.setAttribute("d", path.d);
    node.setAttribute("fill", "none");
    node.setAttribute("stroke", path.dashed ? "#b08968" : "#8b9bb0");
    node.setAttribute("stroke-width", path.kind === "union" ? "1.75" : "1.35");
    node.setAttribute("stroke-linecap", "round");
    node.setAttribute("stroke-linejoin", "round");
    if (path.dashed) node.setAttribute("stroke-dasharray", "5 5");
    svg.append(node);
  }
  world.append(svg);
  const byId = new Map(state.doc.people.map((person) => [person.id, person]));
  for (const card of state.layout.cards) {
    const person = byId.get(card.id);
    if (!person) continue;
    const button = el("button", {
      type: "button",
      class: `card${person.id === state.selectedId ? " selected" : ""}`,
      style: `left:${card.x}px;top:${card.y}px`,
      title: [person.firstName, person.lastName].filter(Boolean).join(" ") || "Unnamed",
    });
    button.style.width = `${LAYOUT.cardW}px`;
    button.style.height = `${LAYOUT.cardH}px`;
    button.dataset.id = person.id;
    button.append(
      el("span", { class: "given", text: person.firstName || "Unnamed" }),
      el("span", { class: "surname", text: person.lastName || "" }),
    );
    let pointerStart = null;
    button.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
    });
    button.addEventListener("pointermove", (event) => event.stopPropagation());
    button.addEventListener("pointerup", (event) => {
      event.stopPropagation();
      if (!pointerStart || pointerStart.id !== event.pointerId) return;
      const dx = event.clientX - pointerStart.x;
      const dy = event.clientY - pointerStart.y;
      pointerStart = null;
      if (dx * dx + dy * dy <= 64) selectPerson(person.id);
    });
    button.addEventListener("click", (event) => event.preventDefault());
    world.append(button);
  }
  if (!state.layout.cards.length) {
    world.append(el("p", { class: "meta", text: "No one to show yet. Add a person, or turn on unconfirmed records.", style: "position:absolute;left:48px;top:48px" }));
  }
  if (refit || !state.fitted) {
    frameInitial();
    state.fitted = true;
  }
  applyView();
  renderStatus();
  if (birthMap && !document.querySelector("#map-view").hidden) birthMap.refresh();
}

function applyView() {
  world.style.transform = `translate(${state.view.tx}px, ${state.view.ty}px) scale(${state.view.scale})`;
  document.querySelector("#zoom-label").textContent = `${Math.round(state.view.scale * 100)}%`;
}

function frameInitial() {
  const vw = viewport.clientWidth || 800;
  const vh = viewport.clientHeight || 600;
  const fitScale = Math.min((vw - 64) / state.layout.width, (vh - 64) / state.layout.height);
  const focus = state.doc.focusId && state.layout.cards.find((card) => card.id === state.doc.focusId);
  if (focus && fitScale < 0.55) {
    state.view.scale = 0.9;
    centerOn(focus.id);
    return;
  }
  fit();
}

function fit() {
  const vw = viewport.clientWidth || 800;
  const vh = viewport.clientHeight || 600;
  const scale = Math.min((vw - 64) / state.layout.width, (vh - 64) / state.layout.height, 1.2);
  state.view.scale = Math.max(scale, 0.03);
  state.view.tx = (vw - state.layout.width * state.view.scale) / 2;
  state.view.ty = Math.max(24, (vh - state.layout.height * state.view.scale) / 2);
  applyView();
}

function centerOn(id, { zoom = false, animate = false } = {}) {
  const card = state.layout.cards.find((item) => item.id === id);
  if (!card) return;
  if (zoom && state.view.scale < 0.85) state.view.scale = 0.95;
  // Center in the part of the canvas the side panel (or bottom sheet) does not cover.
  const rect = viewport.getBoundingClientRect();
  let width = viewport.clientWidth;
  let height = viewport.clientHeight;
  if (!panel.hidden) {
    const box = panel.getBoundingClientRect();
    if (box.left > rect.left + width / 3) width = Math.max(240, box.left - rect.left - 16);
    else if (box.top > rect.top + height / 3) height = Math.max(200, box.top - rect.top - 16);
  }
  state.view.tx = width / 2 - (card.x + LAYOUT.cardW / 2) * state.view.scale;
  state.view.ty = height / 2 - (card.y + LAYOUT.cardH / 2) * state.view.scale;
  if (animate) {
    world.classList.add("gliding");
    clearTimeout(centerOn.timer);
    centerOn.timer = setTimeout(() => world.classList.remove("gliding"), 450);
  }
  applyView();
}

function flashCard(id) {
  const card = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  if (!card) return;
  card.classList.remove("found");
  void card.offsetWidth;
  card.classList.add("found");
  setTimeout(() => card.classList.remove("found"), 1800);
}

function zoomAt(nextScale, clientX, clientY) {
  const scale = Math.min(2.4, Math.max(0.03, nextScale));
  const rect = viewport.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  const k = scale / state.view.scale;
  state.view.tx = mx - k * (mx - state.view.tx);
  state.view.ty = my - k * (my - state.view.ty);
  state.view.scale = scale;
  applyView();
}

function selectPerson(id, { pan = true, fromSearch = false, zoom = false } = {}) {
  const person = personById(id);
  if (!person) return;
  if (state.bloodOnly && !bloodRelativeIds(state.doc, state.doc.focusId || "fe-START").has(id)) {
    state.bloodOnly = false;
    syncBloodButton();
    renderTree(false);
  }
  if (person.confirmed === false && !state.showUnconfirmed) {
    state.showUnconfirmed = true;
    showUnconfirmed.checked = true;
    localStorage.setItem(SHOW_KEY, "1");
    renderTree(false);
  }
  state.selectedId = id;
  document.querySelectorAll(".card").forEach((card) => {
    card.classList.toggle("selected", card.dataset.id === id);
  });
  renderPanel();
  if (pan) centerOn(id, { zoom: fromSearch || zoom, animate: fromSearch || zoom });
  if (fromSearch) {
    flashCard(id);
    searchInput.value = "";
    searchInput.blur();
  }
  closeSearch();
}

// One relative in the panel: name (with years underneath) on the left, relationship on the right.
function personRow(person, id, role, extra = "") {
  const years = person ? lifespan(person) : "";
  const sub = [years, extra].filter(Boolean).join(" · ");
  return el("button", { type: "button", class: "person-link", onclick: () => selectPerson(id) }, [
    el("span", { class: "row-main" }, [
      el("span", { class: "row-name", text: personLabel(person) }),
      sub ? el("span", { class: "row-sub", text: sub }) : null,
    ]),
    role ? el("span", { class: "role", text: role }) : null,
  ]);
}

function renderPanel() {
  const person = personById(state.selectedId);
  if (!person) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }
  panel.hidden = false;
  const link = childLinkOf(state.doc, person.id);
  const parentButtons = (link?.parentIds || []).map((id, index) => {
    const parent = personById(id);
    const role = link.parentRoles[index] || "parent";
    return personRow(parent, id, role);
  });
  const marriageBlocks = marriagesOf(state.doc, person.id).map((marriage) => {
    const spouse = personById(marriage.spouses.find((id) => id !== person.id));
    const dates = [marriage.startDate, marriage.endDate].filter(Boolean).map(formatDate).join(" – ");
    return personRow(spouse, spouse?.id, statusLabel(marriage.status), dates);
  });
  const fullName = personLabel(person);
  const born = person.birthDate ? `Born ${formatDate(person.birthDate)}` : "";
  const died = person.deathDate ? `Died ${formatDate(person.deathDate)}` : "";
  const { places, notes } = splitDetails(person.notes);
  const siblingButtons = siblingsOf(state.doc, person.id)
    .map((row) => ({ row, person: personById(row.id) }))
    .filter((item) => item.person)
    .sort((a, b) => (a.row.kind === b.row.kind ? personLabel(a.person).localeCompare(personLabel(b.person)) : a.row.kind === "full" ? -1 : 1))
    .map((item) => personRow(item.person, item.row.id, item.row.kind === "half" ? "Half-sibling" : ""));
  const childButtons = childrenOf(state.doc, person.id).map((child) => {
    const kid = personById(child.childId);
    const role = kid?.sex === "male" ? "son" : kid?.sex === "female" ? "daughter" : "child";
    return personRow(kid, child.childId, role);
  });
  panel.replaceChildren(
    el("div", { class: "panel-head" }, [
      el("div", {}, [
        el("h2", { id: "panel-name", text: fullName }),
        el("p", { class: "relation", text: `Relation to me: ${relationTo(state.doc, person.id)}` }),
        person.confirmed === false ? el("span", { class: "tag", text: "Unconfirmed" }) : null,
      ]),
      el("button", { type: "button", class: "icon", "aria-label": "Close", onclick: closePanel, text: "×" }),
    ]),
    el("div", { class: "panel-body" }, [
      person.birthSurname ? el("p", { class: "meta", text: `Maiden name: ${person.birthSurname}` }) : null,
      born || died ? el("p", { class: "meta", text: [born, died].filter(Boolean).join(" · ") }) : null,
      person.birthplace ? el("p", { class: "meta", text: birthplaceLine(person) }) : null,
      ancestrySection(person.id),
      places.length ? el("section", { class: "section" }, [
        el("h3", { text: "Places" }),
        ...places.map((place) => el("p", { text: place })),
      ]) : null,
      notes ? el("section", { class: "section" }, [
        el("h3", { text: "Notes" }),
        el("p", { text: notes }),
      ]) : null,
      el("section", { class: "section" }, [el("h3", { text: "Parents" }), ...(parentButtons.length ? parentButtons : [el("p", { class: "quiet", text: "No parents recorded." })])]),
      el("section", { class: "section" }, [el("h3", { text: "Siblings" }), ...(siblingButtons.length ? siblingButtons : [el("p", { class: "quiet", text: "No siblings recorded." })])]),
      el("section", { class: "section" }, [el("h3", { text: "Partnerships" }), ...(marriageBlocks.length ? marriageBlocks : [el("p", { class: "quiet", text: "No partnerships recorded." })])]),
      childButtons.length ? el("section", { class: "section" }, [
        el("h3", { text: "Children" }),
        ...childButtons,
      ]) : null,
      person.links.length ? el("section", { class: "section" }, [
        el("h3", { text: "Record links" }),
        ...person.links.map((linkItem) => el("a", {
          class: "link-row",
          href: linkItem.url,
          target: "_blank",
          rel: "noreferrer",
        }, [
          el("span", { class: "row-main" }, [el("span", { class: "row-name", text: linkItem.label || labelForType(linkItem.type) })]),
          (linkItem.label || "").toLowerCase() === labelForType(linkItem.type).toLowerCase() ? null : el("span", { class: "role", text: labelForType(linkItem.type) }),
        ])),
      ]) : null,
      el("div", { class: "panel-actions" }, [
        el("button", { type: "button", class: "primary", onclick: () => openEditor(person.id), text: "Edit" }),
        el("button", { type: "button", class: "danger", onclick: () => removePerson(person.id), text: "Delete" }),
      ]),
    ]),
  );
}

function formatPercent(value) {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

function ancestrySection(personId) {
  const breakdown = ancestryBreakdown(state.doc, personId);
  const slices = breakdown.slices;
  if (!slices.length) {
    return el("section", { class: "section ancestry" }, [
      el("h3", { text: "Ancestry" }),
      el("p", { class: "quiet", text: "No documented origins in this tree yet." }),
    ]);
  }
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "ancestry-chart");
  svg.setAttribute("viewBox", "0 0 120 120");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", slices.map((slice) => `${slice.label} ${formatPercent(slice.percent)}`).join(", "));
  let offset = 0;
  for (const slice of slices) {
    const gap = slices.length > 1 && slice.share > 0.012 ? 1.4 : 0;
    const length = Math.max(slice.share * circumference - gap, 0.6);
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("cx", "60");
    circle.setAttribute("cy", "60");
    circle.setAttribute("r", String(radius));
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke", colorForOrigin(slice.label));
    circle.setAttribute("stroke-width", "14");
    circle.setAttribute("stroke-linecap", "butt");
    circle.setAttribute("stroke-dasharray", `${length} ${circumference - length}`);
    circle.setAttribute("stroke-dashoffset", String(-offset));
    circle.setAttribute("transform", "rotate(-90 60 60)");
    svg.append(circle);
    offset += slice.share * circumference;
  }
  const legend = el("ul", { class: "ancestry-legend" }, slices.map((slice) => el("li", {}, [
    el("i", { style: `background:${colorForOrigin(slice.label)}` }),
    el("span", { text: slice.label }),
    el("b", { text: formatPercent(slice.percent) }),
  ])));
  const coverage = Math.round(breakdown.documentedShare * 1000) / 10;
  return el("section", { class: "section ancestry" }, [
    el("h3", { text: "Ancestry" }),
    el("div", { class: "ancestry-row" }, [svg, legend]),
    el("p", { class: "ancestry-note", text: `Based on ${formatPercent(coverage)} of documented ancestral lines in this tree.` }),
  ]);
}

function splitDetails(notes) {
  const text = String(notes || "").trim();
  if (!text) return { places: [], notes: "" };
  const places = [];
  let rest = text;
  const bornIn = text.match(/born in ([^.]+)\.?/i);
  if (bornIn) {
    places.push(bornIn[1].trim());
    rest = rest.replace(bornIn[0], "").trim();
  }
  const ofPlace = text.match(/^of ([A-Z][^.]{1,80})\.?/i);
  if (ofPlace && !/\b(son|daughter|father|mother|brother|sister|child|parent)\b/i.test(ofPlace[1])) {
    places.push(ofPlace[1].trim());
    rest = rest.replace(ofPlace[0], "").replace(/^,\s*/, "").trim();
  }
  return { places, notes: rest.replace(/\s{2,}/g, " ").replace(/\s+\./g, ".").trim() };
}

function closePanel() {
  state.selectedId = null;
  panel.hidden = true;
  document.querySelectorAll(".card.selected").forEach((card) => card.classList.remove("selected"));
}

function removePerson(id) {
  const person = personById(id);
  if (!person) return;
  if (!window.confirm(`Delete ${personLabel(person)} from this tree?`)) return;
  state.doc = deletePerson(state.doc, id);
  state.selectedId = null;
  panel.hidden = true;
  persist();
  renderTree(false);
}

function sortedPeople(excludeId) {
  return [...state.doc.people]
    .filter((person) => person.id !== excludeId)
    .sort((a, b) => personLabel(a).localeCompare(personLabel(b)));
}

function fillSelect(select, selected, excludeId) {
  select.append(el("option", { value: "", text: "—" }));
  for (const person of sortedPeople(excludeId)) {
    const option = el("option", { value: person.id, text: personLabel(person) });
    if (person.id === selected) option.selected = true;
    select.append(option);
  }
}

function openEditor(personId) {
  const existing = personId ? personById(personId) : null;
  const person = existing ? structuredClone(existing) : {
    id: newId("p"),
    firstName: "",
    lastName: "",
    displayName: "",
    birthSurname: "",
    sex: "unknown",
    birthDate: "",
    deathDate: "",
    confirmed: true,
    notes: "",
    links: [],
  };
  const parentLink = existing ? childLinkOf(state.doc, existing.id) : null;
  const parents = { mother: "", father: "" };
  const extras = [];
  (parentLink?.parentIds || []).forEach((id, index) => {
    const role = parentLink.parentRoles[index];
    if (role === "mother" && !parents.mother) parents.mother = id;
    else if (role === "father" && !parents.father) parents.father = id;
    else extras.push(id);
  });
  if (!parents.mother && extras.length) parents.mother = extras.shift();
  if (!parents.father && extras.length) parents.father = extras.shift();
  draft = {
    isNew: !existing,
    person,
    parents,
    marriages: (existing ? marriagesOf(state.doc, existing.id) : []).map((marriage) => ({
      id: marriage.id,
      spouseId: marriage.spouses.find((id) => id !== existing.id) || "",
      startDate: marriage.startDate,
      endDate: marriage.endDate,
      status: marriage.status,
    })),
    children: (existing ? childrenOf(state.doc, existing.id) : []).map((child) => ({
      childId: child.childId,
      marriageId: child.marriageId || "",
    })),
  };
  renderEditor();
  editor.showModal();
}

function renderEditor() {
  document.querySelector("#editor-title").textContent = draft.isNew ? "Add person" : `Edit ${personLabel(draft.person)}`;
  document.querySelector("#editor-delete").hidden = draft.isNew;
  const body = document.querySelector("#editor-body");
  const person = draft.person;
  const field = (name, label, value, type = "text") => {
    const input = el("input", { type, name, value: value || "" });
    input.addEventListener("input", () => { person[name] = input.value; });
    return el("label", { text: label }, [input]);
  };
  const sex = el("select", { name: "sex" }, ["unknown", "female", "male"].map((value) => {
    const option = el("option", { value, text: value });
    if (person.sex === value) option.selected = true;
    return option;
  }));
  sex.addEventListener("change", () => { person.sex = sex.value; });
  const confirmed = el("input", { type: "checkbox" });
  confirmed.checked = person.confirmed !== false;
  confirmed.addEventListener("change", () => { person.confirmed = confirmed.checked; });
  const notes = el("textarea", { name: "notes" });
  notes.value = person.notes || "";
  notes.addEventListener("input", () => { person.notes = notes.value; });

  const mother = el("select");
  const father = el("select");
  fillSelect(mother, draft.parents.mother, person.id);
  fillSelect(father, draft.parents.father, person.id);
  mother.addEventListener("change", () => { draft.parents.mother = mother.value; });
  father.addEventListener("change", () => { draft.parents.father = father.value; });

  const marriageHost = el("div");
  const childHost = el("div");
  const linkHost = el("div");

  const paintMarriages = () => {
    marriageHost.replaceChildren();
    draft.marriages.forEach((row, index) => {
      const spouse = el("select");
      fillSelect(spouse, row.spouseId, person.id);
      spouse.addEventListener("change", () => { row.spouseId = spouse.value; paintChildren(); });
      const status = el("select");
      for (const value of MARRIAGE_STATUSES) {
        const option = el("option", { value, text: statusLabel(value) });
        if (row.status === value) option.selected = true;
        status.append(option);
      }
      status.addEventListener("change", () => { row.status = status.value; });
      const start = el("input", { type: "text", value: row.startDate || "", placeholder: "Start" });
      const end = el("input", { type: "text", value: row.endDate || "", placeholder: "End" });
      start.addEventListener("input", () => { row.startDate = start.value; });
      end.addEventListener("input", () => { row.endDate = end.value; });
      marriageHost.append(el("div", { class: "repeat" }, [
        spouse, status, start, end,
        el("button", { type: "button", text: "Remove", onclick: () => { draft.marriages.splice(index, 1); paintMarriages(); paintChildren(); } }),
      ]));
    });
  };
  const paintChildren = () => {
    childHost.replaceChildren();
    draft.children.forEach((row, index) => {
      const child = el("select");
      fillSelect(child, row.childId, person.id);
      child.addEventListener("change", () => { row.childId = child.value; });
      const marriage = el("select");
      marriage.append(el("option", { value: "", text: "No specific partnership" }));
      draft.marriages.forEach((item) => {
        const spouse = personById(item.spouseId);
        const option = el("option", { value: item.id, text: spouse ? personLabel(spouse) : "Partnership" });
        if (row.marriageId === item.id) option.selected = true;
        marriage.append(option);
      });
      marriage.addEventListener("change", () => { row.marriageId = marriage.value; });
      childHost.append(el("div", { class: "repeat kids" }, [
        child, marriage,
        el("button", { type: "button", text: "Remove", onclick: () => { draft.children.splice(index, 1); paintChildren(); } }),
      ]));
    });
  };
  const paintLinks = () => {
    linkHost.replaceChildren();
    person.links.forEach((row, index) => {
      const type = el("select");
      for (const value of LINK_TYPES) {
        const option = el("option", { value, text: labelForType(value) });
        if (row.type === value) option.selected = true;
        type.append(option);
      }
      type.addEventListener("change", () => { row.type = type.value; if (!row.label) row.label = labelForType(type.value); });
      const label = el("input", { type: "text", value: row.label || "", placeholder: "Label" });
      const url = el("input", { type: "url", value: row.url || "", placeholder: "https://" });
      label.addEventListener("input", () => { row.label = label.value; });
      url.addEventListener("input", () => { row.url = url.value; });
      linkHost.append(el("div", { class: "repeat links" }, [
        type, label, url,
        el("button", { type: "button", text: "Remove", onclick: () => { person.links.splice(index, 1); paintLinks(); } }),
      ]));
    });
  };
  paintMarriages();
  paintChildren();
  paintLinks();

  const displayName = el("input", { type: "text", value: person.displayName || "" });
  displayName.addEventListener("input", () => { person.displayName = displayName.value; });
  body.replaceChildren(
    el("div", { class: "grid" }, [
      field("firstName", "First name", person.firstName),
      field("lastName", "Last name", person.lastName),
      el("label", { text: "Sex" }, [sex]),
      field("birthSurname", "Birth surname", person.birthSurname),
      field("birthDate", "Date of birth", person.birthDate),
      field("deathDate", "Date of death", person.deathDate),
      el("label", { class: "span-2", text: "Display name, if it differs from first and last" }, [displayName]),
    ]),
    el("label", { class: "stack", text: "Notes" }, [notes]),
    el("label", { class: "check", style: "margin:12px 0" }, [confirmed, el("span", { text: "Confirmed member of the family" })]),
    el("section", { class: "section" }, [
      el("h3", { text: "Parents" }),
      el("div", { class: "grid" }, [el("label", { text: "Mother" }, [mother]), el("label", { text: "Father" }, [father])]),
    ]),
    el("section", { class: "section" }, [
      el("h3", { text: "Partnerships" }),
      marriageHost,
      el("button", { type: "button", text: "Add partnership", onclick: () => {
        draft.marriages.push({ id: newId("m"), spouseId: "", startDate: "", endDate: "", status: "married" });
        paintMarriages();
        paintChildren();
      } }),
    ]),
    el("section", { class: "section" }, [
      el("h3", { text: "Children" }),
      childHost,
      el("button", { type: "button", text: "Add child", onclick: () => {
        draft.children.push({ childId: "", marriageId: "" });
        paintChildren();
      } }),
    ]),
    el("section", { class: "section" }, [
      el("h3", { text: "Record links" }),
      linkHost,
      el("button", { type: "button", text: "Add link", onclick: () => {
        person.links.push({ type: "other", label: "", url: "" });
        paintLinks();
      } }),
    ]),
  );
  const displayInput = body.querySelectorAll("input[type=text]")[4];
  if (displayInput && displayInput.parentElement?.textContent?.includes("Display name")) {
    displayInput.addEventListener("input", () => { person.displayName = displayInput.value; });
  }
}

function saveEditor(event) {
  event.preventDefault();
  const parents = [];
  if (draft.parents.mother) parents.push({ id: draft.parents.mother, role: "mother" });
  if (draft.parents.father && draft.parents.father !== draft.parents.mother) parents.push({ id: draft.parents.father, role: "father" });
  state.doc = applyPersonDraft(state.doc, {
    person: draft.person,
    parents,
    marriages: draft.marriages,
    children: draft.children,
  });
  state.selectedId = draft.person.id;
  if (state.origin === "sample") state.origin = "sample";
  persist();
  editor.close();
  renderTree(false);
  renderPanel();
}

function parseImportText(text, filename) {
  const trimmed = text.trim();
  const name = (filename || "").toLowerCase();
  if (name.endsWith(".html") || trimmed.includes("FamilyScript") || trimmed.includes('ID="newscript"') || trimmed.includes('ID="gedcom"')) {
    return parseFamilyEchoHtml(text).doc;
  }
  if (name.endsWith(".json") || trimmed.startsWith("{")) return normalize(JSON.parse(text));
  if (trimmed.startsWith("0 HEAD") || /\n0\s+@[^@]+@\s+INDI/.test(`\n${trimmed}`)) return parseGedcom(text);
  return parseCsv(text);
}

function describeDoc(doc) {
  const people = doc.people.length;
  const confirmed = doc.people.filter((person) => person.confirmed !== false).length;
  return `${people} people (${confirmed} confirmed, ${people - confirmed} unconfirmed), ${doc.marriages.length} partnerships, ${doc.childLinks.length} parent links.`;
}

function setImportPreview(text, ok) {
  document.querySelector("#import-preview").textContent = text;
  document.querySelector("#import-go").disabled = !ok;
}

function readImportFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      pendingImport = parseImportText(String(reader.result || ""), file.name);
      document.querySelector("#import-file-label").textContent = file.name;
      setImportPreview(describeDoc(pendingImport), true);
    } catch (error) {
      pendingImport = null;
      setImportPreview(error.message || "Could not read that file.", false);
    }
  };
  reader.readAsText(file);
}

function commitImport(event) {
  event.preventDefault();
  if (!pendingImport) return;
  const mode = new FormData(document.querySelector("#import-form")).get("import-mode");
  state.doc = mode === "replace" ? normalize(pendingImport) : mergeDocuments(state.doc, pendingImport);
  state.origin = "import";
  state.selectedId = null;
  panel.hidden = true;
  persist();
  importer.close();
  state.fitted = false;
  renderTree(true);
}

function exportJson() {
  const blob = new Blob([`${JSON.stringify(state.doc, null, 2)}\n`], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "family.json";
  link.click();
  URL.revokeObjectURL(link.href);
}

function nameText(person) {
  return [person.firstName, person.lastName, person.displayName, person.birthSurname].join(" ").toLowerCase();
}

function matchesQuery(person, query) {
  const words = nameText(person).split(/[\s"().,-]+/).filter(Boolean);
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((part) => words.some((word) => word.startsWith(part)));
}

function searchRank(person, query) {
  const q = query.toLowerCase();
  const full = `${person.firstName} ${person.lastName}`.toLowerCase();
  if (full === q) return 0;
  if (full.startsWith(q)) return 1;
  if (String(person.firstName).toLowerCase().startsWith(q.split(/\s+/)[0])) return 2;
  return 3;
}

function renderSearch() {
  const query = searchInput.value.trim();
  if (!query) {
    closeSearch();
    return;
  }
  const found = state.doc.people
    .filter((person) => matchesQuery(person, query))
    .sort((a, b) => searchRank(a, query) - searchRank(b, query) || personLabel(a).localeCompare(personLabel(b)))
    .slice(0, 12);
  searchIndex = 0;
  searchResults.hidden = false;
  searchResults.replaceChildren(...(found.length ? found.map((person, index) => el("button", {
    type: "button",
    "aria-selected": index === 0 ? "true" : "false",
    onclick: () => selectPerson(person.id, { fromSearch: true }),
  }, [
    document.createTextNode(personLabel(person)),
    el("small", { text: [lifespan(person), person.confirmed === false ? "Unconfirmed" : ""].filter(Boolean).join(" · ") }),
  ])) : [el("p", { class: "quiet", text: "No matches." })]));
}

function closeSearch() {
  searchResults.hidden = true;
  searchResults.replaceChildren();
  searchIndex = -1;
}

async function loadSeed() {
  if (location.protocol === "file:") {
    try {
      const mod = await import("../data/family.js");
      if (mod.family) return { doc: normalize(mod.family), origin: "family" };
    } catch {
      /* family.js is absent; fall through to the fictional sample */
    }
  } else {
    try {
      const response = await fetch("data/family.json", { cache: "no-store" });
      if (response.ok) return { doc: normalize(await response.json()), origin: "family" };
    } catch {
      /* missing file or offline */
    }
  }
  try {
    const response = await fetch("data/sample.json", { cache: "no-store" });
    if (response.ok) return { doc: normalize(await response.json()), origin: "sample" };
  } catch {
    /* file:// cannot fetch; the imported sample module is the fallback */
  }
  return { doc: normalize(sample), origin: "sample" };
}

function birthplaceLine(person) {
  const approximate = person.birthplacePrecision && person.birthplacePrecision !== "city";
  return `Birthplace: ${person.birthplace}${approximate ? " (approximate)" : ""}`;
}

function showView(mode) {
  const mapView = document.querySelector("#map-view");
  const tree = document.querySelector("#viewport");
  mapView.hidden = mode !== "map";
  tree.hidden = mode !== "tree";
  document.querySelector("#tab-tree").classList.toggle("on", mode === "tree");
  document.querySelector("#tab-tree").setAttribute("aria-selected", mode === "tree" ? "true" : "false");
  document.querySelector("#tab-map").classList.toggle("on", mode === "map");
  document.querySelector("#tab-map").setAttribute("aria-selected", mode === "map" ? "true" : "false");
  if (mode === "map") {
    closePanel();
    birthMap.show();
  } else {
    birthMap.pause();
  }
}

function syncBloodButton() {
  const button = document.querySelector("#blood-only");
  if (!button) return;
  button.classList.toggle("on", state.bloodOnly);
  button.setAttribute("aria-pressed", state.bloodOnly ? "true" : "false");
}

function showOldestAncestor() {
  const id = findOldestAncestor(state.doc, state.doc.focusId || "fe-START");
  if (!id) return;
  showView("tree");
  selectPerson(id, { zoom: true });
}

function bind() {
  birthMap = createBirthplaceMap({
    getDoc: () => state.doc,
    relationText: (id) => relationTo(state.doc, id),
    label: personLabel,
    openPerson: (id) => {
      showView("tree");
      selectPerson(id);
    },
  });
  showUnconfirmed.checked = state.showUnconfirmed;
  showUnconfirmed.addEventListener("change", () => {
    state.showUnconfirmed = showUnconfirmed.checked;
    localStorage.setItem(SHOW_KEY, state.showUnconfirmed ? "1" : "0");
    if (!state.showUnconfirmed && personById(state.selectedId)?.confirmed === false) closePanel();
    renderTree(false);
  });
  document.querySelector("#oldest-ancestor").addEventListener("click", showOldestAncestor);
  document.querySelector("#blood-only").addEventListener("click", () => {
    state.bloodOnly = !state.bloodOnly;
    syncBloodButton();
    if (state.bloodOnly && state.selectedId && !bloodRelativeIds(state.doc, state.doc.focusId || "fe-START").has(state.selectedId)) closePanel();
    renderTree(true);
    showView("tree");
  });
  document.querySelector("#tab-tree").addEventListener("click", () => showView("tree"));
  document.querySelector("#tab-map").addEventListener("click", () => showView("map"));
  document.querySelector("#add-person").addEventListener("click", () => openEditor(null));
  document.querySelector("#export-json").addEventListener("click", exportJson);
  document.querySelector("#reset-tree").addEventListener("click", () => {
    if (!window.confirm("Clear edits saved in this browser and load the file again?")) return;
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  });
  document.querySelector("#editor-form").addEventListener("submit", saveEditor);
  document.querySelector("#editor-close").addEventListener("click", () => editor.close());
  document.querySelector("#editor-cancel").addEventListener("click", () => editor.close());
  document.querySelector("#editor-delete").addEventListener("click", () => {
    if (!draft?.person?.id || draft.isNew) return;
    editor.close();
    removePerson(draft.person.id);
  });
  document.querySelector("#import-open").addEventListener("click", () => {
    pendingImport = null;
    setImportPreview("Nothing selected yet.", false);
    document.querySelector("#import-file-label").textContent = "Choose a file, or drop it here";
    importer.showModal();
  });
  document.querySelector("#import-close").addEventListener("click", () => importer.close());
  document.querySelector("#import-cancel").addEventListener("click", () => importer.close());
  document.querySelector("#import-form").addEventListener("submit", commitImport);
  document.querySelector("#import-file").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) readImportFile(file);
  });
  const drop = document.querySelector(".file");
  drop.addEventListener("dragover", (event) => event.preventDefault());
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file) readImportFile(file);
  });
  document.querySelector("#zoom-in").addEventListener("click", () => zoomAt(state.view.scale * 1.15, viewport.clientWidth / 2 + viewport.getBoundingClientRect().left, viewport.clientHeight / 2 + viewport.getBoundingClientRect().top));
  document.querySelector("#zoom-out").addEventListener("click", () => zoomAt(state.view.scale / 1.15, viewport.clientWidth / 2 + viewport.getBoundingClientRect().left, viewport.clientHeight / 2 + viewport.getBoundingClientRect().top));
  document.querySelector("#zoom-fit").addEventListener("click", fit);
  document.querySelector("#zoom-label").addEventListener("click", fit);
  searchInput.addEventListener("input", renderSearch);
  searchInput.addEventListener("keydown", (event) => {
    const buttons = [...searchResults.querySelectorAll("button")];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!buttons.length) return;
      searchIndex = event.key === "ArrowDown" ? Math.min(buttons.length - 1, searchIndex + 1) : Math.max(0, searchIndex - 1);
      buttons.forEach((button, index) => button.setAttribute("aria-selected", index === searchIndex ? "true" : "false"));
    } else if (event.key === "Enter" && buttons[searchIndex]) {
      event.preventDefault();
      buttons[searchIndex].click();
    } else if (event.key === "Escape") closeSearch();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "/" && document.activeElement !== searchInput && !event.target.closest("input, textarea, select")) {
      event.preventDefault();
      searchInput.focus();
    }
    if (event.key === "Escape" && !editor.open && !importer.open) closePanel();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".search")) closeSearch();
  });
  viewport.addEventListener("wheel", (event) => {
    event.preventDefault();
    zoomAt(state.view.scale * (event.deltaY < 0 ? 1.08 : 0.92), event.clientX, event.clientY);
  }, { passive: false });

  const pointers = new Map();
  let drag = null;
  viewport.addEventListener("pointerdown", (event) => {
    if (event.target.closest(".card, a, button, input")) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    viewport.setPointerCapture(event.pointerId);
    if (pointers.size === 1) {
      drag = { x: event.clientX, y: event.clientY, tx: state.view.tx, ty: state.view.ty };
      viewport.classList.add("panning");
    }
  });
  viewport.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (!viewport.dataset.pinch) {
        viewport.dataset.pinch = String(dist);
        viewport.dataset.pinchScale = String(state.view.scale);
      }
      const start = Number(viewport.dataset.pinch) || dist;
      zoomAt(Number(viewport.dataset.pinchScale) * (dist / start), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    if (!drag) return;
    state.view.tx = drag.tx + (event.clientX - drag.x);
    state.view.ty = drag.ty + (event.clientY - drag.y);
    applyView();
  });
  const endPointer = (event) => {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) {
      delete viewport.dataset.pinch;
      delete viewport.dataset.pinchScale;
    }
    if (pointers.size === 0) {
      drag = null;
      viewport.classList.remove("panning");
    }
  };
  viewport.addEventListener("pointerup", endPointer);
  viewport.addEventListener("pointercancel", endPointer);
}

const stored = localStorage.getItem(STORAGE_KEY);
if (stored) {
  try {
    const parsed = JSON.parse(stored);
    state.doc = normalize(parsed.doc || parsed);
    state.origin = parsed.origin || "import";
    state.dirty = true;
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

bind();
if (state.doc) {
  renderTree(true);
} else {
  loadSeed().then((seed) => {
    state.doc = seed.doc;
    state.origin = seed.origin;
    renderTree(true);
  });
}
