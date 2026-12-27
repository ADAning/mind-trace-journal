import { parseLocalDate } from "./date-utils";

// Only dates, scoped to this vault and device. No filenames or journal text
// are added to data.json, synced into another vault or sent to a model.
const localKey = "mind-trace-journal:observed-days:v1";
function loadDays(app): Set<string> | null {
  if (!app?.loadLocalStorage) return null;
  try {
    const loaded = app.loadLocalStorage(localKey);
    return new Set(Array.isArray(loaded) ? loaded.filter(d => typeof d === "string" && parseLocalDate(d)) : []);
  } catch { return null; }
}

export function observedDays(app): Set<string> {
  return loadDays(app) ?? new Set<string>();
}

// The history page already has the full local index. Reuse it for a quiet
// hint without reading any files during search or assuming a daily streak.
export function inspectionHint(app, snapshot): string {
  const pending = observedDays(app);
  const found = new Set<string>(), duplicate = new Set<string>();
  for (const { date } of snapshot.entries) {
    pending.delete(date);
    if (found.has(date)) duplicate.add(date);
    found.add(date);
  }
  const hints = [];
  if (duplicate.size) hints.push(duplicate.size + " 天有多份日记");
  const invalid = (snapshot.ignoredFiles || 0) + (snapshot.eventStats?.invalid || 0);
  if (invalid) hints.push(invalid + " 篇格式异常");
  // An unparseable file may itself be the missing day.
  if (pending.size && !snapshot.ignoredFiles) hints.push(pending.size + " 个记录日暂未找到");
  return hints.join(" · ");
}

export function rememberDays(app, dates: string[], remove = false) {
  const seen = loadDays(app);
  if (!seen || !app.saveLocalStorage) return false;
  const n = seen.size;
  for (const day of dates) {
    if (typeof day !== "string" || !parseLocalDate(day)) continue;
    if (remove) seen.delete(day); else seen.add(day);
  }
  try {
    if (seen.size !== n) app.saveLocalStorage(localKey, [...seen].sort());
    return true;
  } catch { return false; } // A full local store must not block diary saves.
}

export class JournalNeedsCheck extends Error {
  constructor(public day: string, message = "这一天的日记格式异常，请先检查记录完整性。") {
    super(message);
  }
}

export class AmbiguousJournal extends JournalNeedsCheck {
  constructor(day: string) {
    super(day,day + " 有多份日记。请先核对，再从选定的那篇补写。");
  }
}

export function journalMetadata(meta, date?: string) {
  return meta?.["mind-trace"] === true && meta["report-type"] == null &&
    !meta["mind-trace-backup"] && !meta["mind-trace-observation"] && !meta["mind-trace-report"] &&
    (date === undefined || meta.date === date);
}
export function filenameDate(path: string) {
  const day = path.split("/").at(-1)?.match(/^(\d{4}-\d{2}-\d{2})(?=[-. (（_])/)?.[1];
  return day && parseLocalDate(day) ? day : "";
}
