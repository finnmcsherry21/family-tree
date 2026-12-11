/**
 * Documented ancestry shares. Each parent carries half the weight. A branch ends at
 * the furthest recorded ancestor, and that person's birthplace is the origin of the share.
 * A missing parent, or a line with no birthplace, stays Undocumented.
 */

const US_STATE = /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)\b/;

export const ORIGIN_COLORS = {
  France: "#c4b49a",
  "Québec / French": "#8eabbf",
  Canada: "#7f978f",
  Ireland: "#8aa384",
  Britain: "#a3adba",
  Germany: "#b08968",
  "United States": "#7f8ea3",
  Undocumented: "#4c5666",
};

const FALLBACK_COLORS = ["#8d8494", "#7d8b86", "#9a9084", "#6e7d8a"];

export function colorForOrigin(label) {
  if (ORIGIN_COLORS[label]) return ORIGIN_COLORS[label];
  let hash = 0;
  for (const char of label) hash = (hash * 33 + char.charCodeAt(0)) % FALLBACK_COLORS.length;
  return FALLBACK_COLORS[hash];
}

export function originFromPlace(place) {
  const text = String(place || "").trim();
  if (!text) return "Undocumented";
  const value = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (/\bfrance\b|normandy|normandie|\bparis\b|\bmanche\b/.test(value)) return "France";
  if (/\bquebec\b|montreal|laval|longueuil|varennes|rimouski|repentigny|vercheres|louiseville|neuville|la prairie|laprairie|shefford|boucherville|maskinonge|chaudiere|ile d'orleans|ile jesus|ile sainte-therese|saint-/.test(value)) return "Québec / French";
  if (/\bireland\b|\bcork\b|\bwexford\b|\bdublin\b/.test(value)) return "Ireland";
  if (/\bunited states\b|\busa\b|\bu\.s\./.test(value) || US_STATE.test(value)) return "United States";
  if (/\bengland\b|\bbritain\b|\bscotland\b|\bwales\b|united kingdom|\buk\b/.test(value) && !/new england/.test(value)) return "Britain";
  if (/\bgermany\b|\bgerman\b|\bprussia\b|\bbavaria\b/.test(value)) return "Germany";
  if (/\bcanada\b|\bontario\b/.test(value)) return "Canada";
  const last = text.split(",").map((part) => part.trim()).filter(Boolean).pop();
  return last || "Other";
}

function parentsIn(doc) {
  const ids = new Set(doc.people.map((person) => person.id));
  const parents = new Map(doc.people.map((person) => [person.id, []]));
  for (const link of doc.childLinks || []) {
    if (!parents.has(link.childId)) continue;
    const known = [];
    for (const id of link.parentIds || []) {
      if (ids.has(id) && !known.includes(id)) known.push(id);
    }
    parents.set(link.childId, known);
  }
  return parents;
}

function tenths(weights) {
  const scaled = weights.map((weight) => weight * 1000);
  const floors = scaled.map((value) => Math.floor(value + 1e-9));
  let left = 1000 - floors.reduce((sum, value) => sum + value, 0);
  const order = scaled
    .map((value, index) => ({ index, fraction: value - Math.floor(value + 1e-9) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let step = 0; step < left; step += 1) floors[order[step % order.length].index] += 1;
  return floors.map((value) => value / 10);
}

export function ancestryBreakdown(doc, personId) {
  const byId = new Map((doc.people || []).map((person) => [person.id, person]));
  const parents = parentsIn(doc);
  const weights = new Map();
  const add = (label, weight) => weights.set(label, (weights.get(label) || 0) + weight);

  function walk(id, weight, seen) {
    if (weight <= 1e-12) return;
    const person = byId.get(id);
    if (!person || seen.has(id)) {
      add("Undocumented", weight);
      return;
    }
    const nextSeen = new Set(seen);
    nextSeen.add(id);
    const known = (parents.get(id) || []).filter((parentId) => !nextSeen.has(parentId));
    if (known.length === 0) {
      add(originFromPlace(person.birthplace), weight);
      return;
    }
    if (known.length === 1) {
      walk(known[0], weight / 2, nextSeen);
      add("Undocumented", weight / 2);
      return;
    }
    const share = weight / known.length;
    for (const parentId of known) walk(parentId, share, nextSeen);
  }

  if (!byId.has(personId)) {
    return [{ label: "Undocumented", share: 1, percent: 100 }];
  }
  walk(personId, 1, new Set());
  const entries = [...weights.entries()].filter(([, weight]) => weight > 0.0005).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const percents = tenths(entries.map(([, weight]) => weight));
  return entries.map(([label, share], index) => ({ label, share, percent: percents[index] }));
}
