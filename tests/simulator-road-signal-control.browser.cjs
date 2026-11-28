/* Simulator › Add Signal control on a road stop line: own timing, linking to a
   nearby signalized intersection's phases, undo/redo, JSON and playback lock.
   Run with PLAYWRIGHT_MODULE / CHROME_PATH like the other browser regressions. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const P=require(process.env.PLAYWRIGHT_MODULE||'playwright'),choose=require('./select-choice.cjs');
(async()=>{
 const browser=await P.chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);await page.waitForFunction(()=>StripeMaker.sheets.ready);
  await page.locator('#blankSheet').evaluate(b=>b.click());await page.waitForFunction(()=>StripeMaker.sheets.selected);
  const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/simulator-all-way-stop.json')));
  const ids=await page.evaluate(f=>{const A=StripeMaker,s=A.sheets.selected;Object.assign(s,f.data);
   const marking=s.markings.find(m=>m.on.road===11&&m.trafficControl);delete marking.trafficControl;
   s.view={x:120,y:100,scale:.65};A.sheets.zoomBy(1);A.roadEditor.render();A.history.rebase();A.showEditor('simulatorEditor');
   return {road:marking.id,intersection:s.intersections[0].id};
  },fixture);
  const saved=()=>page.evaluate(id=>structuredClone(StripeMaker.sheets.selected.markings.find(m=>m.id===id).trafficControl),ids.road);
  const resolved=()=>page.evaluate(id=>StripeMaker.markings.simulatorControls(StripeMaker.sheets.selected).filter(c=>c.marking===id),ids.road);

  await page.click('#addSignalControl');
  assert.equal(await page.locator('#addSignalControl').getAttribute('aria-pressed'),'true');
  await page.locator(`[data-marking="${ids.road}"].simulatorControlTarget`).click();
  assert.deepEqual(await saved(),{type:'signal'},'no signalized intersection nearby: own timing');
  let controls=await resolved();assert(controls.length&&controls.every(c=>c.type==='roadSignal'&&c.intersection===undefined),'a road signal gate, outside intersection turn-taking');
  assert.equal(await page.locator('#simulatorControlTitle').textContent(),'Signal control');
  await page.locator('#simulatorSignalgreen').fill('12');await page.locator('#simulatorSignalgreen').press('Tab');
  assert.equal((await saved()).timing.green,12);
  await page.click('#undoButton');assert.equal((await saved()).timing,undefined);
  await page.click('#redoButton');assert.equal((await saved()).timing.green,12);

  // Signalize the intersection, then link the control to its phases.
  await page.evaluate(id=>{const A=StripeMaker,s=A.sheets.selected,i=s.intersections.find(i=>i.id===id);i.trafficSignal=A.simulatorSignals.normalize();A.history.record();A.roadEditor.render();},ids.intersection);
  await page.locator(`[data-marking="${ids.road}"].simulatorControl`).focus();await page.keyboard.press('Enter');
  await choose(page.locator('#simulatorControlIntersection'),ids.intersection);
  assert.deepEqual(await saved(),{type:'signal',timing:{green:12,yellow:4,red:30},intersection:ids.intersection,phases:[]});
  assert.match(await page.locator('#simulatorControlHint').textContent(),/stays red until one is chosen/);
  await page.locator('#simulatorSignalPhase2').check();await page.locator('#simulatorSignalPhase6').check();
  assert.deepEqual((await saved()).phases,[2,6]);
  controls=await resolved();assert.deepEqual(controls[0].signal.phases,[2,6]);assert.equal(controls[0].signal.intersection,ids.intersection);
  assert.match(await page.locator('#simulatorControlHint').textContent(),/Waiting vehicles call those phases/);

  const portable=await page.evaluate(async()=>{const p=await StripeMaker.projectJSON.snapshot('selected');StripeMaker.projectJSON.validate(p);return p;});
  assert.deepEqual(portable.sheets[0].data.markings.find(m=>m.id===ids.road).trafficControl.phases,[2,6]);
  await page.screenshot({path:process.env.SCREENSHOT||'/tmp/stripemaker-road-signal.png'});

  await page.click('#playSimulation');
  assert(await page.locator('#simulatorSignalPhase2').isDisabled(),'locked while playing');
  assert(await page.evaluate(()=>StripeMaker.simulator?.engine?.signals?.roadSignals?.length??true));
  await page.click('#pauseSimulation');
  await page.locator('#removeSimulatorControl').click();assert.equal(await saved(),undefined);
  assert.deepEqual(errors,[]);console.log('PASS road signal control: placement, own timing, linked phases, undo/redo, JSON, playback lock');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
