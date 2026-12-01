/* Enhanced crosswalks inside an intersection: with no lane lines there, the
   automatic bars follow the intersection's movements for the approach the
   crosswalk crosses (each movement's edges and center, turned to its
   direction; one movement per lane, shared edges merged). PLAYWRIGHT_MODULE
   and CHROME_PATH as in the other browser regressions; opens index.html over
   file:// unless STRIPEMAKER_URL is set. */
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.STRIPEMAKER_URL||pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await page.waitForFunction(()=>StripeMaker.sheets.ready);
  await page.locator('#blankSheet').evaluate(b=>b.click());
  await page.waitForFunction(()=>StripeMaker.sheets.selected?.inchesPerPixel);
  // Two lanes each way on every leg (the east leg optionally divided), the
  // default throughs and turns, and an enhanced crosswalk across the east leg
  // `at` ft from the center, skewed `skew` degrees. Mouths are 55 ft out and
  // the approach lanes end at the throat, about 44 ft out.
  const bars=({movements=true,at,skew=0,median=0,half=50})=>page.evaluate(({movements,at,skew,median,half})=>{
   const A=StripeMaker,G=A.intersectionGeometry,s=A.sheets.selected,i=G.create();
   Object.assign(i,{id:'x',x:15000,y:15000});for(const a of i.approaches){a.incoming=2;a.outgoing=2;}
   i.approaches[0].median=median;G.normalize(i);G.auto(i);if(!movements)i.movements=[];
   s.intersections=[i];const k=12/s.inchesPerPixel,X=15000+at*k,dx=Math.tan(skew*Math.PI/180)*half*k;
   s.markings=[{id:'cw',type:'crosswalk',enhanced:true,width:10,a:{x:X-dx,y:15000-half*k},b:{x:X+dx,y:15000+half*k}}];
   s.view={scale:1,x:600-15000,y:450-15000,fitted:false};A.sheets.zoomBy(1);document.dispatchEvent(new Event('sheetchange'));A.roadEditor.render();
   // Each white path's extent; bars are the short ones across the crossing.
   return [...document.querySelectorAll('.laneMarkings path[fill="#ffffff"]')].map(p=>{
    const n=p.getAttribute('d').match(/-?\d*\.?\d+/g).map(Number),pts=Array.from({length:n.length/2},(_,j)=>({x:n[2*j],y:n[2*j+1]}));
    const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);
    return {w:(Math.max(...xs)-Math.min(...xs))/k,h:(Math.max(...ys)-Math.min(...ys))/k,y:((Math.max(...ys)+Math.min(...ys))/2-15000)/k};
   }).filter(r=>r.h<5).sort((a,b)=>a.y-b.y);
  },{movements,at,skew,median,half});
  // Outer edges, four lane centers, two lane lines and one bar on the double
  // yellow, every 6 ft, each lying along the east-west traffic.
  const undivided=(placed,label)=>{
   assert.equal(placed.length,9,`${label}: ${JSON.stringify(placed)}`);
   placed.forEach((bar,j)=>{
    assert(Math.abs(bar.y-(j-4)*6)<0.6,`${label}: bar ${j} at ${bar.y} ft, every 6 ft across the lanes`);
    assert(bar.h<2.2&&bar.w>8,`${label}: 24-inch bars lie along the traffic`);
   });
  };
  // Deep inside (15 ft out), past where the approach lanes reach: movements only.
  assert.deepEqual(await bars({movements:false,at:15}),[],'no movements: nothing to follow, so no bars');
  undivided(await bars({at:15}),'movements');
  // Just inside the throat the approach lanes carry on, with or without movements.
  undivided(await bars({movements:false,at:30}),'approach lanes carried in');
  undivided(await bars({at:30}),'approach lanes win over movements');
  // Between throat and mouth: the approach lanes, one bar on the centerline.
  undivided(await bars({at:50}),'approach');
  // A divided leg crossed on a 20 degree skew across the throat, from curb to
  // curb: every lane on both sides gets its edges and center, none missing.
  const skewed=await bars({at:40,skew:20,median:12,half:33});
  const expected=[6,12,18,24,30].flatMap(y=>[-y-0.42,y+0.42]).sort((a,b)=>a-b);
  assert.equal(skewed.length,expected.length,`skewed: ${JSON.stringify(skewed)}`);
  skewed.forEach((bar,j)=>{
   assert(Math.abs(bar.y-expected[j])<0.7,`skewed: bar ${j} at ${bar.y} ft, expected ${expected[j]}`);
   assert(bar.w>bar.h,'skewed: bars still lie along the lanes');
  });
  assert.deepEqual(errors,[]);
  console.log('PASS crosswalk movement bars: approach lanes carry in past the throat, movements fill in deeper, skewed divided crossings get every bar, one bar on a centerline.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
