/* Sidewalks along pavement edges and medians: a sidewalk node clicked near a
   road's pavement edge sits half a sidewalk width off it (joint.hug), and a
   section whose two nodes both hug runs along the edge between them,
   following the road's curve, on the side away from the road. Hugging nodes
   follow the road when it moves; dragging a node away lets go; splitting
   keeps the hug; the same works along a median's outline. Undo and project
   JSON keep it. PLAYWRIGHT_MODULE, CHROME_PATH and STRIPEMAKER_URL as in the
   other browser regressions. */
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.STRIPEMAKER_URL||pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await page.waitForFunction(()=>StripeMaker.sheets.ready);
  await page.locator('#blankSheet').evaluate(b=>b.click());
  await page.waitForFunction(()=>StripeMaker.sheets.selected?.inchesPerPixel);
  await page.getByRole('button',{name:'Elements',exact:true}).click();
  // A one-way two-lane road curving from east-bound to north-bound (2 in/px, 6 px/ft).
  await page.evaluate(()=>{
   const A=StripeMaker,s=A.sheets.selected;
   s.roads=[{id:1,lanes:2,laneWidth:12,ends:[{joint:1,sign:1,length:null},{joint:2,sign:1,length:null}]}];
   s.joints=[{id:1,x:14000,y:15600,dir:{x:1,y:0},root:1,links:[]},{id:2,x:15000,y:14600,dir:{x:0,y:-1},root:1,links:[]}];
   s.view={scale:.5,x:700-14600*.5,y:500-15100*.5,fitted:false};
   A.roadEditor.render();A.history.rebase();document.dispatchEvent(new CustomEvent('sheetchange'));
  });
  const at=(x,y)=>page.evaluate(({x,y})=>{const p=StripeMaker.sheets.toScreen({x,y}),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:p.x+r.left,y:p.y+r.top};},{x,y});
  const click=async p=>{const q=await at(p.x,p.y);await page.mouse.click(q.x,q.y);};
  const add=async value=>{await page.evaluate(v=>{const s=document.getElementById('elementToAdd');s.value=v;s.dispatchEvent(new Event('change'));},value);await page.click('#addElement');};
  const diag=()=>page.evaluate(()=>StripeMaker.roadEditor.hugDiagnostics(StripeMaker.sheets.selected));
  const near=(line,p)=>{let best=Infinity;for(let i=1;i<line.length;i++){const a=line[i-1],b=line[i],dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy||1,f=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l));best=Math.min(best,Math.hypot(a.x+dx*f-p.x,a.y+dy*f-p.y));}return best;};
  // Points on the road's right (outer, south-east) pavement edge, a fraction along it.
  let d=await diag();
  const right=d.edges.find(e=>e.on.road===1&&e.on.side==='R').points,left=d.edges.find(e=>e.on.road===1&&e.on.side==='L').points;
  const along=(edge,f)=>edge[Math.round(f*(edge.length-1))];
  // Which edge is outside the curve doesn't matter; use the right edge, clicked 1 ft outside it.
  const outside=(edge,f,ft)=>{const i=Math.round(f*(edge.length-1)),a=edge[Math.max(0,i-1)],b=edge[Math.min(edge.length-1,i+1)],l=Math.hypot(b.x-a.x,b.y-a.y),n={x:-(b.y-a.y)/l,y:(b.x-a.x)/l};
   const c=d.edges.find(e=>e.on.road===1&&e.on.side==='L').points[i]??left[0],p=edge[i],s=((p.x-c.x)*n.x+(p.y-c.y)*n.y)>=0?1:-1;return {x:p.x+n.x*s*ft*6,y:p.y+n.y*s*ft*6};};
  await add('sidewalk');
  await click(outside(right,.15,1));await click(outside(right,.85,1));await page.keyboard.press('Escape');
  let s=await page.evaluate(()=>structuredClone({roads:StripeMaker.sheets.selected.roads,joints:StripeMaker.sheets.selected.joints}));
  const walk=s.roads.find(r=>r.sidewalk),hugs=walk.ends.map(e=>s.joints.find(j=>j.id===e.joint).hug);
  assert(hugs.every(h=>h&&h.on.road===1&&h.on.side==='R'),`both nodes hug the right edge: ${JSON.stringify(hugs)}`);
  assert(hugs.every(h=>Math.abs(Math.abs(h.d)-3)<1e-9),'half a 6 ft sidewalk off the edge');
  d=await diag();
  let shape=d.shapes.find(x=>x.id===walk.id);
  assert(shape.hugging,'section hugs');
  // Every centerline point is 3 ft (18 px) from the edge: it follows the curve.
  for(const p of shape.line)assert(Math.abs(near(right,p)-18)<1,`3 ft off the edge along the curve: ${near(right,p).toFixed(2)}`);
  // ...and on the side away from the road (farther from the left edge than the right).
  for(const p of shape.line)assert(near(left,p)>near(right,p),'outside the road');
  // A sidewalk band is drawn.
  assert(await page.evaluate(()=>!!document.querySelector('[data-sidewalk]')));

  // Moving the road: the hugging nodes follow it.
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected;for(const j of s.joints.filter(j=>j.id<=2)){j.y+=60;}A.roadEditor.render();A.history.record();});
  d=await diag();shape=d.shapes.find(x=>x.id===walk.id);
  const right2=d.edges.find(e=>e.on.road===1&&e.on.side==='R').points;
  for(const p of shape.line)assert(Math.abs(near(right2,p)-18)<1,`still 3 ft off the moved edge: ${near(right2,p).toFixed(2)}`);
  await page.click('#undoButton');

  // Splitting the hugging sidewalk keeps both halves along the edge.
  await page.evaluate(id=>StripeMaker.roadEditor.focusRoad(StripeMaker.sheets.selected.roads.find(r=>r.id===id)),walk.id);
  d=await diag();shape=d.shapes.find(x=>x.id===walk.id);
  const mid=shape.line[Math.floor(shape.line.length/2)],mq=await at(mid.x,mid.y);
  await page.mouse.dblclick(mq.x,mq.y);
  d=await diag();
  const walks=d.shapes;
  assert.equal(walks.length,2,'split in two');
  assert(walks.every(x=>x.hugging),'both halves hug');
  for(const x of walks)for(const p of x.line)assert(Math.abs(near(right,p)-18)<1,'halves stay on the edge');

  // JSON keeps the anchors; undo removes the split.
  const json=await page.evaluate(()=>StripeMaker.projectJSON.snapshot());
  assert(json.sheets[0].data.joints.filter(j=>j.hug).length>=3);
  await page.click('#undoButton');
  assert.equal((await diag()).shapes.length,1);

  // Along a grass median's outline: a closed ring.
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected;
   s.medians=[{id:'m',type:'grass',points:[{x:16000,y:16000},{x:16600,y:16000},{x:16600,y:16300},{x:16000,y:16300}]}];
   s.view={scale:.5,x:700-16300*.5,y:500-16150*.5,fitted:false};A.roadEditor.render();});
  await add('sidewalk');
  await click({x:16100,y:16000-24});await click({x:16500,y:16000-24});await page.keyboard.press('Escape');
  s=await page.evaluate(()=>structuredClone({roads:StripeMaker.sheets.selected.roads,joints:StripeMaker.sheets.selected.joints}));
  const mwalk=s.roads.filter(r=>r.sidewalk).at(-1),mh=mwalk.ends.map(e=>s.joints.find(j=>j.id===e.joint).hug);
  assert(mh.every(h=>h?.on.medianId==='m'),`hugs the median: ${JSON.stringify(mh)}`);
  d=await diag();
  for(const p of d.shapes.find(x=>x.id===mwalk.id).line)assert(Math.abs(p.y-(16000-18))<1,`3 ft outside the median's edge: ${p.y}`);

  // Dragging a node away lets go of the edge.
  await page.evaluate(id=>StripeMaker.roadEditor.focusRoad(StripeMaker.sheets.selected.roads.find(r=>r.id===id)),mwalk.id);
  const node=page.locator(`.roadNode[data-road="${mwalk.id}"][data-end="1"]`).first();
  {
   const b=await node.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y-120,{steps:6});await page.mouse.up();
   s=await page.evaluate(()=>structuredClone({roads:StripeMaker.sheets.selected.roads,joints:StripeMaker.sheets.selected.joints}));
   assert.equal(s.joints.find(j=>j.id===s.roads.find(r=>r.id===mwalk.id).ends[1].joint).hug,undefined,'dragged off: no anchor');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS sidewalk hug: nodes snap beside pavement edges, sections follow the curve outside the road, follow road moves, split, JSON, undo, median outlines, drag off.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
