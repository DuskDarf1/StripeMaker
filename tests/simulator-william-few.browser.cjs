// Supplied "William Few Pkwy at Chamblin Rd Alternate 1" sheet (geometry only, fixtures/simulator-william-few.json).
// Painted gores over the middle lane of both signal approaches, channelizing lines, STOP bars across an
// approach mouth and on a short weaving approach, and routes to exit roads that were later drawn on.
// Before the fix: cars wove through the gores and locked, STOP bars were skipped, a turner waiting inside
// the east intersection was admitted against, and stale routes dropped about 30% of some entrances' demand.
// SECONDS (default 600), SEED (default 7), REPORT (default /tmp/william-few.json). Watchdog recovery disabled.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const P=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{const webkit=process.env.BROWSER==='webkit',browser=await P[webkit?'webkit':'chromium'].launch({headless:true,...((webkit?process.env.WEBKIT_PATH:process.env.CHROME_PATH)?{executablePath:webkit?process.env.WEBKIT_PATH:process.env.CHROME_PATH}:{})});try{
const page=await browser.newPage({viewport:{width:1400,height:1000}});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('ERR',e.message)});page.on('console',m=>{if(m.text().startsWith('WILLIAM'))console.log(m.text())});
await page.goto(process.env.STRIPEMAKER_URL||'http://127.0.0.1:8876');await page.waitForFunction(()=>StripeMaker.sheets.ready);
await page.click('button[aria-controls="sheetsMenu"]');await page.click('#blankSheet');await page.waitForFunction(()=>StripeMaker.sheets.selected);
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/simulator-william-few.json')));
const setup=await page.evaluate(f=>{const A=StripeMaker,s=A.sheets.selected;Object.assign(s,f.data,{width:f.width,height:f.height});A.settings.set('simulationTemperature',f.settings.simulationTemperature);A.roadEditor.render();A.sheets.recenter();A.showEditor('simulatorEditor');
 const advance=A.simulatorVehicles.Engine.prototype.advance;A.simulatorVehicles.Engine.prototype.advance=function(seconds){window.testEngine=this;return advance.call(this,seconds);};
 const net=A.roadEditor.simulatorNetwork(s),g=A.simulator.network(s);
 const coverage=(road,from,to)=>{const p=net.laneChangePairs.find(p=>p.road===road&&p.from===from&&p.to===to);let covered=0,at=0;for(const [a,b] of [...p.blocked].sort((x,y)=>x[0]-y[0])){if(b>at){covered+=b-Math.max(a,at);at=b;}}return covered;};
 return {gores:[[1,0,1],[1,1,2],[2,0,1],[2,1,2],[5,0,1],[5,1,2]].map(([r,a,b])=>coverage(r,a,b)),open:coverage(40,0,1),
  continued:[11,44,46].map(road=>g.continuedExit({road,e:1})?.road),ambiguous:g.continuedExit({road:12,e:1})};},fixture);
// Painted gores (medians 1 and 4) and channelizing lines close lane changes for the whole approach; plain lanes stay open.
for(const covered of setup.gores)assert(covered>.999,'gore/channelizing boundary blocks lane changes');
assert.equal(setup.open,0,'ordinary skip lines still allow lane changes');
assert.deepEqual(setup.continued,[34,48,50],'routes to extended exit roads follow the plain continuation');assert.equal(setup.ambiguous,null);
await page.clock.install();await page.click('#playSimulation');
const report=await page.evaluate(({seconds,seed:initial})=>{const A=StripeMaker,e=testEngine;e.recoverStuck=()=>{};e.reset();e.nextId=1;let seed=initial;e.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};A.simulator.refreshOverlay();
 const result={completed:{},maxStop:0,goreChanges:0,overlaps:0,routeExits:{},stops:{}},C=A.simulatorCollisions;
 // Both STOP bars that straddle a mouth or end a lane change attach to the paths that cross them.
 for(const [key,source] of e.sources){result.routeExits[key]=[...new Set(source.routes.map(r=>r.key.split(':')[2]))].sort();result.stops[key]=source.routes.filter(r=>r.path.controls.some(c=>c.type==='stop')).length;}
 const detail=c=>({id:c.id,source:c.source,road:c.road,lane:c.lane,station:c.station,speed:c.speed,stopped:c.stoppedSeconds,reason:c.situation,intersection:c.intersection,laneChange:c.laneChange&&{road:c.laneChange.road,from:c.laneChange.from,to:c.laneChange.to,progress:c.laneChange.progress}});
 for(let step=0;step<seconds*20;step++){
  const before=new Map(e.cars.map(c=>[c.id,c]));e.advance(.05);const alive=new Set(e.cars.map(c=>c.id));for(const [id,c]of before)if(!alive.has(id))result.completed[c.source]=(result.completed[c.source]??0)+1;
  for(const c of e.cars){result.maxStop=Math.max(result.maxStop,c.stoppedSeconds??0);if(c.laneChange&&[1,2,5].includes(c.laneChange.road)&&c.laneChange.progress>0)result.goreChanges++;}
  const world=C.scene(e.cars,e.pixelsPerFoot);for(const c of e.cars)result.overlaps+=world.query(C.bounds(c,0,e.pixelsPerFoot)).filter(o=>o.id>c.id&&C.overlap(c,o,e.pixelsPerFoot)).length;
  if(step%1200===0)console.log('WILLIAM '+JSON.stringify({time:Math.round(e.time),cars:e.cars.length,completed:result.completed,interventions:e.collisionInterventions??0}));
 }
 result.cars=e.cars.map(detail);result.time=e.time;result.interventions=e.collisionInterventions??0;result.watchdog=e.watchdogRemovals??0;return result;
},{seconds:Number(process.env.SECONDS||600),seed:Number(process.env.SEED||7)});
const output=process.env.REPORT||'/tmp/william-few.json';fs.writeFileSync(output,JSON.stringify({...report,setup,errors},null,2));
console.log(JSON.stringify({time:report.time,completed:report.completed,maxStop:report.maxStop,interventions:report.interventions,overlaps:report.overlaps,goreChanges:report.goreChanges,routeExits:report.routeExits,stops:report.stops,errors}));
assert.equal(report.watchdog,0);assert.equal(report.overlaps,0);assert.equal(report.goreChanges,0,'no lane change across a painted gore or channelizing line');
assert(report.routeExits['47:0'].includes('50')&&report.routeExits['25:0'].includes('48'),'stale exit routes emit traffic');
assert(report.stops['38:0']>0,'STOP bar across the north approach mouth applies');
for(const key of ['25:0','27:0','47:0'])assert(report.completed[key]>0,'completed trips from '+key);
const stopped=new Map(report.cars.filter(c=>c.stopped>30).map(c=>[c.id,c]));
for(const car of stopped.values()){const seen=new Set();let c=car;while(c&&stopped.has(c.id)){assert(!seen.has(c.id),'no permanent following/yield cycle');seen.add(c.id);c=stopped.get(c.reason?.collision??c.reason?.leader);}}
assert(!report.cars.some(c=>c.stopped>30&&['collision-avoidance','free-road'].includes(c.reason?.reason)),'no permanent collision/free-road lockup');assert.deepEqual(errors,[]);
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
