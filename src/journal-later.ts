import { answerReference } from "./answer-reference";
import { journalSentences } from "./connection-language";
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";
import { factClause, laterSubject, namedEntities, withSubject, type LaterStage, type LaterSubject } from "./later-language";
import { journalLines, linkedLineIds, pendingQuotes } from "./local-diary";
import type { LongMemory } from "./long-memory";
import { readingGroupId, type readingPolicy } from "./reading-feedback";
import { suggested } from "./reading-returns";
import type { SeeingSource } from "./seeing-discoveries";

export type LaterPoint = { ref: SeeingSource; stage: LaterStage };
export type LaterStory = {
  origin: SeeingSource; title: string; points: LaterPoint[];
  paragraph: number; exact: boolean;
};
type Options = {
  filePath: string; sessionIndex?: number; today: string; paragraphs: string[];
  longMemory?: Partial<LongMemory>; dismissed?: string[]; policy?: ReturnType<typeof readingPolicy>;
};
type Journal = {
  date: string; filePath: string; sessionIndex?: number; eventState?: string; transcriptError?: boolean;
  answerTexts?: string[]; events?: any[];
};
type EventRow = { id: string; date: string; filePath: string; sessionIndex?: number; status?: string;
  summary?: string; title?: string; traces?: {evidence?: string}[] };
type Source = { entries: Journal[]; eventRecords?: EventRow[] };
type Line = ReturnType<typeof journalLines>[number];
type Start = { origin: SeeingSource; subject: LaterSubject | null; links: Set<string>; title: string };
const keyOf = (entry: Journal | EventRow) => entry.filePath + "#" + (entry.sessionIndex ?? 0);
const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]/gu, "");
const chosenStage: Record<LaterStage, number> = { "近况": 0, "进展": 1, "转折": 2, "结果": 3, "已关联": 4 };
const usable = (entry: Journal) => entry.filePath && entry.eventState !== "invalid" &&
  !entry.transcriptError && entry.answerTexts?.length && parseLocalDate(entry.date);
function uniqueQuote(entry: Journal, text: string) {
  let found = false;
  for (const answer of entry.answerTexts) {
    const at = answer.indexOf(text);
    if (at < 0) continue;
    if (found || answer.lastIndexOf(text) !== at) return false;
    found = true;
  }
  return found;
}
const isClosed = (point: LaterPoint) => point.stage === "结果" || point.stage === "转折" &&
  /彻底放弃|彻底取消|终止了|项目取消了|决定不再|不再继续/.test(point.ref.text);

function placement(start: Start, paragraphs: string[]) {
  const find = (accept: (p: string) => boolean) => {
    const indexes = paragraphs.flatMap((p, i) => accept(p) ? [i] : []);
    return indexes.length === 1 ? indexes[0] : -1;
  };
  const exact = find(p => p.includes(start.origin.text));
  if (exact >= 0) return { paragraph: exact, exact: true };
  const source = plain(start.origin.text);
  const byWords = source.length >= 6 ? find(p => plain(p).includes(source)) : -1;
  // A generated diary may paraphrase the original answer. Only attach the
  // note to a unique paragraph. Otherwise keep it below the whole diary.
  const paragraph = byWords >= 0 ? byWords : start.subject ? find(start.subject.matches) : -1;
  return { paragraph, exact: false };
}

function recordMap(records: EventRow[], today: string) {
  const unique = new Map<string, EventRow>();
  const ambiguous = new Set<string>();
  for (const event of records) {
    if (!event.id || !event.filePath || !event.date || event.date > today) continue;
    if (unique.has(event.id)) ambiguous.add(event.id);
    unique.set(event.id, event);
  }
  for (const id of ambiguous) unique.delete(id);
  return unique;
}

const pending = (event: { status?: string }) => event.status === "planned" || event.status === "uncertain";

// Resolve an explicit event link to a single actual sentence at BOTH ends.
// Never quote a summary or assign an ungrounded event to the first paragraph.
function linkedStarts(entry: Journal, lines: Line[], records: Map<string, EventRow>, options: Options) {
  const result = new Map<string, { title: string; links: Set<string> }>();
  const memory = options.longMemory;
  if (!memory?.threads?.length && !memory?.followups?.length) return result;
  for (const record of records.values()) {
    if (keyOf(record) !== keyOf(entry) || record.date !== entry.date) continue;
    const ids = linkedLineIds(record, lines);
    if (ids.size !== 1) continue;
    const id = [...ids][0];
    const link = result.get(id) ?? { title: "", links: new Set<string>() };
    const onward = memory.followups?.find(f => f.eventId === record.id && f.date <= options.today);
    if (onward && ["ongoing", "resolved"].includes(onward.status) && records.has(onward.outcomeId)) {
      link.links.add(onward.outcomeId);
    }
    for (const thread of memory.threads ?? []) {
      if (!thread.eventIds.includes(record.id)) continue;
      for (const related of thread.eventIds) {
        if (records.get(related)?.date > entry.date) link.links.add(related);
      }
      if (thread.title) link.title = thread.title;
    }
    if (link.links.size) result.set(id, link);
  }
  return result;
}

function startsFor(entry: Journal, records: Map<string, EventRow>, options: Options) {
  const lines = journalLines(entry);
  const linked = linkedStarts(entry, lines, records, options);
  const entities = namedEntities(entry);
  const starts = new Map<string, Start>();
  for (const [i, line] of lines.entries()) {
    if (line.text.length < 4 || line.text.length > 200 || !uniqueQuote(entry, line.text)) continue;
    const manual = linked.get(line.id);
    const prior = lines[i - 1];
    const context = prior?.answer === line.answer && line.answer.includes(prior.text + line.text) ? prior.text : "";
    const subject = laterSubject(withSubject(line.text, context), entities, options.longMemory?.groups);
    if (!subject && !manual) continue;
    const key = subject?.key ?? line.id;
    const previous = starts.get(key);
    if (previous && !manual) continue;
    // Keep an explicit link on the sentence it actually cites. Two sentences
    // about the same project need not be asking the same question.
    const separate = previous?.links.size > 0;
    starts.set(separate ? line.id : key, { origin: answerReference(entry, line.answer, line.text), subject: separate ? null : subject,
      links: manual?.links ?? new Set(), title: subject?.title ?? manual?.title ?? "" });
  }
  return [...starts.values()];
}

function manualPoints(start: Start, records: Map<string, EventRow>, dates: Map<string, Journal>) {
  const points = new Map<string, Set<string>>();
  for (const id of start.links) {
    const record = records.get(id);
    if (!record || record.date <= start.origin.date || pending(record)) continue;
    const entry = dates.get(keyOf(record));
    if (!entry || entry.date !== record.date) continue;
    const ids = linkedLineIds(record, journalLines(entry));
    if (ids.size !== 1) continue;
    const key = keyOf(record);
    if (!points.has(key)) points.set(key, new Set());
    points.get(key).add([...ids][0]);
  }
  return points;
}

function collect(start: Start, dates: Map<string, Journal>, records: Map<string, EventRow>, options: Options,
    excludedQuotes: ReturnType<typeof pendingQuotes>) {
  const manual = manualPoints(start, records, dates);
  const minimumDays = start.subject?.minimumDays ?? 0;
  const earliest = localDateString(addLocalDays(parseLocalDate(start.origin.date), minimumDays));
  const points: LaterPoint[] = [];
  const seen = new Set([plain(start.origin.text)]);
  let closed = false;
  for (const [keyOfEntry, entry] of dates) {
    // Manual links already identify the journal. Avoid fingerprinting every
    // unrelated answer between the two linked dates, especially after closure.
    const linked = manual.get(keyOfEntry);
    manual.delete(keyOfEntry);
    if ((closed || !start.subject) && !linked) {
      if (!manual.size) break;
      continue;
    }
    const subject = !closed && entry.date >= earliest ? start.subject : null;
    if (!subject && !linked) continue;
    let best: LaterPoint | undefined;
    for (const answer of entry.answerTexts) {
      if (!linked && !subject?.matches(answer)) continue;
      const excluded = excludedQuotes(entry);
      let previous = "";
      for (const text of journalSentences(answer)) {
        if (excluded.has(text)) { previous = ""; continue; }
        const context = previous && answer.includes(previous + text) ? previous : "";
        previous = text;
        if (text.length < 4 || text.length > 200 || seen.has(plain(text))) continue;
        const fact = factClause(text);
        if (!fact) continue;
        const key = withSubject(fact, context);
        const auto = subject?.matches(key) ? subject.stage(key) : null;
        if (!auto && !linked) continue;
        const ref = answerReference(entry, answer, text);
        const stage = auto ?? (fact === text && linked?.has(ref.eventId) ? "已关联" : null);
        if (!stage || !uniqueQuote(entry, text)) continue;
        if (!suggested([start.origin, ref], options) ||
          options.policy?.separated([...points.map(p => p.ref.eventId), ref.eventId])) continue;
        if (!best || chosenStage[stage] > chosenStage[best.stage]) best = { ref, stage };
      }
    }
    if (!best) continue;
    const prev = points.at(-1);
    if (prev?.ref.date === best.ref.date) {
      if (chosenStage[prev.stage] >= chosenStage[best.stage]) continue;
      points.pop();
    }
    seen.add(plain(best.ref.text));
    points.push(best);
    closed ||= isClosed(best);
  }
  return points;
}

/** Read one saved day forwards through the current, privacy-filtered index.
 * Not used in generation or reports. There is no report-window cutoff here. */
export function journalLater(source: Source, options: Options): LaterStory[] {
  if (!parseLocalDate(options.today)) return [];
  const anchors = source.entries.filter(e => e.filePath === options.filePath && (e.sessionIndex ?? 0) === (options.sessionIndex ?? 0));
  if (anchors.length !== 1 || !usable(anchors[0]) || anchors[0].date >= options.today) return [];
  const anchor = anchors[0];
  const records = recordMap(source.eventRecords ?? [], options.today);
  const starts = startsFor(anchor, records, options);
  if (!starts.length) return [];
  const later = source.entries.filter(e => e.date > anchor.date && e.date <= options.today && e.filePath !== anchor.filePath && usable(e))
    .sort((a,b) => a.date.localeCompare(b.date) || (a.sessionIndex ?? 0) - (b.sessionIndex ?? 0));
  const dates = new Map<string, Journal>();
  const conflicts = new Set<string>();
  for (const entry of later) {
    if (dates.has(keyOf(entry))) conflicts.add(keyOf(entry));
    dates.set(keyOf(entry), entry);
  }
  for (const key of conflicts) dates.delete(key);
  const stories: LaterStory[] = [];
  const excludedQuotes = pendingQuotes(source.eventRecords ?? []);
  for (const start of starts) {
    const points = collect(start, dates, records, options, excludedQuotes);
    if (!points.length || options.dismissed?.includes(readingGroupId([start.origin, ...points.map(p => p.ref)]))) continue;
    stories.push({ title: start.title, origin: start.origin, points, ...placement(start, options.paragraphs) });
  }
  return stories;
}
