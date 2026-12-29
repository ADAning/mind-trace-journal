// Continuity / Callback Engine(Phase 2 MVP)
// 纯本地、轻量的连续记忆层:候选检索、排名、Callback History 与反馈识别。
// 不新增 LLM 调用:候选只在现有追问请求中作为背景提供给模型。
import { localDateString, localTimeString, parseLocalDate } from "./date-utils";

export var CALLBACK_DORMANT_DAYS_DEFAULT = 21;
export var CALLBACK_HISTORY_CAP_DEFAULT = 500;
var CALLBACK_TYPES = ["open_loop", "entity", "event", "growth", "original"];
var OPEN_LOOP_TYPES = /* @__PURE__ */ new Set(["intention", "open_loop"]);
var OPEN_LOOP_STATUSES = /* @__PURE__ */ new Set(["ongoing", "planned", "blocked", "uncertain"]);
var ENTITY_STOPWORDS = /* @__PURE__ */ new Set([
  "我们", "他们", "你们", "自己", "今天", "昨天", "明天", "前天", "后天", "现在", "之前", "以后", "之后", "最近",
  "事情", "问题", "时候", "时间", "感觉", "觉得", "可能", "应该", "已经", "没有", "但是", "因为", "所以", "还是",
  "就是", "如果", "然后", "这个", "那个", "什么", "怎么", "一个", "一些", "有点", "比较", "非常", "真的", "其实",
  "工作", "生活", "心情", "状态", "方面", "情况", "东西", "大家", "别人", "一次", "一天", "很多", "一些"
]);

export function isOpenLoopEvent(record) {
  const type = typeof record?.type === "string" ? record.type : "";
  const status = typeof record?.status === "string" ? record.status : "";
  return OPEN_LOOP_TYPES.has(type) || OPEN_LOOP_STATUSES.has(status);
}
function compactText(value) {
  return String(value ?? "").replace(/\s+/g, "").trim();
}
function bigrams(value) {
  const compact = compactText(value);
  const set = /* @__PURE__ */ new Set();
  for (let index = 0; index < compact.length - 1; index += 1) {
    set.add(compact.slice(index, index + 2));
  }
  return set;
}
function overlapSize(left, right) {
  let count = 0;
  for (const gram of left) {
    if (right.has(gram)) count += 1;
  }
  return count;
}
function daysSince(dateString, now) {
  const target = parseLocalDate(dateString);
  if (target === null || Number.isNaN(target.getTime())) return Number.POSITIVE_INFINITY;
  const today = parseLocalDate(localDateString(now));
  if (today === null) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.round((today.getTime() - target.getTime()) / 864e5));
}
function isFutureRecord(record, now) {
  const recordDate = typeof record?.date === "string" ? record.date : "";
  const referenceDate = localDateString(now);
  if (recordDate.length === 0 || recordDate < referenceDate) {
    return false;
  }
  if (recordDate > referenceDate) {
    return true;
  }
  const recordTime = typeof record?.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(record.time) ? record.time : "";
  return recordTime.length > 0 && recordTime > localTimeString(now);
}
function loopState(record, now, dormantDays) {
  const silence = daysSince(record.date, now);
  if (silence === Number.POSITIVE_INFINITY) return "active";
  const threshold = Math.min(90, Math.max(7, Math.round(Number(dormantDays) || CALLBACK_DORMANT_DAYS_DEFAULT)));
  return silence >= threshold ? "dormant" : "active";
}
function openLoopCandidate(record, now, dormantDays) {
  const state = loopState(record, now, dormantDays);
  const silence = daysSince(record.date, now);
  const loopBoost = record.status === "blocked" ? 4 : record.status === "uncertain" ? 3 : state === "dormant" ? 2 : 2;
  const recency = Math.max(0, 6 - Math.min(silence, 60) / 10);
  return {
    id: `cb-loop-${record.id}`,
    kind: "open_loop",
    sourceId: record.id,
    filePath: record.filePath,
    sessionIndex: record.sessionIndex,
    eventIndex: record.eventIndex,
    date: record.date,
    time: record.time,
    type: record.type,
    status: record.status,
    title: record.title,
    summary: record.summary,
    traces: record.traces,
    arguments: record.arguments,
    relations: record.relations,
    elements: record.elements,
    loopState: state,
    silenceDays: silence,
    matchStrength: 1,
    score: 8 + loopBoost + recency + 1
  };
}
function entityCandidates(sessionText, records, now) {
  const normalized = compactText(sessionText);
  const latestByName = /* @__PURE__ */ new Map();
  for (const record of Array.isArray(records) ? records : []) {
    if (isFutureRecord(record, now)) continue;
    for (const element of Array.isArray(record?.elements) ? record.elements : []) {
      const name = String(element?.name ?? "").trim();
      if (name.length < 2 || ENTITY_STOPWORDS.has(name)) continue;
      const key = `${element?.kind ?? "topic"}:${name}`;
      const current = latestByName.get(key);
      if (current === void 0 || record.date > current.date || record.date === current.date && record.time > current.time) {
        latestByName.set(key, { record, name, kind: element?.kind ?? "topic" });
      }
    }
  }
  const candidates = [];
  for (const { record, name, kind } of latestByName.values()) {
    if (!normalized.includes(name)) continue;
    const strength = name.length >= 3 ? 3 : 1;
    const silence = daysSince(record.date, now);
    const recency = Math.max(0, 6 - Math.min(silence, 60) / 10);
    candidates.push({
      id: `cb-entity-${record.id}`,
      kind: "entity",
      sourceId: record.id,
      filePath: record.filePath,
      sessionIndex: record.sessionIndex,
      eventIndex: record.eventIndex,
      date: record.date,
      time: record.time,
      type: record.type,
      status: record.status,
      title: record.title,
      summary: record.summary,
      traces: record.traces,
      arguments: record.arguments,
      relations: record.relations,
      elements: record.elements,
      entityKind: kind,
      entityName: name,
      silenceDays: silence,
      matchStrength: strength,
      score: 5 + strength + recency
    });
  }
  return candidates;
}
function eventCandidates(sessionText, records, now, loopIds) {
  const sessionGrams = bigrams(sessionText);
  const candidates = [];
  for (const record of Array.isArray(records) ? records : []) {
    if (isFutureRecord(record, now) || loopIds.has(record.id)) continue;
    const text = compactText(`${record.title}${record.summary}`);
    const overlap = overlapSize(sessionGrams, bigrams(text));
    if (overlap < 3) continue;
    const silence = daysSince(record.date, now);
    const recency = Math.max(0, 6 - Math.min(silence, 60) / 10);
    candidates.push({
      id: `cb-event-${record.id}`,
      kind: "event",
      sourceId: record.id,
      filePath: record.filePath,
      sessionIndex: record.sessionIndex,
      eventIndex: record.eventIndex,
      date: record.date,
      time: record.time,
      type: record.type,
      status: record.status,
      title: record.title,
      summary: record.summary,
      traces: record.traces,
      arguments: record.arguments,
      relations: record.relations,
      elements: record.elements,
      silenceDays: silence,
      matchStrength: Math.min(3, overlap - 2),
      score: 4 + Math.min(3, overlap - 2) + recency
    });
  }
  return candidates;
}
export function repetitionPenalty(candidate, history, now) {
  const entries = (Array.isArray(history) ? history : []).filter((entry) => entry?.id === candidate.sourceId);
  if (entries.length === 0) return 0;
  const latest = entries[0];
  if (latest?.feedback === "rejected" && daysSince(latest.date, now) <= 30) return 8;
  // Synced display history can postdate a backfilled day. An explicit
  // rejection still takes precedence, but later displays aren't repeats yet.
  const asOf = localDateString(now);
  let penalty = 0;
  for (const entry of entries) {
    if (entry.status !== "shown" || entry.date > asOf) continue;
    const age = daysSince(entry.date, now);
    if (age <= 7) return 6;
    if (age <= 14) penalty = 3;
  }
  return penalty;
}
export function growthCandidates(sessionText, calibrated, signals, options: any = {}) {
  const text = compactText(sessionText);
  const sessionGrams = bigrams(text);
  const list = Array.isArray(calibrated) ? calibrated : [];
  const now = options.now instanceof Date ? options.now : /* @__PURE__ */ new Date();
  const today = localDateString(now);
  const candidates = [];
  for (const entry of list) {
    if (entry.feedback !== "confirmed") continue;
    if (typeof entry.nowDate === "string" && entry.nowDate > today) continue;
    if (entry.type === "experiment") {
      const probe = compactText(entry.experiment);
      if (probe.length === 0) continue;
      const overlap = overlapSize(sessionGrams, bigrams(probe));
      if (overlap < 2) continue;
      candidates.push({
        id: "cb-growth-" + entry.id,
        kind: "growth",
        sourceId: "growth:" + entry.id,
        filePath: "",
        sessionIndex: 0,
        eventIndex: 0,
        reportPath: typeof entry.sourcePath === "string" ? entry.sourcePath : "",
        date: typeof entry.nowDate === "string" ? entry.nowDate : "",
        time: "",
        title: "你采纳过的小实验",
        summary: entry.experiment,
        silenceDays: 0,
        matchStrength: Math.min(3, overlap - 1),
        score: 6 + Math.min(3, overlap - 1)
      });
      continue;
    }
    const nowSignal = (Array.isArray(signals) ? signals : []).find((signal) => signal.id === entry.nowSignalId);
    if (nowSignal === void 0) continue;
    const probe = compactText(entry.experiment.length > 0 ? entry.experiment : nowSignal.evidence);
    if (probe.length === 0) continue;
    const overlap = overlapSize(sessionGrams, bigrams(probe));
    if (overlap < 2) continue;
    candidates.push({
      id: "cb-growth-" + entry.id,
      kind: "growth",
      sourceId: "growth:" + entry.id,
      filePath: nowSignal.filePath,
      sessionIndex: nowSignal.sessionIndex,
      eventIndex: nowSignal.eventIndex,
      date: entry.nowDate,
      time: "",
      title: entry.experiment.length > 0 ? "你确认过的小实验" : "你确认过的变化",
      summary: entry.experiment.length > 0 ? entry.experiment : nowSignal.evidence,
      silenceDays: 0,
      matchStrength: Math.min(3, overlap - 1),
      score: 6 + Math.min(3, overlap - 1)
    });
  }
  return candidates;
}
export function rankCallbackCandidates(sessionText, records, options: any = {}) {
  const text = String(sessionText ?? "").trim();
  const list = Array.isArray(records) ? records : [];
  const now = options.now instanceof Date ? options.now : /* @__PURE__ */ new Date();
  const history = Array.isArray(options.history) ? options.history : [];
  const limit = Math.min(10, Math.max(1, Math.round(Number(options.limit) || 3)));
  if (text.length === 0) return [];
  const seenLoops = /* @__PURE__ */ new Set();
  const candidates = [];
  for (const record of list) {
    if (isFutureRecord(record, now) || !isOpenLoopEvent(record)) continue;
    const relevant = overlapSize(bigrams(text), bigrams(`${record.title} ${record.summary}`)) >= 3 || (record.elements ?? []).some((e) => String(e.name ?? "").length >= 2 && !ENTITY_STOPWORDS.has(e.name) && text.includes(e.name));
    if (!relevant) continue;
    seenLoops.add(record.id);
    candidates.push(openLoopCandidate(record, now, options.dormantDays));
  }
  for (const candidate of entityCandidates(text, list, now)) {
    candidates.push(candidate);
  }
  for (const candidate of eventCandidates(text, list, now, seenLoops)) {
    candidates.push(candidate);
  }
  const deduped = /* @__PURE__ */ new Map();
  for (const candidate of candidates) {
    if (deduped.has(candidate.sourceId)) {
      const existing = deduped.get(candidate.sourceId);
      if (candidate.score > existing.score) deduped.set(candidate.sourceId, candidate);
      continue;
    }
    deduped.set(candidate.sourceId, candidate);
  }
  return [...deduped.values()].map((candidate) => {
    const penalty = repetitionPenalty(candidate, history, now);
    return { ...candidate, score: candidate.score - penalty };
  }).filter((candidate) => candidate.score >= 4).sort((left, right) => right.score - left.score || right.date.localeCompare(left.date)).slice(0, limit);
}
export function callbackCandidatesBlock(candidates) {
  const lines = [];
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    if (candidate.memoryRef) {
      lines.push(`- ${candidate.memoryRef}（${candidate.date}）`);
      continue;
    }
    const id = typeof candidate?.id === "string" ? candidate.id : "";
    const prefix = id.length > 0 ? `[候选 ID: ${id}] ` : "";
    if (candidate.kind === "open_loop") {
      const state = candidate.loopState === "dormant" ? `已 ${candidate.silenceDays} 天未关联新的后续记录` : `最近提到于 ${candidate.date}`;
      lines.push(`- ${prefix}未决(${candidate.date},${state}):“${candidate.title}”`);
    } else if (candidate.kind === "growth") {
      lines.push("- " + prefix + "成长线索(" + candidate.date + " 确认):" + candidate.summary);
    } else if (candidate.kind === "entity") {
      lines.push(`- ${prefix}人物/对象(${candidate.entityName},上次出现在 ${candidate.date}):“${candidate.title}”`);
    } else {
      lines.push(`- ${prefix}事件(${candidate.date}):“${candidate.title}”——${candidate.summary}`);
    }
  }
  return lines.join("\n");
}
export function normalizeCallbackHistory(value, cap = CALLBACK_HISTORY_CAP_DEFAULT) {
  const list = Array.isArray(value) ? value : [];
  const result = [];
  for (const item of list) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const id = typeof item.id === "string" ? item.id.slice(0, 160) : "";
    const date = typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : "";
    const type = CALLBACK_TYPES.includes(item.type) ? item.type : "";
    const status = typeof item.status === "string" && item.status.length > 0 ? item.status.slice(0, 20) : "shown";
    const feedback = typeof item.feedback === "string" && item.feedback.length > 0 ? item.feedback.slice(0, 20) : "none";
    if (id.length === 0 || date.length === 0) continue;
    result.push({ id, date, type, status, feedback });
  }
  result.sort((left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id));
  const capped = Math.min(2000, Math.max(50, Math.round(Number(cap) || CALLBACK_HISTORY_CAP_DEFAULT)));
  return result.slice(0, capped);
}
export function callbackHistoryEntry(candidate, status = "shown", feedback = "none", now = /* @__PURE__ */ new Date()) {
  return {
    id: candidate.sourceId,
    date: localDateString(now),
    type: candidate.kind,
    status,
    feedback
  };
}
export function callbackShownToday(history, now = /* @__PURE__ */ new Date()) {
  const today = localDateString(now);
  return (Array.isArray(history) ? history : []).some((entry) => entry?.date === today && entry?.status === "shown");
}
var CALLBACK_CORRECTION_PATTERN = /^(不对|不是|不是一回事|不是这个|你理解错了|你搞错了|你记错了|记错了|记混了|没这回事|没关系|无关|别提|别再提|别翻旧账)/;
export function callbackCorrectionDetected(answerText) {
  const trimmed = String(answerText ?? "").trim();
  return CALLBACK_CORRECTION_PATTERN.test(trimmed);
}
