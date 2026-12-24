const {spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),http=require('node:http');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const dir=path.resolve("LuminaExtension");
const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'lumina-test-'));
const chrome=process.env.TEST_CHROME || "chrome.exe";
const child=spawn(chrome,['--headless=new','--disable-background-networking','--no-first-run','--disable-default-apps','--no-default-browser-check','--user-data-dir='+profile,'--remote-debugging-port=0','--load-extension='+dir,'--disable-extensions-except='+dir,'about:blank'],{windowsHide:true});
let log='';child.stderr.on('data',x=>log+=x);
const server=http.createServer((req,res)=>{
res.setHeader('Content-Type','text/html;charset=utf-8');
res.end(`<!doctype html><html lang="en"><body>
<p id="main">Hello <a href="#ok" id="link">World</a></p>
<p id="br"><span>First<br>Last</span></p>
<p id="stream">Before</p><p id="safe">Run <code>hello()</code> <span translate="no">Never</span></p>
<p>สวัสดี</p><p>مرحبا</p><p>नमस्ते</p><p>São Paulo</p><p>Não quero café</p>
<div id="shadow"></div><textarea id="field"></textarea>
<script>window.clicks=0;window.ref=document.querySelector('a');ref.addEventListener('click',e=>{e.preventDefault();clicks++});document.querySelector('#shadow').attachShadow({mode:'open'}).innerHTML='<p>Shadow</p>'</script></body></html>`);
});
server.listen(0,'127.0.0.1');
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
 const base='http://127.0.0.1:'+server.address().port;
 const page=await attach((await call('Target.createTarget',{url:base})).targetId);
 await wait(()=>page("!!document.querySelector('#__lumina_float_btn')"));
 const send=type=>bg(`chrome.tabs.query({url:'http://127.0.0.1/*'}).then(t=>chrome.tabs.sendMessage(t[0].id,{type:'${type}'}))`);
 const cfg=async obj=>{await bg('chrome.storage.local.set('+JSON.stringify(obj)+')');await sleep(200)};
 await bg(`globalThis.nativeFetch=fetch;globalThis.calls=0;globalThis.delay=30;globalThis.off=false;
 globalThis.fetch=async (url,opts)=>{calls++;await new Promise(r=>setTimeout(r,delay));if(off)throw Error('offline');
 const lang=new URL(url).searchParams.get('tl');const texts=new URLSearchParams(opts.body).getAll('q');
 return {ok:true,json:async()=>texts.map(t=>[t.split(' [[L]] ').map(x=>lang+'-'+x).join(' [[L]] '),'en'])}}`);
 await page("document.body.insertAdjacentHTML('beforeend','<p id=markers>Read <b>more</b></p>')");
 await bg("globalThis.mock=fetch;fetch=async (...a)=>{const r=await mock(...a);const j=await r.json();return {ok:true,json:async()=>j.map(([x])=>[x.includes('[[L]]')?'corrupted [[L]]':x,'en'])}}");
 await send('START_LIVE');await sleep(650);
 check(await page("markers.innerText==='vi-Read vi-more'"),'fallback on misplaced markers');
 const body=()=>page("document.body.innerText");
 console.log(await body());
 check(await page("ref===document.querySelector('a')&&ref.textContent==='vi-World'&&(ref.click(),clicks===1)"),'preserve listeners');
 check(await page("br.innerText==='vi-First\\nvi-Last'&&safe.innerText==='vi-Run hello() Never'"),'nested line breaks, code and translate=no');
 check(await page("shadow.shadowRoot.textContent.includes('vi-Shadow')"),'shadow DOM');
 check(await page(`['สวัสดี','مرحبا','नमस्ते','São Paulo','Não quero café'].every(t=>document.body.innerText.includes('vi-'+t))`),'unicode');
 await page("ref.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))");
 check(await page("[...document.querySelectorAll('[data-lumina-ui]')].some(t=>t.textContent==='World')"),'original on hover');
 await page("stream.firstChild.data='Updated';stream.firstChild.data='Latest'");await sleep(700);
 check(await page("stream.textContent==='vi-Latest'"),'stream updates');
 await page("stream.firstChild.appendData(' later')");await sleep(750);
 check(await page("stream.textContent==='vi-Latest later'"),'appendData uses source text');
 await page("stream.firstChild.data='Latest';document.body.insertAdjacentHTML('afterbegin','<div id=message-content-42><span>Discord sample</span></div><div role=article><div dir=auto>Sample post</div></div><div data-message-author-role=user><div class=whitespace-pre-wrap>Sample prompt</div></div><div class=chat-item__text>Chat sample</div><div contenteditable=true><p>Draft input</p></div><yt-formatted-string style=display:block>Video description</yt-formatted-string>')");
 await sleep(600);
 check(await page("document.querySelector('yt-formatted-string').innerText==='vi-Video description'"),"YouTube custom element");
 await cfg({tgtLang:'fr'});await sleep(450);
 check(await page("ref.textContent==='fr-World'&&stream.textContent==='fr-Latest'"),'live language switch');
 await cfg({displayMode:'bilingual'});await sleep(450);
 check(await page("ref.textContent==='World'&&main.querySelectorAll('.lumina-bi-tr').length===1"),'bilingual switch');
 check(await page("document.querySelectorAll('#message-content-42 .lumina-bi-tr,[role=article] .lumina-bi-tr,.whitespace-pre-wrap .lumina-bi-tr,.chat-item__text .lumina-bi-tr').length===4&&!document.querySelector('[contenteditable] .lumina-bi-tr')"),"chat message rows and untouched editor");
 await page("stream.firstChild.data='Streaming'");await sleep(750);
 check(await page("stream.querySelector('.lumina-bi-tr')?.textContent==='fr-Streaming'"),'bilingual stream');
 await cfg({displayMode:'replace',siteLanguages:{'127.0.0.1':'de'}});await sleep(400);
 check(await page("ref.textContent==='de-World'"),'site language');
 await page("stream.firstChild.data='Fresh'");await send('STOP_LIVE');
 check(await page("stream.textContent==='Fresh'&&ref.textContent==='World'&&ref===link&&document.querySelectorAll('.lumina-bi-tr').length===0"),'restore without stale writes');
 const alt="field.focus();field.dispatchEvent(new KeyboardEvent('keydown',{key:'t',code:'KeyT',altKey:true,bubbles:true}))";
 await page("ref.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:30,clientY:30}))");await send('PARAGRAPH');await sleep(200);
 check(await page("document.querySelector('.lumina-sel-body')?.textContent.includes('de-Hello')"),'paragraph translation');
 await page("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
 await send('TOGGLE_LIVE');await sleep(300);check((await send('GET_STATE')).active,'shortcut on');
 await send('TOGGLE_LIVE');await sleep(300);check(!(await send('GET_STATE')).active,'shortcut off');
 await bg('delay=180');
 await page("field.value='Draft';"+alt);await sleep(60);await page("field.value='Draft plus'");await sleep(350);
 check(await page("field.value==='Draft plus'"),'Alt+T race');
 await page(alt);await sleep(400);check(await page("field.value==='en-Draft plus'"),'Alt+T works');
 check(await page("document.execCommand('undo')&&field.value==='Draft plus'"),'native undo');
 await bg("off=true;delay=5");await send('START_LIVE');await page("stream.firstChild.data='Failed line'");await sleep(1200);
 check((await send('GET_STATE')).errorMessage,'failure visible');
 await bg('off=false');await send('RETRY');await sleep(950);
 check(await page("stream.textContent==='de-Failed line'"),'network recovery');
 await page("window.oldNode=document.createElement('p');oldNode.textContent='Detached';document.body.append(oldNode)");await sleep(600);
 check(await page("oldNode.textContent==='de-Detached'"),"dynamic insert");
 await page("oldNode.remove()");await sleep(800);check(await page("oldNode.textContent==='Detached'"),"detached node cleanup");
 await page("field.blur();link.focus();window.range=document.createRange();range.selectNodeContents(link);getSelection().removeAllRanges();getSelection().addRange(range);link.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))");await sleep(250);
 check(await page("!!document.querySelector('.lumina-sel-body')"),"selection tooltip");
 await cfg({neverSites:['127.0.0.1']});
 const state=await send('GET_STATE');check(state.blocked&&!state.active&&!state.selectionTranslate,'blocked site');
 const root=await bg("chrome.runtime.getURL('')");
 const options=await attach((await call('Target.createTarget',{url:root+'options.html'})).targetId);
 await wait(()=>options("document.querySelector('#verTag')?.textContent==='v2.2.0' && document.querySelector('#inputLang').options.length>10"));
 check(await options("document.querySelector('#hoverOriginal').checked"),'options loaded');
 const popup=await attach((await call('Target.createTarget',{url:root+'popup.html'})).targetId);
 await wait(()=>popup("document.querySelectorAll('.lang-opt').length>10"));
 check(await popup("!!document.querySelector('#siteLang')"),'popup and language choices');
 await bg("fetch=nativeFetch");await cfg({offlineOnly:true});
 bridge=spawn("LuminaTranslate/.venv/Scripts/python.exe",['-B','LuminaOffline.py'],{windowsHide:true});
 let ready=false;bridge.stdout.on('data',()=>ready=true);bridge.stderr.on('data',d=>console.log(String(d)));
 await wait(()=>ready);
 const ans=await bg("handleTranslateBatch(['Hello, how are you?'],'vi',true)");console.log(ans);
 check(ans.ok&&ans.results[0]!=='Hello, how are you?','real offline translation');
 check(!(await bg("handleTranslateBatch(['hello'],'fr',true)")).ok,'offline language restriction');
 check((await bg("handleTranslateBatch(['This is a GitHub project.'],'vi',true)")).results[0]?.includes("GitHub"),"offline glossary");
 const tab=(await call("Target.getTargets")).targetInfos.find(x=>x.url===base+"/");
 await call("Target.activateTarget",{targetId:tab.targetId});
 await cfg({neverSites:[],siteLanguages:{},tgtLang:'vi'});console.log(await send('START_LIVE'));
 await sleep(3000);console.log("offline page",await body(),await send('GET_STATE'));check(await page("main.innerText!=='Hello World'"),"offline DOM");
 check(await page(`['สวัสดี','مرحبا','नमस्ते','São Paulo','Não quero café'].every(t=>document.body.innerText.includes(t))`),"offline skip unsupported text");
 await send("STOP_LIVE");
 await page("document.body.replaceChildren();document.body.innerHTML='<p id=phrase>Hello, how are you?</p>'");
 await send("START_LIVE");await sleep(1300);check(await page("phrase.innerText.includes('chào')"),"offline full sentence");
}
const timeout=setTimeout(()=>{console.error('timeout');child.kill();bridge?.kill();process.exit(1)},60000);
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 clearTimeout(timeout);bridge?.kill();server.close();if(ws?.readyState===1){ws.send(JSON.stringify({id:++id,method:'Browser.close'}));await Promise.race([new Promise(resolve=>child.once("exit",resolve)),sleep(3500)]);ws.close()}if(child.exitCode===null)child.kill();await sleep(1200);
 if(path.dirname(profile)===path.resolve(require('node:os').tmpdir())&&path.basename(profile).startsWith('lumina-test-'))await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:300});
});
