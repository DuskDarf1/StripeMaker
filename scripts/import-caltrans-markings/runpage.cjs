// node runpage.cjs <page.html> <out.json>: loads the page in headless Chrome and saves window.result (a promise).
const {spawn}=require('child_process'),fs=require('fs'),path=require('path');
const BIN=process.env.HOME+'/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const dir=path.join(__dirname,'prof-'+Date.now());fs.mkdirSync(dir);
const chrome=spawn(BIN,['--remote-debugging-port=0','--user-data-dir='+dir,'--allow-file-access-from-files','about:blank'],{stdio:['ignore','ignore','pipe']});
let buf='';chrome.stderr.on('data',async d=>{buf+=d;const m=/ws:\/\/[^\s]+/.exec(buf);if(!m||chrome.started)return;chrome.started=1;
 try{const port=new URL(m[0]).port,list=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws=new WebSocket(list.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
  let id=0;const pend=new Map();ws.onmessage=e=>{const x=JSON.parse(e.data);if(x.id&&pend.has(x.id)){pend.get(x.id)(x);pend.delete(x.id);}};
  const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
  await send('Page.navigate',{url:'file://'+path.resolve(process.argv[2])});await new Promise(r=>setTimeout(r,800));
  const r=await send('Runtime.evaluate',{expression:'window.result',awaitPromise:true,returnByValue:true});
  if(r.result.exceptionDetails)throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0,600));
  fs.writeFileSync(process.argv[3],JSON.stringify(r.result.result.value));console.log('ok');
 }catch(e){console.error(e);}finally{chrome.kill();setTimeout(()=>{try{fs.rmSync(dir,{recursive:true,force:true});}catch{}},500);}});
