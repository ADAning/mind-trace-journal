import type { TFile } from "obsidian";
import { addLocalDays, completedPeriod, localDateString, localDayOrdinal, parseLocalDate, periodWeekStart } from "./date-utils";

export type Scope = "recent" | "weekly" | "monthly" | "yearly";
export type ReviewIssue = { start: string; end: string; file: TFile; status: string };
export type ReviewPeriod = { start: string; end: string; through: string; label: string; scope: Scope };
export const shift = (date: string, days: number) => localDateString(addLocalDays(parseLocalDate(date), days));
export const short = (date: string) => `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8))} 日`;

export function reviewPeriod(scope: Scope, cursor: string, now = new Date()): ReviewPeriod {
  const today = localDateString(now);
  const fallback = scope === "weekly" || scope === "monthly" ? completedPeriod(scope, now).start : today;
  const date = cursor && cursor <= today && parseLocalDate(cursor) ? cursor : fallback;
  const year = Number(date.slice(0, 4)), month = Number(date.slice(5, 7));
  let start = shift(date, -6), end = date;
  if (scope === "weekly") {
    start = periodWeekStart(date);
    end = shift(start, 6);
  } else if (scope === "monthly") {
    start = date.slice(0, 7) + "-01";
    end = localDateString(new Date(year, month, 0));
  } else if (scope === "yearly") {
    start = year + "-01-01";
    end = year + "-12-31";
  }
  const through = end < today ? end : today;
  const to = (start.slice(0, 4) !== through.slice(0, 4) ? through.slice(0, 4) + " 年 " : "") +
    (start.slice(0, 7) !== through.slice(0, 7) ? short(through) : Number(through.slice(8)) + " 日");
  const label = scope === "yearly" ? year + " 年" : scope === "monthly" ? `${year} 年 ${month} 月` :
    start.slice(0, 4) + " 年 " + short(start) + (start === through ? "" : " — " + to);
  return { start, end, through, label, scope };
}

export function selectedIssue(files: ReviewIssue[], period: ReviewPeriod, state: any): ReviewIssue | undefined {
  const candidates = files.filter(f => f.start === period.start && f.end <= period.through);
  if (state?.file) {
    return candidates.find(f => f.file.path === state.file.path) ?? {
      file: state.file, start: period.start, end: state.savedThrough || period.through,
      status: state.preview || state.period?.status === "partial" ? "partial" : "complete"
    };
  }
  // Keep a moved or legacy original accessible even when it is no longer the write target.
  const kind = state?.period?.status || (period.through < period.end ? "partial" : "complete");
  return candidates.find(f => f.status === kind) ?? candidates[0];
}

// An explicit historical selection stays pinned. Returning to the live window
// leaves it free to roll at midnight, including after a hidden tab wakes up.
export function reviewCursor(scope: Scope, date: string, today: string) {
  return (scope === "recent" && date === today) ||
    (scope === "yearly" && date.slice(0, 4) === today.slice(0, 4)) ? undefined : date;
}

// Use local calendar days, not milliseconds across a daylight-saving boundary.
// A nearby entry determines which whole block to open, not its last day.
export function recentBlockEnd(date: string, anchor: string, today: string) {
  const distance = localDayOrdinal(parseLocalDate(date)) - localDayOrdinal(parseLocalDate(anchor));
  const end = shift(anchor, Math.ceil(distance / 7) * 7);
  return end > today ? today : end;
}

export function reviewArchive(dates: string[], period: ReviewPeriod, now = new Date()) {
  const today = localDateString(now);
  const buckets = new Map<string, Set<string>>();
  const key = (date: string) => period.scope === "recent" ? recentBlockEnd(date, period.end, today) : date.slice(0, 4) + "-01-01";
  for (const date of dates) {
    if (date > today || !parseLocalDate(date)) continue;
    const id = key(date);
    if (!buckets.has(id)) buckets.set(id, new Set());
    buckets.get(id).add(date);
  }
  const current = key(today);
  if (!buckets.has(current)) buckets.set(current, new Set());
  return [...buckets].sort(([a], [b]) => b.localeCompare(a)).map(([date, days]) => ({
    period: reviewPeriod(period.scope, date, now), date,
    days: period.scope === "recent" && date === today
      ? new Set(dates.filter(d => d >= shift(today, -6) && d <= today && parseLocalDate(d))).size : days.size
  }));
}

export function relatedDate(date: string, period: ReviewPeriod) {
  return (date.slice(0, 4) !== period.through.slice(0, 4) ? date.slice(0, 4) + "." : "") + date.slice(5).replace("-", ".");
}

// Natural weeks are clipped at month boundaries. Months in the yearly ledger
// are expanded independently, so browsing one never mounts a whole year.
export function journalGroups<T extends {date: string}>(rows: T[], period: ReviewPeriod) {
  const yearly = period.scope === "yearly";
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    if (row.date < period.start || row.date > period.through) continue;
    const key = yearly ? row.date.slice(0, 7) : periodWeekStart(row.date);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const format = (date: string) => date.slice(5).replace("-", ".");
  return [...groups].sort(([a], [b]) => b.localeCompare(a)).map(([key, entries]) => {
    const start = key < period.start ? period.start : key;
    const end = yearly ? "" : shift(key, 6);
    const through = end > period.through ? period.through : end;
    const label = yearly ? Number(key.slice(5)) + " 月" :
      start === through ? format(start) : format(start) + " — " + format(through);
    return { key, label, entries };
  });
}
