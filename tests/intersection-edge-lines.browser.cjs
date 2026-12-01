/* An ordinary intersection's own edge lines (curbs round each corner and
   along the approaches, the double yellow up to the throat, raised approach
   median wraps) are longitudinal targets `ie:<item>:<edge>`: Markings ›
   Longitudinal selects them by clicking, edits them (the first edit replaces
   the default), deletes them to No line, restores the default, undoes, and
   Duplicate Intersection remaps their ids. PLAYWRIGHT_MODULE and CHROME_PATH
   as in the other browser regressions; opens index.html over file:// unless
   STRIPEMAKER_URL is set. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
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
    await page.getByRole('button', { name: 'Intersections', exact: true }).click(); await page.locator('#newIntersection').click();
    await page.waitForFunction(() => StripeMaker.sheets.selected?.intersections?.length === 1);
    await page.evaluate(() => {
      const A = StripeMaker, s = A.sheets.selected, i = s.intersections[0];
      s.view = { scale: 1.2, x: 700 - i.x * 1.2, y: 500 - i.y * 1.2, fitted: false };
      A.roadEditor.render(); A.history.rebase();
    });
    await page.keyboard.press('Escape');
    // Targets: four corners and four throat double yellows (two lines each).
    const targets = () => page.evaluate(() => StripeMaker.intersections.lineTargets(StripeMaker.sheets.selected).filter(t => t.on.edge != null)
      .map(t => ({ key: t.key, on: t.on, mid: t.points[Math.floor(t.points.length / 2)], points: t.points })));
    let list = await targets();
    assert.equal(list.filter(t => t.on.edge.startsWith('corner:')).length, 4, 'a target per corner');
    assert.equal(list.filter(t => t.on.edge.startsWith('center:')).length, 8, 'both yellow lines of each two-way approach');
    // Defaults are drawn as before: white curbs, yellow centerlines.
    const strokes = () => page.evaluate(() => [...StripeMaker.sheets.selected.roadLayer.querySelectorAll('path.roadMarking[data-edge]')].map(p => p.getAttribute('stroke')));
    const drawn = await strokes();
    assert.equal(drawn.length, 12, `12 edge-line strokes: ${drawn.length}`);
    const client = p => page.evaluate(p => {
      const box = document.getElementById('previewStage').getBoundingClientRect(), v = StripeMaker.sheets.selected.view;
      return { x: box.left + v.x + p.x * v.scale, y: box.top + v.y + p.y * v.scale };
    }, p);
    const click = async p => { const c = await client(p); await page.mouse.click(c.x, c.y); };

    await page.locator('[data-editor="markingsEditor"]').click(); await page.locator('#markingsLongitudinalTab').click();
    // Click a corner's curb line along the approach: its default is selected.
    const corner = list.find(t => t.on.edge.startsWith('corner:'));
    await click(corner.points[1]);
    let state = await page.evaluate(() => StripeMaker.longitudinal.diagnostics());
    assert.equal(state.selectedDefault, corner.key, 'clicking the curb line selects its default');
    // First edit: color yellow replaces the default along the whole corner.
    await selectChoice(page.locator('#lineColor'), 'yellow');
    let lines = await page.evaluate(() => structuredClone(StripeMaker.sheets.selected.lines));
    assert.equal(lines.length, 1); assert.deepEqual(lines[0].on, corner.on); assert.equal(lines[0].replacesDefault, true);
    assert.equal(lines[0].color, 'yellow');
    const yellow = await page.evaluate(() => StripeMaker.roadEditor.markingStyle?.yellow ?? null);
    const after = await strokes();
    assert.equal(after.length, 12);
    if (yellow) assert.equal(after.filter(c => c === yellow).length, drawn.filter(c => c === yellow).length + 1, 'corner now yellow');
    // Delete: No line, then Restore Default.
    await page.locator('#deleteLine').click();
    assert.equal((await strokes()).length, 11, 'deleted corner line is gone');
    await click(corner.points[1]); // select the No line left behind
    await page.locator('#restoreLine').waitFor();
    await page.locator('#restoreLine').click();
    assert.deepEqual(await strokes(), drawn, 'default restored');
    await page.locator('#undoButton').click();
    assert.equal((await strokes()).length, 11, 'undo brings back the deletion');

    // The throat double yellow: drag a skip line along one stripe.
    const center = list.find(t => t.on.edge.startsWith('center:'));
    await page.locator('#chooseLine').click(); await page.locator('#markingSearch').fill('skip'); await page.locator('#markingGrid button[data-type]').first().click();
    const a = await client(center.points[0]), b = await client(center.points.at(-1));
    const at = f => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    await page.mouse.move(at(0.1).x, at(0.1).y); await page.mouse.down(); await page.mouse.move(at(0.9).x, at(0.9).y, { steps: 8 }); await page.mouse.up();
    lines = await page.evaluate(() => structuredClone(StripeMaker.sheets.selected.lines));
    const placed = lines.find(l => l.on.edge === center.on.edge);
    assert(placed, `line drawn on the throat line: ${JSON.stringify(lines)}`);
    assert(placed.to - placed.from > 0.6, 'covers the dragged stretch');

    // Duplicate remaps edge ids to the copy's approaches.
    await page.evaluate(() => StripeMaker.intersections.select?.(StripeMaker.sheets.selected.intersections[0].id));
    await page.locator('#duplicateIntersection').evaluate(b => b.click());
    const dup = await page.evaluate(() => { const s = StripeMaker.sheets.selected, i = s.intersections[1]; return { ids: i.approaches.map(a => a.id), lines: s.lines.filter(l => l.on.intersection === i.id) }; });
    assert.equal(dup.lines.length, lines.length, 'lines copied with the intersection');
    for (const l of dup.lines) for (const part of l.on.edge.split(':').slice(1).filter(p => p !== 'L' && p !== 'R' && p !== '0' && p !== '1')) assert(dup.ids.includes(part), `remapped ${l.on.edge}`);
    const keys = new Set((await targets()).map(t => t.key));
    for (const l of dup.lines) assert(keys.has(`ie:${l.on.intersection}:${l.on.edge}`), 'copied lines find their targets');
    // Project JSON keeps them.
    const json = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
    assert(json.sheets[0].data.lines.some(l => l.on.edge === center.on.edge));
    assert.deepEqual(errors, []);
    console.log('PASS intersection edge lines: curb/centerline targets, select default, edit, delete/restore, undo, drag a line, duplicate remap, JSON.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
