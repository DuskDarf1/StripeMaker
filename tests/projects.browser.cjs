/* Isolated browser: project switching never changes the portable JSON envelope. */
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const playwright=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const webkit=process.env.BROWSER==='webkit';
(async()=>{
 const executablePath=webkit?process.env.WEBKIT_PATH:process.env.CHROME_PATH;
 const browser=await playwright[webkit?'webkit':'chromium'].launch({headless:true,...(executablePath?{executablePath}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:1100}}),errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await page.waitForFunction(()=>StripeMaker.sheets.ready&&document.querySelectorAll('#projectList li').length);
  await page.locator('#blankSheet').evaluate(b=>b.click());await page.waitForFunction(()=>StripeMaker.sheets.all.length===1);
  const original=await page.evaluate(async()=>{
    const A=StripeMaker,s=A.sheets.selected;s.name='Original sheet';s.autoTapers=true;A.history.record();A.sheets.save(s);
    await A.projects.rename('First project');return {project:A.projects.active.id,sheet:s.id,json:await A.projectJSON.snapshot()};
  });
  const second=await page.evaluate(()=>StripeMaker.projects.create('Second project'));
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),0);
  assert(await page.locator('#undoButton').isDisabled());
  await page.locator('#blankSheet').evaluate(b=>b.click());await page.waitForFunction(()=>StripeMaker.sheets.all.length===1);
  await page.evaluate(()=>{const A=StripeMaker,s=A.sheets.selected;s.name='Second sheet';s.autoTapers=true;A.history.record();A.sheets.save(s);});
  await page.evaluate(id=>StripeMaker.projects.switch(id),original.project);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.name),'Original sheet');
  await page.locator('#undoButton').click();assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.autoTapers),false);
  await page.locator('#redoButton').click();assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.autoTapers),true);
  await page.evaluate(id=>StripeMaker.projects.switch(id),second);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.autoTapers),true);
  const exported=await page.evaluate(()=>StripeMaker.projectJSON.snapshot());
  assert.equal(exported.version,1);assert.equal(exported.format,'StripeMakerProject');assert.equal(exported.sheets.length,1);
  assert.equal(exported.sheets[0].data.name,'Second sheet');assert(!('projects' in exported));
  const third=await page.evaluate(p=>StripeMaker.projects.openJSON(p,'Imported project'),original.json);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),1);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.name),'Original sheet');
  await page.evaluate(p=>StripeMaker.projectJSON.load(p),original.json);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),2,'legacy import still appends to current project');
  const bad=structuredClone(original.json);bad.sheets[0].file.base64='AAAA';
  await page.evaluate(async p=>{try{await StripeMaker.projects.openJSON(p,'Bad project');throw Error('unexpected success');}catch(e){if(e.message==='unexpected success')throw e;}},bad);
  assert.equal(await page.evaluate(()=>StripeMaker.projects.active.id),third,'failed open restores previous project');
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),2);
  // Incoming storage failure must not strand the user in an empty new project.
  await page.evaluate(async project=>{
    const put=IDBObjectStore.prototype.put;let injected=false;
    IDBObjectStore.prototype.put=function(...args){if(this.name==='files'&&!injected){injected=true;throw new DOMException('Test storage failure','QuotaExceededError');}return put.apply(this,args);};
    try{await StripeMaker.projects.openJSON(project,'Failed storage');throw Error('unexpected success');}
    catch(error){if(error.message==='unexpected success')throw error;}
    finally{IDBObjectStore.prototype.put=put;}
    if(!injected)throw Error('storage fault not exercised');
  },original.json);
  assert.equal(await page.evaluate(()=>StripeMaker.projects.active.id),third);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),2);
  await page.evaluate(()=>StripeMaker.projects.close());
  assert.equal(await page.evaluate(id=>StripeMaker.projects.all.find(p=>p.id===id).open,third),false);
  await page.evaluate(id=>StripeMaker.projects.switch(id),third);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),2,'closed project reopens intact');
  await page.evaluate(()=>StripeMaker.sheets.flush());await page.reload();
  await page.waitForFunction(()=>StripeMaker.sheets.ready&&document.querySelectorAll('#projectList li').length===3);
  assert.equal(await page.evaluate(()=>StripeMaker.projects.active.id),third);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),2);
  assert(await page.locator('#undoButton').isDisabled(),'undo is session-only');
  await page.evaluate(id=>StripeMaker.projects.switch(id),second);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.name),'Second sheet');
  // Projects tab: rows show names and sheet counts; Sheets shows the current project.
  await page.locator('[data-editor="projectsMenu"]').click();await page.screenshot({path:'/tmp/stripemaker-projects.png'});
  assert.match(await page.locator('#projectList [aria-current="true"]').textContent(),/Second project.*1 sheet.*Open now/);
  assert.match(await page.locator(`#projectList [data-project-id="${original.project}"]`).textContent(),/First project.*1 sheet/);
  await page.locator('[data-editor="sheetsMenu"]').click();
  assert.equal(await page.locator('#sheetsProject').textContent(),'Second project');
  assert(await page.locator('#projectsMenu').isHidden(),'Projects and Sheets are separate popovers');
  await page.setViewportSize({width:390,height:844});
  await page.locator('[data-editor="projectsMenu"]').click();
  await page.locator(`#projectList [data-project-id="${original.project}"]`).click();
  await page.waitForFunction(id=>!StripeMaker.projects.busy&&StripeMaker.projects.active.id===id,original.project);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.name),'Original sheet');
  await page.locator('[data-editor="projectsMenu"]').click();
  assert(await page.locator('#projectsMenu').evaluate(menu=>menu.scrollWidth<=menu.clientWidth+1),'project controls fit narrow menu');
  await page.screenshot({path:'/tmp/stripemaker-projects-narrow.png'});
  // Duplicate copies the current project's sheets into a new open project.
  await page.locator('#duplicateProject').click();
  await page.waitForFunction(()=>!StripeMaker.projects.busy&&StripeMaker.projects.all.length===4);
  assert.equal(await page.evaluate(()=>StripeMaker.projects.active.name),'First project copy');
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.name),'Original sheet');
  // Close keeps it under Closed projects; Delete (confirmed) removes it and its data.
  await page.locator('[data-editor="projectsMenu"]').click();
  const copy=await page.evaluate(()=>StripeMaker.projects.active.id);
  await page.locator('#closeProject').click();
  await page.waitForFunction(id=>!StripeMaker.projects.busy&&StripeMaker.projects.active.id!==id,copy);
  await page.locator('[data-editor="projectsMenu"]').click();
  assert(await page.locator('#closedProjects').isVisible());
  page.once('dialog',dialog=>dialog.dismiss());
  await page.locator(`[data-delete-project="${copy}"]`).click();
  assert(await page.evaluate(id=>StripeMaker.projects.all.some(p=>p.id===id),copy),'dismissed delete keeps the project');
  page.once('dialog',dialog=>{assert.match(dialog.message(),/First project copy.*1 sheet/);dialog.accept();});
  await page.locator(`[data-delete-project="${copy}"]`).click();
  await page.waitForFunction(id=>!StripeMaker.projects.busy&&!StripeMaker.projects.all.some(p=>p.id===id),copy);
  assert.equal(await page.evaluate(id=>new Promise(resolve=>{const r=indexedDB.open(`StripeMaker-project-${id}`);r.onupgradeneeded=()=>resolve('empty');r.onsuccess=()=>{const db=r.result,v=db.objectStoreNames.length;db.close();resolve(v?'kept':'empty');};}),copy),'empty');
  // Removing a sheet asks first.
  await page.locator('[data-editor="sheetsMenu"]').click();
  page.once('dialog',dialog=>dialog.dismiss());await page.locator('#removeSheet').click();
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),1,'dismissed remove keeps the sheet');
  await page.locator('[data-editor="projectsMenu"]').click();
  await page.locator('#newProject').click();
  await page.waitForFunction(()=>!StripeMaker.projects.busy&&StripeMaker.projects.all.length===4);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),0,'New Project button creates an empty set');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'projectName','new project name is ready to type');
  await page.locator('[data-editor="sheetsMenu"]').click();
  assert(await page.locator('#sheetsEmpty').isVisible());assert(await page.locator('#selectedSheetFields').isHidden());
  // Dropping an image on the drawing area adds a sheet.
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=','base64');
  await page.evaluate(bytes=>{const t=new DataTransfer();t.items.add(new File([new Uint8Array(bytes)],'Dropped.png',{type:'image/png'}));
    const w=document.getElementById('workspace');for(const type of ['dragenter','dragover','drop'])w.dispatchEvent(new DragEvent(type,{dataTransfer:t,bubbles:true,cancelable:true}));},[...png]);
  await page.waitForFunction(()=>StripeMaker.sheets.all.length===1);
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.selected.name),'Dropped');
  assert(!(await page.locator('#workspace').evaluate(w=>w.classList.contains('fileDropTarget'))));
  await page.locator('#openProjectFile').setInputFiles(['One','Two'].map(name=>({name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(original.json))})));
  await page.waitForFunction(()=>!StripeMaker.projects.busy&&StripeMaker.projects.all.length===6);
  assert.equal(await page.evaluate(()=>StripeMaker.projects.active.name),'Two');
  assert.equal(await page.evaluate(()=>StripeMaker.sheets.all.length),1,'each opened JSON gets its own sheets');

  assert.deepEqual(errors,[]);console.log('Projects: isolated sheets/history, JSON compatibility, failed open, close/reopen, reload, Projects tab, duplicate, delete, remove confirm and file drop passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
