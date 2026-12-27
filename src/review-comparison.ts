import { comparisonPeriod, localDateString, parseLocalDate } from "./date-utils";
import { isOpenLoopEvent } from "./continuity";

const countDays = (rows: any[]) => new Set(rows.map(row => row.date)).size;
function average(rows: any[], key: string) {
  const values = rows.map(row => Number(row[key])).filter(n => n >= 1 && n <= 5);
  if (!values.length) return null;
  return Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1));
}

export function comparisonRows(entries: any[], previous: any[], records: any[], earlierRecords: any[]) {
  const metrics = (days: any[], events: any[]) => [
    countDays(days), events.length, average(days, "mood"), average(days, "energy"), average(days, "stress"),
    events.filter(record => isOpenLoopEvent(record)).length
  ];
  const current = metrics(entries, records), before = metrics(previous, earlierRecords);
  return ["记录日", "事件数", "心情", "精力", "压力", "未决事项"].map((label, index) => {
    const a = entries.length ? current[index] : null;
    const b = previous.length ? before[index] : null;
    const format = (n: number | null) => n == null ? "—" : index >= 2 && index <= 4 ? n.toFixed(1) : String(n);
    const direction = a === null || b === null ? "unknown" : a === b ? "flat" : a > b ? "up" : "down";
    return { label, current: format(a), previous: format(b), direction };
  });
}

export function scoreComparison(actual: number[], earlier: number[], label: string) {
  const mean = (values: number[]) => (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1);
  if (!actual.length || !earlier.length) return null;
  const previous = mean(earlier);
  const difference = Number((Number(mean(actual)) - Number(previous)).toFixed(1));
  const change = difference === 0 ? "持平" : (difference > 0 ? "+ " : "− ") + Math.abs(difference).toFixed(1);
  const text = earlier.length === 1 ? label + "仅 1 天有自评" : actual.length === 1 ?
    label + "有 " + earlier.length + " 天自评" : label + " " + earlier.length + " 天均分 " + previous + " · " + change;
  return { text, previous };
}

type Range = { start: string; end: string };
export function previousYearPeriod(period: Range) {
  const end = parseLocalDate(period.end);
  const year = end.getFullYear() - 1;
  const last = new Date(year, end.getMonth() + 1, 0).getDate();
  return { start: year + "-01-01", end: localDateString(new Date(year, end.getMonth(), Math.min(last, end.getDate()))) };
}

export function renderYearComparison(host: HTMLElement, snapshot: any, period: Range, now = new Date()) {
  const prior = previousYearPeriod(period);
  const label = period.start.slice(0, 4) === String(now.getFullYear()) ? "去年同期" : prior.start.slice(0, 4) + " 年";
  renderComparison(host, snapshot, period, prior, label, true);
}

export function renderMonthComparison(host: HTMLElement, snapshot: any, period: any) {
  renderComparison(host, snapshot, period, comparisonPeriod(period), period.status === "partial" ? "上月同期" : "上月", false);
}

function renderComparison(host: HTMLElement, snapshot: any, period: Range, prior: Range, label: string, yearly: boolean) {
  const rows = (items: any[], range: any) => (items ?? []).filter(item => item.date >= range.start && item.date <= range.end);
  const current = rows(snapshot.entries, period);
  const before = rows(snapshot.entries, prior);
  if (!current.length && !before.length) return;
  const section = host.createEl("section", { cls: yearly ? "mt-year-comparison" : "mt-month-comparison", attr: { "aria-label": yearly ? "年度对比" : "月度对比" } });
  section.createEl("h2", { text: yearly ? period.start.slice(0, 4) + " 年与" + (label === "去年同期" ? "" : " ") + label : "和" + label + "相比" });
  const span = (range: Range) => {
    if (yearly) return range.start.slice(0, 4) + " 年" + (range.end.endsWith("-12-31") ? "" : " · 截至 " + range.end.slice(5).replace("-", "."));
    return range.start.slice(5).replace("-", ".") + " — " + range.end.slice(5).replace("-", ".");
  };
  const sparse = current.length === 1 || before.length === 1;
  const table = section.createEl("table");
  const head = table.createEl("thead").createEl("tr");
  const hasScores = [...current, ...before].some(row => ["mood", "energy", "stress"].some(key => Number.isFinite(row[key])));
  for (const title of [hasScores ? "记录与自评" : "记录", span(period), span(prior)]) head.createEl("th", { text: title, attr: { scope: "col" } });
  const body = table.createEl("tbody");
  for (const item of comparisonRows(current, before, rows(snapshot.eventRecords, period), rows(snapshot.eventRecords, prior))) {
    if (item.current === "—" && item.previous === "—") continue;
    const row = body.createEl("tr");
    row.createEl("th", { text: item.label, attr: { scope: "row" } });
    const cell = row.createEl("td", { text: item.current });
    const score = ["心情", "精力", "压力"].includes(item.label);
    if (!(score && sparse) && (item.direction === "up" || item.direction === "down")) cell.createSpan({
      text: item.direction === "up" ? "↑" : "↓", attr: { "aria-label": item.direction === "up" ? "上升" : "下降" }
    });
    row.createEl("td", { text: item.previous });
  }
  if (!before.length) section.createEl("small", { text: label + "没有记录，暂不比较变化。" });
  else if (sparse && hasScores) section.createEl("small", { text: "其中一段仅有 1 天记录，自评只列分数。" });
}
