const { test } = require("node:test");
const assert = require("node:assert/strict");
const G = require("../js/intersection-geometry.js");
// One-direction white stripes: parallel straight diagonals instead of chevrons.
test("padding white sides draw one-direction diagonals when asked", () => {
  const outline = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 40 }, { x: 0, y: 40 }];
  const runs = [{ from: 0, to: 1, color: "white", flow: 1 }];
  const chevrons = G.paddingStripes(outline, runs, 6, { white: 20, yellow: 20 });
  const diagonals = G.paddingStripes(outline, runs, 6, { white: 20, yellow: 20 }, "diagonal");
  assert(chevrons[0].strokes.every(s => s.length === 3));
  assert(diagonals[0].strokes.length && diagonals[0].strokes.every(s => s.length === 2));
  const dir = s => Math.atan2(s[1].y - s[0].y, s[1].x - s[0].x);
  const angles = diagonals[0].strokes.map(dir);
  assert(angles.every(a => Math.abs(a - angles[0]) < 1e-9), "all parallel");
  assert(Math.abs(Math.abs(Math.cos(angles[0])) - Math.SQRT1_2) < 1e-9, "at 45°");
});
test("white nose gores draw one-direction diagonals when asked", () => {
  const gore = { tip: { x: 0, y: 0 }, axis: { x: 1, y: 0 }, polygon: [{ x: 0, y: 0 }, { x: 80, y: -10 }, { x: 80, y: 10 }], edge: [{ x: 80, y: -10 }, { x: 0, y: 0 }, { x: 80, y: 10 }] };
  const strokes = G.noseStripes(gore, "white", 20, "diagonal");
  assert(strokes.length && strokes.every(s => s.length === 2));
});
