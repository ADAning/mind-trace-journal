import { memoryEntityKey, type LongMemory } from "./long-memory";
import { buildReviewEvidence } from "./review-engine";
import { discoveryFingerprint, referenceMatches } from "./week-editor";
import { normalizeInquiryOrigin, type InquiryOrigin } from "./life-review";
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";

const invalidSource = "原来的记录已修改、删除或不再适用，请先重新核对来源。";
const eventKey = e => JSON.stringify([e.date, e.time ?? "", e.title ?? "", e.summary ?? ""]);

/** Older reports have no cross-period fingerprints. Require an unambiguous match with their own snapshot. */
export function captureInquiryOrigin(input, descriptor, history): InquiryOrigin {
  if (!descriptor || descriptor.periodStatus === "partial" || descriptor.periodEnd !== input.periodEnd ||
    input.periodEnd > localDateString(new Date()) || descriptor.filePath !== input.reportPath ||
    (input.reportMtime !== undefined && descriptor.modifiedAt !== input.reportMtime)) throw new Error(invalidSource);
  const records = history.eventRecords ?? [];
  let sources = input.sources;
  if (!sources?.length) {
    const live = records.filter(e => e.date >= descriptor.periodStart && e.date <= descriptor.periodEnd);
    const snapshot = descriptor.report.eventSnapshot?.records ?? [];
    const evidence = buildReviewEvidence({ period: { type: descriptor.type, start: descriptor.periodStart, end: descriptor.periodEnd }, entries: [], events: { records: live } });
    const legacyKeys = input.evidenceKeys?.length ? input.evidenceKeys : [];
    const refs = legacyKeys.length ? legacyKeys : input.evidenceIds ?? [];
    sources = refs.map(ref => {
      const id = evidence.find(e => e.id === ref)?.eventId;
      const matched = live.filter(e => legacyKeys.length ? eventKey(e) === ref : id && e.id === id);
      if (matched.length !== 1) throw new Error(invalidSource);
      const event = matched[0];
      const stored = snapshot.filter(e => eventKey(e) === eventKey(event) && e.status === event.status);
      if (stored.length !== 1) throw new Error(invalidSource);
      return { id: evidence.find(e => e.eventId === event.id)?.id, date: event.date, filePath: event.filePath, eventId: event.id, fingerprint: discoveryFingerprint(event) };
    });
  }
  const origin = normalizeInquiryOrigin({ ...input, sources, reportMtime: descriptor.modifiedAt });
  checkOrigin(origin, [descriptor], records);
  return origin;
}

function checkOrigin(origin: InquiryOrigin, reports, records) {
  const current = reports.some(d => d.filePath === origin.reportPath && d.periodEnd === origin.periodEnd &&
    d.periodStatus !== "partial" && d.modifiedAt === origin.reportMtime);
  if (!current || !origin.sources.every(ref => records.filter(row => referenceMatches(ref, row)).length === 1)) throw new Error(invalidSource);
}

/** This hint is used to rank already-authorized events. Local group names and IDs stay out of the catalog. */
function linkedToQuestion(memory: LongMemory | undefined, inquiry) {
  if (!memory || inquiry.focus === "changes") return () => false;
  const fold = (s: string) => s.normalize("NFKC").toLocaleLowerCase().replace(/\s+/gu, "");
  const question = fold(inquiry.question ?? "");
  const mentions = (s: string) => {
    const key = fold(s);
    return key.length >= 2 && !/^(?:工作|学习|生活|活动|计划|回家|任务|项目|自己|日常|状态|开会|交流|休息|睡觉|上班|朋友|今天|其他)$/u.test(key)
      && question.includes(key);
  };
  const ids = new Set((memory.threads ?? []).filter(t => mentions(t.title)).flatMap(t => t.eventIds));
  const aliases = new Set<string>();
  for (const group of memory.groups ?? []) {
    if (group.kind !== "entity") continue;
    const members = group.members.filter(key => /^(?:activity|project):/.test(key));
    if (mentions(group.label) || members.some(key => mentions(key.slice(key.indexOf(":") + 1)))) {
      for (const member of members) aliases.add(member);
    }
  }
  return e => ids.has(e.id) || (aliases.size > 0 && [...(e.elements ?? []), ...(e.arguments ?? []).map(a => a.entity)]
    .some(entity => entity?.name && aliases.has(memoryEntityKey(entity))));
}

export function reportsForInquiry(descriptors, history, inquiry, today = localDateString(new Date()), memory?: LongMemory) {
  const origin = inquiry.origin ? normalizeInquiryOrigin(inquiry.origin) : null;
  const cutoff = origin?.periodEnd ?? today;
  const end = parseLocalDate(cutoff);
  if (!end || cutoff > today) throw new Error(invalidSource);
  const start = localDateString(addLocalDays(end, -89));
  const recent = inquiry.includeRecent === true && !origin;
  const records = (history.eventRecords ?? []).filter(e => parseLocalDate(e.date) && e.date <= cutoff);
  const answers = new Map<string, string[]>((history.entries ?? []).map(entry => [entry.filePath + "#" + (entry.sessionIndex ?? 0), entry.answerTexts ?? []]));
  const eligible = descriptors.filter(d => d.type !== "journal" && d.periodStatus !== "partial" && d.periodEnd <= cutoff);
  if (origin) checkOrigin(origin, eligible, records);

  const identity = (path, date, id) => JSON.stringify([path, date, id]);
  const key = e => identity(e.filePath, e.date, e.id);
  const anchors = new Set(origin?.sources.map(s => identity(s.filePath, s.date, s.eventId)) ?? []);
  const selected = inquiry.selectedEvents ?? [];
  const invalidSelection = "选中的日记已变化或不在最近 90 天内，请重新打开照见核对。";
  if (!Array.isArray(selected) || selected.length > 60 || (selected.length && !recent)) throw new Error(invalidSelection);
  for (const ref of selected) {
    if (!ref?.eventId || !ref.filePath || !parseLocalDate(ref.date) || ref.date < start || ref.date > cutoff) throw new Error(invalidSelection);
    const id = identity(ref.filePath, ref.date, ref.eventId);
    const matches = records.filter(e => key(e) === id);
    if (anchors.has(id) || matches.length !== 1 || !referenceMatches(ref, matches[0])) throw new Error(invalidSelection);
    anchors.add(id);
  }
  const anchored = e => anchors.has(key(e));
  const linked = linkedToQuestion(memory, inquiry);
  const checked = e => {
    const texts = answers.get(e.filePath + "#" + (e.sessionIndex ?? 0)) ?? [];
    return { ...e, fromReading: anchored(e), userLinked: linked(e), traces: (e.traces ?? []).filter(t => typeof t.evidence === "string"
      && t.evidence.trim() && texts.some(text => text.includes(t.evidence))) };
  };
  const covered = new Set<string>();
  const result = eligible.map(d => {
    // If the earlier journal predates every available report, take exactly the verified event, never its neighbours.
    const current = records.filter(e => (e.date >= d.periodStart && e.date <= d.periodEnd) ||
      (d.filePath === origin?.reportPath && anchored(e))).map(checked);
    for (const e of current) covered.add(key(e));
    const valid = item => !item?.evidenceRefs || (Array.isArray(item.evidenceRefs) && item.evidenceRefs.length >= 2 &&
      item.evidenceRefs.every(ref => records.some(e => referenceMatches(ref, e))));
    const report = { ...d.report, eventSnapshot: { records: current },
      chapters: (d.report.chapters ?? []).map(chapter => ({ ...chapter,
        callback: valid(chapter.callback) ? chapter.callback : null,
        topicInsight: valid(chapter.topicInsight) ? chapter.topicInsight : null })),
      noticings: (d.report.noticings ?? []).filter(valid) };
    return { ...d, evidenceDates: [...new Set(current.map(e => e.date))], report };
  }).filter(d => d.report.eventSnapshot.records.length);
  if (recent) {
    // An in-memory source only. There is no report path, saved report, or new independent period.
    const extra = records.filter(e => e.date >= start && e.id && e.filePath && !covered.has(key(e))).map(checked);
    if (extra.length) result.push({
      type: "journal", filePath: "", periodStart: start, periodEnd: cutoff, periodStatus: "recent",
      evidenceDates: [...new Set(extra.map(e => e.date))].sort(), report: { eventSnapshot: { records: extra } }
    });
  }
  return result;
}

export function applyMirrorCorrections(reports, recalled) {
  const excluded = new Set(recalled?.excludedIds ?? []);
  const amended = new Map<string, any>((recalled?.constraints ?? []).map(c => [c.id, c]));
  return reports.map(d => {
    const records = d.report.eventSnapshot.records.flatMap(record => {
      const id = "event:" + record.id;
      const correction = amended.get(id);
      if (excluded.has(id) || ["expired", "rejected", "needs-review"].includes(correction?.status)) {
        if (record.fromReading) throw new Error(invalidSource);
        return [];
      }
      if (!correction) return [record];
      const status = correction.status === "paused" ? "暂时搁置" : correction.status === "resolved" ? "已结束" : "";
      if (status) return [{ ...record, summary: "（" + status + "）" + record.summary }];
      return [{ ...record, title: "用户修正", summary: correction.text, traces: [] }];
    });
    return { ...d, evidenceDates: [...new Set(records.map(r => r.date))], report: { ...d.report, eventSnapshot: { records } } };
  }).filter(d => d.report.eventSnapshot.records.length);
}

/** Shared memory may also contain complete diary units. Never send those via the mirror's short-evidence route. */
export function mirrorMemoryContext(recalled) {
  if (!recalled) return "";
  const allowed = id => !String(id).startsWith("diary:");
  // Transmit the adjustment, never opaque local IDs, file names, unverified quotes or full memories.
  const notes = (recalled.items ?? []).filter(m => allowed(m.id) && m.origin === "user" &&
    (m.kind === "preference" || m.kind === "experiment") && (m.sources ?? []).every(s => allowed(s.id)))
    .map(m => ({ kind: m.kind, status: m.status, text: m.text.slice(0, 800), date: m.knownAt }));
  const constraints = (recalled.constraints ?? []).filter(m => allowed(m.id) && !m.id.startsWith("event:") &&
    !["expired", "rejected", "needs-review"].includes(m.status))
    .map(m => ({ status: m.status, text: m.text.slice(0, 500) }));
  return notes.length || constraints.length ? JSON.stringify({ notes, constraints }) : "";
}
