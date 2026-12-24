const {spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),http=require('node:http');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const dir=path.resolve("LuminaExtension");
const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'lumina-test-'));
const chrome=process.env.TEST_CHROME || "chrome.exe";
const child=spawn(chrome,['--headless=new','--window-size=1340,850','--disable-background-networking','--no-first-run','--disable-default-apps','--no-default-browser-check','--user-data-dir='+profile,'--remote-debugging-port=0','--load-extension='+dir,'--disable-extensions-except='+dir,'about:blank'],{windowsHide:true});
let log='';child.stderr.on('data',x=>log+=x);
const server=http.createServer((req,res)=>{
res.setHeader("Content-Type","application/pdf");res.end(fs.readFileSync("tmp/pdfs/short.pdf"));
});
server.listen(0,'127.0.0.1');
let ws,bridge,session,topSession;
let view;
async function snapshot(name){
 const r=await call("Page.captureScreenshot",{format:"png"},topSession);
 fs.writeFileSync("tmp/pdfs/"+name+".png",Buffer.from(r.data,"base64"));
}
const waiting=new Map();let id=0;
function call(method,params={},sessionId){
return new Promise((resolve,reject)=>{waiting.set(++id,{resolve,reject});ws.send(JSON.stringify({id,method,params,sessionId}))});
}
async function attach(targetId){
 const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
 session=sessionId;
 return async expression=>{
  const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true},sessionId);
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
  return r.result.value;
 };
}
function check(ok,label){if(!ok)throw Error(label);console.log('PASS',label)}
async function wait(fn){for(let i=0;i<180;i++){const a=await fn();if(a)return a;await sleep(100)}throw Error('timeout '+fn+' '+log.slice(-500))}
async function run(){
 const url=await wait(()=>log.match(/DevTools listening on (ws:\/\/\S+)/)?.[1]);
 ws=new WebSocket(url);await new Promise(r=>ws.onopen=r);
 ws.onmessage=e=>{if(JSON.parse(e.data).method==="Runtime.exceptionThrown")console.log(e.data.slice(0,600));const m=JSON.parse(e.data),p=waiting.get(m.id);if(p){waiting.delete(m.id);if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result)}};
 const bg=await wait(async()=>{
 for(const t of (await call('Target.getTargets')).targetInfos.filter(t=>t.type==='service_worker'&&t.url.endsWith('background.js'))){
 const evaluate=await attach(t.targetId);if(await evaluate("globalThis.chrome?.runtime?.getManifest()?.name")==="Lumina Translate Live")return evaluate;
 }
 });
 check(await bg("chrome.runtime.getManifest().version")==='2.2.0','MV3 installed');
 const base='http://127.0.0.1:'+server.address().port;

 const urlReader=await bg("chrome.runtime.getURL('reader.html')");
 let page,main,tabId;
 const select=(id,value)=>page(`document.querySelector('#${id}').value='${value}';document.querySelector('#${id}').dispatchEvent(new Event('change'))`);
 const click=id=>page("document.querySelector('#"+id+"').click()");
 const input=async file=>{
 if(tabId)await call("Target.closeTarget",{targetId:tabId});
 const url=file.startsWith("http")?file:require("node:url").pathToFileURL(path.resolve(file)).href;
 tabId=(await call("Target.createTarget",{url})).targetId;
 main=await attach(tabId);topSession=session;
 await wait(()=>main("!!document.querySelector('#__lumina_pdf')").catch(()=>false));
 const src=await main("document.querySelector('#__lumina_pdf').src");
 const target=await wait(async()=> (await call("Target.getTargets")).targetInfos.find(t=>t.url===src));
 page=view=await attach(target.targetId);
 await call("Runtime.enable",{},session);
 await wait(()=>page("document.querySelectorAll('#lang option').length>5"));
 check(await main("location.href")==url&&await page("!document.querySelector('input[type=file],#welcome')"),"same PDF address, no upload UI");
 };
 await input('tmp/pdfs/locked.pdf');
 await wait(()=>page("document.querySelector('#passwordBox').open"));
 await page("document.querySelector('#password').value='test-only';document.querySelector('#unlock').requestSubmit()");
 await wait(()=>page("document.querySelectorAll('.row').length===3"));
 check(await page("!document.querySelector('#password').value"),'password PDF opened and input cleared');
 await input("tmp/pdfs/example.pdf");
 await wait(()=>page("!!document.querySelector('.textLayer span')"));
 check(await page("document.querySelectorAll('.row').length===9 && document.querySelectorAll('canvas').length<6"),"local PDF and lazy rendering");
 check(await page("!document.querySelector('.copy p[title]')"),"no automatic translation");
 await snapshot("original");
 const point=await page("(()=>{const r=document.querySelector('.textLayer span').getBoundingClientRect();return {x:r.x+2,y:r.y+r.height/2,end:r.right-1}})()");
 const mouse=(type,x,buttons)=>call('Input.dispatchMouseEvent',{type,x,y:point.y,button:'left',buttons,clickCount:1},topSession);
 await mouse('mousePressed',point.x,1);
 for(let i=1;i<=6;i++)await mouse('mouseMoved',point.x+(point.end-point.x)*i/6,1);
 await mouse('mouseReleased',point.end,0);
 console.log('mouse selection',await page('getSelection().toString()'));
 await wait(()=>page("!document.querySelector('#tip').hidden && document.querySelector('#quick').innerText.includes('thư viện')"));
 check(await page("document.querySelector('#layout').value==='original'"),'quick selection before LIVE');
 await snapshot("selection");
 await click('closeTip');await page("getSelection().removeAllRanges()");

 const toggle=()=>bg("chrome.tabs.query({active:true,lastFocusedWindow:true}).then(t=>chrome.tabs.sendMessage(t[0].id,{type:'TOGGLE_LIVE'},{frameId:0}))");
 await toggle();
 await wait(()=>page("document.querySelector('.copy')?.textContent.includes('chào')"));
 await sleep(300);
 await snapshot('replace');
 console.log(await page("document.querySelector('.row').className+' '+document.querySelectorAll('.replacement span').length"));
 check(await page("!!document.querySelector('.replacement span')"),"in-place translation");
 await toggle();
 await wait(()=>page("document.querySelector('#layout').value==='original'&&!document.querySelector('.replacement')"));
 check(true,'shortcut restores original');
 await call("Input.dispatchKeyEvent",{type:"rawKeyDown",key:"l",code:"KeyL",modifiers:1,windowsVirtualKeyCode:76},topSession);
 await call("Input.dispatchKeyEvent",{type:"keyUp",key:"l",code:"KeyL",modifiers:1,windowsVirtualKeyCode:76},topSession);
 await wait(()=>page("document.querySelector('#start').ariaPressed==='true'"));
 check(true,'Alt+L keyboard events');
 await select('layout','dual');await sleep(600);
 console.log(await page("document.querySelector('.copy').innerText"));
 await sleep(550);
 check(await page("document.querySelector('main').clientHeight>300 && document.elementFromPoint(820,350)?.closest('.right')!=null"),'reader actually visible');
 check(await page("document.querySelector('.copy').textContent.includes('mc²')"),"formula preserved");
 await snapshot("translated");
 await page("let r=document.createRange();r.selectNodeContents(document.querySelector('.textLayer span'));getSelection().addRange(r);document.querySelector('.textLayer span').dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:200,clientY:220}))");
 await wait(()=>page("!document.querySelector('#tip').hidden && document.querySelector('#quick').innerText.includes('thư viện')"));
 check(true,'selection translation');
 await click('closeTip');await click('next');
 await wait(()=>page("document.querySelectorAll('.copy')[1]?.innerText.includes('OCR') || document.querySelectorAll('.copy')[1]?.querySelector('details')!=null"));
 await wait(()=>page("!!document.querySelectorAll('.copy')[1]?.querySelector('details')"));
 check(await page("document.querySelectorAll('.copy')[1].textContent.includes('sunny')"),'local OCR English');
 await snapshot('scan');
 await select('ocr','vie');await click("next");
 await wait(()=>page("document.querySelectorAll('.copy')[2]?.textContent.includes('Thư viện')"));
 check(true,"local OCR Vietnamese");
 await click('start');
 await select('layout','translated');await select('zoom','1.25');
 await select("num",9);
 await wait(()=>page("document.querySelector('#num').value==='9'"));
 await select("layout","dual");await select("zoom",1);
 await wait(()=>page("!!document.querySelector('.row:last-child canvas')"));
 check(true,"navigation, zoom and mode");
 await click("native");await sleep(250);
 check(await main("!document.querySelector('#__lumina_pdf')"),'return to native PDF viewer');
 await input(base+'/report?id=9');
 await wait(()=>page("document.querySelectorAll('.row').length===3"));
 check(true,"direct URL");
 await select("ocr","eng");await select("mode","offline");
 await bg("globalThis.realFetch=fetch;globalThis.external=0;globalThis.fetch=(u,o)=>{if(!u.startsWith('http://127.0.0.1:18761/')){external++;throw Error('Unexpected network')}return realFetch(u,o)}");
 await select("layout","dual");
 await wait(()=>page("document.querySelector('.copy').innerText.includes('cầu nối')"));
 check(true,"missing bridge");
  bridge=spawn("LuminaTranslate/.venv/Scripts/python.exe",['-B','LuminaOffline.py'],{windowsHide:true});
 let ready=false;bridge.stdout.on('data',()=>ready=true);bridge.stderr.on('data',d=>console.log(String(d)));
 await wait(()=>ready);

 await page("document.querySelector('.copy button').click()");
 await wait(()=>page("document.querySelector('.copy')?.textContent.includes('chào')"));
 check(true,"offline recovery");

 await click("export");await click("cancel");await sleep(150);
 check(await page("!document.querySelector('#dialog').open"),"export cancelled");
 await click("export");await click("print");
 const preview=await wait(async()=> (await call("Target.getTargets")).targetInfos.find(t=>t.url.includes('/print.html')));
 const readerSession=session;
 const printed=await attach(preview.targetId);
 await wait(()=>printed("document.querySelectorAll('#printout section').length===3"));
 check(true,"all pages prepared");
 check(await bg("external")===0,"no remote calls when offline");
 const pdf=await call("Page.printToPDF",{printBackground:true,preferCSSPageSize:true},session);
 fs.writeFileSync('tmp/pdfs/result.pdf',Buffer.from(pdf.data,'base64'));
 check(true,'PDF printed');
 await call("Target.closeTarget",{targetId:preview.targetId});
 session=readerSession;
 await bg("chrome.storage.local.set({offlineOnly:true})");
 await wait(()=>page("document.querySelector('#mode').disabled"));
 check(await page("document.querySelector('#mode').value==='offline'"),"global privacy setting locked");
 await select('ocr','off');await click('start');await click('next');
 await wait(()=>page("document.querySelectorAll('.copy')[1].innerText.includes('bật OCR')"));
 check(true,'disabled OCR on scan');
 await bg("chrome.storage.local.set({pdfAuto:false})");await sleep(250);
 check(await main("!document.querySelector('#__lumina_pdf')"),"disable PDF overlay");
 await bg("chrome.storage.local.set({pdfAuto:true})");await sleep(550);
 check(await main("!!document.querySelector('#__lumina_pdf')"),"restore PDF overlay");
 await input(base+'/name.pdf#page=2');
 await wait(()=>page("document.querySelector('#num').value==='2'"));
 check(true,'open to #page=2');
}
const timeout=setTimeout(()=>{console.error('timeout');child.kill();bridge?.kill();process.exit(1)},150000);
run().catch(async e=>{console.error(e);if(view){console.log(await view("document.body.innerText.slice(-500)"));await snapshot("failure")}process.exitCode=1}).finally(async()=>{
 clearTimeout(timeout);bridge?.kill();server.close();if(ws?.readyState===1){ws.send(JSON.stringify({id:++id,method:'Browser.close'}));await Promise.race([new Promise(resolve=>child.once("exit",resolve)),sleep(3500)]);ws.close()}if(child.exitCode===null)child.kill();await sleep(1200);
 if(path.dirname(profile)===path.resolve(require('node:os').tmpdir())&&path.basename(profile).startsWith('lumina-test-'))await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:300});
});
