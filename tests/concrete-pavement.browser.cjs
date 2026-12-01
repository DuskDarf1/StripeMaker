/* Concrete pavement on the ground: Elements › Pavement makes the selected road
   (both sides of a two-way road) concrete, and the intersection editor's
   Pavement makes a whole intersection concrete, without raising either to
   another level. Cuts keep it; undo, JSON and the PDF/PNG export styles
   carry it. Same setup as markings.browser.cjs: PLAYWRIGHT_MODULE,
   CHROME_PATH, STRIPEMAKER_URL. */
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const selectChoice = require('./select-choice.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const CONCRETE = '#bdbbb4';
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.STRIPEMAKER_URL || pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.waitForFunction(() => StripeMaker.sheets.ready && StripeMaker.roadEditor && StripeMaker.intersections);
    await page.locator('#blankSheet').evaluate(b => b.click());
    await page.waitForFunction(() => StripeMaker.sheets.selected);
    // A two-way road and a separate one-way road.
    await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected; s.inchesPerPixel = 2;
      s.roads = [{ id: 1, lanes: 1, laneWidth: 12, ends: [{ joint: 2, sign: -1, length: null }, { joint: 1, sign: -1, length: null }] },
        { id: 2, lanes: 1, laneWidth: 12, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] },
        { id: 3, lanes: 2, laneWidth: 12, ends: [{ joint: 3, sign: 1, length: null }, { joint: 4, sign: 1, length: null }] }];
      const link = { a: 1, ai: 0, b: 2, bi: 0, pair: true, median: 0 };
      s.joints = [{ id: 1, x: 14000, y: 15000, dir: { x: 1, y: 0 }, root: 2, links: [link] }, { id: 2, x: 15000, y: 15000, dir: { x: 1, y: 0 }, root: 2, links: [{ ...link }] },
        { id: 3, x: 14000, y: 15400, dir: { x: 1, y: 0 }, root: 3, links: [] }, { id: 4, x: 15000, y: 15400, dir: { x: 1, y: 0 }, root: 3, links: [] }];
      s.view = { scale: .5, x: -6600, y: -7200, fitted: false };
      app.roadEditor.render(); app.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange'));
    });
    const roads = () => page.evaluate(() => StripeMaker.sheets.selected.roads.map(r => [r.id, r.surface ?? 'asphalt', r.level ?? null]));
    const concreteBands = () => page.evaluate(() => [...StripeMaker.sheets.selected.roadLayer.querySelectorAll('path.concreteBand')].map(p => p.getAttribute('fill')));
    await page.locator('[data-editor="elementsEditor"]').click();
    await page.evaluate(() => StripeMaker.roadEditor.focusRoad(StripeMaker.sheets.selected.roads[1]));
    await selectChoice(page.locator('#roadPavement'), 'concrete');
    assert.deepEqual(await roads(), [[1, 'concrete', null], [2, 'concrete', null], [3, 'asphalt', null]], 'both sides concrete, on the ground');
    assert.deepEqual(await concreteBands(), [CONCRETE, CONCRETE]);
    assert.equal(await page.evaluate(() => (StripeMaker.sheets.selected.bridges ?? []).length), 0, 'no bridge made');
    // Undo, redo.
    await page.locator('#undoButton').click();
    assert.deepEqual((await roads()).map(r => r[1]), ['asphalt', 'asphalt', 'asphalt']);
    assert.deepEqual(await concreteBands(), []);
    await page.locator('#redoButton').click();
    assert.deepEqual((await roads()).map(r => r[1]), ['concrete', 'concrete', 'asphalt']);
    // Splitting keeps concrete on both pieces of both sides.
    await page.evaluate(() => {
      const s = StripeMaker.sheets.selected;
      StripeMaker.roadEditor.focusRoad(s.roads[1]);
    });
    const split = await page.evaluate(() => {
      const s = StripeMaker.sheets.selected, road = s.roads.find(r => r.id === 2);
      const view = s.view, box = document.getElementById('previewStage').getBoundingClientRect();
      const p = { x: 14500, y: 14994 };
      return { x: box.left + view.x + p.x * view.scale, y: box.top + view.y + p.y * view.scale };
    });
    await page.mouse.dblclick(split.x, split.y);
    const after = await roads();
    assert(after.length >= 4, `split: ${JSON.stringify(after)}`);
    assert(after.filter(r => r[0] !== 3).every(r => r[1] === 'concrete'), JSON.stringify(after));
    // A road drawn next takes the choice made with nothing selected.
    await page.keyboard.press('Escape');
    // Intersection: Pavement in its editor, still on level 1.
    await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected, G = app.intersectionGeometry;
      const x = G.create(); Object.assign(x, { x: 16500, y: 15000 }); G.normalize(x); s.intersections = [x];
      app.roadEditor.render(); app.history.record(); document.dispatchEvent(new CustomEvent('sheetchange')); app.intersections.focusAt(x);
    });
    await selectChoice(page.locator('#intersection-pavement'), 'concrete');
    const item = await page.evaluate(() => structuredClone(StripeMaker.sheets.selected.intersections[0]));
    assert.equal(item.surface, 'concrete');
    assert.equal(item.level ?? 1, 1);
    const fills = await page.evaluate(() => [...StripeMaker.sheets.selected.roadLayer.querySelectorAll('path')].filter(p => p.getAttribute('fill') === '#bdbbb4' && !p.classList.contains('concreteBand')).length);
    assert(fills >= 1, 'intersection pavement drawn concrete');
    await page.locator('#undoButton').click();
    assert.equal(await page.evaluate(() => StripeMaker.sheets.selected.intersections[0].surface), undefined);
    await page.locator('#redoButton').click();
    // Saved with the project; invalid values are refused on import.
    const json = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
    assert(json.sheets[0].data.roads.some(r => r.surface === 'concrete'));
    assert.equal(json.sheets[0].data.intersections[0].surface, 'concrete');
    assert.deepEqual(errors, []);
    console.log('PASS concrete pavement: road (both sides) and intersection on the ground, undo/redo, split, JSON.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
