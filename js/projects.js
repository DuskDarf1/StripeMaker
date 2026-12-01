/* Open-project workspace (toolbar › Projects). SignalMaker's Heads-list rows,
   fieldRow/headActions controls and browser storage conventions (GPL-3.0).
   Portable JSON stays version 1; workspace names, sheet counts and separate
   databases are local application metadata only. */
(() => {
  const app=window.StripeMaker??={},DEFAULT={active:'default',items:[{id:'default',name:'Project 1',open:true}]};
  const databaseFor=id=>id==='default'?'StripeMaker':`StripeMaker-project-${id}`;
  const database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('StripeMaker',1);
    request.onupgradeneeded=()=>{for(const name of ['files','sheets','meta'])request.result.createObjectStore(name);};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  async function storage(mode,value){
    const db=await database;
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('meta',mode),store=tx.objectStore('meta');
      const request=value?store.put(value,'projects'):store.get('projects');
      tx.oncomplete=()=>resolve(request.result);tx.onerror=tx.onabort=()=>reject(tx.error??Error('Project storage unavailable.'));
    });
  }
  // Deleting a project removes its separate database. The first project lives in
  // the original database beside the project list, so its stores are emptied.
  async function eraseData(id){
    if(id==='default'){
      const db=await database;
      return new Promise((resolve,reject)=>{
        const tx=db.transaction(['files','sheets','meta'],'readwrite');
        tx.objectStore('files').clear();tx.objectStore('sheets').clear();tx.objectStore('meta').delete('app');
        tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(tx.error??Error('Project storage unavailable.'));
      });
    }
    return new Promise((resolve,reject)=>{
      const request=indexedDB.deleteDatabase(databaseFor(id));
      request.onsuccess=()=>resolve();request.onerror=()=>reject(request.error??Error('Could not delete the project.'));
      request.onblocked=()=>reject(Error('This project is open in another StripeMaker window. Close it there and try again.'));
    });
  }
  let registry=structuredClone(DEFAULT),startupError=null,busy=false;
  const ready=storage('readonly').then(saved=>{
    if(saved?.items?.length&&saved.items.every(p=>typeof p.id==='string'&&/^[\w-]+$/.test(p.id)&&typeof p.name==='string')){
      registry=saved;
      if(!registry.items.some(p=>p.id===registry.active&&p.open))registry.active=registry.items.find(p=>p.open)?.id??registry.items[0].id;
      registry.items.find(p=>p.id===registry.active).open=true;
    }
    return databaseFor(registry.active);
  }).catch(error=>{startupError=error;return 'StripeMaker';});
  // Available before sheets.js starts restoring the active database.
  app.projectWorkspace={ready,databaseFor};
  document.addEventListener('DOMContentLoaded',()=>{
    const get=id=>document.getElementById(id),status=get('projectStatus');
    const active=()=>registry.items.find(p=>p.id===registry.active);
    const notify=()=>{syncCount();render();document.dispatchEvent(new CustomEvent('projectchange'));};
    const plural=(n,word)=>`${n} ${word}${n===1?'':'s'}`;
    const countText=p=>Number.isInteger(p.sheets)?plural(p.sheets,'sheet'):'';

    function row(p,current){
      const item=document.createElement('li'),button=document.createElement('button');
      button.type='button';button.className='headListButton';button.dataset.projectId=p.id;
      button.innerHTML='<span class="sheetName"></span><span class="sheetScale"></span>';
      button.querySelector('.sheetName').textContent=p.name;
      button.querySelector('.sheetScale').textContent=current?(countText(p)?`${countText(p)} · Open now`:'Open now'):countText(p);
      button.classList.toggle('active',current);
      if(current)button.setAttribute('aria-current','true');
      button.title=current?`${p.name} is the current project`:p.open?`Switch to ${p.name}`:`Reopen ${p.name}`;
      button.disabled=busy;item.append(button);
      if(!p.open){
        const remove=document.createElement('button');
        remove.type='button';remove.className='projectDelete';remove.dataset.deleteProject=p.id;
        remove.setAttribute('aria-label',`Delete ${p.name}`);remove.title=`Delete ${p.name}`;remove.disabled=busy;
        remove.innerHTML='<span class="material-symbols-outlined" aria-hidden="true">delete</span>';
        item.append(remove);
      }
      return item;
    }
    function render(){
      const focused=document.activeElement,focusKey=focused?.dataset?.projectId??focused?.dataset?.deleteProject,focusDelete=Boolean(focused?.dataset?.deleteProject);
      const open=registry.items.filter(p=>p.open),closed=registry.items.filter(p=>!p.open);
      get('projectList').replaceChildren(...open.map(p=>row(p,p.id===registry.active)));
      get('closedProjectList').replaceChildren(...closed.map(p=>row(p,false)));
      get('closedProjects').hidden=!closed.length;
      if(focusKey)(focusDelete?get('closedProjectList').querySelector(`[data-delete-project="${focusKey}"]`):document.querySelector(`#projectsMenu [data-project-id="${focusKey}"]`))?.focus();
      get('projectsMenu').inert=busy;get('sheetsMenu').inert=busy;
      if(document.activeElement!==get('projectName'))get('projectName').value=active()?.name??'';
      for(const id of ['newProject','openProject','duplicateProject','projectExport','projectName','importProject','uploadSheet','blankSheet'])get(id).disabled=busy;
      const last=open.length<2;
      get('closeProject').disabled=busy||last;
      get('closeProject').title=last?'Keep at least one project open. Open or create another project first.':`Close ${active()?.name??'this project'}. It stays under Closed projects.`;
      const hint=get('sheetsProject');hint.textContent=active()?.name??'';hint.title=`Sheets in ${active()?.name??'this project'}`;
    }
    // Sheet counts are shown for every project, so remember the current one's.
    let countWrite=Promise.resolve();
    function syncCount(){
      const p=active();if(!p||busy||!app.sheets?.ready)return;
      const count=app.sheets.all.length;if(p.sheets===count)return;
      p.sheets=count;const snapshot=structuredClone(registry);
      countWrite=countWrite.then(()=>storage('readwrite',snapshot)).catch(()=>{});
      if(!get('projectsMenu').hidden)render();
    }
    async function run(work,message='Saving and opening project…'){
      if(busy)throw Error('A project is already opening.');
      if(!app.sheets.ready)throw Error('Sheets are still loading. Try again in a moment.');
      busy=true;render();status.textContent=message;
      try {const result=await work();status.textContent='';return result;}
      catch(error){status.textContent=`Could not change project: ${error.message}`;throw error;}
      finally{busy=false;notify();}
    }
    async function activate(id){
      const target=registry.items.find(p=>p.id===id);if(!target)throw Error('Project not found.');
      const previous=registry.active,next=structuredClone(registry);next.active=id;next.items.find(p=>p.id===id).open=true;
      await app.sheets.activateProject(databaseFor(id));
      try{await storage('readwrite',next);registry=next;}
      catch(error){await app.sheets.activateProject(databaseFor(previous),{discardCurrent:true});throw error;}
    }
    function uniqueName(base){
      const names=new Set(registry.items.map(p=>p.name));if(!names.has(base))return base;
      for(let n=2;;n++)if(!names.has(`${base} ${n}`))return `${base} ${n}`;
    }
    async function create(name,project,options){
      const id=crypto.randomUUID(),previous=registry.active;
      const item={id,name:String(name||uniqueName(`Project ${registry.items.length+1}`)).trim().slice(0,80)||'Untitled project',open:true};
      await app.sheets.activateProject(databaseFor(id));
      try{
        if(project)await app.projectJSON.load(project,options);
        await app.sheets.flush();
        item.sheets=app.sheets.all.length;
        const next={active:id,items:[...registry.items,item]};await storage('readwrite',next);registry=next;
      }catch(error){await app.sheets.activateProject(databaseFor(previous),{discardCurrent:true});throw error;}
      return id;
    }
    const api=app.projects={
      get active(){return {...active()};},get all(){return structuredClone(registry.items);},get busy(){return busy;},
      switch:id=>run(()=>activate(id)),
      create:name=>run(()=>create(name)),
      openJSON:(project,name,options={})=>{app.projectJSON.validate(project);return run(()=>create(name,project,options));},
      // A copy through the portable JSON path, so it is exactly what an export would reopen.
      duplicate:async()=>{
        const source=active(),name=uniqueName(`${source.name} copy`.slice(0,80));
        if(!app.sheets.all.length)return run(()=>create(name),'Creating project…');
        const project=await app.projectJSON.snapshot('all');
        return run(()=>create(name,project,{}),'Copying project…');
      },
      rename:name=>run(async()=>{name=String(name).trim().slice(0,80);if(!name)throw Error('Enter a project name.');const next=structuredClone(registry);next.items.find(p=>p.id===next.active).name=name;await storage('readwrite',next);registry=next;},'Saving…'),
      close:()=>run(async()=>{
        const closing=registry.active,other=registry.items.find(p=>p.open&&p.id!==closing);
        if(!other)throw Error('Keep at least one project open.');
        await activate(other.id);const next=structuredClone(registry);next.items.find(p=>p.id===closing).open=false;await storage('readwrite',next);registry=next;
      },'Closing project…'),
      // Only closed projects can be deleted; the current one must be closed first.
      remove:id=>run(async()=>{
        const target=registry.items.find(p=>p.id===id);if(!target)throw Error('Project not found.');
        if(target.open)throw Error('Close the project before deleting it.');
        await app.sheets.forgetProject(databaseFor(id));
        await eraseData(id);
        const next=structuredClone(registry);next.items=next.items.filter(p=>p.id!==id);await storage('readwrite',next);registry=next;
      },'Deleting project…'),
      // Each JSON file opens as its own project, in order; stops at the first failure.
      async openFiles(files){
        for(const file of files){
          try{await api.openJSON(JSON.parse(await file.text()),file.name.replace(/\.json$/i,''),{applySettings:get('projectImportSettings').checked});}
          catch(error){status.textContent=`Could not open ${file.name}: ${error.message}`;app.report?.(`Could not open ${file.name}.`);return false;}
        }
        if(files.length)app.report?.(files.length===1?`Opened ${active().name}.`:`Opened ${files.length} projects.`);
        return true;
      },
    };
    const handle=action=>Promise.resolve().then(action).catch(error=>{status.textContent=error.message;});
    const listClick=event=>{
      const remove=event.target.closest('[data-delete-project]');
      if(remove){
        const p=registry.items.find(item=>item.id===remove.dataset.deleteProject);if(!p)return;
        const sheets=Number.isInteger(p.sheets)?` and its ${plural(p.sheets,'sheet')}`:'';
        if(!window.confirm(`Delete “${p.name}”${sheets} from this browser? This can't be undone. Export it first if you might want it later.`))return;
        handle(async()=>{await api.remove(p.id);app.report?.(`Deleted ${p.name}.`);});
        return;
      }
      const button=event.target.closest('[data-project-id]');
      if(!button||button.dataset.projectId===registry.active)return;
      handle(async()=>{await api.switch(button.dataset.projectId);app.report?.(`Opened ${active().name}.`);});
    };
    get('projectList').addEventListener('click',listClick);
    get('closedProjectList').addEventListener('click',listClick);
    get('newProject').onclick=()=>handle(async()=>{await api.create();app.report?.(`Created ${active().name}. Type a name for it.`);
      // Opening a project closes menus; bring Projects back with the name ready to type.
      app.showEditor?.('projectsMenu');get('projectName').focus();get('projectName').select();});
    get('duplicateProject').onclick=()=>handle(async()=>{await api.duplicate();app.report?.(`Created ${active().name}.`);});
    get('closeProject').onclick=()=>handle(async()=>{const name=active().name;await api.close();app.report?.(`Closed ${name}. Reopen it from Projects.`);});
    get('projectName').addEventListener('change',e=>handle(()=>api.rename(e.target.value)));
    get('projectName').addEventListener('keydown',e=>{if(e.key==='Enter')e.target.blur();});
    get('openProject').onclick=()=>get('openProjectFile').click();
    get('openProjectFile').addEventListener('change',e=>{const files=[...e.target.files];e.target.value='';api.openFiles(files);});
    document.addEventListener('sheetlistchange',syncCount);
    document.addEventListener('sheetsinitialized',()=>app.sheets.initialized.then(()=>{notify();if(startupError)status.textContent=`Project list unavailable: ${startupError.message}`;}),{once:true});
  });
})();
