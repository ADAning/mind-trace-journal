import type { MemoryQuery } from "./shared-memory";

/** The inspector uses the same budgets and cutoffs as generation. */
export function writingQuery(purpose: "journal" | "follow-up", text: string, asOf: string, recentDays: number): MemoryQuery {
  return { purpose, text, asOf, beforeDate: asOf, preferencesOnly: recentDays === 0, recentDays, historyDays: 365, limit: 12 };
}

export function periodQuery(purpose: "weekly" | "monthly", start: string, end: string,
    records: { id: string; date: string; title: string; elements?: { name: string }[] }[], callbackRange?: string): MemoryQuery {
  const month = purpose === "monthly";
  const anchors = records.filter(record => record.date >= start && record.date <= end);
  const subjects = anchors.map(record => [record.title, ...(record.elements ?? []).map(entity => entity.name)].filter(Boolean));
  return { purpose, asOf: end, currentPeriodStart: start,
    anchorIds: [...new Set(anchors.map(r => r.id).filter(Boolean))],
    subjects: [...new Set(subjects.flat())].slice(0, 12),
    text: subjects.map(row => row.join(" ")).join("\n").slice(0, 12000),
    recentDays: month ? 31 : 7,
    historyDays: month ? 365 : callbackRange === "previous-week" ? 14 : callbackRange === "four-weeks" ? 35 : 365,
    limit: 24 };
}
