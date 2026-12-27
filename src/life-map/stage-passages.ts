import { answerReference, sourceAnswer } from "../answer-reference";
import { journalSentences, secondHand } from "../connection-language";
import { highlightText } from "../journal-reading";
import type { Moment } from "../period-life";
import type { JournalSource } from "./model";
import { includesTerm, normalizeName, type StageLibrary } from "./stage-library";
import { distance, type LifeJourney, type LifeStage } from "./stages";

export type StagePassage = Moment & { kind: string };
type Candidate = StagePassage & { priority: number; answer?: string };

function turningPoint(text: string) {
  if (secondHand(text) || /[?？]|如果|要是|假如|听说|计划|打算|明天|下周|下个月|希望|可能|也许|准备|能不能|是否|还没|不知道|没有决定|没决定|没想好|差点|本来想/.test(text)) return "";
  if (/改了主意|换了方向|改变了想法|改(?:成|为)了?|不再|搁置了|放弃了|暂时不|先不去|没有去成|没通过|没考上|被拒绝|取消了/.test(text)) return "转折";
  if (/我(?:们)?(?:终于|还是|已经|就)?决定|最后决定|决定(?:先|试|留|换|搬|辞|开始|去|接|继续|不|把|了)/.test(text)) return "决定";
  if (/完成了|交付了|上线了|通过了|定下来了|有结果了|告一段落|被录取|收到.{0,6}(?:通知|结果)|搬进了|终于.{0,12}(?:签|完成|做完|寄出|拿到|见到|解决|发布|交付)/.test(text)) return "结果";
  if (/第一次|头一回|重新开始|开始了|开始(?:试|做|动手|接手|认真|学|尝试)|报名了/.test(text)) return "开始";
  return "";
}

function matcher(library: StageLibrary, id: string) {
  const terms = [library.subjects.get(id)?.name, ...library.cues.get(id) ?? []].filter(Boolean).map(normalizeName);
  return (text: string) => {
    const value = normalizeName(text);
    return terms.some(term => includesTerm(value, term));
  };
}

function candidates(source: JournalSource, match: (text: string) => boolean, preferred: ((text: string) => boolean)[]) {
  const { date, filePath, sessionIndex = 0 } = source;
  const base = { date, filePath, sessionIndex };
  const result: Candidate[] = [];
  if (source.keptLines?.length) {
    const body = highlightText({ diary: source.diary ?? "", ratings: { mood: source.mood, energy: source.energy, stress: source.stress } });
    for (const line of source.keptLines) {
      if (line.pending || !Number.isInteger(line.start) || line.start < 0 || !line.text?.trim() || !match(line.text)) continue;
      if (body.slice(line.start, line.start + line.text.length) === line.text) {
        result.push({ ...base, text: line.text, highlight: line, kind: "我的划线", priority: 6 });
      }
    }
  }
  const answers = (source.answerTexts ?? []).filter(answer => typeof answer === "string" && answer.trim());
  for (const answer of new Set(answers)) {
    if (answers.indexOf(answer) !== answers.lastIndexOf(answer)) continue;
    for (const text of journalSentences(answer)) {
      if (!text || text.length > 200 || !match(text) || /^(?:跳过|没有|没了|嗯|不知道|无|不想说|暂时没有)[。！.]*$/u.test(text)) continue;
      const turn = turningPoint(text);
      const priority = (turn ? 4 : 1) + Number(preferred.some(test => test(text))) + Number(text.length >= 8 && text.length <= 95) * .5;
      result.push({ ...base, text, kind: turn || "原话", priority, answer: sourceAnswer(source, answer) });
    }
  }
  // A legacy entry or an edited summary is body copy, never a user quote.
  if (!result.length) {
    const sentence = [...journalSentences(source.diary ?? "")].find(text =>
      text.length > 1 && text.length <= 200 && !/(?:心情|精力|压力)\s*[1-5]\s*\/\s*5/.test(text) && match(text));
    if (sentence) result.push({ ...base, text: sentence, bodyExcerpt: true, kind: "日记正文", priority: .5 });
  }
  return result;
}

/** Select a small, spread out set of original passages. A shared date or
 * an event tag by itself must never be used to attribute a quote to a subject. */
export function stagePassages(stage: LifeStage, library: StageLibrary, id = "", limit = 4,
    accept?: (item: StagePassage, source: JournalSource) => boolean): StagePassage[] {
  const match = id ? matcher(library, id) : () => true;
  const preferred = id ? [] : stage.topics.slice(0, 4).map(topic => matcher(library, topic));
  const pool = stage.rows.filter(row => !id || row.ids.has(id)).flatMap(row => {
    const items = candidates(row.source, match, preferred);
    return accept ? items.filter(item => accept(item, row.source)) : items;
  });
  const chosen: StagePassage[] = [];
  const dates = new Set<string>(), lines = new Set<string>(), kinds = new Set<string>();
  const span = Math.max(1, distance(stage.start, stage.end));
  const spacing = new Map<string, number>();
  while (chosen.length < limit) {
    let best: Candidate, high = -Infinity;
    for (const item of pool) {
      if (dates.has(item.date) || lines.has(item.text)) continue;
      const spread = spacing.get(item.date) ?? 0;
      const score = item.priority + 3 * spread + Number(!kinds.has(item.kind)) * 1.5;
      if (score > high) { best = item; high = score; }
    }
    if (!best) break;
    // Fingerprinting the full original answer for every sentence is quadratic
    // in the length of a journal. Only the final excerpts need references.
    const { date, filePath, sessionIndex, text, kind, answer, highlight, bodyExcerpt } = best;
    chosen.push({ date, filePath, sessionIndex, text, kind, highlight, bodyExcerpt,
      ref: answer ? answerReference(best, answer, text) : undefined });
    for (const day of stage.dates) {
      spacing.set(day, Math.min(spacing.get(day) ?? 1, Math.abs(distance(day, date)) / span));
    }
    dates.add(best.date);
    lines.add(best.text);
    kinds.add(best.kind);
  }
  return chosen.sort((a,b) => a.date.localeCompare(b.date));
}

/** Return visits refer to two specific dates, not just the first and
 * last day of each chapter. Only print a pair if both days have a match. */
export function returnPassages(journey: LifeJourney, stage: LifeStage, id: string) {
  const change = stage.changes.find(item => item.kind === "return" && item.id === id);
  if (!change) return [];
  const pair = [change.before, change.after].flatMap(d => {
    const part = journey.stages.find(item => item.start <= d && item.end >= d);
    if (!part) return [];
    const rows = part.rows.filter(row => row.source.date === d);
    return stagePassages({ ...part, rows }, journey.library, id, 1);
  });
  return pair.length === 2 ? pair : [];
}
