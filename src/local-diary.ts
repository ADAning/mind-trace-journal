import { localDateString, parseLocalDate } from "./date-utils";
import { knownBy } from "./report-state";
import { journalSentences } from "./connection-language";
import { adjacentQuote, answerReference, rememberAnswerParents } from "./answer-reference";
import { readingPolicy, type QuietRule } from "./reading-feedback";

const quiet = new Set(["rejected", "expired", "paused", "abandoned", "closed", "resting", "invalid", "needs-review"]);
const key = row => row.filePath + "#" + (row.sessionIndex ?? 0);

// Read-only suggestions cannot substitute a correction for a verbatim quote.
// Restoring the original is itself a revision and must make the quote usable.
export function suppressOriginal(item) {
  return quiet.has(item.status) || !!item.revision &&
    (item.status === "resolved" || !item.retrievalText || item.text !== item.retrievalText);
}

// Some older indexes keep the date on just one side of an entry/event
// pair. Never infer it from a different session or from an ambiguous match.
function throughDate(rows: any[], other: any[], cutoff: string) {
  let dates: Map<string, string>;
  const matched = [];
  for (const row of rows) {
    if (!row) continue;
    if (row.date) {
      if (knownBy(row.date, cutoff)) matched.push(row);
      continue;
    }
    if (!row.filePath) continue;
    if (!dates) {
      dates = new Map();
      for (const peer of other) {
        if (!peer?.filePath || !peer.date) continue;
        const id = key(peer);
        dates.set(id, dates.has(id) && dates.get(id) !== peer.date ? "" : peer.date);
      }
    }
    const date = dates.get(key(row));
    if (!knownBy(date, cutoff)) continue;
    // Include the recovered date when deriving the quote key and looking
    // for privacy rules. Keep raw answers non-enumerable in the copy.
    const dated = { ...row, date };
    if (row.answerTexts) Object.defineProperty(dated, "answerTexts", { value: row.answerTexts, enumerable: false });
    matched.push(dated);
  }
  return matched;
}

export function journalLines(entry) {
  const lines: { text: string; answer: string; id: string }[] = [];
  for (const answer of entry.answerTexts ?? []) {
    if (typeof answer !== "string") continue;
    for (const text of journalSentences(answer)) {
      if (text) lines.push({ text, answer, id: answerReference(entry, answer, text).eventId });
    }
  }
  return lines;
}

export function linkedLineIds(record, lines: ReturnType<typeof journalLines>) {
  const matched = new Set<string>();
  const anchors = [record.verifiedQuote, record.summary, record.title, ...(record.traces ?? []).map(t => t.evidence)];
  for (const anchor of anchors) {
    if (typeof anchor !== "string" || anchor.trim().length < 4) continue;
    const rows = lines.filter(line => line.text.includes(anchor.trim()) || line.text.length >= 6 && anchor.includes(line.text));
    if (rows.length === 1) matched.add(rows[0].id);
  }
  return matched;
}

// Status applies to the cited sentence, not to the answer or the whole day.
// Inspect even events with ambiguous ids: they cannot identify a manual link,
// but an exact quote still disqualifies that line from every other route.
export function pendingQuotes(records: any[]) {
  const pending = event => event?.status === "planned" || event?.status === "uncertain";
  const sessions = new Map<string, any[]>();
  const cache = new Map<object, Set<string>>();
  for (const row of records) {
    if (!pending(row)) continue;
    const session = key(row);
    if (!sessions.has(session)) sessions.set(session, []);
    sessions.get(session).push(row);
  }
  return (entry) => {
    if (cache.has(entry)) return cache.get(entry);
    const events = (sessions.get(key(entry)) ?? []).filter(r => r.date === entry.date);
    const embedded = (entry.events ?? []).filter(pending);
    const excluded = new Set<string>();
    if (events.length || embedded.length) {
      const lines = journalLines(entry);
      const ids = new Set([...events, ...embedded].flatMap(event => [...linkedLineIds(event, lines)]));
      for (const line of lines) if (ids.has(line.id)) excluded.add(line.text);
    }
    cache.set(entry, excluded);
    return excluded;
  };
}

// Automatic suggestions only. Neither the unfiltered history index nor its
// non-enumerable original answers are modified. Never show a whole paragraph
// merely because one of its events is still eligible.
export function readingSnapshot(snapshot, plugin, memories: any[] = [], observations: any[] = [],
    additionallyBlocked = new Set<string>(), today = localDateString(new Date()), privacyThrough = today) {
  const blocked = new Set(additionallyBlocked);
  const hidden = new Set<string>(), blockedSessions = new Set<string>();
  const policy = readingPolicy(plugin.readingFeedback as QuietRule[] | undefined);
  // During retrospective reading the data stops on the selected date,
  // while a recent privacy decision still applies to the original.
  if (!parseLocalDate(today) || !parseLocalDate(privacyThrough)) return { entries: [], eventRecords: [], policy, blocked };
  const blockMemory = (id: string) => {
    if (id.startsWith("event:")) blocked.add(id.slice(6));
    if (id.startsWith("diary:")) blockedSessions.add(id.slice(6));
  };
  const lookFor = new Map<string, Set<string>>();
  const remember = (path: string, id: string) => {
    if (!lookFor.has(path)) lookFor.set(path, new Set());
    lookFor.get(path).add(id);
  };
  for (const item of memories) {
    if (!item?.id || item.knownAt && !knownBy(item.knownAt, privacyThrough) || !suppressOriginal(item)) continue;
    blockMemory(item.id);
  }
  const latest = new Map<string, any>();
  for (const revision of plugin.sharedMemory?.revisions ?? []) {
    if (revision.memoryId && knownBy(revision.effectiveDate, privacyThrough) &&
        (!revision.at || knownBy(revision.at, privacyThrough))) latest.set(revision.memoryId, revision);
  }
  for (const [id, revision] of latest) {
    if (suppressOriginal({ status: revision.status, revision: true, text: revision.text, retrievalText: revision.original?.text })) blockMemory(id);
  }
  for (const follow of plugin.longMemory?.followups ?? []) {
    if (knownBy(follow.date, privacyThrough) && quiet.has(follow.status)) blocked.add(follow.eventId);
  }
  for (const callback of plugin.callbackHistory ?? []) {
    if (callback.id && knownBy(callback.date, privacyThrough) && callback.feedback === "rejected") {
      blocked.add(callback.id);
      blockMemory(callback.id);
    }
  }
  const inquiries = new Map<string, boolean>();
  const history = observations.map(row => row?.snapshot ?? row).filter(s => s && (!s.generatedAt || knownBy(s.generatedAt, privacyThrough)))
    .sort((a,b) => (Date.parse(b.generatedAt) || 0) - (Date.parse(a.generatedAt) || 0)
      || String(b.filePath ?? "").localeCompare(String(a.filePath ?? "")));
  for (const item of history) {
    const id = item.inquiry?.id;
    if (!id) continue;
    if (!inquiries.has(id)) inquiries.set(id, quiet.has(item.inquiry.status));
    if (!inquiries.get(id)) continue;
    for (const origin of [...(item.evidence ?? []), ...(item.inquiry?.origin?.sources ?? [])]) {
      const ref = origin.eventId || origin.sourceId;
      if (ref) {
        blocked.add(ref);
        if (origin.filePath) remember(origin.filePath, ref);
      } else if (origin.filePath) hidden.add(origin.filePath);
    }
  }

  const bySession = new Map<string, any[]>(), affected = new Set<string>();
  const records = throughDate(snapshot.eventRecords ?? [], snapshot.entries ?? [], today);
  const files = new Map<string, Set<string>>();
  for (const record of records) {
    if (!record.id) continue;
    const k = key(record);
    if (!bySession.has(k)) bySession.set(k, []);
    bySession.get(k).push(record);
    if (!files.has(record.filePath)) files.set(record.filePath, new Set());
    files.get(record.filePath).add(record.id);
    if (quiet.has(record.status) || record.dirty || record.feedback?.value === "rejected" || policy.isPaused(record.id)) blocked.add(record.id);
    if (blocked.has(record.id)) affected.add(k);
  }
  for (const [path, ids] of lookFor) {
    if ([...ids].some(id => !id.startsWith("answer_") && !files.get(path)?.has(id))) hidden.add(path);
  }
  const blockedAnswers = [...blocked].some(id => id.startsWith("answer_"));
  const entries = [];
  for (const entry of throughDate(snapshot.entries ?? [], snapshot.eventRecords ?? [], today)) {
    const k = key(entry);
    const group = bySession.get(k) ?? [];
    if (entry.eventState === "invalid" || hidden.has(entry.filePath) || blockedSessions.has(entry.id) || policy.isPaused("session:" + entry.id)) {
      for (const r of group) blocked.add(r.id);
      continue;
    }
    if (!affected.has(k) && !blockedAnswers && !policy.dates.has(entry.date) && !lookFor.has(entry.filePath)) {
      entries.push(entry);
      continue;
    }
    const lines = journalLines(entry);
    // A rule on a two-sentence quote applies to each of its parts even
    // in a different reader which only knows about individual sentences.
    if (policy.dates.has(entry.date)) {
      for (let i = 1; i < lines.length; ++i) {
        const prev = lines[i - 1], line = lines[i];
        if (prev.answer !== line.answer) continue;
        const quote = adjacentQuote(line.answer, prev.text, line.text);
        if (!quote) continue;
        const id = answerReference(entry, line.answer, quote).eventId;
        policy.connect(id, prev.id);
        policy.connect(id, line.id);
      }
    }
    const links = new Map<string, Set<string>>();
    const off = new Set(lines.filter(l => blocked.has(l.id) || policy.isPaused(l.id)).map(l => l.id));
    for (const r of group) {
      const ids = linkedLineIds(r, lines);
      links.set(r.id, ids);
      for (const id of ids) {
        policy.connect(r.id, id);
        if (off.has(id) || policy.isPaused(r.id)) blocked.add(r.id);
      }
    }
    const hiddenEvents = group.filter(r => blocked.has(r.id));
    if (!off.size && !hiddenEvents.length) {
      if ([...(lookFor.get(entry.filePath) ?? [])].some(id => id.startsWith("answer_") && !lines.some(l => l.id === id))) continue;
      entries.push(entry);
      continue;
    }
    // A hidden statement can continue into the next sentence. Keep only
    // independent event anchors in that answer. An unlocated hidden event
    // makes every answer in this session ambiguous.
    const ambiguous = hiddenEvents.some(r => !links.get(r.id).size);
    for (const r of hiddenEvents) for (const id of links.get(r.id)) off.add(id);
    for (const id of off) blocked.add(id);
    const affectedAnswers = new Set(lines.filter(l => off.has(l.id)).map(l => l.answer));
    const known = new Set<string>();
    const visible = group.filter(r => {
      if (blocked.has(r.id)) return false;
      const ids = links.get(r.id);
      if (!ids.size || [...ids].some(id => off.has(id))) { blocked.add(r.id); return false; }
      for (const id of ids) known.add(id);
      return true;
    });
    const safe = lines.filter(l => !off.has(l.id) && (known.has(l.id) || !ambiguous && !affectedAnswers.has(l.answer)));
    if (!safe.length) continue;
    const answers = safe.map(l => l.text);
    const copy = { id: entry.id, date: entry.date, time: entry.time, filePath: entry.filePath, sessionIndex: entry.sessionIndex,
      diary: answers.join("\n"), fields: [], journalTitle: "", themes: [], facets: [], events: visible, eventState: entry.eventState };
    Object.defineProperty(copy, "answerTexts", { value: answers });
    rememberAnswerParents(copy, new Map(safe.map(l => [l.text, l.answer])));
    entries.push(copy);
  }
  return { entries, eventRecords: records.filter(r => r?.id && !blocked.has(r.id) && !hidden.has(r.filePath)), policy, blocked };
}

export function eligibleEntries(snapshot, plugin, memories: any[] = [], observations: any[] = []) {
  return readingSnapshot(snapshot, plugin, memories, observations).entries;
}

// Automatic recall may look back at an earlier day. Never pass a partially
// hidden day's complete summary along with a visible event. The current
// review period, manual search and original files stay independent.
export function writingMemories(snapshot, items: import("./shared-memory").MemoryItem[], rules: QuietRule[]) {
  return writingMemoryScope(snapshot, items, rules).items;
}

export function writingMemoryScope(snapshot, items: import("./shared-memory").MemoryItem[], rules: QuietRule[],
    asOf = localDateString(new Date())) {
  const blockedEvidenceIds: string[] = [];
  if (!rules?.length) return { items, policy: undefined, blockedEvidenceIds };
  const safe = readingSnapshot(snapshot, { readingFeedback: rules }, [], [], new Set(), asOf);
  const intact = new Set(safe.entries);
  const omitted = new Set<string>();
  for (const entry of snapshot.entries ?? []) if (!intact.has(entry)) omitted.add("diary:" + entry.id);
  const refId = (id: string) => id.startsWith("event:") ? id.slice(6) : id;
  const available = items.filter(item => {
    // A revision can have a new support list. Its own source still counts,
    // even after that list has been cleared or replaced.
    const refs = [refId(item.id), ...[...item.sources, ...item.counterSources].map(s => refId(s.id))];
    return !safe.policy.separated(refs)
      && refs.every(id => !omitted.has(id) && !safe.blocked.has(id) && !safe.policy.isPaused(id));
  });
  // Review evidence is keyed separately from event memories. Stop a paused
  // source reappearing through a report handoff, including a rule on a quote.
  const pauseDates = new Set(rules.filter(rule => rule.action === "pause").flatMap(rule => rule.refs.map(ref => ref.date)));
  for (const record of snapshot.eventRecords ?? []) {
    if (record?.id && safe.blocked.has(record.id) && pauseDates.has(record.date) &&
        record.date <= asOf) blockedEvidenceIds.push("evidence:event:" + record.id);
  }
  return { items: available, policy: safe.policy, blockedEvidenceIds };
}
