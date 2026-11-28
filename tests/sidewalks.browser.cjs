/* Sidewalks and shared use paths: drawing like roads, type and width,
   concrete surface with no lines, no lanes/traffic/gores, either-end joins,
   square snapping to crosswalk ends, undo and project JSON. Opens
   index.html over file:// unless STRIPEMAKER_URL is set; PLAYWRIGHT_MODULE
   and CHROME_PATH as in the other browser regressions. */
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os');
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
  await page.getByRole('button',{name:'Elements',exact:true}).click();
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected;s.view={scale:.5,x:0,y:0,fitted:false};A.sheets.zoomBy(1);A.roadEditor.render();});
  const at=(x,y)=>page.evaluate(({x,y})=>{const p=StripeMaker.sheets.toScreen({x,y}),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:p.x+r.left,y:p.y+r.top};},{x,y});
  const click=async(x,y)=>{const p=await at(x,y);await page.mouse.click(p.x,p.y);};
  const add=async value=>{await page.evaluate(v=>{const s=document.getElementById('elementToAdd');s.value=v;s.dispatchEvent(new Event('change'));},value);await page.click('#addElement');};
  // Native selects sit behind SignalMaker's square pickers.
  const choose=(selector,value)=>page.evaluate(({selector,value})=>{const s=document.querySelector(selector);s.value=value;s.dispatchEvent(new Event('change',{bubbles:true}));},{selector,value});
  const roads=()=>page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.roads));
  const ppf=await page.evaluate(()=>12/StripeMaker.sheets.selected.inchesPerPixel);

  // A sidewalk drawn like a road: one 6 ft "lane", concrete, no lines.
  await add('sidewalk');
  assert.equal(await page.isVisible('#sidewalkFields'),true,'sidewalk fields show while drawing');
  assert.equal(await page.isVisible('#roadLanes'),false,'no lane count for sidewalks');
  await click(600,800);await click(1600,800);await page.keyboard.press('Escape');
  let walk=(await roads()).at(-1);
  assert.equal(walk.sidewalk,'sidewalk');assert.equal(walk.lanes,1);assert.equal(walk.laneWidth,6);assert.equal(walk.shoulders,undefined);
  const band=await page.evaluate(id=>{const b=document.querySelector('[data-sidewalk]');return b&&{fill:b.getAttribute('fill'),d:b.getAttribute('d').length};},walk.id);
  assert(band&&band.fill==='#d6d4cd'&&band.d>10,'concrete sidewalk surface');
  const info=await page.evaluate(id=>{const A=StripeMaker,s=A.sheets.selected;return {
   tracks:A.roadEditor.laneTracks(s).some(t=>t.road===id),
   lanes:A.roadEditor.simulatorNetwork(s).lanes.some(l=>l.road===id)};},walk.id);
  assert.deepEqual(info,{tracks:false,lanes:false},'no lane tracks or simulator lanes');
  // Selecting it shows Type and Width only; the path type takes 12 ft.
  await page.evaluate(id=>StripeMaker.roadEditor.focusRoad(StripeMaker.sheets.selected.roads.find(r=>r.id===id)),walk.id);
  assert.equal(await page.isVisible('#sidewalkFields'),true);
  assert.equal(await page.isVisible('#roadShoulderLeft'),false);
  await choose('#sidewalkType','path');
  walk=(await roads()).find(r=>r.id===walk.id);
  assert.equal(walk.sidewalk,'path');assert.equal(walk.laneWidth,12);
  const asphalt=await page.evaluate(()=>{const b=document.querySelector('[data-sidewalk="path"]');return b&&{band:b.classList.contains('roadBand'),fill:b.getAttribute('fill')};});
  assert.deepEqual(asphalt,{band:true,fill:null},'shared use paths are asphalt (pavement color)');
  await page.fill('#sidewalkWidth','10');
  walk=(await roads()).find(r=>r.id===walk.id);
  assert.equal(walk.laneWidth,10);
  await page.click('#undoButton');
  assert.equal((await roads()).find(r=>r.id===walk.id).laneWidth,12,'width edit undoes');
  await page.fill('#sidewalkWidth','10');
  await page.keyboard.press('Escape');

  // A road drawn across it is picked over the sidewalk and is not offered a crossing.
  await add('road');
  await click(1100,500);await click(1100,1100);await page.keyboard.press('Escape');
  const road=(await roads()).at(-1);
  assert(!road.sidewalk);
  const picked=await page.evaluate(()=>StripeMaker.roadEditor.roadAt(StripeMaker.sheets.selected,{x:1100,y:800})?.id);
  assert.equal(picked,road.id,'the road over a sidewalk is picked first');
  assert.equal(await page.evaluate(()=>{const kids=[...StripeMaker.sheets.selected.roadLayer.querySelector('.roadPavement').children];return kids.findIndex(n=>n.dataset?.sidewalk)<kids.findIndex(n=>n.classList.contains('roadBand')&&!n.dataset?.sidewalk);}),true,'sidewalks draw under roads');
  const noGores=await page.evaluate(()=>[...document.querySelectorAll('.goreHandle')].filter(b=>!b.hidden).length);
  assert.equal(noGores,0);

  // End to end: a second sidewalk ending on the first one's end joins it
  // (the first is flipped so ends meet starts).
  const firstEnd=await page.evaluate(id=>{const A=StripeMaker,s=A.sheets.selected,r=s.roads.find(r=>r.id===id);return A.roadEditor.lanePoint(s,r,1,0,A.roadEditor.solve(s));},walk.id);
  await add('sidewalk');
  await click(2400,300);await click(firstEnd.x,firstEnd.y);
  let all=await roads();const second=all.at(-1),first=all.find(r=>r.id===walk.id);
  assert(second.sidewalk,'second sidewalk');
  const shared=second.ends.find(e=>first.ends.some(f=>f.joint===e.joint));
  assert(shared,'the two sidewalks share a joint');
  assert.equal(second.ends[1].joint,first.ends[0].joint,'the first sidewalk was flipped: its start now meets the new end');
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.joints.some(j=>j.links.some(l=>l.pair))),false,'never a two-way pair');
  await page.keyboard.press('Escape');

  // In line with a crosswalk end (0°): the sidewalk starts on the end and
  // carries straight on from the crossing, away from the road.
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected;s.markings=[{id:'cw',type:'crosswalk',width:10,a:{x:2200,y:1300},b:{x:2200,y:1600}}];A.roadEditor.render();A.history.record();});
  await add('sidewalk');
  await choose('#sidewalkType','sidewalk');
  await click(2202,1297);await click(2600,1220);await page.keyboard.press('Escape');
  all=await roads();const square=all.at(-1);
  assert.equal(square.sidewalk,'sidewalk');
  const geo=await page.evaluate(id=>{const A=StripeMaker,s=A.sheets.selected,r=s.roads.find(r=>r.id===id),solved=A.roadEditor.solve(s);
   const p=A.roadEditor.lanePoint(s,r,0,0,solved),line=A.roadEditor.crossSection(s)(r).line;return {p,t:line[0].tangent??{x:line[1].x-line[0].x,y:line[1].y-line[0].y}};},square.id);
  assert(Math.abs(geo.p.x-2200)<0.5&&Math.abs(geo.p.y-1300)<0.5,`starts on the crosswalk end: ${JSON.stringify(geo.p)}`);
  assert(Math.abs(geo.t.x)/Math.hypot(geo.t.x,geo.t.y)<0.02&&geo.t.y<0,`starts in line with the crosswalk, heading away from it: ${JSON.stringify(geo)}`);

  // Dragging a node onto the other crosswalk end lines it up too.
  await add('sidewalk');
  await click(2300,1900);await click(2500,1900);await page.keyboard.press('Escape');
  const below=(await roads()).at(-1);
  const from=await page.evaluate(id=>{const b=[...document.querySelectorAll('button.roadNode')].find(b=>b.dataset.road===String(id)&&b.dataset.end==='0'&&b.dataset.lane==='0');const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};},below.id);
  const to=await at(2201,1603);
  await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move((from.x+to.x)/2,(from.y+to.y)/2,{steps:4});await page.mouse.move(to.x,to.y,{steps:4});await page.mouse.up();
  const dragged=await page.evaluate(id=>{const A=StripeMaker,s=A.sheets.selected,r=s.roads.find(r=>r.id===id),solved=A.roadEditor.solve(s);
   const p=A.roadEditor.lanePoint(s,r,0,0,solved),line=A.roadEditor.crossSection(s)(r).line;return {p,t:line[0].tangent??{x:line[1].x-line[0].x,y:line[1].y-line[0].y}};},below.id);
  assert(Math.abs(dragged.p.x-2200)<0.5&&Math.abs(dragged.p.y-1600)<0.5,`dragged start on the far crosswalk end: ${JSON.stringify(dragged.p)}`);
  assert(Math.abs(dragged.t.x)/Math.hypot(dragged.t.x,dragged.t.y)<0.02&&dragged.t.y>0,'dragged start in line with the crosswalk, heading away from it');

  // Double-clicking a sidewalk with Elements open splits it into two sidewalks.
  await page.keyboard.press('Escape');
  const count=(await roads()).length;
  { const p=await at(1400,800);await page.mouse.dblclick(p.x,p.y); }
  all=await roads();
  assert.equal(all.length,count+1,'split adds a piece');
  assert(all.at(-1).sidewalk==='path'&&all.at(-1).laneWidth===10,'the new piece stays a 10 ft shared use path');

  // Project JSON keeps it and validates it.
  const json=await page.evaluate(async()=>{const A=StripeMaker,snap=await A.projectJSON.snapshot('selected');return {ok:!!snap,kinds:JSON.stringify(snap).match(/"sidewalk":"(sidewalk|path)"/g)?.length??0};});
  assert(json.kinds>=3,'saved sidewalk kinds');
  const lanesNow=await page.evaluate(()=>StripeMaker.roadEditor.simulatorNetwork(StripeMaker.sheets.selected).lanes.map(l=>l.road));
  assert(lanesNow.every(id=>id===road.id),'only the road has simulator lanes');
  // A sidewalk crossing a roundabout's splitter island draws over the island
  // (roads and intersection pavement still cover sidewalks elsewhere).
  await page.getByRole('button',{name:'Intersections',exact:true}).click();
  await page.locator('#newRoundabout').click();
  const across=await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected,x=s.intersections.at(-1),a=x.approaches[0],k=12/s.inchesPerPixel;
   const t={x:Math.cos(a.angle*Math.PI/180),y:Math.sin(a.angle*Math.PI/180)},n={x:-t.y,y:t.x},at={x:x.x+(a.x-t.x*15)*k,y:x.y+(a.y-t.y*15)*k};
   return [{x:at.x+n.x*60*k,y:at.y+n.y*60*k},{x:at.x-n.x*60*k,y:at.y-n.y*60*k}];});
  await page.getByRole('button',{name:'Elements',exact:true}).click();
  await page.evaluate(p=>{const A=StripeMaker,s=A.sheets.selected;s.view={scale:.5,x:700-p.x*.5,y:500-p.y*.5,fitted:false};A.sheets.zoomBy(1);A.roadEditor.render();},across[0]);
  await add('sidewalk');
  await click(across[0].x,across[0].y);await click(across[1].x,across[1].y);await page.keyboard.press('Escape');
  const layered=await page.evaluate(()=>{const pave=StripeMaker.sheets.selected.roadLayer.querySelector('.roadPavement'),kids=[...pave.children];
   const island=kids.findIndex(n=>n.dataset?.island==='splitter'),over=kids.findIndex(n=>n.classList.contains('sidewalksOverIslands'));
   return {island,over,bands:over<0?0:kids[over].querySelectorAll('[data-sidewalk]').length};});
  assert(layered.island>=0&&layered.over>layered.island&&layered.bands>0,`sidewalks over splitter islands: ${JSON.stringify(layered)}`);
  await page.screenshot({path:path.join(os.tmpdir(),'sidewalks.png')});
  assert.deepEqual(errors,[]);
  console.log('sidewalks ok');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
