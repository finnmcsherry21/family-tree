/**
 * Quiet birthplace map: a dark base, one plain dot per place, and a short list.
 */

const TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
];

const REGIONS = {
  france: [[46.0, -2.2], [49.8, 3.4]],
  quebec: [[45.15, -74.4], [48.9, -68.0]],
  newengland: [[41.15, -73.8], [45.1, -69.4]],
  us: [[24.4, -125.2], [49.6, -66.4]],
};

function birthYear(person) {
  const year = Number(String(person.birthDate || "").slice(0, 4));
  return year >= 1500 && year <= 2100 ? year : null;
}

export function createBirthplaceMap({ getDoc, relationText, label, openPerson }) {
  const coverage = document.querySelector("#map-coverage");
  const peopleBox = document.querySelector("#map-people");
  let map = null;
  let markers = null;
  let fitted = false;

  function knownPeople() {
    return getDoc().people.filter((person) => person.birthplace && person.birthplaceLat != null && person.birthplaceLon != null);
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : value);
    }
    for (const child of [].concat(children)) if (child) node.append(child);
    return node;
  }

  function showPeople(people) {
    const approximate = people.some((person) => person.birthplacePrecision && person.birthplacePrecision !== "city");
    const rows = people.slice().sort((a, b) => label(a).localeCompare(label(b))).map((person) => {
      const year = birthYear(person);
      return el("li", {}, el("button", {
        type: "button",
        class: "place-person",
        onclick: () => openPerson(person.id),
      }, [
        el("span", { class: "place-name", text: label(person) }),
        el("span", { class: "place-meta", text: `${year ? `b. ${year} · ` : ""}${relationText(person.id)}` }),
      ]));
    });
    peopleBox.hidden = false;
    peopleBox.replaceChildren(
      el("div", { class: "map-place-head" }, [
        el("div", {}, [
          el("h3", { text: people[0].birthplace }),
          approximate ? el("p", { class: "approx", text: "Approximate place" }) : null,
        ]),
        el("button", { type: "button", class: "map-close", text: "Close", onclick: () => { peopleBox.hidden = true; } }),
      ]),
      el("ul", {}, rows),
    );
  }

  function redraw({ fit = false } = {}) {
    if (!map) return;
    const doc = getDoc();
    const known = knownPeople();
    coverage.textContent = `${known.length} of ${doc.people.length} mapped`;
    markers.clearLayers();
    const groups = new Map();
    for (const person of known) {
      const key = `${Number(person.birthplaceLat).toFixed(4)},${Number(person.birthplaceLon).toFixed(4)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(person);
    }
    for (const people of groups.values()) {
      const first = people[0];
      const marker = window.L.marker([first.birthplaceLat, first.birthplaceLon], {
        icon: window.L.divIcon({
          className: "plain-icon",
          html: `<span class="plain-dot"></span>`,
          iconSize: [10, 10],
          iconAnchor: [5, 5],
        }),
        title: first.birthplace,
      });
      marker.on("click", (event) => {
        window.L.DomEvent.stopPropagation(event);
        showPeople(people);
      });
      marker.addTo(markers);
    }
    if (fit && known.length) {
      map.fitBounds(known.map((person) => [person.birthplaceLat, person.birthplaceLon]), { padding: [40, 40], maxZoom: 5 });
    }
  }

  function jump(name) {
    if (!map) return;
    if (!REGIONS[name]) {
      redraw({ fit: true });
      return;
    }
    map.flyToBounds(REGIONS[name], { padding: [24, 24], duration: 0.6, maxZoom: 7 });
  }

  function init() {
    if (map || !window.L) return Boolean(map);
    map = window.L.map("map", { zoomControl: false, minZoom: 2, maxZoom: 12 });
    window.L.control.zoom({ position: "bottomright" }).addTo(map);
    TILES.forEach((url, index) => {
      window.L.tileLayer(url, { maxZoom: 16, attribution: index === 0 ? "&copy; Esri" : "" }).addTo(map);
    });
    markers = window.L.layerGroup().addTo(map);
    map.on("click", () => { peopleBox.hidden = true; });
    for (const button of document.querySelectorAll("[data-jump]")) {
      button.addEventListener("click", () => jump(button.dataset.jump));
    }
    return true;
  }

  return {
    show() {
      if (!init()) {
        coverage.textContent = "The map could not be loaded.";
        return;
      }
      setTimeout(() => {
        map.invalidateSize();
        redraw({ fit: !fitted });
        fitted = true;
      }, 60);
    },
    refresh() {
      if (!map || document.querySelector("#map-view").hidden) return;
      redraw();
    },
    pause() {},
  };
}
