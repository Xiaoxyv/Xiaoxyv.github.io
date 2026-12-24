const lockEl = document.getElementById("rec-lock");
const contentEl = document.getElementById("rec-content");
const lockForm = document.getElementById("rec-lock-form");
const lockPass = document.getElementById("rec-lock-pass");
const lockMsg = document.getElementById("rec-lock-msg");

let encPayload = null;
let state = { records: [], dataStart: null, dataEnd: null,
  totalWeeks: 1, maxCols: 1, windowWeeks: 1, offset: 0,
  dragging: false, dragStartX: 0, dragStartOffset: 0 };

const b64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function decryptPayload(payload, password) {
  const base = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: b64(payload.kdf.salt),
      iterations: payload.kdf.iterations, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]
  );
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64(payload.iv), tagLength: 128 },
    key, b64(payload.data)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

function fillMeta(meta) {
  const m = meta || {};
  if (m.title) document.title = m.title;
  document.getElementById("rec-heading").textContent = m.heading || "";
  document.getElementById("rec-aside").textContent = m.aside || "";
  document.getElementById("rec-prose").textContent = m.description || "";
  document.getElementById("heatmap-title").textContent = m.heatmapTitle || "";
  const lg = m.legend || {};
  document.getElementById("lg-morning").textContent = lg.morning || "";
  document.getElementById("lg-afternoon").textContent = lg.afternoon || "";
  document.getElementById("lg-evening").textContent = lg.evening || "";
}

function applyDecrypted(data) {
  if (!data || !Array.isArray(data.records)) {
    throw new Error("解密后的数据格式不正确");
  }
  fillMeta(data.meta);
  state.records = data.records
    .map(r => ({ timestamp: String(r.timestamp) }))
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  lockEl.hidden = true;
  contentEl.hidden = false;

  state.maxCols = measureCols();
  computeRange();
  ensureMinWeeks();
  initWindow(true);
  renderAll();
}

async function boot() {
  try {
    const res = await fetch("data/records.enc.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    encPayload = await res.json();
  } catch (e) {
    lockMsg.textContent = "数据加载失败：" + e.message;
    lockMsg.className = "msg err";
    return;
  }

  // 会话内已解锁则直接恢复
  const cached = sessionStorage.getItem("rec-unlock");
  if (cached) {
    try {
      applyDecrypted(JSON.parse(cached));
      return;
    } catch {
      sessionStorage.removeItem("rec-unlock");
    }
  }

  lockEl.hidden = false;
  contentEl.hidden = true;

  lockForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pass = lockPass.value;
    if (!pass) return;
    lockMsg.textContent = "正在验证…";
    lockMsg.className = "msg";
    const btn = lockForm.querySelector("button");
    btn.disabled = true;
    try {
      const data = await decryptPayload(encPayload, pass);
      sessionStorage.setItem("rec-unlock", JSON.stringify(data));
      applyDecrypted(data);
      lockMsg.textContent = "";
    } catch {
      lockMsg.textContent = "口令不正确";
      lockMsg.className = "msg err";
      lockPass.select();
    } finally {
      btn.disabled = false;
    }
  });
}

boot();