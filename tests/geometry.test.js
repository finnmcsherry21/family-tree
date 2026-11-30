import assert from "node:assert/strict";
import test from "node:test";
import { connectorPaths, analyzeLayout } from "../js/geometry.js";

test("counts a real crossing and ignores endpoint joints", () => {
  const stats = analyzeLayout({
    cards: [],
    lines: [
      { x1: 0, y1: 10, x2: 40, y2: 10, kind: "bus" },
      { x1: 20, y1: 0, x2: 20, y2: 30, kind: "stem" },
      { x1: 20, y1: 30, x2: 20, y2: 50, kind: "stem" },
    ],
  }, 10, 10);
  assert.equal(stats.crossings, 1);
  assert.equal(stats.collinearOverlaps, 0);
});

test("flags collinear overlapping segments", () => {
  const stats = analyzeLayout({
    cards: [],
    lines: [
      { x1: 0, y1: 5, x2: 0, y2: 20, kind: "stem" },
      { x1: 0, y1: 10, x2: 0, y2: 30, kind: "external" },
    ],
  }, 10, 10);
  assert.equal(stats.collinearOverlaps, 1);
  assert.equal(stats.crossings, 0);
});

test("draws a semicircle hop where connectors cross", () => {
  const paths = connectorPaths([
    { x1: 0, y1: 10, x2: 40, y2: 10, kind: "bus", dashed: false },
    { x1: 20, y1: 0, x2: 20, y2: 40, kind: "stem", dashed: false },
  ]);
  assert.match(paths[1].d, /A /);
});
