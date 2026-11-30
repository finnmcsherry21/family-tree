/**
 * Top-down family layout.
 * Spouses sit side by side. Former partners sit to the left.
 * Children are placed under the couple, in source order.
 */

import { isEndedStatus } from "./model.js";
import { analyzeLayout } from "./geometry.js";

export const LAYOUT = {
  cardW: 168,
  cardH: 64,
  pairGap: 14,
  sibGap: 22,
  unitGap: 40,
  genGap: 108,
  pad: 48,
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
    if (!aHas && !bHas) {
      const tiedToBlood = (id) => (marriagesOf.get(id) || []).some((item) => (
        item !== marriage && item.spouses.some((spouseId) => spouseId !== id && parents(spouseId).length > 0)
      ));
      const aTied = tiedToBlood(a);
      const bTied = tiedToBlood(b);
      if (aTied !== bTied) return aTied ? b : a;
    }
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
    items.sort((a, b) => Number(b.ended) - Number(a.ended) || sortKey(a.personId) - sortKey(b.personId) || (order.get(a.personId) - order.get(b.personId)));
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
    for (const group of list) {
      group.childIds.sort((a, b) => sortKey(a) - sortKey(b) || (order.get(a) - order.get(b)));
    }
    list.sort((a, b) => {
      const aEnded = a.marriageId ? isEndedStatus(marriages.find((item) => item.id === a.marriageId)?.status) : false;
      const bEnded = b.marriageId ? isEndedStatus(marriages.find((item) => item.id === b.marriageId)?.status) : false;
      if (aEnded !== bEnded) return Number(bEnded) - Number(aEnded);
      return sortKey(a.otherId) - sortKey(b.otherId);
    });
    return list;
  }

  let bias = null;
  function sortKey(id) {
    if (bias && bias.has(id)) return bias.get(id);
    return order.get(id) || 0;
  }

  function foreignSpouses(id) {
    const found = [];
    for (const marriage of marriagesOf.get(id) || []) {
      const other = marriage.spouses.find((spouseId) => spouseId !== id);
      if (!other || !visible.has(other)) continue;
      if (hostOf.get(id) === other || hostOf.get(other) === id) continue;
      found.push(other);
    }
    return found;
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
    const usedStems = [];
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
      let midX = parentCards.reduce((sum, item) => sum + item.x + LAYOUT.cardW / 2, 0) / parentCards.length;
      // Two groups can hang from the same card (a child with one listed parent and a child whose
      // other parent is drawn elsewhere). Nudge later stems sideways so they do not overlap.
      const shared = usedStems.filter((x) => Math.abs(x - midX) < 1).length;
      usedStems.push(midX);
      midX += shared * 24;
      const groupIndex = node.groups.indexOf(group);
      const busY = top + LAYOUT.cardH + 48 + groupIndex * 16;
      lines.push({ x1: midX, y1: top + LAYOUT.cardH, x2: midX, y2: busY, kind: "stem", dashed: false });
      if (centers.length) {
        const busLeft = Math.min(midX, ...centers);
        const busRight = Math.max(midX, ...centers);
        if (busRight !== busLeft) {
          lines.push({ x1: busLeft, y1: busY, x2: busRight, y2: busY, kind: "bus", dashed: false });
        }
        centers.forEach((center) => {
          lines.push({ x1: center, y1: busY, x2: center, y2: childTop, kind: "stem", dashed: false });
        });
      }
      cursor += group.w + LAYOUT.unitGap;
    }
  }

  function subtreeMembers(anchorId, seen = new Set(), members = []) {
    if (seen.has(anchorId)) return members;
    seen.add(anchorId);
    members.push(anchorId);
    for (const satellite of satellitesOf(anchorId)) {
      if (!seen.has(satellite.personId)) {
        seen.add(satellite.personId);
        members.push(satellite.personId);
      }
    }
    for (const group of childGroups(anchorId)) {
      for (const childId of group.childIds) subtreeMembers(childId, seen, members);
    }
    return members;
  }

  function foreignPull(id, pos) {
    const xs = foreignSpouses(id).map((spouseId) => pos.get(spouseId)).filter((value) => value != null);
    if (!xs.length) return null;
    const spouse = xs.reduce((sum, value) => sum + value, 0) / xs.length;
    const own = pos.get(id);
    return own == null ? spouse : (own + spouse) / 2;
  }

  function layoutRoots(rootIds) {
    cards.length = 0;
    lines.length = 0;
    placed.clear();
    measureCache.clear();
    let cursor = LAYOUT.pad;
    let width = LAYOUT.pad * 2;
    let height = LAYOUT.pad * 2 + LAYOUT.cardH;
    for (const id of rootIds) {
      const node = measure(id);
      place(node, cursor, LAYOUT.pad);
      cursor += node.w + LAYOUT.unitGap * 2;
      width = Math.max(width, cursor);
    }
    for (const card of cards) {
      height = Math.max(height, card.y + LAYOUT.cardH + LAYOUT.pad);
      width = Math.max(width, card.x + LAYOUT.cardW + LAYOUT.pad);
    }
    addExternalLinks();
    for (const line of lines) {
      width = Math.max(width, line.x1, line.x2, LAYOUT.pad);
      height = Math.max(height, line.y1, line.y2, LAYOUT.pad);
    }
    return {
      width: Math.max(width, 320),
      height: Math.max(height, 240),
      cards: cards.map((card) => ({ ...card })),
      lines: lines.map((line) => ({ ...line })),
    };
  }

  function addExternalLinks() {
    const pending = [];
    for (const marriage of marriages) {
      const [a, b] = marriage.spouses;
      const cardA = cards.find((card) => card.id === a);
      const cardB = cards.find((card) => card.id === b);
      if (!cardA || !cardB) continue;
      const sameRow = Math.abs(cardA.y - cardB.y) < 2;
      const left = cardA.x <= cardB.x ? cardA : cardB;
      const right = left === cardA ? cardB : cardA;
      const gap = right.x - (left.x + LAYOUT.cardW);
      const blocked = cards.some((card) => Math.abs(card.y - left.y) < 2 && card.x > left.x + 1 && card.x < right.x - 1);
      const beside = sameRow && !blocked && gap >= -1 && gap <= LAYOUT.pairGap + 2;
      if (beside) continue;
      const near = sameRow && !blocked && gap > 0 && gap < 56;
      const dashed = isEndedStatus(marriage.status);
      if (near) {
        lines.push({
          x1: left.x + LAYOUT.cardW,
          y1: left.y + LAYOUT.cardH,
          x2: right.x,
          y2: left.y + LAYOUT.cardH,
          kind: "external",
          dashed,
        });
        continue;
      }
      pending.push({ cardA, cardB, dashed });
    }
    const lanes = new Map();
    for (const item of pending) {
      const row = Math.round(Math.min(item.cardA.y, item.cardB.y));
      const lane = lanes.get(row) || 0;
      lanes.set(row, lane + 1);
      const laneY = row + LAYOUT.cardH + 14 + lane * 12;
      const shift = lane * 8;
      const x1 = item.cardA.x + (item.cardA.x < item.cardB.x ? LAYOUT.cardW - 12 - shift : 12 + shift);
      const x2 = item.cardB.x + (item.cardB.x < item.cardA.x ? LAYOUT.cardW - 12 - shift : 12 + shift);
      lines.push({ x1, y1: item.cardA.y + LAYOUT.cardH, x2: x1, y2: laneY, kind: "external", dashed: item.dashed });
      lines.push({ x1, y1: laneY, x2, y2: laneY, kind: "external", dashed: item.dashed });
      lines.push({ x1: x2, y1: laneY, x2, y2: item.cardB.y + LAYOUT.cardH, kind: "external", dashed: item.dashed });
    }
  }

  function finishLooseCards(layout) {
    const seen = new Set(layout.cards.map((card) => card.id));
    let extraX = layout.width;
    for (const id of visible) {
      if (seen.has(id)) continue;
      layout.cards.push({ id, x: extraX, y: LAYOUT.pad });
      extraX += LAYOUT.cardW + LAYOUT.unitGap;
      layout.width = extraX + LAYOUT.pad;
    }
    return layout;
  }

  let rootList = roots.slice();
  let best = null;
  for (let pass = 0; pass < 6; pass += 1) {
    const layout = finishLooseCards(layoutRoots(rootList));
    const stats = analyzeLayout(layout, LAYOUT.cardW, LAYOUT.cardH);
    const score = stats.collinearOverlaps * 1000 + stats.crossings;
    if (!best || score < best.score) best = { layout, score };
    const pos = new Map(layout.cards.map((card) => [card.id, card.x + LAYOUT.cardW / 2]));
    bias = new Map();
    for (const id of visible) {
      const pull = foreignPull(id, pos);
      bias.set(id, pull == null ? (pos.get(id) ?? sortKey(id)) : pull);
    }
    rootList = rootList.slice().sort((a, b) => {
      const membersA = subtreeMembers(a);
      const membersB = subtreeMembers(b);
      const pullOf = (members) => {
        const pulls = members.map((id) => foreignPull(id, pos)).filter((value) => value != null);
        if (pulls.length) return pulls.reduce((sum, value) => sum + value, 0) / pulls.length;
        return pos.get(members[0]) ?? 0;
      };
      return pullOf(membersA) - pullOf(membersB) || (order.get(a) - order.get(b));
    });
  }

  return best.layout;
}
