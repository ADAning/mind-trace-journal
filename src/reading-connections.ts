import { situationKeys, ownSituation, readingTone } from "./history-recall";
import { UnderstandingReader } from "./understanding";
import { answerReference } from "./answer-reference";
import { factClause } from "./later-language";
import { actionCue, axes, choices, experienced as active, questionMatchesAxis, ownQuestion, secondHand, subjectKeys, journalSentences, type Direction } from "./connection-language";
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";
import { monthEvidence } from "./month-review";
import type { SeeingSource } from "./seeing-discoveries";
import type { ReflectionReader } from "./reflection-reading";

export type Connection = {
  type: "question" | "choice" | "understanding" | "contrast";
  steps?: string[];
  title: string;
  prompt: string;
  lead: string;
  sources: SeeingSource[];
};
type Passage = {
  date: string;
  text: string;
  source: () => SeeingSource;
  question: boolean;
  subjects: Set<string>;
  signals: Map<number, Direction>;
  action: ReturnType<typeof actionCue>;
};
type Inputs = {
  entries: any[];
  events: any[];
  today: string;
  recent: string;
  skipSession: (key: string, ids: string[]) => boolean;
  skipLine: (text: string, id: string) => boolean;
  pending: (entry: any) => Set<string>;
  reflections?: ReflectionReader;
};

const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]/gu, "");
const keyOf = row => row.filePath + "#" + (row.sessionIndex ?? 0);
const speculation = /[?？]|假如|如果|要是|打算|明天要|想象|也许|计划下|想要去|会不会|准备去|希望能|下次要|应该去|可能会|听说|本来以为|原以为|原本以为/;

function passages(input: Inputs, understandings: UnderstandingReader, contrasts: Map<string, { tone: string; source: SeeingSource }[]>) {
  const result: Passage[] = [];
  const sessions = new Map<string, { entry?: any; events: any[] }>();
  for (const entry of input.entries) {
    if (entry?.filePath && entry.date <= input.today && parseLocalDate(entry.date)) sessions.set(keyOf(entry), { entry, events: [] });
  }
  for (const event of input.events) {
    const key = keyOf(event);
    if (!sessions.has(key)) sessions.set(key, { events: [] });
    sessions.get(key).events.push(event);
  }
  // Index just the subjects that have already appeared in a real question.
  // This retains intervening experiences years apart without building a
  // full-text index of every diary or exposing it to a model.
  const asked = new Set<string>();
  const dateOf = (row: { entry?: any; events: any[] }) => row.entry?.date ?? row.events[0].date;
  const chronological = [...sessions].sort((a, b) => dateOf(a[1]).localeCompare(dateOf(b[1])));
  for (const [key, { entry, events }] of chronological) {
    if (input.skipSession(key, events.map(e => e.id)) || entry?.eventState === "invalid") continue;
    const answers: string[] = (Array.isArray(entry?.answerTexts) ? entry.answerTexts : []).filter(t => typeof t === "string" && t.trim());
    const originals = new Set<string>();
    const repeated = new Set<string>();
    for (const answer of answers) {
      if (originals.has(answer)) repeated.add(answer);
      originals.add(answer);
    }
    const excluded = events.flatMap(e => [...(e.arguments ?? []).map(arg => arg.entity), ...(e.elements ?? [])])
      .filter(item => ["person", "place", "organization"].includes(item?.kind)).map(item => item.name);
    const pending = entry ? input.pending(entry) : new Set<string>();
    const seen = new Set<string>();
    const add = (date: string, text: string, make: () => SeeingSource, verified: boolean) => {
      if (text.length < 4 || text.length > 200 || secondHand(text) || seen.has(fold(text))) return;
      const question = verified && ownQuestion(text);
      if (!question && pending.has(text)) return;
      const fact = question ? text : factClause(text);
      const signals = question || !fact ? new Map<number, Direction>() : choices(fact);
      const action = fact ? actionCue(fact, question) : null;
      const subjects = question || asked.size && fact && !speculation.test(fact) && active.test(fact)
        ? subjectKeys(fact, excluded) : new Set<string>();
      if (action) subjects.add("action:" + action.word);
      if (!question) for (const term of subjects) if (!asked.has(term)) subjects.delete(term);
      const opinion = verified ? understandings.inspect(text, excluded) : null;
      if (verified && !question && fact && !speculation.test(text)) {
        const tone = readingTone(text);
        if (tone === "lighter" || tone === "harder") {
          const topics = situationKeys(text).filter(k => ownSituation(text, k, excluded));
          if (topics.length === 1) {
            const topic = topics[0], source = make();
            if (!input.skipLine(text, source.eventId)) {
              if (!contrasts.has(topic)) contrasts.set(topic, []);
              contrasts.get(topic).push({ tone, source });
            }
          }
        }
      }
      if (!opinion && !question && !signals.size && !subjects.size && !action) return;
      let ref: SeeingSource;
      const source = () => ref ??= make();
      if (input.skipLine(text, source().eventId)) return;
      if (question) for (const term of subjects) asked.add(term);
      seen.add(fold(text));
      if (opinion) understandings.keep(opinion, source());
      if (question || signals.size || subjects.size || action) result.push({ date, text, source, question, subjects, signals, action });
    };
    for (const answer of originals) {
      if (repeated.has(answer)) continue;
      // Only slice original strings. A generated self-question, quoted speaker
      // or the prompt of a guided question cannot become a personal question.
      for (const text of journalSentences(answer)) {
        if (!text || text.length > 200) continue;
        const matches = events.filter(e => e.summary === text || (e.traces ?? []).some(t =>
          t.evidence?.length >= 6 && text.includes(t.evidence)));
        const event = matches.length === 1 ? matches[0] : null;
        const undecided = matches.some(e => ["planned", "uncertain"].includes(e.status));
        // A worry can contain "如果"; a result can include a colleague's
        // response. Classify these inside their own concrete situation.
        if (input.reflections && !entry.transcriptError && text.length >= 4 && !undecided && !pending.has(text) &&
            !input.skipLine(text, event?.id ?? "") && answer.indexOf(text) === answer.lastIndexOf(text) &&
            !answers.some(other => other !== answer && other.includes(text))) {
          input.reflections.collect(entry, answer, text, excluded, matches.map(e => e.id));
        }
        if (undecided && !ownQuestion(text)) continue;
        add(entry.date, text, () => event ? { ...monthEvidence(event), text, verifiedQuote: text }
          : answerReference(entry, answer, text), true);
      }
    }
    for (const event of events) {
      if (["planned", "uncertain"].includes(event.status)) continue;
      const text = (event.summary || event.title).trim();
      // Favor the person's own words over the day's paraphrase. An event
      // summary can still supply a dated experience, never a quoted question.
      if (answers.some(answer => answer.includes(text))) continue;
      for (const part of journalSentences(text)) {
        add(event.date, part, () => ({ ...monthEvidence(event), text: part }), false);
      }
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

function ordered(rows: Passage[]) {
  const kept: Passage[] = [];
  const days = new Set<string>(), lines = new Set<string>();
  for (const row of rows) {
    if (!row || days.has(row.date) || lines.has(fold(row.text))) continue;
    days.add(row.date);
    lines.add(fold(row.text));
    kept.push(row);
  }
  return kept.sort((a,b) => a.date.localeCompare(b.date)).map(r => r.source());
}

// Find both sides before selecting a middle entry. The most recent exception
// must not disappear just because it goes against an apparent trend.
function compare(rows: Passage[], index: number, recent: string, word?: string): Connection | null {
  const last = rows.at(-1);
  if (!last || last.date < recent) return null;
  const direction = (row: Passage) => word ? row.action.direction : row.signals.get(index);
  const side = direction(last);
  const other = rows.find(r => r.date < last.date && direction(r) === -side);
  if (!other) return null;
  const initial = rows[0];
  const extra = initial !== other ? initial : rows.find(r => r.date > other.date && r.date < last.date && direction(r) === side);
  const sources = ordered([last, other, extra]);
  if (sources.length < 2) return null;
  const axis = word ? { title: "几次谈到「" + word + "」", prompt: "同样是「" + word + "」，这几次的条件和顾虑有哪些不同？" } : axes[index];
  return { type: "choice", title: axis.title, prompt: axis.prompt, sources,
    lead: "这几次的选择不尽相同。放在一起读，也许能看出当时各自在意的事。" };
}

/** Only the newest dated experience must be in this period. Older questions
 * and choices can come from any year. No model request and no write-back. */
export function readingConnections(input: Inputs): Connection[] {
  const understandings = new UnderstandingReader();
  const contrasts = new Map<string, { tone: string; source: SeeingSource }[]>();
  const rows = passages(input, understandings, contrasts);
  const groups = axes.map(() => [] as Passage[]);
  const actions = new Map<string, Passage[]>();
  const lookup = new Map<string, Passage[]>();
  for (const row of rows) {
    if (row.question) continue;
    for (const axis of row.signals.keys()) groups[axis].push(row);
    if (row.action && !row.signals.size) {
      if (!actions.has(row.action.word)) actions.set(row.action.word, []);
      actions.get(row.action.word).push(row);
    }
    for (const key of row.subjects) {
      if (!lookup.has(key)) lookup.set(key, []);
      lookup.get(key).push(row);
    }
  }
  const found: Connection[] = understandings.read();
  const used = new Set<string>();
  for (let i = rows.length - 1; i >= 0; i--) {
    const ask = rows[i];
    if (!ask.question || used.has(fold(ask.text))) continue;
    const after = localDateString(addLocalDays(parseLocalDate(ask.date), 7));
    if (after > input.today) continue;
    const matches = new Set<Passage>();
    const axesUsed: number[] = [];
    axes.forEach((axis, index) => {
      if (!questionMatchesAxis(axis, ask.text)) return;
      axesUsed.push(index);
      for (const candidate of groups[index]) if (candidate.date >= after) matches.add(candidate);
    });
    for (const term of ask.subjects) for (const candidate of lookup.get(term) ?? []) {
      if (candidate.date >= after) matches.add(candidate);
    }
    const later = [...matches].sort((a,b) => b.date.localeCompare(a.date));
    const newest = later[0];
    if (!newest || newest.date < input.recent) continue;
    const opposite = later.find(row => row.date !== newest.date && axesUsed.some(index =>
      row.signals.has(index) && row.signals.get(index) === -newest.signals.get(index)));
    const sources = ordered([...new Set([ask, newest, opposite, later.at(-1), later[1]].filter(Boolean))].slice(0, 4));
    if (sources.length < 2 || sources.at(-1).date !== newest.date) continue;
    used.add(fold(ask.text));
    found.push({ type: "question", title: "那时留下的疑问", prompt: ask.text, sources,
      lead: "读到这里，你现在会怎么回答当时的自己？" });
  }
  for (const [index, group] of groups.entries()) {
    const result = compare(group, index, input.recent);
    if (result) found.push(result);
  }
  for (const [word, group] of actions) {
    const result = compare(group, -1, input.recent, word);
    if (result) found.push(result);
  }
  for (const [name, mentions] of contrasts) {
    const last = mentions.at(-1);
    if (!last || last.source.date < input.recent) continue;
    const before = mentions.slice().reverse().find(r => r.source.date < last.source.date && r.tone !== last.tone);
    if (!before) continue;
    found.push({ type: "contrast", title: "两次写到「" + name + "」", sources: [before.source, last.source],
      prompt: "再读这两天，除了" + name + "，当时还有什么不同？", lead: "这两次写下的感受不太一样。" });
  }
  return found.sort((a,b) => Number(b.type === "question") - Number(a.type === "question") ||
    Number(b.type === "understanding") - Number(a.type === "understanding") ||
    Number(a.type === "contrast") - Number(b.type === "contrast") ||
    b.sources.at(-1).date.localeCompare(a.sources.at(-1).date) || b.sources.length - a.sources.length);
}
