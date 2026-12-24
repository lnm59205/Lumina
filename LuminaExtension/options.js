const inputLangEl = document.getElementById("inputLang");
const alwaysInput = document.getElementById("alwaysInput");
const alwaysAddBtn = document.getElementById("alwaysAddBtn");
const alwaysListEl = document.getElementById("alwaysList");

const neverInput = document.getElementById("neverInput");
const neverAddBtn = document.getElementById("neverAddBtn");
const neverListEl = document.getElementById("neverList");

const glossaryInput = document.getElementById("glossaryInput");
const glossaryAddBtn = document.getElementById("glossaryAddBtn");
const glossaryListEl = document.getElementById("glossaryList");

const savedToast = document.getElementById("savedToast");
const verTag = document.getElementById("verTag");

let toastTimer = null;
function showSaved(msg = "Đã lưu") {
  savedToast.textContent = msg;
  savedToast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => savedToast.classList.remove("show"), 1300);
}

function normalizeHost(raw) {
  let s = (raw || "").trim().toLowerCase();
  if (!s) return "";
  try {
    if (/^https?:\/\//i.test(s)) return new URL(s).hostname.toLowerCase();
  } catch {}
  return s.replace(/^\/+|\/+$/g, "").split("/")[0];
}

function renderChips(container, items, emptyText, onRemove) {
  container.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = emptyText;
    container.appendChild(empty);
    return;
  }
  for (const item of items) {
    const chip = document.createElement("span");
    chip.className = "chip";
    const label = document.createElement("span");
    label.textContent = item;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.title = "Xóa";
    btn.textContent = "✕";
    btn.addEventListener("click", () => onRemove(item));
    chip.appendChild(label);
    chip.appendChild(btn);
    container.appendChild(chip);
  }
}

async function loadState() {
  const manifest = chrome.runtime.getManifest();
  if (verTag && manifest?.version) verTag.textContent = `v${manifest.version}`;

  if (Array.isArray(window.LUMINA_LANGUAGES) && window.LUMINA_LANGUAGES.length) {
    inputLangEl.innerHTML = "";
    for (const l of window.LUMINA_LANGUAGES) {
      const opt = document.createElement("option");
      opt.value = l.code;
      opt.textContent = l.vi && l.vi !== l.name ? `${l.name} (${l.vi})` : l.name;
      inputLangEl.appendChild(opt);
    }
  }

  const cfg = await chrome.storage.local.get({
    inputLang: "en", allowFallback: true, hoverOriginal: true, pdfAuto: true, offlineOnly: false,
    alwaysSites: [],
    neverSites: [],
    customGlossary: []
  });

  for (const id of ["allowFallback", "hoverOriginal", "offlineOnly", "pdfAuto"]) {
    const checkbox = document.getElementById(id);
    checkbox.checked = cfg[id];
    checkbox.onchange = async () => {
      await chrome.storage.local.set({ [id]: checkbox.checked });
      document.getElementById("allowFallback").disabled = document.getElementById("offlineOnly").checked;
      showSaved();
    };
  }
  document.getElementById("allowFallback").disabled = cfg.offlineOnly;
  inputLangEl.value = cfg.inputLang || "en";
  renderList("alwaysSites", alwaysListEl, cfg.alwaysSites, "Chưa có trang nào trong danh sách luôn dịch.");
  renderList("neverSites", neverListEl, cfg.neverSites, "Chưa có trang nào bị chặn tự dịch.");
  renderList("customGlossary", glossaryListEl, cfg.customGlossary, "Chưa có thuật ngữ riêng nào.");
}

function renderList(key, container, list, emptyText) {
  const arr = Array.isArray(list) ? list : [];
  renderChips(container, arr, emptyText, async (item) => {
    const data = await chrome.storage.local.get({ [key]: [] });
    const next = (Array.isArray(data[key]) ? data[key] : []).filter((x) => x !== item);
    await chrome.storage.local.set({ [key]: next });
    renderList(key, container, next, emptyText);
    showSaved("Đã xóa");
  });
}

async function addItem(key, inputEl, container, emptyText, isHost) {
  const val = isHost ? normalizeHost(inputEl.value) : (inputEl.value || "").trim();
  if (!val) return;
  const data = await chrome.storage.local.get({ [key]: [] });
  const set = new Set(Array.isArray(data[key]) ? data[key] : []);
  set.add(val);
  const next = Array.from(set);
  const changes = { [key]: next };
  if (isHost) {
    const other = key === "neverSites" ? "alwaysSites" : "neverSites";
    const data = await chrome.storage.local.get({ [other]: [] });
    changes[other] = data[other].filter(x => x !== val);
  }
  await chrome.storage.local.set(changes);
  if (isHost) await loadState();
  inputEl.value = "";
  renderList(key, container, next, emptyText);
  showSaved();
}

inputLangEl.addEventListener("change", async () => {
  await chrome.storage.local.set({ inputLang: inputLangEl.value });
  showSaved();
});

alwaysAddBtn.addEventListener("click", () =>
  addItem("alwaysSites", alwaysInput, alwaysListEl, "Chưa có trang nào trong danh sách luôn dịch.", true)
);
alwaysInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") alwaysAddBtn.click();
});

neverAddBtn.addEventListener("click", () =>
  addItem("neverSites", neverInput, neverListEl, "Chưa có trang nào bị chặn tự dịch.", true)
);
neverInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") neverAddBtn.click();
});

glossaryAddBtn.addEventListener("click", () =>
  addItem("customGlossary", glossaryInput, glossaryListEl, "Chưa có thuật ngữ riêng nào.", false)
);
glossaryInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") glossaryAddBtn.click();
});

loadState();
