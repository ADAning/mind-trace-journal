import { setIcon } from "obsidian";
import { addLocalDays, localDateString, parseLocalDate, startOfLocalWeek } from "./date-utils";

const labels = { mood: "心情", energy: "精力", stress: "压力" };
type Metric = keyof typeof labels;
type HomeEntry = { date: string; time?: string } & Partial<Record<Metric, unknown>>;
type Day = { date: string; recorded: boolean } & Record<Metric, number | null>;
const metrics = Object.keys(labels) as Metric[];

// Both collectMetrics and the history index expose self scores directly. AI estimates
// live in a separate series and must never fill a gap in this one.
function score(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}

function entriesThrough(entries: HomeEntry[], today: string) {
  const byDate = new Map<string, HomeEntry>();
  for (const entry of entries) {
    if (!parseLocalDate(entry?.date) || entry.date > today) continue;
    const prior = byDate.get(entry.date);
    if (!prior || (entry.time ?? "") >= (prior.time ?? "")) byDate.set(entry.date, entry);
  }
  return byDate;
}

// Trends compare two complete seven-day windows, even on a Monday.
function fortnight(entries: HomeEntry[], now: Date): Day[] {
  const byDate = entriesThrough(entries, localDateString(now));
  return Array.from({ length: 14 }, (_, i) => {
    const date = localDateString(addLocalDays(now, i - 13));
    const entry = byDate.get(date);
    return { date, recorded: !!entry, mood: score(entry?.mood), energy: score(entry?.energy), stress: score(entry?.stress) };
  });
}

function shortDate(date: string) {
  return `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8))} 日`;
}

function dayTarget(host: HTMLElement, cls: string, label: string, open?: () => void) {
  const attr = { "aria-label": label, title: label };
  if (!open) return host.createSpan({ cls, attr: { ...attr, role: "img" } });
  const button = host.createEl("button", { cls, attr: { ...attr, type: "button" } });
  button.addEventListener("click", open);
  return button;
}

function trailDay(date: string, today: string, recorded: boolean) {
  if (recorded) return { cls: "mt-trail-day is-recorded", action: "打开日记" };
  if (date === today) return { cls: "mt-trail-day", action: "记下今天" };
  if (date > today) return { cls: "mt-trail-day is-future", action: "还没到" };
  return { cls: "mt-trail-day is-missed", action: "没有记录" };
}

export function renderHomeTrail(parent: HTMLElement, entries: HomeEntry[], onDay: (date: string) => void, showGrowth?: () => void, now = new Date()): void {
  const today = localDateString(now);
  const byDate = entriesThrough(entries, today);
  const monday = startOfLocalWeek(now);
  const days = Array.from("一二三四五六日", (weekday, index) => {
    const day = addLocalDays(monday, index);
    const date = localDateString(day);
    return { date, number: day.getDate(), weekday, recorded: byDate.has(date) };
  });
  const trail = parent.createDiv({ cls: "mt-home-trail" });
  const caption = trail.createDiv({ cls: "mt-trail-caption" });
  const recent = caption.createSpan({ text: "本周写了 " });
  recent.createEl("b", { text: String(days.filter(day => day.recorded).length) });
  recent.createSpan({ text: " 天" });
  const totalText = `累计记录 ${byDate.size} 天`;
  if (showGrowth) {
    const open = caption.createEl("button", { cls: "mt-trail-count", text: totalText, attr: { type: "button", "aria-label": totalText + "，查看山水生长" } });
    setIcon(open.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-right");
    open.addEventListener("click", showGrowth);
  } else caption.createSpan({ text: totalText });
  const grid = trail.createDiv({ cls: "mt-trail-week", attr: { role: "group", "aria-label": "本周的记录" } });
  for (const { date, number, weekday, recorded } of days) {
    const current = date === today;
    const { cls, action } = trailDay(date, today, recorded);
    const label = `${date} · 周${weekday} · ${action}`;
    const cell = dayTarget(grid, cls, label, recorded || current ? () => onDay(date) : undefined);
    if (current) cell.setAttribute("aria-current", "date");
    cell.createSpan({ cls: "mt-trail-weekday", text: weekday });
    cell.createEl("time", { text: String(number), attr: { datetime: date } });
  }
}

function rated(day: Day) {
  return metrics.some(key => day[key] !== null);
}

function summary(days: Day[]) {
  const recent = days.slice(-7).filter(rated);
  if (!recent.length) return "近 7 天还没有自评。";
  if (recent.length === 1) return `近 7 天有 1 次自评，记录于 ${shortDate(recent[0].date)}。`;
  const last = recent.at(-1);
  if (recent.length >= 3) {
    const repeated = metrics.filter(key => last[key] !== null && recent.slice(-3).every(d => d[key] === last[key]));
    if (repeated.length) return "最近 3 次自评，" + repeated.slice(0, 2).map(key => `${labels[key]}都是 ${last[key]} 分`).join("，") + "。";
  }
  return `最近一次自评在 ${shortDate(last.date)}。`;
}

function week(days: Day[], key: Metric) {
  const values = days.map(d => d[key]).filter(v => v !== null);
  return { count: values.length, mean: values.length ? values.reduce((n, v) => n + v, 0) / values.length : null };
}

function spark(host: HTMLElement, days: Day[], key: Metric) {
  const svg = host.createSvg("svg", { cls: "mt-pulse-spark", attr: { viewBox: "0 0 144 46", "aria-hidden": "true" } });
  const last = days.map(day => day[key] !== null).lastIndexOf(true);
  let previous: number | null = null;
  days.forEach((day, i) => {
    const x = 7 + 10 * i;
    if (day[key] === null) {
      previous = null;
      svg.createSvg("path", { cls: "mt-spark-gap", attr: { d: `M${x - 1.6} 41h3.2` } });
      return;
    }
    const y = 41 - (day[key] - 1) * 9;
    if (previous !== null) svg.createSvg("path", { attr: { d: `M${x - 10} ${previous} L${x} ${y}` } });
    svg.createSvg("circle", { attr: { cx: x, cy: y, r: i === last ? 3.45 : 2.1 } });
    previous = y;
  });
}

function plot(host: HTMLElement, days: Day[], key: Metric, onDay: (date: string) => void) {
  host.empty();
  host.setAttribute("data-metric", key);
  const heading = host.createDiv({ cls: "mt-pulse-plot-title" });
  heading.createEl("b", { text: "近两周的" + labels[key] });
  heading.createEl("small", { text: "自评 1–5 分 · 点日期读原文" });
  const bars = host.createDiv({ cls: "mt-pulse-bars" });
  for (const { date, recorded, [key]: value } of days) {
    const status = value !== null ? `${labels[key]}自评 ${value} 分` : recorded ? "未自评" : "没有记录";
    const bar = dayTarget(bars, "mt-pulse-bar", date + " · " + status + (recorded ? " · 打开日记" : ""),
      recorded ? () => onDay(date) : undefined);
    const slot = bar.createSpan({ cls: "mt-pulse-slot" });
    if (value === null) slot.createEl("small", { text: "–" });
    else slot.createSpan({ cls: "mt-pulse-fill", attr: { "data-score": value } }).createSpan({ text: String(value) });
    bar.createEl("time", { text: date === days.at(-1).date ? "今" : String(Number(date.slice(8))), attr: { datetime: date } });
  }
  host.createEl("small", { text: `${shortDate(days[0].date)} 至 ${shortDate(days.at(-1).date)} · 短横表示没有自评，均分只计算有评分的日期。` });
}

export function renderHomePulse(parent: HTMLElement, entries: HomeEntry[], onDay: (date: string) => void, now = new Date()): void {
  const days = fortnight(entries, now);
  if (!days.some(day => day.recorded)) return;
  const section = parent.createEl("section", { cls: "mt-home-pulse", attr: { "aria-label": "最近的状态" } });
  const head = section.createDiv({ cls: "mt-pulse-head" });
  head.createEl("h2", { text: "最近的状态" });
  if (!days.some(rated)) {
    head.createSpan({ text: "近两周还没有自评。" });
    return;
  }
  head.createSpan({ text: summary(days) });
  const id = "mt-pulse-" + crypto.randomUUID();
  const toggle = head.createEl("button", { cls: "mt-pulse-toggle", text: "展开趋势", attr: { type: "button", "aria-expanded": "false", "aria-controls": id } });
  const signals = section.createDiv({ cls: "mt-pulse-signals" });
  const buttons = new Map<Metric, HTMLButtonElement>();
  const recent = days.slice(7);
  const available = recent.some(rated) ? recent : days;
  const initial: Metric[] = ["energy", "mood", "stress"];
  let active = initial.find(key => available.some(day => day[key] !== null));
  let compared = false;
  for (const key of metrics) {
    const { mean, count } = week(recent, key);
    const prior = week(days.slice(0, 7), key);
    const delta = mean !== null && prior.mean !== null ? Number((mean - prior.mean).toFixed(1)) : null;
    const difference = delta === null ? "" : delta === 0 ? "持平" : `${delta > 0 ? "↑" : "↓"} ${Math.abs(delta).toFixed(1)}`;
    const change = delta === null ? "" : delta === 0 ? "，与前 7 天持平" : `，较前 7 天${delta > 0 ? "升高" : "降低"} ${Math.abs(delta).toFixed(1)} 分`;
    const label = `查看${labels[key]}趋势 · 近 7 天` + (mean === null ? "没有自评" : `有 ${count} 天自评，均分 ${mean.toFixed(1)}${change}`);
    const button = signals.createEl("button", { cls: "mt-pulse-metric", attr: { type: "button", "data-metric": key, "aria-label": label, "aria-pressed": "false", "aria-controls": id } });
    const caption = button.createSpan({ cls: "mt-pulse-caption" });
    const name = caption.createSpan({ cls: "mt-pulse-name" });
    setIcon(name.createSpan({ attr: { "aria-hidden": "true" } }), { mood: "heart", energy: "sun", stress: "wind" }[key]);
    name.createSpan({ text: labels[key] });
    const value = caption.createSpan({ cls: "mt-pulse-value" });
    value.createEl("strong", { text: mean === null ? "—" : mean.toFixed(1) });
    if (difference) value.createEl("small", { text: difference });
    if (delta !== null) compared = true;
    spark(button, days, key);
    buttons.set(key, button);
    button.addEventListener("click", () => {
      const expand = chart.hidden || active !== key;
      active = key;
      show(expand);
    });
  }
  const count = recent.filter(rated).length;
  const note = section.createDiv({ cls: "mt-pulse-note", text: `近 7 天均分 · ${count} 天有自评${compared ? " / 与前 7 天对比" : ""} / 曲线展示近两周` });
  const chart = section.createDiv({ cls: "mt-pulse-plot", attr: { id, role: "region", "aria-live": "polite" } });
  chart.hidden = note.hidden = true;
  function show(visible: boolean) {
    chart.hidden = note.hidden = !visible;
    toggle.setAttribute("aria-expanded", String(visible));
    toggle.setText(visible ? "收起趋势" : "展开趋势");
    buttons.forEach((button, key) => button.setAttribute("aria-pressed", String(visible && key === active)));
    if (visible) {
      chart.setAttribute("aria-label", "近两周的" + labels[active] + "自评");
      plot(chart, days, active, onDay);
    }
  }
  toggle.addEventListener("click", () => show(chart.hidden));
}
