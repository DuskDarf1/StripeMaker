/* Median padding, gore edge lines and the paint bucket on a long narrow
   median, using the geometry of a user's sheet (fixtures/median-padding-gores.json,
   background removed): a slip-lane island with two rounded noses beside road
   edge lines, and a 5 ft wide divided-road gap running 1,100 ft from an
   intersection mouth to a roundabout. Run with PLAYWRIGHT_MODULE / CHROME_PATH
   like the other browser regressions. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const P=require(process.env.PLAYWRIGHT_MODULE||'playwright'),choose=require('./select-choice.cjs');
(async()=>{
 const browser=await P.chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);await page.waitForFunction(()=>StripeMaker.sheets.ready);
  await page.locator('#blankSheet').evaluate(b=>b.click());await page.waitForFunction(()=>StripeMaker.sheets.selected?.inchesPerPixel);
  const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/median-padding-gores.json')));
  await page.evaluate(f=>{const A=StripeMaker,s=A.sheets.selected;Object.assign(s,structuredClone(f.data));A.showEditor('elementsEditor');A.roadEditor.render();A.history.rebase();},fixture);
  const view=(cx,cy,scale)=>page.evaluate(({cx,cy,scale})=>{const A=StripeMaker,s=A.sheets.selected;s.view={scale,x:800-cx*scale,y:500-cy*scale};A.sheets.zoomBy(1);A.roadEditor.render();},{cx,cy,scale});
  const screen=p=>page.evaluate(p=>{const q=StripeMaker.sheets.toScreen(p),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:q.x+r.left,y:q.y+r.top};},p);

  // Paint bucket: one click fills the whole gap, from the mouth to the roundabout.
  await view(1000,110,2);
  // The strip is 3-4 ft wide: pointing at the road pavement just beside it
  // (a few screen pixels off) still offers the fill.
  await page.locator('#addMedian').evaluate(b=>b.click());
  let at=await screen({x:960,y:114.3});await page.mouse.move(at.x-30,at.y);await page.mouse.move(at.x,at.y);await page.waitForTimeout(400);
  assert(await page.evaluate(()=>document.getElementById('workspace').classList.contains('medianFill')),'the paint bucket shows beside the narrow strip');
  await page.mouse.click(at.x,at.y);
  const filled=await page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.medians.at(-1)));
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.medians.length),3,await page.locator('#elementsHint').textContent());
  const xs=filled.points.map(p=>p.x);
  assert(Math.min(...xs)<710&&Math.max(...xs)>1150,`the fill runs the length of the narrow gap (${Math.round(Math.min(...xs))}-${Math.round(Math.max(...xs))})`);
  assert(filled.points.every(p=>p.on),'every point is anchored');
  assert(filled.points.some(p=>[p.on.side,p.on.crossing?.side].includes('mouth')),'it closes at the intersection mouth');
  await page.click('#undoButton');await page.keyboard.press('Escape');

  // Gore edge lines: white gores turn the yellow edge lines beside them white.
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected;s.medians.find(m=>m.id===2).points.forEach(p=>{if(p.nose)p.nose.paint='white';});A.roadEditor.render();});
  await view(645,200,9);
  const beside=color=>page.evaluate(color=>{
    const s=StripeMaker.sheets.selected,edges=StripeMaker.roadEditor.noseEdges(s),ft=12/s.inchesPerPixel;
    const near=(p,line)=>line.slice(1).some((b,i)=>{const a=line[i],dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy||1,f=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l));return Math.hypot(p.x-a.x-dx*f,p.y-a.y-dy*f)<1.2*ft;});
    const ends=edges.flatMap(e=>[e.edge[0],e.edge.at(-1)]);
    let count=0;
    for(const path of document.querySelectorAll('.roadLayer path.roadMarking')){
      if(path.getAttribute('stroke')!==color||path.closest('[data-median-nose],[data-median-padding]'))continue;
      const n=path.getTotalLength();
      for(let d=0;d<=n;d+=ft/2){const p=path.getPointAtLength(d);if(ends.some(e=>Math.hypot(p.x-e.x,p.y-e.y)<3*ft))continue;if(edges.some(e=>near(p,e.edge))){count++;break;}}
    }
    return count;
  },color);
  assert.equal(await page.evaluate(()=>StripeMaker.roadEditor.noseEdges(StripeMaker.sheets.selected).length),2);
  assert.equal(await beside('#ffc72c'),0,'no yellow edge line runs beside a white gore');
  assert(await beside('#ffffff')>=2,'white gore lines run beside both gores');
  assert(await page.locator('.roadLayer [data-median-nose] path').count()>=2,'chevrons are drawn');

  // Padding: the surface steps back and the band is marked in each side's color.
  // The grass surface of median 2: the grass path whose box holds its middle.
  const surfaceWidth=()=>page.evaluate(()=>Math.max(...[...document.querySelectorAll('.roadLayer path[fill="#00d906"]')].map(p=>p.getBBox())
    .filter(b=>b.x<650&&b.x+b.width>650&&b.y<195&&b.y+b.height>195&&b.width<80).map(b=>b.width)));
  const before=await surfaceWidth();
  await page.evaluate(()=>StripeMaker.showEditor('elementsEditor'));
  at=await screen({x:650,y:195});await page.mouse.click(at.x,at.y);
  await page.waitForFunction(()=>!document.getElementById('medianPadding').closest('[hidden]'));
  const median=()=>page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.medians.find(m=>m.id===2)));
  assert(await page.locator('#medianPaddingPaint').isHidden(),'Mark padding shows once there is padding');
  await page.locator('#medianPadding').fill('4');await page.locator('#medianPadding').press('Tab');
  assert.equal((await median()).padding,4);
  const after=await surfaceWidth();assert(after<before-3,`the surface is set back (${before} → ${after})`);
  await page.locator('#medianPaddingPaint').check();
  assert.equal((await median()).paddingPaint,true);
  const colors=await page.evaluate(()=>[...new Set([...document.querySelectorAll('.roadLayer [data-median-padding] path.roadMarking')].map(p=>p.getAttribute('stroke')))].sort());
  assert.deepEqual(colors,['#ffc72c','#ffffff'],'white chevrons beside white lines, yellow diagonals beside the yellow edge');
  await page.screenshot({path:process.env.SCREENSHOT||'/tmp/stripemaker-median-padding.png'});
  const portable=await page.evaluate(async()=>{const p=await StripeMaker.projectJSON.snapshot('selected');StripeMaker.projectJSON.validate(p);return p.sheets[0].data.medians.find(m=>m.id===2);});
  assert.equal(portable.padding,4);
  assert.equal(await page.evaluate(async()=>{const p=await StripeMaker.projectJSON.snapshot('selected');p.sheets[0].data.medians[0].padding=-2;try{StripeMaker.projectJSON.validate(p);return 'accepted';}catch{return 'rejected';}}),'rejected');
  // The padding band exports as vector paths under an even-odd clip.
  await page.locator('#download').click();await page.locator('[data-format="pdf"]').click();
  const pending=page.waitForEvent('download');await page.locator('#downloadSheet').click();
  const file=await pending,pdfPath=path.join(require('node:os').tmpdir(),'stripemaker-median-padding.pdf');await file.saveAs(pdfPath);
  await page.waitForFunction(()=>!document.getElementById('downloadSheet').disabled);await page.keyboard.press('Escape');
  const pdf=fs.readFileSync(pdfPath),text=pdf.toString('latin1'),zlib=require('node:zlib');
  const streams=[...text.matchAll(/\/Length (\d+)[^>]*\/Filter \/FlateDecode[^>]*>>\s*stream\r?\n/g)].map(m=>{try{return zlib.inflateSync(pdf.subarray(m.index+m[0].length,m.index+m[0].length+Number(m[1]))).toString('latin1');}catch{return '';}}).join('\n');
  assert(/W\* n/.test(streams),'even-odd clips reach the PDF');
  assert(streams.length>0&&/ RG/.test(streams),'stroked markings are vectors');
  await page.click('#undoButton');assert.equal((await median()).paddingPaint,undefined);
  await page.click('#undoButton');assert.equal((await median()).padding,undefined);
  await page.click('#redoButton');assert.equal((await median()).padding,4);

  // Intersection medians take padding from their panel too.
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected,i=s.intersections[0];
    (i.medians??=[]).push({id:'pad-test',type:'grass',color:'yellow',lean:'right',spacing:20,points:[{x:-20,y:-20},{x:20,y:-20},{x:0,y:15}]});A.history.record();A.roadEditor.render();});
  await page.evaluate(()=>{const A=StripeMaker,i=A.sheets.selected.intersections[0];A.intersections.focusAt({x:i.x,y:i.y});});
  await choose(page.locator('#intersection-island'),'pad-test');
  await page.locator('#intersection-island-padding').fill('3');await page.locator('#intersection-island-padding').press('Tab');
  await page.getByRole('checkbox',{name:'Mark padding'}).check();
  const island=await page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.intersections[0].medians.find(m=>m.id==='pad-test')));
  assert.equal(island.padding,3);assert.equal(island.paddingPaint,true);
  assert(await page.locator('.roadLayer [data-intersection-median="pad-test"] [data-median-padding] path').count()>0,'intersection median padding is marked');
  assert.deepEqual(errors,[]);console.log('PASS median padding: narrow-gap fill, white gore lines, chevrons, padding, markings, JSON, undo/redo');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
