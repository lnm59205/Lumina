const {spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),http=require('node:http');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const dir=path.resolve("LuminaExtension");
const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'lumina-test-'));
const chrome=process.env.TEST_CHROME || "chrome.exe";
const child=spawn(chrome,['--headless=new','--mute-audio','--autoplay-policy=user-gesture-required','--disable-background-networking','--no-first-run','--disable-default-apps','--no-default-browser-check','--user-data-dir='+profile,'--remote-debugging-port=0','--load-extension='+dir,'--disable-extensions-except='+dir,'about:blank'],{windowsHide:true});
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
 await bg("chrome.storage.local.set({ytSubEnabled:true,allowFallback:false})");
 await bg(`globalThis.fetch=async (url,opts)=>({ok:true,json:async()=>new URLSearchParams(opts.body).getAll('q').map(t=>['LMTEST-'+t,'en'])})`);
 const {targetId}=await call('Target.createTarget',{url:'https://www.youtube.com/watch?v=jNQXAC9IVRw'});
 const page=await attach(targetId);
 await sleep(8500);
 console.log(await page(`({title:document.title,player:!!document.querySelector('#movie_player'),cc:!!document.querySelector('.ytp-caption-window-container'),error:document.querySelector('.ytp-error-content-wrap')?.innerText.slice(0,90),overlay:!!document.querySelector('#__lumina_yt_sub')})`));
 if(await page("!!document.querySelector('.ytp-caption-window-container')")){
 await page(`window.sample=document.createElement('span');sample.className='ytp-caption-segment';sample.textContent='Sample subtitle';document.querySelector('.ytp-caption-window-container').append(sample);void 0`);
 await sleep(600);check(await page("document.querySelector('#__lumina_yt_sub')?.textContent.includes('LMTEST-')"),'test subtitle in YouTube player');
 await page("sample.remove()");await sleep(350);check(await page("!document.querySelector('#__lumina_yt_sub')?.classList.contains('is-visible')"),'hide after caption ends');
 }
}
const timeout=setTimeout(()=>{console.error('timeout');child.kill();bridge?.kill();process.exit(1)},150000);
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 clearTimeout(timeout);bridge?.kill();if(ws?.readyState===1){ws.send(JSON.stringify({id:++id,method:'Browser.close'}));await Promise.race([new Promise(resolve=>child.once("exit",resolve)),sleep(3500)]);ws.close()}if(child.exitCode===null)child.kill();await sleep(1200);
 if(path.dirname(profile)===path.resolve(require('node:os').tmpdir())&&path.basename(profile).startsWith('lumina-test-'))await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:300});
});
