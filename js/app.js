import { sample } from "../data/sample.js";
import { layoutTree, LAYOUT } from "./layout.js";
import { relationTo } from "./relation.js";
import { ancestryBreakdown, colorForOrigin } from "./ancestry.js";
import { bloodRelativeIds, findOldestAncestor, mcsherryLineIds } from "./model.js";
import { EMPTY_QUERY, describeQuery, runSearch } from "./search.js";
import { createBirthplaceMap } from "./map.js";
import { connectorPaths } from "./geometry.js";
import { NOTABLE_GROUPS, notableCards } from "./notables.js";
import {
  applyPersonDraft,
  childLinkOf,
  childrenOf,
  siblingsOf,
  deletePerson,
  formatDate,
  isEndedStatus,
  birthIsApproximate,
  formatBirth,
  lifespan,
  marriagesOf,
  mergeDocuments,
  newId,
  normalize,
  personLabel,
  MARRIAGE_STATUSES,
  LINK_TYPES,
  labelForType,
  linksOutsideSources,
} from "./model.js";
import { parseCsv } from "./parse-csv.js";
import { parseGedcom } from "./parse-gedcom.js";
import { parseFamilyEchoHtml } from "./parse-familyecho.js";

const STORAGE_KEY = "kindred.v1";

const state = {
  doc: null,
  origin: "sample",
  dirty: false,
  selectedId: null,
  bloodOnly: false,
  mcsherryOnly: false,
  layout: null,
  view: { tx: 40, ty: 40, scale: 1 },
  fitted: false,
  notables: [],
  notableGroup: "all",
};

const viewport = document.querySelector("#viewport");
const world = document.querySelector("#world");
const panel = document.querySelector("#panel");
const searchInput = document.querySelector("#search");
const searchResults = document.querySelector("#search-results");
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

function defaultViewerId() {
  return state.doc?.focusId || "fe-START";
}

function viewerId() {
  return state.viewerId || defaultViewerId();
}

function relationPhrase(personId) {
  const viewer = personById(viewerId());
  const label = viewer && viewer.id !== defaultViewerId() ? `Relation to ${viewer.firstName || "them"}` : "Relation to me";
  return `${label}: ${relationTo(state.doc, personId, viewerId())}`;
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

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ origin: state.origin, doc: state.doc }));
  state.dirty = true;
  renderStatus();
}

function renderStatus() {
  const people = state.doc.people;
  const where = state.dirty ? "Edited copy saved in this browser." : (
    state.origin === "sample" ? "Showing the fictional sample." : "Loaded from the family file. Edits stay in this browser until you export."
  );
  let filterText = "";
  if (state.layout && (state.bloodOnly || state.mcsherryOnly)) {
    const label = state.bloodOnly && state.mcsherryOnly ? "in both filters" : state.mcsherryOnly ? "on the McSherry line" : "blood relatives";
    filterText = ` Showing ${state.layout.cards.length} ${label}.`;
  }
  document.querySelector("#status-line").textContent = `${people.length} people.${filterText} ${where}`;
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

function activeIds() {
  const focus = viewerId();
  let ids = null;
  if (state.bloodOnly) ids = bloodRelativeIds(state.doc, focus);
  if (state.mcsherryOnly) {
    const line = mcsherryLineIds(state.doc, defaultViewerId());
    ids = ids ? new Set([...ids].filter((id) => line.has(id))) : line;
  }
  return ids;
}

function layoutSource() {
  const ids = activeIds();
  if (!ids) return state.doc;
  const visible = new Set(state.doc.people.filter((person) => ids.has(person.id)).map((person) => person.id));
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
  state.layout = layoutTree(layoutSource(), { includeUnconfirmed: true });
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
      class: `card${person.id === state.selectedId ? " selected" : ""}${person.id === viewerId() ? " perspective" : ""}`,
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
  const focus = state.layout.cards.find((card) => card.id === viewerId());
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
  if ((state.bloodOnly || state.mcsherryOnly) && !activeIds().has(id)) {
    state.bloodOnly = false;
    state.mcsherryOnly = false;
    syncFilterChecks();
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
    document.querySelector("#app").classList.remove("panel-open");
    return;
  }
  panel.hidden = false;
  document.querySelector("#app").classList.add("panel-open");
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
  const born = person.birthDate ? `Born ${formatBirth(person)}` : "";
  const died = person.deathDate ? `Died ${formatDate(person.deathDate)}` : "";
  const { places, notes } = splitDetails(person.notes);
  const siblingButtons = siblingsOf(state.doc, person.id)
    .map((row) => ({ row, person: personById(row.id) }))
    .filter((item) => item.person)
    .sort((a, b) => (a.row.kind === b.row.kind ? personLabel(a.person).localeCompare(personLabel(b.person)) : a.row.kind === "full" ? -1 : 1))
    .map((item) => personRow(item.person, item.row.id, item.row.kind === "half" ? "Half-sibling" : ""));
  const otherLinks = linksOutsideSources(person);
  const childButtons = childrenOf(state.doc, person.id).map((child) => {
    const kid = personById(child.childId);
    const role = kid?.sex === "male" ? "son" : kid?.sex === "female" ? "daughter" : "child";
    return personRow(kid, child.childId, role);
  });
  panel.replaceChildren(
    el("div", { class: "panel-head" }, [
      el("div", {}, [
        el("h2", { id: "panel-name", text: fullName }),
        el("p", { class: "relation", text: relationPhrase(person.id) }),
        birthIsApproximate(person) ? el("p", { class: "meta", text: lifespan(person) }) : null,
        person.confirmed === false ? el("span", { class: "tag", text: "Unconfirmed" }) : null,
      ]),
      el("button", { type: "button", class: "icon", "aria-label": "Close", onclick: closePanel, text: "×" }),
    ]),
    el("div", { class: "panel-body" }, [
      birthSurnameLine(person),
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
      parentButtons.length ? el("section", { class: "section" }, [el("h3", { text: "Parents" }), ...parentButtons]) : null,
      siblingButtons.length ? el("section", { class: "section" }, [el("h3", { text: "Siblings" }), ...siblingButtons]) : null,
      marriageBlocks.length ? el("section", { class: "section" }, [el("h3", { text: "Partnerships" }), ...marriageBlocks]) : null,
      childButtons.length ? el("section", { class: "section" }, [
        el("h3", { text: "Children" }),
        ...childButtons,
      ]) : null,
      proofSection(person),
      otherLinks.length ? el("section", { class: "section" }, [
        el("h3", { text: "Record links" }),
        ...otherLinks.map((linkItem) => el("a", {
          class: "link-row",
          href: linkItem.url,
          target: "_blank",
          rel: "noopener noreferrer",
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

function proofSection(person) {
  const sources = person.sources || [];
  if (!person.proof && !sources.length) return null;
  return el("section", { class: "section proof" }, [
    el("h3", { text: "Proof & Sources" }),
    person.proof ? el("p", { class: "proof-text" }, [
      el("span", { class: "proof-label", text: "How found" }),
      el("span", { text: person.proof }),
    ]) : null,
    sources.length ? el("ul", { class: "source-list" }, sources.map((source) => el("li", {}, [
      source.url
        ? el("a", { class: "source-pill", href: source.url, target: "_blank", rel: "noopener noreferrer" }, sourceParts(source))
        : el("span", { class: "source-pill offline" }, sourceParts(source)),
    ]))) : null,
  ]);
}

function sourceParts(source) {
  return [
    el("span", { class: "source-type", text: source.type }),
    el("span", { class: "source-label", text: source.label }),
    source.url ? el("span", { class: "source-arrow", "aria-hidden": "true", text: "↗" }) : null,
  ];
}

function formatPercent(value) {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

function slicePercent(slice) {
  if (slice.share > 0 && slice.percent < 0.05) return "<0.1%";
  return formatPercent(slice.percent);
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
  svg.setAttribute("aria-label", slices.map((slice) => `${slice.label} ${slicePercent(slice)}`).join(", "));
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
    el("b", { text: slicePercent(slice) }),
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

function birthSurnameLine(person) {
  const surname = String(person.birthSurname || "").trim();
  if (!surname || surname.toLowerCase() === String(person.lastName || "").trim().toLowerCase()) return null;
  const label = person.sex === "female" ? "Maiden name" : "Birth surname";
  return el("p", { class: "meta", text: `${label}: ${surname}` });
}

function birthplaceLine(person) {
  const precision = person.birthplacePrecision;
  const approximate = precision && precision !== "city" && precision !== "exact";
  return `Birthplace: ${person.birthplace}${approximate ? " (approximate)" : ""}`;
}

function showView(mode) {
  const mapView = document.querySelector("#map-view");
  const tree = document.querySelector("#viewport");
  const searchView = document.querySelector("#search-view");
  const notableView = document.querySelector("#notable-view");
  mapView.hidden = mode !== "map";
  tree.hidden = mode !== "tree";
  searchView.hidden = mode !== "search";
  notableView.hidden = mode !== "notable";
  for (const [id, view] of [["tab-tree", "tree"], ["tab-map", "map"], ["tab-search", "search"], ["tab-notable", "notable"]]) {
    const tab = document.querySelector(`#${id}`);
    tab.classList.toggle("on", mode === view);
    tab.setAttribute("aria-selected", mode === view ? "true" : "false");
  }
  if (mode === "notable") paintNotables();
  if (mode === "map") {
    closePanel();
    birthMap.show();
  } else {
    birthMap.pause();
  }
}

function initViewer() {
  const requested = new URLSearchParams(location.search).get("as");
  state.viewerId = state.doc.people.some((person) => person.id === requested) ? requested : defaultViewerId();
  paintViewer();
}

function paintViewer() {
  const input = document.querySelector("#view-as");
  const reset = document.querySelector("#view-as-reset");
  const person = personById(viewerId());
  if (input && document.activeElement !== input) input.value = person ? personLabel(person) : "";
  if (reset) reset.hidden = viewerId() === defaultViewerId();
}

function viewerMatches(person, query) {
  const nicknames = [...String(person.notes || "").matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const haystack = [person.firstName, person.lastName, person.displayName, person.birthSurname, ...nicknames].join(" ").toLowerCase();
  return haystack.includes(String(query || "").trim().toLowerCase());
}

let viewAsIndex = 0;

function mountViewer() {
  const input = document.querySelector("#view-as");
  const list = document.querySelector("#view-as-list");
  const reset = document.querySelector("#view-as-reset");
  const renderList = () => {
    const query = input.value.trim();
    const found = (state.doc?.people || [])
      .filter((person) => !query || viewerMatches(person, query))
      .sort((a, b) => personLabel(a).localeCompare(personLabel(b)))
      .slice(0, 12);
    viewAsIndex = 0;
    list.hidden = !found.length;
    input.setAttribute("aria-expanded", list.hidden ? "false" : "true");
    list.replaceChildren(...found.map((person, index) => el("button", {
      type: "button",
      role: "option",
      "aria-selected": index === 0 ? "true" : "false",
      onclick: () => chooseViewer(person.id),
    }, [
      document.createTextNode(personLabel(person)),
      lifespan(person) ? el("small", { text: lifespan(person) }) : null,
    ])));
  };
  input.addEventListener("focus", () => {
    input.select();
    renderList();
  });
  input.addEventListener("input", renderList);
  input.addEventListener("keydown", (event) => {
    const buttons = [...list.querySelectorAll("button")];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!buttons.length) renderList();
      const items = [...list.querySelectorAll("button")];
      if (!items.length) return;
      viewAsIndex = event.key === "ArrowDown" ? Math.min(items.length - 1, viewAsIndex + 1) : Math.max(0, viewAsIndex - 1);
      items.forEach((button, index) => button.setAttribute("aria-selected", index === viewAsIndex ? "true" : "false"));
      items[viewAsIndex].scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && buttons[viewAsIndex]) {
      event.preventDefault();
      buttons[viewAsIndex].click();
    } else if (event.key === "Escape") {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      paintViewer();
      input.blur();
    }
  });
  reset.addEventListener("click", () => chooseViewer(defaultViewerId()));
  document.addEventListener("click", (event) => {
    if (event.target.closest(".viewing-as")) return;
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    paintViewer();
  });
}

function chooseViewer(id) {
  const person = personById(id);
  if (!person) return;
  state.viewerId = person.id;
  const url = new URL(location.href);
  if (person.id === defaultViewerId()) url.searchParams.delete("as");
  else url.searchParams.set("as", person.id);
  history.replaceState(null, "", url);
  const input = document.querySelector("#view-as");
  document.querySelector("#view-as-list").hidden = true;
  input.setAttribute("aria-expanded", "false");
  input.blur();
  paintViewer();
  if (state.bloodOnly) renderTree(false);
  if (!document.querySelector("#search-view").hidden) paintQuery();
  if (!document.querySelector("#notable-view").hidden) paintNotables();
  showView("tree");
  selectPerson(person.id, { zoom: true });
}

function syncFilterChecks() {
  const blood = document.querySelector("#blood-only");
  const line = document.querySelector("#mcsherry-line");
  if (blood) blood.checked = state.bloodOnly;
  if (line) line.checked = state.mcsherryOnly;
}

function applyTreeFilter() {
  if (state.selectedId && !activeIds()?.has(state.selectedId) && (state.bloodOnly || state.mcsherryOnly)) closePanel();
  renderTree(true);
  showView("tree");
}

let queryState = { ...EMPTY_QUERY };

function mountQueryPage() {
  const presets = [
    { label: "Born in Ireland", query: { origin: "Ireland", sort: "oldest", display: "list" } },
    { label: "French men who married", query: { origin: "France", sex: "male", family: "married", sort: "name", display: "list" } },
    { label: "Oldest woman in America", query: { origin: "United States", sex: "female", sort: "oldest", display: "top1" } },
    { label: "Born before 1700", query: { era: "before-1700", sort: "oldest", display: "list" } },
    { label: "Military & war ancestors", query: { relationship: "ancestors", family: "military", sort: "oldest", display: "list" } },
  ];
  const presetRow = document.querySelector("#query-presets");
  presetRow.replaceChildren(...presets.map((preset) => el("button", {
    type: "button",
    class: "preset",
    text: preset.label,
    onclick: () => {
      queryState = { ...EMPTY_QUERY, ...preset.query };
      syncQueryControls();
      paintQuery();
    },
  })));
  const fields = [
    ["relationship", "Relationship", [["any", "Any"], ["blood", "Blood relatives only"], ["ancestors", "Direct ancestors only"], ["inlaws", "In-laws / non-blood"], ["living", "Living"], ["deceased", "Deceased"]]],
    ["sex", "Sex", [["any", "Any"], ["female", "Female"], ["male", "Male"]]],
    ["origin", "Birthplace", [["any", "Any"], ["Ireland", "Ireland"], ["France", "France"], ["Québec / French", "Québec / French"], ["Canada", "Canada"], ["United States", "United States"], ["England", "England"]]],
    ["era", "Birth year", [["any", "Any"], ["before-1700", "Born before 1700"], ["1700s", "1700–1799"], ["1800s", "1800–1899"], ["1900-1949", "1900–1949"], ["1950+", "1950 or later"]]],
    ["family", "Family", [["any", "Any"], ["married", "Married"], ["unmarried", "No marriage recorded"], ["children", "Has children"], ["siblings", "Has siblings"], ["military", "Military / war service"]]],
    ["sort", "Sort by", [["oldest", "Oldest first"], ["youngest", "Youngest first"], ["longest", "Longest-lived"], ["children", "Most children"], ["siblings", "Most siblings"], ["generation", "Deepest generation"], ["name", "Name A–Z"]]],
    ["display", "Show", [["list", "Count and list"], ["count", "Count only"], ["top1", "Top match"]]],
  ];
  const filters = document.querySelector("#query-filters");
  filters.replaceChildren();
  for (const [key, label, options] of fields) {
    filters.append(menuField(key, label, options));
  }
  filters.append(el("label", { class: "query-text" }, [
    el("span", { text: "Town, county, or surname" }),
    el("input", { id: "query-place", type: "search", placeholder: "Optional", autocomplete: "off" }),
  ]));
  filters.append(el("label", { class: "query-text" }, [
    el("span", { text: "Born after" }),
    el("input", { id: "query-after", type: "number", inputmode: "numeric", placeholder: "1700", min: "1000", max: "2100" }),
  ]));
  filters.append(el("label", { class: "query-text" }, [
    el("span", { text: "Born before" }),
    el("input", { id: "query-before", type: "number", inputmode: "numeric", placeholder: "1900", min: "1000", max: "2100" }),
  ]));
  document.querySelector("#query-run").addEventListener("click", () => {
    readQueryInputs();
    paintQuery();
  });
  document.querySelector("#query-reset").addEventListener("click", () => {
    queryState = { ...EMPTY_QUERY };
    syncQueryControls();
    document.querySelector("#query-output").replaceChildren();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".menu")) closeMenus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenus();
  });
}

function menuField(key, label, options) {
  const current = options.find((item) => item[0] === queryState[key]) || options[0];
  const button = el("button", {
    type: "button",
    class: "menu-button",
    "aria-haspopup": "listbox",
    "aria-expanded": "false",
    onclick: (event) => {
      event.stopPropagation();
      const open = button.getAttribute("aria-expanded") === "true";
      closeMenus();
      button.setAttribute("aria-expanded", open ? "false" : "true");
      list.hidden = open;
    },
  }, [
    el("span", { class: "menu-k", text: label }),
    el("span", { class: "menu-v", text: current[1] }),
  ]);
  const list = el("div", { class: "menu-list", role: "listbox", hidden: true });
  for (const [value, text] of options) {
    const option = el("button", {
      type: "button",
      class: "menu-option",
      role: "option",
      text,
      onclick: (event) => {
        event.stopPropagation();
        queryState[key] = value;
        button.querySelector(".menu-v").textContent = text;
        list.hidden = true;
        button.setAttribute("aria-expanded", "false");
      },
    });
    option.dataset.value = value;
    list.append(option);
  }
  button.addEventListener("keydown", (event) => {
    const items = [...list.querySelectorAll(".menu-option")];
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      list.hidden = false;
      button.setAttribute("aria-expanded", "true");
      items[0]?.focus();
    }
  });
  list.addEventListener("keydown", (event) => {
    const items = [...list.querySelectorAll(".menu-option")];
    const index = items.indexOf(document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[Math.min(items.length - 1, index + 1)]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[Math.max(0, index - 1)]?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      document.activeElement?.click();
      button.focus();
    }
  });
  return el("div", { class: "menu", "data-key": key }, [button, list]);
}

function closeMenus() {
  for (const list of document.querySelectorAll(".menu-list")) list.hidden = true;
  for (const button of document.querySelectorAll(".menu-button")) button.setAttribute("aria-expanded", "false");
}

function syncQueryControls() {
  for (const menu of document.querySelectorAll(".menu")) {
    const key = menu.dataset.key;
    const chosen = menu.querySelector(`.menu-option[data-value="${CSS.escape(queryState[key])}"]`);
    if (chosen) menu.querySelector(".menu-v").textContent = chosen.textContent;
  }
  document.querySelector("#query-place").value = queryState.place || "";
  document.querySelector("#query-after").value = queryState.bornAfter || "";
  document.querySelector("#query-before").value = queryState.bornBefore || "";
}

function readQueryInputs() {
  queryState.place = document.querySelector("#query-place").value.trim();
  queryState.bornAfter = document.querySelector("#query-after").value.trim();
  queryState.bornBefore = document.querySelector("#query-before").value.trim();
}

function paintQuery() {
  readQueryInputs();
  const result = runSearch(state.doc, queryState, viewerId());
  const output = document.querySelector("#query-output");
  const rows = queryState.display === "count" ? [] : result.people;
  output.replaceChildren(
    el("p", { class: "query-count", text: `${result.total} matching ${result.total === 1 ? "relative" : "relatives"}` }),
    el("p", { class: "query-summary", text: describeQuery(queryState) }),
    rows.length ? el("ul", { class: "query-list" }, rows.map((person) => el("li", {}, [
      el("button", {
        type: "button",
        class: "query-person",
        onclick: () => {
          showView("tree");
          selectPerson(person.id, { zoom: true });
        },
      }, [
        el("span", { class: "place-name", text: personLabel(person) }),
        el("span", { class: "place-meta", text: [relationTo(state.doc, person.id, viewerId()), lifespan(person), person.birthplace].filter(Boolean).join(" · ") }),
      ]),
    ]))) : null,
  );
}

function showOldestAncestor() {
  const id = findOldestAncestor(state.doc, viewerId());
  if (!id) return;
  showView("tree");
  selectPerson(id, { zoom: true });
}

function bind() {
  birthMap = createBirthplaceMap({
    getDoc: () => state.doc,
    relationText: (id) => relationTo(state.doc, id, viewerId()),
    label: personLabel,
    openPerson: (id) => {
      showView("tree");
      selectPerson(id);
    },
  });
  mountViewer();
  syncFilterChecks();
  document.querySelector("#oldest-ancestor").addEventListener("click", showOldestAncestor);
  document.querySelector("#blood-only").addEventListener("change", (event) => {
    state.bloodOnly = event.target.checked;
    applyTreeFilter();
  });
  document.querySelector("#mcsherry-line").addEventListener("change", (event) => {
    state.mcsherryOnly = event.target.checked;
    applyTreeFilter();
  });
  document.querySelector("#tab-tree").addEventListener("click", () => showView("tree"));
  document.querySelector("#tab-map").addEventListener("click", () => showView("map"));
  document.querySelector("#tab-search").addEventListener("click", () => showView("search"));
  document.querySelector("#tab-notable").addEventListener("click", () => showView("notable"));
  mountNotables();
  mountQueryPage();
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
  document.querySelector("#zoom-center").addEventListener("click", () => centerOn(state.selectedId || viewerId(), { zoom: true }));
  const moreTools = document.querySelector("#more-tools");
  const toolActions = document.querySelector("#tool-actions");
  const closeMore = () => {
    toolActions.classList.remove("open");
    moreTools.setAttribute("aria-expanded", "false");
    if (toolActions.parentElement !== document.querySelector(".tools")) {
      document.querySelector(".tools").append(toolActions);
    }
  };
  moreTools.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = !toolActions.classList.contains("open");
    if (!open) {
      closeMore();
      return;
    }
    toolActions.classList.add("open");
    moreTools.setAttribute("aria-expanded", "true");
    if (window.matchMedia("(max-width: 800px)").matches) {
      document.body.append(toolActions);
      const rect = moreTools.getBoundingClientRect();
      toolActions.style.top = `${Math.round(rect.bottom + 8)}px`;
      toolActions.style.right = `${Math.round(window.innerWidth - rect.right)}px`;
    }
  });
  document.addEventListener("click", (event) => {
    if (event.target.closest("#more-tools, #tool-actions")) return;
    closeMore();
  });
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

function notableInTree() {
  return notableCards(state.doc, state.notables, viewerId(), "all");
}

function paintNotableCount() {
  const count = state.doc ? notableInTree().length : 0;
  const badge = document.querySelector("#notable-count");
  if (badge) badge.textContent = String(count);
}

function paintNotables() {
  paintNotableCount();
  const filters = document.querySelector("#notable-filters");
  const grid = document.querySelector("#notable-grid");
  if (!filters || !grid || !state.doc) return;
  filters.replaceChildren(...NOTABLE_GROUPS.map((group) => el("button", {
    type: "button",
    class: `preset${state.notableGroup === group.id ? " on" : ""}`,
    onclick: () => {
      state.notableGroup = group.id;
      paintNotables();
    },
  }, [document.createTextNode(group.label)])));
  const cards = notableCards(state.doc, state.notables, viewerId(), state.notableGroup);
  grid.replaceChildren(...(cards.length ? cards.map((card) => el("button", {
    type: "button",
    class: "notable-card",
    onclick: () => {
      showView("tree");
      selectPerson(card.id, { zoom: true });
    },
  }, [
    el("span", { class: "notable-cat", text: card.category }),
    el("strong", { text: card.name }),
    el("span", { class: "notable-years", text: card.years }),
    el("span", { class: "notable-rel", text: card.relation }),
    el("p", { text: card.bio }),
  ])) : [el("p", { class: "quiet", text: "No notable people in this view." })]));
}

function mountNotables() {
  paintNotableCount();
}

async function loadNotables() {
  if (location.protocol === "file:") {
    try {
      const mod = await import("../data/notables.js");
      return Array.isArray(mod.notables) ? mod.notables : [];
    } catch {
      return [];
    }
  }
  try {
    const response = await fetch("data/notables.json", { cache: "no-store" });
    if (response.ok) return await response.json();
  } catch {
    /* missing file */
  }
  return [];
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
loadNotables().then((notables) => {
  state.notables = Array.isArray(notables) ? notables : [];
  paintNotables();
});
if (state.doc) {
  initViewer();
  renderTree(true);
} else {
  loadSeed().then((seed) => {
    state.doc = seed.doc;
    state.origin = seed.origin;
    initViewer();
    renderTree(true);
    paintNotableCount();
  });
}
