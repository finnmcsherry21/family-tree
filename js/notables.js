import { relationTo } from "./relation.js";

export const NOTABLE_GROUPS = [
  { id: "all", label: "All" },
  { id: "renaissance", label: "Renaissance Printers" },
  { id: "new-france", label: "Pioneers & New France" },
  { id: "military", label: "Military" },
  { id: "frontier", label: "Frontier" },
  { id: "modern", label: "Modern" },
];

export function notableCards(doc, notables, focusId, group = "all") {
  const ids = new Set((doc?.people || []).map((person) => person.id));
  return (notables || [])
    .filter((item) => item && ids.has(item.id))
    .filter((item) => group === "all" || item.group === group)
    .map((item) => ({
      id: item.id,
      name: item.name,
      years: item.years,
      category: item.category,
      group: item.group,
      bio: item.bio,
      relation: relationTo(doc, item.id, focusId),
    }));
}
