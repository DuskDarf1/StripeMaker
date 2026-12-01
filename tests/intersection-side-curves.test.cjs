/* A median between two directions curved apart keeps an even 8-inch padding
   between its edge lines and its surface along both sides
   (intersection-geometry.js approachFrame: rigid band at each edge). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const G = require('../js/intersection-geometry.js');
const seg = (p, a, b) => { const v = G.sub(b, a), t = Math.max(0, Math.min(1, G.dot(G.sub(p, a), v) / (G.dot(v, v) || 1))); return G.length(G.sub(p, G.add(a, G.mul(v, t)))); };
const dist = (p, line) => Math.min(...line.slice(1).map((q, i) => seg(p, line[i], q)));
test('median padding stays even when one direction is curved away', () => {
  for (const [dy, incoming] of [[-8, true], [-20, true], [10, false]]) {
    const item = G.create(), a = item.approaches[0];
    Object.assign(a, { incoming: 2, outgoing: 2, median: 8, nose: 50 }); G.normalize(item);
    assert(G.setSideCurve(structuredClone(item), a, incoming, { x: 0, y: dy })); G.normalize(item);
    const g = G.gap(a) / 2, surface = G.medianSurface(a, G.medians(a)[0], 2 / 3);
    const lines = [-1, 1].map(s => Array.from({ length: 201 }, (_, i) => G.local(a, s * g, -40 * i / 200)));
    const sides = [[], []];
    for (const p of surface) {
      const d = lines.map(line => dist(p, line)), k = d[0] < d[1] ? 0 : 1;
      if (d[k] < 2) sides[k].push(d[k]);
    }
    for (const ds of sides) {
      assert(ds.length > 10);
      for (const d of ds) assert(Math.abs(d - 2 / 3) < 0.01, `padding ${d.toFixed(3)} ft (turn ${dy})`);
    }
  }
});
