import { stableReviewId } from "./review-engine";
import { parseLocalDate } from "./date-utils";

export type ReadingRef = { date: string; eventId: string; text?: string };
export type QuietRule = {
  id: string; action: "pause" | "apart";
  refs: { key: string; date: string }[];
};
export const referenceKey = (id: string) => stableReviewId("ref", id);
export const readingGroupId = (refs: ReadingRef[]) => stableReviewId("seeing", JSON.stringify(refs.map(s => s.eventId).sort()));

function ruleId(action: QuietRule["action"], keys: string[]) {
  return stableReviewId("quiet", JSON.stringify([action, keys.slice().sort()]));
}
export function feedbackRule(action: QuietRule["action"], sources: ReadingRef[]): QuietRule {
  const refs = sources.map(s => ({ key: referenceKey(s.eventId), date: s.date }));
  return { action, refs, id: ruleId(action, refs.map(r => r.key)) };
}
export function normalizeQuietRules(value: unknown): QuietRule[] {
  if (!Array.isArray(value)) return [];
  const rules = new Map<string, QuietRule>();
  for (const row of value) {
    if (!row || !["pause", "apart"].includes(row.action) || !Array.isArray(row.refs)) continue;
    if (row.refs.length !== (row.action === "pause" ? 1 : 2) ||
      row.refs.some(r => !r || typeof r.key !== "string" || !/^ref_[0-9a-f]{8}$/.test(r.key) || typeof r.date !== "string" || !parseLocalDate(r.date))) continue;
    const keys = row.refs.map(r => r.key);
    if (new Set(keys).size !== keys.length || ruleId(row.action, keys) !== row.id) continue;
    rules.set(row.id, { id: row.id, action: row.action, refs: row.refs.map(r => ({ key: r.key, date: r.date })) });
  }
  return [...rules.values()];
}

// A quote and its uniquely matched event are two addresses for a single
// source. Only the addresses and dates are durable, never a copy of the diary.
export function readingPolicy(rules: QuietRule[] = []) {
  const paused = new Set<string>(), apart = new Map<string, Set<string>>();
  const aliases = new Map<string, Set<string>>();
  const dates = new Set<string>();
  for (const row of rules) {
    const [a,b] = row.refs;
    for (const ref of row.refs) dates.add(ref.date);
    if (row.action === "pause") paused.add(a.key);
    else for (const [x,y] of [[a,b],[b,a]]) {
      if (!apart.has(x.key)) apart.set(x.key, new Set());
      apart.get(x.key).add(y.key);
    }
  }
  const connect = (id: string, other: string) => {
    const a = referenceKey(id), b = referenceKey(other);
    if (!aliases.has(a)) aliases.set(a, new Set([a]));
    if (!aliases.has(b)) aliases.set(b, new Set([b]));
    aliases.get(a).add(b);
    aliases.get(b).add(a);
  };
  const keys = (id: string) => {
    const key = referenceKey(id);
    return aliases.get(key) ?? [key];
  };
  const isPaused = (id: string) => paused.size > 0 && Array.from(keys(id)).some(k => paused.has(k));
  const separated = (ids: string[]) => {
    if (!apart.size || ids.length < 2) return false;
    const visited = new Set<string>();
    for (const id of ids) {
      const group = keys(id);
      for (const key of group) for (const other of apart.get(key) ?? []) if (visited.has(other)) return true;
      for (const key of group) visited.add(key);
    }
    return false;
  };
  // Old evidence can itself contain a pair that has since been split.
  // Only exclude new material that conflicts with an existing source.
  const separatedFrom = (existing: Iterable<string>, next: string) => {
    if (!apart.size) return false;
    const rejected = new Set<string>();
    for (const key of keys(next)) for (const other of apart.get(key) ?? []) rejected.add(other);
    if (rejected.size) for (const id of existing)
      for (const key of keys(id)) if (rejected.has(key)) return true;
    return false;
  };
  return { dates, connect, isPaused, separated, separatedFrom };
}
