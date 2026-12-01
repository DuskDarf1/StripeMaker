/* Sidewalk tee junctions: a sidewalk end drawn or dragged onto the side of
   another sidewalk cuts it there and shares one joint with both pieces, so the
   junction moves as one node. Opens index.html over file:// unless
   STRIPEMAKER_URL is set; PLAYWRIGHT_MODULE and CHROME_PATH as in the other
   browser regressions. */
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
  await page.getByRole('button',{name:'Elements',exact:true}).click();
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected;s.view={scale:.5,x:0,y:0,fitted:false};A.sheets.zoomBy(1);A.roadEditor.render();});
  const at=(x,y)=>page.evaluate(({x,y})=>{const p=StripeMaker.sheets.toScreen({x,y}),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:p.x+r.left,y:p.y+r.top};},{x,y});
  const click=async(x,y)=>{const p=await at(x,y);await page.mouse.click(p.x,p.y);};
  const add=async value=>{await page.evaluate(v=>{const s=document.getElementById('elementToAdd');s.value=v;s.dispatchEvent(new Event('change'));},value);await page.click('#addElement');};
  const state=()=>page.evaluate(()=>{const s=StripeMaker.sheets.selected;return structuredClone({roads:s.roads,joints:s.joints});});
  const endPoint=(id,e)=>page.evaluate(({id,e})=>{const s=StripeMaker.sheets.selected,r=s.roads.find(r=>r.id===id),line=StripeMaker.roadEditor.shapeOf(s,r).line;const p=e?line.at(-1):line[0],q=e?line.at(-2):line[1],d=Math.hypot(p.x-q.x,p.y-q.y)*(e?1:-1);return {x:p.x,y:p.y,tangent:{x:(p.x-q.x)/d,y:(p.y-q.y)/d}};},{id,e});
  const near=(p,q,tol,msg)=>assert(Math.hypot(p.x-q.x,p.y-q.y)<tol,`${msg}: ${JSON.stringify(p)} vs ${JSON.stringify(q)}`);
  const drag=async(label,to)=>{
   const box=await page.getByRole('button',{name:label,exact:true}).boundingBox(),goal=await at(to.x,to.y);
   await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
   await page.mouse.move(goal.x,goal.y,{steps:8});await page.mouse.up();
  };

  // Through sidewalk, then a branch drawn onto its side (over the walk, off center).
  await add('sidewalk');
  await click(600,800);await click(1600,800);await page.keyboard.press('Escape');
  const through=(await state()).roads.at(-1).id;
  await add('sidewalk');
  await click(1100,300);
  await click(1100,806);
  let s=await state();
  assert.equal(s.roads.length,3,'the through sidewalk is cut in two at the junction');
  const branch=s.roads.find(r=>r.ends.some(e=>e.tee));
  assert(branch,'the branch end is a tee');assert.equal(branch.ends[1].tee,true);
  const tee=s.joints.find(j=>j.id===branch.ends[1].joint);
  const shared=s.roads.flatMap(r=>r.ends).filter(e=>e.joint===tee.id);
  assert.equal(shared.length,3,'one joint holds both through pieces and the branch');
  assert(!tee.links.some(l=>l.a===branch.id||l.b===branch.id),'the tee carries no lane link');
  near(tee,{x:1100,y:800},3,'junction on the through centerline');
  // The branch runs straight into the junction, square to it, not along the through walk.
  const branchEnd=await endPoint(branch.id,1);
  near(branchEnd,tee,1,'branch ends at the junction');
  assert(Math.abs(branchEnd.tangent.x)<.01&&branchEnd.tangent.y>.99,'branch pulls straight into the junction');
  const pieces=s.roads.filter(r=>r.id!==branch.id).map(r=>r.id);
  for(const id of pieces)assert(s.roads.find(r=>r.id===id).ends.some(e=>e.joint===tee.id));
  // One node for the whole junction (the selected walk's when it's there), on the joint.
  const junctionNodes=(at=tee)=>page.evaluate(({x,y})=>{const p=StripeMaker.sheets.toScreen({x,y}),r=document.querySelector('#previewStage').getBoundingClientRect();
   return [...document.querySelectorAll('.roadNode')].filter(b=>!b.hidden&&b.offsetParent).map(b=>({label:b.getAttribute('aria-label'),box:b.getBoundingClientRect()}))
    .filter(n=>Math.hypot(n.box.x+n.box.width/2-p.x-r.left,n.box.y+n.box.height/2-p.y-r.top)<30).map(n=>n.label);},at);
  await page.evaluate(id=>StripeMaker.roadEditor.focusRoad(StripeMaker.sheets.selected.roads.find(r=>r.id===id)),pieces[1]);
  assert.deepEqual(await junctionNodes(),[`Sidewalk ${pieces[1]} start`],'one node at the junction, the selected walk\'s');
  // No curve handle at a junction: every end runs straight in.
  await page.getByRole('button',{name:`Sidewalk ${pieces[1]} start`,exact:true}).click({button:'right'});
  assert.equal(await page.getByRole('menuitem',{name:'Curve This End'}).count(),0,'no curve handle at a junction');
  await page.keyboard.press('Escape');

  // Dragging the branch's junction node moves all three ends together.
  await page.evaluate(id=>StripeMaker.roadEditor.focusRoad(StripeMaker.sheets.selected.roads.find(r=>r.id===id)),branch.id);
  await drag(`Sidewalk ${branch.id} end`,{x:1180,y:860});
  s=await state();
  const moved=s.joints.find(j=>j.id===tee.id);
  assert(moved,'junction joint kept');assert(Math.hypot(moved.x-tee.x,moved.y-tee.y)>40,'junction moved');
  near(await endPoint(pieces[0],1),moved,1,'first through piece follows');
  near(await endPoint(pieces[1],0),moved,1,'second through piece follows');
  near(await endPoint(branch.id,1),moved,1,'branch follows');
  // No Bézier pull through the junction: the through pieces meet at an angle
  // (a smooth pull would carry one tangent straight through).
  const inA=(await endPoint(pieces[0],1)).tangent,outB=(await endPoint(pieces[1],0)).tangent;
  assert(inA.x*outB.x+inA.y*outB.y<Math.cos(5*Math.PI/180),`through pieces meet at a corner: ${JSON.stringify([inA,outB])}`);
  assert.equal((await junctionNodes(moved)).length,1,'still one node after the drag');
  // Dragging a through piece's node moves the same junction.
  const before=s.joints.find(j=>j.id===tee.id);
  await page.evaluate(id=>StripeMaker.roadEditor.focusRoad(StripeMaker.sheets.selected.roads.find(r=>r.id===id)),pieces[0]);
  await drag(`Sidewalk ${pieces[0]} end`,{x:1120,y:780});
  s=await state();
  const again=s.joints.find(j=>j.id===tee.id);
  assert(Math.hypot(again.x-before.x,again.y-before.y)>30,'through node moves the junction');
  near(await endPoint(branch.id,1),again,1,'branch follows a through-node drag');
  await page.click('#undoButton');await page.click('#undoButton');
  s=await state();near(s.joints.find(j=>j.id===tee.id),tee,1,'undo restores the junction');

  // A free sidewalk end dragged onto another sidewalk's side tees onto it.
  await add('sidewalk');
  await click(1350,300);await click(1350,600);await page.keyboard.press('Escape');
  const spur=(await state()).roads.at(-1).id;
  await page.evaluate(id=>StripeMaker.roadEditor.focusRoad(StripeMaker.sheets.selected.roads.find(r=>r.id===id)),spur);
  await drag(`Sidewalk ${spur} end`,{x:1360,y:795});
  s=await state();
  const spurRoad=s.roads.find(r=>r.id===spur);
  assert.equal(spurRoad.ends[1].tee,true,'dragged end tees onto the side');
  const spurJoint=s.joints.find(j=>j.id===spurRoad.ends[1].joint);
  assert.equal(s.roads.flatMap(r=>r.ends).filter(e=>e.joint===spurJoint.id).length,3);
  assert.equal(s.roads.length,5);
  near(spurJoint,{x:1360,y:800},3,'dragged tee lands on the centerline');

  // Pull End Free leaves the through walk joined and the branch an ordinary end.
  const node=page.getByRole('button',{name:`Sidewalk ${spur} end`,exact:true});
  await node.click({button:'right'});
  await page.getByRole('menuitem',{name:'Pull End Free'}).click();
  s=await state();
  const freed=s.roads.find(r=>r.id===spur);
  assert(!freed.ends[1].tee,'freed end is no longer a tee');
  assert.notEqual(freed.ends[1].joint,spurJoint.id);
  assert.equal(s.roads.flatMap(r=>r.ends).filter(e=>e.joint===spurJoint.id).length,2,'through pieces stay joined');

  // Project JSON keeps the junction.
  const project=await page.evaluate(()=>StripeMaker.projectJSON.snapshot());
  await page.evaluate(p=>StripeMaker.projectJSON.validate(p),project);
  assert(project.sheets[0].data.roads.find(r=>r.id===branch.id).ends[1].tee);
  const bad=structuredClone(project);
  const road=bad.sheets[0].data.roads.find(r=>r.id===branch.id);delete road.sidewalk;
  assert.equal(await page.evaluate(p=>{try{StripeMaker.projectJSON.validate(p);return 'ok';}catch(e){return e.message;}},bad),'Invalid sidewalk junction.');

  assert.deepEqual(errors,[]);
  console.log('PASS sidewalk tees: draw onto a side, one shared joint, straight branch, junction drags as one node from any end, undo, drag-to-tee, pull free, JSON.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
