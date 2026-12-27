import { stableReviewId } from "./review-engine";

/** The same fields are available from the saved journal, history index and report collector. */
export function discoveryFingerprint(event: any): string {
  return stableReviewId("source", JSON.stringify([event.date, event.time, event.type, event.status, event.title, event.summary,
    (event.traces ?? []).map(t => [t.kind, t.certainty, t.text, t.evidence]),
    (event.arguments ?? []).map(a => [a.role, a.label, a.entity?.name])]));
}

export function referenceMatches(ref: any, record: any) {
  return !!record && ref?.date === record.date && ref.eventId === record.id && ref.filePath === record.filePath
    && ref.fingerprint === discoveryFingerprint(record);
}

const flatten = (text: string) => String(text ?? "").normalize("NFKC").replace(/[\p{P}\s]+/gu, "");
const intent = /计划|打算|准备|希望|预期|原本|决定/;
const turn = /却|其实|后来|没想到|原来|结果|改成|不再|放弃|试过|反而|更慢|改回|还是|纠正|以为|并非|没能/;
const outcomes = /完成|收到|解决|放弃|已选|通过|获批|结束|取消|换回/;
function importance(record: any) {
  if (!record) return 0;
  const traces = record.traces ?? [];
  return (turn.test(record.summary) ? 4 : 0) + (traces.some(t => t.kind === "outcome") || record.status === "resolved" ? 4 : 0)
    + (traces.some(t => ["thought", "judgment", "emotion"].includes(t.kind)) ? 2 : 0)
    + (record.status === "planned" || intent.test(record.summary) ? 1 : 0);
}

/** Answers stay local. Only short, already collected trace evidence may appear in the prompt. */
export function verifiedSpeech(source: any, event: any, phrase: string) {
  if (!phrase || !event || !(event.traces ?? []).some(t => t.evidence?.includes(phrase))) return false;
  return !!source.answerTextsByDate?.get(event.date)?.some(answer => answer.includes(phrase));
}

export function weekMaterials(source: any) {
  const catalog = source.reviewInput?.evidenceCatalog ?? [];
  const records = new Map<string, any>([...(source.weekHistory ?? []), ...(source.comparisonEvents?.records ?? []), ...(source.events?.records ?? [])].map(e => [e.id, e]));
  const days = new Map<string, string[]>();
  const context: string[] = [];
  const blocked = new Set(source.sharedMemory?.blockedEvidenceIds ?? []);
  const selected = new Set((source.sharedMemory?.reviewEvidence ?? []).map(ref => ref.id));
  for (const ref of catalog) {
    if (ref.date > source.period.end || blocked.has(ref.id)) continue;
    const event = records.get(ref.eventId);
    if (ref.date < source.period.start) {
      // reviewContext already carries the comparison period and thread examples.
      if (ref.eventId && ref.fingerprint && selected.has(ref.id) && !source.reviewContext?.includes(ref.id + "|"))
        context.push(`${ref.id} · ${ref.date} · ${ref.excerpt}`);
      continue;
    }
    if (!event) continue;
    const lines = days.get(ref.date) ?? [];
    // Keep personal qualifications alongside the event they qualify, including non-first traces.
    const details = (event.traces ?? []).filter(t => ["judgment", "thought", "emotion", "intention", "outcome", "open_loop"].includes(t.kind))
      .map(t => {
        const speech = verifiedSpeech(source, event, t.evidence) ? t.evidence.slice(0, 90) : "";
        return [t.certainty === "uncertain" ? "未确定" : "", t.kind, t.text, speech ? "本人原话「" + speech + "」" : ""].filter(Boolean).join(" ");
      });
    if (details.length) lines.push(`${ref.id} ${event.title} [${event.status}] ${details.join(" · ")}`);
    days.set(ref.date, lines);
  }
  return [...Array.from(days, ([date, lines]) => lines.length ? date + "\n" + lines.join("\n") : "").filter(Boolean),
    ...(context.length ? ["此前有来源的片段", ...context] : [])].join("\n");
}

export function selectSequence(entries: any[], limit: number, recordsFor: (entry: any) => any[]) {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length <= limit) return sorted;
  const rank = sorted.map((entry, i) => ({ entry, weight: i === 0 || i === sorted.length - 1 ? 100 :
    Math.max(0, ...recordsFor(entry).map(importance)) + (turn.test(entry.text) ? 4 : 0) + (entry.quote ? 1 : 0) }));
  const keep = new Set(rank.sort((a, b) => b.weight - a.weight).slice(0, limit).map(x => x.entry));
  return sorted.filter(item => keep.has(item));
}

export function weeklyRecordIndex(source: any) {
  const records = new Map<string, any>([...(source.weekHistory ?? []), ...(source.comparisonEvents?.records ?? []), ...(source.events?.records ?? [])].map(e => [e.id, e]));
  const index = new Map<string, any>();
  for (const ref of source.reviewInput?.evidenceCatalog ?? []) {
    const event = records.get(ref.eventId);
    if (event && (!event.date || event.date === ref.date)) index.set(ref.id, event);
  }
  return index;
}

export function attachDiscoveries(source: any, chapters: any[], preferences: any, index: Map<string, any>) {
  const refs = new Map<string, any>((source.reviewInput?.evidenceCatalog ?? []).map(ref => [ref.id, ref]));
  const blocked = new Set(source.sharedMemory?.blockedEvidenceIds ?? []);
  const used = new Set<string>();
  let remaining = 2;
  for (const chapter of chapters) {
    const text = [chapter.synopsis, ...chapter.eventSequence.map(e => e.text)].map(flatten);
    for (const key of ["callback", "topicInsight"]) {
      const value = chapter[key];
      if (!value) continue;
      const phrase = flatten(value.observation || value.text);
      const ids = value.evidenceIds;
      const links = ids.map(id => {
        const ref = refs.get(id);
        const event = index.get(id);
        const fingerprint = event ? discoveryFingerprint(event) : undefined;
        return ref?.eventId && fingerprint && ref.filePath ? { id, eventId: ref.eventId, date: ref.date, filePath: ref.filePath, fingerprint } : null;
      }).filter(Boolean);
      const repeated = used.has(phrase) || text.some(sentence => sentence && sentence.includes(phrase));
      const unsafe = /证明你|必然|根本原因|本质上|你就是|你总是|你从来|人格|心理诊断/.test(phrase);
      if (!remaining || repeated || unsafe || preferences.topicAnalysisDepth === "off" || ids.some(id => blocked.has(id))
        || links.length !== ids.length) {
        chapter[key] = null;
        continue;
      }
      value.evidenceRefs = links;
      used.add(phrase);
      remaining--;
    }
  }
}

// Compare a concrete action, not a whole person, project or thread.
export function contradictsStatus(text: string, events: any[]) {
  if (!events.length) return false;
  const facts = events.map(e => [e.title, e.summary, ...(e.traces ?? []).map(t => t.text)].join(" ")).join(" ");
  const claim = text.replace(/(?:尚未|还没|未能|没有|准备|打算|计划|仍在等|尚在等|等待|还在等|希望)[^。，；！？]{0,24}/g, "");
  if (events.every(e => ["planned","blocked","uncertain"].includes(e.status)) && /已经|已完成|已获批|报名成功|已送出/.test(claim)) return true;
  return /(?:报名成功|已报名|已[经]?拿到名额)/.test(claim) && /等.{0,6}名额|还没报名|未报名/.test(facts)
    || /(?:已[经]?送出|送到了|已[经]?交付)/.test(claim) && /选好|选定|待送|还没送/.test(facts) && !/送出|送到|交付/.test(facts)
    || /(?:已经|已)(?:获批|批准|通过)/.test(claim) && /待审批|未获批|未通过|等.{0,3}审批/.test(facts);
}

export function obsoletePlan(entry: any, records: Map<string, any>) {
  const cited = entry.evidenceIds.map(id => records.get(id)).filter(Boolean);
  const last = cited.map(e => e.date).sort().at(-1);
  if (!last) return false;
  const cue = /(?:选好|选定|选择|挑选|选)([\p{L}]{1,8})/u.exec(entry.text)?.[1];
  return [...records.values()].some(e => {
    if (e.date < last) return false;
    const fact = e.title + " " + e.summary;
    if (cue && (fact.includes(cue) || fact.includes(cue.slice(0, 2))) && /已?选好|选定了|已经选/.test(fact)) return true;
    if (e.date === last || !outcomes.test(fact) || !["resolved", "abandoned"].includes(e.status)) return false;
    const action = flatten(entry.text).replace(/^(下周|明天|准备|打算|需要|继续|去|要)+/, "");
    return action.length >= 3 && flatten(fact).includes(action);
  });
}

/** A relationship thread may collect unrelated episodes involving the same person. */
export function incidentalOverlap(records: any[]) {
  const subjects = records.map(r => r.subjects ?? []);
  const shared = (subjects[0] ?? []).filter(s => s.name && subjects.slice(1).every(items =>
    items.some(other => other.kind === s.kind && flatten(other.name) === flatten(s.name))));
  return shared.length > 0 && shared.every(s => ["person", "place", "organization"].includes(s.kind));
}

/** Threadless connections need a concrete shared action, not just a person or location. */
export function supportedBridge(before: any[], after: any[], bridge: unknown) {
  if (typeof bridge !== "string" || !before.length || !after.length) return false;
  const action = flatten(bridge);
  if (action.length < 3 || action.length > 36) return false;
  if (/(?:图书馆|书店|车站|公园|咖啡馆|电影院|办公室|学校|公司|老师|师傅|同学|朋友|经理|主任)$/.test(action)) return false;
  if ([...before, ...after].some(record => record?.subjects?.some(s =>
    ["person", "place", "organization"].includes(s.kind) && action.replace(flatten(s.name), "").length < 2))) return false;
  return [...before, ...after].every(record => record && flatten(record.excerpt).includes(action));
}
