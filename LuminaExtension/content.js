(function () {
  if (window.__luminaExtLoaded) return;
  window.__luminaExtLoaded = true;

  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "CODE", "PRE",
    "KBD", "SAMP", "VAR", "SVG", "CANVAS", "MATH", "IFRAME", "VIDEO",
    "AUDIO", "SELECT", "OPTION", "HEAD", "META", "LINK", "TITLE", "OBJECT", "EMBED"
  ]);

  const INLINE_TAGS = new Set([
    "A", "STRONG", "B", "EM", "I", "U", "S", "SPAN", "SMALL", "MARK",
    "SUB", "SUP", "ABBR", "CITE", "Q", "TIME", "BDI", "DFN"
  ]);

  const BLOCK_TAGS = new Set([
    "P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE",
    "TD", "TH", "FIGCAPTION", "DD", "DT", "SUMMARY"
  ]);

  const FALLBACK_TAGS = new Set([
    ...BLOCK_TAGS, ...INLINE_TAGS, "LABEL", "BUTTON", "DIV"
  ]);

  const VI_DIACRITIC_RE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
  const VI_DIACRITIC_GLOBAL_RE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/gi;
  const HAS_LETTER_RE = /[A-Za-z\u00C0-\u024F\u0400-\u04FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;
  const URL_OR_NUM_RE = /^[\d\s.,:%$€£¥₫+\-*/=<>()[\]{}|\\/_#@!?'"`~^&;]+$/;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  let active = false;
  let tgtLang = "vi";
  let displayMode = "replace"; // "replace" | "bilingual"
  let smartGlossary = true;
  let showFloatingBtn = true;
  let selectionTranslate = true;
  let sessionId = 0;
  let selTipEl = null;
  let selReqSeq = 0;

  // Restore maps
  const origTextMap = new WeakMap();
  const translatedNodes = new Set();
  const origBlockHtmlMap = new WeakMap();
  const translatedBlocks = new Set();

  let queuedOrDoneNodes = new WeakSet();
  let observedEls = new WeakSet();
  let doneBlocks = new WeakSet();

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
    floatBtn.innerHTML = `<span class="lm-dot"></span><span class="lm-label">LIVE</span>`;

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
        if (active) stop();
        else start({ tgtLang, displayMode, smartGlossary });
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
      if (SKIP_TAGS.has(cur.tagName)) return true;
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
      cur = cur.parentElement;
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

  function isInsideTranslatedBlock(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (doneBlocks.has(cur)) return true;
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
    if (tgtLang === "vi" && VI_DIACRITIC_RE.test(s)) {
      const viCount = (s.match(VI_DIACRITIC_GLOBAL_RE) || []).length;
      if (viCount >= 2 || (s.length <= 20 && viCount >= 1)) return false;
    }
    return true;
  }

  function isSimpleInlineBlock(el) {
    if (!el || !el.childNodes || el.childNodes.length === 0) return false;
    for (let i = 0; i < el.childNodes.length; i++) {
      const c = el.childNodes[i];
      if (c.nodeType === 3) continue;
      if (c.nodeType !== 1) return false;
      if (c.tagName === "CODE") continue;
      if (!INLINE_TAGS.has(c.tagName)) return false;
      if (c.querySelector && c.querySelector("div,p,ul,ol,li,table,h1,h2,h3,h4,h5,h6,svg,img,button,input")) {
        return false;
      }
    }
    return true;
  }

  function serializeBlockForTranslation(el, stripInlineWrappers = false) {
    const wrappers = [];
    const frozenCodes = [];
    let out = "";

    function walkChildren(parent) {
      for (let i = 0; i < parent.childNodes.length; i++) {
        const c = parent.childNodes[i];
        if (c.nodeType === 3) {
          out += c.nodeValue;
        } else if (c.nodeType === 1) {
          if (c.tagName === "CODE") {
            const cIdx = frozenCodes.length;
            frozenCodes.push(c.outerHTML);
            out += `[[C${cIdx}]]`;
          } else if (INLINE_TAGS.has(c.tagName)) {
            if (stripInlineWrappers) {
              walkChildren(c);
            } else {
              const wIdx = wrappers.length;
              wrappers.push(c.cloneNode(false));
              out += `[[${wIdx}]]`;
              walkChildren(c);
              out += `[[/${wIdx}]]`;
            }
          } else {
            return false;
          }
        }
      }
      return true;
    }

    if (!walkChildren(el)) return null;
    const cleaned = out.replace(/\s+/g, " ").trim();
    if (!cleaned || cleaned.length > 1800) return null;
    return { text: cleaned, wrappers, frozenCodes };
  }

  function rebuildBlockFromTranslated(trText, wrappers, frozenCodes) {
    for (let i = 0; i < wrappers.length; i++) {
      const openRe = new RegExp(`\\[\\[\\s*${i}\\s*\\]\\]`);
      const closeRe = new RegExp(`\\[\\[\\s*\\/\\s*${i}\\s*\\]\\]`);
      if (!openRe.test(trText) || !closeRe.test(trText)) return null;
    }
    for (let i = 0; i < frozenCodes.length; i++) {
      const cRe = new RegExp(`\\[\\[\\s*C\\s*${i}\\s*\\]\\]`, "i");
      if (!cRe.test(trText)) return null;
    }

    const tokenRe = /\[\[\s*(\/?\d+|C\d+)\s*\]\]/gi;
    const root = document.createDocumentFragment();
    const stack = [root];
    let lastIndex = 0;
    let match;

    while ((match = tokenRe.exec(trText)) !== null) {
      if (match.index > lastIndex) {
        stack[stack.length - 1].appendChild(
          document.createTextNode(trText.slice(lastIndex, match.index))
        );
      }
      const tok = match[1];
      if (/^C\d+$/i.test(tok)) {
        const cIdx = parseInt(tok.slice(1), 10);
        const tpl = document.createElement("template");
        tpl.innerHTML = frozenCodes[cIdx] || "";
        stack[stack.length - 1].appendChild(tpl.content);
      } else if (tok.startsWith("/")) {
        if (stack.length > 1) stack.pop();
      } else {
        const wIdx = parseInt(tok, 10);
        const clone = wrappers[wIdx]?.cloneNode(false);
        if (clone) {
          stack[stack.length - 1].appendChild(clone);
          stack.push(clone);
        }
      }
      lastIndex = tokenRe.lastIndex;
    }

    if (lastIndex < trText.length) {
      stack[stack.length - 1].appendChild(
        document.createTextNode(trText.slice(lastIndex))
      );
    }
    return root;
  }

  function applyViFontIfNeeded(el) {
    if (tgtLang === "vi" && el && el.classList) {
      ensureStyles();
      el.classList.add("lumina-vi-font");
    }
  }

  function queueFallbackTextNodes(rootEl) {
    if (!rootEl || isSkippedElement(rootEl)) return;
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (queuedOrDoneNodes.has(node)) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p || isSkippedElement(p)) return NodeFilter.FILTER_REJECT;
        if (!isTranslatableText(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let n;
    while ((n = walker.nextNode())) {
      queuedOrDoneNodes.add(n);
      if (!origTextMap.has(n)) origTextMap.set(n, n.nodeValue);
      batchQueue.push({ kind: "text", node: n, text: n.nodeValue.trim(), raw: n.nodeValue });
    }
    if (batchQueue.length > 0) scheduleFlush();
  }

  function collectReplaceBlockOrText(el) {
    if (!el || !el.isConnected || isSkippedElement(el)) return;
    if (isInsideTranslatedBlock(el)) return;

    if (BLOCK_TAGS.has(el.tagName) && isSimpleInlineBlock(el)) {
      const fullText = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
      if (!isTranslatableText(fullText)) return;

      const hasInlineChild = el.children && el.children.length > 0;
      if (hasInlineChild) {
        const serialized = serializeBlockForTranslation(el, false);
        if (serialized) {
          doneBlocks.add(el);
          if (!origBlockHtmlMap.has(el)) origBlockHtmlMap.set(el, el.innerHTML);
          batchQueue.push({
            kind: "block",
            el,
            text: serialized.text,
            wrappers: serialized.wrappers,
            frozenCodes: serialized.frozenCodes
          });
          scheduleFlush();
          return;
        }
      }
    }

    for (let i = 0; i < el.childNodes.length; i++) {
      const node = el.childNodes[i];
      if (node.nodeType !== 3) continue;
      if (queuedOrDoneNodes.has(node)) continue;
      if (!isTranslatableText(node.nodeValue)) continue;
      queuedOrDoneNodes.add(node);
      if (!origTextMap.has(node)) origTextMap.set(node, node.nodeValue);
      batchQueue.push({ kind: "text", node, text: node.nodeValue.trim(), raw: node.nodeValue });
    }
    if (batchQueue.length > 0) scheduleFlush();
  }

  function collectBilingualBlock(el) {
    if (!el || !el.isConnected || doneBlocks.has(el) || isSkippedElement(el)) return;
    // Skip nav/header/sidebar chrome in bilingual mode so menus never break side-by-side!
    if (isInsideNavChrome(el)) return;
    if (el.querySelector && el.querySelector(".lumina-bi-tr")) return;
    if (el.querySelector && el.querySelector("p, li, h1, h2, h3, h4, h5, h6, blockquote, table")) return;
    const rawText = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    if (!isTranslatableText(rawText) || rawText.length > 1500) return;

    // Preserve <code> blocks (e.g., `POST /v1/products/...`) instead of translating them!
    const hasCode = el.querySelector && !!el.querySelector("code");
    if (hasCode && isSimpleInlineBlock(el)) {
      const serialized = serializeBlockForTranslation(el, true);
      if (serialized) {
        doneBlocks.add(el);
        batchQueue.push({
          kind: "bi",
          el,
          text: serialized.text,
          frozenCodes: serialized.frozenCodes
        });
        scheduleFlush();
        return;
      }
    }

    doneBlocks.add(el);
    batchQueue.push({ kind: "bi", el, text: rawText, frozenCodes: [] });
    scheduleFlush();
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(flushBatches, 30);
  }

  function flushBatches() {
    flushTimer = null;
    if (!active || batchQueue.length === 0) return;
    if (!isContextValid()) {
      stop();
      return;
    }

    const BATCH_SIZE = 16;
    const MAX_CHARS = 2200;

    while (batchQueue.length > 0) {
      const chunk = [];
      let chars = 0;
      while (batchQueue.length > 0 && chunk.length < BATCH_SIZE) {
        const item = batchQueue[0];
        if (chunk.length > 0 && chars + item.text.length > MAX_CHARS) break;
        batchQueue.shift();
        chunk.push(item);
        chars += item.text.length;
      }
      if (chunk.length === 0) break;

      const mySession = sessionId;
      const texts = chunk.map((it) => it.text);
      try {
        chrome.runtime.sendMessage(
          { type: "TRANSLATE_BATCH", texts, tgt: tgtLang, smartGlossary },
          (resp) => {
            if (!isContextValid() || chrome.runtime.lastError || !resp?.ok || !active || mySession !== sessionId) {
              return;
            }
            const results = resp.results || [];
            for (let i = 0; i < chunk.length; i++) {
              const tr = (results[i] || "").trim();
              const it = chunk[i];
              if (!tr || tr.toLowerCase() === it.text.toLowerCase()) continue;

              if (it.kind === "block") {
                const el = it.el;
                if (!el || !el.isConnected) continue;
                const frag = rebuildBlockFromTranslated(tr, it.wrappers, it.frozenCodes);
                if (frag) {
                  el.replaceChildren(frag);
                  applyViFontIfNeeded(el);
                  translatedBlocks.add(el);
                } else {
                  doneBlocks.delete(el);
                  queueFallbackTextNodes(el);
                }
              } else if (it.kind === "text") {
                const node = it.node;
                if (!node || !node.isConnected) continue;
                const orig = origTextMap.get(node) || it.raw;
                const lead = (orig.match(/^\s*/) || [""])[0];
                const trail = (orig.match(/\s*$/) || [""])[0];
                node.nodeValue = lead + tr + trail;
                if (node.parentElement) applyViFontIfNeeded(node.parentElement);
                translatedNodes.add(node);
              } else if (it.kind === "bi") {
                const el = it.el;
                if (!el || !el.isConnected || el.querySelector(".lumina-bi-tr")) continue;
                ensureStyles();
                const span = document.createElement("span");
                span.className = "lumina-bi-tr";
                span.setAttribute("data-lumina-bi", "1");
                span.setAttribute("translate", "no");
                if (it.frozenCodes && it.frozenCodes.length > 0) {
                  const frag = rebuildBlockFromTranslated(tr, [], it.frozenCodes);
                  if (frag) span.appendChild(frag);
                  else span.textContent = tr.replace(/\[\[\s*C\s*\d+\s*\]\]/gi, "");
                } else {
                  span.textContent = tr;
                }
                el.appendChild(span);
              }
            }
          }
        );
      } catch {
        stop();
        return;
      }
    }
  }

  function maybeObserveEl(el, targetTags) {
    if (!el || observedEls.has(el) || !targetTags.has(el.tagName)) return;
    if (isSkippedElement(el)) return;
    if (displayMode === "bilingual" && isInsideNavChrome(el)) return;
    if (displayMode === "replace") {
      const isWholeBlock = BLOCK_TAGS.has(el.tagName) && isSimpleInlineBlock(el);
      if (!isWholeBlock && !hasDirectText(el)) return;
    }
    observedEls.add(el);
    io.observe(el);
  }

  function observeSubtree(root) {
    if (!active || !io || !root) return;
    const targetTags = displayMode === "bilingual" ? BLOCK_TAGS : FALLBACK_TAGS;

    if (root.nodeType === 1) {
      if (isSkippedElement(root)) return;
      maybeObserveEl(root, targetTags);
      if (root.querySelectorAll) {
        const selector = Array.from(targetTags).join(",");
        const els = root.querySelectorAll(selector);
        for (let i = 0; i < els.length; i++) {
          maybeObserveEl(els[i], targetTags);
        }
      }
    } else if (root.nodeType === 3 && displayMode === "replace") {
      const p = root.parentElement;
      if (p && !isSkippedElement(p) && !isInsideTranslatedBlock(p)) {
        collectReplaceBlockOrText(p);
      }
    }
  }

  function setupObservers() {
    if (io) io.disconnect();
    if (mo) mo.disconnect();

    io = new IntersectionObserver(
      (entries) => {
        if (!active) return;
        for (let i = 0; i < entries.length; i++) {
          const ent = entries[i];
          if (!ent.isIntersecting) continue;
          const el = ent.target;
          io.unobserve(el);
          if (displayMode === "bilingual") collectBilingualBlock(el);
          else collectReplaceBlockOrText(el);
        }
      },
      { rootMargin: "350px 0px 500px 0px", threshold: 0.01 }
    );

    mo = new MutationObserver((mutations) => {
      if (!active) return;
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === "childList" && m.addedNodes.length) {
          for (let j = 0; j < m.addedNodes.length; j++) {
            const added = m.addedNodes[j];
            if (
              added.nodeType === 1 &&
              added.hasAttribute &&
              (added.hasAttribute("data-lumina-bi") || added.hasAttribute("data-lumina-ui"))
            ) {
              continue;
            }
            observeSubtree(added);
          }
        }
      }
    });

    if (document.body) {
      observeSubtree(document.body);
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }

  function restoreAll() {
    translatedBlocks.forEach((el) => {
      if (el && el.isConnected && origBlockHtmlMap.has(el)) {
        el.innerHTML = origBlockHtmlMap.get(el);
        el.classList.remove("lumina-vi-font");
      }
    });
    translatedBlocks.clear();

    translatedNodes.forEach((node) => {
      if (node && node.isConnected && origTextMap.has(node)) {
        node.nodeValue = origTextMap.get(node);
        if (node.parentElement) node.parentElement.classList.remove("lumina-vi-font");
      }
    });
    translatedNodes.clear();

    document.querySelectorAll("[data-lumina-bi='1']").forEach((el) => el.remove());
  }

  function start(opts = {}) {
    const newLang = opts.tgtLang || tgtLang;
    const newMode = opts.displayMode || displayMode;
    const newGlossary = opts.smartGlossary !== undefined ? opts.smartGlossary : smartGlossary;
    if (opts.showFloatingBtn !== undefined) showFloatingBtn = opts.showFloatingBtn;

    if (active && (newLang !== tgtLang || newMode !== displayMode || newGlossary !== smartGlossary)) {
      stop();
    }
    tgtLang = newLang;
    displayMode = newMode;
    smartGlossary = newGlossary;
    active = true;
    sessionId++;
    batchQueue = [];
    showFloatingButton();
    updateFloatBtnState();
    setupObservers();
  }

  function stop() {
    active = false;
    sessionId++;
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    batchQueue = [];
    if (io) { io.disconnect(); io = null; }
    if (mo) { mo.disconnect(); mo = null; }
    restoreAll();
    updateFloatBtnState();
    queuedOrDoneNodes = new WeakSet();
    observedEls = new WeakSet();
    doneBlocks = new WeakSet();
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
            body.textContent = "Không dịch được đoạn này.";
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

  function getEditableTarget(startEl) {
    if (!startEl || startEl.nodeType !== 1) return null;
    if (
      startEl.tagName === "TEXTAREA" ||
      (startEl.tagName === "INPUT" && ["text", "search", ""].includes((startEl.type || "").toLowerCase()))
    ) {
      return { el: startEl, isTextField: true };
    }
    if (startEl.isContentEditable) {
      const root = startEl.closest?.("[contenteditable='true'], [contenteditable=''], [role='textbox']") || startEl;
      return { el: root, isTextField: false };
    }
    const nested = startEl.closest?.("[contenteditable='true'], [contenteditable=''], [role='textbox']");
    if (nested) return { el: nested, isTextField: false };
    return null;
  }

  function translateFocusedInput(targetEl) {
    if (!isContextValid()) {
      showMiniToast("Hãy tải lại trang (F5) để dùng Alt+T");
      return;
    }
    const targetInfo = getEditableTarget(targetEl || document.activeElement);
    if (!targetInfo) return;
    const { el, isTextField } = targetInfo;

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
            if (chrome.runtime.lastError || !resp?.ok || !Array.isArray(resp.results)) {
              showMiniToast("Không dịch được nội dung ô nhập.");
              return;
            }
            const out = (resp.results[0] || "").normalize("NFC").trim();
            if (!out) return;
            if (isTextField) {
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
                el.textContent = out;
                el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: out }));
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

  document.addEventListener("mouseup", (e) => {
    if (!selectionTranslate || !isContextValid()) return;
    if (e.target && e.target.closest && e.target.closest("[data-lumina-ui]")) return;
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || activeEl.isContentEditable)) {
      return;
    }
    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
      const text = sel.toString().trim();
      if (text.length < 2 || text.length > 800) return;
      if (!isTranslatableText(text)) return;
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      showSelTip(text, rect);
    }, 40);
  });

  document.addEventListener("mousedown", (e) => {
    if (selTipEl && (!e.target || !selTipEl.contains(e.target))) {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      hideSelTip();
    }
  });

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && selTipEl) {
        if ("speechSynthesis" in window) window.speechSynthesis.cancel();
        hideSelTip();
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === "KeyT" || (e.key || "").toLowerCase() === "t")) {
        const targetInfo = getEditableTarget(e.target) || getEditableTarget(document.activeElement);
        if (targetInfo) {
          e.preventDefault();
          e.stopPropagation();
          translateFocusedInput(targetInfo.el);
        }
      }
    },
    true
  );

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!isContextValid()) return;
    if (msg?.type === "GET_STATE") {
      sendResponse({ active, tgtLang, displayMode, smartGlossary, showFloatingBtn, selectionTranslate });
      return;
    }
    if (msg?.type === "SET_FLOAT_VISIBLE") {
      showFloatingBtn = !!msg.visible;
      if (showFloatingBtn) showFloatingButton();
      else hideFloatingButton();
      sendResponse({ showFloatingBtn });
      return;
    }
    if (msg?.type === "SET_SELECTION_TRANSLATE") {
      selectionTranslate = !!msg.enabled;
      if (!selectionTranslate) hideSelTip();
      sendResponse({ selectionTranslate });
      return;
    }
    if (msg?.type === "START_LIVE") {
      start(msg);
      sendResponse({ active: true });
      return;
    }
    if (msg?.type === "STOP_LIVE") {
      stop();
      sendResponse({ active: false });
      return;
    }
    if (msg?.type === "TOGGLE_LIVE") {
      try {
        chrome.storage.local.get(
          { tgtLang: "vi", displayMode: "replace", smartGlossary: true, showFloatingBtn: true, selectionTranslate: true },
          (cfg) => {
            if (!isContextValid() || chrome.runtime.lastError) return;
            if (msg.showFloatingBtn !== undefined) showFloatingBtn = msg.showFloatingBtn;
            selectionTranslate = cfg.selectionTranslate !== false;
            if (active) stop();
            else start(cfg);
            sendResponse({ active });
          }
        );
        return true;
      } catch {
        stop();
      }
    }
  });

  try {
    if (isContextValid()) {
      chrome.storage.local.get(
        {
          autoLive: false,
          tgtLang: "vi",
          displayMode: "replace",
          smartGlossary: true,
          showFloatingBtn: true,
          selectionTranslate: true,
          alwaysSites: [],
          neverSites: []
        },
        (cfg) => {
          if (!isContextValid() || chrome.runtime.lastError) return;
          showFloatingBtn = cfg.showFloatingBtn !== false;
          selectionTranslate = cfg.selectionTranslate !== false;
          if (showFloatingBtn) showFloatingButton();
          if (active) return;
          tgtLang = cfg.tgtLang;
          displayMode = cfg.displayMode;
          smartGlossary = cfg.smartGlossary;
          const host = (location.hostname || "").toLowerCase();
          const neverList = Array.isArray(cfg.neverSites) ? cfg.neverSites : [];
          if (neverList.includes(host)) return;
          const alwaysList = Array.isArray(cfg.alwaysSites) ? cfg.alwaysSites : [];
          const siteAllowed = alwaysList.includes(host);
          if (siteAllowed || (cfg.autoLive && !isPageAlreadyTargetLang())) {
            start(cfg);
          }
        }
      );
    }
  } catch {}
})();
