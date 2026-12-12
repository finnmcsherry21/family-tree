/**
 * Documented ancestry shares. Recorded parents split the weight equally. A line with one
 * recorded parent keeps going through that parent. The chart shows only known origins,
 * scaled to 100%, and documentedShare is how much of the pedigree those origins cover.
 */

const US_STATE = /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)\b/;

export const ORIGIN_COLORS = {
  Ireland: "#10b981",
  "Québec / French": "#38bdf8",
  France: "#f59e0b",
  "United States": "#f43f5e",
  Britain: "#a78bfa",
  Canada: "#14b8a6",
  Germany: "#fb923c",
  Algonquin: "#c026d3",
  Belgium: "#6366f1",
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
  if (/\balgonquin\b|\bindigenous\b/.test(value)) return "Algonquin";
  if (/\bfrance\b|normandy|normandie|\bparis\b|\bmanche\b/.test(value)) return "France";
  if (/\bquebec\b|montreal|laval|longueuil|varennes|rimouski|repentigny|vercheres|louiseville|neuville|la prairie|laprairie|shefford|boucherville|maskinonge|chaudiere|ile d'orleans|ile jesus|ile sainte-therese|saint-/.test(value)) return "Québec / French";
  if (/\b(ireland|northern ireland|antrim|armagh|fermanagh|tyrone|donegal|galway|kerry|limerick|mayo|clare|kilkenny|tipperary|meath|kildare|wicklow|sligo|leitrim|roscommon|cavan|monaghan|offaly|laois|westmeath|longford|carlow|cork|wexford|dublin|derry|londonderry)\b/.test(value)) return "Ireland";
  if (/\bunited states\b|\busa\b|\bu\.s\./.test(value) || US_STATE.test(value)) return "United States";
  if (/\bengland\b|\bbritain\b|\bscotland\b|\bwales\b|united kingdom|\buk\b/.test(value) && !/new england/.test(value)) return "Britain";
  if (/\bgermany\b|\bgerman\b|\bprussia\b|\bbavaria\b|\bpalatinate\b/.test(value)) return "Germany";
  if (/\bbelgium\b|\bflanders\b/.test(value)) return "Belgium";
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

  function attribute(person, weight) {
    const origin = originFromPlace(person?.birthplace);
    add(origin, weight);
    return origin === "Undocumented" ? 0 : weight;
  }

  function walk(id, weight, seen) {
    if (weight <= 1e-12) return 0;
    const person = byId.get(id);
    if (!person || seen.has(id)) {
      add("Undocumented", weight);
      return 0;
    }
    const nextSeen = new Set(seen);
    nextSeen.add(id);
    const known = (parents.get(id) || []).filter((parentId) => !nextSeen.has(parentId));
    if (known.length === 0) return attribute(person, weight);
    const slots = Math.max(known.length, 2);
    const share = weight / slots;
    let documented = 0;
    for (const parentId of known) {
      const contributed = walk(parentId, share, nextSeen);
      documented += contributed > 1e-9 ? contributed : attribute(person, share);
    }
    if (slots > known.length) documented += attribute(person, share * (slots - known.length));
    return documented;
  }

  if (!byId.has(personId)) {
    return { slices: [], documentedShare: 0, documentedAncestors: 0 };
  }
  walk(personId, 1, new Set());
  const documented = [...weights.entries()].filter(([label, weight]) => label !== "Undocumented" && weight > 1e-9);
  const documentedShare = documented.reduce((sum, [, weight]) => sum + weight, 0);
  documented.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (documentedShare <= 0.0005) {
    return { slices: [], documentedShare: 0, documentedAncestors: 0 };
  }
  const normalized = documented.map(([label, weight]) => [label, weight / documentedShare]);
  const percents = tenths(normalized.map(([, weight]) => weight));
  return {
    slices: normalized.map(([label, share], index) => ({ label, share, percent: percents[index] })),
    documentedShare,
    documentedAncestors: documented.length,
  };
}
