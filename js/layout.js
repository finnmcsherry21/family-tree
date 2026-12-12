/**
 * Top-down family layout.
 *
 * Everyone joined by partnerships forms a "couple cluster" that is drawn as one row, so
 * partners always sit directly beside each other (former partners to the left). Each
 * couple's children hang directly below that couple. A cluster is placed under the
 * parents of one of its members; when another member's parents live elsewhere in the
 * tree, a routed line runs from those parents to that member. Rows follow generations,
 * so partners from different branches line up.
 */

import { isEndedStatus } from "./model.js";
import { analyzeLayout } from "./geometry.js";

export const LAYOUT = {
  cardW: 168,
  cardH: 64,
  pairGap: 40,
  sibGap: 22,
  unitGap: 40,
  genGap: 150,
  pad: 48,
};

const STEP_Y = LAYOUT.cardH + LAYOUT.genGap;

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
  const marriages = doc.marriages.filter((marriage) => marriage.spouses.every((id) => visible.has(id)) && marriage.spouses[0] !== marriage.spouses[1]);
  const parents = (id) => parentIdsOf(linkByChild.get(id), visible);
  const parentKey = (id) => parents(id).slice().sort().join("|");

  const marriagesOf = new Map(visiblePeople.map((person) => [person.id, []]));
  for (const marriage of marriages) {
    for (const id of marriage.spouses) marriagesOf.get(id).push(marriage);
  }
  const spouseIn = (marriage, id) => marriage.spouses.find((spouseId) => spouseId !== id);
  const marriageBetween = (a, b) => (marriagesOf.get(a) || []).find((marriage) => marriage.spouses.includes(b));

  // ---- Clusters: connected components of the partnership graph ----
  const clusterOf = new Map();
  const clusters = [];
  for (const person of visiblePeople) {
    if (clusterOf.has(person.id)) continue;
    const members = [];
    const queue = [person.id];
    const cluster = { id: clusters.length, members, row: [] };
    clusterOf.set(person.id, cluster);
    while (queue.length) {
      const id = queue.shift();
      members.push(id);
      for (const marriage of marriagesOf.get(id)) {
        const other = spouseIn(marriage, id);
        if (!clusterOf.has(other)) {
          clusterOf.set(other, cluster);
          queue.push(other);
        }
      }
    }
    members.sort((a, b) => order.get(a) - order.get(b));
    clusters.push(cluster);
  }

  // Row order inside a cluster: start from the person with the most partners; former partners
  // go left and current ones right, and partners of those people continue outward.
  for (const cluster of clusters) {
    if (cluster.members.length === 1) {
      cluster.row = cluster.members.slice();
      continue;
    }
    const center = cluster.members.slice().sort((a, b) => (
      marriagesOf.get(b).length - marriagesOf.get(a).length || order.get(a) - order.get(b)
    ))[0];
    // Insert each partner immediately beside the person they are with. A later partner on
    // the same side sits closest, which pushes an earlier one outward, so a couple stays
    // adjacent even when someone in the row has a third partner.
    const row = [center];
    const side = new Map([[center, 0]]);
    const queue = [center];
    while (queue.length) {
      const id = queue.shift();
      const next = marriagesOf.get(id)
        .map((marriage) => ({ other: spouseIn(marriage, id), ended: isEndedStatus(marriage.status) }))
        .filter((item) => !side.has(item.other))
        .sort((a, b) => Number(b.ended) - Number(a.ended) || order.get(a.other) - order.get(b.other));
      for (const item of next) {
        let s = side.get(id);
        if (s === 0) {
          const leftCount = row.filter((personId) => side.get(personId) < 0).length;
          const rightCount = row.length - 1 - leftCount;
          s = item.ended ? -1 : 1;
          if (s === 1 && rightCount > leftCount && !next.some((candidate) => candidate.ended && !side.has(candidate.other))) s = -1;
        }
        side.set(item.other, s);
        const index = row.indexOf(id);
        row.splice(s < 0 ? index : index + 1, 0, item.other);
        queue.push(item.other);
      }
    }
    cluster.row = row;
  }

  // ---- Generations: children below parents, partners on the same row ----
  const gen = new Map(visiblePeople.map((person) => [person.id, 0]));
  const clusterGen = (cluster) => Math.max(...cluster.members.map((id) => gen.get(id)));
  const setClusterGen = (cluster, value) => cluster.members.forEach((id) => gen.set(id, value));
  const childrenOf = new Map(visiblePeople.map((person) => [person.id, []]));
  for (const person of visiblePeople) for (const parentId of parents(person.id)) childrenOf.get(parentId).push(person.id);
  const limit = visiblePeople.length + 2;
  for (let pass = 0; pass < limit; pass += 1) {
    let changed = false;
    for (const cluster of clusters) {
      let value = clusterGen(cluster);
      for (const id of cluster.members) {
        for (const parentId of parents(id)) value = Math.max(value, gen.get(parentId) + 1);
      }
      if (value > limit) value = limit;
      if (cluster.members.some((id) => gen.get(id) !== value)) {
        setClusterGen(cluster, value);
        changed = true;
      }
    }
    if (!changed) break;
  }
  // Sit a couple one row above its deepest child, using the generations already settled
  // above. Doing this repeatedly ratchets the whole tree when one person has both a
  // shallow child and a much deeper descendant. One adjustment, then children are pushed
  // back below their parents.
  const baseGen = new Map(gen);
  for (const cluster of clusters) {
    let value = 0;
    for (const id of cluster.members) {
      for (const parentId of parents(id)) value = Math.max(value, (baseGen.get(parentId) ?? 0) + 1);
    }
    const kids = cluster.members.flatMap((id) => childrenOf.get(id));
    if (kids.length) value = Math.max(value, Math.max(...kids.map((id) => baseGen.get(id) ?? 0)) - 1);
    if (value > limit) value = limit;
    setClusterGen(cluster, value);
  }
  for (let pass = 0; pass < limit; pass += 1) {
    let changed = false;
    for (const cluster of clusters) {
      let value = clusterGen(cluster);
      for (const id of cluster.members) {
        for (const parentId of parents(id)) value = Math.max(value, gen.get(parentId) + 1);
      }
      if (value > limit) value = limit;
      if (cluster.members.some((id) => gen.get(id) !== value)) {
        setClusterGen(cluster, value);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // ---- Home: each cluster hangs under the parents of one member ----
  // Children are grouped by their parent set; a group belongs to the cluster of its parents.
  const homeOf = new Map(); // cluster -> member id placed under their parents
  for (const cluster of clusters) {
    const candidates = cluster.members.filter((id) => parents(id).length);
    if (!candidates.length) continue;
    candidates.sort((a, b) => {
      const gapA = clusterGen(cluster) - Math.max(...parents(a).map((id) => gen.get(id)));
      const gapB = clusterGen(cluster) - Math.max(...parents(b).map((id) => gen.get(id)));
      return gapA - gapB || order.get(a) - order.get(b);
    });
    homeOf.set(cluster, candidates[0]);
  }
  // Break any cycle of homes (only possible with inconsistent data).
  for (const cluster of clusters) {
    const seen = new Set();
    let current = cluster;
    while (current && homeOf.has(current)) {
      if (seen.has(current)) {
        homeOf.delete(current);
        break;
      }
      seen.add(current);
      current = clusterOf.get(parents(homeOf.get(current))[0]);
    }
  }

  let bias = null;
  const sortKey = (id) => (bias && bias.has(id) ? bias.get(id) : order.get(id) || 0);

  // Child groups of a cluster: one per distinct parent set among its members.
  function groupsOf(cluster) {
    const groups = new Map();
    for (const id of cluster.members) {
      for (const childId of childrenOf.get(id)) {
        const key = parentKey(childId);
        const parentIds = parents(childId);
        if (clusterOf.get(parentIds[0]) !== cluster) continue;
        if (!groups.has(key)) groups.set(key, { key, parentIds, childIds: [] });
        const group = groups.get(key);
        if (!group.childIds.includes(childId)) group.childIds.push(childId);
      }
    }
    for (const group of groups.values()) {
      group.childIds.sort((a, b) => sortKey(a) - sortKey(b) || order.get(a) - order.get(b));
      group.homed = group.childIds.filter((id) => homeOf.get(clusterOf.get(id)) === id);
      group.remote = group.childIds.filter((id) => homeOf.get(clusterOf.get(id)) !== id);
    }
    return [...groups.values()];
  }

  const slot = LAYOUT.cardW + LAYOUT.pairGap;
  function groupMid(cluster, group) {
    const xs = group.parentIds.map((id) => cluster.row.indexOf(id)).filter((index) => index >= 0);
    return xs.reduce((sum, index) => sum + index * slot + LAYOUT.cardW / 2, 0) / xs.length;
  }

  // ---- Measure ----
  const measureCache = new Map();
  function measure(cluster, stack = new Set()) {
    if (measureCache.has(cluster)) return measureCache.get(cluster);
    stack.add(cluster);
    const cardsW = cluster.row.length * LAYOUT.cardW + (cluster.row.length - 1) * LAYOUT.pairGap;
    const groups = groupsOf(cluster)
      .map((group) => {
        const kids = group.homed
          .map((id) => clusterOf.get(id))
          .filter((kid) => !stack.has(kid))
          .map((kid) => measure(kid, stack));
        const inner = kids.reduce((sum, kid) => sum + kid.w, 0) + LAYOUT.sibGap * Math.max(0, kids.length - 1);
        return { ...group, kids, w: kids.length ? inner : 0, mid: groupMid(cluster, group) };
      })
      .sort((a, b) => a.mid - b.mid);
    // Place each group centered under its parents, pushing right to avoid overlap, then
    // pull back left to keep the block centered when it ran over.
    const laid = groups.filter((group) => group.kids.length);
    let prevRight = -Infinity;
    for (const group of laid) {
      group.x = Math.max(group.mid - group.w / 2, prevRight + LAYOUT.unitGap);
      prevRight = group.x + group.w;
    }
    for (let i = laid.length - 1; i >= 0; i -= 1) {
      const group = laid[i];
      const nextLeft = i + 1 < laid.length ? laid[i + 1].x - LAYOUT.unitGap : Infinity;
      const want = group.mid - group.w / 2;
      group.x = Math.min(Math.max(group.x, want), nextLeft - group.w);
      if (i > 0) group.x = Math.max(group.x, laid[i - 1].x + laid[i - 1].w + LAYOUT.unitGap);
    }
    const minX = Math.min(0, ...laid.map((group) => group.x));
    const maxX = Math.max(cardsW, ...laid.map((group) => group.x + group.w));
    const node = { cluster, w: maxX - minX, rowX: -minX, groups, cardsW };
    stack.delete(cluster);
    measureCache.set(cluster, node);
    return node;
  }

  const cards = [];
  const lines = [];
  const cardAt = new Map();
  const pendingGroups = [];

  // ---- Place ----
  function place(node, left) {
    const { cluster } = node;
    const top = LAYOUT.pad + clusterGen(cluster) * STEP_Y;
    const rowLeft = left + node.rowX;
    cluster.row.forEach((id, index) => {
      const card = { id, x: rowLeft + index * slot, y: top };
      cards.push(card);
      cardAt.set(id, card);
    });
    for (let index = 0; index < cluster.row.length - 1; index += 1) {
      const marriage = marriageBetween(cluster.row[index], cluster.row[index + 1]);
      if (!marriage) continue;
      lines.push({
        x1: rowLeft + index * slot + LAYOUT.cardW,
        y1: top + LAYOUT.cardH / 2,
        x2: rowLeft + (index + 1) * slot,
        y2: top + LAYOUT.cardH / 2,
        kind: "union",
        dashed: isEndedStatus(marriage.status),
      });
    }
    node.groups.forEach((group, groupIndex) => {
      let kidX = left + node.rowX + (group.x ?? 0);
      for (const kid of group.kids) {
        place(kid, kidX);
        kidX += kid.w + LAYOUT.sibGap;
      }
      const couple = group.parentIds.filter((id) => cluster.row.includes(id)).length > 1;
      pendingGroups.push({ cluster, group, groupIndex, top, couple, midX: rowLeft + group.mid });
    });
  }

  // Find a height (moving up) whose horizontal span is not already used by another line.
  function freeY(y, x1, x2, step = -10) {
    for (let tries = 0; tries < 40; tries += 1) {
      const clash = lines.some((line) => line.y1 === line.y2 && Math.abs(line.y1 - y) < 9 &&
        Math.min(x2, Math.max(line.x1, line.x2)) - Math.max(x1, Math.min(line.x1, line.x2)) > -12);
      if (!clash) return y;
      y += step;
    }
    return y;
  }
  // Find an x (moving right) whose vertical span is not already used by another line.
  function freeX(x, y1, y2) {
    for (let tries = 0; tries < 40; tries += 1) {
      const clash = lines.some((line) => line.x1 === line.x2 && Math.abs(line.x1 - x) < 9 &&
        Math.min(y2, Math.max(line.y1, line.y2)) - Math.max(y1, Math.min(line.y1, line.y2)) > -2);
      if (!clash) return x;
      x += 10;
    }
    return x;
  }

  // Lines for each child group, drawn once every card is placed.
  function drawGroups() {
    const usedStems = new Map();
    const remoteJobs = [];
    for (const { group, groupIndex, top, couple, midX: baseMid } of pendingGroups) {
      const stemKey = `${top}:${Math.round(baseMid)}`;
      const shared = usedStems.get(stemKey) || 0;
      usedStems.set(stemKey, shared + 1);
      const midX = baseMid + shared * 24;
      const bottom = top + LAYOUT.cardH;
      // A couple's children drop from the middle of the line joining the couple.
      const stemTop = couple && shared === 0 ? top + LAYOUT.cardH / 2 : bottom;
      const busY = bottom + 34 + (groupIndex % 4) * 20;
      const local = group.homed.map((id) => cardAt.get(id)).filter(Boolean);
      const remote = group.remote.map((id) => cardAt.get(id)).filter(Boolean);
      if (local.length) {
        const centers = local.map((card) => card.x + LAYOUT.cardW / 2);
        const childTop = Math.min(...local.map((card) => card.y));
        lines.push({ x1: midX, y1: stemTop, x2: midX, y2: busY, kind: "stem", dashed: false });
        const busLeft = Math.min(midX, ...centers);
        const busRight = Math.max(midX, ...centers);
        if (busRight - busLeft > 0.5) lines.push({ x1: busLeft, y1: busY, x2: busRight, y2: busY, kind: "bus", dashed: false });
        local.forEach((card, index) => {
          const center = centers[index];
          if (card.y > childTop + 1) {
            lines.push({ x1: center, y1: busY, x2: center, y2: card.y, kind: "stem", dashed: false });
          } else {
            lines.push({ x1: center, y1: busY, x2: center, y2: childTop, kind: "stem", dashed: false });
          }
        });
      }
      // Children placed beside a partner elsewhere: route a line from these parents to them.
      for (const card of remote) remoteJobs.push({ card, midX, bottom, busY: local.length ? busY : null, stemTop });
    }
    for (const { card, midX, bottom, busY, stemTop } of remoteJobs) {
      // Preferred: carry on down the parents' own stem, then across to the child.
      const cx0 = freeX(card.x + LAYOUT.cardW / 2 + 24, card.y - LAYOUT.genGap, card.y);
      // Cross-branch lines run along the top of the gap, well away from the children's cards.
      const laneY0 = freeY(card.y - LAYOUT.genGap + 16, Math.min(midX, cx0), Math.max(midX, cx0), 10);
      // The lane sits above the parents' bus, so it branches straight off their stem.
      const hasStem = busY != null && laneY0 > stemTop && laneY0 < busY;
      const clear = hasStem || freeX(midX, stemTop + 1, laneY0) === midX;
      if (clear) {
        if (!hasStem) lines.push({ x1: midX, y1: stemTop, x2: midX, y2: laneY0, kind: "stem", dashed: false });
        if (Math.abs(cx0 - midX) > 0.5) lines.push({ x1: midX, y1: laneY0, x2: cx0, y2: laneY0, kind: "bus", dashed: false });
        lines.push({ x1: cx0, y1: laneY0, x2: cx0, y2: card.y, kind: "stem", dashed: false });
        continue;
      }
      const x0 = freeX(midX + 30, bottom, card.y);
      const laneY = freeY(card.y - LAYOUT.genGap + 16, Math.min(x0, cx0), Math.max(x0, cx0), 10);
      lines.push({ x1: x0, y1: bottom, x2: x0, y2: laneY, kind: "stem", dashed: false });
      if (Math.abs(cx0 - x0) > 0.5) lines.push({ x1: x0, y1: laneY, x2: cx0, y2: laneY, kind: "bus", dashed: false });
      lines.push({ x1: cx0, y1: laneY, x2: cx0, y2: card.y, kind: "stem", dashed: false });
    }
  }

  // Partners that could not sit side by side (someone with three or more partners).
  function addExternalLinks() {
    const lanes = new Map();
    for (const marriage of marriages) {
      const [a, b] = marriage.spouses;
      const cardA = cardAt.get(a);
      const cardB = cardAt.get(b);
      if (!cardA || !cardB) continue;
      const sameRow = Math.abs(cardA.y - cardB.y) < 2;
      if (sameRow && Math.abs(Math.abs(cardA.x - cardB.x) - slot) < 1) continue;
      const dashed = isEndedStatus(marriage.status);
      const row = Math.round(Math.min(cardA.y, cardB.y));
      const lane = lanes.get(row) || 0;
      lanes.set(row, lane + 1);
      const laneY = row + LAYOUT.cardH + 14 + lane * 12;
      const shift = lane * 8;
      const x1 = cardA.x + (cardA.x < cardB.x ? LAYOUT.cardW - 12 - shift : 12 + shift);
      const x2 = cardB.x + (cardB.x < cardA.x ? LAYOUT.cardW - 12 - shift : 12 + shift);
      lines.push({ x1, y1: cardA.y + LAYOUT.cardH, x2: x1, y2: laneY, kind: "external", dashed });
      lines.push({ x1, y1: laneY, x2, y2: laneY, kind: "external", dashed });
      lines.push({ x1: x2, y1: laneY, x2, y2: cardB.y + LAYOUT.cardH, kind: "external", dashed });
    }
  }

  const roots = clusters.filter((cluster) => !homeOf.has(cluster));

  function layoutRoots(rootList) {
    cards.length = 0;
    lines.length = 0;
    cardAt.clear();
    pendingGroups.length = 0;
    measureCache.clear();
    let cursor = LAYOUT.pad;
    for (const cluster of rootList) {
      const node = measure(cluster);
      place(node, cursor);
      cursor += node.w + LAYOUT.unitGap * 2;
    }
    // Anything unreachable (cyclic data) goes at the far right.
    for (const person of visiblePeople) {
      if (cardAt.has(person.id)) continue;
      const card = { id: person.id, x: cursor, y: LAYOUT.pad + gen.get(person.id) * STEP_Y };
      cards.push(card);
      cardAt.set(person.id, card);
      cursor += LAYOUT.cardW + LAYOUT.unitGap;
    }
    drawGroups();
    addExternalLinks();
    let width = LAYOUT.pad * 2;
    let height = LAYOUT.pad * 2 + LAYOUT.cardH;
    for (const card of cards) {
      width = Math.max(width, card.x + LAYOUT.cardW + LAYOUT.pad);
      height = Math.max(height, card.y + LAYOUT.cardH + LAYOUT.pad);
    }
    for (const line of lines) {
      width = Math.max(width, line.x1 + LAYOUT.pad, line.x2 + LAYOUT.pad);
      height = Math.max(height, line.y1 + LAYOUT.pad, line.y2 + LAYOUT.pad);
    }
    return {
      width: Math.max(width, 320),
      height: Math.max(height, 240),
      cards: cards.map((card) => ({ ...card })),
      lines: lines.map(({ remote, ...line }) => ({ ...line })),
    };
  }

  // Members of a root's whole subtree, for ordering roots near the relatives they connect to.
  function subtreeMembers(cluster, seen = new Set(), out = []) {
    if (seen.has(cluster)) return out;
    seen.add(cluster);
    out.push(...cluster.members);
    for (const group of groupsOf(cluster)) {
      for (const id of group.homed) subtreeMembers(clusterOf.get(id), seen, out);
    }
    return out;
  }
  // The focus person's own family is laid out first: their parents' and grandparents' links
  // across branches pull much harder than anyone else's.
  const weightOf = new Map();
  if (doc.focusId && visible.has(doc.focusId)) {
    weightOf.set(doc.focusId, 40);
    for (const parentId of parents(doc.focusId)) {
      weightOf.set(parentId, 40);
      for (const grand of parents(parentId)) weightOf.set(grand, 10);
    }
  }
  // People linked across the tree: a member placed away from their parents, and those parents.
  const remotePartners = new Map(visiblePeople.map((person) => [person.id, []]));
  for (const cluster of clusters) {
    for (const id of cluster.members) {
      if (homeOf.get(cluster) === id || !parents(id).length) continue;
      const weight = weightOf.get(id) || 1;
      for (const parentId of parents(id)) {
        remotePartners.get(id).push({ other: parentId, weight });
        remotePartners.get(parentId).push({ other: id, weight });
      }
    }
  }
  function pullOf(id, pos) {
    const links = remotePartners.get(id).filter((link) => pos.has(link.other));
    if (!links.length) return null;
    const total = links.reduce((sum, link) => sum + link.weight, 0);
    const spouse = links.reduce((sum, link) => sum + pos.get(link.other) * link.weight, 0) / total;
    return { value: (pos.get(id) + spouse) / 2, weight: total };
  }
  function averagePull(members, pos) {
    let sum = 0;
    let total = 0;
    for (const id of members) {
      const pull = pullOf(id, pos);
      if (!pull) continue;
      sum += pull.value * pull.weight;
      total += pull.weight;
    }
    return total ? sum / total : null;
  }
  // How far the focus family's cross-branch lines run, weighted.
  function priorityDistance(pos) {
    let distance = 0;
    for (const [id, links] of remotePartners) {
      for (const link of links) {
        if (link.weight > 1 && pos.has(id) && pos.has(link.other)) distance += Math.abs(pos.get(id) - pos.get(link.other)) * link.weight;
      }
    }
    return distance / 2;
  }

  let rootList = roots.slice().sort((a, b) => order.get(a.members[0]) - order.get(b.members[0]));
  let best = null;
  for (let pass = 0; pass < 10; pass += 1) {
    const layout = layoutRoots(rootList);
    const stats = analyzeLayout(layout, LAYOUT.cardW, LAYOUT.cardH);
    const pos = new Map(layout.cards.map((card) => [card.id, card.x + LAYOUT.cardW / 2]));
    const score = stats.cardOverlaps * 1e7 + stats.collinearOverlaps * 1e5 + stats.crossings * 10 + priorityDistance(pos) / 40 + layout.width / 1e5;
    if (!best || score < best.score) best = { layout, score };
    // A current couple swaps sides when that brings a partner nearer their own parents.
    for (const cluster of clusters) {
      if (cluster.row.length !== 2) continue;
      const marriage = marriageBetween(cluster.row[0], cluster.row[1]);
      if (!marriage || isEndedStatus(marriage.status)) continue;
      const home = homeOf.get(cluster);
      const other = cluster.row.find((id) => id !== home);
      const theirParents = parents(other).filter((id) => pos.has(id));
      if (!home || !theirParents.length) continue;
      const target = theirParents.reduce((sum, id) => sum + pos.get(id), 0) / theirParents.length;
      cluster.row = target < pos.get(home) ? [other, home] : [home, other];
    }
    bias = new Map();
    for (const id of visible) {
      const pull = pullOf(id, pos);
      bias.set(id, pull ? pull.value : pos.get(id));
    }
    // A child's sort position follows the pull of its whole subtree.
    for (const cluster of clusters) {
      const value = averagePull(subtreeMembers(cluster), pos);
      const home = homeOf.get(cluster);
      if (home && value != null) bias.set(home, value);
    }
    rootList = rootList.slice().sort((a, b) => {
      const pull = (cluster) => {
        const members = subtreeMembers(cluster);
        return averagePull(members, pos) ?? pos.get(members[0]) ?? 0;
      };
      return pull(a) - pull(b) || order.get(a.members[0]) - order.get(b.members[0]);
    });
  }

  return best.layout;
}
