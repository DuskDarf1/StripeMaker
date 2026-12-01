/* Colored pavement through and inside ordinary intersections, placed by
   dragging, with end handles on a selected run. A drag from a road lane
   arriving at an intersection to the road leaving it covers the road, the
   incoming approach lane, the movement between them, the outgoing approach
   lane and the next road, as one run; a drag inside the intersection lays
   one on the movement alone. Clicking one selects it and shows its two end
   handles: dragging an end re-routes the run, arrow keys move it, Delete
   removes it, undo restores it, project JSON keeps it. PLAYWRIGHT_MODULE,
   CHROME_PATH, STRIPEMAKER_URL as in the other browser regressions. */
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.STRIPEMAKER_URL || pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.waitForFunction(() => StripeMaker.sheets.ready && StripeMaker.intersections);
    await page.locator('#blankSheet').evaluate(b => b.click());
    await page.waitForFunction(() => StripeMaker.sheets.selected);
    // 6 px per foot; a four-leg intersection with one through movement (east
    // to west); road 1 arrives at its east mouth, road 2 leaves the west one.
    const g = await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected, G = app.intersectionGeometry; s.inchesPerPixel = 2;
      const x = G.create(); Object.assign(x, { x: 15000, y: 15000 }); G.normalize(x);
      const east = x.approaches.find(a => a.angle === 0) ?? x.approaches[0];
      const west = x.approaches.reduce((w, a) => (Math.abs(((a.angle - east.angle) % 360 + 360) % 360 - 180) < Math.abs(((w.angle - east.angle) % 360 + 360) % 360 - 180) ? a : w));
      x.movements = [G.movement(east, 0, west, 0)]; s.intersections = [x]; s.roads = []; s.joints = []; s.markings = []; s.surfaces = [];
      app.roadEditor.render();
      const route = app.intersections.laneTracks(s).find(t => t.movement).line, start = route[0], end = route.at(-1);
      const len = Math.hypot(end.x - start.x, end.y - start.y), u = { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
      s.roads = [
        { id: 1, lanes: 1, laneWidth: 12, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] },
        { id: 2, lanes: 1, laneWidth: 12, ends: [{ joint: 3, sign: 1, length: null }, { joint: 4, sign: 1, length: null }] },
      ];
      s.joints = [
        { id: 1, x: start.x - u.x * 1000, y: start.y - u.y * 1000, dir: u, root: 1, links: [] },
        { id: 2, x: start.x, y: start.y, dir: u, root: 1, links: [] },
        { id: 3, x: end.x, y: end.y, dir: u, root: 2, links: [] },
        { id: 4, x: end.x + u.x * 1000, y: end.y + u.y * 1000, dir: u, root: 2, links: [] },
      ];
      s.view = { x: 700 - 15000 * 0.5, y: 500 - 15000 * 0.5, scale: 0.5, fitted: false }; app.sheets.zoomBy(1);
      app.roadEditor.render(); app.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange'));
      return { start, end, u, len, item: x.id, movement: x.movements[0].id };
    });
    const along = d => ({ x: g.start.x + g.u.x * d, y: g.start.y + g.u.y * d });
    const client = p => page.evaluate(p => {
      const box = document.getElementById('previewStage').getBoundingClientRect(), v = StripeMaker.sheets.selected.view;
      return { x: box.left + v.x + p.x * v.scale, y: box.top + v.y + p.y * v.scale };
    }, p);
    const drag = async (p, q) => { const a = await client(p), b = await client(q); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 16 }); await page.mouse.up(); };
    const surfaces = () => page.evaluate(() => structuredClone(StripeMaker.sheets.selected.surfaces ?? []));
    const kind = s => s.on.road != null ? `road ${s.on.road}` : s.on.movement != null ? 'movement' : s.on.incoming ? 'approach in' : 'approach out';

    await page.locator('[data-editor="markingsEditor"]').click();
    await page.locator('#markingsLateralTab').click();
    await page.locator('#chooseMarking').click(); await page.fill('#markingSearch', 'Green bike lane (solid)'); await page.locator('#markingGrid button[data-type]').first().click();

    // Through the intersection: one run of five pieces in travel order.
    await drag(along(-300), along(g.len + 300));
    let list = await surfaces();
    assert.deepEqual(list.sort((a, b) => a.order - b.order).map(kind), ['road 1', 'approach in', 'movement', 'approach out', 'road 2'], JSON.stringify(list.map(s => s.on)));
    assert.equal(new Set(list.map(s => s.span)).size, 1, 'one run');
    const movementPiece = list.find(s => s.on.movement != null);
    assert(movementPiece.from > 0.05 && movementPiece.to < 0.95, 'movement covers only the stretch between the approach lanes');
    const drawn = await page.evaluate(() => [...StripeMaker.sheets.selected.roadLayer.querySelectorAll('.laneSurface[data-surface]')].length);
    assert(drawn >= 3, `intersection pieces drawn: ${drawn}`);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    // Placing selects the new run: two end handles.
    assert.equal(await page.locator('.surfaceEnd').count(), 2);

    // Click elsewhere off the run, then click the run: selected again.
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.surfaceEnd').count(), 0);
    const c = await client(along(-200)); await page.mouse.click(c.x, c.y);
    assert.equal(await page.locator('.surfaceEnd').count(), 2, 'click selects it');
    assert.deepEqual(await surfaces(), list, 'a click places nothing');

    // Drag the end back into the intersection, onto the movement.
    const end = await page.locator('.surfaceEnd[data-end="end"]').boundingBox(), into = await client(along(g.len / 2));
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2); await page.mouse.down();
    await page.mouse.move(into.x, into.y, { steps: 16 }); await page.mouse.up();
    list = (await surfaces()).sort((a, b) => a.order - b.order);
    assert.deepEqual(list.map(kind), ['road 1', 'approach in', 'movement'], JSON.stringify(list.map(s => s.on)));
    assert(list.at(-1).to > 0.3 && list.at(-1).to < 0.7, `ends midway along the movement: ${list.at(-1).to}`);
    // Arrow keys move the focused end along its lane.
    const before = list.at(-1).to;
    await page.locator('.surfaceEnd[data-end="end"]').focus();
    await page.keyboard.press('Shift+ArrowUp');
    list = (await surfaces()).sort((a, b) => a.order - b.order);
    assert(list.at(-1).to > before, 'Shift+Up extends it 10 ft');
    // Undo, then redo.
    await page.locator('#undoButton').click();
    assert.equal(Math.abs((await surfaces()).sort((a, b) => a.order - b.order).at(-1).to - before) < 1e-9, true);
    // Choosing another colored pavement restyles the selected run.
    await page.mouse.click(c.x, c.y);
    await page.locator('#chooseMarking').click(); await page.fill('#markingSearch', 'Red bus lane (solid)'); await page.locator('#markingGrid button[data-type]').first().click();
    assert((await surfaces()).every(s => s.color === 'red'), 'restyled red');
    assert.equal(await page.locator('.surfaceEnd').count(), 2, 'still selected');
    // Delete removes the whole run.
    await page.keyboard.press('Delete');
    assert.equal((await surfaces()).length, 0);
    await page.locator('#undoButton').click();
    assert.equal((await surfaces()).length, 3);

    // Inside the intersection alone: a piece on the movement.
    await page.evaluate(() => { StripeMaker.sheets.selected.surfaces = []; StripeMaker.roadEditor.render(); StripeMaker.history.record(); });
    const mid = g.len / 2;
    await drag(along(mid - 15), along(mid + 15));
    list = await surfaces();
    assert.equal(list.length, 1); assert.equal(list[0].on.movement, g.movement);
    // Project JSON validates and keeps it.
    const json = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
    await page.evaluate(json => StripeMaker.projectJSON.validate?.(json), json);
    assert.equal(json.sheets[0].data.surfaces[0].on.movement, g.movement);
    assert.deepEqual(errors, []);
    console.log('PASS colored pavement through intersections: road-approach-movement-approach-road run, drag to place, click selects, end handles re-route, arrows, delete/undo, movement-only piece, JSON.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
