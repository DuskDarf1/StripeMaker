/* Signs › Copy as PNG: the selected sign or assembly (or the sign being
   chosen) goes to the clipboard as an upright, transparent PNG of its faces;
   a refused clipboard downloads the PNG instead. The clipboard is stubbed so
   the exact image can be inspected. PLAYWRIGHT_MODULE and CHROME_PATH as in
   the other browser regressions; opens index.html over file:// unless
   STRIPEMAKER_URL is set. */
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:1000},acceptDownloads:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   window.__copied=[];
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write:async items=>{
    if(window.__refuse)throw new DOMException('Blocked','NotAllowedError');
    for(const item of items){const blob=await item.getType('image/png');window.__copied.push(blob);}
   }}});
  });
  await page.goto(process.env.STRIPEMAKER_URL||pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await page.locator('#blankSheet').evaluate(b=>b.click());
  await page.waitForFunction(()=>StripeMaker.sheets.selected);
  await page.locator('[data-editor="signsEditor"]').click();
  const choose=async(code,add=false)=>{if(add&&await page.locator('#signAssemblyEditor').isHidden())await page.locator('#openAssemblyEditor').click();await page.locator(add?'#addAssemblySign':'#chooseSign').click();await page.locator('#signSearch').fill(code);await page.locator('#signGrid .iconGridItem').first().click();await page.locator('#signPicker').waitFor({state:'hidden'});};
  // Size, plus alpha/color at fractional positions, of the last copied PNG.
  const copied=()=>page.evaluate(async()=>{
   const blob=window.__copied.at(-1),bitmap=await createImageBitmap(blob),c=document.createElement('canvas');
   c.width=bitmap.width;c.height=bitmap.height;const g=c.getContext('2d');g.drawImage(bitmap,0,0);
   const px=(fx,fy)=>[...g.getImageData(Math.min(c.width-1,Math.floor(fx*c.width)),Math.min(c.height-1,Math.floor(fy*c.height)),1,1).data];
   return {type:blob.type,count:window.__copied.length,width:c.width,height:c.height,corner:px(.01,.01),center:px(.5,.5),upper:px(.5,.25),lower:px(.5,.75)};
  });
  const copy=async(selector='#copySignImage')=>{const before=await page.evaluate(()=>window.__copied.length);await page.locator(selector).click();await page.waitForFunction(n=>window.__copied.length>n,before);};

  // The sign being chosen (nothing placed yet): a STOP sign, transparent outside the octagon.
  await choose('R1-1');
  await copy();
  let image=await copied();
  assert.equal(image.type,'image/png');
  assert.equal(image.width,image.height,'square sign stays square');
  assert(image.width>=400,'useful resolution');
  assert.equal(image.corner[3],0,'transparent outside the sign');
  assert(image.center[3]===255,'opaque face');
  assert.match(await page.locator('#signStatus').textContent(),/Copied the sign as a transparent PNG/);

  // A placed, rotated assembly copies upright with every panel.
  await choose('W1-1');await page.locator('#addSign').click();await page.mouse.click(850,740);await page.mouse.click(980,430);
  await choose('W13-1P',true);
  await page.evaluate(()=>{const s=StripeMaker.sheets.selected.signs[0];s.rotation=40;StripeMaker.signs.updateDrawing?.(StripeMaker.sheets.selected);});
  assert(await page.locator('#copyAssemblyImage').isVisible());
  await copy('#copyAssemblyImage');
  image=await copied();
  assert(image.height>image.width*1.3,`assembly is taller than wide and upright: ${image.width}x${image.height}`);
  assert.equal(image.upper[3],255,'upper panel opaque');assert.equal(image.lower[3],255,'lower panel opaque');
  assert.equal(image.corner[3],0,'diamond corners are transparent');
  assert.match(await page.locator('#assemblyStatus').textContent(),/sign assembly/);
  await page.locator('#closeAssemblyEditor').click();
  await copy();
  const again=await copied();assert.deepEqual([again.width,again.height],[image.width,image.height],'Signs panel copies the same assembly');

  // A pasted image part keeps its own transparency; text callouts copy too.
  await page.evaluate(()=>{
   const c=document.createElement('canvas');c.width=40;c.height=20;const g=c.getContext('2d');g.fillStyle='#ff0000';g.fillRect(0,0,20,20);
   const s=StripeMaker.sheets.selected.signs[0];s.panels.push({image:{src:c.toDataURL('image/png'),width:40,height:20,name:'half.png'},row:2,column:0});
  });
  await copy();
  image=await copied();
  assert(image.height>again.height,'image panel adds a row');
  await page.evaluate(()=>{const s=StripeMaker.sheets.selected.signs;s.push({id:'text-1',text:'HELLO',x:400,y:400,postX:300,postY:300,width:120,size:100});StripeMaker.signs.focus('text-1');});
  await copy();
  image=await copied();
  assert(image.width>image.height,'text callout is wide');assert.equal(image.center[3],255,'text has its white background');

  // Clipboard refused: the PNG downloads instead.
  await page.evaluate(()=>{window.__refuse=true;});
  const download=page.waitForEvent('download');
  await page.locator('#copySignImage').click();
  const file=await download;
  assert.equal(file.suggestedFilename(),'Text.png');
  const bytes=await fs.readFile(await file.path());
  assert.deepEqual([...bytes.subarray(1,4)],[...Buffer.from('PNG')],'downloaded file is a PNG');
  assert.match(await page.locator('#signStatus').textContent(),/downloaded instead/);
  assert(await page.locator('#copySignImage').isEnabled(),'button re-enables after copying');

  assert.deepEqual(errors,[]);
  console.log('PASS sign Copy as PNG: chosen sign, upright rotated assembly from both panels, transparency, image panels, text, download fallback.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
