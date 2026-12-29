import { referenceMatches } from "./week-editor";
import { REPORT_STANDARD, WEEKLY_STANDARD } from "./report-format";
import { MemoryItem, MemorySource, memoryFingerprint } from "./shared-memory";
import { parseSavedReport } from "./saved-weekly-report-view";
import { parseObservationMarkdown } from "./weekly-report";
import { parseFrontmatter } from "./saved-journal";
import { parseLocalDate, localDateString } from "./date-utils";
import { buildReviewEvidence } from "./review-engine";

export function reportMemoryId(path: string, report: any, slot: string) {
  return `document:${path}:${report.memoryGeneration ? `${report.memoryGeneration}:` : ""}${slot}`;
}
export interface MemoryDocument { path: string; generatedAt: string; report?: any; mirror?: any }
const day = value => {
  const text = String(value ?? "");
  const timestamp = new Date(text);
  return text.includes("T") && !Number.isNaN(timestamp.getTime()) ? localDateString(timestamp) : text.slice(0, 10);
};
const key = e => JSON.stringify([e.date, e.time ?? "", e.title ?? "", e.summary ?? ""]);
const unique = <T>(values: T[]) => [...new Set(values)];

/** Legacy derived claims from replaced periods are no longer live evidence. User decisions remain inspectable. */
export function invalidateReplacedReportMemory(review: any, documents: MemoryDocument[]) {
  const replaced = documents.filter(d => d.report?.memoryGeneration);
  const next = { ...review };
  for (const field of ["observations", "lightChanges", "narrativeAttributions", "narrativeCallbacks"]) {
    next[field] = (review[field] ?? []).map(item => replaced.some(d => (item.reportPath ? item.reportPath === d.path : item.period?.start === d.report.periodStart && item.period?.end === d.report.periodEnd) && item.reportGeneration !== d.report.memoryGeneration) ? { ...item, dirty: true, invalidReason: "对应报告已重新生成，旧观察需重新核对" } : item);
  }
  // The report owns the verified copy. A second, excerpt-only copy would survive edits to a trace.
  const bound = new Set(documents.flatMap(d => (d.report?.chapters ?? []).flatMap(c => c.callback?.evidenceRefs ? [c.callback.id] : [])));
  next.narrativeCallbacks = next.narrativeCallbacks.filter(item => !bound.has(item.id));
  return next;
}

/** Cached parsing only; projections are recomputed against current diary evidence. */
export class MemoryDocumentIndex {
  private cache = new Map<string, { mtime: number; document: MemoryDocument | null }>();
  constructor(private app: any) {}
  async load() {
    const documents: MemoryDocument[] = []; const versions = []; let ignored = 0;
    const paths = new Set<string>();
    for (const file of this.app.vault.getMarkdownFiles()) {
      const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (!fm?.["mind-trace-report"] && !(fm?.["mind-trace-observation"] && Number(fm["mind-trace-observation-version"]) === 3)) continue;
      paths.add(file.path); const mtime = file.stat.mtime;
      versions.push({ path: file.path, mtime });
      let cached = this.cache.get(file.path);
      if (!cached || cached.mtime !== mtime) {
        let document: MemoryDocument | null = null;
        try {
          const content = await this.app.vault.cachedRead(file);
          const metadata = parseFrontmatter(content);
          document = metadata["mind-trace-observation"]
            ? { path: file.path, generatedAt: String(metadata["generated-at"] ?? ""), mirror: parseObservationMarkdown(content, file.path) }
            : { path: file.path, generatedAt: String(metadata["generated-at"] ?? ""), report: parseSavedReport(content, metadata) };
        } catch { /* Surface incomplete coverage without letting one broken file block recall. */ }
        cached = { mtime, document }; this.cache.set(file.path, cached);
      }
      if (cached.document) documents.push(cached.document); else ignored++;
    }
    for (const path of this.cache.keys()) if (!paths.has(path)) this.cache.delete(path);
    return { documents, versions, ignored };
  }
}

export function projectDocumentMemory(documents: MemoryDocument[], snapshot: any, base: MemoryItem[], asOf: string, callbacks: any[] = []): MemoryItem[] {
  const result: MemoryItem[] = [];
  const records = snapshot.eventRecords ?? [];
  const liveByKey = new Map(records.filter(e => e.date <= asOf).map(e => [key(e), e]));
  const refsById = new Map(base.filter(m => m.origin === "journal").flatMap(m => m.sources).map(s => [s.id, s]));
  const liveEvidence = new Map(buildReviewEvidence({ period: { type: "monthly", start: "1970-01-01", end: asOf }, entries: snapshot.entries ?? [], events: { records } }).map(e => [e.id, e]));
  const add = (value: Omit<MemoryItem, "fingerprint">) => result.push({ ...value, fingerprint: memoryFingerprint(value) });
  const eligible = documents.filter(d => parseLocalDate(day(d.generatedAt)) && day(d.generatedAt) <= asOf).sort((a, b) => a.generatedAt.localeCompare(b.generatedAt) || a.path.localeCompare(b.path));
  for (const doc of eligible.filter(d => d.report)) {
    const report = doc.report; const knownAt = day(doc.generatedAt);
    const observations = report.period?.type === "monthly" || report.noticings?.length
      ? (report.noticings ?? []).map((n, index) => ({ ...n, slot: `month:${index}` }))
      : (report.chapters ?? []).flatMap((chapter, index) => [
        ...(chapter.topicInsight ? [{ ...chapter.topicInsight, text: chapter.topicInsight.observation, uncertainty: chapter.topicInsight.question, slot: `week:${index}` }] : []),
        ...(chapter.callback?.evidenceRefs ? [{ ...chapter.callback, slot: `callback:${index}` }] : [])
      ]);
    for (const observation of observations) {
      const feedback = observation.slot.startsWith("callback:") ? callbacks.find(c => c.id === observation.id)?.feedback : null;
      let refs: MemorySource[] = []; let missing = false;
      if (observation.evidenceRefs) {
        const expected = observation.evidenceIds ?? [];
        const links = observation.evidenceRefs;
        if (!Array.isArray(links) || links.length < 2 || expected.length !== links.length || new Set(links.map(r => r?.date)).size < 2) continue;
        refs = links.flatMap(link => {
          const live = liveEvidence.get(link?.id);
          const matches = records.filter(e => e.id === link?.eventId && e.date === link.date);
          const ref = refsById.get(`event:${link?.eventId}`);
          if (!ref || !expected.includes(link.id) || live?.eventId !== link.eventId || matches.length !== 1 || !referenceMatches(link, matches[0])) {
            missing = true; return [];
          }
          return [ref];
        });
      } else if (observation.evidenceKeys) {
        refs = observation.evidenceKeys.flatMap(k => {
          const record: any = liveByKey.get(k); const ref = record && refsById.get(`event:${record.id}`);
          const stored = report.eventSnapshot?.records?.filter(e => key(e) === k);
          if (!ref || records.filter(e => key(e) === k).length !== 1 || (stored?.length && (stored.length !== 1 || stored[0].status !== record.status))) missing = true;
          return ref ? [ref] : [];
        });
      } else {
        refs = (observation.evidenceIds ?? []).flatMap(id => {
          const live: any = liveEvidence.get(id);
          const current: any = records.find(e => e.id === live?.eventId);
          const events = report.eventSnapshot?.records ?? [];
          let stored = current && events.find(e => e.id === current.id);
          if (current && !stored) {
            // Old Markdown had no source IDs. Only accept an unambiguous exact match.
            const matches = events.filter(e => !e.sourceId && (!e.id || e.id.startsWith("snapshot#")) && key(e) === key(current));
            if (matches.length === 1 && records.filter(e => key(e) === key(current)).length === 1) stored = matches[0];
          }
          const ref = live?.eventId ? refsById.get(`event:${live.eventId}`) : [...refsById.values()].find(s => s.id.startsWith("diary:") && s.filePath === live?.filePath && s.date === live?.date);
          if (!ref || (live?.eventId && (!current || !stored || key(stored) !== key(current) || stored.status !== current.status))) { missing = true; return []; }
          return [ref];
        });
      }
      const text = [observation.text, observation.explanation && `可能的解释：${observation.explanation}`, observation.alternative && `其他解释与例外：${observation.alternative}`, observation.uncertainty && `仍不确定：${observation.uncertainty}`].filter(Boolean).join("\n");
      const dates = refs.map(s => s.date).sort();
      add({ id: reportMemoryId(doc.path, report, observation.slot), kind: "observation", documentPath: doc.path, text, start: dates[0] ?? knownAt, end: dates.at(-1) ?? knownAt, knownAt,
        status: missing || !refs.length ? "needs-review" : feedback?.value === "rejected" ? "rejected"
          : feedback?.value === "confirmed" && day(feedback.updatedAt) <= asOf ? "confirmed" : "active", origin: "review", hypothesis: true, sources: unique(refs), counterSources: [],
        topics: unique(refs.flatMap(ref => base.find(m => m.id === ref.id)?.topics ?? [])), relatedIds: refs.map(s => s.id), reason: `报告观察；形成于 ${knownAt}；来源 ${doc.path}` });
    }
  }
  // A later snapshot supersedes the same adopted attempt. An unaccepted suggestion never becomes a plan.
  const attempts = new Map<string, { doc: MemoryDocument; attempt: any }>();
  for (const doc of eligible.filter(d => d.mirror?.inquiry)) for (const attempt of doc.mirror.inquiry.attempts ?? []) {
    if (day(attempt.startedAt) <= asOf) attempts.set(`${doc.mirror.inquiry.id}:${attempt.id}`, { doc, attempt });
  }
  for (const [id, { doc, attempt }] of attempts) {
    const started = day(attempt.startedAt); if (!parseLocalDate(started)) continue;
    const reviewed = day(attempt.reviewedAt); const hasReview = !!parseLocalDate(reviewed) && reviewed <= asOf;
    const knownAt = hasReview ? reviewed : started;
    const outcome = hasReview ? String(attempt.outcome ?? "") : "";
    const text = `用户采纳的尝试：${attempt.action}\n采纳不代表已执行。${attempt.signal ? `\n原先想留意：${attempt.signal}` : ""}${outcome ? `\n用户记录的实际结果：${outcome}` : "\n尚无截至该日的结果记录；不能判定成功或失败。"}`;
    const ref: MemorySource = { id: `mirror-attempt:${id}`, date: knownAt, filePath: doc.path, sessionIndex: 0, text, fingerprint: memoryFingerprint([attempt.action, knownAt, outcome, hasReview ? attempt.status : "trying"]) };
    add({ id: ref.id, kind: "experiment", documentPath: doc.path, text, start: started, end: knownAt, knownAt, status: hasReview && attempt.status === "stopped" ? "paused" : hasReview && attempt.status === "reviewed" ? "resolved" : "active", origin: "user", hypothesis: false, sources: [ref], counterSources: [], topics: [], relatedIds: [], reason: `用户选择与结果；${doc.path}` });
  }
  for (const observation of result.filter(m => m.kind === "observation")) {
    const related = result.filter(other => other.id !== observation.id && other.kind === "observation" && other.sources.some(s => observation.sources.some(ref => ref.id === s.id)));
    observation.relatedIds = unique([...observation.relatedIds, ...related.map(other => other.id)]);
  }
  return result;
}

/** Keep old report prose from bypassing a revision already selected as a constraint. */
export function applyReportMemoryConstraints(descriptors: any[], result: any) {
  const constraints = new Map((result?.constraints ?? []).map(c => [c.id, c]));
  const excluded = new Set(result?.excludedIds ?? []);
  const revise = (value, id, weekly = false) => {
    if (excluded.has(id) || value.evidenceRefs?.some(ref => excluded.has("event:" + ref.eventId))) return null;
    const constraint: any = constraints.get(id);
    if (!constraint) return value;
    if (["rejected", "expired", "needs-review", "paused"].includes(constraint.status)) return null;
    return weekly ? { ...value, observation: constraint.text, question: "" } : { ...value, text: constraint.text, explanation: "", alternative: "", uncertainty: "用户已校准；以当前表述为准。" };
  };
  return descriptors.map(d => ({ ...d, report: { ...d.report,
    chapters: (d.report.chapters ?? []).map((chapter, index) => ({ ...chapter,
      callback: chapter.callback ? revise(chapter.callback, reportMemoryId(d.filePath, d.report, `callback:${index}`)) : null, topicInsight: chapter.topicInsight ? revise(chapter.topicInsight, reportMemoryId(d.filePath, d.report, `week:${index}`), true) : null })),
    noticings: (d.report.noticings ?? []).map((n, index) => revise(n, reportMemoryId(d.filePath, d.report, `month:${index}`))).filter(Boolean)
  } }));
}

/** Contemporary hypotheses for reconstruction, never inserted into historical memory. */
export function retrospectiveWeeklyHints(documents: MemoryDocument[], snapshot: any, base: MemoryItem[], period: any, revisedIds: Set<string> = new Set(), callbacks: any[] = []) {
  const hints = [];
  for (const doc of documents.filter(d => d.report?.reportType === "weekly" && [REPORT_STANDARD, WEEKLY_STANDARD].includes(d.report.contentStandard)
    && d.report.periodStart <= period.end && d.report.periodEnd >= period.start && d.report.periodEnd <= period.end
    && parseLocalDate(day(d.generatedAt)) && day(d.generatedAt) > period.end).sort((a, b) => a.report.periodStart.localeCompare(b.report.periodStart))) {
    // Reuse source validation only. Synthetic date is local to this check, never persisted or exposed as knownAt.
    const candidates = projectDocumentMemory([{ ...doc, generatedAt: period.end }], snapshot, base, period.end, callbacks);
    for (const item of candidates) {
      if (!["active", "confirmed"].includes(item.status) || revisedIds.has(item.id) || item.sources.some(s => s.date < period.start || s.date > period.end)) continue;
      const refs = item.sources.map(s => {
        const index = (snapshot.eventRecords ?? []).findIndex(e => `event:${e.id}` === s.id);
        return index < 0 ? null : `E${String(index + 1).padStart(3, "0")}`;
      });
      if (!refs.length || refs.some(ref => !ref)) continue;
      hints.push({ formedAt: doc.generatedAt, reportPath: doc.path, hypothesis: item.text, eventRefs: refs });
      if (hints.length >= 12) return hints;
    }
  }
  return hints;
}
