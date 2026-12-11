/**
 * Dark birthplace map: era-colored glowing markers, migration arcs, and a time scrubber.
 */

const TILES = {
  dark: [
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
  ],
  light: [
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
  ],
};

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

function eraColor(year) {
  if (year == null) return "#94a3b8";
  if (year < 1700) return "#c084fc";
  if (year < 1800) return "#22d3ee";
  if (year < 1900) return "#fbbf24";
  if (year < 2000) return "#34d399";
  return "#7dd3fc";
}

function curve(from, to) {
  const midLat = (from[0] + to[0]) / 2;
  const midLon = (from[1] + to[1]) / 2;
  const dLat = to[0] - from[0];
  const dLon = to[1] - from[1];
  const length = Math.hypot(dLat, dLon) || 1;
  const bend = Math.min(6, length * 0.18);
  const control = [midLat + (-dLon / length) * bend, midLon + (dLat / length) * bend];
  const points = [];
  for (let step = 0; step <= 16; step += 1) {
    const t = step / 16;
    const u = 1 - t;
    points.push([
      u * u * from[0] + 2 * u * t * control[0] + t * t * to[0],
      u * u * from[1] + 2 * u * t * control[1] + t * t * to[1],
    ]);
  }
  return points;
}

export function createBirthplaceMap({ getDoc, relationText, label, openPerson }) {
  const root = document.querySelector("#map-view");
  const coverage = document.querySelector("#map-coverage");
  const eraLine = document.querySelector("#map-era");
  const yearInput = document.querySelector("#map-year");
  const yearLabel = document.querySelector("#map-year-label");
  const playButton = document.querySelector("#map-play");
  const themeButton = document.querySelector("#map-theme");
  const arcsButton = document.querySelector("#map-arcs");
  const peopleBox = document.querySelector("#map-people");
  let map = null;
  let tileLayers = [];
  let markers = null;
  let arcs = null;
  let theme = "dark";
  let showArcs = true;
  let century = null;
  let timer = null;
  let focusIds = new Set();
  let fitted = false;

  function knownPeople() {
    return getDoc().people.filter((person) => person.birthplace && person.birthplaceLat != null && person.birthplaceLon != null);
  }

  function yearLimit() {
    return Number(yearInput.value);
  }

  function isVisible(person) {
    const year = birthYear(person);
    if (century) return year != null && year >= century && year < century + 100;
    if (year == null) return yearLimit() >= Number(yearInput.max);
    return year <= yearLimit();
  }

  function parentsOf(doc) {
    const parents = new Map(doc.people.map((person) => [person.id, []]));
    for (const link of doc.childLinks) {
      if (!parents.has(link.childId)) continue;
      parents.set(link.childId, link.parentIds.filter((id) => parents.has(id)));
    }
    return parents;
  }

  function ancestorSet(parents) {
    const seen = new Set(focusIds);
    const queue = [...focusIds];
    while (queue.length) {
      const id = queue.shift();
      for (const parentId of parents.get(id) || []) {
        if (seen.has(parentId)) continue;
        seen.add(parentId);
        queue.push(parentId);
      }
    }
    return seen;
  }

  function paintHud(visibleCount) {
    const doc = getDoc();
    const known = knownPeople();
    coverage.textContent = `${known.length} of ${doc.people.length} people mapped`;
    if (century) eraLine.textContent = `${century}s · ${visibleCount} on the map`;
    else if (yearLimit() >= Number(yearInput.max)) eraLine.textContent = `All eras · ${visibleCount} on the map`;
    else eraLine.textContent = `Through ${yearLimit()} · ${visibleCount} on the map`;
    yearLabel.textContent = century ? `${century}s` : String(yearLimit());
    for (const button of root.querySelectorAll("[data-century]")) {
      const on = (button.dataset.century === "all" && !century) || Number(button.dataset.century) === century;
      button.classList.toggle("on", on);
    }
  }

  function stopPlay() {
    if (timer) clearInterval(timer);
    timer = null;
    playButton.textContent = "Play";
    playButton.setAttribute("aria-pressed", "false");
  }

  function redraw({ fit = false } = {}) {
    if (!map) return;
    const doc = getDoc();
    const byId = new Map(doc.people.map((person) => [person.id, person]));
    const visible = knownPeople().filter(isVisible);
    const visibleIds = new Set(visible.map((person) => person.id));
    const parents = parentsOf(doc);
    const ancestors = ancestorSet(parents);
    markers.clearLayers();
    arcs.clearLayers();

    const groups = new Map();
    for (const person of visible) {
      const key = `${Number(person.birthplaceLat).toFixed(4)},${Number(person.birthplaceLon).toFixed(4)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(person);
    }
    for (const people of groups.values()) {
      const first = people[0];
      const year = people.map(birthYear).filter((value) => value != null).sort((a, b) => a - b)[0] ?? null;
      const color = eraColor(year);
      const approximate = people.some((person) => person.birthplacePrecision && person.birthplacePrecision !== "city");
      const hot = people.some((person) => ancestors.has(person.id) && focusIds.size);
      const icon = window.L.divIcon({
        className: "glow-icon",
        html: `<span class="glow-pin${approximate ? " approx" : ""}${hot ? " hot" : ""}" style="--era:${color}"><span class="glow-core"></span>${people.length > 1 ? `<span class="glow-count">${people.length}</span>` : ""}</span>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      const marker = window.L.marker([first.birthplaceLat, first.birthplaceLon], {
        icon,
        title: first.birthplace,
        zIndexOffset: hot ? 400 : 0,
      });
      marker.on("click", (event) => {
        window.L.DomEvent.stopPropagation(event);
        focusIds = new Set(people.map((person) => person.id));
        showPeople(people);
        redraw();
      });
      marker.addTo(markers);
    }

    const drawn = new Set();
    for (const link of doc.childLinks) {
      const child = byId.get(link.childId);
      if (!child || !visibleIds.has(child.id)) continue;
      for (const parentId of link.parentIds) {
        const parent = byId.get(parentId);
        if (!parent || !visibleIds.has(parent.id)) continue;
        const key = [parent.id, child.id].join(">");
        if (drawn.has(key)) continue;
        const from = [parent.birthplaceLat, parent.birthplaceLon];
        const to = [child.birthplaceLat, child.birthplaceLon];
        if (Math.abs(from[0] - to[0]) < 0.02 && Math.abs(from[1] - to[1]) < 0.02) continue;
        const onPath = focusIds.size > 0 && ancestors.has(child.id) && ancestors.has(parent.id);
        if (!showArcs && !onPath) continue;
        drawn.add(key);
        window.L.polyline(curve(from, to), {
          color: onPath ? "#e0fbff" : eraColor(birthYear(child)),
          weight: onPath ? 2.6 : 1.35,
          opacity: onPath ? 0.95 : 0.42,
          interactive: false,
          className: onPath ? "migration-arc hot" : "migration-arc",
        }).addTo(arcs);
      }
    }

    paintHud(visible.length);
    if (fit) fitOverview(visible);
  }

  function fitOverview(visible) {
    if (!visible.length) {
      map.setView([42.5, -71.5], 4);
      return;
    }
    map.fitBounds(visible.map((person) => [person.birthplaceLat, person.birthplaceLon]), {
      padding: [48, 48],
      maxZoom: 6,
    });
  }

  function jump(name) {
    if (!map) return;
    if (name === "overview" || !REGIONS[name]) {
      fitOverview(knownPeople().filter(isVisible));
      return;
    }
    map.flyToBounds(REGIONS[name], { padding: [28, 28], duration: 0.8, maxZoom: 7 });
  }

  function showPeople(people) {
    const approximate = people.some((person) => person.birthplacePrecision && person.birthplacePrecision !== "city");
    const rows = people.slice().sort((a, b) => label(a).localeCompare(label(b))).map((person) => {
      const year = birthYear(person);
      return elButton(person, year);
    });
    peopleBox.hidden = false;
    peopleBox.replaceChildren(...[
      el("div", { class: "map-place-head" }, [
        el("div", {}, [
          el("h3", { text: people[0].birthplace }),
          approximate ? el("p", { class: "approx", text: `Approximate (${people[0].birthplacePrecision || "broad"} level)` }) : null,
        ]),
        el("button", { type: "button", class: "map-close", text: "Close", onclick: () => { peopleBox.hidden = true; } }),
      ]),
      el("ul", {}, rows),
    ].filter(Boolean));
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
    for (const child of [].concat(children)) {
      if (child) node.append(child);
    }
    return node;
  }

  function elButton(person, year) {
    return el("li", {}, el("button", {
      type: "button",
      class: "place-person",
      onclick: () => {
        focusIds = new Set([person.id]);
        openPerson(person.id);
      },
    }, [
      el("span", { class: "place-name", text: label(person) }),
      el("span", { class: "place-meta", text: `${year ? `b. ${year} · ` : ""}${relationText(person.id)}` }),
    ]));
  }

  function setTiles(next) {
    theme = next;
    root.classList.toggle("map-light", theme === "light");
    themeButton.textContent = theme === "dark" ? "Light" : "Dark";
    if (!map) return;
    for (const layer of tileLayers) map.removeLayer(layer);
    tileLayers = TILES[theme].map((url, index) => window.L.tileLayer(url, {
      maxZoom: 16,
      attribution: index === 0 ? "&copy; Esri" : "",
    }).addTo(map));
    tileLayers[0].bringToBack();
  }

  function init() {
    if (map || !window.L) return Boolean(map);
    map = window.L.map("map", { zoomControl: false, minZoom: 2, maxZoom: 16 });
    window.L.control.zoom({ position: "bottomright" }).addTo(map);
    markers = window.L.layerGroup().addTo(map);
    arcs = window.L.layerGroup().addTo(map);
    setTiles(theme);
    map.on("click", () => {
      if (!focusIds.size) return;
      focusIds = new Set();
      peopleBox.hidden = true;
      redraw();
    });
    return true;
  }

  function bindControls() {
    themeButton.addEventListener("click", () => setTiles(theme === "dark" ? "light" : "dark"));
    arcsButton.addEventListener("click", () => {
      showArcs = !showArcs;
      arcsButton.classList.toggle("on", showArcs);
      arcsButton.setAttribute("aria-pressed", showArcs ? "true" : "false");
      redraw();
    });
    yearInput.addEventListener("input", () => {
      century = null;
      redraw();
    });
    playButton.addEventListener("click", () => {
      if (timer) {
        stopPlay();
        return;
      }
      century = null;
      if (yearLimit() >= Number(yearInput.max)) yearInput.value = yearInput.min;
      playButton.textContent = "Pause";
      playButton.setAttribute("aria-pressed", "true");
      timer = setInterval(() => {
        const next = yearLimit() + 10;
        if (next >= Number(yearInput.max)) {
          yearInput.value = yearInput.max;
          stopPlay();
          redraw();
          return;
        }
        yearInput.value = String(next);
        redraw();
      }, 160);
    });
    for (const button of root.querySelectorAll("[data-jump]")) {
      button.addEventListener("click", () => jump(button.dataset.jump));
    }
    for (const button of root.querySelectorAll("[data-century]")) {
      button.addEventListener("click", () => {
        stopPlay();
        century = button.dataset.century === "all" ? null : Number(button.dataset.century);
        redraw();
      });
    }
  }

  bindControls();

  return {
    show() {
      const ready = init();
      if (!ready) {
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
      if (!map || root.hidden) return;
      redraw();
    },
    pause: stopPlay,
  };
}
