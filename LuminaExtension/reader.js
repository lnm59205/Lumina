import { getDocument, GlobalWorkerOptions, TextLayer } from "./vendor/pdf/pdf.min.mjs";

const $ = id => document.getElementById(id);
const asset = path => chrome.runtime.getURL("vendor/" + path);
GlobalWorkerOptions.workerSrc = asset("pdf/pdf.worker.min.mjs");
const cfg = await chrome.storage.local.get({displayMode:"replace", selectionTranslate:true,hoverOriginal:true,siteLanguages:{},neverSites:[],offlineOnly:false, tgtLang:"vi", smartGlossary:true, allowFallback:true});
for (const l of window.LUMINA_LANGUAGES) $("lang").add(new Option(l.vi || l.name, l.code));
let preferred = cfg.tgtLang;
let doc, task, observer, fetchController, generation = 0, rev = 0, active = false, selectionId = 0;
let pages = [], near = new Set(), busy = 0, current = 1, ocrWorker, ocrChain = Promise.resolve(), printId = 0;
const local = () => $("mode").value === "offline";
const node = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
};
function notice(text = "", error = false) {
  $("notice").hidden = !text;
  $("notice").className = error ? "error" : "";
  $("notice").textContent = text;
}
function privacy() {
  return local() ? "Offline · Chỉ dịch Anh → Việt. Hãy mở Start-Lumina-Offline.cmd trên máy."
    : "Khi dịch, bôi đen, dùng OCR cho trang hoặc xuất, văn bản được gửi đến Google" +
      (cfg.allowFallback ? " và có thể đến MyMemory nếu Google gặp lỗi." : ".") + " Tệp PDF và ảnh scan được xử lý trên máy.";
}
function configure() {
  if (cfg.offlineOnly) $("mode").value = "offline";
  $("mode").disabled = cfg.offlineOnly;
  $("lang").disabled = local();
  $("lang").value = local() ? "vi" : preferred;
  if (!$("lang").value) $("lang").value = "vi";
  reset();
}
function reset() {
  rev++;
  selectionId++;
  printId++;
  active = false;
  $("start").textContent = "LIVE · Alt+L";
  $("tip").hidden = true;
  $("dialog").close();

  pages.forEach(p => {
    p.shown = p.translated = p.translating = p.failure = null;
    p.sheet.querySelector(".replacement")?.remove();
    p.row.classList.remove("fallback");
    p.copy.replaceChildren();
    p.status.textContent = "";
    if (near.has(p)) update(p);
  });
  if (doc) notice(privacy());
  pump();
}
configure();
$("mode").onchange = () => { const resume=active;configure();setLive(resume); };
$("lang").onchange = () => { const resume=active;preferred = $("lang").value; reset();setLive(resume); };
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  let changed = !!changes.customGlossary;
  for (const k of ["offlineOnly","allowFallback","smartGlossary"]) {
    if (changes[k]) { cfg[k] = changes[k].newValue; changed = true; }
  }
  if (changes.selectionTranslate)cfg.selectionTranslate=changes.selectionTranslate.newValue!==false;
  if (changed) {configure();setLive(false);}
});
function clearDoc() {
  generation++;
  observer?.disconnect();
  fetchController?.abort();
  task?.destroy().catch(() => {});
  doc = task = null;
  near.clear();
  pages = [];
  reset();
  $("pages").replaceChildren();
  $("viewport").scrollTo(0,0);
  $("toolbar").hidden = true;
  $("export").disabled = true;

  $("name").textContent = "Trình đọc song ngữ";
  document.title = "Lumina · Đọc PDF";
}
async function openPDF(source) {
  clearDoc();
  const id = generation;
  notice("Đang mở tài liệu…");
  try {
    const url = new URL(source);
    if(!["https:","http:","file:"].includes(url.protocol))throw Error("Liên kết không hỗ trợ.");
    const name = decodeURIComponent(url.pathname.split("/").pop() || "Tài liệu PDF");
    fetchController = new AbortController();
    const resp = await fetch(url, {signal:fetchController.signal,credentials:"omit",referrerPolicy:"no-referrer"});
    if (!resp.ok) throw Error("HTTP " + resp.status);
    const bytes = await resp.arrayBuffer();
    if (id !== generation) return;
    if (!new TextDecoder("latin1").decode(bytes.slice(0,1024)).includes("%PDF-")) throw Error("Tệp không phải PDF.");
    task = getDocument({data:bytes, cMapUrl:asset("pdf/cmaps/"), cMapPacked:true, standardFontDataUrl:asset("pdf/standard_fonts/"),
      wasmUrl:asset("pdf/wasm/"), iccUrl:asset("pdf/iccs/"), isEvalSupported:false, enableXfa:false});
    task.onPassword = (submit, reason) => {
      const promptBox=$("passwordBox");
      $("passwordLabel").textContent=reason===2 ? "Mật khẩu không đúng. Hãy thử lại." : "PDF yêu cầu mật khẩu";
      $("password").value="";
      $("unlock").onsubmit=e=>{
        e.preventDefault();
        const pass=$("password").value;
        $("password").value="";
        promptBox.close();
        submit(pass);
      };
      const cancel=()=>{
        $("password").value="";
        promptBox.close();
        clearDoc();
        notice("Đã hủy mở tài liệu.");
      };
      $("skip").onclick=cancel;
      promptBox.oncancel=cancel;
      promptBox.showModal();
    };
    const loaded = await task.promise;
    if (generation !== id) return;
    doc = loaded;

    $("toolbar").hidden = false;
    $("export").disabled = false;
    $("name").textContent = $("name").title = name;
    document.title = name + " · Lumina";
    $("total").textContent = "/ " + doc.numPages;
    $("num").max = doc.numPages;
    $("num").value = current = 1;

    observer = new IntersectionObserver(entries => {
      if (generation !== id) return;
      for (const entry of entries) {
        const p = pages[Number(entry.target.dataset.index)];
        if (entry.isIntersecting) near.add(p);
        else {
          near.delete(p);
          p.sheet.replaceChildren();
          p.drawn = false;
          p.copy.replaceChildren();
          p.shown = null;
          if (!p.busy) p.pdf?.cleanup();
        }
      }
      pump();
    }, {root:$("viewport"),rootMargin:"420px 0px"});
    const frag = document.createDocumentFragment();
    for (let i=1;i<=doc.numPages;i++) {
      const row=node("section","row"), left=node("div","left"), right=node("div","right");
      const sheet=node("div","sheet"), copy=node("div","copy"), status=node("span");
      const label=node("div","caption","Bản dịch · " + i);
      label.append(status);
      left.append(node("div","caption","Bản gốc · " + i),sheet);
      right.append(label,copy);
      row.dataset.index=String(i-1);
      row.style.minHeight="200px";
      row.append(left,right);
      frag.append(row);
      pages.push({i,row,sheet,copy,status,id});
      observer.observe(row);
    }
    $("pages").append(frag);
    notice(privacy());
    measure();
    goto(Number(new URLSearchParams(url.hash.slice(1)).get("page")) || 1);
    signal({ready:true,state:{active:false}});
  } catch (e) {
    if (generation !== id) return;
    clearDoc();
    notice("Không mở được PDF. " + e.message + " Hãy dùng Trình đọc gốc hoặc mở bản đã tải xuống.", true);
  }
}
function goto(n) {
  if (!pages.length) return;
  current = Math.max(1,Math.min(pages.length,Math.round(n)||1));
  $("num").value=current;
  $("viewport").scrollTop += pages[current-1].row.getBoundingClientRect().top - $("viewport").getBoundingClientRect().top - 14;
}
$("num").onchange=()=>goto(+$("num").value);
$("prev").onclick=()=>goto(current-1);
$("next").onclick=()=>goto(current+1);
let scrollFrame;
$("viewport").onscroll=()=>{
  $("tip").hidden=true;
  if (scrollFrame) return;
  scrollFrame=requestAnimationFrame(()=>{
    scrollFrame=null;
    const y=$("viewport").getBoundingClientRect().top+80;
    let a=0,b=pages.length;
    while(a<b) {
      const mid=(a+b)>>1;
      if(pages[mid].row.getBoundingClientRect().top<=y)a=mid+1;
      else b=mid;
    }
    current=Math.max(1,a);
    if(document.activeElement!==$("num")) $("num").value=current;
  });
};
function measure() {
  const z=+$("zoom").value, mode=$("layout").value;
  const wrap=$("pages");
  wrap.className=mode;
  wrap.style.setProperty("--width",z*100+"%");
  wrap.style.setProperty("--max",1640*z+"px");
  wrap.style.setProperty("--zoom",z);
  const full=wrap.clientWidth-40;
  const w=innerWidth<=780 ? full : mode==="dual" ? (full-16)/2 : full*.6;
  for (const p of pages) {
    p.row.querySelector(".left .caption").textContent=(mode==="replace" && p.translated && !p.scan ? "Thay thế" : "Bản gốc")+" · "+p.i;
    p.row.style.minHeight=mode==="translated" ? Math.round(w/(p.ratio||.707))+"px" : "";
    p.drawn=false;
    p.sheet.querySelector(".replacement")?.remove();
    p.row.classList.remove("fallback");
  }
  goto(current);
  pump();
}
$("zoom").onchange=measure;
$("layout").onchange=()=>setLive($("layout").value!=="original",$("layout").value);
let resize;
window.onresize=()=>{clearTimeout(resize);resize=setTimeout(measure,150);};

function paragraphs(items,groups) {
  const blocks = [];
  let text="", last, lineX=0;
  let start=0, endIndex=0, rotated=false;
  const end = () => {
    if(text.trim()){
      blocks.push(text.trim());
      groups.push({start,end:endIndex,rotated});
    }
    rotated=false;
    start=endIndex;
    text="";
  };
  for(const t of items) {
    if(!t.str?.trim()) continue;
    const [x,y]=t.transform.slice(4), h=Math.max(1,t.height||Math.abs(t.transform[3]));
    if(last) {
      const dy=last.y-y, dx=x-last.x-last.w;
      const newline=Math.abs(dy)>h*.55;
      if(dy>1.6*Math.max(h,last.h)||dy< -h||Math.abs(h-last.h)>h*.25||
        (!newline && dx>h*3) || (newline && (Math.abs(lineX-x)>h*3 || /[.!?。！？:]$/.test(text)))) end();
      else if(newline && /[a-z]-$/i.test(text) && /^[a-z]/.test(t.str)) text=text.slice(0,-1);
      else if(newline || dx>h*.08 || last.space || /^\s/.test(t.str)) text+=" ";
      if(newline) lineX=x;
    } else lineX=x;
    endIndex++;
    rotated ||= Math.abs(t.transform[1])>.01 || t.dir==="ttb";
    text+=t.str.trim();
    last={x,y,h,w:t.width,space:/\s$/.test(t.str)};
  }
  end();
  return blocks;
}

async function raster(pdf,scale) {
  const base=pdf.getViewport({scale:1});
  const vp=pdf.getViewport({scale:Math.min(scale,Math.sqrt(10000000/(base.width*base.height)),6000/Math.max(base.width,base.height))});
  const c=node("canvas");
  c.width=Math.ceil(vp.width);
  c.height=Math.ceil(vp.height);
  await pdf.render({canvasContext:c.getContext("2d"),viewport:vp}).promise;
  return c;
}
function recognize(p,lang) {
  const job=ocrChain.then(async()=>{
    if(p.id!==generation || lang!==$("ocr").value) return [];
    if(ocrWorker?.lang!==lang) {
      await ocrWorker?.worker.terminate();
      ocrWorker=null;
      const worker=await Tesseract.createWorker(lang,1,{
        workerBlobURL:false,workerPath:asset("ocr/worker.min.js"),langPath:asset("ocr"),
        corePath:asset("ocr/tesseract-core-lstm.wasm.js"),cacheMethod:"none",
        errorHandler:e=>console.warn("OCR",String(e))
      });
      ocrWorker={lang,worker};
    }
    const vp=p.pdf.getViewport({scale:1});
    const c=await raster(p.pdf,2200/Math.max(vp.width,vp.height));
    try {
      const {data}=await ocrWorker.worker.recognize(c);
      return data.text.split(/\n+/).map(x=>x.trim()).filter(Boolean);
    } finally { c.width=c.height=0; }
  });
  ocrChain=job.catch(()=>{});
  return job;
}
async function prepare(p) {
  if(!p.ready) p.ready=(async()=>{
    p.pdf=await doc.getPage(p.i);
    const vp=p.pdf.getViewport({scale:1});
    p.ratio=vp.width/vp.height;
    p.sheet.style.setProperty("--ratio",p.ratio);
    const content=await p.pdf.getTextContent({disableNormalization:true});
    p.groups=[];
    p.text=paragraphs(content.items,p.groups);
    p.scan=!p.text.some(s=>/\p{L}/u.test(s));
  })().catch(e=>{p.ready=null;throw e});
  return p.ready;
}
async function draw(p) {
  if(p.drawn || $("layout").value==="translated" || !near.has(p))return;
  const width=p.sheet.clientWidth;
  if(!width){p.drawn=true;return;}
  const scale=width/p.pdf.getViewport({scale:1}).width;
  const c=await raster(p.pdf,scale*Math.max(1.5,devicePixelRatio));
  const layer=node("div","textLayer");
  layer.style.setProperty("--total-scale-factor",scale);
  if(!near.has(p))return;
  p.sheet.replaceChildren(c,layer);
  const textLayer=new TextLayer({textContentSource:await p.pdf.getTextContent({disableNormalization:true}),container:layer,viewport:p.pdf.getViewport({scale})});
  await textLayer.render();
  p.drawn=p.sheet.clientWidth===width;
  if (p.translated)placeTranslation(p);
}
function splitText(text, limit) {
  const result=[];
  for (let line of text) {
    while(line.length>limit) {
      let cut=line.lastIndexOf(" ",limit);
      if(cut<limit*.45) cut=limit;
      if(/[\uD800-\uDBFF]/.test(line[cut-1]))cut--;
      result.push(line.slice(0,cut).trim());
      line=line.slice(cut).trim();
    }
    if(line) result.push(line);
  }
  return result;
}
function literal(s) {
  return !/\p{L}/u.test(s) || /^https?:\/\/\S+$/.test(s) ||
    (/[=∫∑√≈≤≥]/.test(s) && !/\p{L}{4}/u.test(s));
}
async function translate(lines, version) {
  const out=[];
  const offline=local(), target=$("lang").value;
  const parts=splitText(lines,offline?390:950);
  while(parts.length){
    if(version!==rev) throw Error("Đã đổi cấu hình.");
    const texts=[];
    let size=0;
    while(parts.length && texts.length<12 && size+parts[0].length<=2100) {
      size+=parts[0].length;
      texts.push(parts.shift());
    }
    const pending=texts.filter(t=>!literal(t));
    const r=pending.length ? await chrome.runtime.sendMessage({type:"TRANSLATE_BATCH",texts:pending,tgt:target,localOnly:offline,smartGlossary:cfg.smartGlossary}) : {ok:true,results:[]};
    if(!r?.ok || r.results.length!==pending.length || r.results.some(t=>!t))throw Error(r?.error||"Không dịch được. Vui lòng thử lại.");
    let pos=0;
    texts.forEach(source=>out.push({source,value:literal(source)?source:r.results[pos++]}));
  }
  return out;
}
async function translatePage(p) {
  if(p.translated)return;
  if(p.translating)return p.translating;
  const version=rev;
  const lang=$("ocr").value;
  p.translating=(async()=>{
    await prepare(p);
    if(version!==rev)return;
    if((p.scan || p.force) && lang!=="off") {
      if(!p.ocr || p.ocrLang!==lang) {
        p.status.textContent="Đang nhận dạng chữ…";
        const chunks=await recognize(p,lang);
        if(version!==rev)return;
        p.ocr=chunks;
        p.ocrLang=lang;
      }
    }
    const source=(p.scan||p.force)&&lang!=="off"?p.ocr:p.text;
    if(p.scan && lang==="off")throw Error("Trang không có lớp chữ. Hãy bật OCR.");
    p.status.textContent="Đang dịch…";
    const values=await translate(source,version);
    if(version!==rev)return;
    p.translated=values;
    p.failure=null;
  })().finally(()=>{if(version===rev)p.translating=null;});
  return p.translating;
}
// Anchor translations to the PDF text layer. If a page cannot safely fit
// an overlay, keep its original canvas and show the translation underneath.
function placeTranslation(p) {
  p.sheet.querySelector(".replacement")?.remove();
  p.row.classList.toggle("fallback",Boolean(p.failure));
  if($("layout").value!=="replace" || !active)return;
  if(p.scan || p.force)return p.row.classList.add("fallback");
  if(!p.translated)return;
  const fallback=()=>{
    p.row.classList.add("fallback");
    p.row.querySelector(".left .caption").textContent="Bản gốc · "+p.i+" · Bản dịch ở dưới";
  };
  if(!p.drawn || !p.groups?.length)return fallback();
  const spans=[...p.sheet.querySelectorAll('.textLayer span:not(.markedContent)')].filter(e=>e.textContent.trim());
  const sheet=p.sheet.getBoundingClientRect();
  if(!sheet.width || spans.length!==p.groups.at(-1).end)return fallback();
  const boxes=spans.map(el=>el.getBoundingClientRect());
  const layer=node("div","replacement");
  const ctx=p.sheet.querySelector("canvas").getContext("2d");
  const canvasScale=ctx.canvas.width/sheet.width;
  const meter=document.createElement("canvas").getContext("2d");
  let offset=0;
  for(const [i,g] of p.groups.entries()){
    const source=p.text[i];
    const count=splitText([source],local()?390:950).length;
    const text=p.translated.slice(offset,offset+count).map(t=>t.value).join(" ");
    offset+=count;
    if(text===source)continue;
    const rects=boxes.slice(g.start,g.end);
    if(!text || !rects.length || g.rotated)return fallback();
    const left=Math.min(...rects.map(r=>r.left))-sheet.left;
    const top=Math.min(...rects.map(r=>r.top))-sheet.top;
    const width=Math.max(...rects.map(r=>r.right))-sheet.left-left;
    const height=Math.max(...rects.map(r=>r.bottom))-sheet.top-top;
    if(width<2 || height<3 || left<0 || top<0 || left+width>sheet.width+2 || top+height>sheet.height+2)return fallback();
    const size=Math.max(...rects.map(r=>r.height));
    if(height>size*2 && width<height*.3)return fallback();
    const x=Math.max(0,Math.floor((left-1)*canvasScale));
    const y=Math.max(0,Math.floor((top+height*.5)*canvasScale));
    const [r,b,c]=ctx.getImageData(x,y,1,1).data;
    if(Math.min(r,b,c)<210)return fallback();
    const span=node("span","",text);
    span.dir="auto";
    if(cfg.hoverOriginal)span.title=source;
    const weight=size>sheet.width*.032 ? 650:400;
    let font=size*.94;
    const available=Math.max(1,width);
    // Fit by measured glyph widths, preserving the source rectangle.
    function fits(px){
      meter.font=weight+" "+px+"px Segoe UI, sans-serif";
      let line="",n=1;
      for(const word of text.split(/\s+/)){
        if(meter.measureText(word).width>available)return false;
        const next=line?line+" "+word:word;
        if(meter.measureText(next).width>available){line=word;n++;}
        else line=next;
      }
      return n*px*1.12<=height+2;
    }
    while(font>size*.56 && !fits(font))font*=.95;
    if(!fits(font) || font<6)return fallback();
    Object.assign(span.style,{left:left+"px",top:(top-1)+"px",width:width+"px",height:(height+2)+"px",
      fontSize:font+"px",fontWeight:String(weight),backgroundColor:"rgb("+[r,b,c].join(",")+")"});
    span.style.setProperty("--paper",span.style.backgroundColor);
    layer.append(span);
  }
  p.sheet.append(layer);
  p.row.querySelector(".left .caption").textContent="Thay thế · "+p.i;
  if([...layer.children].some(el=>el.scrollHeight>el.clientHeight+2||el.scrollWidth>el.clientWidth+2)){
    layer.remove();
    fallback();
  }
}

function update(p) {
  if(!near.has(p))return;
  if(p.translating)return;
  if(p.shown && p.shown===p.translated && !p.failure){
    if ($("layout").value==="replace" && p.drawn && !p.sheet.querySelector(".replacement") && !p.row.classList.contains("fallback"))placeTranslation(p);
    return;
  }
  placeTranslation(p);
  p.copy.replaceChildren();
  p.status.replaceChildren();
  if(p.failure) {
    p.copy.append(node("p","",p.failure));
    const retry=node("button","","Thử lại");
    retry.onclick=()=>{p.failure=null;p.renderError=false;active=true;refresh();};
    p.copy.append(retry);
  } else if(p.translated) {
    p.shown=p.translated;
    const used=(p.scan||p.force)&&$("ocr").value!=="off";
    p.status.textContent=used?"OCR · "+p.ocrLang.toUpperCase():$("lang").value.toUpperCase();
    if(used && p.ocr?.length) {
      const details=node("details");
      details.append(node("summary","","Xem chữ nhận dạng được"),node("p","",p.ocr.join("\n\n")));
      p.copy.append(details);
    }
    if(!p.translated.length) p.copy.append(node("small","","Không nhận dạng được chữ trên trang này."));
    for(const t of p.translated) {
      const el=node("p","",t.value);
      if(cfg.hoverOriginal)el.title=t.source;
      el.dir="auto";
      p.copy.append(el);
    }
    if(local() && p.translated.some(t=>t.source===t.value && !literal(t.source)))p.copy.append(node("small","","Một số đoạn được giữ nguyên. Offline chỉ hỗ trợ tiếng Anh."));
  } else {
    p.copy.append(node("p","",p.scan?"Trang này có thể là bản scan. Chọn ngôn ngữ OCR trước khi dịch.":"Bấm Alt+L hoặc bôi đen văn bản gốc để dịch nhanh."));
  }
  if($("ocr").value!=="off" && !p.scan && !p.failure) {
    const toggle=node("button","",p.force?"Dùng lớp chữ PDF":"Dùng OCR cho trang này");
    toggle.onclick=()=>{
      if(p.translating)return;
      p.force=!p.force;
      p.translated=p.failure=p.shown=null;
      setLive(true,"dual");
    };
    p.copy.append(toggle);
  }
}
function pump(){
  if(!doc)return;
  for(const p of near){
    if(busy>=2)break;
    const paint=!p.drawn && $("layout").value!=="translated";
    if(p.busy)continue;
    if(p.failure && (!paint || p.renderError)){update(p);continue;}
    if(p.ready&&!paint&&(!active||p.translated)){update(p);continue;}
    p.busy=true;
    busy++;
    const version=rev;
    (async()=>{
      await prepare(p);
      if(!near.has(p))return;
      try { await draw(p); } catch(e) { p.renderError=true; throw e; }
      if(version===rev && active && !p.failure && near.has(p))await translatePage(p);
      if(version===rev)update(p);
    })().catch(e=>{
      if(version===rev){p.failure=e.message;update(p);notice("Trang "+p.i+" · "+e.message,true);}
    }).finally(()=>{p.busy=false;busy--;pump();});
  }
}
function refresh(){
  $("start").textContent=active?"Tắt LIVE · Alt+L":"LIVE · Alt+L";
  $("start").setAttribute("aria-pressed",String(active));
  signal({state:{active}});
  notice(privacy());

  pump();
}
function setLive(on,mode) {
  if (!doc || $("dialog").open) return;
  hideTip();
  active=on;
  if(on) {
    selectedMode=mode || selectedMode;
    $("layout").value=selectedMode;
    for(const p of pages){p.failure=null;p.renderError=false;}
  } else {
    // Discard late responses, including any OCR still in progress.
    reset();
    $("layout").value="original";
  }
  measure();
  refresh();
}
$("start").onclick=()=>setLive(!active);
$("ocr").onchange=()=>{const resume=active;reset();setLive(resume);};

function hideTip(){ selectionId++; $("tip").hidden=true; }
$("closeTip").onclick=hideTip;
document.addEventListener("keydown",e=>{
  if(e.key==="Escape")hideTip();
  if(e.altKey && e.code==="KeyL" && !e.repeat && !e.ctrlKey && !e.shiftKey){e.preventDefault();setLive(!active);}
  if(doc && (e.ctrlKey||e.metaKey) && e.key.toLowerCase()==="p"){
    e.preventDefault();
    if(!$("dialog").open)$("export").click();
  }
});
document.addEventListener("pointerdown",e=>{if(!$("tip").contains(e.target))hideTip();});
$("pages").addEventListener("mouseup",async e=>{
  const sel=getSelection();
  if(!cfg.selectionTranslate || !sel.rangeCount||sel.isCollapsed)return;
  const el=sel.anchorNode?.parentElement;
  if(!el?.closest(".textLayer,details,.replacement"))return;
  const text=sel.toString().trim();
  if(!text)return;
  const id=++selectionId;
  $("tip").hidden=false;
  $("tip").style.left=Math.max(5,Math.min(innerWidth-$("tip").offsetWidth-10,e.clientX))+"px";
  $("tip").style.top=Math.max(8,Math.min(innerHeight*.48,e.clientY+10))+"px";
  $("quick").textContent="Đang dịch…";
  try {
    if(text.length>4000)throw Error("Hãy chọn đoạn ngắn hơn 4.000 ký tự.");
    const out=await translate([text],rev);
    if(id===selectionId)$("quick").textContent=out.map(t=>t.value).join(" ");
  } catch(err){if(id===selectionId)$("quick").textContent=err.message;}
});
$("export").onclick=()=>{
  $("exportInfo").textContent=privacy();
  $("print").disabled=false;
  $("dialog").showModal();
};
$("cancel").onclick=()=>$("dialog").close();
$("dialog").onclose=()=>{printId++;};
$("print").onclick=async()=>{
  const id=++printId;
  $("print").disabled=true;
  const paper=[];
  let n=0;
  try{
    for(const p of pages){
      if(id!==printId)return;
      n=p.i;
      $("exportInfo").textContent="Đang chuẩn bị trang "+n+" / "+pages.length;
      await translatePage(p);
      if(id!==printId)return;
      update(p);
      paper.push(p.translated.length ? p.translated.map(t=>t.value) : ["[Không nhận dạng được chữ trên trang này]"]);
      if(!near.has(p))p.pdf.cleanup();
    }
    const token=crypto.randomUUID();
    const url=chrome.runtime.getURL("print.html")+"#"+token;
    const data={name:$("name").textContent,lang:$("lang").value.toUpperCase(),pages:paper};
    // One-time transfer within this extension. Never put document text in the URL or storage.
    const receive=(msg,sender,reply)=>{
      if(msg?.type!=="PRINT_JOB" || msg.token!==token || sender.url!==url)return;
      reply(data);
      dispose();
    };
    const dispose=()=>{clearTimeout(timer);chrome.runtime.onMessage.removeListener(receive);};
    const timer=setTimeout(dispose,60000);
    chrome.runtime.onMessage.addListener(receive);
    try { await chrome.tabs.create({url}); }
    catch(e) { dispose(); throw e; }
    $("dialog").close();
  }catch(err){
    if(id===printId){
      $("exportInfo").textContent="Trang "+n+" · "+err.message;
      $("print").disabled=false;
    }
  }
};

const key=location.hash.slice(1);
let selectedMode=cfg.displayMode==="bilingual"?"dual":"replace";
function signal(data){ window.parent.postMessage({key,...data},"*"); }
$("native").onclick=()=>signal({native:true});
async function connectPDF(){
  if(!key || window===window.top)return;
  const source=await chrome.runtime.sendMessage({type:"PDF_INIT",key});
  if(!source?.url)return;
  const host=new URL(source.url).hostname;
  if(cfg.neverSites.includes(host))cfg.selectionTranslate=false;
  if(cfg.siteLanguages[host]){preferred=cfg.siteLanguages[host];configure();}
  window.addEventListener("message",e=>{
    if(e.source!==window.parent || e.data?.key!==key)return;
    const type=e.data.command?.type;
    if(type==="TOGGLE_LIVE")setLive(!active);
    if(type==="START_LIVE" || type==="RETRY")setLive(true);
    if(type==="STOP_LIVE")setLive(false);
  });
  await openPDF(source.url);
}
connectPDF().catch(e=>notice("Không mở được PDF trong Lumina. "+e.message,true));
