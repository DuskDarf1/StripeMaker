/* Lateral markings in and through ordinary-intersection movements: each
   movement is a one-lane track along its path. Clicking inside the
   intersection on a movement places the marking on it ({ intersection,
   movement, lane }); approach lanes still win where they overlap; deleting
   the movement drops the marking; undo and JSON keep it. Same setup as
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
    await page.waitForFunction(() => StripeMaker.sheets.ready && StripeMaker.intersections);
    await page.locator('#blankSheet').evaluate(b => b.click());
    await page.waitForFunction(() => StripeMaker.sheets.selected);
    // A four-leg intersection with a left turn from approach 1 (incoming lane
    // 0) to the next approach counterclockwise.
    const turn = await page.evaluate(() => {
      const app = StripeMaker, s = app.sheets.selected, G = app.intersectionGeometry; s.inchesPerPixel = 2;
      const x = G.create(); Object.assign(x, { x: 15000, y: 15000 }); G.normalize(x);
      const a = x.approaches[0];
      const left = G.movement(a, 0, x.approaches[1], 0);
      x.movements = [left]; s.intersections = [x];
      s.view = { scale: 1, x: 700 - 15000, y: 500 - 15000, fitted: false };
      app.roadEditor.render(); app.history.rebase(); document.dispatchEvent(new CustomEvent('sheetchange'));
      return left.id;
    });
    await page.locator('[data-editor="markingsEditor"]').click();
    // The middle of the movement path, from its two edge lines.
    const mid = await page.evaluate(id => {
      const s = StripeMaker.sheets.selected, t = StripeMaker.intersections.lineTargets(s).filter(t => t.on.movement === id);
      const pts = t.map(t => t.points[Math.floor(t.points.length / 2)]);
      return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    }, turn);
    const anchor = await page.evaluate(p => StripeMaker.markings.anchorAt(p), mid);
    assert.equal(anchor?.on?.movement, turn, `anchored on the movement: ${JSON.stringify(anchor)}`);
    const client = await page.evaluate(p => {
      const box = document.getElementById('previewStage').getBoundingClientRect(), v = StripeMaker.sheets.selected.view;
      return { x: box.left + v.x + p.x * v.scale, y: box.top + v.y + p.y * v.scale };
    }, mid);
    await page.mouse.move(client.x, client.y); await page.mouse.click(client.x, client.y);
    const marks = () => page.evaluate(() => structuredClone(StripeMaker.sheets.selected.markings ?? []));
    let list = await marks();
    assert.equal(list.length, 1, 'one marking placed');
    assert.deepEqual(list[0].on, { intersection: list[0].on.intersection, movement: turn, lane: turn });
    // It is drawn, inside the intersection near the click.
    const drawn = await page.evaluate(() => {
      const paths = [...StripeMaker.sheets.selected.roadLayer.querySelectorAll('.laneMarkings path')];
      const pts = paths.flatMap(p => p.getAttribute('d').match(/-?\d+(\.\d+)?/g).map(Number)).reduce((out, v, i, all) => i % 2 ? out : [...out, { x: v, y: all[i + 1] }], []);
      return { count: paths.length, center: pts.reduce((c, p) => ({ x: c.x + p.x / pts.length, y: c.y + p.y / pts.length }), { x: 0, y: 0 }) };
    });
    assert(drawn.count > 0, 'marking painted');
    assert(Math.hypot(drawn.center.x - mid.x, drawn.center.y - mid.y) < 60, `near the movement: ${JSON.stringify(drawn.center)} vs ${JSON.stringify(mid)}`);
    // Approach lanes win where a movement overlaps them (at the mouth).
    const mouth = await page.evaluate(() => {
      const s = StripeMaker.sheets.selected, x = s.intersections[0], a = x.approaches[0], G = StripeMaker.intersectionGeometry;
      const track = StripeMaker.intersections.laneTracks(s).find(t => t.on.approach === a.id && t.on.incoming);
      const p = track.line[Math.floor(track.line.length / 2)], c = (track.bounds[0][0][0] + track.bounds[0][0][1]) / 2, t0 = track.line[0], t1 = track.line.at(-1);
      const len = Math.hypot(t1.x - t0.x, t1.y - t0.y), n = { x: -(t1.y - t0.y) / len, y: (t1.x - t0.x) / len };
      return StripeMaker.markings.anchorAt({ x: p.x + n.x * c, y: p.y + n.y * c })?.on;
    });
    assert(mouth && mouth.movement == null && mouth.approach != null, `approach lane wins: ${JSON.stringify(mouth)}`);
    // JSON keeps it; deleting the movement drops it; undo brings both back.
    const json = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
    assert.equal(json.sheets[0].data.markings[0].on.movement, turn);
    await page.evaluate(() => {
      const s = StripeMaker.sheets.selected; s.intersections[0].movements = [];
      StripeMaker.roadEditor.render(); StripeMaker.history.record(); document.dispatchEvent(new CustomEvent('sheetchange'));
    });
    assert.equal((await marks()).length, 0, 'marking goes with its movement');
    await page.locator('#undoButton').click();
    list = await marks();
    assert.equal(list.length, 1); assert.equal(list[0].on.movement, turn);
    assert.deepEqual(errors, []);
    console.log('PASS movement markings: placed on a movement path, drawn inside the intersection, approach lanes win, JSON, dropped with the movement, undo.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
