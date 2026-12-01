/* Repeating lateral markings carry on upstream through an ordinary
   intersection: from a road lane leaving an outgoing mouth, back along the
   (straightest) movement into that lane, onto the road lane ending at the
   movement's incoming mouth. No copy is stamped inside the intersection, and
   the square repeat handle drags back through it. Without a movement the
   repeat stops at the mouth. Same setup as markings.browser.cjs:
   PLAYWRIGHT_MODULE, CHROME_PATH, STRIPEMAKER_URL. */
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
    // 6 px per foot. A four-leg intersection at (15000, 15000); traffic heads
    // west: road 1 arrives at the east mouth, a through movement crosses, and
    // road 2 leaves the west mouth. A through arrow near road 2's far end
    // repeats every 50 ft for 400 ft.
    const build = withMovement => page.evaluate(withMovement => {
      const app = StripeMaker, s = app.sheets.selected, G = app.intersectionGeometry; s.inchesPerPixel = 2;
      const x = G.create(); Object.assign(x, { x: 15000, y: 15000 }); G.normalize(x);
      const east = x.approaches.find(a => a.angle === 0) ?? x.approaches[0];
      const west = x.approaches.reduce((w, a) => (Math.abs(((a.angle - east.angle) % 360 + 360) % 360 - 180) < Math.abs(((w.angle - east.angle) % 360 + 360) % 360 - 180) ? a : w));
      const through = G.movement(east, 0, west, 0);
      x.movements = [through]; s.intersections = [x]; s.roads = []; s.joints = []; s.markings = [];
      app.roadEditor.render();
      const route = app.intersections.laneTracks(s).find(t => t.movement).line, start = route[0], end = route.at(-1);
      const u = { x: (end.x - start.x) / Math.hypot(end.x - start.x, end.y - start.y), y: (end.y - start.y) / Math.hypot(end.x - start.x, end.y - start.y) };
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
      if (!withMovement) x.movements = [];
      s.markings = [{ id: 'arrow', type: 'through', on: { road: 2, lane: 0 }, back: 10, repeat: { length: withMovement ? 400 : 0, spacing: 50 } }];
      s.view = { x: 700 - 15000 * 0.4, y: 500 - 15000 * 0.4, scale: 0.4, fitted: false };
      app.roadEditor.render(); app.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange'));
      return { start, end, u };
    }, withMovement);
    const centers = () => page.evaluate(() => StripeMaker.markings.outlines('arrow').map(hit => ({
      x: hit.reduce((s, p) => s + p.x, 0) / hit.length, y: hit.reduce((s, p) => s + p.y, 0) / hit.length })));
    const client = p => page.evaluate(p => {
      const box = document.getElementById('previewStage').getBoundingClientRect(), v = StripeMaker.sheets.selected.view;
      return { x: box.left + v.x + p.x * v.scale, y: box.top + v.y + p.y * v.scale };
    }, p);
    await page.locator('[data-editor="markingsEditor"]').click();

    // Distance west of the east mouth, along the travel direction, in feet.
    const g = await build(true), feet = p => ((p.x - g.start.x) * g.u.x + (p.y - g.start.y) * g.u.y) / 6;
    const mouthToMouth = feet(g.end);
    let list = await centers();
    const onRoad2 = list.filter(p => feet(p) > mouthToMouth), inside = list.filter(p => feet(p) >= 0 && feet(p) <= mouthToMouth), onRoad1 = list.filter(p => feet(p) < 0);
    assert(onRoad2.length >= 3, `copies on the road leaving the intersection: ${onRoad2.length}`);
    assert.equal(inside.length, 0, `no copy inside the intersection: ${JSON.stringify(inside)}`);
    assert(onRoad1.length >= 2, `copies carried onto the approaching road: ${onRoad1.length}`);
    for (const p of onRoad1) assert(Math.abs((p.x - g.start.x) * g.u.y - (p.y - g.start.y) * g.u.x) < 2, 'centered in road 1\'s lane');
    // Copies stay on their 50 ft spacing across the intersection.
    const all = list.map(feet).sort((a, b) => b - a);
    for (const d of all) assert(Math.abs(((all[0] - d) / 50) - Math.round((all[0] - d) / 50)) < 0.05, `on the 50 ft cycle: ${(all[0] - d).toFixed(2)}`);

    // Drag the repeat handle from road 2, through the intersection, onto road 1.
    await page.evaluate(() => { const s = StripeMaker.sheets.selected; s.markings[0].repeat.length = 0; StripeMaker.roadEditor.render(); });
    await page.evaluate(() => StripeMaker.markings.focusAt(StripeMaker.markings.outlines('arrow')[0].reduce((s, p, _, a) => ({ x: s.x + p.x / a.length, y: s.y + p.y / a.length }), { x: 0, y: 0 })));
    await page.locator('.markingRepeat').waitFor();
    const handle = await page.locator('.markingRepeat').boundingBox();
    const target = { x: g.start.x - g.u.x * 600, y: g.start.y - g.u.y * 600 }, to = await client(target);
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 20 }); await page.mouse.up();
    const marking = await page.evaluate(() => structuredClone(StripeMaker.sheets.selected.markings[0]));
    assert(marking.repeat.length > 166 + mouthToMouth, `repeat reaches through onto road 1: ${marking.repeat.length.toFixed(1)} ft`);
    const moved = await page.locator('.markingRepeat').boundingBox();
    assert(Math.hypot(moved.x + moved.width / 2 - to.x, moved.y + moved.height / 2 - to.y) < 12, 'handle follows the pointer onto road 1');
    list = await centers();
    assert(list.some(p => feet(p) < 0) && !list.some(p => feet(p) >= 0 && feet(p) <= mouthToMouth), 'copies past the intersection, none inside');

    // Without a movement the chain ends at the mouth: the handle stops there.
    await build(false);
    await page.evaluate(() => StripeMaker.markings.focusAt(StripeMaker.markings.outlines('arrow')[0].reduce((s, p, _, a) => ({ x: s.x + p.x / a.length, y: s.y + p.y / a.length }), { x: 0, y: 0 })));
    await page.locator('.markingRepeat').waitFor();
    const h2 = await page.locator('.markingRepeat').boundingBox();
    await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2); await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 20 }); await page.mouse.up();
    const stopped = await page.evaluate(() => StripeMaker.sheets.selected.markings[0].repeat.length);
    assert(stopped < 167, `no movement: the repeat stays on road 2 (${stopped.toFixed(1)} ft)`);
    assert.deepEqual(errors, []);
    console.log('PASS marking repeat through intersections: carried along the movement onto the approaching road, none stamped inside, spacing kept, handle drags through; stops without a movement.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
