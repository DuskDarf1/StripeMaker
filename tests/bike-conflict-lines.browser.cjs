/* Markings › Longitudinal edits bike lane conflict markings: a bike lane line
   whose conflict stretch is 2'-4' dotted is a default in parts (solid, dotted,
   gap). Clicking the dots selects just that part; the first edit turns every
   part into its own line, so the rest stay where they were; Delete removes
   only the dots; a line drawn over the dots replaces them; Restore Default
   brings the automatic marking back. A buffered bike lane's second line is a
   target too. Same setup as markings.browser.cjs: PLAYWRIGHT_MODULE,
   CHROME_PATH, STRIPEMAKER_URL. */
const assert = require('node:assert/strict');
const selectChoice = require('./select-choice.cjs');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.STRIPEMAKER_URL || pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.waitForFunction(() => StripeMaker.sheets.ready && StripeMaker.roadEditor);
    await page.locator('#blankSheet').evaluate(b => b.click());
    await page.waitForFunction(() => StripeMaker.sheets.selected);
    // A buffered bike lane moving over where its inside lane leaves on a ramp
    // (Exhibit 223-3 B): 50 ft dotted, 30 ft gap, 20 ft dotted before the joint.
    await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected; s.inchesPerPixel = 2;
      s.roads = [
        { id: 1, lanes: 4, laneWidth: 12, laneTypes: { 3: { type: 'bufferedBike', width: 7 } }, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] },
        { id: 2, lanes: 3, laneWidth: 12, laneTypes: { 2: { type: 'bufferedBike', width: 7 } }, ends: [{ joint: 2, sign: 1, length: null }, { joint: 3, sign: 1, length: null }] },
        { id: 3, lanes: 1, laneWidth: 12, ends: [{ joint: 2, sign: 1, length: 300 }, { joint: 4, sign: 1, length: null }] }];
      s.joints = [{ id: 1, x: 15000, y: 16000, dir: { x: 0, y: -1 }, root: 1, links: [] },
        { id: 2, x: 15000, y: 15000, dir: { x: 0, y: -1 }, root: 1, links: [{ a: 1, ai: 0, b: 2, bi: 0 }, { a: 1, ai: 1, b: 2, bi: 1 }, { a: 1, ai: 2, b: 2, bi: 2 }, { a: 1, ai: 2, b: 3, bi: 0 }] },
        { id: 3, x: 14960, y: 13000, dir: { x: 0, y: -1 }, root: 2, links: [] }, { id: 4, x: 16500, y: 13500, dir: { x: 0.7, y: -0.7 }, root: 3, links: [] }];
      s.view = { scale: 1, x: 700 - 15000, y: 450 - 15300, fitted: false };
      app.roadEditor.render(); app.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange'));
    });
    await page.locator('[data-editor="markingsEditor"]').click();
    await page.locator('#markingsLongitudinalTab').click();
    const L = 'StripeMaker.longitudinal';
    const parts = key => page.evaluate(({ key }) => StripeMaker.longitudinal.partsOf(StripeMaker.sheets.selected, key), { key });
    const lines = () => page.evaluate(() => structuredClone(StripeMaker.sheets.selected.lines ?? []));
    const state = () => page.evaluate(`${L}.diagnostics()`);
    // Sheet point on a target at a fraction, then its client position.
    const client = (on, f) => page.evaluate(({ on, f }) => {
      const p = StripeMaker.longitudinal.pathOf({ on, from: f, to: f })[0];
      const box = document.getElementById('previewStage').getBoundingClientRect(), v = StripeMaker.sheets.selected.view;
      return { x: box.left + v.x + p.x * v.scale, y: box.top + v.y + p.y * v.scale };
    }, { on, f });
    // White dots drawn along the stretch (short solid pieces, roughly 2 ft).
    const dots = (on, from, to, any = false) => page.evaluate(({ on, from, to, any }) => {
      const s = StripeMaker.sheets.selected, line = StripeMaker.longitudinal.pathOf({ on, from, to });
      const near = (x, y) => line.slice(1).some((b, i) => {
        const a = line[i], dx = b.x - a.x, dy = b.y - a.y, f = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(a.x + dx * f - x, a.y + dy * f - y) < 4;
      });
      return [...s.roadLayer.querySelectorAll('.roadMarking')].filter(p => {
        const pts = p.getAttribute('d').slice(1).split('L').map(q => q.split(' ').map(Number));
        const length = pts.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
        return (any ? length > 8 : !p.getAttribute('stroke-dasharray') && length > 8 && length < 16) && pts.every(([x, y]) => near(x, y));
      }).length;
    }, { on, from, to, any });

    // The bike lane's inside line (k = 3) and buffer line come in parts.
    const inside = await parts('r:1:3'), buffer = await parts('r:1:3:b');
    assert(inside && buffer, 'conflict lines are defaults in parts');
    assert.deepEqual(inside.map(p => p.line.style), ['solid', 'dottedGuide', 'dottedGuide']);
    assert.deepEqual(buffer.map(p => p.line.style), ['solid', 'dottedGuide', 'dottedGuide']);
    const long = inside[1], on = { road: 1, k: 3 };
    assert(Math.abs((long.to - long.from) * 1000 / 6 - 50) < 3, `50 ft of dots, got ${JSON.stringify(long)}`);
    const before = await dots(on, long.from, long.to);
    assert(before >= 6, `dots drawn: ${before}`);

    // Clicking the dots selects that part as the default.
    let p = await client(on, (long.from + long.to) / 2);
    await page.mouse.click(p.x, p.y);
    let st = await state();
    assert.equal(st.selectedDefault, 'r:1:3');
    assert.equal(st.selectedPart, 1);
    assert.match(await page.locator('#lineName').textContent(), /Selected default: Dotted guide line/);
    // Delete removes only the dots; the solid line and 20 ft dots stay as lines.
    await page.keyboard.press('Delete');
    let list = await lines();
    assert.deepEqual(list.map(l => [l.style, l.replacesDefault]), [['solid', true], ['dottedGuide', true]]);
    assert.equal(await dots(on, long.from, long.to), 0, 'deleted dots are gone');
    // (now a drawn dotted guide line, one dashed path)
    assert(await dots(on, inside[2].from, inside[2].to, true) >= 1, 'the 20 ft dots stay');
    // Undo brings the automatic dots back.
    await page.locator('#undoButton').click();
    assert.deepEqual(await lines(), []);
    assert.equal(await dots(on, long.from, long.to), before);

    // Changing the dots' color makes each part a line, the chosen one yellow.
    await page.mouse.click(p.x, p.y);
    await selectChoice(page.locator('#lineColor'), 'yellow');
    list = await lines();
    assert.deepEqual(list.map(l => [l.style, l.color]), [['solid', 'white'], ['dottedGuide', 'yellow'], ['dottedGuide', 'white']]);
    assert(Math.abs(list[1].from - long.from) < 1e-9 && Math.abs(list[1].to - long.to) < 1e-9);
    assert.equal(await page.locator('#restoreLine').isVisible(), true);
    await page.locator('#restoreLine').click();
    assert.deepEqual(await lines(), []);
    st = await state();
    assert.equal(st.selectedDefault, 'r:1:3'); assert.equal(st.selectedPart, 1);
    await page.keyboard.press('Escape');

    // A line drawn over the dots replaces them there.
    await page.evaluate(({ long }) => {
      const s = StripeMaker.sheets.selected;
      s.lines = [{ id: 'x', style: 'solid', color: 'white', on: { road: 1, k: 3 }, from: long.from, to: long.to }];
      StripeMaker.roadEditor.render();
    }, { long });
    assert.equal(await dots(on, long.from + .01, long.to - .01), 0, 'drawn line covers the dots');
    assert(await dots(on, inside[2].from, inside[2].to) >= 2);
    await page.evaluate(() => { StripeMaker.sheets.selected.lines = []; StripeMaker.roadEditor.render(); });

    // The buffer's dots are editable too.
    const bufferOn = { road: 1, k: 3, buffer: true };
    const bufferBefore = await dots(bufferOn, buffer[1].from, buffer[1].to);
    assert(bufferBefore >= 6, `buffer dots drawn: ${bufferBefore}`);
    p = await client(bufferOn, (buffer[1].from + buffer[1].to) / 2);
    await page.mouse.click(p.x, p.y);
    st = await state();
    assert.equal(st.selectedDefault, 'r:1:3:b');
    await page.keyboard.press('Delete');
    list = await lines();
    assert(list.every(l => l.on.buffer && l.on.k === 3), JSON.stringify(list));
    assert.equal(await dots(bufferOn, buffer[1].from, buffer[1].to), 0);
    assert(await dots(on, long.from, long.to) >= before, 'inside line untouched');

    // Saved with the project.
    const json = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
    assert(json.sheets[0].data.lines.some(l => l.on.buffer));
    assert.deepEqual(errors, []);
    console.log('PASS bike conflict lines: dots selectable in parts, delete, recolor, restore, covered by drawn lines, buffer line, undo, JSON.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
