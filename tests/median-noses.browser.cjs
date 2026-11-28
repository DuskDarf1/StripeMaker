/* Rounded median noses: drag a sharp corner's round handle back to round the
   surface; the area ahead of it becomes a painted gore. Run against a local
   server; PLAYWRIGHT_MODULE and CHROME_PATH match existing browser regressions. */
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const selectChoice=require('./select-choice.cjs');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try {
  const page=await browser.newPage({viewport:{width:1400,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.STRIPEMAKER_URL||'http://127.0.0.1:8876');
  await page.waitForFunction(()=>StripeMaker.sheets.ready);
  await page.locator('#blankSheet').evaluate(b=>b.click());
  await page.waitForFunction(()=>StripeMaker.sheets.selected?.inchesPerPixel);

  // Intersection median: a triangle with a sharp corner at (24,-12).
  await page.getByRole('button',{name:'Intersections',exact:true}).click();await page.locator('#newIntersection').click();
  await page.evaluate(()=>{const app=StripeMaker,s=app.sheets.selected,i=s.intersections[0];s.view={scale:1,x:800-i.x,y:500-i.y};app.sheets.zoomBy(1);app.roadEditor.render();});
  const click=async(x,y)=>{const p=await page.evaluate(({x,y})=>{const a=StripeMaker,s=a.sheets.selected,i=s.intersections[0],p=a.sheets.toScreen({x:i.x+x*12/s.inchesPerPixel,y:i.y+y*12/s.inchesPerPixel}),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:p.x+r.left,y:p.y+r.top};},{x,y});await page.mouse.click(p.x,p.y);};
  const state=()=>page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.intersections[0]));
  await page.getByRole('button',{name:'Add Intersection Median',exact:true}).click();
  for(const [x,y]of [[-14,-12],[24,-12],[-14,14]])await click(x,y);
  await page.keyboard.press('Enter');
  assert.equal((await state()).medians.length,1);
  const nose=()=>page.getByRole('button',{name:/^Median point 2 nose/});
  assert.equal(await nose().count(),1,'a sharp corner offers a nose handle');
  const surfaceArea=()=>page.evaluate(()=>{const path=document.querySelector('.roadLayer [data-intersection-median] path[fill]');const b=path.getBBox();return b.width;});
  const sharpWidth=await surfaceArea();

  // Drag it back along the bisector.
  const box=await nose().boundingBox(),axis=await page.evaluate(()=>{const s=StripeMaker.sheets.selected;return 12/s.inchesPerPixel*s.view.scale;});
  const dir={x:-Math.cos(Math.PI/180*Math.atan2(26,38)*180/Math.PI/2),y:Math.sin(Math.atan2(26,38)/2)};
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+dir.x*axis*10,box.y+box.height/2+dir.y*axis*10,{steps:6});await page.mouse.up();
  const setback=(await state()).medians[0].points[1].nose?.setback;
  assert.ok(setback>5,`drag sets a setback (${setback})`);
  assert.ok(await surfaceArea()<sharpWidth-3,'the surface is pulled back from the tip');
  assert.equal((await state()).medians[0].points[1].nose.paint,'yellow','yellow edge lines give yellow diagonals');
  assert.ok(await page.locator('.roadLayer [data-median-nose="1"] path[stroke="#ffcc00"], .roadLayer [data-median-nose="1"] path').count(),'gore is painted');

  // Panel controls, keyboard, undo/redo.
  await page.locator('#intersection-island-nose-1').fill('12');await page.locator('#intersection-island-nose-1').press('Tab');
  assert.equal((await state()).medians[0].points[1].nose.setback,12);
  await selectChoice(page.locator('#intersection-island-nose-paint-1'),'white');
  assert.equal((await state()).medians[0].points[1].nose.paint,'white');
  assert.ok(await page.locator('.roadLayer [data-median-nose="1"] path[stroke="#ffffff"]').count(),'white chevrons');
  assert.equal(await page.locator('.roadLayer [data-median-nose-edge="1"]').getAttribute('stroke'),'#ffffff','gore edge lines match white chevrons');
  // The outline's own line is cut out beside the gore: no edge-line stripe
  // other than the gore line passes within a few inches of the gore's legs.
  const doubled=()=>page.evaluate(()=>{
    const g=document.querySelector('.roadLayer [data-median-nose-edge="1"]'),l=g.getTotalLength(),s=StripeMaker.sheets.selected,inch=1/s.inchesPerPixel;
    const samples=[.15,.3,.7,.85].map(f=>g.getPointAtLength(l*f));
    return [...g.parentNode.querySelectorAll('path.roadMarking')].filter(p=>samples.some(q=>{const n=p.getTotalLength();for(let d=0;d<=n;d+=inch*6){const r=p.getPointAtLength(d);if(Math.hypot(r.x-q.x,r.y-q.y)<inch*30)return true;}return false;})).length;
  });
  assert.equal(await doubled(),0,'the outline line does not run beside the gore line');
  // Lines drawn by hand on the median's outline are replaced there too.
  await page.evaluate(()=>{const a=StripeMaker,s=a.sheets.selected,i=s.intersections[0],m=i.medians[0];
    s.lines.push({id:'hand-yellow',style:'solid',color:'yellow',on:{intersection:i.id,median:m.id},from:0,to:1});a.roadEditor.render();});
  assert.equal(await page.evaluate(()=>{const g=document.querySelector('.roadLayer [data-median-nose-edge="1"]');
    return [...g.parentNode.querySelectorAll('path.roadMarking[stroke="#ffc72c"]')].length>0;}),true,'the hand-drawn line still draws away from the gore');
  assert.equal(await doubled(),0,'a hand-drawn outline line is replaced beside the gore');
  await page.evaluate(()=>{const a=StripeMaker,s=a.sheets.selected;s.lines=s.lines.filter(l=>l.id!=='hand-yellow');a.roadEditor.render();});
  await nose().focus();await page.keyboard.press('Shift+ArrowUp');
  assert.equal((await state()).medians[0].points[1].nose.setback,22);
  await page.locator('#undoButton').click();assert.equal((await state()).medians[0].points[1].nose.setback,12);
  await page.locator('#redoButton').click();assert.equal((await state()).medians[0].points[1].nose.setback,22);
  await nose().focus();await page.keyboard.press('Delete');
  assert.equal((await state()).medians[0].points[1].nose,undefined,'Delete makes the corner sharp again');
  await page.locator('#undoButton').click();

  // Project JSON keeps and validates noses.
  const json=await page.evaluate(()=>JSON.stringify(StripeMaker.projectJson?.serialize?.()??null));
  if(json!=='null')assert.ok(json.includes('"nose"'),'project JSON retains the nose');
  const G=await page.evaluate(()=>[StripeMaker.intersectionGeometry.validNose({setback:4,paint:'white'}),StripeMaker.intersectionGeometry.validNose({setback:-1}),StripeMaker.intersectionGeometry.validNose({setback:3,paint:'red'})]);
  assert.deepEqual(G,[true,false,false]);
  await page.screenshot({path:process.env.SCREENSHOT||'/tmp/median-noses-intersection.png'});

  // Standalone sheet median.
  await page.keyboard.press('Escape');await page.keyboard.press('Escape');
  await page.evaluate(()=>{
    const app=StripeMaker,s=app.sheets.selected,ppf=12/s.inchesPerPixel,o={x:3000,y:3000};
    s.medians.push({id:999,type:'grass',spacing:20,color:'yellow',lean:'right',points:[{x:o.x,y:o.y},{x:o.x+60*ppf,y:o.y},{x:o.x,y:o.y+30*ppf}]});
    s.view={scale:1.5,x:700-o.x*1.5-20*ppf*1.5,y:500-o.y*1.5-10*ppf*1.5};app.sheets.zoomBy(1);
    app.history.record();
  });
  await page.getByRole('button',{name:'Elements',exact:true}).click();
  await page.evaluate(()=>StripeMaker.roadEditor.selectMedian?.(999));
  if(!await page.locator('.medianNoseControl').count()){
    const at=await page.evaluate(()=>{const a=StripeMaker,s=a.sheets.selected,ppf=12/s.inchesPerPixel,p=a.sheets.toScreen({x:3000+10*ppf,y:3000+8*ppf}),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:p.x+r.left,y:p.y+r.top};});
    await page.mouse.click(at.x,at.y);
  }
  assert.equal(await page.locator('.medianNoseControl').count(),3,'every sharp corner of the triangle has a nose handle');
  const handle=page.getByRole('button',{name:/^Median point 2 nose/});
  await handle.focus();for(let i=0;i<8;i++)await page.keyboard.press('ArrowUp');
  const standalone=()=>page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.medians.find(m=>m.id===999)));
  assert.equal((await standalone()).points[1].nose.setback,8);
  assert.ok(await page.locator('#medianNose1').count(),'panel shows the rounded corner');
  await selectChoice(page.locator('#medianNosePaint1'),'white');
  assert.equal((await standalone()).points[1].nose.paint,'white');
  assert.ok(await page.locator('.roadLayer [data-median-nose="1"] path').count(),'standalone gore is painted');
  await page.screenshot({path:process.env.SCREENSHOT2||'/tmp/median-noses-standalone.png'});
  assert.deepEqual(errors,[]);
  console.log('median noses ok');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
