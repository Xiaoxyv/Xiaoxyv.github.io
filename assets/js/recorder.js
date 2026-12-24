const heatmap = document.getElementById("heatmap");
const summary = document.getElementById("heatmap-summary");
const error = document.getElementById("heatmap-error");
const tooltip = document.getElementById("heatmap-tooltip");
const rangeChart = document.getElementById("range-chart");
const rangeLeft = document.getElementById("range-left");
const rangeRight = document.getElementById("range-right");

const STEP = 15;
const CHART_H = 32;

let recordsByDate = new Map();
let dataStart = null;
let dataEnd = null;
let totalWeeks = 1;
let maxCols = 1;
let windowWeeks = 1;
let offset = 0;

let dragging = false;
let dragStartX = 0;
let dragStartOffset = 0;
let rafPending = false;
let tooltipBound = false;
let resizeBound = false;

const pad2 = (n) => String(n).padStart(2, "0");
const dateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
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
const fmtDot = (d) => `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;

const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]));

function periodFor(timestamp) {
  const hour = Number(timestamp.slice(11, 13));
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}

function levelFor(count) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  return 3;
}

function indexRecords(records) {
  const map = new Map();
  records.forEach((record) => {
    if (!record || typeof record.timestamp !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(record.timestamp)) {
      throw new Error("记录格式无效：每条记录都需要带时区的 ISO 时间戳 timestamp。");
    }
    const parsed = new Date(record.timestamp);
    const key = record.timestamp.slice(0, 10);
    if (Number.isNaN(parsed.getTime()) || dateKey(new Date(`${key}T00:00:00`)) !== key) {
      throw new Error(`无效时间：${record.timestamp}`);
    }
    const list = map.get(key) || [];
    list.push(record.timestamp);
    map.set(key, list);
  });
  map.forEach((list) => list.sort());
  return map;
}

function computeRange() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let minD = null;
  let maxD = null;
  recordsByDate.forEach((_list, key) => {
    const d = new Date(`${key}T00:00:00`);
    if (!minD || d < minD) minD = d;
    if (!maxD || d > maxD) maxD = d;
  });
  if (!minD) { minD = today; maxD = today; }
  const latest = maxD > today ? maxD : today;
  dataStart = startOfWeek(minD);
  dataEnd = endOfWeek(latest);
  totalWeeks = Math.max(1, Math.round((diffDays(dataStart, dataEnd) + 1) / 7));
}

function measureCols() {
  const el = heatmap.parentElement;
  const w = el ? el.clientWidth : 0;
  return Math.max(1, Math.floor((w || 0) / STEP));
}

/**
 * 若数据周数不足容器可显示的列数，把 dataStart 往左扩展，
 * 多出来的周是零值，使窗口占满容器、今天保持在最右。
 */
function ensureMinWeeks() {
  const need = maxCols - totalWeeks;
  if (need > 0) {
    dataStart = addDays(dataStart, -need * 7);
    totalWeeks += need;
  }
}

function clampOffset() {
  offset = Math.max(0, Math.min(totalWeeks - windowWeeks, offset));
}

function initWindow(rightAligned) {
  windowWeeks = Math.min(maxCols, totalWeeks);
  if (rightAligned) offset = totalWeeks - windowWeeks;
  clampOffset();
}

/* ---------- 热力图 ---------- */

function renderHeatmap() {
  const windowStart = addDays(dataStart, offset * 7);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expected = windowWeeks * 7;
  const scroll = heatmap.parentElement;

  const oldMonths = scroll.querySelector(".heatmap-months");
  if (oldMonths) oldMonths.remove();
  const monthsRow = document.createElement("div");
  monthsRow.className = "heatmap-months";
  const seen = new Set();
  for (let c = 0; c < windowWeeks; c += 1) {
    const weekStart = addDays(windowStart, c * 7);
    const m = weekStart.getMonth();
    const mk = `${weekStart.getFullYear()}-${m}`;
    if (!seen.has(mk)) {
      seen.add(mk);
      const span = document.createElement("span");
      span.textContent = `${m + 1}月`;
      span.style.setProperty("--col", c);
      monthsRow.appendChild(span);
    }
  }
  scroll.appendChild(monthsRow);

  let cells = heatmap.children;
  if (cells.length !== expected) {
    heatmap.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (let i = 0; i < expected; i += 1) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "heat-cell";
      frag.appendChild(cell);
    }
    heatmap.appendChild(frag);
    cells = heatmap.children;
  }

  let index = 0;
  let total = 0;
  let active = 0;
  for (let c = 0; c < windowWeeks; c += 1) {
    for (let r = 0; r < 7; r += 1) {
      const date = addDays(windowStart, c * 7 + r);
      const key = dateKey(date);
      const timestamps = recordsByDate.get(key) || [];
      const count = timestamps.length;
      const inRange = date <= today && date <= dataEnd;
      const cell = cells[index++];

      let cls = "heat-cell";
      if (!inRange) {
        cls += " is-outside";
        cell.className = cls;
        cell.disabled = true;
        cell.tabIndex = -1;
        cell.setAttribute("aria-hidden", "true");
        delete cell.dataset.date;
        delete cell.dataset.count;
        delete cell.dataset.times;
        cell.removeAttribute("aria-label");
        continue;
      }

      cls += ` lvl-${levelFor(count)}`;
      if (date.getTime() === today.getTime()) cls += " is-today";
      cell.className = cls;
      cell.disabled = false;
      cell.removeAttribute("aria-hidden");
      cell.tabIndex = 0;
      cell.dataset.date = key;
      cell.dataset.count = String(count);
      cell.dataset.times = timestamps.join(",");
      cell.setAttribute(
        "aria-label",
        count ? `${key}，${count} 次记录` : `${key}，无记录`
      );

      if (count > 0) {
        total += count;
        active += 1;
      }
    }
  }

  summary.textContent = `当前窗口 ${total} 次记录，覆盖 ${active} 天`;
}

/* ---------- 折线图与选区 ---------- */

function renderChart() {
  if (!rangeChart) return;
  const W = rangeChart.clientWidth || 800;
  const H = CHART_H;
  rangeChart.setAttribute("viewBox", `0 0 ${W} ${H}`);

  const counts = new Array(totalWeeks).fill(0);
  for (let j = 0; j < totalWeeks; j += 1) {
    const ws = addDays(dataStart, j * 7);
    let c = 0;
    for (let d = 0; d < 7; d += 1) {
      c += (recordsByDate.get(dateKey(addDays(ws, d))) || []).length;
    }
    counts[j] = c;
  }
  const maxC = Math.max(1, ...counts);
  const padY = 3;
  const pts = counts.map((c, j) => {
    const x = totalWeeks === 1 ? W / 2 : (j / (totalWeeks - 1)) * W;
    const y = H - padY - (c / maxC) * (H - padY * 2);
    return [x, y];
  });

  const first = pts[0];
  const last = pts[pts.length - 1];
  const areaD =
    `M ${first[0]} ${H} ` +
    pts.map((p) => `L ${p[0]} ${p[1]}`).join(" ") +
    ` L ${last[0]} ${H} Z`;
  const lineD =
    `M ${first[0]} ${first[1]} ` +
    pts.slice(1).map((p) => `L ${p[0]} ${p[1]}`).join(" ");

  const pxPerWeek = W / totalWeeks;
  const selX = offset * pxPerWeek;
  const selW = windowWeeks * pxPerWeek;

  rangeChart.innerHTML =
    `<rect class="rc-mask" x="0" y="0" width="${selX}" height="${H}"></rect>` +
    `<rect class="rc-mask" x="${selX + selW}" y="0" width="${Math.max(0, W - selX - selW)}" height="${H}"></rect>` +
    `<path class="rc-area" d="${areaD}"></path>` +
    `<path class="rc-line" d="${lineD}"></path>` +
    `<rect class="rc-selection" x="${selX}" y="0" width="${selW}" height="${H}"></rect>`;

  updateLabels();
}

function updateSelection() {
  if (!rangeChart) return;
  const W = rangeChart.clientWidth || 800;
  const pxPerWeek = W / totalWeeks;
  const selX = offset * pxPerWeek;
  const selW = windowWeeks * pxPerWeek;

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
  const winStart = addDays(dataStart, offset * 7);
  const winEnd = addDays(winStart, windowWeeks * 7 - 1);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const rightDate = winEnd > today ? today : winEnd;
  if (rangeLeft) rangeLeft.textContent = fmtDot(winStart);
  if (rangeRight) rangeRight.textContent = fmtDot(rightDate);
}

function scheduleRender() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    renderHeatmap();
    updateSelection();
  });
}

function setupChartEvents() {
  if (!rangeChart || rangeChart.dataset.bound) return;
  rangeChart.dataset.bound = "1";

  rangeChart.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".rc-selection")) return;
    event.preventDefault();
    dragging = true;
    dragStartX = event.clientX;
    dragStartOffset = offset;
    rangeChart.setPointerCapture(event.pointerId);
  });

  rangeChart.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const rect = rangeChart.getBoundingClientRect();
    if (!rect.width) return;
    const dx = event.clientX - dragStartX;
    const dWeeks = (dx / rect.width) * totalWeeks;
    const next = Math.max(
      0,
      Math.min(totalWeeks - windowWeeks, Math.round(dragStartOffset + dWeeks))
    );
    if (next !== offset) {
      offset = next;
      scheduleRender();
    }
  });

  const endDrag = (event) => {
    dragging = false;
    if (rangeChart.hasPointerCapture && rangeChart.hasPointerCapture(event.pointerId)) {
      rangeChart.releasePointerCapture(event.pointerId);
    }
  };
  rangeChart.addEventListener("pointerup", endDrag);
  rangeChart.addEventListener("pointercancel", endDrag);
}

/* ---------- Tooltip ---------- */

function showTip(cell) {
  if (!tooltip) return;
  const date = cell.dataset.date || "";
  const times = (cell.dataset.times || "").split(",").filter(Boolean);
  let html = `<div class="tt-date">${escapeHtml(date)}</div>`;
  if (!times.length) {
    html += `<div class="tt-empty">无记录</div>`;
  } else {
    html += times.map((ts) => {
      const period = periodFor(ts);
      return `<div class="tt-row"><i class="${period}"></i>${ts.slice(11, 16)}</div>`;
    }).join("");
  }
  tooltip.innerHTML = html;
  tooltip.hidden = false;
  const rect = cell.getBoundingClientRect();
  const tw = tooltip.offsetWidth;
  const th = tooltip.offsetHeight;
  let x = rect.left + rect.width / 2 - tw / 2;
  let y = rect.top - th - 8;
  if (y < 8) y = rect.bottom + 8;
  x = Math.max(8, Math.min(x, window.innerWidth - tw - 8));
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}

function hideTip() {
  if (tooltip) tooltip.hidden = true;
}

function bindTooltip() {
  if (tooltipBound || !heatmap || !tooltip) return;
  tooltipBound = true;
  heatmap.addEventListener("mouseover", (event) => {
    const cell = event.target.closest(".heat-cell");
    if (cell && cell.dataset.date) showTip(cell);
  });
  heatmap.addEventListener("mouseout", (event) => {
    if (event.target.closest(".heat-cell")) hideTip();
  });
  heatmap.addEventListener("focusin", (event) => {
    const cell = event.target.closest(".heat-cell");
    if (cell && cell.dataset.date) showTip(cell);
  });
  heatmap.addEventListener("focusout", () => hideTip());
}

/* ---------- 初始化 ---------- */

function setupResize() {
  if (resizeBound || !heatmap || !heatmap.parentElement) return;
  resizeBound = true;
  const target = heatmap.parentElement;
  if (typeof ResizeObserver === "undefined") {
    window.addEventListener("resize", () => handleResize());
    return;
  }
  new ResizeObserver(() => handleResize()).observe(target);
}

function handleResize() {
  const wasRightAligned = offset === totalWeeks - windowWeeks;
  const newMaxCols = measureCols();
  if (newMaxCols === maxCols) return;
  maxCols = newMaxCols;
  ensureMinWeeks();
  windowWeeks = Math.min(maxCols, totalWeeks);
  if (wasRightAligned) offset = totalWeeks - windowWeeks;
  clampOffset();
  renderChart();
  renderHeatmap();
}

async function loadRecords() {
  try {
    const response = await fetch("data/records.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data || !Array.isArray(data.records)) {
      throw new Error("JSON 格式无效：需要 records 数组。");
    }
    recordsByDate = indexRecords(data.records);
    computeRange();
    maxCols = measureCols();
    ensureMinWeeks();
    initWindow(true);
    renderChart();
    renderHeatmap();
  } catch (err) {
    summary.textContent = "记录加载失败";
    error.textContent = `无法显示记录：${err.message}`;
  }
}

if (heatmap && summary && error) {
  bindTooltip();
  setupChartEvents();
  setupResize();
  loadRecords();
}