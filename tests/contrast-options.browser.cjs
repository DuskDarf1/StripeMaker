/* High contrast options: a lateral marking's contrast width, the
   alternative (black on both sides) contrast for lateral markings and
   longitudinal lines. Same setup as markings.browser.cjs: PLAYWRIGHT_MODULE,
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
    await page.evaluate(() => {
      const s = StripeMaker.sheets.selected; s.inchesPerPixel = 2;
      s.roads = [{ id: 1, lanes: 2, laneWidth: 12, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] }];
      s.joints = [{ id: 1, x: 14000, y: 15000, dir: { x: 1, y: 0 }, root: 1, links: [] }, { id: 2, x: 15400, y: 15000, dir: { x: 1, y: 0 }, root: 1, links: [] }];
      s.markings = [{ id: 'm1', type: 'through', on: { road: 1, lane: 0 }, back: 25 }];
      s.lines = [{ id: 'l1', style: 'skip', color: 'white', on: { road: 1, k: 1 }, from: 0, to: 1 }];
      s.view = { scale: .5, x: -6600, y: -7000, fitted: false };
      StripeMaker.roadEditor.render(); StripeMaker.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange'));
    });
    assert(await page.evaluate(() => [14964, 15036].some(y => StripeMaker.markings.focusAt({ x: 15240, y }))), 'marking focused');
    await page.locator('#markingContrast').check();
    const m = () => page.evaluate(() => structuredClone(StripeMaker.sheets.selected.markings[0]));
    assert.equal((await m()).contrast, 'border');
    assert(await page.locator('#markingContrastAlt').isVisible());
    assert.equal(await page.locator('#markingContrastWidthValue').inputValue(), '1.5');
    await page.locator('#markingContrastAlt').check();
    assert.equal((await m()).contrast, 'alternative');
    assert.equal(await page.locator('#markingContrastStyleRow').isVisible(), false);
    await page.locator('#markingContrastWidthValue').fill('3');
    assert.equal((await m()).contrastWidth, 3);
    const stroke = await page.evaluate(() => [...StripeMaker.sheets.selected.roadLayer.querySelectorAll('.laneMarkings path[stroke="#000000"]')].map(p => p.getAttribute('stroke-linejoin')));
    assert(stroke.length && stroke.every(j => j === 'miter'), `alternative border has square corners: ${stroke}`);
    await page.locator('#markingContrastAlt').uncheck();
    assert.equal((await m()).contrast, 'border');
    assert(await page.evaluate(() => [...StripeMaker.sheets.selected.roadLayer.querySelectorAll('.laneMarkings path[stroke="#000000"]')].every(p => p.getAttribute('stroke-linejoin') === 'round')), 'border rounds them');
    await page.locator('#undoButton').click();
    assert.equal((await m()).contrast, 'alternative');
    // Longitudinal line
    await page.evaluate(() => StripeMaker.longitudinal.focus('l1'));
    assert.equal(await page.locator('#lineContrastAlt').isVisible(), false);
    await page.locator('#lineContrast').check();
    await page.locator('#lineContrastAlt').check();
    const line = await page.evaluate(() => StripeMaker.sheets.selected.lines[0]);
    assert.equal(line.contrast, 'alternative');
    const dashed = await page.evaluate(() => [...StripeMaker.sheets.selected.roadLayer.querySelectorAll('.roadMarking')].filter(p => p.getAttribute('stroke') === '#000000').map(p => [p.getAttribute('stroke-dasharray'), p.getAttribute('stroke-width')]));
    assert(dashed.length && dashed[0][0], JSON.stringify(dashed));
    const json = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
    assert.equal(json.sheets[0].data.markings[0].contrast, 'alternative');
    assert.deepEqual(errors, []);
    assert.deepEqual(dashed[0], ['60.000 180.000', '4.5'], '9 in black dashes in step with the 10-30 skip');
    console.log('PASS contrast options: lateral width and alternative contrast, line alternative contrast, undo, JSON.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
