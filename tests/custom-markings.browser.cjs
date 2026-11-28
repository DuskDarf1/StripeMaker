const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
 const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
 try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(process.env.STRIPEMAKER_URL || 'http://127.0.0.1:8876');
  await page.waitForFunction(() => StripeMaker.sheets.ready && StripeMaker.markings);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; return c.toDataURL().split(',')[1]; });
  await page.locator('#sheetFile').setInputFiles({ name: 'Custom.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.waitForFunction(() => StripeMaker.sheets.selected);
  await page.evaluate(() => {
   const s = StripeMaker.sheets.selected; s.inchesPerPixel = 2;
   s.roads = [{ id: 1, lanes: 2, laneWidth: 12, ends: [{ joint: 1, sign: 1, length: null }, { joint: 2, sign: 1, length: null }] }];
   s.joints = [{ id: 1, x: 150, y: 700, dir: { x: 1, y: 0 }, root: 1, links: [] }, { id: 2, x: 1450, y: 700, dir: { x: 1, y: 0 }, root: 1, links: [] }];
   StripeMaker.roadEditor.render(); StripeMaker.sheets.save(s); StripeMaker.history.record(); document.dispatchEvent(new CustomEvent('sheetchange'));
  });
  await page.locator('[data-editor="markingsEditor"]').click();
  await page.locator('#markingsLongitudinalTab').click(); await page.locator('#chooseLine').click();
  assert.equal(await page.locator('#markingGrid > button').last().textContent(), '+ Custom Marking');
  await page.locator('#addCustomMarking').click();
  await page.locator('#customLineFile').setInputFiles({name:'Line.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="100"><path fill="white" d="M0 0H10V60H0Z"/></svg>')});
  await page.waitForFunction(() => StripeMaker.longitudinal.diagnostics().draft.custom?.image);
  await page.locator('#customLineImageWidth').fill('9');
  await page.locator('#customLineImageLength').fill('10');
  await page.locator('#customLineLoop').fill('20');
  await page.screenshot({path:'/tmp/custom-line-editor.png'});
  const points = await page.evaluate(() => {
   const s = StripeMaker.sheets.selected, t = StripeMaker.roadEditor.laneTracks(s)[0];
   const b = document.getElementById('previewStage').getBoundingClientRect();
   const screen = p => { const q = StripeMaker.sheets.toScreen(p); return { x: b.left + q.x, y: b.top + q.y }; };
   return [screen({ x: 800, y: t.line[0].y + t.bounds[0][1] }), screen({ x: 1200, y: t.line[0].y + t.bounds[0][1] }), screen({x:1000,y:t.line[0].y+(t.bounds[0][0]+t.bounds[0][1])/2})];
  });
  await page.mouse.move(points[0].x, points[0].y); await page.mouse.down(); await page.mouse.move(points[1].x, points[1].y, { steps: 10 }); await page.mouse.up();
  let lines = await page.evaluate(() => StripeMaker.sheets.selected.lines);
  assert.equal(lines.length, 1); assert.equal(lines[0].custom.imageWidth,9); assert.equal(lines[0].custom.loop,20);
  assert.ok(lines[0].custom.image.src.startsWith('data:image/png;base64,'));
  assert.ok(await page.evaluate(() => StripeMaker.sheets.selected.roadLayer.querySelectorAll('image').length > 1));
  await page.locator('#undoButton').click(); assert.equal(await page.evaluate(() => StripeMaker.sheets.selected.lines.length), 0);
  await page.locator('#redoButton').click();
  await page.locator('#markingsLateralTab').click(); await page.locator('#chooseMarking').click();
  await page.locator('#customMarkingFile').setInputFiles({name:'Artwork.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><path fill="red" d="M0 0H80V120H0Z"/></svg>')});
  await page.waitForFunction(() => StripeMaker.markings.diagnostics().draft.type === 'customImage');
  await page.locator('#customImageWidth').fill('6'); await page.locator('#customImageLength').fill('12'); await page.locator('#customImageOffset').fill('1');
  await page.mouse.move(points[2].x,points[2].y); await page.mouse.click(points[2].x,points[2].y);
  let marks = await page.evaluate(() => StripeMaker.sheets.selected.markings);
  assert.equal(marks.length,1); assert.equal(marks[0].imageWidth,6); assert.equal(marks[0].imageLength,12); assert.equal(marks[0].imageOffset,1);
  assert.ok(marks[0].customImage.src.startsWith('data:image/png;base64,'));
  assert.equal(await page.evaluate(() => StripeMaker.sheets.selected.roadLayer.querySelectorAll('.laneMarkings image').length),1);
  await page.locator('#undoButton').click(); assert.equal(await page.evaluate(() => StripeMaker.sheets.selected.markings.length),0); await page.locator('#redoButton').click();
  const snapshot = await page.evaluate(() => StripeMaker.projectJSON.snapshot());
  await page.evaluate(p => StripeMaker.projectJSON.load(p), snapshot);
  assert.deepEqual(await page.evaluate(() => StripeMaker.sheets.selected.markings), marks);
  await page.locator('[data-editor="downloadMenu"]').click();
  for (const format of ['png', 'pdf']) {
   await page.locator(`[data-format="${format}"]`).click();
   const pending = page.waitForEvent('download'); await page.locator('#downloadSheet').click();
   const download = await pending; await download.saveAs(`/tmp/custom-markings.${format}`);
   await page.waitForFunction(() => !document.getElementById('downloadSheet').disabled);
  }
  const pdf = require('node:fs').readFileSync('/tmp/custom-markings.pdf');
  assert.ok(pdf.includes(Buffer.from('/SMask')), 'custom image alpha embedded in PDF');
  await page.screenshot({path:'/tmp/custom-markings.png'});
  await page.waitForTimeout(800); await page.reload(); await page.waitForFunction(() => StripeMaker.sheets.ready && StripeMaker.sheets.selected?.markings?.length);
  assert.equal(await page.evaluate(() => StripeMaker.sheets.selected.lines[0].custom.loop),20);
  assert.equal(await page.evaluate(() => StripeMaker.sheets.selected.markings[0].imageLength),12);
  assert.deepEqual(errors,[]); console.log('Looping longitudinal artwork, image placement, undo/redo and reload passed.');
 } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
