import { journalLines, linkedLineIds, pendingQuotes, readingSnapshot, suppressOriginal } from "./local-diary";
import { eventRelations } from "./memory-relations";
import { factClause } from "./later-language";
import { readingGroupId, type QuietRule } from "./reading-feedback";
import { addLocalDays, localDateString, parseLocalDate, periodWeekStart } from "./date-utils";
import { captureInquiryOrigin } from "./mirror-sources";
import { monthEvidence, type MonthEvidenceRef } from "./month-review";
import { inquiryFromDiscovery } from "./period-reading";
import type { ReviewState } from "./review-engine";
import { knownBy } from "./report-state";
import { verifiedViewpointChanges } from "./evidence";
import type { LongMemory } from "./long-memory";
import { linkedReadings, linkedExamples, followupReadings, type SeeingFollowup } from "./seeing-links";
import { questionMatcher, reflectionQuestion } from "./seeing-related";
import type { MemoryItem } from "./shared-memory";
import { readingConnections, type Connection } from "./reading-connections";
import { ReflectionReader } from "./reflection-reading";
import { isReflection, reflectionLabels, type Reflection } from "./reflection-types";

export type SeeingSource = MonthEvidenceRef & { text: string; verifiedQuote?: string };
export interface SeeingDiscovery {
  id: string; kind: "weekly" | "monthly" | "journal";
  title: string; text: string; question: string; dates: string[];
  connection?: Connection["type"] | Reflection["type"];
  steps?: string[];
  reason?: string; sources: SeeingSource[]; reportPath: string; input: (ReturnType<typeof inquiryFromDiscovery> & { reportMtime: number }) | null;
}
export interface SeeingOptions {
  today?: string | Date; limit?: number; reviewState?: Partial<ReviewState>;
  periodStart?: string; dismissed?: string[]; connectionsOnly?: boolean; privacyThrough?: string;
  readingFeedback?: QuietRule[]; callbackHistory?: any[];
  memories?: MemoryItem[]; snapshots?: any[]; longMemory?: LongMemory;
}

const list = (v: any): any[] => Array.isArray(v) ? v : [];
const clean = (text: unknown) => typeof text === "string" ? text.trim().replace(/\s+/gu, " ") : "";
const normalized = (text: unknown) => clean(text).normalize("NFKC").toLocaleLowerCase().replace(/[\s\p{P}]/gu, "");
const hidden = new Set(["rejected", "invalid", "expired", "needs-review", "paused", "resting", "closed", "abandoned"]);
const unique = <T>(values: T[]) => [...new Set(values)];
const eventId = (source: any) => source?.eventId || source?.sourceId || (source?.id?.startsWith("event:") ? source.id.slice(6) : "");
const names = (event: any) => unique([...list(event.elements), ...list(event.arguments).map(arg => arg?.entity)]
  .filter(entity => ["project", "activity"].includes(entity?.kind))
  .map(entity => clean(entity.name))
  .filter(name => normalized(name).length >= 2 && !/^(?:工作|生活|学习|项目|任务|事情|问题|日常|活动|吃饭|睡觉|休息|运动|开会|上班|下班|出门|回家|回去|周末|公司|单位|自己|家人|朋友|同事|今天|明天|计划|状态|心情|聊天|交流|沟通|其他|未知|待定|日常工作|工作项目|工作任务|个人生活|日常生活)$/u.test(normalized(name))));
function distinctTargets(before, now) {
  const targets = event => list(event.arguments)
    .filter(arg => ["target", "object"].includes(arg?.role) && ["topic", "object", "product", "activity"].includes(arg.entity?.kind))
    .map(arg => normalized(arg.entity.name)).filter(Boolean);
  const previous = targets(before), current = targets(now);
  return previous.length && current.length && !previous.some(name => current.includes(name));
}
const dateOrder = (a, b) => a.date.localeCompare(b.date) || clean(a.time).localeCompare(clean(b.time)) || a.id.localeCompare(b.id);
const isHidden = row => hidden.has(row?.status) || row?.feedback?.value === "rejected" || row?.dirty === true;
const blockedText = /证明你|根本原因|本质上|你就是|你总是|你从来|心理诊断|人格/u;

/** Hide decisions by source pair as well as wording. A weekly and a monthly paraphrase count once. */
function exclusions({ reviewState: state = {}, memories = [], snapshots = [] }: SeeingOptions, today: string, events: Map<string, any>) {
  const words = new Set<string>(), ids = new Set<string>(), eventsOff = new Set<string>();
  const memberships = new Map<string, number[]>();
  let groupId = 0;
  const mute = (...texts) => texts.map(normalized).filter(Boolean).forEach(t => words.add(t));
  const together = (refs: string[]) => {
    const keys = unique(refs.filter(Boolean));
    if (keys.length < 2) return;
    groupId++;
    for (const key of keys) {
      if (!memberships.has(key)) memberships.set(key, []);
      memberships.get(key).push(groupId);
    }
  };
  const skip = (refs: string[]) => {
    const seen = new Set<number>();
    for (const id of refs) {
      if (eventsOff.has(id)) return true;
      for (const group of memberships.get(id) ?? []) {
        if (seen.has(group)) return true;
        seen.add(group);
      }
    }
    return false;
  };
  const matches = (...texts) => texts.some(text => words.has(normalized(text)));

  const memoriesById = new Map<string, MemoryItem>();
  for (const m of memories) {
    if (!m?.id || m.knownAt && !knownBy(m.knownAt, today)) continue;
    memoriesById.set(m.id, m);
    const revised = m.revision && m.retrievalText && m.retrievalText !== m.text;
    if (revised) mute(m.retrievalText);
    if (m.id.startsWith("event:") && (isHidden(m) || suppressOriginal(m))) eventsOff.add(m.id.slice(6));
    if (!isHidden(m)) continue;
    ids.add(m.id);
    mute(m.text, m.retrievalText);
    together([...list(m.sources), ...list(m.counterSources)].map(eventId));
  }
  const evidence = new Map(list(state.evidence).map(e => [e.id, e.eventId]));
  for (const claim of list(state.rejectedClaims)) if (!claim.rejectedAt || knownBy(claim.rejectedAt, today)) mute(claim.statement);
  for (const row of [...list(state.narrativeCallbacks), ...list(state.observations), ...list(state.lightChanges), ...list(state.narrativeAttributions)]) {
    if (!isHidden(row) || row.updatedAt && !knownBy(row.updatedAt, today) ||
        row.feedback?.updatedAt && !knownBy(row.feedback.updatedAt, today)) continue;
    ids.add(row.id);
    mute(row.text, row.statement, row.judgment, row.changeText);
    together([...list(row.evidenceIds), ...list(row.previousEvidenceIds), ...list(row.currentEvidenceIds)]
      .map(id => evidence.get(id) || id.replace(/^evidence:event:/, "")));
  }

  const history = snapshots.map(row => row?.snapshot ?? row).filter(s => s && (!s.generatedAt || knownBy(s.generatedAt, today)))
    .sort((a, b) => (Date.parse(b.generatedAt) || 0) - (Date.parse(a.generatedAt) || 0)
      || clean(b.filePath).localeCompare(clean(a.filePath)));
  const inquiries = new Map<string, string>();
  const paused = [];
  const restingSources = new Set<string>();
  for (const s of history) {
    const inquiry = s.inquiry;
    const refs = list(s.evidence);
    const sourceOf = ref => {
      if (!ref) return "";
      if (eventId(ref)) return eventId(ref);
      const matched = [...events.values()].filter(e => e.date === ref.date && e.title === ref.title && e.summary === ref.summary);
      return matched.length === 1 ? matched[0].id : "";
    };
    const first = !inquiry?.id || !inquiries.has(inquiry.id);
    if (first && inquiry?.id) inquiries.set(inquiry.id, inquiry.status);
    const quiet = hidden.has(inquiry?.id ? inquiries.get(inquiry.id) : inquiry?.status);
    const personal = s.maturity?.stage === "personal";
    if (personal || quiet) {
      const anchors = list(inquiry?.origin?.sources);
      const used = (anchors.length ? anchors : personal ? refs : refs.filter(ref =>
        list(s.analysis?.claims).some(claim => list(claim.supportEvidenceRefs).includes(ref.id)))).map(sourceOf).filter(Boolean);
      if (first && (used.length < 2 || quiet)) mute(inquiry?.question);
      together(used);
      if (quiet && inquiry?.focus !== "changes") {
        if (first && inquiry?.question) paused.push(questionMatcher(inquiry.question));
        used.forEach(id => restingSources.add(id));
      }
    }
    for (const claim of list(s.analysis?.claims)) {
      if (s.feedback?.[claim.key]?.status !== "rejected") continue;
      mute(claim.statement, claim.verificationQuestion);
      together(refs.filter(ref => list(claim.supportEvidenceRefs).includes(ref.id)).map(sourceOf));
    }
  }
  return { ids, memoriesById, skip, matches, together, history, paused, restingSources, eventsOff };
}

function makeCard(kind: SeeingDiscovery["kind"], title: string, text: string, question: string,
  sources: SeeingSource[], input: SeeingDiscovery["input"] = null): SeeingDiscovery {
  const id = readingGroupId(sources);
  return { id, kind, title, text, question, dates: unique(sources.map(s => s.date)).sort(), sources,
    reportPath: input?.reportPath ?? "", input };
}

function sourceSnippet(event, source: MonthEvidenceRef, answers: Map<string, string[]>): SeeingSource {
  const summary = clean(event.summary) || clean(event.title);
  const said = answers.get(event.filePath + "#" + (event.sessionIndex ?? 0)) ?? [];
  // A short correction may be preserved only in a trace. Keep it if the person actually said it.
  const phrase = list(event.traces).map(t => clean(t.evidence)).find(text =>
    text.length >= 6 && text.length <= 90 && /原本|本来|打算|以为|其实|原来|反而|没想到|结果|没必要|超出|不再|后来|改成|却/.test(text)
    && said.some(answer => answer.includes(text)));
  const text = phrase && !summary.includes(phrase) ? phrase : summary;
  return { ...source, ...(text === phrase ? { verifiedQuote: phrase } : {}), text: text.length > 96 ? text.slice(0, 95) + "…" : text };
}

export function seeingDiscoveries(reports: any[], history: any, options: SeeingOptions = {}) {
  return seeingReading(reports, history, options).clues;
}

/** One local pass shares the same privacy and correction rules between all three ways to read. */
export function seeingReading(reports: any[], history: any, options: SeeingOptions = {}) {
  const result = { clues: [] as SeeingDiscovery[], understandings: [] as SeeingDiscovery[], reflections: [] as SeeingDiscovery[],
    comparisons: [] as ReturnType<typeof verifiedViewpointChanges>,
    followups: new Map<string, SeeingFollowup>() };
  const today = typeof options.today === "string" ? options.today : localDateString(options.today ?? new Date());
  const now = parseLocalDate(today);
  const limit = Math.max(0, Math.min(3, Math.floor(options.limit ?? 3)));
  if (!now) return result;
  const source = list(history?.eventRecords);
  const relations = history?.relations?.matches?.(source, options.longMemory, today)
    ? history.relations : eventRelations(source, options.longMemory, today);
  const duplicate = relations.ambiguous;
  const events = new Map<string, any>();
  for (const [id, e] of relations.events) {
    if (e.filePath && parseLocalDate(e.date) && e.date <= today && clean(e.summary || e.title)) events.set(id, e);
  }
  const constraints = exclusions(options, options.privacyThrough ?? today, events);
  const since = localDateString(addLocalDays(now, -89));
  const recent = options.periodStart && parseLocalDate(options.periodStart) && options.periodStart <= today
    ? options.periodStart : localDateString(addLocalDays(now, -27));
  const { eventsOff, restingSources, paused } = constraints;
  const safe = readingSnapshot(history ?? {}, options, options.memories, options.snapshots, eventsOff, today, options.privacyThrough);
  const answers = new Map<string, string[]>(safe.entries.map(e => [e.filePath + "#" + (e.sessionIndex ?? 0), list(e.answerTexts)]));
  const snippet = (e, ref = monthEvidence(e)) => sourceSnippet(e, ref, answers);
  for (const id of safe.blocked) eventsOff.add(id);
  // Reuse the local index, never its visibility decisions. A later pause
  // or a hidden file can invalidate a row even if the index is unchanged.
  const visible = new Set(safe.eventRecords);
  for (const [id, e] of events) if (!visible.has(e)) eventsOff.add(id);
  const oldSkip = constraints.skip;
  constraints.skip = ids => oldSkip(ids) || safe.policy.separated(ids) || ids.some(safe.policy.isPaused);
  const records = [...events.values()].filter(e => !isHidden(e) && !eventsOff.has(e.id)).sort(dateOrder);
  const linked = linkedReadings(records.filter(e => e.date >= since || restingSources.has(e.id)), relations, names);
  const muted = new Set(linked.filter(r => restingSources.has(r.event.id)).flatMap(r => r.links.map(l => l.key)));
  for (const id of restingSources) eventsOff.add(id);
  for (const row of linked) {
    if (row.links.some(l => muted.has(l.key)) || paused.some(match => match(row))) eventsOff.add(row.event.id);
  }
  const active = linked.filter(r => r.event.date >= since && !eventsOff.has(r.event.id));
  const reserved = [];
  const pending = pendingQuotes(list(history?.eventRecords));
  const bySession = new Map<string, any>(safe.entries.map(e => [e.filePath + "#" + (e.sessionIndex ?? 0), e]));
  const cache = new Map<object, ReturnType<typeof journalLines>>();
  const allowed = (prior: Set<string>, event, matchesFact: (text: string) => boolean) => {
    if (safe.policy.separatedFrom(prior, event.id)) return false;
    // The subject might occur only in the second, future clause. A match on
    // the whole summary, title or entity would then attribute an outcome to it.
    const relevant = (text: string) => {
      const fact = factClause(text);
      return !!fact && (fact === text || matchesFact(fact));
    };
    const summary = clean(event.summary) || clean(event.title);
    if (!relevant(summary)) return false;
    const entry = bySession.get(event.filePath + "#" + (event.sessionIndex ?? 0));
    if (!entry?.answerTexts?.length) return true;
    if (!cache.has(entry)) cache.set(entry,journalLines(entry));
    const lines = cache.get(entry);
    const cited = linkedLineIds(event, lines);
    const quoted = lines.filter(line => cited.has(line.id));
    if (quoted.some(line => pending(entry).has(line.text))) return false;
    if (quoted.length && !quoted.some(line => relevant(line.text))) return false;
    const phrase = snippet(event).verifiedQuote;
    return !phrase || relevant(phrase);
  };
  result.followups = followupReadings(active, constraints.history, snippet, constraints.skip, ids => reserved.push(ids), allowed);
  reserved.forEach(constraints.together);
  if (!options.connectionsOnly) result.comparisons = verifiedViewpointChanges({ entries: safe.entries, eventRecords: records.filter(e => !eventsOff.has(e.id)) }, now)
    .filter(pair => !constraints.skip([pair.before.eventId, ...pair.middle.map(item => item.eventId), pair.now.eventId]))
    .map(pair => {
      const quote = signal => {
        const source = { ...monthEvidence(events.get(signal.eventId)), text: signal.evidence, verifiedQuote: signal.evidence };
        return { ...signal, source };
      };
      const before = quote(pair.before), now = quote(pair.now), middle = pair.middle.map(quote);
      const sources = [before, ...middle, now].map(signal => signal.source);
      const clue = makeCard("journal", pair.subject, sources.map(s => s.text).join("\n"),
        "再看「" + pair.subject + "」，这几次我在意的东西一样吗？", sources);
      return { ...pair, before, now, middle, clue };
    });
  if (!limit) return result;
  const cards = result.clues;
  const titles = new Set<string>(), texts = new Set<string>();
  function add(card: SeeingDiscovery) {
    const refs = card.sources.map(s => s.eventId);
    if (options.dismissed?.includes(card.id) || constraints.skip(refs) || constraints.matches(card.text, card.question) || titles.has(normalized(card.title)) || texts.has(normalized(card.text))) return;
    cards.push(card);
    titles.add(normalized(card.title));
    texts.add(normalized(card.text));
    constraints.together(refs);
  }

  const complete = list(reports).filter(d => d?.report && d.filePath && Number.isFinite(d.modifiedAt)
    && ["weekly", "monthly"].includes(d.type) && d.periodStatus === "complete" && d.report.periodStatus !== "partial"
    && parseLocalDate(d.periodStart) && parseLocalDate(d.periodEnd) && d.periodStart <= d.periodEnd && d.periodEnd <= today
    && (!d.generatedAt || knownBy(d.generatedAt, today)) && (!d.report.generatedAt || knownBy(d.report.generatedAt, today)))
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd) || b.modifiedAt - a.modifiedAt);
  const candidates: SeeingDiscovery[] = [];
  const invalidPairs: string[][] = [];
  for (const d of complete) {
    const report = d.report;
    if (report.preferencesSnapshot?.topicAnalysisDepth === "off" ||
      (report.periodStart && report.periodStart !== d.periodStart) || (report.periodEnd && report.periodEnd !== d.periodEnd)) continue;
    const consider = (item, slot: string, heading: string) => {
      if (!item) return;
      const callback = slot.startsWith("callback:");
      const key = "document:" + d.filePath + ":" + (report.memoryGeneration ? report.memoryGeneration + ":" : "") + slot;
      const memory = constraints.memoriesById.get(key);
      const supplied = list(item.evidenceRefs);
      const blocked = isHidden(item) || constraints.ids.has(item.id) || constraints.ids.has(key)
        || memory?.revision && memory.knownAt && !knownBy(memory.knownAt, today)
        || constraints.matches(item.observation, item.text, item.question) && !memory?.revision;
      if (blocked && supplied.length) {
        constraints.together(supplied.map(eventId));
        return;
      }
      if (callback && item.confidence !== "confirmed") return;
      const text = clean(memory?.revision ? memory.text : item.observation || item.text);
      if (!text || blockedText.test(text)) return;
      const dates = item.evidenceDates ?? unique(supplied.map(s => s.date));
      const input = { ...inquiryFromDiscovery({ ...item, observation: text, question: memory?.revision ? "" : item.question,
        evidenceDates: dates }, report, d.filePath, heading), periodEnd: d.periodEnd, reportMtime: d.modifiedAt };
      try {
        // The same gate is run again on click. Restrict the lookup to cited days to avoid scanning the vault per card.
        const records = supplied.length ? supplied.map(ref => events.get(ref.eventId)).filter(Boolean)
          : [...events.values()].filter(e => dates.includes(e.date));
        const origin = captureInquiryOrigin(input, d, { eventRecords: records });
        const refs = origin.sources;
        const days = origin.evidenceDates;
        if (days.at(-1) < d.periodStart || (days[0] < d.periodStart) !== callback) return;
        if (d.type === "monthly" && new Set(days.map(day => periodWeekStart(day))).size < 2) return;
        const ids = refs.map(ref => ref.eventId);
        if (blocked) { constraints.together(ids); return; }
        if (refs.some(ref => monthEvidence(events.get(ref.eventId))?.id !== ref.id)) { invalidPairs.push(ids); return; }
        if (memory?.revision && Array.isArray(memory.sources)) {
          const active = unique([...memory.sources, ...list(memory.counterSources)].map(eventId)).sort();
          if (JSON.stringify(active) !== JSON.stringify([...ids].sort())) { constraints.together(ids); return; }
        }
        const sources = refs.map(ref => snippet(events.get(ref.eventId), ref)).sort(dateOrder);
        const title = heading || names(events.get(ids[0])).find(topic => ids.every(id => names(events.get(id)).includes(topic))) || clean(events.get(ids.at(-1)).title);
        if (!heading && (!clean(item.question) || memory?.revision)) {
          input.question = "再想想「" + title + "」，这几次有什么不同？";
        }
        if (!title || blockedText.test(title + input.question)) return;
        candidates.push(makeCard(d.type, title, text, input.question, sources, { ...input, ...origin }));
      } catch { invalidPairs.push(supplied.map(eventId)); }
    };
    list(report.chapters).forEach((chapter, index) => {
      consider(chapter.callback, "callback:" + index, clean(chapter.title));
      consider(chapter.topicInsight, "week:" + index, clean(chapter.title));
    });
    list(report.noticings).forEach((item, index) => consider(item, "month:" + index, ""));
  }
  const unsafe = new Set(list(history?.eventRecords)
    .filter(e => e && (isHidden(e) || duplicate.has(e.id) || eventsOff.has(e.id)))
    .map(e => e.filePath + "#" + (e.sessionIndex ?? 0)));
  const safeEntries = [...eventsOff].some(id => !safe.blocked.has(id))
    ? readingSnapshot(history ?? {}, options, options.memories, options.snapshots, eventsOff, today, options.privacyThrough).entries
    : safe.entries;
  const duplicateFiles = new Set(list(history?.eventRecords).filter(e => duplicate.has(e?.id)).map(e => e.filePath));
  for (const entry of safeEntries) {
    if (!duplicateFiles.has(entry.filePath)) unsafe.delete(entry.filePath + "#" + (entry.sessionIndex ?? 0));
  }
  const reader = options.connectionsOnly ? undefined : new ReflectionReader();
  const connections = readingConnections({
    reflections: reader,
    entries: safeEntries, events: records.filter(e => !eventsOff.has(e.id)), today, recent, pending,
    skipSession: (key, ids) => unsafe.has(key) || constraints.skip(ids),
    skipLine: (text, id) => constraints.matches(text) || eventsOff.has(id) ||
      paused.some(match => match({ text, signals: [], names: [], excluded: [] }))
  });
  const latest = new Map<string, any>();
  const usedSources = new Map<string, Set<string>>();
  const personalSources = new Map<string, Set<string>[]>();
  for (const snapshot of constraints.history) {
    const id = snapshot.inquiry?.id;
    if (!id) continue;
    if (!latest.has(id)) { latest.set(id, snapshot); usedSources.set(id, new Set()); }
    if (snapshot.maturity?.stage === "personal" && snapshot.inquiry.focus !== "changes") {
      if (!personalSources.has(id)) personalSources.set(id, []);
      personalSources.get(id).push(new Set(list(snapshot.evidence).map(eventId).filter(Boolean)));
    }
    for (const ref of [...list(snapshot.evidence), ...list(snapshot.inquiry.origin?.sources)]) {
      const key = eventId(ref);
      if (key) usedSources.get(id).add(key);
    }
  }
  const discoveries: SeeingDiscovery[] = [];
  const readings = reader?.read() ?? [];
  for (const connection of [...readings, ...connections]) {
    const card = makeCard("journal", connection.title, connection.lead, connection.prompt, connection.sources);
    const isReading = connection.type === "understanding";
    const reflection = isReflection(connection.type);
    const addresses = (s: SeeingSource) => reflection ? reader.ids(s) : [s.eventId];
    const all = unique(card.sources.flatMap(addresses));
    if ((isReading || reflection) && options.periodStart && card.dates.at(-1) < recent) continue;
    if (options.dismissed?.includes(card.id) || reflection && reader.wasDismissed(card.sources, options.dismissed)) {
      // A second reading of the very same material is not a new discovery.
      constraints.together(all);
      continue;
    }
    if (invalidPairs.some(ids => card.sources.filter(s => addresses(s).some(id => ids.includes(id))).length >= 2)) continue;
    // Once the reader keeps a question, later literal answers belong to that
    // question. Never silently add an observation version on their behalf.
    const saved = [...latest.values()].filter(s => {
      const same = normalized(s.inquiry.question) === normalized(card.question);
      if (!reflection) return same;
      // The writer can replace the suggested question in the editor. Two
      // shared citations still identify that reading after the edit.
      if (s.inquiry.focus === "changes") return false;
      // A broad model review may include many unrelated context events.
      // Only a single version deliberately kept by the writer establishes
      // ownership of a set of original passages.
      return personalSources.get(s.inquiry.id)?.some(used => {
        const shared = card.sources.filter(source => addresses(source).some(id => used.has(id))).length;
        return shared >= 2 || same && (shared > 0 || !used.size);
      });
    });
    if (saved.length) {
      for (const snapshot of saved) {
        const { id, status } = snapshot.inquiry;
        if (status !== "open" || !snapshot.filePath || !snapshot.generatedAt) continue;
        const time = parseLocalDate(snapshot.generatedAt) ?? new Date(snapshot.generatedAt);
        if (!Number.isFinite(time.getTime())) continue;
        const since = localDateString(time);
        const existing = result.followups.get(id);
        const earlier = existing?.sources ?? [];
        const used = usedSources.get(id);
        const fresh: SeeingSource[] = [];
        for (const source of card.sources) {
          const ids = addresses(source);
          if (source.date <= since || ids.some(id => used.has(id)) || earlier.some(item => item.date === source.date)
            || ids.some(id => safe.policy.separatedFrom(used, id) || safe.policy.separatedFrom(earlier.map(s => s.eventId), id))
            || constraints.skip([...fresh.flatMap(addresses), ...ids])) continue;
          fresh.push(source);
        }
        if (!fresh.length) continue;
        const sources = [...earlier, ...fresh].sort((a,b) => a.date.localeCompare(b.date)).slice(-3);
        const anchors = reflection ? [...existing?.anchors ?? [], ...card.sources.filter(s => addresses(s).some(k => used.has(k)))] : existing?.anchors;
        result.followups.set(id, { id, path: snapshot.filePath, sources, since, ...(anchors?.length ? { anchors } : {}) });
      }
      constraints.together(all);
      continue;
    }
    if (safe.policy.separated(all)) continue;
    if (isReflection(connection.type)) {
      if (constraints.skip(all) || constraints.matches(card.title, card.text, card.question)) continue;
      const chosen = result.reflections;
      if (chosen.length >= 9 || chosen.filter(c => c.connection === connection.type).length >= 3) continue;
      if (chosen.some(c => c.title === card.title || c.sources.filter(s => all.includes(s.eventId)).length >= 2)) continue;
      chosen.push({ ...card, connection: connection.type, steps: connection.steps, reason: reflectionLabels[connection.type] });
      continue;
    }
    const item = { ...card, connection: connection.type, steps: connection.steps,
      reason: isReading ? "理解的变化" : connection.type === "question" ? "后来呢" : connection.type === "contrast" ? "同一件事，不同感受" : "不同情境里的选择" };
    if (isReading) {
      if (constraints.skip(card.sources.map(s => s.eventId)) || constraints.matches(card.text, card.question)) continue;
      // The shelf in 照见 can reach older ideas. A current summary always
      // needs something new in its own time window.
      if (!options.connectionsOnly && result.understandings.length < 8) result.understandings.push(item);
      if (card.dates.at(-1) < recent) continue;
    }
    discoveries.push(item);
  }
  for (const card of discoveries) {
    // Additional topics have their own selector inside the same reading.
    // Keep room for a question or a different kind of comparison.
    if (card.connection === "understanding" && cards.some(c => c.connection === "understanding")) continue;
    add(card);
    if (cards.length >= limit) return result;
    if (cards.length >= 3) break;
  }
  if (options.connectionsOnly) return result;
  for (const candidate of candidates.filter(c => c.dates.at(-1) >= recent)) {
    add(candidate);
    if (cards.length >= limit) return result;
  }
  invalidPairs.forEach(constraints.together);

  const linkedCards = linkedExamples(active, recent, distinctTargets).map(({ link, records }) => {
    const sources = records.map(e => snippet(e));
    const text = sources.map(s => s.date + "　" + s.text).join("\n");
    const question = link.type === "contrast" ? reflectionQuestion(link.title) :
      "关于「" + link.title + "」，这几次有什么不同？";
    return { ...makeCard("journal", link.title, text, question, sources),
      reason: link.type === "thread" ? "你串联的事件" : link.type === "alias" ? "你归并的活动或项目" : "几次不同的经历" };
  });

  // An action can follow an intention without completing it. Require the same named activity
  // in both summaries before treating this weaker signal as a reason to read them together.
  const tracks = new Map<string, { start: any; last: any }>();
  const priorDay = new Map<string, { start: any; last: any }>();
  const pairs = new Map<string, SeeingDiscovery>();
  let readingDay = "";
  for (const { event } of active) {
    // A journal often has a single timestamp. A new plan entered alongside an action
    // must not displace yesterday's intention just because the identifier sorts first.
    if (readingDay !== event.date) {
      priorDay.clear();
      readingDay = event.date;
    }
    const details = [event.title, event.summary, ...list(event.traces).map(t => t.text)].join(" ");
    const intent = event.status === "planned" || event.type === "intention" || list(event.traces).some(t => ["goal", "intention"].includes(t.kind))
      || /打算|计划|原本|以为|预计|预期|准备|希望|想等|没必要|不打算/.test(details);
    const outcome = event.status === "resolved" || list(event.traces).some(t => t.kind === "outcome")
      || /终于|做完|完成|成功|结果|获批|通过了|拿到|做到了|试过|试了|参加了|没能|结束了/.test(details);
    const turn = /出乎|超出|反而|没想到|改用|改成|换回|还是去了|才发现|不再|却没/.test(details);
    for (const topic of names(event)) {
      const key = normalized(topic);
      const track = tracks.get(key) ?? { start: null, last: null };
      if (!priorDay.has(key)) priorDay.set(key, { ...track });
      const prior = priorDay.get(key);
      const before = prior.start ?? prior.last;
      const acted = prior.start && ["action", "progress"].includes(event.type) && ["ongoing", "occurred", "resolved"].includes(event.status)
        && before.date >= localDateString(addLocalDays(parseLocalDate(event.date), -28))
        && [before, event].every(e => normalized(e.summary || e.title).includes(key));
      if (before && before.date < event.date && event.date >= recent && !["planned", "uncertain"].includes(event.status)
        && ((prior.start && outcome) || acted || turn) && !distinctTargets(before, event)
        && normalized(before.summary || before.title) !== normalized(event.summary || event.title)) {
        const sources = [snippet(before), snippet(event)];
        if (sources[0].text !== sources[1].text) {
          const text = sources.map(s => s.date + "　" + s.text).join("\n");
          pairs.set(key, makeCard("journal", topic, text, "再看这两次关于「" + topic + "」的记录，你注意到了什么？", sources));
        }
      }
      if (intent) track.start = event;
      else if ((turn || outcome || acted) && track.start?.date !== event.date) track.start = null;
      track.last = event;
      tracks.set(key, track);
    }
  }
  const journals = [...linkedCards, ...pairs.values()].sort((a, b) => b.dates.at(-1).localeCompare(a.dates.at(-1)));
  for (const card of [...journals, ...candidates.filter(c => c.dates.at(-1) < recent)]) {
    add(card);
    if (cards.length >= limit) break;
  }
  return result;
}
