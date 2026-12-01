/* Signs with several arrows, and Settings › Place sign face first.
   Add Arrow adds arrow tips to the selected sign (sign.arrows), each with its
   own tip and rotation handles; the rotation field follows the chosen arrow;
   Delete on a tip removes just that arrow (the first is promoted from
   arrows); undo and project JSON keep them. With the setting on, Add Sign
   takes the face first, then the tip. PLAYWRIGHT_MODULE and CHROME_PATH as in
   the other browser regressions; opens index.html over file:// unless
   STRIPEMAKER_URL is set. */
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.STRIPEMAKER_URL||pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await page.locator('#blankSheet').evaluate(b=>b.click());
  await page.waitForFunction(()=>StripeMaker.sheets.selected);
  await page.locator('[data-editor="signsEditor"]').click();
  await page.locator('#chooseSign').click();await page.locator('#signSearch').fill('R1-1');
  await page.locator('#signGrid .iconGridItem').first().click();await page.locator('#signPicker').waitFor({state:'hidden'});
  const at=(x,y)=>page.evaluate(([x,y])=>StripeMaker.sheets.toImage(x,y),[x,y]);
  const sign=()=>page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.signs.at(-1)));
  const near=(a,b,label)=>assert(Math.hypot(a.x-b.x,a.y-b.y)<1e-6,`${label}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  // Heads drawn for the sign: black filled triangles with a white edge.
  const heads=id=>page.evaluate(id=>[...StripeMaker.sheets.selected.roadLayer.querySelectorAll(`[data-sign="${id}"] path[stroke-linejoin="round"][fill="#000000"]`)].length,id);

  // Default order: tip, then face.
  await page.locator('#addSign').click();
  await page.mouse.click(700,700);await page.mouse.click(900,500);
  let s=await sign();
  near({x:s.postX,y:s.postY},await at(700,700),'tip first');near(s,await at(900,500),'face second');
  assert.equal(s.arrows,undefined,'one arrow');
  assert.equal(await heads(s.id),1);
  assert.equal(await page.locator('#removeSignArrow').isDisabled(),true,'last arrow cannot be removed');

  // Add Arrow: two more tips, then Escape.
  await page.locator('#addSignArrow').click();
  assert.equal(await page.locator('#addSignArrow').getAttribute('aria-pressed'),'true');
  await page.mouse.click(600,450);await page.mouse.click(1050,760);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#addSignArrow').getAttribute('aria-pressed'),'false');
  s=await sign();
  assert.equal(s.arrows.length,2);
  near(s.arrows[0],await at(600,450),'second arrow');near(s.arrows[1],await at(1050,760),'third arrow');
  assert.equal(await heads(s.id),3,'three arrowheads drawn');
  assert.equal(await page.locator('.signPost').count(),3,'a tip handle per arrow');
  assert.equal(await page.locator('.signArrowRotate').count(),3,'a rotation handle per arrow');

  // Drag the second arrow's tip; only it moves.
  const tip=page.locator('.signPost[data-arrow="1"]'),box=await tip.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+40,box.y+box.height/2+30,{steps:4});await page.mouse.up();
  const moved=await sign();
  near(moved.arrows[0],{x:s.arrows[0].x+40/(await page.evaluate(()=>StripeMaker.sheets.selected.view.scale)),y:s.arrows[0].y+30/(await page.evaluate(()=>StripeMaker.sheets.selected.view.scale))},'dragged tip');
  near({x:moved.postX,y:moved.postY},{x:s.postX,y:s.postY},'first arrow stays');
  // The rotation field now follows that arrow.
  assert.match(await page.locator('#signArrowLabel').textContent(),/Arrow 2 of 3/);
  await page.locator('#signArrowRotationValue').fill('45');
  s=await sign();
  assert.equal(s.arrows[0].rotation,45);assert.equal(s.arrowRotation,undefined,'first arrow keeps following its leader');

  // Delete on the first arrow's tip removes it; the next arrow becomes first.
  await page.locator('.signPost[data-arrow="0"]').focus();await page.keyboard.press('Delete');
  s=await sign();
  assert(s,'sign kept');assert.equal(s.arrows.length,1);
  near({x:s.postX,y:s.postY},moved.arrows[0],'second arrow promoted');assert.equal(s.arrowRotation,45);
  assert.equal(await heads(s.id),2);
  // Undo brings it back; JSON keeps it.
  await page.locator('#undoButton').click();
  s=await sign();assert.equal(s.arrows.length,2);
  const json=await page.evaluate(()=>StripeMaker.projectJSON.snapshot());
  assert.equal(json.sheets[0].data.signs[0].arrows.length,2);

  // Settings › Place sign face first: face, then tip.
  await page.locator('#signFaceFirst').evaluate(box=>{box.checked=true;box.dispatchEvent(new Event('change'));});
  assert.equal(await page.evaluate(()=>StripeMaker.settings.get('signFaceFirst')),true);
  if(await page.locator('#signsEditor').isHidden())await page.locator('[data-editor="signsEditor"]').click();
  await page.locator('#addSign').click();
  assert.match(await page.locator('#signStatus').textContent(),/sign face, then the arrow tip/);
  await page.mouse.click(1050,300);await page.mouse.click(950,620);
  s=await sign();
  near(s,await at(1050,300),'face first');near({x:s.postX,y:s.postY},await at(950,620),'tip second');
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.signs.length),2);
  // The selected sign's tips show a round handle.
  assert.equal(await page.locator('.signPost').first().evaluate(b=>getComputedStyle(b).borderTopColor),'rgb(255, 223, 0)','visible tip handle');
  // Pressing another sign's arrow tip selects that sign and drags the tip.
  const first=await page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.signs[0]));
  const tipAt=await page.evaluate(([x,y])=>StripeMaker.sheets.toScreen({x,y}),[first.postX,first.postY]);
  const stage=await page.locator('#previewStage').boundingBox();
  await page.mouse.move(stage.x+tipAt.x,stage.y+tipAt.y);await page.mouse.down();
  await page.mouse.move(stage.x+tipAt.x+50,stage.y+tipAt.y+20,{steps:5});await page.mouse.up();
  const after=await page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.signs[0]));
  const k=await page.evaluate(()=>StripeMaker.sheets.selected.view.scale);
  near({x:after.postX,y:after.postY},{x:first.postX+50/k,y:first.postY+20/k},'unselected tip dragged');
  near(after,first,'its face stays');
  assert.equal(await page.locator('.signPost[data-sign="'+first.id+'"]').count(),3,'that sign is now selected, with its tip handles');
  if(process.env.SHOT)await page.screenshot({path:process.env.SHOT});
  assert.deepEqual(errors,[]);
  console.log('PASS sign arrows: add several arrows, per-arrow handles and rotation, delete one (promotion), undo, JSON; face-first placement setting.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
