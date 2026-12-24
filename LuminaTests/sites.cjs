const {spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),http=require('node:http');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const dir=path.resolve("LuminaExtension");
const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'lumina-test-'));
const chrome=process.env.TEST_CHROME || "chrome.exe";
const child=spawn(chrome,['--headless=new','--disable-background-networking','--no-first-run','--disable-default-apps','--no-default-browser-check','--user-data-dir='+profile,'--remote-debugging-port=0','--load-extension='+dir,'--disable-extensions-except='+dir,'about:blank'],{windowsHide:true});
let log='';child.stderr.on('data',x=>log+=x);
let ws,bridge;
const waiting=new Map();let id=0;
function call(method,params={},sessionId){
return new Promise((resolve,reject)=>{waiting.set(++id,{resolve,reject});ws.send(JSON.stringify({id,method,params,sessionId}))});
}
async function attach(targetId){
 const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
 return async expression=>{
  const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true},sessionId);
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
  return r.result.value;
 };
}
function check(ok,label){if(!ok)throw Error(label);console.log('PASS',label)}
async function wait(fn){for(let i=0;i<100;i++){const a=await fn();if(a)return a;await sleep(100)}throw Error('timeout '+fn+' '+log.slice(-500))}
async function run(){
 const url=await wait(()=>log.match(/DevTools listening on (ws:\/\/\S+)/)?.[1]);
 ws=new WebSocket(url);await new Promise(r=>ws.onopen=r);
 ws.onmessage=e=>{const m=JSON.parse(e.data),p=waiting.get(m.id);if(p){waiting.delete(m.id);if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result)}};
 const bg=await wait(async()=>{
 for(const t of (await call('Target.getTargets')).targetInfos.filter(t=>t.type==='service_worker'&&t.url.endsWith('background.js'))){
 const evaluate=await attach(t.targetId);if(await evaluate("globalThis.chrome?.runtime?.getManifest()?.name")==="Lumina Translate Live")return evaluate;
 }
 });
 check(await bg("chrome.runtime.getManifest().version")==='2.2.0','MV3 installed');
 const sites=['https://www.facebook.com/','https://chat.zalo.me/','https://discord.com/app','https://www.youtube.com/','https://www.youtube.com/results?search_query=learn+english','https://chatgpt.com/','https://discord.com/','https://zalo.me/'];
 await bg("chrome.storage.local.set({ytSubEnabled:false,allowFallback:false})");
 await bg(`globalThis.realFetch=fetch; globalThis.fetch=async(url,opts)=>{
 const phrases=new URLSearchParams(opts.body).getAll('q');
 const allowed=['Welcome back!','Skip navigation','Sign in','Log in','Đăng nhập qua mã QR','Trang chủ','Log In','Try searching to get started','Start watching videos to help us build a feed of videos you’ll love.'];
 const selected=phrases.filter(x=>allowed.includes(x));
 let actual=[];
 if(selected.length)try{
 const b=new URLSearchParams();for(const t of selected)b.append('q',t);
 actual=await (await realFetch(url,{...opts,body:b.toString()})).json();
 }catch{}
 return {ok:true,json:async()=>phrases.map(t=>[selected.includes(t)&&actual[selected.indexOf(t)]?.[0]?'LMTEST-REAL-'+actual[selected.indexOf(t)][0]:t.split(' [[L]] ').map(p=>'LMTEST-'+p).join(' [[L]] '),'en'])}
 }`);
 for(const address of sites){
 const {targetId}=await call('Target.createTarget',{url:address});
 try {
 const page=await attach(targetId);
 await sleep(address.includes("chat")?15500:6200);
 await bg("chrome.storage.local.set({tgtLang:'"+(address.includes("zalo")?"en":"vi")+"'})");await sleep(350);
 const status=await page(`({host:location.hostname,title:document.title.slice(0,60),live:!!document.querySelector('#__lumina_float_btn'),text:document.body?.innerText.slice(0,90),length:document.body?.innerText.length,editors:document.querySelectorAll('[contenteditable=true]').length})`);
 console.log(address,status);
 if(!status.live||!status.length||/just a moment|checking your browser/i.test(status.title))continue;
 const send=type=>bg(`chrome.tabs.query({active:true,lastFocusedWindow:true}).then(t=>chrome.tabs.sendMessage(t[0].id,{type:'${type}'},{frameId:0}))`);
 const count=()=>page("[(document.body.innerText.match(/LMTEST-/g)||[]).length,document.querySelectorAll('.lumina-bi-tr').length,document.querySelectorAll('[contenteditable=true] .lumina-bi-tr').length]");
 await send('START_LIVE');await sleep(2300);
 const replace=await count();
 await page('window.scrollBy(0,600)');await sleep(800);
 const scroll=await count();
 console.log("Translated public labels",await page(`document.body.innerText.split("\\n").filter(t=>t.includes("LMTEST-")).slice(0,5).map(t=>t.slice(0,62))`));
 await bg("chrome.storage.local.set({displayMode:'bilingual'})");await sleep(2100);
 const dual=await count();
 await send('STOP_LIVE');await sleep(350);
 const restore=await count();
 console.log({replace,scroll,dual,restore});
 if(restore[0]||restore[1]||dual[2]) process.exitCode=1;
 if(!dual[1]||!replace[0])console.log(await page(`Array.from(document.querySelectorAll('body *')).filter(e=>e.getBoundingClientRect().height&&Array.from(e.childNodes).some(n=>n.nodeType===3&&n.data.trim().length>3)).slice(0,9).map(e=>[e.tagName,e.getAttribute('role'),e.parentElement.tagName,e.closest('[translate=no],.notranslate')?.tagName])`));
 }catch(e){console.log(address,e.message.slice(0,180));process.exitCode=1}
 finally{await call('Target.closeTarget',{targetId});await bg("chrome.storage.local.set({displayMode:'replace'})")}
 }
}
const timeout=setTimeout(()=>{console.error('timeout');child.kill();bridge?.kill();process.exit(1)},150000);
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 clearTimeout(timeout);bridge?.kill();if(ws?.readyState===1){ws.send(JSON.stringify({id:++id,method:'Browser.close'}));await Promise.race([new Promise(resolve=>child.once("exit",resolve)),sleep(3500)]);ws.close()}if(child.exitCode===null)child.kill();await sleep(1200);
 if(path.dirname(profile)===path.resolve(require('node:os').tmpdir())&&path.basename(profile).startsWith('lumina-test-'))await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:300});
});
