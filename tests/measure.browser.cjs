/* Measure (toolbar, icon only, right of Select): click-click and press-drag
   measurements, snapping to road pavement edges, Shift 45° steps, units,
   selecting by label, moving an end, Delete/undo, staying on screen with the
   tool closed, Settings › Show measurements, and project JSON.
   PLAYWRIGHT_MODULE, CHROME_PATH, STRIPEMAKER_URL as in the other browser
   regressions. */
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const selectChoice = require('./select-choice.cjs');
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.STRIPEMAKER_URL || pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.waitForFunction(() => StripeMaker.sheets.ready);
    await page.locator('#blankSheet').evaluate(b => b.click());
    await page.waitForFunction(() => StripeMaker.sheets.selected?.inchesPerPixel);
    // A three-lane road across the view, 6 px per foot at scale 1.
    const edges = await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected; s.inchesPerPixel = 2;
      s.roads = [{ id: 1, lanes: 3, laneWidth: 12, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] }];
      s.joints = [{ id: 1, x: 14000, y: 15000, dir: { x: 1, y: 0 }, root: 1, links: [] }, { id: 2, x: 16000, y: 15000, dir: { x: 1, y: 0 }, root: 1, links: [] }];
      s.view = { x: 700 - 15000, y: 500 - 15000, scale: 1, fitted: false }; app.sheets.zoomBy(1);
      app.roadEditor.render(); app.history.rebase();
      const ring = app.roadEditor.outline(s, s.roads[0]), ys = ring.filter(p => Math.abs(p.x - 15000) < 400).map(p => p.y);
      return { top: Math.min(...ys), bottom: Math.max(...ys) };
    });
    const client = p => page.evaluate(p => {
      const box = document.getElementById('previewStage').getBoundingClientRect(), v = StripeMaker.sheets.selected.view;
      return { x: box.left + v.x + p.x * v.scale, y: box.top + v.y + p.y * v.scale };
    }, p);
    const list = () => page.evaluate(() => structuredClone(StripeMaker.sheets.selected.measurements ?? []));
    const feet = m => Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) / 6;

    // The button: icon only, right after Select.
    const order = await page.evaluate(() => [...document.querySelectorAll('#configBar > button')].map(b => b.id));
    assert.equal(order[order.indexOf('select') + 1], 'measure', 'Measure sits right of Select');
    assert.equal(await page.locator('#measure .configLabel').count(), 0, 'no label');
    assert.equal(await page.locator('#measure').getAttribute('aria-label'), 'Measure');
    await page.locator('#measure').click();
    assert(await page.locator('#measureEditor').isVisible());

    // Click, click across the road, a pixel outside each pavement edge: both
    // ends snap onto the edges.
    let a = await client({ x: 15000, y: edges.top - 1 }), b = await client({ x: 15003, y: edges.bottom + 1 });
    await page.mouse.click(a.x, a.y); await page.mouse.click(b.x, b.y);
    let m = (await list())[0];
    assert(m, 'measurement added');
    assert(Math.abs(feet(m) - (edges.bottom - edges.top) / 6) < 0.6, `snapped to the pavement edges: ${feet(m)} vs ${(edges.bottom - edges.top) / 6}`);
    assert(Math.abs(m.a.y - edges.top) < 0.01 && Math.abs(m.b.y - edges.bottom) < 0.01, 'ends on the edges');
    assert.equal(m.unit, 'ft');
    let label = await page.locator('.measureLabel').first().textContent();
    assert.match(label, /^\d+\.\d ft$/);

    // Press and drag with Shift: 45° steps.
    a = await client({ x: 15200, y: 14950 }); b = await client({ x: 15300, y: 14860 });
    await page.keyboard.down('Shift');
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 10 }); await page.mouse.up();
    await page.keyboard.up('Shift');
    let all = await list();
    assert.equal(all.length, 2, 'drag measured');
    m = all[1];
    const angle = Math.atan2(m.b.y - m.a.y, m.b.x - m.a.x) * 180 / Math.PI;
    assert(Math.abs(angle + 45) < 1e-6, `45° step: ${angle}`);

    // Unit: applies to the selected one (the one just made).
    await selectChoice(page.locator('#measureUnit'), 'm');
    all = await list();
    assert.equal(all[1].unit, 'm'); assert.equal(all[0].unit, 'ft');
    assert(await page.locator('.measureLabel', { hasText: / m$/ }).count() === 1);
    assert.equal(await page.locator('#removeAllMeasures').isDisabled(), false);
    // Unselected measurements are black on a white casing, like sign arrows.
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.measureLine:not(.selected) .measureStroke')).stroke), 'rgb(0, 0, 0)');

    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    // Drag an end of the unselected first measurement: it's selected and
    // that end moves.
    let end = await client(all[0].b), to = await client({ x: 14900, y: 15250 });
    await page.mouse.move(end.x, end.y); await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up();
    all = await list();
    assert(Math.hypot(all[0].b.x - 14900, all[0].b.y - 15250) < 1, 'unselected end dragged');
    assert.equal(all.length, 2, 'no new measurement');
    assert.equal(await page.locator('.measureOverlay > button').count(), 0, 'no handle left behind');
    await page.locator('#undoButton').click();
    assert(Math.hypot((await list())[0].b.x - 14900, (await list())[0].b.y - 15250) > 1, 'the end drag is one undo step');
    await page.locator('#redoButton').click();
    assert.equal(await page.evaluate(() => StripeMaker.measure.diagnostics().selected), all[0].id, 'its measurement is selected');
    // Clicking a label selects too; its end handles drag.
    await page.locator('.measureLabel', { hasText: / m$/ }).click();
    assert.equal(await page.evaluate(() => StripeMaker.measure.diagnostics().selected), all[1].id);
    await page.locator('.measureLabel', { hasText: / ft$/ }).click();
    assert.equal(await page.locator('.markingHandle.measureEnd').count(), 2);
    const box = await page.locator('.markingHandle.measureEnd[data-end="b"]').boundingBox(); to = await client({ x: 14920, y: 15260 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up();
    all = await list();
    assert(Math.hypot(all[0].b.x - 14920, all[0].b.y - 15260) < 1, 'end moved');
    await page.keyboard.press('Delete');
    assert.equal((await list()).length, 1);
    await page.locator('#undoButton').click();
    assert.equal((await list()).length, 2, 'undo restores it');

    // Close the tool: measurements stay on screen; the setting hides them.
    await page.locator('#measure').click();
    assert(await page.locator('#measureEditor').isHidden());
    assert.equal(await page.locator('.measureLabel').count(), 2, 'still shown with Measure closed');
    assert.equal(await page.locator('button.measureLabel').count(), 0, 'not interactive with Measure closed');
    await page.locator('#showMeasurements').evaluate(box => { box.checked = false; box.dispatchEvent(new Event('change')); });
    assert.equal(await page.locator('.measureLabel').count(), 0, 'hidden by the setting');
    await page.locator('#measure').click();
    assert.equal(await page.locator('.measureLabel').count(), 2, 'shown while Measure is open');
    await page.locator('#measure').click();
    await page.locator('#showMeasurements').evaluate(box => { box.checked = true; box.dispatchEvent(new Event('change')); });
    // Downloads never include them (they aren't in the road layer).
    assert.equal(await page.evaluate(() => StripeMaker.sheets.selected.roadLayer.querySelectorAll('.measureLine').length), 0);

    // Project JSON keeps them; the drawing record saves them.
    const json = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
    assert.equal(json.sheets[0].data.measurements.length, 2);
    await page.evaluate(json => StripeMaker.projectJSON.load(json), json);
    await page.waitForFunction(() => StripeMaker.sheets.selected?.measurements?.length === 2);
    assert.deepEqual(errors, []);
    console.log('PASS measure: toolbar button, click-click and drag, edge snapping, Shift 45°, units, select/move/delete/undo, stays on screen, setting hides, JSON.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
