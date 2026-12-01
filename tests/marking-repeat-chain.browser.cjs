/* Repeating lateral markings carry on upstream across road nodes: copies past
   a lane's start go on the lane feeding it (explicit lane link, or a lane that
   lines up at the shared joint), following that road's curve, and the square
   repeat handle drags and steps back across the node. Same setup as
   markings.browser.cjs: PLAYWRIGHT_MODULE, CHROME_PATH, STRIPEMAKER_URL. */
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
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 1600, 1200); return c.toDataURL().split(',')[1]; });
    await page.locator('#sheetFile').setInputFiles({ name: 'Repeat chain.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForFunction(() => StripeMaker.sheets.selected);
    // 6 px per foot. Road 1 heads north then curves east into joint 2; road 2
    // carries straight on east for 100 ft. A through arrow near road 2's end
    // repeats every 50 ft for 150 ft, so the last two copies fall on road 1.
    const build = links => page.evaluate(links => {
      const s = StripeMaker.sheets.selected; s.inchesPerPixel = 2;
      s.roads = [
        { id: 1, lanes: 2, laneWidth: 12, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] },
        { id: 2, lanes: 2, laneWidth: 12, ends: [{ joint: 2, sign: 1, length: null }, { joint: 3, sign: 1, length: null }] },
      ];
      s.joints = [
        { id: 1, x: 300, y: 1100, dir: { x: 0, y: -1 }, root: 1, links: [] },
        { id: 2, x: 700, y: 600, dir: { x: 1, y: 0 }, root: 1, links: links ? [{ a: 1, ai: 0, b: 2, bi: 0 }, { a: 1, ai: 1, b: 2, bi: 1 }] : [] },
        { id: 3, x: 1300, y: 600, dir: { x: 1, y: 0 }, root: 2, links: [] },
      ];
      s.markings = [{ id: 'arrow', type: 'through', on: { road: 2, lane: 0 }, back: 10, repeat: { length: 150, spacing: 50 } }];
      s.view = { x: 0, y: 0, scale: 0.75, fitted: false };
      StripeMaker.roadEditor.render(); StripeMaker.sheets.save(s);
      document.dispatchEvent(new CustomEvent('sheetchange'));
    }, links);
    const centers = () => page.evaluate(() => StripeMaker.markings.outlines('arrow').map(hit => ({
      x: hit.reduce((s, p) => s + p.x, 0) / hit.length, y: hit.reduce((s, p) => s + p.y, 0) / hit.length })));
    const client = p => page.evaluate(p => {
      const box = document.getElementById('previewStage').getBoundingClientRect(), v = StripeMaker.sheets.selected.view;
      return { x: box.left + v.x + p.x * v.scale, y: box.top + v.y + p.y * v.scale };
    }, p);
    // A point a fraction f along road 1's line, centered in lane 0.
    const onRoad1 = f => page.evaluate(f => {
      const t = StripeMaker.roadEditor.laneTracks(StripeMaker.sheets.selected).find(t => t.road === 1);
      const i = Math.round(f * (t.line.length - 1)), a = t.line[Math.max(0, i - 1)], b = t.line[Math.min(t.line.length - 1, i + 1)];
      const len = Math.hypot(b.x - a.x, b.y - a.y), c = (t.bounds[i][0] + t.bounds[i][1]) / 2;
      return { x: t.line[i].x - (b.y - a.y) / len * c, y: t.line[i].y + (b.x - a.x) / len * c };
    }, f);
    await page.locator('[data-editor="markingsEditor"]').click();

    for (const links of [true, false]) {
      await build(links);
      const list = await centers();
      assert.equal(list.length, 4, `four copies (${links ? 'linked' : 'aligned'} lanes)`);
      const road2 = list.filter(p => p.x > 700), road1 = list.filter(p => p.x < 700);
      assert.equal(road2.length, 2, 'two copies on road 2');
      assert.equal(road1.length, 2, 'two copies carried onto road 1');
      // Following road 1's curve, not a straight extension of road 2's lane.
      const lane0 = road2[0].y;
      for (const p of road1) assert(p.y > lane0 + 10, `copy on road 1's curve, y ${p.y.toFixed(1)}`);
      for (const p of road2) assert(Math.abs(p.y - lane0) < 1, 'road 2 copies stay in their lane');
    }

    // Drag the repeat handle back onto road 1, past the node.
    await page.evaluate(() => StripeMaker.markings.focusAt(StripeMaker.markings.outlines('arrow')[0].reduce((s, p, _, a) => ({ x: s.x + p.x / a.length, y: s.y + p.y / a.length }), { x: 0, y: 0 })));
    await page.locator('.markingRepeat').waitFor();
    const handle = await page.locator('.markingRepeat').boundingBox();
    const target = await onRoad1(0.3), to = await client(target);
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 }); await page.mouse.up();
    let marking = await page.evaluate(() => structuredClone(StripeMaker.sheets.selected.markings[0]));
    assert(marking.repeat.length > 150, `repeat reaches well onto road 1: ${marking.repeat.length.toFixed(1)} ft`);
    const moved = await page.locator('.markingRepeat').boundingBox();
    assert(Math.hypot(moved.x + moved.width / 2 - to.x, moved.y + moved.height / 2 - to.y) < 12, 'handle follows the pointer onto road 1');
    const copies = await centers();
    assert.equal(copies.length, Math.floor(marking.repeat.length / 50 + 1e-6) + 1);
    assert(copies.filter(p => p.x < 700).every(p => p.y > copies[0].y + 10), 'every upstream copy follows road 1');

    // Arrow keys step the range past the node too, and stop at road 1's start.
    // The pointer still rests on a lane, so Shift also redraws the hover
    // preview; the handle must keep focus through it.
    const before = marking.repeat.length;
    await page.locator('.markingRepeat').press('Shift+ArrowDown');
    marking = await page.evaluate(() => structuredClone(StripeMaker.sheets.selected.markings[0]));
    assert(Math.abs(marking.repeat.length - before - 10) < 1e-6, 'Shift+Down adds 10 ft upstream of the node');
    for (let i = 0; i < 60; i++) await page.locator('.markingRepeat').press('Shift+ArrowDown');
    const reach = await page.evaluate(() => StripeMaker.sheets.selected.markings[0].repeat.length);
    const road1Feet = await page.evaluate(() => { const t = StripeMaker.roadEditor.laneTracks(StripeMaker.sheets.selected).find(t => t.road === 1); let s = 0; for (let i = 1; i < t.line.length; i++) s += Math.hypot(t.line[i].x - t.line[i - 1].x, t.line[i].y - t.line[i - 1].y); return s / 6; });
    assert(reach < 100 + road1Feet && reach > 100 + road1Feet - 40, `stops at road 1's start: ${reach.toFixed(1)} of ${(100 + road1Feet).toFixed(1)} ft`);

    // Undo restores the earlier range.
    await page.locator('#undoButton').click();
    assert(await page.evaluate(() => StripeMaker.sheets.selected.markings[0].repeat.length) < reach);
    assert.deepEqual(errors, []);
    console.log('PASS marking repeats continue across road nodes: linked and aligned lanes, curved upstream road, handle drag, arrow keys, reach limit, undo.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
