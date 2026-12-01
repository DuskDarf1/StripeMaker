/* Elements › No bike lanes keeps a road an ordinary road where it joins a bike
   lane: its lanes don't inherit the bike lane, a bike lane ending there isn't
   carried onto it (no lane grown), and toggling it off brings the automatic
   behavior back. Same setup as markings.browser.cjs: PLAYWRIGHT_MODULE,
   CHROME_PATH, STRIPEMAKER_URL. */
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
    await page.waitForFunction(() => StripeMaker.sheets.ready && StripeMaker.roadEditor);
    await page.locator('#blankSheet').evaluate(b => b.click());
    await page.waitForFunction(() => StripeMaker.sheets.selected);
    const types = () => page.evaluate(() => StripeMaker.sheets.selected.roads.map(r => ({ id: r.id, lanes: r.lanes, flag: Boolean(r.noBikeLanes), types: structuredClone(r.laneTypes ?? {}) })));
    const focus = id => page.evaluate(id => StripeMaker.roadEditor.focusRoad(StripeMaker.sheets.selected.roads.find(r => r.id === id)), id);
    const box = page.locator('#noBikeLanes');

    // A standalone bike lane joined head-on to a one-lane road: the road turns
    // into a bike lane until No bike lanes is checked.
    await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected; s.inchesPerPixel = 2;
      s.roads = [
        { id: 1, lanes: 1, laneWidth: 12, laneTypes: { 0: { type: 'bike', width: 5 } }, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] },
        { id: 2, lanes: 1, laneWidth: 12, ends: [{ joint: 2, sign: 1, length: null }, { joint: 3, sign: 1, length: null }] },
      ];
      s.joints = [
        { id: 1, x: 14000, y: 15000, dir: { x: 1, y: 0 }, root: 1, links: [] },
        { id: 2, x: 14600, y: 15000, dir: { x: 1, y: 0 }, root: 1, links: [{ a: 1, ai: 0, b: 2, bi: 0 }] },
        { id: 3, x: 15400, y: 15000, dir: { x: 1, y: 0 }, root: 2, links: [] },
      ];
      s.view = { scale: .5, x: -6600, y: -7000, fitted: false };
      app.roadEditor.render(); app.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange'));
    });
    await focus(2);
    // Any edit runs bike lane upkeep; the plain road inherits the bike lane.
    await box.check(); await box.uncheck();
    let roads = await types();
    assert.equal(roads[1].types[0]?.type, 'bike', 'joined road inherits the bike lane by default');
    assert.equal(await box.isChecked(), false);
    await box.check();
    roads = await types();
    assert(roads[1].flag, 'flag saved on the road');
    assert.equal(roads[1].types[0], undefined, 'road stays a travel lane');
    assert.equal(roads[0].types[0].type, 'bike', 'the bike lane itself is untouched');
    // Undo brings the inherited bike lane back; redo removes it again.
    await page.locator('#undoButton').click();
    assert.equal((await types())[1].types[0]?.type, 'bike');
    await page.locator('#redoButton').click();
    assert.equal((await types())[1].types[0], undefined);

    // A two-lane road whose bike lane ends where a side road leaves would carry
    // the bike lane onto the through road, growing a lane. Not with the flag.
    const build = flag => page.evaluate(flag => {
      const app = StripeMaker, s = app.sheets.selected;
      s.roads = [
        { id: 1, lanes: 2, laneWidth: 12, laneTypes: { 1: { type: 'bike', width: 5 } }, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] },
        { id: 2, lanes: 1, laneWidth: 12, ...(flag ? { noBikeLanes: true } : {}), ends: [{ joint: 2, sign: 1, length: null }, { joint: 3, sign: 1, length: null }] },
        { id: 3, lanes: 1, laneWidth: 12, ends: [{ joint: 2, sign: 1, length: null }, { joint: 4, sign: 1, length: null }] },
      ];
      s.joints = [
        { id: 1, x: 14000, y: 15000, dir: { x: 1, y: 0 }, root: 1, links: [] },
        { id: 2, x: 14600, y: 15000, dir: { x: 1, y: 0 }, root: 1, links: [{ a: 1, ai: 0, b: 2, bi: 0 }] },
        { id: 3, x: 15400, y: 15000, dir: { x: 1, y: 0 }, root: 2, links: [] },
        { id: 4, x: 15200, y: 15500, dir: { x: .6, y: .8 }, root: 3, links: [] },
      ];
      app.roadEditor.render(); app.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange'));
    }, flag);
    await build(false); await focus(3); await page.locator('#keepWidthAtJoins').check();
    roads = await types();
    assert.equal(roads[1].lanes, 2, 'through road grows a bike lane by default');
    assert.equal(roads[1].types[1]?.type, 'bike');
    await build(true); await focus(3); await page.locator('#keepWidthAtJoins').check();
    roads = await types();
    assert.equal(roads[1].lanes, 1, 'flagged through road grows no lane');
    assert.deepEqual(roads[1].types, {});

    // Two-way roads: the flag applies to both sides, and survives JSON.
    await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected;
      s.roads = [{ id: 1, lanes: 1, laneWidth: 12, ends: [{ joint: 2, sign: -1, length: null }, { joint: 1, sign: -1, length: null }] },
        { id: 2, lanes: 1, laneWidth: 12, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] }];
      const link = { a: 1, ai: 0, b: 2, bi: 0, pair: true, median: 0 };
      s.joints = [{ id: 1, x: 14000, y: 15000, dir: { x: 1, y: 0 }, root: 2, links: [link] }, { id: 2, x: 15000, y: 15000, dir: { x: 1, y: 0 }, root: 2, links: [{ ...link }] }];
      app.roadEditor.render(); app.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange'));
    });
    await focus(2); await box.check();
    assert.deepEqual((await types()).map(r => r.flag), [true, true]);
    const json = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
    assert(json.sheets[0].data.roads.every(r => r.noBikeLanes));
    await focus(1); assert.equal(await box.isChecked(), true);
    await box.uncheck();
    assert.deepEqual((await types()).map(r => r.flag), [false, false]);
    assert.deepEqual(errors, []);
    console.log('PASS No bike lanes: no inherited bike lane, no carried-on lane, undo/redo, two-way, JSON.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
