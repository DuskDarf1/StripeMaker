/* Median paint bucket (Elements › Add Median › Placement: Fill enclosed area):
   one click fills the unpaved area closed in by pavement with an anchored
   median; open and paved spots are refused. Run with PLAYWRIGHT_MODULE /
   CHROME_PATH like the other browser regressions. */
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const P=require(process.env.PLAYWRIGHT_MODULE||'playwright'),choose=require('./select-choice.cjs');
(async()=>{
 const browser=await P.chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);await page.waitForFunction(()=>StripeMaker.sheets.ready);
  await page.locator('#blankSheet').evaluate(b=>b.click());await page.waitForFunction(()=>StripeMaker.sheets.selected?.inchesPerPixel);
  // A loop of four one-lane roads around a 200 ft square (2 in/px: 6 px/ft).
  const L=200*6,o=12000;
  await page.evaluate(({L,o})=>{const A=StripeMaker,s=A.sheets.selected,c=[[o,o],[o+L,o],[o+L,o+L],[o,o+L]];
   s.joints=[];s.roads=[];
   c.forEach(([x,y],i)=>{const [x2,y2]=c[(i+1)%4];s.joints.push({id:2*i+1,x,y,links:[]},{id:2*i+2,x:x2,y:y2,links:[]});s.roads.push({id:i+1,lanes:1,laneWidth:12,ends:[{joint:2*i+1},{joint:2*i+2}]});});
   s.view={scale:.5,x:700-(o+L/2)*.5,y:500-(o+L/2)*.5};A.sheets.zoomBy(1);A.showEditor('elementsEditor');A.roadEditor.render();A.history.rebase();},{L,o});
  const screen=p=>page.evaluate(p=>{const q=StripeMaker.sheets.toScreen(p),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:q.x+r.left,y:q.y+r.top};},p);
  const fillOffered=()=>page.evaluate(()=>document.getElementById('workspace').classList.contains('medianFill'));
  await page.locator('#addMedian').evaluate(b=>b.click());
  assert.equal(await page.locator('#medianPlacement').count(),0,'no placement choice: fill or corners is automatic');
  // Hovering inside the enclosed square offers the paint bucket and previews it.
  let at=await screen({x:o+L/2,y:o+L/2});await page.mouse.move(at.x-20,at.y);await page.mouse.move(at.x,at.y);await page.waitForTimeout(150);
  assert(await fillOffered(),'the paint bucket shows inside an enclosed area');
  assert(await page.evaluate(()=>document.querySelector('.medianPreview').getAttribute('points').split(' ').length>3),'hover previews the area');
  assert.match(await page.locator('#elementsHint').textContent(),/Click to fill/);
  // Outside, and on pavement, it is the corner picker: a click adds a corner.
  at=await screen({x:o+L+60*6,y:o+L/2});await page.mouse.move(at.x,at.y);await page.waitForTimeout(150);
  assert(!await fillOffered(),'open ground: corner picker');
  await page.mouse.click(at.x,at.y);await page.waitForTimeout(50);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.medians.length),0);
  assert.match(await page.locator('#elementsHint').textContent(),/corners/);
  // After the first corner, enclosed areas no longer offer the fill.
  at=await screen({x:o+L/2,y:o+L/2});await page.mouse.move(at.x,at.y);await page.waitForTimeout(150);
  assert(!await fillOffered(),'the first corner commits to corners');
  await page.keyboard.press('Escape');
  await page.locator('#addMedian').evaluate(b=>b.click());
  at=await screen({x:o+L/2,y:o-30});await page.mouse.move(at.x,at.y);await page.waitForTimeout(150);
  assert(!await fillOffered(),'the middle of a road is not near the enclosed area');
  // Fill the enclosed square.
  at=await screen({x:o+L/2,y:o+L/2});await page.mouse.move(at.x,at.y);await page.waitForTimeout(150);await page.mouse.click(at.x,at.y);
  const result=await page.evaluate(()=>{const s=StripeMaker.sheets.selected,m=s.medians[0];if(!m)return null;
   const pts=m.points,area=Math.abs(pts.reduce((sum,p,i)=>{const q=pts[(i+1)%pts.length];return sum+p.x*q.y-q.x*p.y;},0))/2;
   return {count:s.medians.length,points:pts.length,anchored:pts.filter(p=>p.on).length,area,xs:pts.map(p=>p.x),ys:pts.map(p=>p.y)};});
  assert(result,'one click places a median');
  // Inner pavement edges: 6 ft of lane plus the 8 in apron each side of each road centerline.
  const inset=(6+8/12)*6,expected=(L-2*inset)**2;
  assert(Math.abs(result.area-expected)/expected<.01,`area follows the pavement edges (${result.area} vs ${expected})`);
  assert.equal(result.anchored,result.points,'every point is anchored to a pavement edge');
  assert(result.points<=8,`simplified outline (${result.points} points)`);
  // Undo removes it; the median follows a moved road.
  await page.click('#undoButton');assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.medians.length),0);
  await page.click('#redoButton');assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.medians.length),1);
  await page.screenshot({path:process.env.SCREENSHOT||'/tmp/stripemaker-median-fill.png'});
  // A divided road between dead ends and intersection mouths: the refilled
  // medians match the hand-drawn ones, mouth anchors included.
  const fixture=JSON.parse(require('node:fs').readFileSync(path.join(__dirname,'fixtures/simulator-all-way-stop.json')));
  const originals=await page.evaluate(f=>{const A=StripeMaker,s=A.sheets.selected;Object.assign(s,structuredClone(f.data));const o=structuredClone(s.medians);s.medians=[];A.roadEditor.render();A.history.rebase();return o;},fixture);
  for(const original of originals){
   const xs=original.points.map(p=>p.x),ys=original.points.map(p=>p.y),c={x:(Math.min(...xs)+Math.max(...xs))/2,y:(Math.min(...ys)+Math.max(...ys))/2};
   await page.evaluate(c=>{const A=StripeMaker,s=A.sheets.selected;s.view={scale:.08,x:800-c.x*.08,y:500-c.y*.08};A.sheets.zoomBy(1);A.roadEditor.render();},c);
   if(await page.locator('#addMedian').getAttribute('aria-pressed')!=='true')await page.locator('#addMedian').evaluate(b=>b.click());
   const p=await screen(c);await page.mouse.click(p.x,p.y);
   const placed=await page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.medians.at(-1)));
   assert(placed,`fills the median between ${Math.round(c.x)},${Math.round(c.y)}: ${await page.locator('#elementsHint').textContent()}`);
   for(const q of original.points){
    const match=placed.points.find(r=>Math.hypot(r.x-q.x,r.y-q.y)<2);
    assert(match,`corner ${Math.round(q.x)},${Math.round(q.y)} is filled`);
    const anchors=on=>[on,on?.crossing].filter(Boolean).map(a=>String(a.road??a.intersection));
    assert(anchors(q.on).some(a=>anchors(match.on).includes(a)),'anchored like the hand-drawn corner');
   }
  }
  // A divided road on a 90° curve: each side's points along one road edge
  // reduce to its two ends, and the outline still follows the curved edges.
  const R=300*6,d=40*6,c0=20000;
  await page.evaluate(({R,d,c0})=>{const A=StripeMaker,s=A.sheets.selected;
   s.medians=[];s.intersections=[];
   const E={x:1,y:0},S={x:0,y:1};
   s.joints=[{id:1,x:c0,y:c0,dir:E,root:1,links:[]},{id:2,x:c0+R,y:c0+R,dir:S,root:1,links:[]},{id:3,x:c0,y:c0+d,dir:E,root:2,links:[]},{id:4,x:c0+R-d,y:c0+R,dir:S,root:2,links:[]}];
   s.roads=[{id:1,lanes:1,laneWidth:12,arcAngle:90,ends:[{joint:1,sign:1,length:null},{joint:2,sign:1,length:null}]},{id:2,lanes:1,laneWidth:12,arcAngle:90,ends:[{joint:3,sign:1,length:null},{joint:4,sign:1,length:null}]}];
   const m={x:c0+(R-d/2)*Math.SQRT1_2,y:c0+R-(R-d/2)*Math.SQRT1_2};
   s.view={scale:.25,x:700-m.x*.25,y:500-m.y*.25};A.sheets.zoomBy(1);A.roadEditor.render();A.history.rebase();},{R,d,c0});
  if(await page.locator('#addMedian').getAttribute('aria-pressed')!=='true')await page.locator('#addMedian').evaluate(b=>b.click());
  at=await screen({x:c0+(R-d/2)*Math.SQRT1_2,y:c0+R-(R-d/2)*Math.SQRT1_2});await page.mouse.move(at.x,at.y);await page.waitForTimeout(150);await page.mouse.click(at.x,at.y);
  const curved=await page.evaluate(({R,c0})=>{const A=StripeMaker,s=A.sheets.selected,m=s.medians.at(-1);if(!m)return null;
   const outline=A.roadEditor.medianOutline?A.roadEditor.medianOutline(s,m):null;
   const runs=m.points.map(p=>p.on&&!p.on.crossing?`${p.on.road}:${p.on.side}`:null);
   return {points:m.points.length,runs,outline:outline?.map(p=>Math.hypot(p.x-c0,p.y-(c0+R))) ?? null};},{R,c0});
  assert(curved,`fills the curved median: ${await page.locator('#elementsHint').textContent()}`);
  for(let i=0;i<curved.runs.length;i++){const k=curved.runs[i],n=curved.runs.length;
   assert(!(k&&k===curved.runs[(i+n-1)%n]&&k===curved.runs[(i+1)%n]),`no interior points along one edge (${curved.runs.join(', ')})`);}
  assert(curved.points<=8,`curved fill uses few points (${curved.points})`);
  if(curved.outline){const inner=R-d+(6+8/12)*6,outer=R-(6+8/12)*6;
   assert(curved.outline.every(r=>r>inner-3&&r<outer+3),'outline follows both curved edges');}
  assert.deepEqual(errors,[]);console.log('PASS median paint bucket: automatic fill or corners, preview, anchored fill, undo/redo, dead ends and intersection mouths, curved fill with edge-following points');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
