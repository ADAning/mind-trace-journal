// Raw Evidence Index / Viewpoint Signal / Preference(Phase 3)
// 全部派生自 historySnapshot,只存在内存,不持久化正文;偏好经用户确认后写入 data.json。
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";

var VIEWPOINT_TRACE_KINDS = ["thought", "judgment", "intention", "goal"];
var VIEWPOINT_KIND_LABELS = {
  thought: "想法",
  judgment: "判断",
  intention: "意向",
  goal: "目标"
};
export function viewpointSignalsFromRecords(records) {
  const signals = [];
  for (const record of Array.isArray(records) ? records : []) {
    for (const [traceIndex, trace] of (Array.isArray(record?.traces) ? record.traces : []).entries()) {
      const kind = typeof trace?.kind === "string" ? trace.kind : "";
      if (!VIEWPOINT_TRACE_KINDS.includes(kind)) continue;
      const text = String(trace?.text ?? "").trim();
      const evidence = String(trace?.evidence ?? "").trim();
      if (evidence.length === 0) continue;
      signals.push({
        id: "vp-" + record.id + ":" + kind + ((record.traces ?? []).slice(0, traceIndex).some((item) => item.kind === kind) ? ":" + traceIndex : ""),
        entityKeys: (record.elements ?? []).filter((e) => !["我", "自己", "工作", "生活", "今天", "明天"].includes(e.name)).map((e) => `${e.kind}:${e.name}`),
        themes: record.themes ?? [],
        kind,
        kindLabel: VIEWPOINT_KIND_LABELS[kind],
        text,
        evidence: evidence.length > 0 ? evidence : text,
        date: typeof record?.date === "string" ? record.date : "",
        time: typeof record?.time === "string" ? record.time : "",
        eventId: record?.id ?? "",
        eventTitle: typeof record?.title === "string" ? record.title : "",
        filePath: typeof record?.filePath === "string" ? record.filePath : "",
        sessionIndex: Number.isInteger(record?.sessionIndex) ? record.sessionIndex : 0,
        eventIndex: Number.isInteger(record?.eventIndex) ? record.eventIndex : 0
      });
    }
  }
  signals.sort((left, right) => left.date.localeCompare(right.date) || left.time.localeCompare(right.time));
  return signals;
}
export function evidenceUnitsFromEntries(entries) {
  const units = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const transcriptField = (Array.isArray(entry?.fields) ? entry.fields : []).find((field) => field?.key === "transcript");
    const transcript = typeof transcriptField?.text === "string" ? transcriptField.text : "";
    for (const quote of parseTranscriptQuotes(transcript)) {
      units.push({
        id: "raw-" + entry.id + ":" + quote.index,
        date: typeof entry?.date === "string" ? entry.date : "",
        sessionId: entry?.id ?? "",
        source: "answer",
        question: quote.question,
        quote: quote.answer,
        filePath: typeof entry?.filePath === "string" ? entry.filePath : "",
        sessionIndex: Number.isInteger(entry?.sessionIndex) ? entry.sessionIndex : 0,
        linkedEvents: [],
        entities: [],
        themes: Array.isArray(entry?.themes) ? [...new Set(entry.themes.map((value) => String(value ?? "").trim()).filter(Boolean))] : []
      });
    }
  }
  units.sort((left, right) => left.date.localeCompare(right.date));
  return units;
}
function parseTranscriptQuotes(transcript) {
  const lines = String(transcript ?? "").split("\n").map((line) => line.trim());
  const quotes = [];
  let currentQuestion = "";
  let currentAnswer = [];
  let index = 0;
  const flush = () => {
    const answer = currentAnswer.join(" ").trim();
    if (currentQuestion.length > 0 && answer.length > 0) {
      quotes.push({ index, question: currentQuestion, answer });
      index += 1;
    }
    currentAnswer = [];
  };
  for (const line of lines) {
    const questionMatch = /^>\s*\*\*(.+?)\*\*\s*$/.exec(line);
    if (questionMatch !== null) {
      flush();
      currentQuestion = questionMatch[1].trim();
      continue;
    }
    const answerLine = /^>\s*(.+)$/.exec(line);
    if (answerLine !== null) {
      currentAnswer.push(answerLine[1]);
    }
  }
  flush();
  return quotes;
}
export function splitSignalsByWindow(signals, nowStart, nowEnd, beforeStart, beforeEnd) {
  const list = Array.isArray(signals) ? signals : [];
  return {
    now: list.filter((signal) => signal.date >= nowStart && signal.date <= nowEnd),
    before: list.filter((signal) => signal.date >= beforeStart && signal.date <= beforeEnd)
  };
}
export function normalizePreferences(value) {
  const list = Array.isArray(value) ? value : [];
  const result = [];
  for (const item of list) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const text = typeof item.text === "string" ? item.text.trim().slice(0, 120) : "";
    const date = typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : "";
    if (text.length === 0) continue;
    if (result.some((existing) => existing.text === text)) continue;
    result.push({ id: "pref-" + (date || "unknown") + "-" + (result.length + 1), text, date: date.length > 0 ? date : localDateString(/* @__PURE__ */ new Date()) });
  }
  result.sort((left, right) => right.date.localeCompare(left.date));
  return result.slice(0, 20);
}
export function preferenceEntry(text, now = /* @__PURE__ */ new Date()) {
  return { id: "pref-" + localDateString(now) + "-" + Date.now().toString(36), text: String(text ?? "").trim().slice(0, 120), date: localDateString(now) };
}
export function preferencesSection(preferences) {
  const list = Array.isArray(preferences) ? preferences : [];
  if (list.length === 0) return "";
  return "\n用户已确认的偏好（记录与建议方式，请遵守）：\n" + list.map((item) => "- " + item.text).join("\n");
}
// The reading view quotes an answer only when it occurs in the original transcript.
// Missing or unreadable answers must not silently fall back to a generated paraphrase.
function sharedSubject(a, b) {
  const generic = new Set(["自己", "工作", "生活", "日常", "今天", "明天", "情绪", "想法", "其他"]);
  const elements = (a.entityKeys ?? []).filter(key => b.entityKeys?.includes(key)).map(key => key.slice(key.indexOf(":") + 1));
  const themes = (a.themes ?? []).filter(word => b.themes?.includes(word));
  const subjects = [...new Set([...elements, ...themes])].filter(word => word && !generic.has(word));
  // Day-wide tags can describe a completely different event. Only use a heading
  // both answers actually mention, and prefer the most specific common phrase.
  const inBoth = subjects.filter(word => word.length >= 2 && a.evidence.includes(word) && b.evidence.includes(word));
  return inBoth.sort((x, y) => y.length - x.length)[0] ?? "";
}

export function verifiedViewpointChanges(snapshot, now = new Date()) {
  const answers = new Map<string, string[]>();
  for (const item of snapshot.entries ?? []) {
    if (!item.filePath || !Array.isArray(item.answerTexts)) continue;
    answers.set(item.filePath + "#" + (item.sessionIndex ?? 0), item.answerTexts);
  }
  const signals = viewpointSignalsFromRecords(snapshot.eventRecords).filter(signal =>
    signal.evidence.length >= 6 && answers.get(signal.filePath + "#" + signal.sessionIndex)?.some(text => text.includes(signal.evidence)));
  const subjects = new Set<string>();
  const seen = new Set<string>();
  const words = (text: string) => text.normalize("NFKC").replace(/[\s\p{P}]/gu, "");
  return detectViewpointChanges(signals, { now, nowWindowStart: localDateString(addLocalDays(now, -27)), requireSubject: true })
    .map(pair => ({ ...pair, subject: sharedSubject(pair.before, pair.now) }))
    .filter(pair => {
      if (!pair.subject || subjects.has(pair.subject)) return false;
      const before = words(pair.before.evidence), after = words(pair.now.evidence);
      if (before === after || seen.has(before) || seen.has(after)) return false;
      seen.add(before);
      seen.add(after);
      subjects.add(pair.subject);
      return true;
    }).slice(0, 3);
}
// ---- Phase 4:Change Detection over viewpoint signals ----
export function detectViewpointChanges(signals, options: any = {}) {
  const list = Array.isArray(signals) ? signals : [];
  const now = options.now instanceof Date ? options.now : /* @__PURE__ */ new Date();
  const nowWindowStart = typeof options.nowWindowStart === "string" ? options.nowWindowStart : monthStartString(now);
  const minimumSpan = Math.min(60, Math.max(3, Math.round(Number(options.minimumSpanDays) || 3)));
  const changes = [];
  const related = (left, right) => {
    if (options.requireSubject && !sharedSubject(left, right)) return false;
    const sharedEntity = (left.entityKeys ?? []).some((key) => (right.entityKeys ?? []).includes(key));
    const sharedTheme = (left.themes ?? []).some((theme) => (right.themes ?? []).includes(theme));
    const overlap = bigramOverlap(left.evidence, right.evidence);
    return overlap >= 4 && (sharedEntity || sharedTheme || overlap >= 8);
  };
  const used = new Set<string>();
  for (const latest of [...list].filter((signal) => signal.date >= nowWindowStart && signal.date <= localDateString(now)).reverse()) {
    if (changes.length >= 6) break;
    if (used.has(latest.id)) continue;
    const relatedSignals = list.filter((signal) => signal.kind === latest.kind && signal.id !== latest.id && signal.date <= latest.date && related(signal, latest));
    const latestDate = parseLocalDate(latest.date);
    if (!latestDate) continue;
    const cutoff = localDateString(addLocalDays(latestDate, -minimumSpan));
    const before = relatedSignals.filter((signal) => !used.has(signal.id) && signal.date <= cutoff &&
      (options.requireSubject || signal.date < nowWindowStart) && signal.evidence !== latest.evidence).at(-1);
    if (!before) continue;
    const beforeDate = parseLocalDate(before.date);
    if (!beforeDate || !latestDate) continue;
    const spanDays = Math.round((latestDate.getTime() - beforeDate.getTime()) / 864e5);
    if (spanDays < minimumSpan) continue;
    const phrases = new Set([before.evidence, latest.evidence]);
    const middle = relatedSignals.filter(signal => {
      if (signal.date <= before.date || signal.date >= latest.date) return false;
      if (!options.requireSubject) return true;
      if (phrases.has(signal.evidence) || sharedSubject(signal, latest) !== sharedSubject(before, latest)) return false;
      phrases.add(signal.evidence);
      return true;
    }).slice(-3);
    // Similar subject matter is a comparison opportunity, never proof of a change.
    changes.push({
      id: "change-" + latest.kind + "-" + before.id + "-" + latest.id,
      type: "viewpoint_change", kind: latest.kind, kindLabel: VIEWPOINT_KIND_LABELS[latest.kind],
      before, now: latest, middle, spanDays,
      evidenceLabel: middle.length > 0 ? "同一话题的多次表达，变化仍需你判断" : "两次表达对照，尚不能判断是否持续"
    });
    used.add(latest.id); used.add(before.id); for (const signal of middle) used.add(signal.id);
  }
  changes.sort((left, right) => right.now.date.localeCompare(left.now.date));
  return changes;
}
function monthStartString(now) {
  const date = now instanceof Date ? now : /* @__PURE__ */ new Date();
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-01";
}
function bigramOverlap(left, right) {
  const compact = (value) => String(value ?? "").replace(/\s+/g, "").trim();
  const grams = (value) => {
    const text = compact(value);
    const set = /* @__PURE__ */ new Set();
    for (let index = 0; index < text.length - 1; index += 1) set.add(text.slice(index, index + 2));
    return set;
  };
  const a = grams(left);
  const b = grams(right);
  let count = 0;
  for (const gram of a) if (b.has(gram)) count += 1;
  return count;
}
export function normalizeUserCalibratedMemory(value) {
  const list = Array.isArray(value) ? value : [];
  const result = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of list) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const id = typeof item.id === "string" ? item.id.slice(0, 160) : "";
    if (id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    if (item.type === "experiment") {
      result.push({
        id,
        type: "experiment",
        kind: "suggestion",
        experiment: typeof item.experiment === "string" ? item.experiment.trim().slice(0, 200) : "",
        sourcePath: typeof item.sourcePath === "string" ? item.sourcePath.slice(0, 300) : "",
        feedback: "confirmed",
        beforeDate: "",
        nowDate: typeof item.nowDate === "string" ? item.nowDate.slice(0, 10) : "",
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt.slice(0, 20) : ""
      });
      continue;
    }
    result.push({
      id,
      type: item.type === "viewpoint_change" ? "viewpoint_change" : "viewpoint_change",
      kind: ["judgment", "thought", "intention", "goal"].includes(item.kind) ? item.kind : "judgment",
      beforeSignalId: typeof item.beforeSignalId === "string" ? item.beforeSignalId.slice(0, 200) : "",
      nowSignalId: typeof item.nowSignalId === "string" ? item.nowSignalId.slice(0, 200) : "",
      beforeDate: typeof item.beforeDate === "string" ? item.beforeDate.slice(0, 10) : "",
      nowDate: typeof item.nowDate === "string" ? item.nowDate.slice(0, 10) : "",
      feedback: ["confirmed", "partial", "rejected", "uncertain"].includes(item.feedback) ? item.feedback : "uncertain",
      experiment: typeof item.experiment === "string" ? item.experiment.trim().slice(0, 200) : "",
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt.slice(0, 20) : ""
    });
  }
  return result.slice(0, 100);
}
export function calibratedMemoryEntry(change, feedback, experiment = "", now = /* @__PURE__ */ new Date()) {
  return {
    id: change.id,
    type: "viewpoint_change",
    kind: change.kind,
    beforeSignalId: change.before.id,
    nowSignalId: change.now.id,
    beforeDate: change.before.date,
    nowDate: change.now.date,
    feedback,
    experiment: String(experiment ?? "").trim().slice(0, 200),
    updatedAt: /* @__PURE__ */ new Date().toISOString().slice(0, 19)
  };
}
export function findSignalById(signals, id) {
  return (Array.isArray(signals) ? signals : []).find((signal) => signal.id === id) ?? null;
}
export function experimentMemoryEntry(text, reportPath, key, now = /* @__PURE__ */ new Date()) {
  return {
    id: "exp-" + String(reportPath ?? "report") + "#" + String(key ?? ""),
    type: "experiment",
    kind: "suggestion",
    experiment: String(text ?? "").trim().slice(0, 200),
    sourcePath: String(reportPath ?? ""),
    feedback: "confirmed",
    beforeDate: "",
    nowDate: localDateString(now),
    updatedAt: now.toISOString().slice(0, 19)
  };
}
export function normalizeEchoFeedback(value) {
  const list = Array.isArray(value) ? value : [];
  const result = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of list) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const reportPath = typeof item.reportPath === "string" ? item.reportPath.slice(0, 300) : "";
    const key = typeof item.key === "string" ? item.key.slice(0, 40) : "";
    const feedback = ["liked", "rejected", "adopted"].includes(item.feedback) ? item.feedback : "";
    const updatedAt = typeof item.updatedAt === "string" ? item.updatedAt.slice(0, 20) : "";
    if (reportPath.length === 0 || key.length === 0 || feedback.length === 0) continue;
    const id = reportPath + "|" + key;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push({ id, reportPath, key, feedback, updatedAt });
  }
  return result.slice(0, 500);
}
export function echoFeedbackEntry(reportPath, key, feedback, now = /* @__PURE__ */ new Date()) {
  return { id: String(reportPath ?? "") + "|" + String(key ?? ""), reportPath: String(reportPath ?? ""), key: String(key ?? ""), feedback, updatedAt: now.toISOString().slice(0, 19) };
}
