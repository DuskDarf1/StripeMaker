/* Elements › Pavement: drivable extra pavement (U-turn loons). Opens index.html
   over file:// unless STRIPEMAKER_URL is set; PLAYWRIGHT_MODULE and CHROME_PATH
   as in the other browser regressions. */
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try {
  const page=await browser.newPage({viewport:{width:1400,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.STRIPEMAKER_URL||pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await page.waitForFunction(()=>StripeMaker.sheets.ready);
  await page.locator('#blankSheet').evaluate(b=>b.click());
  await page.waitForFunction(()=>StripeMaker.sheets.selected?.inchesPerPixel);
  await page.getByRole('button',{name:'Intersections',exact:true}).click();await page.locator('#newIntersection').click();
  // A hand-shaped U-turn from approach 0 that swings past the far mouth.
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected,i=s.intersections[0],a=i.approaches[0],G=A.intersectionGeometry;
   i.movements=[{...G.movement(a,0,a,0),autoCurve:false,pullIn:160,pullOut:160}];s.view={scale:.6,x:700-i.x*.6,y:500-i.y*.6};A.sheets.zoomBy(1);A.roadEditor.render();A.history.rebase();});
  const routeOf=()=>page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected,net=A.intersections.simulatorNetwork(s);
   return JSON.stringify(net.movements.map(m=>m.points));});
  const before=await routeOf();
  // Draw pavement around the whole intersection with the Elements tool.
  await page.getByRole('button',{name:'Elements',exact:true}).click();
  await page.selectOption('#elementToAdd','pavement');await page.click('#addElement');
  assert.equal(await page.getAttribute('#addPavement','aria-pressed'),'true');
  assert.equal(await page.textContent('#medianTitle'),'New External/Extra Pavement');
  const click=async(x,y)=>{const p=await page.evaluate(({x,y})=>{const a=StripeMaker,s=a.sheets.selected,i=s.intersections[0],p=a.sheets.toScreen({x:i.x+x*12/s.inchesPerPixel,y:i.y+y*12/s.inchesPerPixel}),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:p.x+r.left,y:p.y+r.top};},{x,y});await page.mouse.click(p.x,p.y);};
  for(const [x,y] of [[-260,-260],[260,-260],[260,260],[-260,260]])await click(x,y);
  await page.keyboard.press('Enter');
  const median=await page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.medians.at(-1)));
  assert(median&&median.drivable&&median.type==='painted'&&median.color==='none'&&median.points.length===4,JSON.stringify(median));
  assert.equal(await page.inputValue('#medianType'),'pavement');
  assert.equal(await page.textContent('#medianTitle'),'External/Extra Pavement');
  // Its outline is an edge-line target for Markings › Longitudinal.
  const edge=await page.evaluate(id=>{const A=StripeMaker,s=A.sheets.selected;s.lines.push({id:999,style:'solid',color:'white',on:{pavement:id},from:0,to:1});A.roadEditor.render();
   return {kept:s.lines.some(l=>l.id===999),key:A.longitudinal.keyOf({pavement:id})};},median.id);
  assert.deepEqual(edge,{kept:true,key:`pv:${median.id}`},'a line on the pavement edge survives a redraw');
  await page.evaluate(()=>{const s=StripeMaker.sheets.selected;s.lines=s.lines.filter(l=>l.id!==999);StripeMaker.roadEditor.render();});
  assert.equal(await page.evaluate(()=>StripeMaker.roadEditor.drivableAreas(StripeMaker.sheets.selected).length),1);
  assert.notEqual(await routeOf(),before,'the U-turn route uses the new pavement');
  // Switching surface removes drivability; undo restores it.
  await page.selectOption('#medianType','grass');
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.medians.at(-1).drivable),undefined);
  assert.equal(await page.evaluate(()=>StripeMaker.roadEditor.drivableAreas(StripeMaker.sheets.selected).length),0);
  assert.equal(await routeOf(),before,'without pavement the U-turn is rerouted again');
  await page.click('#undoButton');
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.medians.at(-1).drivable),true);
  // Add Median afterward draws an ordinary median again.
  await page.click('#addMedian');assert.equal(await page.textContent('#medianTitle'),'New Median');await page.keyboard.press('Escape');
  assert.deepEqual(errors,[]);
  console.log('drivable pavement ok');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
