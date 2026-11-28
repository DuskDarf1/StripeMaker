/* Tunnels (level -1): Option/Alt-drag in Levels makes one; the road's lines and
   lateral markings there sit in a darker (filtered) group; no deck is drawn. */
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
  const at=(x,y)=>page.evaluate(({x,y})=>{const a=StripeMaker,p=a.sheets.toScreen({x,y}),r=document.querySelector('#previewStage').getBoundingClientRect();return {x:p.x+r.left,y:p.y+r.top};},{x,y});
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected;s.view={scale:.5,x:0,y:0,fitted:false};A.sheets.zoomBy(1);A.roadEditor.render();});
  await page.selectOption('#elementToAdd','road');await page.click('#addElement');
  for(const [x,y] of [[400,1000],[2000,1000]]){const p=await at(x,y);await page.mouse.click(p.x,p.y);}
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Levels',exact:true}).click();
  const a=await at(800,1000),b=await at(1600,1000);
  await page.keyboard.down('Alt');await page.mouse.move(a.x,a.y);await page.mouse.down();
  await page.mouse.move(b.x,b.y,{steps:8});await page.mouse.up();await page.keyboard.up('Alt');
  const bridges=await page.evaluate(()=>structuredClone(StripeMaker.sheets.selected.bridges));
  assert.equal(bridges.length,1);assert.equal(bridges[0].level,-1);
  assert.equal(await page.textContent('#bridgeTitle'),'Tunnel (level -1)');
  const r=await page.evaluate(()=>({tunnels:document.querySelectorAll('g.tunnel').length,lines:document.querySelectorAll('g.tunnel path.roadMarking').length,decks:document.querySelectorAll('g.bridge').length}));
  assert(r.tunnels>=1&&r.lines>0,'darker copy of the lines');assert.equal(r.decks,0);
  // Level field: stepping to 1 goes to -1; 3 makes it a bridge.
  await page.fill('#bridgeLevel','3');
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.bridges[0].level),3);
  await page.fill('#bridgeLevel','1');
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.bridges[0].level),-1);
  assert.deepEqual(errors,[]);
  console.log('tunnels ok');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
