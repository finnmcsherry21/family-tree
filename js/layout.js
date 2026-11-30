/**
 * Top-down family layout.
 * Spouses sit side by side. Former partners sit to the left.
 * Children are placed under the couple, in source order.
 */

import { isEndedStatus } from "./model.js";

export const LAYOUT = {
  cardW: 184,
  cardH: 76,
  pairGap: 14,
  sibGap: 22,
  unitGap: 36,
  genGap: 78,
  pad: 36,
};

function parentIdsOf(link, visible) {
  if (!link) return [];
  return link.parentIds.filter((id) => visible.has(id));
}

export function layoutTree(doc, options = {}) {
  const includeUnconfirmed = options.includeUnconfirmed === true;
  const visiblePeople = doc.people.filter((person) => includeUnconfirmed || person.confirmed !== false);
  const visible = new Set(visiblePeople.map((person) => person.id));
  const order = new Map(doc.people.map((person, index) => [person.id, index]));
  const linkByChild = new Map();
  for (const link of doc.childLinks) {
    if (visible.has(link.childId)) linkByChild.set(link.childId, link);
  }
  const marriages = doc.marriages.filter((marriage) => marriage.spouses.every((id) => visible.has(id)));

  const parents = (id) => parentIdsOf(linkByChild.get(id), visible);

  function anchorOf(marriage) {
    const [a, b] = marriage.spouses;
    const aHas = parents(a).length > 0;
    const bHas = parents(b).length > 0;
    if (aHas !== bHas) return aHas ? a : b;
    return a < b ? a : b;
  }

  const marriagesOf = new Map();
  for (const person of visiblePeople) marriagesOf.set(person.id, []);
  for (const marriage of marriages) {
    for (const id of marriage.spouses) marriagesOf.get(id)?.push(marriage);
  }

  function attachAnchor(id) {
    const candidates = (marriagesOf.get(id) || [])
      .map((marriage) => ({ marriage, anchor: anchorOf(marriage), ended: isEndedStatus(marriage.status) }))
      .filter((item) => item.anchor !== id && parents(item.anchor).length >= 0);
    const parentlessSide = candidates.filter((item) => parents(id).length === 0 && item.anchor !== id);
    if (!parentlessSide.length || parents(id).length) return null;
    parentlessSide.sort((a, b) => Number(a.ended) - Number(b.ended) || (order.get(a.anchor) - order.get(b.anchor)));
    return parentlessSide[0].anchor;
  }

  const hostOf = new Map();
  for (const person of visiblePeople) {
    if (parents(person.id).length) continue;
    const host = attachAnchor(person.id);
    if (host) hostOf.set(person.id, host);
  }

  function satellitesOf(anchorId) {
    const items = [];
    for (const [personId, host] of hostOf) {
      if (host !== anchorId) continue;
      const marriage = (marriagesOf.get(anchorId) || []).find((item) => item.spouses.includes(personId));
      items.push({
        personId,
        marriage,
        ended: marriage ? isEndedStatus(marriage.status) : false,
      });
    }
    items.sort((a, b) => Number(b.ended) - Number(a.ended) || (order.get(a.personId) - order.get(b.personId)));
    return items;
  }

  function childGroups(anchorId) {
    const groups = new Map();
    for (const link of doc.childLinks) {
      if (!visible.has(link.childId)) continue;
      if (!link.parentIds.includes(anchorId)) continue;
      const others = link.parentIds.filter((id) => id !== anchorId && visible.has(id));
      if (others.length) {
        const other = others[0];
        if (hostOf.get(anchorId) === other) continue;
        if (hostOf.get(other) !== anchorId) {
          const marriage = marriages.find((item) => item.spouses.includes(anchorId) && item.spouses.includes(other));
          const owner = marriage ? anchorOf(marriage) : (anchorId < other ? anchorId : other);
          if (owner !== anchorId) continue;
        }
      }
      const key = others.length ? (link.marriageId || `pair:${[anchorId, ...others].sort().join(":")}`) : `single:${anchorId}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          marriageId: link.marriageId || "",
          otherId: others[0] || "",
          childIds: [],
        });
      }
      groups.get(key).childIds.push(link.childId);
    }
    const list = [...groups.values()];
    list.sort((a, b) => {
      const aEnded = a.marriageId ? isEndedStatus(marriages.find((item) => item.id === a.marriageId)?.status) : false;
      const bEnded = b.marriageId ? isEndedStatus(marriages.find((item) => item.id === b.marriageId)?.status) : false;
      return Number(bEnded) - Number(aEnded);
    });
    return list;
  }

  const measureCache = new Map();
  const stack = new Set();

  function measure(anchorId) {
    if (measureCache.has(anchorId)) return measureCache.get(anchorId);
    if (stack.has(anchorId)) {
      return { id: anchorId, w: LAYOUT.cardW, sats: [], groups: [], cardsW: LAYOUT.cardW, groupsW: 0 };
    }
    stack.add(anchorId);
    const sats = satellitesOf(anchorId);
    const groups = childGroups(anchorId).map((group) => {
      const kids = group.childIds.map((childId) => measure(childId));
      const inner = kids.reduce((sum, kid) => sum + kid.w, 0) + LAYOUT.sibGap * Math.max(0, kids.length - 1);
      return { ...group, kids, w: Math.max(inner, LAYOUT.cardW) };
    });
    const cards = 1 + sats.length;
    const cardsW = cards * LAYOUT.cardW + Math.max(0, cards - 1) * LAYOUT.pairGap;
    const groupsW = groups.reduce((sum, group) => sum + group.w, 0) + LAYOUT.unitGap * Math.max(0, groups.length - 1);
    const node = {
      id: anchorId,
      w: Math.max(cardsW, groupsW, LAYOUT.cardW),
      sats,
      groups,
      cardsW,
      groupsW,
    };
    measureCache.set(anchorId, node);
    stack.delete(anchorId);
    return node;
  }

  const roots = visiblePeople
    .map((person) => person.id)
    .filter((id) => !parents(id).length && !hostOf.has(id));
  roots.sort((a, b) => (order.get(a) || 0) - (order.get(b) || 0));
  const rootNodes = roots.map((id) => measure(id));

  const cards = [];
  const lines = [];
  const placed = new Set();

  function place(node, left, top) {
    const rowLeft = left + (node.w - node.cardsW) / 2;
    const ended = node.sats.filter((item) => item.ended);
    const current = node.sats.filter((item) => !item.ended);
    const sequence = [...ended, { personId: node.id, marriage: null, ended: false }, ...current];
    const row = [];
    sequence.forEach((item, index) => {
      const x = rowLeft + index * (LAYOUT.cardW + LAYOUT.pairGap);
      row.push({ ...item, x, y: top });
      cards.push({ id: item.personId, x, y: top });
      placed.add(item.personId);
    });
    for (let index = 0; index < row.length - 1; index += 1) {
      const leftCard = row[index];
      const rightCard = row[index + 1];
      const marriage = leftCard.marriage || rightCard.marriage;
      const y = top + LAYOUT.cardH;
      lines.push({
        x1: leftCard.x + LAYOUT.cardW,
        y1: y,
        x2: rightCard.x,
        y2: y,
        kind: "union",
        dashed: marriage ? isEndedStatus(marriage.status) : false,
      });
    }

    if (!node.groups.length) return;
    const groupsLeft = left + (node.w - node.groupsW) / 2;
    let cursor = groupsLeft;
    const childTop = top + LAYOUT.cardH + LAYOUT.genGap;
    for (const group of node.groups) {
      let kidX = cursor;
      const centers = [];
      for (const kid of group.kids) {
        place(kid, kidX, childTop);
        const anchorCard = cards.find((card) => card.id === kid.id);
        centers.push(anchorCard ? anchorCard.x + LAYOUT.cardW / 2 : kidX + LAYOUT.cardW / 2);
        kidX += kid.w + LAYOUT.sibGap;
      }
      const other = row.find((item) => item.personId === group.otherId);
      const anchor = row.find((item) => item.personId === node.id);
      const parentCards = [anchor, other].filter(Boolean);
      const midX = parentCards.reduce((sum, item) => sum + item.x + LAYOUT.cardW / 2, 0) / parentCards.length;
      const busY = top + LAYOUT.cardH + LAYOUT.genGap / 2;
      const marriage = marriages.find((item) => item.id === group.marriageId);
      const dashed = marriage ? isEndedStatus(marriage.status) : false;
      lines.push({ x1: midX, y1: top + LAYOUT.cardH, x2: midX, y2: busY, kind: "stem", dashed });
      if (centers.length) {
        const busLeft = Math.min(midX, ...centers);
        const busRight = Math.max(midX, ...centers);
        if (busRight !== busLeft) {
          lines.push({ x1: busLeft, y1: busY, x2: busRight, y2: busY, kind: "bus", dashed });
        }
        centers.forEach((center) => {
          lines.push({ x1: center, y1: busY, x2: center, y2: childTop, kind: "stem", dashed });
        });
      }
      cursor += group.w + LAYOUT.unitGap;
    }
  }

  let cursor = LAYOUT.pad;
  let width = LAYOUT.pad * 2;
  let height = LAYOUT.pad * 2 + LAYOUT.cardH;
  for (const node of rootNodes) {
    place(node, cursor, LAYOUT.pad);
    cursor += node.w + LAYOUT.unitGap * 2;
    width = Math.max(width, cursor);
  }
  for (const card of cards) {
    height = Math.max(height, card.y + LAYOUT.cardH + LAYOUT.pad);
    width = Math.max(width, card.x + LAYOUT.cardW + LAYOUT.pad);
  }

  for (const marriage of marriages) {
    const [a, b] = marriage.spouses;
    const cardA = cards.find((card) => card.id === a);
    const cardB = cards.find((card) => card.id === b);
    if (!cardA || !cardB) continue;
    const adjacent = Math.abs(cardA.y - cardB.y) < 2 && Math.abs(cardA.x - cardB.x) <= LAYOUT.cardW + LAYOUT.pairGap + 2;
    if (adjacent) continue;
    const y = Math.max(cardA.y, cardB.y) + LAYOUT.cardH + 16;
    lines.push({
      x1: cardA.x + LAYOUT.cardW / 2,
      y1: cardA.y + LAYOUT.cardH,
      x2: cardA.x + LAYOUT.cardW / 2,
      y2: y,
      kind: "external",
      dashed: isEndedStatus(marriage.status),
    });
    lines.push({
      x1: cardA.x + LAYOUT.cardW / 2,
      y1: y,
      x2: cardB.x + LAYOUT.cardW / 2,
      y2: y,
      kind: "external",
      dashed: isEndedStatus(marriage.status),
    });
    lines.push({
      x1: cardB.x + LAYOUT.cardW / 2,
      y1: y,
      x2: cardB.x + LAYOUT.cardW / 2,
      y2: cardB.y + LAYOUT.cardH,
      kind: "external",
      dashed: isEndedStatus(marriage.status),
    });
  }

  const missing = [...visible].filter((id) => !placed.has(id));
  let extraX = width;
  for (const id of missing) {
    cards.push({ id, x: extraX, y: LAYOUT.pad });
    extraX += LAYOUT.cardW + LAYOUT.unitGap;
    width = extraX + LAYOUT.pad;
    placed.add(id);
  }

  return { width: Math.max(width, 320), height: Math.max(height, 240), cards, lines };
}
