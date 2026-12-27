import { readingProblem, readingStatus } from "./page-feedback";
import { emptyResult, firstJournal } from "./empty-reading";
import { renderYearComparison } from "./review-comparison";
import { renderStateStats } from "./state-reading-ui";
import { setIcon } from "obsidian";
import { EVENT_TYPE_LABELS } from "./conversation";
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";
import { canonicalMemoryRecords } from "./long-memory";
import { createHistoryQuery, createTrajectoryQuery, trajectoryEntitySummaries } from "./saved-journal";

type Row = { key: string; name: string; count: number };
type Group = "themes" | "facets" | "entityKey" | "eventType";
export function statsPeriod(range: string, now = new Date()) {
  const today = localDateString(now);
  if (/^\d{4}$/.test(range) && range >= "1970" && range <= today.slice(0, 4)) {
    return { start: range + "-01-01", end: range === today.slice(0, 4) ? today : range + "-12-31" };
  }
  const month = range === "month" ? today.slice(0, 7) : range;
  if (/^\d{4}-\d{2}$/.test(month) && month <= today.slice(0, 7) && parseLocalDate(month + "-01")) {
    const last = localDateString(new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0));
    return { start: month + "-01", end: last < today ? last : today };
  }
  return { start: ["7", "30", "90"].includes(range) ? localDateString(addLocalDays(now, 1 - Number(range))) : "", end: today };
}

function byDay(entries: any[], key: "themes" | "facets"): Row[] {
  const dates = new Map<string, Set<string>>();
  for (const entry of entries) for (const word of entry[key] ?? []) {
    if (!word) continue;
    if (!dates.has(word)) dates.set(word, new Set());
    dates.get(word).add(entry.date);
  }
  return [...dates].map(([name, set]) => ({ name, key: name, count: set.size })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function trajectoryBreakdown(snapshot: any, period: { start: string; end: string }, memory: any) {
  const match = item => item.date >= period.start && item.date <= period.end;
  const entries = snapshot.entries.filter(match);
  const records = canonicalMemoryRecords((snapshot.eventRecords ?? []).filter(match), memory);
  const entities = trajectoryEntitySummaries(records).filter(item => !["我", "自己"].includes(item.name) && ["person", "group", "organization", "project"].includes(item.kind));
  const types = new Map<string, number>();
  for (const record of records) types.set(record.type, (types.get(record.type) ?? 0) + 1);
  return {
    days: new Set(entries.map(e => e.date)).size, events: records.length,
    themes: byDay(entries, "themes"), facets: byDay(entries, "facets"), entities,
    types: [...types].map(([key, count]) => ({ key, count, name: EVENT_TYPE_LABELS[key] ?? key })).sort((a, b) => b.count - a.count)
  };
}

/** Counts and their destination filters always use the same date bounds. */
export function renderTrajectoryStats(view: any, panel: HTMLElement, focus = false) {
  panel.empty();
  const snapshot = view.historySnapshot;
  if (!snapshot) {
    if (view.historyError) {
      readingProblem(panel, { title: "暂时无法读取统计", error: view.historyError, retry: () => {
        const pending = view.loadAndRenderHistory();
        renderTrajectoryStats(view, panel);
        return pending;
      } });
    } else readingStatus(panel, "正在统计这段时间的记录…");
    return;
  }
  if (!snapshot.entries.length) {
    firstJournal(view, panel, snapshot, "最近过得怎么样？", "记录几天后，可以在这里回看心情、精力和压力的变化。");
    return;
  }
  const range = view.statsRange;
  const period = statsPeriod(range);
  const result = trajectoryBreakdown(snapshot, period, view.plugin.longMemory);
  const head = panel.createDiv({ cls: "mt-stats-head" });
  const meta = head.createDiv();
  meta.createEl("h2", { text: result.days ? `记录了 ${result.days} 天` + (result.events ? `，共 ${result.events} 件事` : "") : "这段时间没有日记" });
  meta.createEl("small", { text: period.start ? period.start + " — " + period.end : "全部记录 · 截至 " + period.end });
  const choices = head.createDiv({ cls: "mt-stats-ranges", attr: { role: "group", "aria-label": "统计范围" } });
  const options = [["month", "本月"], ["7", "近 7 天"], ["30", "近 30 天"], ["90", "近 90 天"], ["all", "全部"]];
  if (/^\d{4}$/.test(range)) options.unshift([range, range + " 年"]);
  if (range.includes("-")) options.unshift([range, range.replace("-", " 年 ") + " 月"]);
  for (const [value, title] of options) {
    const choice = choices.createEl("button", { text: title, attr: { type: "button", "aria-pressed": String(value === range) } });
    if (focus && value === range) choice.focus({ preventScroll: true });
    choice.addEventListener("click", () => {
      if (!panel.isConnected || !view.plugin.isPrivacyUnlocked()) return;
      view.statsRange = value;
      renderTrajectoryStats(view, panel, true);
    });
  }
  if (!result.days) {
    const today = localDateString(new Date());
    const latest = snapshot.entries.reduce((date, entry) => entry.date > date && entry.date <= today ? entry.date : date, "");
    if (latest) emptyResult(panel, "最近一次记录在 " + latest + "。", {
      text: "查看那个月", icon: "calendar-range", run: () => {
        if (!panel.isConnected || !view.plugin.isPrivacyUnlocked()) return;
        view.statsRange = latest.slice(0, 7);
        renderTrajectoryStats(view, panel, true);
      }
    });
    return;
  }
  if (/^\d{4}$/.test(range)) renderYearComparison(panel, snapshot, period);
  renderStateStats(view, panel, period, range);
  if (!result.themes.length && !result.entities.length && !result.facets.length && !result.types.length) {
    emptyResult(panel, "这段时间的日记还没有标注主题、切片或事件。", {
      text: "查看这些日记", icon: "book-open", run: () => openTrajectoryFilter(view, period, "journals")
    });
    return;
  }
  const grid = panel.createDiv({ cls: "mt-stats-grid" });
  const open = (group: Group, key: string) => {
    if (panel.isConnected) openTrajectoryFilter(view, period, group, key);
  };
  const list = (group: Group, label: string, rows: Row[], unit: string) => {
    if (!rows.length) return;
    const section = grid.createEl("section");
    section.createEl("h3", { text: label });
    let limit = 6;
    const append = (from: number) => {
      for (const row of rows.slice(from, limit)) {
        const b = section.createEl("button", { attr: { type: "button" } });
        b.createSpan({ text: row.name });
        b.createEl("small", { text: `${row.count} ${unit}` });
        setIcon(b.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-right");
        b.addEventListener("click", () => open(group, row.key));
      }
      if (rows.length > limit) {
        const more = section.createEl("button", { cls: "mt-stats-more", text: "查看更多（" + (rows.length - limit) + "）", attr: { type: "button" } });
        more.addEventListener("click", () => {
          const last = more.previousElementSibling;
          more.remove();
          const next = limit;
          limit += 12;
          append(next);
          (last?.nextElementSibling as HTMLElement)?.focus();
        });
      }
    };
    append(0);
  };
  list("themes", "常写的主题", result.themes, "天");
  list("entityKey", "提到的人与项目", result.entities, "件事");
  list("facets", "日记切片", result.facets, "天");
  list("eventType", "事件类型", result.types, "件");
}

export function openTrajectoryFilter(view: any, period: { start: string; end: string }, group: Group | "journals", key = "") {
  if (!view.plugin.isPrivacyUnlocked()) return;
  const dates = period.start ? { datePreset: "custom", dateStart: period.start, dateEnd: period.end } : {};
  if (group === "journals" || group === "themes" || group === "facets") {
    view.historyQuery = { ...createHistoryQuery(), ...dates };
    if (group !== "journals") view.historyQuery[group].add(key);
    view.historyVisibleCount = 30;
    view.trajectoryView = "journal";
  } else {
    view.trajectoryQuery = { ...createTrajectoryQuery(), ...dates, [group]: key };
    view.trajectoryVisibleCount = 40;
    view.trajectoryView = "events";
  }
  if (view.mode === "trajectory") view.render();
  else view.setMode("trajectory");
}
