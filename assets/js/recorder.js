const state = {
  records: [], dataStart: null, dataEnd: null,
  totalWeeks: 1, maxCols: 1, windowWeeks: 1, offset: 0,
  dragging: false, dragStartX: 0, dragStartOffset: 0,
};

const STORAGE_KEY = "rec-unlock-pass";

const $ = (id) => document.getElementById(id);
const heatmap = $("heatmap");
const rangeChart = $("range-chart");
const rangeLeft = $("range-left");
const rangeRight = $("range-right");
const recordList = $("record-list");
const tooltip = $("tooltip");
const toastEl = $("toast");
const countHint = $("count-hint");
const lockEl = $("rec-lock");
const contentEl = $("rec-content");
const lockForm = $("rec-lock-form");
const lockPass = $("rec-lock-pass");
const lockMsg = $("rec-lock-msg");
const lockBtn = $("rec-lock-btn");

const STEP = 15, CHART_H = 32;

const pad2 = (n) => String(n).padStart(2, "0");
const dateKey = (d) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const startOfWeek = (d) => {
  const r = new Date(d);
  r.setDate(r.getDate() - ((r.getDay() + 6) % 7));
  r.setHours(0, 0, 0, 0);
  return r;
};
const endOfWeek = (d) => {
  const r = startOfWeek(d);
  r.setDate(r.getDate() + 6);
  return r;
};
const addDays = (d, n) => {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
};
const diffDays = (a, b) => Math.round((b - a) / 86400000);
const fmtDot = (d) =>
  `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;

const b64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function decryptPayload(payload, password) {
  const base = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password),
    "PBKDF2", false, ["deriveKey"]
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
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v || "";
  };
  set("rec-heading", m.heading);
  set("rec-aside", m.aside);
  set("rec-prose", m.description);
  set("heatmap-title", m.heatmapTitle);
  const lg = m.legend || {};
  set("lg-morning", lg.morning);
  set("lg-afternoon", lg.afternoon);
  set("lg-evening", lg.evening);
}

function periodFor(ts) {
  const h = Number(ts.slice(11, 13));
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 18) return "afternoon";
  return "evening";
}
function levelFor(n) {
  if (n <= 0) return 0;
  if (n === 1) return 1;
  if (n === 2) return 2;
  return 3;
}
function indexRecords(records) {
  const map = new Map();
  for (const r of records) {
    const key = r.timestamp.slice(0, 10);
    const list = map.get(key) || [];
    list.push(r.timestamp);
    map.set(key, list);
  }
  map.forEach(l => l.sort());
  return map;
}
function computeRange() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const recordsByDate = indexRecords(state.records);
  let minD = null, maxD = null;
  recordsByDate.forEach((_l, key) => {
    const d = new Date(`${key}T00:00:00`);
    if (!minD || d < minD) minD = d;
    if (!maxD || d > maxD) maxD = d;
  });
  if (!minD) { minD = today; maxD = today; }
  const latest = maxD > today ? maxD : today;
  state.dataStart = startOfWeek(minD);
  state.dataEnd = endOfWeek(latest);
  state.totalWeeks = Math.max(1,
    Math.round((diffDays(state.dataStart, state.dataEnd) + 1) / 7));
}
function measureCols() {
  const el = heatmap.parentElement;
  return Math.max(1, Math.floor((el ? el.clientWidth : 0) / STEP));
}
function ensureMinWeeks() {
  const need = state.maxCols - state.totalWeeks;
  if (need > 0) {
    state.dataStart = addDays(state.dataStart, -need * 7);
    state.totalWeeks += need;
  }
}
function clampOffset() {
  state.offset = Math.max(0,
    Math.min(state.totalWeeks - state.windowWeeks, state.offset));
}
function initWindow(rightAligned) {
  state.windowWeeks = Math.min(state.maxCols, state.totalWeeks);
  if (rightAligned) state.offset = state.totalWeeks - state.windowWeeks;
  clampOffset();
}

function renderHeatmap() {
  const recordsByDate = indexRecords(state.records);
  const windowStart = addDays(state.dataStart, state.offset * 7);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const scroll = heatmap.parentElement;
  const oldMonths = scroll.querySelector(".heatmap-months");
  if (oldMonths) oldMonths.remove();
  const monthsRow = document.createElement("div");
  monthsRow.className = "heatmap-months";
  const seen = new Set();
  for (let c = 0; c < state.windowWeeks; c++) {
    const ws = addDays(windowStart, c * 7);
    const m = ws.getMonth();
    const mk = `${ws.getFullYear()}-${m}`;
    if (!seen.has(mk)) {
      seen.add(mk);
      const span = document.createElement("span");
      span.textContent = `${m + 1}月`;
      span.style.setProperty("--col", c);
      monthsRow.appendChild(span);
    }
  }
  scroll.appendChild(monthsRow);

  const expected = state.windowWeeks * 7;
  let cells = heatmap.children;
  if (cells.length !== expected) {
    heatmap.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (let i = 0; i < expected; i++) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "heat-cell";
      frag.appendChild(cell);
    }
    heatmap.appendChild(frag);
    cells = heatmap.children;
  }
  let idx = 0;
  for (let c = 0; c < state.windowWeeks; c++) {
    for (let r = 0; r < 7; r++) {
      const date = addDays(windowStart, c * 7 + r);
      const key = dateKey(date);
      const ts = recordsByDate.get(key) || [];
      const count = ts.length;
      const inRange = date <= today && date <= state.dataEnd;
      const cell = cells[idx++];
      let cls = "heat-cell";
      if (!inRange) {
        cls += " is-outside";
        cell.className = cls;
        cell.disabled = true;
        delete cell.dataset.date;
        continue;
      }
      cls += ` lvl-${levelFor(count)}`;
      if (date.getTime() === today.getTime()) cls += " is-today";
      cell.className = cls;
      cell.disabled = false;
      cell.dataset.date = key;
      cell.dataset.times = ts.join(",");
      cell.dataset.count = String(count);
    }
  }
}

function renderChart() {
  const W = rangeChart.clientWidth || 800;
  const H = CHART_H;
  rangeChart.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const recordsByDate = indexRecords(state.records);
  const counts = new Array(state.totalWeeks).fill(0);
  for (let j = 0; j < state.totalWeeks; j++) {
    const ws = addDays(state.dataStart, j * 7);
    let c = 0;
    for (let d = 0; d < 7; d++)
      c += (recordsByDate.get(dateKey(addDays(ws, d))) || []).length;
    counts[j] = c;
  }
  const maxC = Math.max(1, ...counts);
  const padY = 3;
  const pts = counts.map((c, j) => {
    const x = state.totalWeeks === 1 ? W / 2
      : (j / (state.totalWeeks - 1)) * W;
    const y = H - padY - (c / maxC) * (H - padY * 2);
    return [x, y];
  });
  const first = pts[0], last = pts[pts.length - 1];
  const areaD = `M ${first[0]} ${H} `
    + pts.map(p => `L ${p[0]} ${p[1]}`).join(" ")
    + ` L ${last[0]} ${H} Z`;
  const lineD = `M ${first[0]} ${first[1]} `
    + pts.slice(1).map(p => `L ${p[0]} ${p[1]}`).join(" ");
  const pxPerWeek = W / state.totalWeeks;
  const selX = state.offset * pxPerWeek;
  const selW = state.windowWeeks * pxPerWeek;
  rangeChart.innerHTML =
    `<rect class="rc-mask" x="0" y="0" width="${selX}" height="${H}"></rect>` +
    `<rect class="rc-mask" x="${selX + selW}" y="0" width="${Math.max(0, W - selX - selW)}" height="${H}"></rect>` +
    `<path class="rc-area" d="${areaD}"></path>` +
    `<path class="rc-line" d="${lineD}"></path>` +
    `<rect class="rc-selection" x="${selX}" y="0" width="${selW}" height="${H}"></rect>`;
  updateLabels();
}

function updateSelection() {
  const W = rangeChart.clientWidth || 800;
  const pxPerWeek = W / state.totalWeeks;
  const selX = state.offset * pxPerWeek;
  const selW = state.windowWeeks * pxPerWeek;
  const sel = rangeChart.querySelector(".rc-selection");
  if (sel) {
    sel.setAttribute("x", selX);
    sel.setAttribute("width", selW);
  }
  const masks = rangeChart.querySelectorAll(".rc-mask");
  if (masks[0]) masks[0].setAttribute("width", selX);
  if (masks[1]) {
    masks[1].setAttribute("x", selX + selW);
    masks[1].setAttribute("width", Math.max(0, W - selX - selW));
  }
  updateLabels();
}

function updateLabels() {
  const winStart = addDays(state.dataStart, state.offset * 7);
  const winEnd = addDays(winStart, state.windowWeeks * 7 - 1);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const right = winEnd > today ? today : winEnd;
  rangeLeft.textContent = fmtDot(winStart);
  rangeRight.textContent = fmtDot(right);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function renderList() {
  if (!recordList) return;
  if (!state.records.length) {
    recordList.innerHTML = `<div class="empty">暂无记录</div>`;
  } else {
    recordList.innerHTML = state.records.map((r, i) =>
      `<div class="record-item">
        <span class="ts">${escapeHtml(r.timestamp)}</span>
        <button class="del" data-idx="${i}">删除</button>
      </div>`
    ).join("");
  }
  if (countHint) countHint.textContent = `共 ${state.records.length} 条记录`;
}

function renderAll() {
  renderHeatmap();
  renderChart();
  renderList();
}

let encPayload = null;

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

  // 等布局稳定再测量，避免 contentEl 刚从 hidden 切到 visible 时宽度为 0
  let attempts = 0;
  const tryRender = () => {
    state.maxCols = measureCols();
    if (!state.maxCols && attempts < 20) {
      attempts++;
      setTimeout(tryRender, 50);
      return;
    }
    computeRange();
    ensureMinWeeks();
    initWindow(true);
    renderAll();
  };
  requestAnimationFrame(tryRender);
}

function showLocked() {
  lockEl.hidden = false;
  contentEl.hidden = true;
  if (lockMsg) {
    lockMsg.textContent = "";
    lockMsg.className = "msg";
  }
}

async function boot() {
  // 1. 加载密文
  try {
    const res = await fetch("data/records.enc.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    encPayload = await res.json();
  } catch (e) {
    if (lockMsg) {
      lockMsg.textContent = "数据加载失败：" + e.message;
      lockMsg.className = "msg err";
    }
    lockEl.hidden = false;
    contentEl.hidden = true;
    return;
  }

  // 2. 尝试用 localStorage 里保存的口令自动解锁
  const savedPass = localStorage.getItem(STORAGE_KEY);
  if (savedPass) {
    try {
      const data = await decryptPayload(encPayload, savedPass);
      applyDecrypted(data);
      return;
    } catch {
      // 口令失效（例如数据用其他口令重新加密）→ 清除并提示重新输入
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  // 3. 显示锁定界面
  showLocked();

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
      // 先渲染界面，再尝试保存口令，避免存储异常阻塞界面切换
      applyDecrypted(data);
      try {
        localStorage.setItem(STORAGE_KEY, pass);
      } catch (err) {
        console.warn("localStorage 写入失败：", err);
      }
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

// 锁定按钮：清除口令缓存并回到锁定界面
if (lockBtn) {
  lockBtn.addEventListener("click", () => {
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    state.records = [];
    state.dataStart = null;
    state.dataEnd = null;
    showLocked();
  });
}

// tooltip
function showTip(cell) {
  const date = cell.dataset.date || "";
  const times = (cell.dataset.times || "").split(",").filter(Boolean);
  let html = `<div class="tt-date">${escapeHtml(date)}</div>`;
  if (!times.length) {
    html += `<div class="tt-empty">无记录</div>`;
  } else {
    html += times.map(ts => {
      const p = periodFor(ts);
      return `<div class="tt-row"><i class="${p}"></i>${ts.slice(11, 16)}</div>`;
    }).join("");
  }
  tooltip.innerHTML = html;
  tooltip.hidden = false;
  const rect = cell.getBoundingClientRect();
  const tw = tooltip.offsetWidth, th = tooltip.offsetHeight;
  let x = rect.left + rect.width / 2 - tw / 2;
  let y = rect.top - th - 8;
  if (y < 8) y = rect.bottom + 8;
  x = Math.max(8, Math.min(x, innerWidth - tw - 8));
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}
function hideTip() { tooltip.hidden = true; }

if (heatmap) {
  heatmap.addEventListener("mouseover", e => {
    const cell = e.target.closest(".heat-cell");
    if (cell && cell.dataset.date && !cell.classList.contains("is-outside"))
      showTip(cell);
  });
  heatmap.addEventListener("mouseout", e => {
    if (e.target.closest(".heat-cell")) hideTip();
  });
}

if (rangeChart) {
  rangeChart.addEventListener("pointerdown", e => {
    if (!e.target.closest(".rc-selection")) return;
    e.preventDefault();
    state.dragging = true;
    state.dragStartX = e.clientX;
    state.dragStartOffset = state.offset;
    rangeChart.setPointerCapture(e.pointerId);
  });
  rangeChart.addEventListener("pointermove", e => {
    if (!state.dragging) return;
    const rect = rangeChart.getBoundingClientRect();
    if (!rect.width) return;
    const dx = e.clientX - state.dragStartX;
    const dWeeks = (dx / rect.width) * state.totalWeeks;
    const next = Math.max(0, Math.min(
      state.totalWeeks - state.windowWeeks,
      Math.round(state.dragStartOffset + dWeeks)
    ));
    if (next !== state.offset) {
      state.offset = next;
      renderHeatmap();
      updateSelection();
    }
  });
  const endDrag = e => {
    state.dragging = false;
    if (rangeChart.hasPointerCapture &&
        rangeChart.hasPointerCapture(e.pointerId)) {
      rangeChart.releasePointerCapture(e.pointerId);
    }
  };
  rangeChart.addEventListener("pointerup", endDrag);
  rangeChart.addEventListener("pointercancel", endDrag);
}

window.addEventListener("resize", () => {
  if (!state.records.length) return;
  const wasRight = state.offset === state.totalWeeks - state.windowWeeks;
  state.maxCols = measureCols();
  ensureMinWeeks();
  state.windowWeeks = Math.min(state.maxCols, state.totalWeeks);
  if (wasRight) state.offset = state.totalWeeks - state.windowWeeks;
  clampOffset();
  renderAll();
});

boot();