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

let customGlossaryTerms = [];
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
    "\\b(" + cleaned.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\b",
    "g"
  );
}

function loadCustomGlossary() {
  try {
    chrome.storage.local.get({ customGlossary: [] }, (cfg) => {
      if (chrome.runtime.lastError) return;
      customGlossaryTerms = Array.isArray(cfg.customGlossary) ? cfg.customGlossary : [];
      glossaryRe = buildGlossaryRegex([...GLOSSARY_TERMS, ...customGlossaryTerms]);
    });
  } catch {}
}

loadCustomGlossary();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.customGlossary) {
    customGlossaryTerms = Array.isArray(changes.customGlossary.newValue)
      ? changes.customGlossary.newValue
      : [];
    glossaryRe = buildGlossaryRegex([...GLOSSARY_TERMS, ...customGlossaryTerms]);
    cache.clear();
  }
});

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
    out = out.replace(new RegExp(`ZXQ\\s*${idx}\\s*QXZ`, "gi"), orig);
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

function cacheGet(key) {
  if (!cache.has(key)) return undefined;
  const val = cache.get(key);
  cache.delete(key);
  cache.set(key, val);
  return val;
}

function cacheSet(key, val) {
  if (cache.has(key)) cache.delete(key);
  else if (cache.size >= MAX_CACHE) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
  cache.set(key, val);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function translateClients5(texts, tgt) {
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(tgt)}`;
  const body = new URLSearchParams();
  for (const t of texts) body.append("q", t);

  const resp = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: body.toString()
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();

  if (Array.isArray(data)) {
    return data.map((item, idx) => {
      if (typeof item === "string") return item;
      if (Array.isArray(item) && typeof item[0] === "string") return item[0];
      return texts[idx];
    });
  }
  throw new Error("Unexpected response");
}

async function translateMyMemory(texts, tgt) {
  const out = new Array(texts.length);
  const CONCURRENCY = 4;
  for (let i = 0; i < texts.length; i += CONCURRENCY) {
    const slice = texts.slice(i, i + CONCURRENCY);
    const res = await Promise.all(
      slice.map(async (t) => {
        try {
          const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(t)}&langpair=autodetect|${encodeURIComponent(tgt)}`;
          const resp = await fetchWithTimeout(url);
          if (!resp.ok) return t;
          const data = await resp.json();
          const tr = data?.responseData?.translatedText;
          return (tr && !/^INVALID/i.test(tr)) ? tr : t;
        } catch {
          return t;
        }
      })
    );
    for (let k = 0; k < res.length; k++) out[i + k] = res[k];
  }
  return out;
}

async function handleTranslateBatch(texts, tgt, smartGlossary) {
  const results = new Array(texts.length);
  const uniqueMap = new Map();

  for (let i = 0; i < texts.length; i++) {
    const raw = (texts[i] || "").trim();
    if (!raw) {
      results[i] = "";
      continue;
    }
    const key = `${tgt}|${smartGlossary ? 1 : 0}|${raw}`;
    const cached = cacheGet(key);
    if (cached !== undefined) {
      results[i] = cached;
      continue;
    }
    let entry = uniqueMap.get(raw);
    if (!entry) {
      // Do not wrap glossary terms inside whole-sentence HTML/marker strings if placeholders collide
      const useProtect = smartGlossary && !/\[\[\/?\d+\]\]/.test(raw);
      const p = useProtect ? protectTerms(raw) : { text: raw, tokens: [] };
      entry = { protectedText: p.text, tokens: p.tokens, indices: [] };
      uniqueMap.set(raw, entry);
    }
    entry.indices.push(i);
  }

  if (uniqueMap.size > 0) {
    const uniqueRaws = Array.from(uniqueMap.keys());
    const pendingTexts = uniqueRaws.map((r) => uniqueMap.get(r).protectedText);

    let translated;
    try {
      translated = await translateClients5(pendingTexts, tgt);
    } catch {
      translated = await translateMyMemory(pendingTexts, tgt);
    }

    for (let j = 0; j < uniqueRaws.length; j++) {
      const raw = uniqueRaws[j];
      const entry = uniqueMap.get(raw);
      const rawTr = translated[j] || raw;
      const restored = entry.tokens.length ? restoreTerms(rawTr, entry.tokens) : rawTr;
      const tr = cleanTypography(restored);
      const key = `${tgt}|${smartGlossary ? 1 : 0}|${raw}`;
      cacheSet(key, tr);
      for (const idx of entry.indices) {
        results[idx] = tr;
      }
    }
  }

  return results;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "TRANSLATE_BATCH") {
    handleTranslateBatch(msg.texts || [], msg.tgt || "vi", msg.smartGlossary !== false)
      .then((results) => sendResponse({ ok: true, results }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-live") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) return;
  chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_LIVE" }, async () => {
    if (chrome.runtime.lastError) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
        chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_LIVE" }).catch(() => {});
      } catch {}
    }
  });
});
