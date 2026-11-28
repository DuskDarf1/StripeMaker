const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../js/intersection-geometry.js');

const triangle = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 60 }];
const tip = triangle[1];
const cross = (a, b) => a.x * b.y - a.y * b.x;

test('a rounded nose sits the setback behind the tip, tangent to both legs', () => {
  const { outline, gores } = G.roundCorners(triangle, [{ ...tip, setback: 10, key: 1 }]);
  assert.equal(gores.length, 1);
  const gore = gores[0], center = G.add(tip, G.mul(gore.axis, gore.setback + gore.radius));
  assert.ok(Math.abs(gore.setback - 10) < 1e-9);
  assert.ok(Math.abs(Math.min(...outline.map(p => G.length(G.sub(p, tip)))) - 10) < 1e-6, 'nose front 10 behind the tip');
  assert.ok(!outline.some(p => G.length(G.sub(p, tip)) < 1e-6), 'the tip leaves the surface');
  for (const p of outline.slice(1, 24)) assert.ok(Math.abs(G.length(G.sub(p, center)) - gore.radius) < gore.radius * 0.01, 'circular nose');
  assert.ok(gore.polygon.some(p => G.length(G.sub(p, tip)) < 1e-9), 'the gore keeps the tip');
  assert.ok(triangle.filter(p => p !== tip).every(p => outline.some(q => G.length(G.sub(p, q)) < 1e-9)), 'other corners stay sharp');
});

test('a nose never uses more than 45% of a leg', () => {
  const { gores } = G.roundCorners(triangle, [{ ...tip, setback: 500, key: 1 }]);
  const legs = [G.length(G.sub(triangle[0], tip)), G.length(G.sub(triangle[2], tip))];
  const tangent = gores[0].radius / Math.tan(gores[0].angle / 2);
  assert.ok(tangent <= 0.45 * Math.min(...legs) + 1e-9);
});

test('straight-through points and zero setbacks are left alone', () => {
  const square = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  assert.equal(G.noseCorner(square, 1), null);
  assert.equal(G.roundCorners(square, [{ ...square[1], setback: 5 }, { ...square[3], setback: 0 }]).gores.length, 0);
});

test('gore stripes: chevrons point at the tip, diagonals at 45 degrees', () => {
  const { gores: [gore] } = G.roundCorners(triangle, [{ ...tip, setback: 30, key: 1 }]);
  const chevrons = G.noseStripes(gore, 'white', 10), diagonals = G.noseStripes(gore, 'yellow', 10);
  assert.ok(chevrons.length >= 2 && chevrons.every(c => c.length === 3));
  for (const [a, v, b] of chevrons) {
    assert.ok(G.dot(G.sub(a, v), gore.axis) > 0 && G.dot(G.sub(b, v), gore.axis) > 0, 'arms trail away from the tip');
  }
  for (const [a, b] of diagonals) assert.ok(Math.abs(Math.abs(G.dot(G.unit(G.sub(b, a)), gore.axis)) - Math.SQRT1_2) < 1e-9);
  assert.deepEqual(G.noseStripes(gore, 'none', 10), []);
});

test('saved noses validate', () => {
  assert.ok(G.validNose(undefined) && G.validNose({ setback: 4, paint: 'white' }));
  assert.ok(!G.validNose({ setback: 0 }) && !G.validNose({ setback: 2, paint: 'red' }));
  const median = { id: 'm', type: 'grass', points: [{ x: 0, y: 0 }, { x: 10, y: 0, nose: { setback: 3, paint: 'yellow' } }, { x: 0, y: 10 }] };
  assert.ok(G.validIsland(median));
  median.points[1].nose.setback = -1;
  assert.ok(!G.validIsland(median));
});

test('every chevron reaches both sides of the gore, ahead of the nose', () => {
  const thin = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 30 }];
  const { gores: [gore] } = G.roundCorners(thin, [{ x: 100, y: 0, setback: 20, key: 1 }]);
  const chevrons = G.noseStripes(gore, 'white', 10);
  assert.ok(chevrons.length >= 2);
  // Each arm crosses the gore's edge (P1-tip-P2), never only the rounded nose.
  const crosses = (p, q, line) => line.slice(1).some((b, i) => {
    const a = line[i], d = cross(G.sub(q, p), G.sub(b, a));
    if (Math.abs(d) < 1e-12) return false;
    const t = cross(G.sub(a, p), G.sub(b, a)) / d, u = cross(G.sub(a, p), G.sub(q, p)) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  });
  for (const [a, v, b] of chevrons) assert.ok(crosses(v, a, gore.edge) && crosses(v, b, gore.edge), 'both arms land on the edge lines');
  // The farthest chevron sits near the nose, the rest every 10 toward the tip.
  const depth = chevrons.map(([, v]) => G.dot(G.sub(v, gore.tip), gore.axis));
  assert.ok(Math.abs(depth[0] - depth[1] - 10) < 1.5);
});

test('padding insets the surface, and a too-narrow median has none left', () => {
  const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 }, { x: 0, y: 40 }];
  assert.deepEqual(G.insetRing(square, 5).map(p => [p.x, p.y]), [[5, 5], [95, 5], [95, 35], [5, 35]]);
  // An edge with no padding (an open mouth) stays where it is.
  assert.deepEqual(G.insetRing(square, (a, b) => a.x === 100 && b.x === 100 ? 0 : 5)[1], { x: 100, y: 5 });
  assert.deepEqual(G.insetRing([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 6 }, { x: 0, y: 6 }], 5), []);
});

test('padding markings: chevrons point back at traffic on white sides, diagonals on yellow ones', () => {
  const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 }, { x: 0, y: 40 }];
  const [white, yellow] = G.paddingStripes(square, [{ from: 0, to: 1, color: 'white', flow: 1 }, { from: 1, to: 2, color: 'yellow', flow: 0 },
    { from: 2, to: 3, color: 'none', flow: 0 }], 5, { white: 20, yellow: 10 });
  assert.equal(white.color, 'white');
  for (const [a, v, b] of white.strokes) assert.ok(a.x > v.x && b.x > v.x, 'traffic runs +x, so the chevron points -x');
  assert.equal(yellow.color, 'yellow');
  for (const [a, b] of yellow.strokes) assert.ok(Math.abs(Math.abs(G.dot(G.unit(G.sub(b, a)), { x: 0, y: 1 })) - Math.SQRT1_2) < 1e-9);
  assert.ok(G.validPadding({ padding: 3, paddingPaint: true }) && G.validPadding({}));
  assert.ok(!G.validPadding({ padding: -1 }) && !G.validPadding({ padding: 2, paddingPaint: 'yes' }));
});
