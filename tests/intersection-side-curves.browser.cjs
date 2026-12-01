/* Each direction of an ordinary intersection's two-way approach curves on its
   own: one square Bézier handle per direction, working like the approach's
   handle (turn and pull). The other direction stays put; a road connected to
   the curved direction turns with its mouth. Same setup as
   intersection-approach-curves.browser.cjs: PLAYWRIGHT_MODULE, CHROME_PATH,
   STRIPEMAKER_URL. */
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.STRIPEMAKER_URL || pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.waitForFunction(() => StripeMaker.sheets.ready && StripeMaker.intersections);
    await page.locator('#blankSheet').evaluate(b => b.click());
    await page.waitForFunction(() => StripeMaker.sheets.selected);
    await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected, G = app.intersectionGeometry; s.inchesPerPixel = 2;
      const x = G.create(); Object.assign(x, { x: 15000, y: 15000 }); x.approaches[0].incoming = 2; x.approaches[0].outgoing = 2; G.normalize(x);
      const a = x.approaches[0];
      a.links = [{ road: 11, e: 1, lane: 0, to: a.inLanes[0] }]; s.intersections = [x];
      s.roads = [{ id: 11, lanes: 1, laneWidth: 12, ends: [{ joint: 11, sign: 1, length: 200 }, { joint: 12, sign: 1, length: 100 }] }];
      s.joints = [{ id: 11, x: 16000, y: 14961.5, dir: { x: -1, y: 0 }, root: 11, links: [] }, { id: 12, x: 15330, y: 14961.5, dir: { x: -1, y: 0 }, root: 11, links: [] }];
      s.view = { scale: 1, x: -14400, y: -14500, fitted: false }; app.sheets.zoomBy(1);
      document.dispatchEvent(new Event('sheetchange')); app.roadEditor.render(); app.intersections.focusAt(x); app.history.rebase();
    });
    const state = () => page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected, x = s.intersections[0], a = x.approaches[0], G = app.intersectionGeometry;
      return {
        item: structuredClone(x), valid: G.validate(x), outline: G.outline(x),
        end: app.roadEditor.solve(s).get('11:1'), far: structuredClone(s.joints[0]),
        tracks: app.intersections.laneTracks(s).filter(t => t.on.approach === a.id),
        // Both edges of each direction, sampled along the approach.
        edges: [true, false].map(incoming => [G.side(a, incoming), (incoming ? -1 : 1) * G.gap(a) / 2]
          .map(d => Array.from({ length: 21 }, (_, i) => G.local(a, d, -40 * i / 20)))),
      };
    });
    const track = (st, incoming) => st.tracks.find(t => t.on.incoming === incoming);
    // Selecting the approach shows one handle per direction, and no others.
    await page.getByRole('button', { name: 'Approach 1 incoming outer edge', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: /^Approach 1 (incoming|outgoing) lanes Bézier curve$/ }).count(), 2);
    assert.equal(await page.getByRole('button', { name: /end Bézier handle$/ }).count(), 0, 'no inner-end handles');
    const before = await state();

    // Drag the incoming direction's handle sideways.
    const inner = page.getByRole('button', { name: 'Approach 1 incoming lanes Bézier curve', exact: true });
    const box = await inner.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 10, { steps: 4 }); await page.mouse.up();
    let after = await state();
    assert.equal(after.valid, '');
    assert(after.item.approaches[0].sideCurves?.incoming, 'incoming direction stores its own curve');
    assert(!after.item.approaches[0].sideCurves.outgoing, 'outgoing direction untouched');
    assert(!after.item.approaches[0].approachCurve, 'no whole-approach curve');
    assert.notDeepEqual(after.outline, before.outline);
    const close = (p, q) => p.every((line, i) => line.every((point, j) => Math.hypot(point.x - q[i][j].x, point.y - q[i][j].y) < 1e-6));
    assert(close(after.edges[1], before.edges[1]), 'outgoing lanes stay where they were');
    assert(!close(after.edges[0], before.edges[0]), 'incoming lanes curve');
    assert.notDeepEqual(track(after, true).line, track(before, true).line, 'incoming lanes follow their own curve');
    assert(track(after, true).line.length > 2);
    const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-6;
    const middle = edges => ({ x: (edges[0][0].x + edges[1][0].x) / 2, y: (edges[0][0].y + edges[1][0].y) / 2 });
    assert(near(middle(after.edges[0]), middle(before.edges[0])), 'incoming mouth turns about its middle');
    assert(!near(after.edges[0][0][0], before.edges[0][0][0]), 'incoming mouth turned');
    assert.deepEqual(after.far, before.far, 'far end of the road stays put');
    const turned = after.item.approaches[0].angle + after.item.approaches[0].sideCurves.incoming.turn;
    assert(Math.abs(after.item.approaches[0].sideCurves.incoming.turn) > 1, 'direction turned');
    const t = turned * Math.PI / 180;
    assert(after.end.travel.x * Math.cos(t) + after.end.travel.y * Math.sin(t) < -.99999, 'connected road follows the turned mouth');
    assert.deepEqual(after.item.approaches.map(a => [a.x, a.y, a.angle]), before.item.approaches.map(a => [a.x, a.y, a.angle]));

    // Arrow keys work on the other direction's handle.
    const mouth = page.getByRole('button', { name: 'Approach 1 outgoing lanes Bézier curve', exact: true });
    await mouth.focus(); await page.keyboard.press('Shift+ArrowLeft');
    after = await state();
    assert(after.item.approaches[0].sideCurves.outgoing, 'keyboard curves the outgoing direction');
    assert.equal(after.valid, '');

    // Panel reset buttons, then undo brings it back.
    await page.getByRole('button', { name: 'Reset Outgoing Curve' }).click();
    assert(!(await state()).item.approaches[0].sideCurves?.outgoing);
    await page.locator('#undoButton').click();
    assert((await state()).item.approaches[0].sideCurves?.outgoing);

    // A drag that would fold the lanes over is refused.
    const curved = (await state()).item.approaches[0].sideCurves;
    const ok = await page.evaluate(() => {
      const x = StripeMaker.sheets.selected.intersections[0], G = StripeMaker.intersectionGeometry;
      return G.setSideCurve(structuredClone(x), x.approaches[0], true, { x: -300, y: 300 });
    });
    assert.equal(ok, false);
    assert.deepEqual((await state()).item.approaches[0].sideCurves, curved);

    // Double-clicking a side handle resets just that direction.
    await page.getByRole('button', { name: 'Approach 1 incoming lanes Bézier curve', exact: true }).dblclick();
    after = await state();
    assert(!after.item.approaches[0].sideCurves?.incoming && after.item.approaches[0].sideCurves?.outgoing);

    // JSON and reload keep the curve.
    const project = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
    assert(project.sheets[0].data.intersections[0].approaches[0].sideCurves.outgoing);
    await page.waitForTimeout(650); await page.reload();
    await page.waitForFunction(() => StripeMaker.sheets.ready && StripeMaker.sheets.selected?.intersections?.length);
    assert.deepEqual((await state()).item.approaches[0].sideCurves.outgoing, after.item.approaches[0].sideCurves.outgoing);

    // Straighten Whole Approach clears side curves too.
    await page.evaluate(() => StripeMaker.intersections.focusAt(StripeMaker.sheets.selected.intersections[0]));
    await page.getByRole('button', { name: 'Approach 1 incoming outer edge', exact: true }).click();
    await page.getByRole('button', { name: 'Straighten Whole Approach' }).click();
    assert(!(await state()).item.approaches[0].sideCurves);
    // A connected two-way road splits into one-way roads; only the curved
    // direction's road turns.
    await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected, G = app.intersectionGeometry;
      const x = G.create(); Object.assign(x, { x: 15000, y: 15000 }); G.normalize(x); const a = x.approaches[0]; s.intersections = [x];
      const near = G.add(x, G.mul(a, 6)), far = { x: near.x + 800, y: near.y };
      s.roads = [{ id: 1, lanes: 1, laneWidth: 12, ends: [{ joint: 2, sign: -1, length: null }, { joint: 1, sign: -1, length: null }] },
        { id: 2, lanes: 1, laneWidth: 12, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] }];
      const link = { a: 1, ai: 0, b: 2, bi: 0, pair: true, median: 0 };
      s.joints = [{ id: 1, ...near, dir: { x: 1, y: 0 }, root: 1, links: [link] }, { id: 2, ...far, dir: { x: 1, y: 0 }, root: 1, links: [{ ...link }] }];
      a.binding = { road: 1, e: 1 };
      s.view = { scale: 1, x: -14400, y: -14500, fitted: false }; app.sheets.zoomBy(1);
      app.roadEditor.render(); app.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange')); app.intersections.focusAt(x);
    });
    await page.getByRole('button', { name: 'Approach 1 incoming outer edge', exact: true }).click();
    await page.getByRole('button', { name: 'Approach 1 incoming lanes Bézier curve', exact: true }).focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowUp');
    const pair = await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected, a = s.intersections[0].approaches[0], G = app.intersectionGeometry, solve = app.roadEditor.solve(s);
      return { paired: Boolean(app.roadEditor.pairOf(s, s.roads[0])), angles: [true, false].map(i => G.sideAngle(a, i)),
        incoming: solve.get('1:1').travel, outgoing: solve.get('2:0').travel };
    });
    assert(!pair.paired, 'paired road split into one-way roads');
    assert(Math.abs(pair.angles[0]) > 1 && pair.angles[1] === 0);
    const ti = pair.angles[0] * Math.PI / 180;
    assert(pair.incoming.x * Math.cos(ti) + pair.incoming.y * Math.sin(ti) < -.99999, 'incoming road meets its turned mouth');
    assert(pair.outgoing.x > .99999, 'outgoing road unchanged');
    assert.deepEqual(errors, []);
    console.log('PASS: per-direction approach curves on ordinary intersections: one handle per direction, independent lanes, turned mouth and road, keyboard, reset, fold rejection, undo, JSON, reload, straighten, paired road split.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
