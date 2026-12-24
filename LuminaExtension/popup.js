const LANGUAGES = window.LUMINA_LANGUAGES || [
  { code: "vi", name: "Tiếng Việt", en: "Vietnamese", vi: "Tiếng Việt" },
  { code: "en", name: "English", en: "English", vi: "Tiếng Anh" }
];

function stripAccents(str) {
  return (str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

const liveBtn = document.getElementById("liveBtn");
const liveBtnText = document.getElementById("liveBtnText");
const noticeEl = document.getElementById("notice");
const langDropdown = document.getElementById("langDropdown");
const langTrigger = document.getElementById("langTrigger");
const langLabel = document.getElementById("langLabel");
const langMenu = document.getElementById("langMenu");
const segBtns = Array.from(document.querySelectorAll(".seg-btn"));
const showFloatEl = document.getElementById("showFloatingBtn");
const selTranslateEl = document.getElementById("selectionTranslate");
const ytSubEl = document.getElementById("ytSubEnabled");
const alwaysSiteEl = document.getElementById("alwaysThisSite");
const siteRuleLabelEl = document.getElementById("siteRuleLabel");
const autoLiveEl = document.getElementById("autoLive");
const glossaryEl = document.getElementById("smartGlossary");

const siteLang = document.getElementById("siteLang");
const retry = document.getElementById("retry");
let defaultLang = "vi";
let isActive = false;
let currentLang = "vi";
let currentMode = "replace";
let currentHost = "";

function showNotice(msg) {
  if (!msg) {
    noticeEl.style.display = "none";
    noticeEl.textContent = "";
  } else {
    noticeEl.style.display = "block";
    noticeEl.textContent = msg;
  }
}

function isRestrictedUrl(url) {
  if (!url) return true;
  if (!/^https?:\/\//i.test(url)) return true;
  if (/^https:\/\/(microsoftedge\.microsoft\.com\/addons|chromewebstore\.google\.com)/i.test(url)) return true;
  return false;
}

function renderBtn() {
  if (isActive) {
    liveBtnText.textContent = "Dừng & khôi phục bản gốc";
    liveBtn.classList.add("active");
  } else {
    liveBtnText.textContent = "Bật dịch trực tiếp";
    liveBtn.classList.remove("active");
  }
}

function renderMode() {
  for (const btn of segBtns) {
    btn.classList.toggle("active", btn.dataset.mode === currentMode);
  }
}

function closeLangMenu() {
  langMenu.classList.remove("open");
  langTrigger.classList.remove("open");
}

let langSearchInput = null;
let langListBox = null;

function ensureLangMenuShell() {
  if (langSearchInput && langListBox) return;
  langMenu.innerHTML = "";
  langSearchInput = document.createElement("input");
  langSearchInput.type = "text";
  langSearchInput.className = "lang-search";
  langSearchInput.placeholder = "Tìm ngôn ngữ (vd: Nhật, Spanish, th)...";
  langSearchInput.addEventListener("input", () => renderLangOptions(langSearchInput.value));
  langSearchInput.addEventListener("click", (e) => e.stopPropagation());

  langListBox = document.createElement("div");
  langListBox.className = "lang-list";

  langMenu.appendChild(langSearchInput);
  langMenu.appendChild(langListBox);
}

function renderLangOptions(query = "") {
  ensureLangMenuShell();
  const q = stripAccents(query.trim());
  const filtered = q
    ? LANGUAGES.filter((l) => {
        const hay = stripAccents(`${l.name} ${l.vi || ""} ${l.en || ""} ${l.code}`);
        return hay.includes(q);
      })
    : LANGUAGES;

  langListBox.innerHTML = "";
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "lang-empty";
    empty.textContent = "Không tìm thấy ngôn ngữ phù hợp.";
    langListBox.appendChild(empty);
    return;
  }

  for (const l of filtered) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lang-opt" + (l.code === currentLang ? " selected" : "");
    const sub = l.vi && l.vi !== l.name ? l.vi : (l.en && l.en !== l.name ? l.en : "");
    btn.innerHTML = `<span class="lang-meta"><span>${l.name}</span>${sub ? `<span class="lang-sub">${sub}</span>` : ""}</span><svg class="lang-check" viewBox="0 0 16 16" fill="none"><path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    btn.addEventListener("click", () => {
      if (l.code !== currentLang) {
        currentLang = l.code;
        renderLangMenu();
        if (siteLang.checked) saveSiteLang();
        else {
          defaultLang = currentLang;
          saveAndSync();
        }
      }
      closeLangMenu();
    });
    langListBox.appendChild(btn);
  }
}

function renderLangMenu() {
  const cur = LANGUAGES.find((l) => l.code === currentLang) || LANGUAGES[0];
  langLabel.textContent = cur.name;
  renderLangOptions(langSearchInput ? langSearchInput.value : "");
}

langTrigger.addEventListener("click", (e) => {
  e.stopPropagation();
  const willOpen = !langMenu.classList.contains("open");
  langMenu.classList.toggle("open", willOpen);
  langTrigger.classList.toggle("open", willOpen);
  if (willOpen) {
    ensureLangMenuShell();
    langSearchInput.value = "";
    renderLangOptions("");
    setTimeout(() => langSearchInput?.focus(), 20);
  }
});

document.addEventListener("click", (e) => {
  if (!langDropdown.contains(e.target)) closeLangMenu();
});

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function getConfig() {
  return {
    tgtLang: defaultLang,
    displayMode: currentMode,
    showFloatingBtn: showFloatEl.checked,
    selectionTranslate: selTranslateEl.checked,
    ytSubEnabled: ytSubEl ? ytSubEl.checked : true,
    autoLive: autoLiveEl.checked,
    smartGlossary: glossaryEl.checked
  };
}

function sendWithAutoInject(tabId, message, cb) {
  chrome.tabs.sendMessage(tabId, message, async (resp) => {
    if (!chrome.runtime.lastError) {
      if (cb) cb(resp, null);
      return;
    }
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["content.js"]
      });
      chrome.tabs.sendMessage(tabId, message, (resp2) => {
        if (cb) cb(resp2, chrome.runtime.lastError || null);
      });
    } catch (err) {
      if (cb) cb(null, err);
    }
  });
}

async function saveAndSync() {
  await chrome.storage.local.set(getConfig());
}

async function saveSiteLang() {
  if (!currentHost) return;
  const { siteLanguages } = await chrome.storage.local.get({ siteLanguages: {} });
  if (siteLang.checked) siteLanguages[currentHost] = currentLang;
  else {
    delete siteLanguages[currentHost];
    currentLang = defaultLang;
    renderLangMenu();
  }
  await chrome.storage.local.set({ siteLanguages });
}
siteLang.addEventListener("change", saveSiteLang);
retry.addEventListener("click", async () => {
  const tab = await getActiveTab();
  if (tab?.id) sendWithAutoInject(tab.id, { type: "RETRY" }, (_, err) => {
    showNotice(err ? "Hãy tải lại trang." : "Đang thử lại…");
    retry.hidden = true;
  });
});

async function init() {
  const cfg = await chrome.storage.local.get({
    tgtLang: "vi",
    displayMode: "replace",
    showFloatingBtn: true,
    selectionTranslate: true,
    ytSubEnabled: true,
    alwaysSites: [], siteLanguages: {}, neverSites: [], offlineOnly: false,
    autoLive: false,
    smartGlossary: true
  });
  defaultLang = currentLang = cfg.tgtLang || "vi";
  currentMode = cfg.displayMode || "replace";
  showFloatEl.checked = cfg.showFloatingBtn !== false;
  selTranslateEl.checked = cfg.selectionTranslate !== false;
  if (ytSubEl) ytSubEl.checked = cfg.ytSubEnabled !== false;
  autoLiveEl.checked = cfg.autoLive;
  glossaryEl.checked = cfg.smartGlossary;
  renderLangMenu();
  renderMode();

  const tab = await getActiveTab();
  if (tab?.id && /^(https?|file):/i.test(tab.url || "")) {
    const state = await chrome.tabs.sendMessage(tab.id, { type:"GET_STATE" }, {frameId:0}).catch(()=>null);
    if (state?.pdf) {
      liveBtnText.textContent = state.active ? "Dừng dịch PDF" : "Bật dịch PDF · Alt+L";
      liveBtn.classList.toggle("active",!!state.active);
      showNotice("Bôi đen để dịch nhanh. Chọn ngôn ngữ và cách hiển thị ngay trên thanh công cụ PDF.");
      liveBtn.addEventListener("click", async e => {
        e.stopImmediatePropagation();
        await chrome.tabs.sendMessage(tab.id,{type:"TOGGLE_LIVE"},{frameId:0});
        window.close();
      },true);
      document.querySelectorAll(".row-group,.divider").forEach(el=>el.hidden=true);
      return;
    }
    if (tab.url.startsWith("file:") && /\.pdf(?:$|[?#])/i.test(tab.url)) {
      showNotice("Trong Chi tiết tiện ích Lumina, bật quyền truy cập URL tệp rồi tải lại PDF.");
      liveBtn.disabled=true;
      return;
    }
  }
  if (!tab || isRestrictedUrl(tab.url)) {
    showNotice("Trang hệ thống trình duyệt không cho phép dịch. Hãy mở một trang web thường để bật.");
    liveBtn.disabled = true;
    liveBtn.style.opacity = "0.45";
    liveBtn.style.cursor = "not-allowed";
    alwaysSiteEl.disabled = true;
    renderBtn();
    return;
  }

  try {
    currentHost = new URL(tab.url).hostname.toLowerCase();
    siteLang.checked = Object.hasOwn(cfg.siteLanguages, currentHost);
    if (siteLang.checked) {
      currentLang = cfg.siteLanguages[currentHost];
      renderLangMenu();
    }
    const shortHost = currentHost.replace(/^www\./, "");
    siteRuleLabelEl.textContent = `Luôn dịch ${shortHost}`;
    alwaysSiteEl.checked = Array.isArray(cfg.alwaysSites) && cfg.alwaysSites.includes(currentHost);
  } catch {
    alwaysSiteEl.disabled = true;
  }

  const blocked = cfg.neverSites.includes(currentHost);
  alwaysSiteEl.disabled = blocked;
  showNotice(blocked ? "Trang này đã chặn tự dịch. Bạn vẫn có thể bật Live thủ công." : cfg.offlineOnly ? "Offline · Chỉ hỗ trợ Anh → Việt" : "");
  chrome.tabs.sendMessage(tab.id, { type: "GET_STATE" }, { frameId: 0 }, (resp) => {
    if (!chrome.runtime.lastError && resp) {
      isActive = !!resp.active;
      if (resp.errorMessage) { showNotice(resp.errorMessage); retry.hidden = false; }
    }
    renderBtn();
  });
}

liveBtn.addEventListener("click", async () => {
  const tab = await getActiveTab();
  if (!tab?.id || isRestrictedUrl(tab.url)) {
    showNotice("Hãy chuyển sang một trang web thường (http/https) để dịch.");
    return;
  }
  const cfg = getConfig();
  await chrome.storage.local.set(cfg);
  if (isActive) {
    sendWithAutoInject(tab.id, { type: "STOP_LIVE" }, (_, err) => {
      if (err) return showNotice("Không thể dừng. Vui lòng tải lại trang.");
      retry.hidden = true;
      isActive = false;
      renderBtn();
    });
  } else {
    sendWithAutoInject(tab.id, { type: "START_LIVE", ...cfg }, (resp, err) => {
      if (!err && resp?.active) {
        isActive = true;
        showNotice("");
        renderBtn();
      } else {
        showNotice("Thử tải lại trang (F5) rồi bật lại.");
      }
    });
  }
});

for (const btn of segBtns) {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.mode;
    if (mode && mode !== currentMode) {
      currentMode = mode;
      renderMode();
      saveAndSync();
    }
  });
}

showFloatEl.addEventListener("change", async () => {
  const visible = showFloatEl.checked;
  await chrome.storage.local.set({ showFloatingBtn: visible });
  const tab = await getActiveTab();
  if (tab?.id && !isRestrictedUrl(tab.url)) {
    sendWithAutoInject(tab.id, { type: "SET_FLOAT_VISIBLE", visible });
  }
});

selTranslateEl.addEventListener("change", async () => {
  const enabled = selTranslateEl.checked;
  await chrome.storage.local.set({ selectionTranslate: enabled });
  const tab = await getActiveTab();
  if (tab?.id && !isRestrictedUrl(tab.url)) {
    sendWithAutoInject(tab.id, { type: "SET_SELECTION_TRANSLATE", enabled });
  }
});

if (ytSubEl) {
  ytSubEl.addEventListener("change", async () => {
    await chrome.storage.local.set({ ytSubEnabled: ytSubEl.checked });
  });
}

alwaysSiteEl.addEventListener("change", async () => {
  if (!currentHost) return;
  const { alwaysSites = [] } = await chrome.storage.local.get({ alwaysSites: [] });
  const set = new Set(Array.isArray(alwaysSites) ? alwaysSites : []);
  if (alwaysSiteEl.checked) set.add(currentHost);
  else set.delete(currentHost);
  await chrome.storage.local.set({ alwaysSites: Array.from(set) });

  const tab = await getActiveTab();
  if (alwaysSiteEl.checked && !isActive && tab?.id && !isRestrictedUrl(tab.url)) {
    const cfg = getConfig();
    sendWithAutoInject(tab.id, { type: "START_LIVE", ...cfg }, (resp, err) => {
      if (!err && resp?.active) {
        isActive = true;
        renderBtn();
      }
    });
  }
});

glossaryEl.addEventListener("change", () => saveAndSync());
autoLiveEl.addEventListener("change", () => saveAndSync());

const openOptionsBtn = document.getElementById("openOptionsBtn");
if (openOptionsBtn) {
  openOptionsBtn.addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });
}

init();
