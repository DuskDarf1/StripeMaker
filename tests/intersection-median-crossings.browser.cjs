/* Elements › Add Median inside an intersection: movement-edge guides, snaps to
   crossings, tight-angle splits and edge points, intersection-owned medians
   whose sides follow the shared movement edge, undo. Opens index.html over
   file:// unless STRIPEMAKER_URL is set; PLAYWRIGHT_MODULE and CHROME_PATH as
   in the other browser regressions. */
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
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected,i=s.intersections[0];A.intersectionGeometry.auto(i);A.history.record();s.view={scale:4,x:0,y:0};const c=A.sheets.toScreen(i);s.view.x+=700-c.x;s.view.y+=500-c.y;A.sheets.zoomBy(1);A.roadEditor.render();});
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.intersections[0].movements.length),12);
  await page.keyboard.press('Escape');await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Elements',exact:true}).click();
  await page.evaluate(()=>{const s=document.querySelector('#elementToAdd');s.value='median';s.dispatchEvent(new Event('change'));});await page.click('#addElement');
  assert.equal(await page.locator('.medianMovementGuides polyline').count(),24,'every movement edge is a guide');
  // Candidates: real crossings and tight-angle splits, none at the mouths.
  const cs=await page.evaluate(()=>{const s=StripeMaker.sheets.selected,i=s.intersections[0],f=12/s.inchesPerPixel;return StripeMaker.roadEditor.movementCrossings(s).map(c=>({...c,fx:(c.x-i.x)/f,fy:(c.y-i.y)/f}));});
  assert(cs.length>20);
  assert(cs.every(c=>Math.hypot(c.fx,c.fy)<50),'no candidates out at the mouths');
  // Tight splits: where two edges running together separate (they meet at
  // well under 10°, which the old crossing test refused).
  const tight=await page.evaluate(cs=>{const s=StripeMaker.sheets.selected,edges=new Map(StripeMaker.intersections.lineTargets(s,null).map(e=>[e.key,e]));
    const dir=(e,s0)=>{let w=0;for(let k=1;k<e.points.length;k++){const a=e.points[k-1],b=e.points[k],l=Math.hypot(b.x-a.x,b.y-a.y);if(w+l>=s0)return Math.atan2(b.y-a.y,b.x-a.x);w+=l;}return 0;};
    return cs.map(c=>{let m=Infinity;for(const a of c.edges)for(const b of c.edges){if(a===b)continue;const d=Math.abs(dir(edges.get(a.key),a.s)-dir(edges.get(b.key),b.s))%Math.PI;m=Math.min(m,d,Math.PI-d);}return m*180/Math.PI;}).sort((a,b)=>a-b);},cs);
  assert(tight[0]<10,'tight-angle splits (refused by the old 10° rule) are snap targets');
  // Three candidates pairwise sharing an edge: a region bounded by edges.
  const tri=await page.evaluate(cs=>{const share=(a,b)=>a.edges.some(x=>b.edges.some(y=>y.key===x.key));let best=null;
    for(const a of cs)for(const b of cs)for(const c of cs){if(a===b||b===c||a===c||!share(a,b)||!share(b,c)||!share(c,a))continue;
      const ab=Math.hypot(b.fx-a.fx,b.fy-a.fy),bc=Math.hypot(c.fx-b.fx,c.fy-b.fy),ca=Math.hypot(a.fx-c.fx,a.fy-c.fy);
      if(Math.min(ab,bc,ca)<4)continue;const area=Math.abs((b.fx-a.fx)*(c.fy-a.fy)-(c.fx-a.fx)*(b.fy-a.fy))/2;if(!best||area>best.area)best={area,pts:[a,b,c]};}
    return best;},cs);
  assert(tri,'found a region bounded by movement edges');
  const screen=p=>page.evaluate(p=>{const q=StripeMaker.sheets.toScreen(p),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:q.x+r.left,y:q.y+r.top};},p);
  await page.evaluate(pts=>{const A=StripeMaker,s=A.sheets.selected,cx=(pts[0].x+pts[1].x+pts[2].x)/3,cy=(pts[0].y+pts[1].y+pts[2].y)/3;s.view.scale=2;A.sheets.zoomBy(1);const c=A.sheets.toScreen({x:cx,y:cy});s.view.x+=800-c.x;s.view.y+=500-c.y;A.sheets.zoomBy(1);A.roadEditor.render();},tri.pts);
  // Click slightly off each point: snapping must land exactly on it.
  for(const p of tri.pts){const q=await screen(p);await page.mouse.move(q.x+1,q.y-1);await page.mouse.click(q.x+1,q.y-1);}
  const q0=await screen(tri.pts[0]);await page.mouse.click(q0.x+2,q0.y+2);
  const item=await page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.intersections[0]));
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.medians.length),0,'not a standalone median');
  assert.equal(item.medians?.length,1,'an intersection-owned median');
  const m=item.medians[0];const corners=tri.pts.map(t=>m.points.findIndex(p=>Math.hypot(p.x-t.fx,p.y-t.fy)<1e-6));
  assert(corners.every((c,k)=>c>=0&&(!k||c>corners[k-1])),'corners snapped exactly, in order');
  assert(m.points.every(p=>p.curve?.in&&p.curve?.out),'every side follows its shared edge');
  assert(m.points.length<=6,`few interpolation points (${m.points.length} for 3 corners)`);
  // The curved outline stays on the shared edges (within 0.3 ft).
  const off=await page.evaluate(({tri})=>{const A=StripeMaker,s=A.sheets.selected,i=s.intersections[0],G=A.intersectionGeometry,f=12/s.inchesPerPixel;
    const edges=A.intersections.lineTargets(s,null),outline=G.islandOutline(i,i.medians[0]).map(p=>({x:i.x+p.x*f,y:i.y+p.y*f}));
    const keys=new Set(tri.pts.flatMap(p=>p.edges.map(e=>e.key))),near=p=>Math.min(...edges.filter(e=>keys.has(e.key)).map(e=>{let d=Infinity;for(let k=1;k<e.points.length;k++){const a=e.points[k-1],b=e.points[k],dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));d=Math.min(d,Math.hypot(p.x-a.x-dx*t,p.y-a.y-dy*t));}return d;}));
    return Math.max(...outline.map(near))/f;},{tri});
  console.log('triangle',m.points.length,'points, max off',off.toFixed(3));assert(off<0.35,`outline follows the movement edges (max ${off.toFixed(3)} ft off)`);
  await page.locator('#undoButton').click();
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.intersections[0].medians?.length??0),0,'one undo step');
  // A tight split (the edges meet at under 10°): tip at the split, one corner
  // a way along each edge. Few points, and the sides follow the edges.
  await page.click('#addElement');
  const wedge=await page.evaluate(()=>{const s=StripeMaker.sheets.selected,f=12/s.inchesPerPixel,edges=new Map(StripeMaker.intersections.lineTargets(s,null).map(e=>[e.key,e]));
    const along=(e,s0)=>{let w=0;for(let k=1;k<e.points.length;k++){const a=e.points[k-1],b=e.points[k],l=Math.hypot(b.x-a.x,b.y-a.y);if(w+l>=s0){const t=(s0-w)/l;return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,ang:Math.atan2(b.y-a.y,b.x-a.x)};}w+=l;}return null;};
    const len=e=>e.points.reduce((t,p,k)=>k?t+Math.hypot(p.x-e.points[k-1].x,p.y-e.points[k-1].y):0,0);
    for(const c of StripeMaker.roadEditor.movementCrossings(s)){if(c.edges.length!==2)continue;const [a,b]=c.edges.map(x=>({...x,e:edges.get(x.key)}));
      const pa=along(a.e,a.s),pb=along(b.e,b.s);let d=Math.abs(pa.ang-pb.ang)%Math.PI;d=Math.min(d,Math.PI-d);if(d>10*Math.PI/180)continue;
      const dir=e=>{const p=along(e.e,e.s+ f)||along(e.e,e.s-f);return p;};
      const reach=Math.min(len(a.e)-a.s,len(b.e)-b.s)-4*f;if(reach<25*f)continue;
      const A=along(a.e,a.s+reach*.8),B=along(b.e,b.s+reach*.8);if(Math.hypot(A.x-B.x,A.y-B.y)<6*f)continue;
      return {tip:c,A,B};}
    return null;},null);
  assert(wedge,'found a tight split to draw from');
  await page.evaluate(w=>{const A=StripeMaker,s=A.sheets.selected,c=A.sheets.toScreen({x:(w.tip.x+w.A.x+w.B.x)/3,y:(w.tip.y+w.A.y+w.B.y)/3});s.view.x+=800-c.x;s.view.y+=500-c.y;A.sheets.zoomBy(1);A.roadEditor.render();},wedge);
  for(const p of [wedge.tip,wedge.A,wedge.B,wedge.tip]){const q=await screen(p);await page.mouse.move(q.x+1,q.y+1);await page.mouse.click(q.x+1,q.y+1);}
  const w=await page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.intersections[0].medians?.at(-1)));
  assert(w,'tight wedge median created');
  console.log('wedge',w.points.length,'points');
  assert(w.points.length<=5,`tight split adds at most a point per curved side (${w.points.length})`);
  // Painted yellow: the double line's inner stripe meets itself short of the
  // tight tip instead of folding over (no stripe path crosses itself).
  await page.evaluate(()=>{const A=StripeMaker,m=A.sheets.selected.intersections[0].medians.at(-1);m.type='painted';m.color='yellow';A.roadEditor.render();});
  const tangles=await page.evaluate(()=>{const m=StripeMaker.sheets.selected.intersections[0].medians.at(-1);
    return [...document.querySelectorAll(`[data-median-edge="${m.id}"] path`)].map(path=>{const p=path.getAttribute('d').replace(/Z/g,'').split(/[ML]/).filter(Boolean).map(t=>t.trim().split(/[ ,]+/).map(Number)).map(([x,y])=>({x,y}));
      let n=0;const N=p.length;for(let i=0;i<N-1;i++)for(let j=i+2;j<N-1;j++){if(i===0&&j===N-2)continue;const a=p[i],b=p[i+1],c=p[j],d=p[j+1],u={x:b.x-a.x,y:b.y-a.y},v={x:d.x-c.x,y:d.y-c.y},den=u.x*v.y-u.y*v.x;if(Math.abs(den)<1e-12)continue;const w={x:c.x-a.x,y:c.y-a.y},t=(w.x*v.y-w.y*v.x)/den,f=(w.x*u.y-w.y*u.x)/den;if(t>1e-6&&t<1-1e-6&&f>1e-6&&f<1-1e-6)n++;}return n;});});
  assert(tangles.length>=2,'double yellow edge drawn');
  assert(tangles.every(n=>n===0),`edge lines don't cross themselves at the tight tip (${tangles})`);
  await page.screenshot({path:require('node:path').join(require('node:os').tmpdir(),'intersection-median-wedge.png')});
  await page.locator('#undoButton').click();
  // A corner on an edge away from crossings snaps onto that edge.
  await page.click('#addElement');
  const mid=await page.evaluate(()=>{const s=StripeMaker.sheets.selected,e=StripeMaker.intersections.lineTargets(s,null).find(t=>t.on?.movement);return e.points[Math.floor(e.points.length/2)];});
  const qm=await screen({x:mid.x+1,y:mid.y+1});await page.mouse.move(qm.x,qm.y);
  const snap=await page.evaluate(()=>StripeMaker.roadEditor.movementCrossings&&document.querySelector('.roadSnap')?.getAttribute('visibility'));
  assert.notEqual(snap,'hidden','edge point offers a snap');
  await page.keyboard.press('Escape');
  assert.deepEqual(errors,[]);
  console.log('intersection median crossings ok');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
