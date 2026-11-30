/**
 * Axis-aligned connector geometry: overlaps, crossings, and hop-over arcs.
 */

const EPS = 0.75;

export function normalizeSegment(line) {
  const x1 = line.x1;
  const y1 = line.y1;
  const x2 = line.x2;
  const y2 = line.y2;
  const dx = Math.abs(x1 - x2);
  const dy = Math.abs(y1 - y2);
  if (dx <= EPS && dy <= EPS) {
    return { orientation: "point", x1, y1, x2, y2, kind: line.kind, dashed: line.dashed };
  }
  if (dx <= EPS) {
    return {
      orientation: "v",
      x: (x1 + x2) / 2,
      a: Math.min(y1, y2),
      b: Math.max(y1, y2),
      x1, y1, x2, y2,
      kind: line.kind,
      dashed: line.dashed,
    };
  }
  if (dy <= EPS) {
    return {
      orientation: "h",
      y: (y1 + y2) / 2,
      a: Math.min(x1, x2),
      b: Math.max(x1, x2),
      x1, y1, x2, y2,
      kind: line.kind,
      dashed: line.dashed,
    };
  }
  return { orientation: "d", x1, y1, x2, y2, kind: line.kind, dashed: line.dashed };
}

function overlapLength(a1, a2, b1, b2) {
  return Math.min(a2, b2) - Math.max(a1, b1);
}

export function analyzeLayout(layout, cardW, cardH) {
  const cards = layout.cards || [];
  const segments = (layout.lines || []).map(normalizeSegment);
  let cardOverlaps = 0;
  for (let i = 0; i < cards.length; i += 1) {
    for (let j = i + 1; j < cards.length; j += 1) {
      const a = cards[i];
      const b = cards[j];
      const overlapX = Math.min(a.x + cardW, b.x + cardW) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.y + cardH, b.y + cardH) - Math.max(a.y, b.y);
      if (overlapX > 0.5 && overlapY > 0.5) cardOverlaps += 1;
    }
  }

  let collinearOverlaps = 0;
  let crossings = 0;
  const hops = segments.map(() => []);
  for (let i = 0; i < segments.length; i += 1) {
    for (let j = i + 1; j < segments.length; j += 1) {
      const a = segments[i];
      const b = segments[j];
      if (a.orientation === "h" && b.orientation === "h" && Math.abs(a.y - b.y) <= EPS) {
        if (overlapLength(a.a, a.b, b.a, b.b) > EPS) collinearOverlaps += 1;
      } else if (a.orientation === "v" && b.orientation === "v" && Math.abs(a.x - b.x) <= EPS) {
        if (overlapLength(a.a, a.b, b.a, b.b) > EPS) collinearOverlaps += 1;
      } else if (a.orientation === "h" && b.orientation === "v") {
        if (crosses(a, b)) {
          crossings += 1;
          hops[j].push(a.y);
        }
      } else if (a.orientation === "v" && b.orientation === "h") {
        if (crosses(b, a)) {
          crossings += 1;
          hops[i].push(b.y);
        }
      }
    }
  }

  return { cardOverlaps, collinearOverlaps, crossings, segments, hops };
}

function crosses(horizontal, vertical) {
  return vertical.x > horizontal.a + EPS &&
    vertical.x < horizontal.b - EPS &&
    horizontal.y > vertical.a + EPS &&
    horizontal.y < vertical.b - EPS;
}

function round(value) {
  return Math.round(value * 100) / 100;
}

export function connectorPaths(lines) {
  const { segments, hops } = analyzeLayout({ cards: [], lines }, 1, 1);
  return segments.map((segment, index) => {
    const dashed = Boolean(segment.dashed);
    const kind = segment.kind || "";
    if (segment.orientation === "v" && hops[index].length) {
      const downward = segment.y2 >= segment.y1;
      const yStart = downward ? segment.a : segment.b;
      const yEnd = downward ? segment.b : segment.a;
      const direction = downward ? 1 : -1;
      const marks = [...new Set(hops[index].map((y) => round(y)))].sort((a, b) => (a - b) * direction);
      let d = `M ${round(segment.x)} ${round(yStart)}`;
      let cursor = yStart;
      for (const mark of marks) {
        let radius = 6;
        const roomBefore = Math.abs(mark - cursor);
        const roomAfter = Math.abs(yEnd - mark);
        radius = Math.min(radius, roomBefore - 1, roomAfter - 1);
        if (radius < 3) continue;
        const before = mark - direction * radius;
        const after = mark + direction * radius;
        d += ` L ${round(segment.x)} ${round(before)}`;
        d += ` A ${round(radius)} ${round(radius)} 0 0 1 ${round(segment.x)} ${round(after)}`;
        cursor = after;
      }
      d += ` L ${round(segment.x)} ${round(yEnd)}`;
      return { d, dashed, kind };
    }
    return {
      d: `M ${round(segment.x1)} ${round(segment.y1)} L ${round(segment.x2)} ${round(segment.y2)}`,
      dashed,
      kind,
    };
  });
}
