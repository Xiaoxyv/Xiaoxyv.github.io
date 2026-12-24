const heatmap = document.getElementById("heatmap");
const summary = document.getElementById("heatmap-summary");
const yearLabel = document.getElementById("heatmap-year");
const error = document.getElementById("heatmap-error");

const dateKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

function renderHeatmap(records) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const firstDay = new Date(today);
  firstDay.setDate(firstDay.getDate() - 364);
  firstDay.setDate(firstDay.getDate() - ((firstDay.getDay() + 6) % 7));

  const counts = new Map();
  records.forEach((record) => {
    if (!record || typeof record.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(record.date)) {
      throw new Error("记录格式无效：每条记录都需要 YYYY-MM-DD 格式的 date。");
    }
    const parsed = new Date(`${record.date}T00:00:00`);
    if (Number.isNaN(parsed.getTime()) || dateKey(parsed) !== record.date) {
      throw new Error(`无效日期：${record.date}`);
    }
    counts.set(record.date, (counts.get(record.date) || 0) + 1);
  });

  const days = [];
  let total = 0;
  let activeDays = 0;
  for (let i = 0; i < 371; i += 1) {
    const date = new Date(firstDay);
    date.setDate(firstDay.getDate() + i);
    if (date > today) break;
    const key = dateKey(date);
    const count = counts.get(key) || 0;
    total += count;
    if (count > 0) activeDays += 1;
    days.push({ date, key, count });
  }

  const monthLabels = new Map();
  days.forEach(({ date }, index) => {
    if (date.getDate() <= 7) monthLabels.set(Math.floor(index / 7), date.toLocaleString("zh-CN", { month: "short" }));
  });

  heatmap.innerHTML = monthLabels.size
    ? Array.from({ length: Math.ceil(days.length / 7) }, (_, week) => {
      const label = monthLabels.get(week) || "";
      const cells = days.slice(week * 7, week * 7 + 7).map(({ key, count }) => {
        const level = count === 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : count === 3 ? 3 : 4;
        return `<i class="heat-cell level-${level}" title="${key}：${count} 条记录" aria-hidden="true"></i>`;
      }).join("");
      return `<div class="heat-week"><span class="heat-month">${label}</span>${cells}</div>`;
    }).join("")
    : "";

  yearLabel.textContent = `${dateKey(firstDay).slice(0, 4)} – ${dateKey(today).slice(0, 4)}`;
  summary.textContent = `过去一年共 ${total} 条记录，覆盖 ${activeDays} 天`;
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

if (heatmap && summary && yearLabel && error) loadRecords();
