const vm = require("node:vm");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const source = file => fs.readFileSync("LuminaExtension/" + file + ".js", "utf8");
const event = {addListener(){}};
let update, handler, calls=0, running=0, peak=0, mode="ok", now=1;
const chrome = {
  storage:{local:{get:async d=>d},onChanged:{addListener(fn){update=fn}}},
  runtime:{id:"test",onInstalled:event,onMessage:{addListener(fn){handler=fn}}},
  contextMenus:{onClicked:event},commands:{onCommand:event}
};
const ctx={chrome,URLSearchParams,TextEncoder,AbortController,clearTimeout,setTimeout,Date:{now:()=>now},
  fetch:async(url,opts)=>{
    calls++;running++;peak=Math.max(peak,running);
    await new Promise(r=>setTimeout(r,12));running--;
    if(mode==="fail"||mode==="fallback"&&!url.includes("mymemory"))throw Error();
    if(mode==="offline") {assert.ok(url.startsWith("http://127.0.0.1:"));throw Error()}
    if(mode==="fallback")return {ok:true,json:async()=>({responseStatus:200,responseData:{translatedText:"fallback"}})};
    return {ok:true,json:async()=>new URLSearchParams(opts.body).getAll("q").map(t=>["tr-"+t,"en"])};
  }};
vm.runInNewContext(source("background"),ctx);
const translate=(...texts)=>new Promise(resolve=>handler({type:"TRANSLATE_BATCH",texts},{},resolve));
(async()=>{
  await Promise.all([translate("one","one"),translate("one")]);assert.equal(calls,1);
  await translate("one");assert.equal(calls,1);
  now+=1800001;await translate("one");assert.equal(calls,2);
  console.log("PASS shared requests, cache hits and expiry");
  await Promise.all(Array.from({length:30},(_,i)=>translate("Job "+i)));
  assert.equal(peak,4);console.log("PASS max concurrency",peak);
  mode="fail";const base=calls;assert.equal((await translate("err")).ok,false);assert.equal(calls-base,3);
  mode="ok";assert.equal((await translate("err")).results[0],"tr-err");
  mode="fallback";assert.equal((await translate("fallback")).results[0],"fallback");
  update({allowFallback:{newValue:false}},"local");const n=calls;
  assert.equal((await translate("blocked")).ok,false);assert.equal(calls-n,2);
  console.log("PASS retry, fallback control and no error caching");
  mode="ok";update({customGlossary:{newValue:["C++","Hà Nội"]}},"local");
  assert.equal((await translate("Use C++ in Hà Nội and GitHub")).results[0],"tr-Use C++ in Hà Nội and GitHub");
  const before=translate("old");await new Promise(r=>setTimeout(r,2));update({offlineOnly:{newValue:true}},"local");
  assert.equal((await before).ok,false);mode="offline";const k=calls;
  assert.equal((await translate("only offline")).ok,false);assert.equal(calls-k,1);
  console.log("PASS glossary, config change during request, no external fallback in offline mode");
  const window={addEventListener(){}};window.top=window;
  const requests=[];
  chrome.storage.local.get=()=>{};
  chrome.runtime.sendMessage=(msg,cb)=>requests.push({msg,cb});
  const yt={window,chrome,document:{contentType:"text/html"},location:{hostname:"www.youtube.com"},setInterval(){},setTimeout,clearTimeout,console};
  const src=source("content");
  vm.runInNewContext(src.slice(0,src.lastIndexOf("})();"))+
    'let line="First";ytSubEnabled=true;ytReadCurrentCaption=()=>line;ytShowText=t=>window.shown=t;window.change=t=>{line=t;ytScheduleTranslate()};window.change(line);})();',yt);
  const delay=()=>new Promise(r=>setTimeout(r,150));
  await delay();window.change("Second");await delay();
  requests[1].cb({ok:true,results:["new"]});requests[0].cb({ok:true,results:["old"]});
  assert.equal(window.shown,"new");
  window.change("Third");await delay();window.change("Second");requests[2].cb({ok:true,results:["late"]});
  assert.equal(window.shown,"new");console.log("PASS YouTube out-of-order and cache hit while pending");
})().catch(e=>{console.error(e);process.exitCode=1});
