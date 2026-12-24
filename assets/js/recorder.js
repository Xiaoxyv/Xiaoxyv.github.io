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

const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]));

function periodFor(timestamp) {
  const hour = Number(timestamp.slice(11, 13));
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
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
    days.push({ date, key, timestamps });
  }

  const monthLabels = new Map();
  days.forEach(({ date }, index) => {
    if (date.getDate() <= 7) monthLabels.set(Math.floor(index / 7), date.toLocaleString("zh-CN", { month: "short" }));
  });

  heatmap.innerHTML = monthLabels.size
    ? Array.from({ length: Math.ceil(days.length / 7) }, (_, week) => {
      const label = monthLabels.get(week) || "";
      const cells = days.slice(week * 7, week * 7 + 7).map(({ key, timestamps }) => {
        const periods = timestamps.map(periodFor);
        const colors = {
          morning: [52, 211, 153],
          afternoon: [251, 146, 60],
          evening: [96, 165, 250],
        };
        const strength = Math.min(0.35 + timestamps.length * 0.065, 1);
        const segments = periods.map((period, index) => {
          const start = (index / periods.length) * 100;
          const end = ((index + 1) / periods.length) * 100;
          const [red, green, blue] = colors[period];
          return `rgba(${red},${green},${blue},${strength}) ${start}% ${end}%`;
        });
        const times = timestamps.map((timestamp) => escapeHtml(timestamp.slice(11, 19).replace(/:00$/, "")));
        const title = timestamps.length
          ? `${key}：${timestamps.length} 次；${times.join("、")}`
          : `${key}：无记录`;
        const style = segments.length
          ? ` style="background:linear-gradient(90deg,${segments.join(",")})"`
          : "";
        return `<i class="heat-cell${timestamps.length ? " recorded" : ""}"${style} title="${title}" aria-hidden="true"></i>`;
      }).join("");
      return `<div class="heat-week"><span class="heat-month">${label}</span>${cells}</div>`;
    }).join("")
    : "";

  yearLabel.textContent = `${dateKey(firstDay).slice(0, 4)} – ${dateKey(today).slice(0, 4)}`;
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

if (heatmap && summary && yearLabel && error) loadRecords();
