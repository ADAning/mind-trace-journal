// Month material is a local index into original diary events. Report prose never creates an E reference.
import { parseLocalDate, periodWeekStart } from "./date-utils";
import { buildReviewEvidence } from "./review-engine";
import { contradictsStatus, discoveryFingerprint, obsoletePlan, referenceMatches, verifiedSpeech } from "./week-editor";
import { dateLinks } from "./period-reading";

export type MonthEvidenceRef = { id: string; eventId: string; date: string; filePath: string; fingerprint: string };
type Prior = MonthEvidenceRef & { text: string };
type Entry = { ref: string; record: any; topics: string[]; evidence: MonthEvidenceRef | null };
const unique = <T>(values: T[]) => [...new Set(values)];
const clean = (text: unknown) => typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
const within = (date, period) => !!parseLocalDate(date) && date >= period.start && date <= period.end;

export function monthEvidence(record): MonthEvidenceRef | null {
  if (!record?.id || !record.filePath || !parseLocalDate(record.date)) return null;
  const period = { type: "monthly" as const, start: record.date, end: record.date };
  const evidence = buildReviewEvidence({ period, events: { records: [record] } })[0];
  return evidence && { id: evidence.id, date: record.date, eventId: record.id, filePath: record.filePath, fingerprint: discoveryFingerprint(record) };
}

// Use concrete activities and subjects to suggest comparisons. People and places alone are insufficient.
function subjects(record): string[] {
  const entities = [...(record.elements ?? []), ...(record.arguments ?? []).map(a => a.entity)];
  return unique(entities.filter(entity => ["activity", "project", "topic", "product"].includes(entity?.kind))
    .map(entity => clean(entity.name)).filter(name => name.length >= 2 && !/^(工作|生活|心情|状态|事情|问题|任务|计划|项目|学习|休息|日常)$/.test(name)));
}
function pending(record) {
  return ["ongoing", "planned", "blocked", "uncertain"].includes(record.status)
    || ["intention", "open_loop"].includes(record.type)
    || (record.traces ?? []).some(t => ["intention", "goal", "open_loop"].includes(t.kind));
}
function settled(record) {
  return record.status === "resolved" || /放弃|取消|不再|暂缓|暂停|告一段落/.test(record.title + record.summary);
}
const endsWithOutcome = record => settled(record) || (record.traces ?? []).some(t => t.kind === "outcome");
function related(a: Entry, b: Entry) {
  const objects = entry => (entry.record.arguments ?? []).filter(arg => ["object", "target"].includes(arg.role)
    && !["person", "place"].includes(arg.entity?.kind)).map(arg => arg.entity.name);
  const first = objects(a), second = objects(b);
  if (first.length && second.length && !first.some(t => second.includes(t))) return false;
  return a.topics.some(t => b.topics.includes(t))
    || (clean(a.record.title).length >= 4 && a.record.title === b.record.title);
}
const entryKey = (record) => record.id || JSON.stringify([record.date, record.time, record.title, record.summary]);
const order = (a: Entry, b: Entry) => a.record.date.localeCompare(b.record.date) || (a.record.time ?? "").localeCompare(b.record.time ?? "") || a.record.eventIndex - b.record.eventIndex;
const refKey = (refs: string[]) => unique(refs).sort().join();
const catalogId = (index: number) => "E" + String(index + 1).padStart(3, "0");

function weeklyClues(source, byRef: Map<string, Entry>, blocked: Set<string>) {
  const clues = new Map<string, { hypothesis: string; eventRefs: string[] }>();
  const add = (text, refs) => {
    if (!clean(text) || !Array.isArray(refs) || !refs.length || refs.some(ref => !byRef.has(ref) || blocked.has(byRef.get(ref).evidence?.id))) return;
    const eventRefs = unique<string>(refs.map(ref => byRef.get(ref).ref)).sort();
    if (!clues.has(refKey(eventRefs))) clues.set(refKey(eventRefs), { hypothesis: clean(text).slice(0, 740), eventRefs });
  };
  // Only already-projected, checked observations have this slot. No lookup by free text.
  const ids = new Map([...byRef.values()].filter(e => e.record.id).map(e => ["event:" + e.record.id, e.ref]));
  for (const item of source.sharedMemory?.items ?? []) {
    if (item.kind !== "observation" || !/:(?:week|callback):[0-9]+$/.test(item.id) || !["active", "confirmed"].includes(item.status) || !parseLocalDate(item.knownAt) || item.knownAt > source.period.end) continue;
    add(item.text, [...(item.sources ?? []), ...(item.counterSources ?? [])].map(s => ids.get(s.id)));
  }
  // Retrospective hints have been revalidated against this month's live events by the document index.
  for (const hint of source.reconstructionHints ?? []) add(hint.hypothesis, hint.eventRefs);
  return [...clues.values()].slice(0, 12);
}

export function priorText(record) {
  return clean(record.summary || record.title).replace(/[<>[\]*_`|]/g, "").slice(0, 150);
}

export function monthReview(source) {
  const byRef = new Map<string, Entry>();
  const byEvent = new Map<string, Entry>();
  const blocked = new Set<string>(source.sharedMemory?.blockedEvidenceIds ?? []);
  for (const [index, record] of (source.events?.records ?? []).entries()) {
    if (!within(record.date, source.period)) continue;
    const previous = byEvent.get(entryKey(record));
    if (previous && discoveryFingerprint(previous.record) !== discoveryFingerprint(record)) throw new Error("月记来源编号重复，内容不一致");
    const entry = previous ?? { ref: catalogId(index), record, topics: subjects(record), evidence: monthEvidence(record) };
    byRef.set(catalogId(index), entry);
    byEvent.set(entryKey(record), entry);
  }
  const events = [...byEvent.values()].sort(order);
  const current = events.filter(e => !blocked.has(e.evidence?.id));
  const groups = new Map<string, Entry[]>();
  for (const entry of current) for (const topic of entry.topics) {
    if (!groups.has(topic)) groups.set(topic, []);
    groups.get(topic).push(entry);
  }
  const comparisons = new Map<string, string>();
  for (const [topic, entries] of groups) {
    if (new Set(entries.map(e => periodWeekStart(e.record.date))).size < 2) continue;
    const key = refKey(entries.map(e => e.ref));
    if (comparisons.has(key)) continue;
    // Keep the intermediate attempts and exceptions visible, even if the arc has an early and a late result.
    const route = entries.map(e => e.ref + (endsWithOutcome(e.record) ? "（结果）" : pending(e.record) ? "（意向或未决）" : ""));
    comparisons.set(key, topic + " · " + route.join(" → "));
  }
  const priors = new Map<string, { prior: Prior; targets: string[] }>();
  const selected = new Map<string, any>((source.sharedMemory?.reviewEvidence ?? []).map(e => [e.id, e]));
  const allowed = source.sharedMemory?.items && new Set(source.sharedMemory.items.flatMap(m => [...(m.sources ?? []), ...(m.counterSources ?? [])].map(s => s.id)));
  const explicit = new Map<string, string>();
  for (const item of source.sharedMemory?.items ?? []) {
    if (item.linkedTo && ["thread", "outcome"].includes(item.linkedTo.via)) explicit.set(item.id, item.linkedTo.eventId);
  }
  const seen = new Set<string>();
  for (const record of [...(source.comparisonEvents?.records ?? []), ...(source.monthHistory ?? [])]) {
    const evidence = monthEvidence(record);
    if (!evidence || evidence.date >= source.period.start || seen.has(evidence.eventId) || blocked.has(evidence.id)) continue;
    // Do not expand the model's history window beyond the previously selected sources.
    const ref = selected.get(evidence.id);
    const offered = source.reviewContext?.includes(evidence.id + "|" + record.date + "|event|");
    if (ref?.fingerprint && !referenceMatches(ref, record)) continue;
    if (!offered && (!ref || (allowed && !allowed.has("event:" + evidence.eventId)))) continue;
    const comparison = { record, topics: subjects(record), evidence, ref: "" };
    const anchor = ref && explicit.get("event:" + evidence.eventId);
    const targets = current.filter(e => anchor ? e.record.id === anchor : related(e, comparison)).map(e => e.ref);
    if (!targets.length || !priorText(record)) continue;
    seen.add(evidence.eventId);
    priors.set("P" + String(priors.size + 1).padStart(3, "0"), { prior: { ...evidence, text: priorText(record) }, targets });
    if (priors.size === 12) break;
  }
  const clues = weeklyClues(source, byRef, blocked);
  const context = [
    comparisons.size ? "按日期回查同一主题的不同处境。核实是否真有联系，尤其留意中间的例外。\n" + [...comparisons.values()].slice(0, 20).join("\n") : "",
    clues.length ? "周记留下的待核对线索，含事后重读提出的问题，不属于报告截止时已知的历史记忆。只回到所列事件核实，再找其他周的支持、反例或后续。重复引用只算一次。\n" + JSON.stringify(clues) : "",
    priors.size ? "可核对的跨月前情，仅作背景。括号内是可对照的本月事件，仍需确认是否同一件事。\n" + [...priors].map(([ref, { prior, targets }]) => ref + " · " + prior.date + " · " + prior.text + "（" + targets.join("、") + "）").join("\n") : ""
  ].filter(Boolean).join("\n\n");
  return { events, byRef, priors, blocked, context };
}

export function groundMonth(value, source) {
  const { events, byRef, blocked, priors } = monthReview(source);
  const seen = new Set<string>();
  const records = new Map(events.map(e => [e.ref, e.record]));
  function grounded(items, kind: "arc" | "moments" | "openEnds" | "noticings") {
    return (Array.isArray(items) ? items : []).flatMap(item => {
      const refs = Array.isArray(item?.eventRefs) ? item.eventRefs : [];
      if (refs.some(ref => !byRef.has(ref))) throw new Error("月记引用了不存在的事件或证据超出周期");
      const selected = unique<Entry>(refs.map(ref => byRef.get(ref))).sort(order);
      if (!selected.length) return [];
      const text = clean(item.text ?? item.observation);
      if (!text || contradictsStatus(text, selected.map(e => e.record))) return [];
      const eventRefs = selected.map(e => e.ref);
      const evidenceDates = unique<string>(selected.map(e => e.record.date));
      const key = (kind === "moments" ? "arc" : kind) + ":" + refKey(eventRefs);
      if (seen.has(key)) return [];
      if (kind === "openEnds") {
        const last = selected.at(-1);
        if (!pending(last.record) || settled(last.record) || blocked.has(last.evidence?.id)) return [];
        if (obsoletePlan({ text, evidenceIds: eventRefs }, records)) return [];
        if (events.some(e => order(e, last) > 0 && settled(e.record) && related(e, last))) return [];
      }
      if (kind === "noticings" && (selected.length > 32 || selected.some(e => blocked.has(e.evidence?.id)))) return [];
      const previous = kind === "arc" ? priors.get(item.priorRef) : undefined;
      const currentRefs = previous && selected.filter(e => previous.targets.includes(e.ref)).map(e => e.evidence);
      const prior = currentRefs?.length && currentRefs.length <= 31 && currentRefs.every(Boolean)
        ? { ...previous.prior, currentRefs } : undefined;
      const quote = clean(item.quote);
      const verified = quote && source.answerTextsByDate && selected.some(e => verifiedSpeech(source, e.record, quote));
      seen.add(key);
      return [{ ...item, eventRefs, evidenceDates, quote: verified ? quote : "", prior }];
    });
  }
  return { ...value, arc: grounded(value.arc, "arc"), moments: grounded(value.moments, "moments").slice(0, 5),
    noticings: grounded(value.noticings, "noticings"), openEnds: grounded(value.openEnds, "openEnds").slice(0, 3),
    shifts: [], callbacks: [], continuities: [] };
}

// Keep provenance separate from the model's prose. The ordinary Markdown remains readable on its own.
export function monthArcMarkdown(item) {
  if (!item.prior) return item.observation;
  const prior = item.prior;
  const json = JSON.stringify(prior).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  const link = dateLinks({})(prior.date, { evidenceRefs: [prior] });
  return item.observation + " 〔前情 " + link + " · " + prior.text + "〕<!-- mind-trace-month-prior: " + json + " -->";
}
export function readMonthArcs(content: string, items: any[]) {
  const monthStart = /^period-start:\s*(\d{4}-\d{2}-\d{2})/m.exec(content)?.[1];
  return items.map(item => {
    const match = / 〔前情 (?:\[\[(?:[^\]|]+\|)?)?(\d{4}-\d{2}-\d{2})(?:\]\])? · (.*?)〕<!-- mind-trace-month-prior: (\{.*\}) -->$/.exec(item.observation);
    if (!match) return item;
    const observation = item.observation.slice(0, match.index);
    const arc = { ...item, observation, text: observation };
    try {
      const prior = JSON.parse(match[3]);
      if (monthStart && parseLocalDate(prior.date) && prior.date < monthStart && prior.date === match[1] && prior.text === match[2]
        && [prior.id, prior.eventId, prior.filePath, prior.fingerprint].every(v => typeof v === "string" && v)) return { ...arc, prior };
    } catch { /* Unusable context must not hide an otherwise readable arc. */ }
    return arc;
  });
}
