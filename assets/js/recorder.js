const heatmap = document.getElementById("heatmap");
const summary = document.getElementById("heatmap-summary");
const yearLabel = document.getElementById("heatmap-year");
const error = document.getElementById("heatmap-error");
const tooltip = document.getElementById("heatmap-tooltip");

const COLORS = {
  morning: [52, 211, 153],
  afternoon: [251, 146, 60],
  evening: [96, 165, 250],
};

const dateKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]));

function periodFor(timestamp) {
  const hour = Number(timestamp.slice(11, 13));
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}

let tooltipBound = false;

function bindTooltip() {
  if (tooltipBound || !heatmap || !tooltip) return;
  tooltipBound = true;

  const show = (cell) => {
    const date = cell.dataset.date || "";
    const count = Number(cell.dataset.count || 0);
    const times = (cell.dataset.times || "").split(",").filter(Boolean);
    tooltip.innerHTML =
      `<div class="tt-date">${escapeHtml(date)}</div>` +
      `<div class="tt-list">${count ? `${count} 次：${times.join("、")}` : "无记录"}</div>`;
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
  };

  const hide = () => { tooltip.hidden = true; };

  heatmap.addEventListener("mouseover", (event) => {
    const cell = event.target.closest(".heat-cell");
    if (cell) show(cell);
  });
  heatmap.addEventListener("mouseout", (event) => {
    const cell = event.target.closest(".heat-cell");
    if (cell) hide();
  });
  heatmap.addEventListener("focusin", (event) => {
    const cell = event.target.closest(".heat-cell");
    if (cell) show(cell);
  });
  heatmap.addEventListener("focusout", () => hide());
}

function renderHeatmap(records) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const firstDay = new Date(today);
  firstDay.setDate(firstDay.getDate() - 364);
  firstDay.setDate(firstDay.getDate() - ((firstDay.getDay() + 6) % 7));

  const recordsByDate = new Map();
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
    const dayRecords = recordsByDate.get(key) || [];
    dayRecords.push(record.timestamp);
    recordsByDate.set(key, dayRecords);
  });

  const days = [];
  let total = 0;
  let activeDays = 0;
  for (let i = 0; i < 371; i += 1) {
    const date = new Date(firstDay);
    date.setDate(firstDay.getDate() + i);
    if (date > today) break;
    const key = dateKey(date);
    const timestamps = recordsByDate.get(key) || [];
    const count = timestamps.length;
    total += count;
    if (count > 0) activeDays += 1;
    days.push({
      date,
      key,
      timestamps,
      count,
      isToday: date.getTime() === today.getTime(),
    });
  }

  const monthLabels = new Map();
  days.forEach(({ date }, index) => {
    const weekCol = Math.floor(index / 7);
    if (date.getDate() <= 7 && !monthLabels.has(weekCol)) {
      monthLabels.set(weekCol, date.toLocaleString("zh-CN", { month: "short" }));
    }
  });

  heatmap.innerHTML = "";
  const oldMonths = document.querySelector(".heatmap-months");
  if (oldMonths) oldMonths.remove();

  const scroll = heatmap.closest(".heatmap-scroll");
  if (scroll) {
    const monthsRow = document.createElement("div");
    monthsRow.className = "heatmap-months";
    monthLabels.forEach((label, weekCol) => {
      const span = document.createElement("span");
      span.textContent = label;
      span.style.setProperty("--col", weekCol);
      monthsRow.appendChild(span);
    });
    scroll.appendChild(monthsRow);
  }

  const fragment = document.createDocumentFragment();
  days.forEach(({ key, timestamps, count, isToday }) => {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "heat-cell";
    if (!count) cell.classList.add("is-empty");
    if (isToday) cell.classList.add("is-today");
    cell.dataset.date = key;
    cell.dataset.count = String(count);
    cell.dataset.times = timestamps
      .map((ts) => ts.slice(11, 19).replace(/:00$/, ""))
      .join(",");
    cell.setAttribute(
      "aria-label",
      count ? `${key}，${count} 次记录` : `${key}，无记录`
    );

    if (count) {
      const periods = timestamps.map(periodFor);
      const strength = Math.min(0.35 + count * 0.065, 1);
      const segments = periods.map((period, index) => {
        const start = (index / periods.length) * 100;
        const end = ((index + 1) / periods.length) * 100;
        const [red, green, blue] = COLORS[period];
        return `rgba(${red},${green},${blue},${strength}) ${start}% ${end}%`;
      });
      cell.style.background = `linear-gradient(90deg,${segments.join(",")})`;
    }
    fragment.appendChild(cell);
  });
  heatmap.appendChild(fragment);

  yearLabel.textContent =
    `${dateKey(firstDay).slice(0, 4)} – ${dateKey(today).slice(0, 4)}`;
  summary.textContent = `过去一年共 ${total} 次记录，覆盖 ${activeDays} 天`;
}

async function loadRecords() {
  try {
    const response = await fetch("data/records.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data || !Array.isArray(data.records)) {
      throw new Error("JSON 格式无效：需要 records 数组。");
    }
    renderHeatmap(data.records);
  } catch (err) {
    summary.textContent = "记录加载失败";
    error.textContent = `无法显示记录：${err.message}`;
  }
}

if (heatmap && summary && yearLabel && error) {
  bindTooltip();
  loadRecords();
}