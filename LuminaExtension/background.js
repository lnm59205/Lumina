const MAX_CACHE = 8000;
const REQUEST_TIMEOUT_MS = 8000;
const cache = new Map();

const GLOSSARY_TERMS = [
  "Pull Request", "Code Review", "Machine Learning", "Deep Learning",
  "API", "SDK", "UI/UX", "GitHub", "Docker", "Kubernetes", "Server",
  "Database", "Frontend", "Backend", "Fullstack", "Framework",
  "JavaScript", "TypeScript", "Python", "React", "Next.js", "Node.js",
  "Windows", "Chrome", "Edge", "Linux", "Prompt", "Token", "LLM"
];


let glossaryRe = buildGlossaryRegex(GLOSSARY_TERMS);

function buildGlossaryRegex(terms) {
  const cleaned = Array.from(
    new Set(
      (terms || [])
        .map((t) => String(t || "").trim())
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);
  if (!cleaned.length) return null;
  return new RegExp(
    "(?<![\\p{L}\\p{N}_])(" + cleaned.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?![\\p{L}\\p{N}_])",
    "gu"
  );
}

function protectTerms(text) {
  if (!glossaryRe) return { text, tokens: [] };
  const tokens = [];
  const replaced = text.replace(glossaryRe, (m) => {
    const idx = tokens.length;
    const key = `ZXQ${idx}QXZ`;
    tokens.push([idx, m]);
    return key;
  });
  return { text: replaced, tokens };
}

function restoreTerms(text, tokens) {
  let out = text;
  for (const [idx, orig] of tokens) {
    out = out.replace(new RegExp(`ZXQ\\s*${idx}\\s*QXZ`, "gi"), () => orig);
  }
  return out;
}

function cleanTypography(text) {
  if (!text) return text;
  // Normalize to NFC so Vietnamese diacritics are precomposed (fixes floating/shifted accents!)
  let out = text.normalize("NFC");
  return out
    // Remove accidental space before punctuation marks
    .replace(/\s+([,.;:!?])/g, "$1")
    // Collapse accidental multiple spaces inside a sentence
    .replace(/ {2,}/g, " ")
    // Clean spaces right inside parentheses
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .trim();
}

const TTL = 30 * 60 * 1000;
const pending = new Map();
let revision = 0;
let config = { customGlossary: [], allowFallback: true, offlineOnly: false };
const earlyChanges = {};
const ready = chrome.storage.local.get(config).then(values => {
  configure({ ...values, ...earlyChanges });
});
function configure(values) {
  config = { ...config, ...values };
  glossaryRe = buildGlossaryRegex([...GLOSSARY_TERMS, ...(config.customGlossary || [])]);
  cache.clear();
  revision++;
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const next = {};
  for (const key of Object.keys(config)) {
    if (key in changes) next[key] = changes[key].newValue ?? (key === "allowFallback" ? true : key === "customGlossary" ? [] : false);
  }
  if (Object.keys(next).length) {
    Object.assign(earlyChanges, next);
    configure(next);
  }
});

const waiting = [];
let running = 0;
async function limited(job) {
  if (running >= 4) await new Promise(resolve => waiting.push(resolve));
  else running++;
  try { return await job(); }
  finally {
    if (waiting.length) waiting.shift()();
    else running--;
  }
}

async function request(url, options, rev, timeout = REQUEST_TIMEOUT_MS) {
  return limited(async () => {
    if (rev !== revision) throw Error("Config changed");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const resp = await fetch(url, { ...options, signal: ctrl.signal, credentials: "omit", redirect: "error", cache: "no-store" });
      if (!resp.ok) throw Error("HTTP " + resp.status);
      return await resp.json();
    } finally { clearTimeout(timer); }
  });
}

async function translate(texts, tgt, rev, offline) {
  if (offline) {
    if (tgt !== "vi") throw Error("Offline chỉ hỗ trợ Anh → Việt.");
    const data = await request("http://127.0.0.1:18761/translate", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Lumina": "2" },
      body: JSON.stringify({ texts })
    }, rev, 20000);
    if (!Array.isArray(data.translations) || data.translations.length !== texts.length) throw Error("Offline");
    return data.translations;
  }
  const body = new URLSearchParams();
  for (const t of texts) body.append("q", t);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await request("https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=" + encodeURIComponent(tgt), {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body: body.toString()
      }, rev);
      if (!Array.isArray(data) || data.length !== texts.length) throw Error("Response size");
      const values = data.map(x => Array.isArray(x) ? x[0] : x);
      if (!values.every(x => typeof x === "string" && x.trim())) throw Error("Invalid response");
      return values;
    } catch (err) {
      if (rev !== revision) throw err;
      if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 400));
    }
  }
  if (!config.allowFallback) throw Error("Google unavailable");
  return Promise.all(texts.map(async t => {
    if (new TextEncoder().encode(t).length > 500) return null;
    try {
      const data = await request("https://api.mymemory.translated.net/get?q=" + encodeURIComponent(t) + "&langpair=autodetect|" + encodeURIComponent(tgt), {}, rev);
      const tr = data?.responseData?.translatedText;
      return Number(data.responseStatus) === 200 && typeof tr === "string" && !/^(INVALID|MYMEMORY WARNING|PLEASE SELECT|QUERY LENGTH)/i.test(tr) ? tr : null;
    } catch { return null; }
  }));
}

// The bundled local model only understands English. Leave unsupported scripts
// and accented foreign sentences intact instead of producing unrelated text.
function offlineCandidate(raw) {
  return /[A-Za-z]/.test(raw) && !/[^\x00-\x7F]/u.test(raw.replace(/[^\p{L}\p{M}]/gu, ""));
}

async function handleTranslateBatch(texts, tgt, smart, localOnly = false) {
  await ready;
  const offline = config.offlineOnly || localOnly;
  if (!Array.isArray(texts) || texts.length > 16 || texts.some(t => typeof t !== "string" || t.length > 12000)) throw Error("Văn bản quá dài.");
  const rev = revision;
  const fresh = [];
  const tasks = texts.map(raw => {
    raw = raw.trim();
    if (!raw) return "";
    if (offline && tgt === "vi" && !offlineCandidate(raw)) return raw;
    const key = JSON.stringify([rev, offline, tgt, smart, raw]);
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      if (hit.expires > Date.now()) {
        cache.set(key, hit);
        return hit.value;
      }
    }
    if (pending.has(key)) return pending.get(key);
    const item = smart && !/ZXQ\d+QXZ/i.test(raw) ? protectTerms(raw) : { text: raw, tokens: [] };
    const task = new Promise(resolve => fresh.push({ ...item, raw, key, resolve }));
    pending.set(key, task);
    return task;
  });
  if (fresh.length) {
    let values;
    try { values = await translate(fresh.map(x => x.text), tgt, rev, offline); }
    catch { values = []; }
    fresh.forEach(({ key, tokens, raw, resolve }, i) => {
      let value = null;
      if (rev === revision && typeof values[i] === "string" && values[i].trim()) {
        const restored = restoreTerms(values[i], tokens);
        if (tokens.every(([, term]) => restored.includes(term)) && (!tokens.length || !/ZXQ\s*\d+\s*QXZ/i.test(restored))) {
          value = restored === raw ? raw : cleanTypography(restored);
          if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
          cache.set(key, { value, expires: Date.now() + TTL });
        }
      }
      pending.delete(key);
      resolve(value);
    });
  }
  const results = await Promise.all(tasks);
  if (rev !== revision) throw Error("Đã đổi cấu hình.");
  const ok = results.some(x => x !== null);
  const error = results.includes(null) ? (offline ? "Kiểm tra cầu nối offline và ngôn ngữ Anh → Việt." : "Dịch vụ dịch chưa phản hồi. Hãy thử lại.") : "";
  return { ok, results, error };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "PDF_INIT" && sender.tab?.id && sender.frameId > 0 &&
      sender.url?.split("#")[0] === chrome.runtime.getURL("reader.html")) {
    chrome.tabs.sendMessage(sender.tab.id, {type:"PDF_SOURCE",key:msg.key},{frameId:0})
      .then(result => sendResponse(result || null), () => sendResponse(null));
    return true;
  }
  if (msg?.type === "TRANSLATE_BATCH") {
    handleTranslateBatch(msg.texts || [], msg.tgt || "vi", msg.smartGlossary !== false, msg.localOnly === true)
      .then(sendResponse, err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg?.type === "LIVE_ALL" && sender.tab?.id) {
    chrome.tabs.sendMessage(sender.tab.id, { type: msg.enabled ? "START_LIVE" : "STOP_LIVE" }).catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create({
    id: "lumina-paragraph", title: "Lumina • Dịch đoạn này", contexts: ["page", "selection", "link"],
    documentUrlPatterns: ["http://*/*", "https://*/*"]
  }));
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "lumina-paragraph" && tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: "PARAGRAPH", text: info.selectionText }, { frameId: info.frameId ?? 0 }).catch(() => {});
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-live") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^(https?|file):\/\//i.test(tab.url)) return;
  chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_LIVE" }, { frameId: 0 }, async () => {
    if (chrome.runtime.lastError) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
        chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_LIVE" }, { frameId: 0 }).catch(() => {});
      } catch {}
    }
  });
});
