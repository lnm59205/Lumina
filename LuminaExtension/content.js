(function () {
  if (window.__luminaExtLoaded) return;
  window.__luminaExtLoaded = true;

  // Only handle a top-level PDF document. Leave embeds, downloads and
  // normal HTML (even when its address ends in .pdf) to the browser.
  if (document.contentType === "application/pdf") {
    if (window !== window.top || !/^(https?:|file:)$/.test(location.protocol)) return;
    const reader = chrome.runtime.getURL("reader.html");
    const origin = new URL(reader).origin;
    let frame, key, state = { active:false }, ready = false, pending;
    function unmount() {
      frame?.remove();
      frame = null;
      ready = false;
      pending = undefined;
      state = { active:false };
    }
    function mount() {
      if (frame?.isConnected) return;
      key = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
      frame = document.createElement("iframe");
      frame.title = "Lumina PDF";
      frame.id = "__lumina_pdf";
      frame.src = reader + "#" + key;
      frame.style.cssText = "position:fixed!important;inset:0!important;width:100%!important;height:100%!important;z-index:2147483647!important;border:0!important;background:#edf1f7!important";
      document.documentElement.append(frame);
    }
    function send(msg) {
      if (!ready) { pending=msg; return; }
      frame.contentWindow.postMessage({ key, command:msg },origin);
    }
    window.addEventListener("message", e=>{
      if (!frame || e.source!==frame.contentWindow || e.origin!==origin || e.data?.key!==key) return;
      if (e.data.native) return unmount();
      if (e.data.state) state=e.data.state;
      if (e.data.ready) {
        ready=true;
        frame.focus();
        if(pending)send(pending);
        pending=undefined;
      }
    });
    chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
      if(msg?.type==="PDF_SOURCE"){
        if(frame && msg.key===key)reply({url:location.href});
        return;
      }
      if(msg?.type==="GET_STATE"){reply({...state,pdf:true,mounted:!!frame});return;}
      if(msg?.type==="PDF_OPEN"){mount();reply({ok:true});return;}
      if(["TOGGLE_LIVE","START_LIVE","STOP_LIVE","RETRY"].includes(msg?.type)){
        if(!frame && msg.type!=="STOP_LIVE") mount();
        if(frame)send(msg);
        reply({active:msg.type==="TOGGLE_LIVE"?!state.active:msg.type==="START_LIVE"});
      }
    });
    chrome.storage.local.get({pdfAuto:true},cfg=>{if(cfg.pdfAuto) mount();});
    chrome.storage.onChanged.addListener((changes,area)=>{
      if(area==="local"&&changes.pdfAuto)changes.pdfAuto.newValue?mount():unmount();
    });
    return;
  }

  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "CODE", "PRE",
    "KBD", "SAMP", "VAR", "SVG", "CANVAS", "MATH", "IFRAME", "VIDEO",
    "AUDIO", "SELECT", "OPTION", "HEAD", "META", "LINK", "TITLE", "OBJECT", "EMBED"
  ]);

  const INLINE_TAGS = new Set(["A", "STRONG", "B", "EM", "I", "U", "S", "SPAN", "SMALL", "MARK", "SUB", "SUP", "ABBR", "CITE", "Q", "TIME", "BDI", "DFN"]);

  const BLOCK_TAGS = new Set([
    "P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE",
    "TD", "TH", "FIGCAPTION", "DD", "DT", "SUMMARY"
  ]);

  const FALLBACK_TAGS = new Set([
    ...BLOCK_TAGS, ...INLINE_TAGS, "LABEL", "BUTTON", "DIV", "YT-FORMATTED-STRING", "YT-ATTRIBUTED-STRING"
  ]);

  // Uniquely Vietnamese diacritics/letters (NOT shared with Czech, Spanish, French, Portuguese, Italian, Hungarian...)
  const VI_UNIQUE_RE = /[ăđơưảạằắẳẵặầấẩẫậẻẹềếểễệỉịỏọồốổỗộờớởỡợủụừứửữựỳỷỹỵ]/i;
  // Letters belonging to other Latin languages — if present, text is definitely NOT Vietnamese
  const NON_VI_LATIN_RE = /[čřšžěůňťďłńśźżćęąñçßäöüøåæœőűșțğıİŞ]/i;
  // Common unambiguous Vietnamese function words (fallback when only á/à/é/è/ó/ò/í/ì/ú/ù appear)
  const VI_COMMON_WORDS_RE = /(?:^|\s)(là|và|của|có|không|được|một|người|này|trong|với|cho|những|như|khi|đã|từ|trên|thì|sẽ|cũng|rất|đang|bạn|tôi|chúng)(?=$|\s|[,.!?;:)])/i;

  function isLikelyVietnamese(s) {
    if (!s) return false;
    if (NON_VI_LATIN_RE.test(s)) return false;
    if (VI_UNIQUE_RE.test(s)) return true;
    const commonMatches = s.match(new RegExp(VI_COMMON_WORDS_RE.source, "gi"));
    return !!(commonMatches && commonMatches.length >= 2);
  }
  const HAS_LETTER_RE = /\p{L}/u;
  const URL_OR_NUM_RE = /^[\d\s.,:%$€£¥₫+\-*/=<>()[\]{}|\\/_#@!?'"`~^&;]+$/;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  let active = false;
  let tgtLang = "vi";
  let displayMode = "replace"; // "replace" | "bilingual"
  let smartGlossary = true;
  let showFloatingBtn = true;
  let selectionTranslate = false;
  let sessionId = 0;
  let selTipEl = null;
  let selReqSeq = 0;

  let observedEls = new Set();
  let batchQueue = [];
  let flushTimer = null;
  let io = null;
  let mo = null;
  let styleEl = null;
  let floatWrap = null;
  let floatBtn = null;

  function isContextValid() {
    return typeof chrome !== "undefined" && !!chrome.runtime && !!chrome.runtime.id;
  }

  function ensureStyles() {
    if (styleEl && styleEl.isConnected) return;
    styleEl = document.createElement("style");
    styleEl.id = "__lumina_ext_style";
    styleEl.textContent = `
      .lumina-vi-font {
        font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif !important;
        font-feature-settings: normal !important;
        font-variant-ligatures: normal !important;
        letter-spacing: normal !important;
      }
      .lumina-bi-tr {
        display: block !important;
        margin-top: 4px !important;
        font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif !important;
        font-feature-settings: normal !important;
        letter-spacing: normal !important;
        font-size: 0.93em !important;
        line-height: 1.5 !important;
        opacity: 0.88 !important;
        border-left: 2px solid rgba(59, 130, 246, 0.58) !important;
        padding-left: 8px !important;
        font-weight: 400 !important;
        text-align: left !important;
      }
      .lumina-bi-tr code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important;
        font-size: 0.92em !important;
        padding: 1px 4px !important;
        border-radius: 4px !important;
        background: rgba(128, 128, 128, 0.14) !important;
      }
      #__lumina_float_wrap {
        position: fixed !important;
        z-index: 2147483647 !important;
        width: 52px !important;
        height: 52px !important;
        right: 16px;
        top: 50%;
        transform: translateY(-50%);
        user-select: none !important;
        touch-action: none !important;
        font-family: "Segoe UI", system-ui, sans-serif !important;
      }
      #__lumina_float_btn {
        width: 52px !important;
        height: 52px !important;
        border-radius: 16px !important;
        background: rgba(255, 255, 255, 0.94) !important;
        backdrop-filter: blur(12px) !important;
        -webkit-backdrop-filter: blur(12px) !important;
        color: #111827 !important;
        border: 1.5px solid rgba(24, 24, 27, 0.14) !important;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08) !important;
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 2px !important;
        cursor: grab !important;
        padding: 0 !important;
        margin: 0 !important;
        transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease, transform 0.12s ease !important;
      }
      #__lumina_float_btn:active {
        cursor: grabbing !important;
        transform: scale(0.96) !important;
      }
      #__lumina_float_btn .lm-dot {
        width: 8px !important;
        height: 8px !important;
        border-radius: 50% !important;
        background: #9ca3af !important;
        transition: background 0.15s ease, box-shadow 0.15s ease !important;
      }
      #__lumina_float_btn .lm-label {
        font-size: 11px !important;
        font-weight: 800 !important;
        letter-spacing: 0.04em !important;
        line-height: 1 !important;
        color: inherit !important;
      }
      #__lumina_float_btn.is-live {
        background: #18181b !important;
        color: #ffffff !important;
        border-color: rgba(34, 197, 94, 0.55) !important;
        box-shadow: 0 8px 24px rgba(24, 24, 27, 0.30), 0 0 0 3px rgba(34, 197, 94, 0.18) !important;
      }
      #__lumina_float_btn.is-live .lm-dot {
        background: #22c55e !important;
        box-shadow: 0 0 8px rgba(34, 197, 94, 0.75) !important;
      }
      #__lumina_float_hide {
        position: absolute !important;
        top: -6px !important;
        right: -6px !important;
        width: 19px !important;
        height: 19px !important;
        border-radius: 50% !important;
        border: 1px solid rgba(0, 0, 0, 0.15) !important;
        background: #ffffff !important;
        color: #52525b !important;
        font-size: 12px !important;
        font-weight: 700 !important;
        line-height: 1 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        cursor: pointer !important;
        padding: 0 !important;
        opacity: 0 !important;
        transition: opacity 0.14s ease, background 0.12s ease !important;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15) !important;
      }
      #__lumina_float_wrap:hover #__lumina_float_hide {
        opacity: 1 !important;
      }
      #__lumina_float_hide:hover {
        background: #fef2f2 !important;
        color: #dc2626 !important;
      }
      @media (prefers-color-scheme: dark) {
        #__lumina_float_btn {
          background: rgba(24, 24, 27, 0.92) !important;
          color: #f4f4f5 !important;
          border-color: rgba(255, 255, 255, 0.16) !important;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.48) !important;
        }
        #__lumina_float_btn.is-live {
          background: #0f172a !important;
          border-color: rgba(34, 197, 94, 0.65) !important;
        }
        #__lumina_float_hide {
          background: #27272a !important;
          color: #d4d4d8 !important;
          border-color: #3f3f46 !important;
        }
      }
    `;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  function updateFloatBtnState() {
    if (!floatBtn) return;
    floatBtn.classList.toggle("is-live", active);
    floatBtn.title = active
      ? "Đang dịch trực tiếp — Bấm để dừng & khôi phục (Kéo để di chuyển)"
      : "Bấm để bật dịch trực tiếp LIVE (Kéo để di chuyển)";
  }

  function applyFloatPos(pos) {
    if (!floatWrap) return;
    if (pos && typeof pos.x === "number" && typeof pos.y === "number") {
      const maxX = Math.max(8, window.innerWidth - 60);
      const maxY = Math.max(8, window.innerHeight - 60);
      const x = Math.min(maxX, Math.max(8, pos.x));
      const y = Math.min(maxY, Math.max(8, pos.y));
      floatWrap.style.left = `${x}px`;
      floatWrap.style.top = `${y}px`;
      floatWrap.style.right = "auto";
      floatWrap.style.transform = "none";
    } else {
      floatWrap.style.left = "auto";
      floatWrap.style.right = "16px";
      floatWrap.style.top = "50%";
      floatWrap.style.transform = "translateY(-50%)";
    }
  }

  function hideFloatingButton() {
    if (floatWrap && floatWrap.isConnected) floatWrap.remove();
    floatWrap = null;
    floatBtn = null;
  }

  function showFloatingButton() {
    if (window !== window.top) return;
    if (!showFloatingBtn) {
      hideFloatingButton();
      return;
    }
    ensureStyles();
    if (floatWrap && floatWrap.isConnected) {
      updateFloatBtnState();
      return;
    }

    floatWrap = document.createElement("div");
    floatWrap.id = "__lumina_float_wrap";
    floatWrap.setAttribute("data-lumina-ui", "1");
    floatWrap.setAttribute("translate", "no");

    floatBtn = document.createElement("button");
    floatBtn.id = "__lumina_float_btn";
    floatBtn.type = "button";
    const dot = document.createElement("span");
    dot.className = "lm-dot";
    const label = document.createElement("span");
    label.className = "lm-label";
    label.textContent = "LIVE";
    floatBtn.append(dot, label);

    const hideBtn = document.createElement("button");
    hideBtn.id = "__lumina_float_hide";
    hideBtn.type = "button";
    hideBtn.title = "Ẩn nút LIVE (bật lại trong popup extension)";
    hideBtn.textContent = "×";
    hideBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      showFloatingBtn = false;
      hideFloatingButton();
      try {
        if (isContextValid()) chrome.storage.local.set({ showFloatingBtn: false });
      } catch {}
    });

    // Pointer drag vs click detection
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    floatBtn.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      const r = floatWrap.getBoundingClientRect();
      origLeft = r.left;
      origTop = r.top;
      floatBtn.setPointerCapture(e.pointerId);
    });

    floatBtn.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      const maxX = Math.max(8, window.innerWidth - 60);
      const maxY = Math.max(8, window.innerHeight - 60);
      const nx = Math.min(maxX, Math.max(8, origLeft + dx));
      const ny = Math.min(maxY, Math.max(8, origTop + dy));
      floatWrap.style.left = `${nx}px`;
      floatWrap.style.top = `${ny}px`;
      floatWrap.style.right = "auto";
      floatWrap.style.transform = "none";
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      try { floatBtn.releasePointerCapture(e.pointerId); } catch {}
      if (moved) {
        const r = floatWrap.getBoundingClientRect();
        try {
          if (isContextValid()) {
            chrome.storage.local.set({ floatPos: { x: Math.round(r.left), y: Math.round(r.top) } });
          }
        } catch {}
      } else {
        // Clean click -> toggle LIVE
        chrome.runtime.sendMessage({ type: "LIVE_ALL", enabled: !active });
      }
    };
    floatBtn.addEventListener("pointerup", endDrag);
    floatBtn.addEventListener("pointercancel", endDrag);

    floatWrap.appendChild(floatBtn);
    floatWrap.appendChild(hideBtn);
    document.documentElement.appendChild(floatWrap);
    updateFloatBtnState();

    try {
      if (isContextValid()) {
        chrome.storage.local.get({ floatPos: null }, (res) => {
          if (!isContextValid() || chrome.runtime.lastError) return;
          applyFloatPos(res?.floatPos || null);
        });
      }
    } catch {}
  }

  function isSkippedElement(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.classList?.contains("ytp-caption-window-container") || SKIP_TAGS.has(cur.tagName)) return true;
      if (cur.isContentEditable) return true;
      if (
        cur.getAttribute &&
        (cur.getAttribute("translate") === "no" ||
          cur.hasAttribute("data-lumina-bi") ||
          cur.hasAttribute("data-lumina-ui"))
      ) {
        return true;
      }
      if (cur.classList && (cur.classList.contains("notranslate") || cur.classList.contains("lumina-bi-tr"))) {
        return true;
      }
      cur = cur.parentElement || cur.getRootNode()?.host;
    }
    return false;
  }

  function isInsideNavChrome(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const tag = cur.tagName;
      if (tag === "NAV" || tag === "HEADER") return true;
      const role = cur.getAttribute && cur.getAttribute("role");
      if (role === "navigation" || role === "tablist" || role === "menubar") return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function hasDirectText(el) {
    for (let i = 0; i < el.childNodes.length; i++) {
      const c = el.childNodes[i];
      if (c.nodeType === 3 && c.nodeValue && c.nodeValue.trim().length >= 2) {
        return true;
      }
    }
    return false;
  }

  function isTranslatableText(raw) {
    if (!raw) return false;
    const s = raw.trim();
    if (s.length < 2) return false;
    if (URL_OR_NUM_RE.test(s)) return false;
    if (!HAS_LETTER_RE.test(s)) return false;
    if (/^(https?:\/\/|www\.)/i.test(s)) return false;
    if (EMAIL_RE.test(s)) return false;
    if (tgtLang === "vi" && isLikelyVietnamese(s)) return false;
    return true;
  }

  const originals = new Map();
  const bilingual = new Map();
  let versions = new WeakMap();
  const visible = new Set();
  const delayed = new Map();
  const failed = new Set();
  const selector = [...FALLBACK_TAGS].join(",");
  const blocks = [...BLOCK_TAGS].join(",");
  // Chat apps often use plain divs instead of paragraphs. Limit bilingual
  // inserts to message bodies, never the whole feed, editor or toolbar.
  const messages = [
    'div[id^="message-content-"]', '[data-message-author-role] div.whitespace-pre-wrap',
    'div[data-ad-preview="message"]', '[role="article"] div[dir="auto"]',
    '[role="log"] div[dir="auto"]', 'div.text-message__text', 'div.chat-item__text'
  ].join(",");
  let errorMessage = "";
  let inflight = 0;

  function owner(el) {
    if (!el || isSkippedElement(el)) return null;
    const block = el.closest(blocks);
    if (displayMode === "bilingual") {
      if (block) return !isInsideNavChrome(block) && !block.querySelector(blocks) ? block : null;
      const message = el.closest(messages);
      if (!message || isInsideNavChrome(message) || message.closest('button,a,[role="button"],[role="textbox"]')) return null;
      if (message.querySelector(blocks + "," + messages + ",input,textarea,button,[contenteditable=true]")) return null;
      return message;
    }
    if (block && !block.querySelector(blocks + ",div,button,label")) return block;
    return el.closest(selector);
  }

  function readNode(node) {
    const old = originals.get(node);
    return old && old.output === node.data ? old.input : node.data;
  }

  function restoreNode(node) {
    const old = originals.get(node);
    if (!old) return;
    originals.delete(node);
    if (node.data === old.output) node.data = old.input;
    else if (old.output && node.data.startsWith(old.output)) {
      // appendData() extends the displayed translation. Keep the new suffix
      // alongside the source so retranslation and Stop use the complete text.
      node.data = old.input + node.data.slice(old.output.length);
    }
    const parent = old.parent;
    if (![...parent.childNodes].some(child => originals.has(child))) parent.classList.remove("lumina-vi-font");
  }

  function clearBi(el) {
    const span = bilingual.get(el);
    if (span) {
      bilingual.delete(el);
      span.remove();
    }
  }

  function cancel(el) {
    versions.delete(el);
    clearTimeout(delayed.get(el));
    delayed.delete(el);
    failed.delete(el);
  }

  function enqueue(el, version, text, apply) {
    batchQueue.push({ el, version, text, apply });
    if (!flushTimer) flushTimer = setTimeout(flushBatches, 30);
  }

  function collect(el) {
    if (!active || !el.isConnected || owner(el) !== el) return;
    const version = {};
    versions.set(el, version);
    const direct = displayMode === "replace" && (!BLOCK_TAGS.has(el.tagName) || el.querySelector(blocks + ",div,button,label"));
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(n) {
        if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        return direct && FALLBACK_TAGS.has(n.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
    });
    const parts = [];
    const codes = [];
    const sentence = [];
    for (let node; (node = walker.nextNode());) {
      const parent = node.parentElement;
      if (!parent || !node.data.trim()) continue;
      if (parent.closest("code")) {
        const code = parent.closest("code");
        if (displayMode === "bilingual" && !isSkippedElement(code.parentElement) && !codes.includes(code)) {
          sentence.push("[[C" + codes.length + "]]");
          codes.push(code);
        }
        continue;
      }
      if (owner(parent) !== el) continue;
      const raw = readNode(node);
      parts.push({ node, raw, before: node.data });
      sentence.push(raw.trim());
    }

    if (displayMode === "bilingual") {
      const text = sentence.join(" ");
      if (!parts.length || !isTranslatableText(text) || text.length > 1800) return;
      enqueue(el, version, text, tr => {
        if (parts.some(p => !el.contains(p.node) || p.node.data !== p.before) || tr === text) return;
        const span = document.createElement("span");
        span.className = "lumina-bi-tr";
        span.dataset.luminaBi = "1";
        span.translate = false;
        const pieces = tr.split(/\[\[\s*C\s*(\d+)\s*\]\]/i);
        for (let i = 0; i < pieces.length; i++) {
          if (i % 2 === 0) span.append(pieces[i]);
          else {
            const code = document.createElement("code");
            code.textContent = codes[Number(pieces[i])]?.textContent || "";
            span.append(code);
          }
        }
        clearBi(el);
        bilingual.set(el, span);
        el.append(span);
      });
      return;
    }

    function write(p, tr) {
      if (!tr.trim() || p.node.data !== p.before || owner(p.node.parentElement) !== el || !el.contains(p.node)) return;
      const output = p.raw.match(/^\s*/)[0] + tr.trim() + p.raw.match(/\s*$/)[0];
      if (output === p.raw) {
        restoreNode(p.node);
        return;
      }
      const parent = p.node.parentElement;
      originals.set(p.node, { input: p.raw, output, parent });
      p.node.data = output;
      if (tgtLang === "vi") parent.classList.add("lumina-vi-font");
    }

    function separately() {
      for (const p of parts) {
        if (!isTranslatableText(p.raw)) continue;
        const limit = offlineOnly ? 420 : 1400;
        const chunks = p.raw.trim().match(new RegExp("[\\s\\S]{1," + limit + "}(?:\\s+|$)|[\\s\\S]{1," + limit + "}", "gu"));
        const out = [];
        chunks.forEach((str, i) => enqueue(el, version, str.trim(), tr => {
          out[i] = tr + str.match(/\s*$/)[0];
          if (out.filter(Boolean).length === chunks.length) write(p, out.join(""));
        }));
      }
    }

    // Preserve sentence context when possible. Never parse translated markup as HTML.
    const text = parts.map(p => p.raw.trim()).join(" [[L]] ");
    if (offlineOnly || parts.length < 2 || text.length > 1500 || el.querySelector("a,code,br") ||
        parts.some(p => !isTranslatableText(p.raw) || p.raw.includes("[[L]]"))) return separately();
    enqueue(el, version, text, tr => {
      const values = tr.split(/\[\[\s*L\s*\]\]/i);
      if (values.length !== parts.length || values.some(s => !s.trim())) return separately();
      parts.forEach((p, i) => write(p, values[i]));
    });
  }

  function valid(item) {
    return active && item.el.isConnected && versions.get(item.el) === item.version && owner(item.el) === item.el;
  }

  function flushBatches() {
    clearTimeout(flushTimer);
    flushTimer = null;
    if (!active || !isContextValid()) return stop();
    while (batchQueue.length && inflight < 4) {
      const chunk = [];
      let size = 0;
      while (batchQueue.length && chunk.length < 16) {
        const next = batchQueue[0];
        if (chunk.length && size + next.text.length > 2200) break;
        batchQueue.shift();
        if (!valid(next)) continue;
        chunk.push(next);
        size += next.text.length;
      }
      if (!chunk.length) break;
      const id = sessionId;
      inflight++;
      try {
        chrome.runtime.sendMessage({ type: "TRANSLATE_BATCH", texts: chunk.map(x => x.text), tgt: tgtLang, smartGlossary }, resp => {
          const err = chrome.runtime.lastError;
          if (id !== sessionId) return;
          inflight--;
          chunk.forEach((item, i) => {
            if (!valid(item)) return;
            const tr = !err && resp?.ok && resp.results?.[i];
            if (tr) item.apply(tr);
            else {
              if (item.text.includes("[[L]]")) { item.apply(""); return; }
              failed.add(item.el);
              errorMessage = resp?.error || "Mất kết nối dịch vụ dịch.";

            }
          });
          if (!failed.size) errorMessage = "";
          flushBatches();
        });
      } catch { stop(); return; }
    }
  }

  function refresh(el) {
    if (!el || !el.isConnected) return;
    cancel(el);
    clearBi(el);
    if (visible.has(el)) {
      delayed.set(el, setTimeout(() => {
        delayed.delete(el);
        collect(el);
      }, 320));
    } else if (!observedEls.has(el)) {
      observedEls.add(el);
      io.observe(el);
    }
  }

  function retryFailed() {
    for (const el of [...failed]) refresh(el);
  }
  window.addEventListener("online", retryFailed);

  let observedRoots = new WeakSet();
  const observeOptions = { childList: true, subtree: true, characterData: true };
  function observeSubtree(root) {
    if (!active || !root || !root.isConnected) return;
    if (root.nodeType === 3) return refresh(owner(root.parentElement));
    if (!root.querySelectorAll || (root.nodeType === 1 && isSkippedElement(root))) return;
    function visit(el) {
      if (FALLBACK_TAGS.has(el.tagName) && (BLOCK_TAGS.has(el.tagName) || hasDirectText(el) || (displayMode === "bilingual" && el.matches(messages)))) {
        const target = owner(el);
        if (target && !observedEls.has(target)) {
          observedEls.add(target);
          io.observe(target);
        }
      }
      const sr = el.shadowRoot;
      if (sr && !observedRoots.has(sr) && !isSkippedElement(el)) {
        observedRoots.add(sr);
        if (!sr.getElementById("__lumina_ext_sr_style")) {
          const style = document.createElement("style");
          style.id = "__lumina_ext_sr_style";
          style.textContent = ".lumina-bi-tr{display:block!important;border-left:2px solid #6399ef;padding-left:7px;opacity:.9}.lumina-vi-font{font-family:Segoe UI,system-ui,sans-serif!important}";
          sr.append(style);
        }
        mo.observe(sr, observeOptions);
        observeSubtree(sr);
      }
    }
    if (root.nodeType === 1) visit(root);
    for (const el of root.querySelectorAll("*")) visit(el);
  }

  function prune() {
    for (const node of originals.keys()) if (!node.isConnected) restoreNode(node);
    for (const el of bilingual.keys()) if (!el.isConnected) clearBi(el);
    for (const el of observedEls) if (!el.isConnected) {
      cancel(el);
      visible.delete(el);
      observedEls.delete(el);
      io.unobserve(el);
    }
    for (const el of failed) if (!el.isConnected) cancel(el);
    if (!failed.size) errorMessage = "";
    batchQueue = batchQueue.filter(valid);
  }

  let pruneTimer;
  function setupObservers() {
    const id = sessionId;
    observedRoots = new WeakSet();
    io = new IntersectionObserver(entries => {
      if (sessionId !== id) return;
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting && target.isConnected) {
          visible.add(target);
          if (!versions.has(target) && !delayed.has(target)) collect(target);
        } else {
          visible.delete(target);
          clearTimeout(delayed.get(target));
          delayed.delete(target);
        }
      }
    }, { rootMargin: "350px 0px 500px 0px", threshold: 0 });
    mo = new MutationObserver(mutations => {
      if (sessionId !== id) return;
      const dirty = new Set();
      for (const m of mutations) {
        if (m.type === "characterData") {
          const node = m.target;
          if (originals.get(node)?.output === node.data) continue;
          restoreNode(node);
          dirty.add(owner(node.parentElement));
        } else {
          const external = n => !n.hasAttribute?.("data-lumina-bi") && !n.hasAttribute?.("data-lumina-ui");
          if (![...m.addedNodes, ...m.removedNodes].some(external)) continue;
          if (m.removedNodes.length && !pruneTimer) pruneTimer = setTimeout(() => { pruneTimer = null; prune(); }, 500);
          if (m.target.nodeType === 1 && (BLOCK_TAGS.has(m.target.tagName) || m.target.closest(blocks) ||
              (displayMode === "bilingual" && m.target.closest(messages)) || [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 3))) dirty.add(owner(m.target));
          for (const n of m.addedNodes) if (external(n) && n.nodeType === 1) observeSubtree(n);
        }
      }
      dirty.forEach(refresh);
    });
    if (document.body) {
      observeSubtree(document.body);
      mo.observe(document.body, observeOptions);
    }
  }

  function start(opts = {}) {
    const lang = siteLang || opts.tgtLang || tgtLang;
    const mode = opts.displayMode || displayMode;
    const glossary = opts.smartGlossary ?? smartGlossary;
    if (active && lang === tgtLang && mode === displayMode && glossary === smartGlossary) return retryFailed();
    if (active) stop();
    tgtLang = lang;
    displayMode = mode;
    smartGlossary = glossary;
    showFloatingBtn = opts.showFloatingBtn ?? showFloatingBtn;
    active = true;
    sessionId++;
    ensureStyles();
    showFloatingButton();
    updateFloatBtnState();
    setupObservers();
  }

  function stop() {
    active = false;
    hideHover();
    sessionId++;
    clearTimeout(flushTimer);
    clearTimeout(pruneTimer);
    flushTimer = pruneTimer = null;
    delayed.forEach(t => clearTimeout(t));
    delayed.clear();
    failed.clear();
    errorMessage = "";
    inflight = 0;
    batchQueue = [];
    io?.disconnect();
    mo?.disconnect();
    io = mo = null;
    for (const el of visible) versions.delete(el);
    visible.clear();
    for (const node of originals.keys()) restoreNode(node);
    for (const el of bilingual.keys()) clearBi(el);
    observedEls = new Set();
    versions = new WeakMap();
    updateFloatBtnState();
  }

  function isPageAlreadyTargetLang() {
    const raw = (document.documentElement?.getAttribute("lang") || "").trim().toLowerCase();
    if (!raw) return false;
    const htmlBase = raw.split("-")[0];
    const tgtBase = (tgtLang || "vi").toLowerCase().split("-")[0];
    if (tgtBase === "zh" && htmlBase === "zh") {
      return raw === (tgtLang || "").toLowerCase() || raw === "zh" || raw === "zh-hans";
    }
    return htmlBase === tgtBase;
  }

  let selTipStyleEl = null;
  function ensureSelTipStyles() {
    if (selTipStyleEl && selTipStyleEl.isConnected) return;
    selTipStyleEl = document.createElement("style");
    selTipStyleEl.id = "__lumina_sel_style";
    selTipStyleEl.textContent = `
      #__lumina_sel_tip {
        position: fixed !important;
        z-index: 2147483647 !important;
        max-width: 340px !important;
        min-width: 140px !important;
        padding: 10px 12px !important;
        border-radius: 12px !important;
        background: rgba(255, 255, 255, 0.96) !important;
        backdrop-filter: blur(12px) !important;
        -webkit-backdrop-filter: blur(12px) !important;
        color: #111827 !important;
        border: 1px solid rgba(17, 24, 39, 0.14) !important;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.16) !important;
        font-family: "Segoe UI", system-ui, -apple-system, sans-serif !important;
        font-size: 13px !important;
        line-height: 1.5 !important;
        box-sizing: border-box !important;
        text-align: left !important;
      }
      @media (prefers-color-scheme: dark) {
        #__lumina_sel_tip {
          background: rgba(28, 28, 30, 0.96) !important;
          color: #f4f4f5 !important;
          border: 1px solid rgba(255, 255, 255, 0.16) !important;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.48) !important;
        }
      }
      #__lumina_sel_tip .lumina-sel-body {
        word-break: break-word !important;
        white-space: pre-wrap !important;
        margin: 0 !important;
        font-family: "Segoe UI", system-ui, -apple-system, sans-serif !important;
      }
      #__lumina_sel_tip .lumina-sel-loading {
        opacity: 0.65 !important;
        font-style: italic !important;
      }
      #__lumina_sel_tip .lumina-sel-foot {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 8px !important;
        margin-top: 8px !important;
        padding-top: 6px !important;
        border-top: 1px solid rgba(128, 128, 128, 0.18) !important;
      }
      #__lumina_sel_tip .lumina-sel-tag {
        font-size: 11px !important;
        opacity: 0.6 !important;
        font-weight: 600 !important;
        letter-spacing: 0.2px !important;
      }
      #__lumina_sel_tip .lumina-sel-actions {
        display: flex !important;
        align-items: center !important;
        gap: 6px !important;
      }
      #__lumina_sel_tip button {
        appearance: none !important;
        border: 1px solid rgba(128, 128, 128, 0.24) !important;
        background: transparent !important;
        color: inherit !important;
        border-radius: 6px !important;
        padding: 2px 8px !important;
        font-size: 11px !important;
        font-weight: 600 !important;
        font-family: "Segoe UI", system-ui, sans-serif !important;
        cursor: pointer !important;
        line-height: 1.5 !important;
      }
      #__lumina_sel_tip button:hover {
        background: rgba(128, 128, 128, 0.14) !important;
      }
    `;
    (document.head || document.documentElement).appendChild(selTipStyleEl);
  }

  function hideSelTip() {
    selReqSeq++;
    if (selTipEl && selTipEl.isConnected) selTipEl.remove();
    selTipEl = null;
  }

  function positionSelTip(tip, rect) {
    const margin = 10;
    const tipRect = tip.getBoundingClientRect();
    let top = rect.bottom + 8;
    if (top + tipRect.height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - tipRect.height - 8);
    }
    let left = rect.left;
    if (left + tipRect.width > window.innerWidth - margin) {
      left = window.innerWidth - tipRect.width - margin;
    }
    left = Math.max(margin, left);
    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(left)}px`;
  }

  function showSelTip(text, rect) {
    hideHover();
    ensureSelTipStyles();
    hideSelTip();
    const mySeq = ++selReqSeq;

    const tip = document.createElement("div");
    tip.id = "__lumina_sel_tip";
    tip.setAttribute("data-lumina-ui", "1");
    tip.setAttribute("translate", "no");

    const body = document.createElement("div");
    body.className = "lumina-sel-body lumina-sel-loading";
    body.textContent = "Đang dịch...";

    const foot = document.createElement("div");
    foot.className = "lumina-sel-foot";

    const tag = document.createElement("span");
    tag.className = "lumina-sel-tag";
    tag.textContent = `Lumina · ${tgtLang.toUpperCase()}`;

    const actions = document.createElement("div");
    actions.className = "lumina-sel-actions";

    const speakBtn = document.createElement("button");
    speakBtn.type = "button";
    speakBtn.textContent = "Đọc";
    speakBtn.title = "Nghe phát âm bản dịch";
    speakBtn.disabled = true;
    speakBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!("speechSynthesis" in window)) return;
      const val = body.textContent || "";
      if (!val || body.classList.contains("lumina-sel-loading")) return;
      if (window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
        speakBtn.textContent = "Đọc";
        return;
      }
      const utter = new SpeechSynthesisUtterance(val);
      utter.lang = tgtLang === "vi" ? "vi-VN" : tgtLang === "en" ? "en-US" : tgtLang;
      utter.onend = () => { if (speakBtn.isConnected) speakBtn.textContent = "Đọc"; };
      utter.onerror = () => { if (speakBtn.isConnected) speakBtn.textContent = "Đọc"; };
      speakBtn.textContent = "Dừng";
      window.speechSynthesis.speak(utter);
    });

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.textContent = "Sao chép";
    copyBtn.disabled = true;
    copyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const val = body.textContent || "";
      if (!val || body.classList.contains("lumina-sel-loading")) return;
      navigator.clipboard?.writeText(val).then(() => {
        copyBtn.textContent = "Đã chép";
        setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = "Sao chép"; }, 1200);
      }).catch(() => {});
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "✕";
    closeBtn.title = "Đóng (Esc)";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      hideSelTip();
    });

    actions.appendChild(speakBtn);
    actions.appendChild(copyBtn);
    actions.appendChild(closeBtn);
    foot.appendChild(tag);
    foot.appendChild(actions);
    tip.appendChild(body);
    tip.appendChild(foot);
    document.documentElement.appendChild(tip);
    selTipEl = tip;
    positionSelTip(tip, rect);

    if (!isContextValid()) {
      body.classList.remove("lumina-sel-loading");
      body.textContent = "Hãy tải lại trang (F5) để tiếp tục dịch.";
      return;
    }

    try {
      chrome.runtime.sendMessage(
        { type: "TRANSLATE_BATCH", texts: [text], tgt: tgtLang, smartGlossary },
        (resp) => {
          if (mySeq !== selReqSeq || !tip.isConnected) return;
          body.classList.remove("lumina-sel-loading");
          if (chrome.runtime.lastError || !resp?.ok || !Array.isArray(resp.results)) {
            body.textContent = resp?.error || "Không dịch được đoạn này.";
            positionSelTip(tip, rect);
            return;
          }
          const out = (resp.results[0] || "").normalize("NFC").trim();
          body.textContent = out || text;
          copyBtn.disabled = false;
          if ("speechSynthesis" in window) speakBtn.disabled = false;
          positionSelTip(tip, rect);
        }
      );
    } catch {
      if (mySeq === selReqSeq && tip.isConnected) {
        body.classList.remove("lumina-sel-loading");
        body.textContent = "Không dịch được đoạn này.";
      }
    }
  }

  function showMiniToast(msg) {
    ensureSelTipStyles();
    const old = document.getElementById("__lumina_mini_toast");
    if (old) old.remove();
    const t = document.createElement("div");
    t.id = "__lumina_mini_toast";
    t.setAttribute("data-lumina-ui", "1");
    t.textContent = msg;
    t.style.cssText =
      "position:fixed;bottom:22px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
      "background:rgba(24,24,27,0.92);color:#fff;padding:7px 14px;border-radius:999px;" +
      "font-family:'Segoe UI',system-ui,sans-serif;font-size:12.5px;font-weight:600;" +
      "box-shadow:0 8px 24px rgba(0,0,0,0.28);pointer-events:none;";
    document.documentElement.appendChild(t);
    setTimeout(() => { if (t.isConnected) t.remove(); }, 1800);
  }

  function getDeepActiveElement() {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) {
      el = el.shadowRoot.activeElement;
    }
    return el;
  }

  function getEditableTarget(startEl) {
    if (!startEl || startEl.nodeType !== 1) return null;
    if (
      startEl.tagName === "TEXTAREA" ||
      (startEl.tagName === "INPUT" && ["text", "search", "url", "tel", ""].includes((startEl.type || "").toLowerCase()))
    ) {
      return { el: startEl, isTextField: true };
    }
    if (startEl.tagName === "INPUT") return null;
    if (startEl.isContentEditable) {
      const root = startEl.closest?.("[contenteditable='true'], [contenteditable=''], [role='textbox']") || startEl;
      return { el: root, isTextField: false };
    }
    const nested = startEl.closest?.("[contenteditable='true'], [contenteditable=''], [role='textbox']");
    if (nested) return { el: nested, isTextField: false };
    return null;
  }

  function findEditableFromEvent(e) {
    if (e && typeof e.composedPath === "function") {
      const path = e.composedPath();
      if (path[0]?.tagName === "INPUT") return getEditableTarget(path[0]);
      for (let i = 0; i < path.length; i++) {
        const hit = getEditableTarget(path[i]);
        if (hit) return hit;
      }
    }
    return getEditableTarget(e?.target) || getEditableTarget(getDeepActiveElement());
  }

  function translateFocusedInput(targetEl) {
    if (!isContextValid()) {
      showMiniToast("Hãy tải lại trang (F5) để dùng Alt+T");
      return;
    }
    const targetInfo = getEditableTarget(targetEl || getDeepActiveElement());
    if (!targetInfo) return;
    const { el, isTextField } = targetInfo;

    if (el.readOnly || el.disabled || !el.isConnected || (!isTextField && !el.isContentEditable)) return;
    const token = {};
    inputRequests.set(el, token);
    if (!isTextField && el.querySelector("[contenteditable=false],img,video,canvas")) {
      showMiniToast("Ô nhập chứa thẻ đặc biệt. Hãy chọn phần văn bản cần dịch.");
      return;
    }
    const rawVal = isTextField ? el.value : (el.innerText || el.textContent || "");
    const rawText = rawVal.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
    if (!rawText) {
      showMiniToast("Ô nhập đang trống.");
      return;
    }
    if (rawText.length > 1500) {
      showMiniToast("Nội dung quá dài (tối đa 1500 ký tự).");
      return;
    }

    showMiniToast("Đang dịch ô nhập...");
    try {
      chrome.storage.local.get({ inputLang: "en", smartGlossary: true }, (cfg) => {
        if (!isContextValid() || chrome.runtime.lastError) return;
        const target = cfg.inputLang || "en";
        chrome.runtime.sendMessage(
          { type: "TRANSLATE_BATCH", texts: [rawText], tgt: target, smartGlossary: cfg.smartGlossary },
          (resp) => {
            const err = chrome.runtime.lastError;
            if (!el.isConnected || inputRequests.get(el) !== token || el.disabled || el.readOnly || (!isTextField && !el.isContentEditable) ||
                (isTextField ? el.value : (el.innerText || el.textContent || "")) !== rawVal ||
                !(el === getDeepActiveElement() || el.contains(getDeepActiveElement()))) return;
            if (err || !resp?.ok || !Array.isArray(resp.results)) {
              showMiniToast(resp?.error || "Không dịch được nội dung ô nhập.");
              return;
            }
            const out = (resp.results[0] || "").normalize("NFC").trim();
            if (!out || out === rawText) return;
            if (isTextField && el.maxLength >= 0 && out.length > el.maxLength) {
              showMiniToast("Bản dịch vượt giới hạn của ô nhập.");
              return;
            }
            if (isTextField) {
              el.select();
              if (document.execCommand?.("insertText", false, out)) {
                showMiniToast("Đã dịch · Ctrl+Z để hoàn tác");
                return;
              }
              if (el.value !== rawVal || inputRequests.get(el) !== token) return;
              const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
              const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
              if (setter) setter.call(el, out);
              else el.value = out;
              el.dispatchEvent(new Event("input", { bubbles: true }));
              el.dispatchEvent(new Event("change", { bubbles: true }));
            } else {
              el.focus();
              const sel = window.getSelection();
              const range = document.createRange();
              range.selectNodeContents(el);
              sel.removeAllRanges();
              sel.addRange(range);
              const inserted = document.execCommand && document.execCommand("insertText", false, out);
              if (!inserted) {
                showMiniToast("Trình soạn thảo không cho phép thay văn bản.");
                return;
              }
            }
            showMiniToast(`Đã dịch sang ${target.toUpperCase()}`);
          }
        );
      });
    } catch {
      showMiniToast("Hãy tải lại trang (F5) để dùng Alt+T");
    }
  }

  function isEventInsideLuminaUI(e) {
    if (e && typeof e.composedPath === "function") {
      const path = e.composedPath();
      for (let i = 0; i < path.length; i++) {
        const n = path[i];
        if (n && n.nodeType === 1 && n.hasAttribute && n.hasAttribute("data-lumina-ui")) {
          return true;
        }
      }
    }
    return !!(e?.target && e.target.closest && e.target.closest("[data-lumina-ui]"));
  }

  function isSelectableText(raw) {
    if (!raw) return false;
    const s = raw.trim();
    if (s.length < 2 || s.length > 800) return false;
    if (URL_OR_NUM_RE.test(s)) return false;
    if (!HAS_LETTER_RE.test(s)) return false;
    if (/^(https?:\/\/|www\.)/i.test(s)) return false;
    if (EMAIL_RE.test(s)) return false;
    if (tgtLang === "vi" && isLikelyVietnamese(s)) return false;
    return true;
  }

  function getRectFromSelection(sel, fallbackX, fallbackY) {
    try {
      if (sel && sel.rangeCount > 0) {
        const r = sel.getRangeAt(0).getBoundingClientRect();
        if (r && (r.width > 0 || r.height > 0)) return r;
      }
    } catch {}
    if (typeof fallbackX === "number" && typeof fallbackY === "number" && (fallbackX > 0 || fallbackY > 0)) {
      return { left: fallbackX, right: fallbackX, top: fallbackY - 8, bottom: fallbackY + 12, width: 1, height: 20 };
    }
    return null;
  }

  function getSelectionInfo(pathNodes, fallbackX, fallbackY) {
    // 1. Check ShadowRoot.getSelection() along composedPath (covers MSN, Reddit, Fluent/Lit web components)
    const triedRoots = new Set();
    if (Array.isArray(pathNodes)) {
      for (let i = 0; i < pathNodes.length; i++) {
        const n = pathNodes[i];
        const sr = n && n.nodeType === 11 ? n : (n && n.getRootNode ? n.getRootNode() : null);
        if (sr && sr.nodeType === 11 && typeof sr.getSelection === "function" && !triedRoots.has(sr)) {
          triedRoots.add(sr);
          try {
            const s = sr.getSelection();
            if (s && !s.isCollapsed) {
              const txt = s.toString().trim();
              if (txt) {
                const rect = getRectFromSelection(s, fallbackX, fallbackY);
                if (rect) return { text: txt, rect };
              }
            }
          } catch {}
        }
      }
    }

    // 2. Check modern Chromium/Edge getComposedRanges() (selection crossing shadow boundaries)
    try {
      const ws = window.getSelection();
      if (ws) {
        if (!ws.isCollapsed) {
          const txt = ws.toString().trim();
          if (txt) {
            const rect = getRectFromSelection(ws, fallbackX, fallbackY);
            if (rect) return { text: txt, rect };
          }
        }
        if (typeof ws.getComposedRanges === "function") {
          const ranges = ws.getComposedRanges();
          if (ranges && ranges.length > 0) {
            const r = ranges[0];
            if (r && !r.collapsed) {
              const docRange = document.createRange();
              // Fallback text from active root selection if same shadow tree
              const root = r.startContainer?.getRootNode?.();
              if (root && root.nodeType === 11 && typeof root.getSelection === "function") {
                const s = root.getSelection();
                const txt = s ? s.toString().trim() : "";
                if (txt) {
                  const rect = getRectFromSelection(s, fallbackX, fallbackY);
                  if (rect) return { text: txt, rect };
                }
              }
              try {
                if (r.startContainer?.getRootNode?.() === document && r.endContainer?.getRootNode?.() === document) {
                  docRange.setStart(r.startContainer, r.startOffset);
                  docRange.setEnd(r.endContainer, r.endOffset);
                  const txt = docRange.toString().trim();
                  if (txt) {
                    const rect = docRange.getBoundingClientRect();
                    return {
                      text: txt,
                      rect: (rect.width > 0 || rect.height > 0)
                        ? rect
                        : getRectFromSelection(null, fallbackX, fallbackY)
                    };
                  }
                }
              } catch {}
            }
          }
        }
      }
    } catch {}

    // 3. Fallback: walk activeElement's shadow roots
    let cur = document.activeElement;
    while (cur && cur.shadowRoot) {
      const sr = cur.shadowRoot;
      if (typeof sr.getSelection === "function" && !triedRoots.has(sr)) {
        triedRoots.add(sr);
        try {
          const s = sr.getSelection();
          if (s && !s.isCollapsed) {
            const txt = s.toString().trim();
            if (txt) {
              const rect = getRectFromSelection(s, fallbackX, fallbackY);
              if (rect) return { text: txt, rect };
            }
          }
        } catch {}
      }
      cur = sr.activeElement;
    }

    return null;
  }

  window.addEventListener(
    "mouseup",
    (e) => {
      if (!selectionTranslate || !isContextValid()) return;
      if (isEventInsideLuminaUI(e)) return;
      const activeEl = getDeepActiveElement();
      if (
        activeEl &&
        ((activeEl.tagName === "INPUT" && !activeEl.readOnly) ||
          (activeEl.tagName === "TEXTAREA" && !activeEl.readOnly) ||
          activeEl.isContentEditable)
      ) {
        return;
      }
      const pathSnapshot = typeof e.composedPath === "function" ? e.composedPath() : [];
      const cx = e.clientX;
      const cy = e.clientY;
      setTimeout(() => {
        const info = getSelectionInfo(pathSnapshot, cx, cy);
        if (!selectionTranslate || !info || !isSelectableText(info.text)) return;
        showSelTip(info.text, info.rect);
      }, 45);
    },
    true
  );

  window.addEventListener(
    "mousedown",
    (e) => {
      if (selTipEl && !isEventInsideLuminaUI(e)) {
        if ("speechSynthesis" in window) window.speechSynthesis.cancel();
        hideSelTip();
      }
    },
    true
  );

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && selTipEl) {
        if ("speechSynthesis" in window) window.speechSynthesis.cancel();
        hideSelTip();
        return;
      }
      if (!e.repeat && !e.isComposing && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === "KeyT" || (e.key || "").toLowerCase() === "t")) {
        const targetInfo = findEditableFromEvent(e);
        if (targetInfo) {
          e.preventDefault();
          e.stopPropagation();
          translateFocusedInput(targetInfo.el);
        }
      }
    },
    true
  );

  let siteLang = "";
  let defaultLang = "vi";
  let hoverOriginal = true;
  let blocked = false;
  let offlineOnly = false;
  let paragraph;
  let hoverTip;
  const host = location.hostname.toLowerCase();
  const ancestors = Array.from(location.ancestorOrigins || [], origin => {
    try { return new URL(origin).hostname.toLowerCase(); } catch { return ""; }
  });
  const inputRequests = new WeakMap();
  window.addEventListener("input", e => {
    const info = findEditableFromEvent(e);
    if (info) inputRequests.delete(info.el);
  }, true);

  window.addEventListener("contextmenu", e => {
    const el = e.composedPath()[0];
    paragraph = null;
    if (!el?.closest || isSkippedElement(el) || !isContextValid()) return;
    const block = el.closest(blocks) || el.closest(messages) || el.closest(selector);
    if (!block) return;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const parts = [];
    for (let n; (n = walker.nextNode());) {
      if (!isSkippedElement(n.parentElement)) parts.push(readNode(n));
      if (parts.length > 600) break;
    }
    paragraph = { text: parts.join(" ").trim(), x: e.clientX, y: e.clientY };
  }, true);
  function hideHover() {
    hoverTip?.remove();
    hoverTip = null;
  }
  window.addEventListener("mouseout", hideHover, true);
  window.addEventListener("scroll", hideHover, true);
  window.addEventListener("mouseover", e => {
    if (!active || !hoverOriginal || displayMode !== "replace" || selTipEl || !isContextValid()) return;
    const el = e.composedPath()[0];
    if (!el?.childNodes) return;
    const input = [...el.childNodes].map(n => originals.get(n)?.input).filter(Boolean).join(" ").trim();
    if (!input) return;
    hideHover();
    hoverTip = document.createElement("div");
    hoverTip.dataset.luminaUi = "1";
    hoverTip.textContent = input;
    hoverTip.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;max-width:min(420px,90vw);max-height:30vh;overflow:hidden;padding:8px 12px;background:#172033;color:white;border-radius:8px;font:14px/1.5 system-ui;overflow-wrap:anywhere;box-shadow:0 4px 16px #0003";
    document.documentElement.append(hoverTip);
    positionSelTip(hoverTip, el.getBoundingClientRect());
  }, true);

  function sync(cfg) {
    defaultLang = cfg.tgtLang;
    siteLang = Object.hasOwn(cfg.siteLanguages, host) ? cfg.siteLanguages[host] : "";
    const lang = siteLang || defaultLang;
    const reset = offlineOnly !== cfg.offlineOnly;
    offlineOnly = cfg.offlineOnly;
    const prevLang = tgtLang;
    const prevYT = ytSubEnabled;
    const prevBlocked = blocked;
    blocked = [host, ...ancestors].some(name => cfg.neverSites.includes(name));
    selectionTranslate = cfg.selectionTranslate && !blocked;
    hoverOriginal = cfg.hoverOriginal;
    showFloatingBtn = cfg.showFloatingBtn;
    ytSubEnabled = cfg.ytSubEnabled && !blocked;
    if (!hoverOriginal || blocked) hideHover();
    if (!selectionTranslate || lang !== tgtLang || reset) hideSelTip();
    if (blocked && !prevBlocked) stop();
    const restart = active && (reset || cfg.force);
    if (restart) stop();
    if (active || restart) start({ ...cfg, tgtLang: lang });
    else {
      tgtLang = lang;
      displayMode = cfg.displayMode;
      smartGlossary = cfg.smartGlossary;
    }
    if (showFloatingBtn) showFloatingButton();
    else hideFloatingButton();
    if (isYouTubeHost && (reset || prevLang !== lang || prevYT !== ytSubEnabled || cfg.initial)) {
      ytLastRaw = "";
      ytCache.clear();
      ytHideOverlay();
      if (ytSubEnabled) {
        ytEnsureAttached();
        ytScheduleTranslate(false);
      } else {
        ytCapObserver?.disconnect();
        ytCapObserver = ytObservedContainer = null;
      }
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!isContextValid()) return;
    switch (msg?.type) {
      case "PARAGRAPH": {
        const text = msg.text || paragraph?.text;
        if (!text || text.length > 1800) showMiniToast("Hãy chọn đoạn văn từ 1 đến 1800 ký tự.");
        else showSelTip(text, { left: paragraph?.x ?? 16, top: paragraph?.y ?? 16, bottom: paragraph?.y ?? 16 });
        break;
      }
      case "GET_STATE": break;
      case "SET_FLOAT_VISIBLE":
        showFloatingBtn = !!msg.visible;
        if (showFloatingBtn) showFloatingButton();
        else hideFloatingButton();
        break;
      case "SET_SELECTION_TRANSLATE":
        selectionTranslate = !!msg.enabled && !blocked;
        if (!selectionTranslate) hideSelTip();
        break;
      case "START_LIVE":
        if (!blocked || window === window.top) start(msg);
        break;
      case "STOP_LIVE": stop(); break;
      case "RETRY":
        retryFailed();
        if (ytSubEnabled && isYouTubeHost) ytScheduleTranslate(true);
        break;
      case "TOGGLE_LIVE":
        if (window === window.top) chrome.runtime.sendMessage({ type: "LIVE_ALL", enabled: !active });
        break;
      default: return;
    }
    sendResponse({ active, tgtLang, displayMode, smartGlossary, showFloatingBtn, selectionTranslate, errorMessage, blocked, offlineOnly });
  });

  const defaults = {
    autoLive: false, tgtLang: "vi", displayMode: "replace", smartGlossary: true,
    showFloatingBtn: true, selectionTranslate: true, alwaysSites: [], neverSites: [],
    siteLanguages: {}, ytSubEnabled: true, hoverOriginal: true, offlineOnly: false
  };
  let configSeq = 0;
  let initialized = false;
  function loadConfig(force = false) {
    const seq = ++configSeq;
    chrome.storage.local.get(defaults, cfg => {
      if (!isContextValid() || chrome.runtime.lastError || seq !== configSeq) return;
      sync({ ...cfg, initial: !initialized, force });
      if (!initialized && !active && !blocked && (cfg.alwaysSites.includes(host) || (cfg.autoLive && !isPageAlreadyTargetLang()))) start(cfg);
      initialized = true;
    });
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !isContextValid()) return;
    if (Object.keys(changes).some(k => k in defaults || k === "customGlossary" || k === "allowFallback")) {
      loadConfig(!!changes.customGlossary || !!changes.allowFallback);
    }
  });

  // ==================== YouTube Live Dual-Subtitle Translator ====================
  const isYouTubeHost = window === window.top && /(^|\.)youtube\.com$/i.test(location.hostname || "");
  let ytSubEnabled = false;
  let ytStyleEl = null;
  let ytOverlayEl = null;
  let ytTextEl = null;
  let ytCapObserver = null;
  let ytObservedContainer = null;
  let ytLastRaw = "";
  let ytThrottleTimer = null;
  const ytCache = new Map();
  const YT_CACHE_MAX = 800;

  function ytCacheSet(k, v) {
    if (ytCache.has(k)) ytCache.delete(k);
    else if (ytCache.size >= YT_CACHE_MAX) {
      ytCache.delete(ytCache.keys().next().value);
    }
    ytCache.set(k, v);
  }

  function ytEnsureStyles() {
    if (ytStyleEl && ytStyleEl.isConnected) return;
    ytStyleEl = document.createElement("style");
    ytStyleEl.id = "__lumina_yt_sub_style";
    ytStyleEl.textContent = `
      #__lumina_yt_sub {
        position: absolute !important;
        left: 50% !important;
        bottom: 68px !important;
        transform: translateX(-50%) !important;
        z-index: 999999 !important;
        max-width: 86% !important;
        padding: 5px 14px !important;
        border-radius: 6px !important;
        background: rgba(8, 8, 8, 0.82) !important;
        color: #ffffff !important;
        font-family: "Segoe UI", Roboto, system-ui, -apple-system, sans-serif !important;
        font-size: clamp(14px, 1.85vw, 23px) !important;
        font-weight: 600 !important;
        line-height: 1.38 !important;
        text-align: center !important;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9) !important;
        pointer-events: none !important;
        user-select: none !important;
        display: none !important;
        white-space: pre-wrap !important;
        word-break: break-word !important;
        box-sizing: border-box !important;
        transition: bottom 0.14s ease !important;
      }
      .html5-video-player:not(.ytp-autohide) #__lumina_yt_sub {
        bottom: 102px !important;
      }
      #__lumina_yt_sub.is-visible {
        display: inline-block !important;
      }
      .html5-video-player .ytp-caption-window-bottom {
        margin-bottom: 46px !important;
      }
      .html5-video-player:not(.ytp-autohide) .ytp-caption-window-bottom {
        margin-bottom: 62px !important;
      }
      .html5-video-player:has(#__lumina_yt_sub:not(.is-visible)) .ytp-caption-window-bottom {
        margin-bottom: 0 !important;
      }
    `;
    (document.head || document.documentElement).appendChild(ytStyleEl);
  }

  function ytGetPlayer() {
    return (
      document.querySelector("ytd-watch-flexy #movie_player") ||
      document.querySelector("#movie_player") ||
      document.querySelector(".html5-video-player")
    );
  }

  function ytEnsureOverlay() {
    const player = ytGetPlayer();
    if (!player) return false;
    ytEnsureStyles();
    if (ytOverlayEl && ytOverlayEl.isConnected && ytOverlayEl.parentElement === player) {
      return true;
    }
    if (ytOverlayEl && ytOverlayEl.isConnected) ytOverlayEl.remove();
    ytOverlayEl = document.createElement("div");
    ytOverlayEl.id = "__lumina_yt_sub";
    ytOverlayEl.setAttribute("data-lumina-ui", "1");
    ytOverlayEl.setAttribute("translate", "no");
    ytTextEl = document.createElement("span");
    ytOverlayEl.appendChild(ytTextEl);
    player.appendChild(ytOverlayEl);
    return true;
  }

  function ytShowText(txt) {
    if (!ytEnsureOverlay() || !ytTextEl || !ytOverlayEl) return;
    ytTextEl.textContent = txt;
    ytOverlayEl.classList.add("is-visible");
  }

  function ytHideOverlay() {
    ytSeq++;
    if (ytThrottleTimer) {
      clearTimeout(ytThrottleTimer);
      ytThrottleTimer = null;
    }
    if (ytOverlayEl) ytOverlayEl.classList.remove("is-visible");
  }

  function ytReadCurrentCaption() {
    const player = ytGetPlayer();
    if (!player) return "";
    const container = player.querySelector(".ytp-caption-window-container");
    if (!container) return "";
    const segs = container.querySelectorAll(".ytp-caption-segment");
    if (segs && segs.length) {
      const parts = [];
      for (let i = 0; i < segs.length; i++) {
        const t = (segs[i].textContent || "").replace(/\s+/g, " ").trim();
        if (t) parts.push(t);
      }
      const joined = parts.join(" ").replace(/\s+/g, " ").trim();
      if (joined) return joined;
    }
    const win = container.querySelector(".caption-window, .captions-text");
    return win ? (win.textContent || "").replace(/\s+/g, " ").trim() : "";
  }

  let ytSeq = 0;
  function ytScheduleTranslate(force = false) {
    if (!isYouTubeHost || !ytSubEnabled || !isContextValid()) return;
    const raw = ytReadCurrentCaption();
    if (!force && raw === ytLastRaw) return;
    ytLastRaw = raw;
    ytHideOverlay();
    if (!raw || (tgtLang === "vi" && isLikelyVietnamese(raw))) return;
    const seq = ytSeq;
    const key = tgtLang + "|" + raw;
    if (ytCache.has(key)) {
      const out = ytCache.get(key);
      if (out !== raw) ytShowText(out);
      return;
    }
    ytThrottleTimer = setTimeout(() => {
      ytThrottleTimer = null;
      if (seq !== ytSeq || !isContextValid()) return;
      chrome.runtime.sendMessage({ type: "TRANSLATE_BATCH", texts: [raw], tgt: tgtLang, smartGlossary: false }, resp => {
        const err = chrome.runtime.lastError;
        if (seq !== ytSeq || !ytSubEnabled || !isContextValid() || raw !== ytReadCurrentCaption()) return;
        const out = !err && resp?.ok && resp.results?.[0]?.trim();
        if (!out) {
          errorMessage = resp?.error || "Không dịch được phụ đề.";
          return;
        }
        if (!failed.size) errorMessage = "";
        ytCacheSet(key, out);
        if (out !== raw) ytShowText(out);
      });
    }, 100);
  }

  function ytEnsureAttached() {
    if (!ytSubEnabled || !isYouTubeHost || !isContextValid()) return;
    const player = ytGetPlayer();
    if (!player) return;
    const container = player.querySelector(".ytp-caption-window-container");
    if (!container) return;
    if (ytObservedContainer === container && ytCapObserver) return;

    if (ytCapObserver) ytCapObserver.disconnect();
    ytObservedContainer = container;
    ytEnsureOverlay();
    ytCapObserver = new MutationObserver(() => {
      if (ytSubEnabled) ytScheduleTranslate(false);
    });
    ytCapObserver.observe(container, { childList: true, subtree: true, characterData: true });
    if (ytSubEnabled) ytScheduleTranslate(true);
  }

  loadConfig();
  if (isYouTubeHost) {
    window.addEventListener("yt-navigate-finish", () => {
      ytLastRaw = "";
      ytCapObserver?.disconnect();
      ytCapObserver = null;
      ytHideOverlay();
      ytObservedContainer = null;
      setTimeout(ytEnsureAttached, 500);
    });
    // Light watchdog also catches newly appearing captions or re-rendered player containers
    setInterval(() => {
      if (isContextValid() && ytSubEnabled) {
        ytEnsureAttached();
        if (ytReadCurrentCaption() !== ytLastRaw) {
          ytScheduleTranslate(false);
        }
      }
    }, 500);
  }
})();
