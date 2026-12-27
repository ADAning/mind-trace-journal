import { addLocalDays, localDateString } from "./date-utils";
import { answerReference } from "./answer-reference";
import { journalSentences } from "./connection-language";
import { concreteNames, ownSituation, readingTone, situationKeys } from "./history-recall";
import { stateMarks } from "./natural-state";
import { readingGroupId, readingPolicy, type ReadingRef } from "./reading-feedback";
import type { MemoryGroup } from "./long-memory";

export type ReturnOptions = {
  policy?: ReturnType<typeof readingPolicy>; dismissed?: string[]; groups?: MemoryGroup[];
  canReturn?: (sourceId: string) => boolean;
};
export function suggested(refs: ReadingRef[], options: ReturnOptions) {
  const ids = refs.map(r => r.eventId);
  return !ids.some(id => options.policy?.isPaused(id)) && !options.policy?.separated(ids)
    && !options.dismissed?.includes(readingGroupId(refs));
}

export function entrySource(entry, hint = "") {
  const words = (entry.answerTexts ?? []).filter(a => typeof a === "string" && a.trim());
  let first;
  for (const answer of words) {
    for (const text of journalSentences(answer)) {
      if (!text) continue;
      first ??= { answer, text };
      if (!hint || text.includes(hint)) return answerReference(entry, answer, text);
    }
  }
  if (first) return answerReference(entry, first.answer, first.text);
  return { date: entry.date, filePath: entry.filePath, eventId: "session:" + entry.id, text: entry.diary, verifiedQuote: "", fingerprint: "" };
}

function topicsIn(entry, groups: MemoryGroup[]) {
  const found = new Map<string, { text: string; answer: string }>();
  const people = (entry.events ?? []).flatMap(e => (e.elements ?? []).filter(p =>
    p.kind === "person" && p.name?.length >= 2 && p.name !== "自己").map(p => p.name));
  for (const answer of entry.answerTexts ?? []) {
    for (const text of journalSentences(answer)) {
      if (text.length < 4 || text.length > 200 || readingTone(text) === "mention") continue;
      const keys = situationKeys(text).filter(k => ownSituation(text, k, people));
      const named = concreteNames(text);
      for (const group of groups) {
        const names = [group.label, ...group.members.map(m => group.kind === "entity" ? m.slice(m.indexOf(":") + 1) : m)];
        if (group.kind === "entity" && !group.members.some(m => /^(?:activity|project|product):/.test(m))) continue;
        if (names.some(n => n.length >= 2 && text.toLocaleLowerCase().includes(n.toLocaleLowerCase()))) named.push(group.label);
      }
      for (const key of named.length ? named : keys) if (!found.has(key)) found.set(key, { text, answer });
    }
  }
  return found;
}

// Only a concrete shared activity, name or curated alias qualifies for an
// unsolicited return. Free-text fuzzy search is reserved for explicit queries.
export function relatedOriginal(latest, older: any[], options: ReturnOptions = {}) {
  const subjects = topicsIn(latest, options.groups ?? []);
  if (!subjects.size) return null;
  const picks = [];
  for (const entry of older) {
    if (entry.date >= latest.date) continue;
    const earlier = topicsIn(entry, options.groups ?? []);
    for (const [topic, now] of subjects) {
      const other = earlier.get(topic);
      if (!other || other.text === now.text) continue;
      const before = answerReference(entry, other.answer, other.text);
      const current = answerReference(latest, now.answer, now.text);
      if (!suggested([before, current], options) || options.canReturn?.(before.eventId) === false) continue;
      const different = [readingTone(now.text), readingTone(other.text)];
      const contrast = different.includes("lighter") && different.includes("harder");
      picks.push({ entry, before, current, topic, contrast });
    }
  }
  return picks.sort((a,b) => Number(b.contrast) - Number(a.contrast) || b.entry.date.localeCompare(a.entry.date))[0] ?? null;
}

function dailyPick(items, seed: string) {
  let hash = 2166136261;
  for (const char of seed) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return items[(hash >>> 0) % items.length];
}

export function rediscoverHistorySessions(entries, now = new Date(), options: ReturnOptions = {}) {
  const today = localDateString(now);
  const eligible = entries.filter(e => e.date <= today && e.eventState !== "invalid")
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.time ?? "").localeCompare(String(a.time ?? "")));
  const latest = eligible[0];
  if (!latest) return [];
  const used = new Set([latest.id]);
  const discoveries = [];
  const add = (kind: string, label: string, reason: string, entry, before = entry && entrySource(entry),
      current = kind === "anniversary" ? null : entrySource(latest)) => {
    if (!entry || used.has(entry.id)) return false;
    const refs = [before, current].filter(Boolean);
    if (!suggested(refs, options)) return false;
    used.add(entry.id);
    discoveries.push({ kind, label, reason, entry, refs, original: before.fingerprint ? before : null, excerpt: before.text });
    return true;
  };
  for (const e of eligible) if (e.date < today && e.date.slice(5) === today.slice(5) &&
    add("anniversary", "往年今日", "同一天，另一年的日记", e)) break;
  const cutoff = localDateString(addLocalDays(now, -30));
  const older = eligible.filter(e => e.date <= cutoff && !used.has(e.id));
  const themes = older.map(entry => ({ entry, shared: (entry.themes ?? []).filter(t => latest.themes?.includes(t)) }))
    .filter(c => c.shared.length && suggested([entrySource(c.entry, c.shared[0]), entrySource(latest, c.shared[0])], options));
  if (themes.length) {
    const n = Math.max(...themes.map(c => c.shared.length));
    const { entry, shared } = dailyPick(themes.filter(c => c.shared.length === n), today + ":theme");
    add("theme", "相似主题", "又写到了「" + shared.slice(0, 2).join("、") + "」", entry,
      entrySource(entry, shared[0]), entrySource(latest, shared[0]));
  } else {
    const match = relatedOriginal(latest, older, options);
    if (match) add("theme", "相似经历", "两次写到「" + match.topic + "」", match.entry, match.before, match.current);
  }
  const available = older.filter(e => !used.has(e.id));
  const marks = stateMarks(latest);
  if (marks.length) {
    for (const entry of available) {
      const early = stateMarks(entry);
      const match = early.find(m => marks.some(other => other.label === m.label && other.dimension === m.dimension));
      if (!match) continue;
      const current = marks.find(m => m.label === match.label && m.dimension === match.dimension);
      if (add("state", "相似状态", "两天都写到「" + match.label + "」", entry, match.source, current.source)) return discoveries;
    }
  }
  const keys = ["mood", "energy", "stress"];
  const scored = available.filter(e => keys.every(k => Number.isFinite(e[k]) && Number.isFinite(latest[k]))
    && suggested([entrySource(e), entrySource(latest)], options))
    .map(entry => ({ entry, distance: keys.reduce((n, k) => n + Math.abs(entry[k] - latest[k]), 0) }));
  if (scored.length) {
    const distance = Math.min(...scored.map(c => c.distance));
    const pick = dailyPick(scored.filter(c => c.distance === distance), today + ":state");
    add("state", "相似状态", "那天的三项自评与这次接近", pick.entry);
  }
  return discoveries;
}
