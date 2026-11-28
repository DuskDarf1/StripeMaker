const { test } = require("node:test");
const assert = require("node:assert/strict");
const G = require("../js/intersection-geometry.js");
// Elements › Add Pavement: extra drivable pavement (a U-turn loon) lets a
// hand-shaped movement leave the intersection outline instead of being rerouted.
test("movement routes may use extra drivable pavement", () => {
  const x = G.create(); G.auto(x); const a = x.approaches[0];
  const m = { ...G.movement(a, 0, a, 0), autoCurve: false, pullIn: 160, pullOut: 160 };
  x.movements = [m];
  const curve = G.curve(x, m), bezier = Array.from({ length: 129 }, (_, i) => G.sample(curve, i / 128));
  const plain = G.route(x, m, G.routing(x, 0));
  const r = 400, loon = [{ x: -r, y: -r }, { x: r, y: -r }, { x: r, y: r }, { x: -r, y: r }];
  const region = G.routing(x, 0, [loon]);
  const widened = G.route(x, m, region);
  assert(!bezier.every(p => G.routing(x, 0).inside(p)), "the hand-shaped U-turn leaves the intersection");
  assert.notDeepEqual(plain, bezier, "without extra pavement it is rerouted");
  assert.deepEqual(widened, bezier, "with extra pavement it keeps its own curve");
  assert(region.inside({ x: 300, y: 300 }) && !G.routing(x, 0).inside({ x: 300, y: 300 }));
});
