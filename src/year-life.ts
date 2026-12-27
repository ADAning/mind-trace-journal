import { factClause, namedStage } from "./later-language";
import { pendingQuotes } from "./local-diary";
import type { LongMemory } from "./long-memory";
import { nameFor, type StageName } from "./life-map/stage-names";
import type { HistorySource } from "./life-map/model";
import { stageLibrary } from "./life-map/stage-library";
import { returnPassages, stagePassages, type StagePassage } from "./life-map/stage-passages";
import { distance, lifeJourney, type LifeStage } from "./life-map/stages";
import type { ReviewPeriod } from "./review-periods";

type Illustration = { item: StagePassage; label: string; previous?: StagePassage };
export type YearStage = {
  start: string; end: string; title: string; days: number; anchor: string;
  note: string; lines: Illustration[];
};
type Options = {
  memory?: LongMemory; names?: StageName[];
  allow?: (a: StagePassage, b: StagePassage) => boolean;
};

function finished(text: string) {
  const fact = factClause(text);
  if (!fact || /没能|还没|没有|未能|没过|暂缓|只完成|尚未|刚开始|还在|打算|目标|一半|不了|就好了|才行/.test(fact)) return false;
  return namedStage("", fact) === "结果" ||
    /(?:终于|已经|正式|顺利|总算)(?:毕业|搬进|搬完|辞职|离职|退租|考上)|毕业了|退租了|搬进了新家|搬完了家|画上了句号|落下了帷幕|结束了.{0,8}(?:旅程|旅行|实习|学业|课程|训练)/.test(fact);
}

function changeNote(stage: LifeStage, name: (id: string) => string) {
  if (stage.reason === "gap") return "隔了一段时间，又留下了记录。";
  if (stage.reason === "start") return "";
  const increase = stage.changes.find(c => c.kind === "first" || c.kind === "more");
  const less = stage.changes.find(c => c.kind === "less");
  const parts: string[] = [];
  if (increase) parts.push((increase.kind === "first" ? "这一年第一次写到" : "更常写到") + "「" + name(increase.id) + "」");
  // Absence of a mention cannot establish that something ended.
  if (less) parts.push((increase ? "也" : "") + "比之前少提「" + name(less.id) + "」");
  return parts.length ? parts.join("，") + "。" : "";
}

/** As in the map, changes are measured by writing days. Build the library
 * inside the selected year: future names, tags and events must not affect an
 * older year's boundaries or supply the first half of a return visit. */
export function yearStages(source: HistorySource, period: Pick<ReviewPeriod, "start" | "through">, options: Options = {}): YearStage[] {
  const entries = source.entries.filter(e => e.date >= period.start && e.date <= period.through);
  const library = stageLibrary({ entries, eventRecords: source.eventRecords }, options.memory, period.through);
  if (library.dates.length < 6 || distance(library.dates[0], library.dates.at(-1)) < 14) return [];
  const journey = lifeJourney(library);
  const excluded = pendingQuotes(source.eventRecords ?? []);
  const name = (id: string) => library.subjects.get(id).name;
  const seen = new Set<string>();
  const parts: YearStage[] = [];
  let hasStory = false;
  for (const stage of journey.stages) {
    const renamed = nameFor(stage, options.names ?? [])?.title;
    const lines: Illustration[] = [];
    const add = (item: StagePassage, label: string, previous?: StagePassage) => {
      if (!item || lines.length === 2 || seen.has(item.text) || lines.some(line => line.item.date === item.date)) return false;
      if (previous && options.allow && !options.allow(previous, item)) return false;
      if (options.allow && lines.some(line => !options.allow(line.item, item))) return false;
      seen.add(item.text);
      lines.push({ item, label, previous });
      return true;
    };
    const subjects = stage.topics.filter(id => stage.mentions.get(id).length >= 2 && stage.title.includes(name(id)));
    const focus = subjects[0] ?? stage.topics.find(id => stage.mentions.get(id).length >= 2);
    let returnNote = "";
    for (const change of stage.changes) {
      if (change.kind !== "return" || subjects.length && !subjects.includes(change.id)) continue;
      const [before, after] = returnPassages(journey, stage, change.id);
      if (before && after && add(after, "又写到", before)) {
        returnNote = "隔了 " + distance(before.date, after.date) + " 天，日记里又出现了「" + name(change.id) + "」。";
        break;
      }
    }
    const milestone = (id: string, end: boolean) => stagePassages(stage, library, id, 1,
      (item, row) => !item.bodyExcerpt && !item.highlight && !seen.has(item.text) && !excluded(row).has(item.text) &&
        (end ? finished(item.text) : item.kind === "开始" && !!factClause(item.text)))[0];
    // A striking line from a different topic should never be the only
    // illustration of a stage. Look inside the chapter's own subjects first.
    if (focus) {
      const last = milestone(focus, true);
      const first = milestone(focus, false);
      add(last, "告一段落");
      if (!last || first?.date < last.date) add(first, "开始");
    }
    const note = returnNote || changeNote(stage, name);
    const changed = !!renamed || stage.reason === "shift" || !!lines.length;
    // The map adds calendar stops in a long, steady stretch for navigation.
    // Do not present those alone as a new focus in an annual narrative.
    const previous = parts.at(-1);
    if (previous && stage.reason === "calendar" && !changed && !note) {
      previous.end = stage.end;
      previous.days += stage.dates.length;
      continue;
    }
    if (!lines.length) {
      const candidates = focus ? stagePassages(stage, library, focus, 2) : [];
      const candidate = candidates.find(item => !seen.has(item.text)) ??
        stagePassages(stage, library, "", 3).find(item => !seen.has(item.text));
      if (candidate) add(candidate, candidate.highlight ? "我的划线" : candidate.bodyExcerpt ? "日记正文" : "");
    }
    if (lines.length < 2 && focus && !lines.some(line => line.label === "告一段落")) {
      const choice = stagePassages(stage, library, focus, 1, (item, row) =>
        !excluded(row).has(item.text) && (item.kind === "决定" || item.kind === "转折" || /决定暂缓/.test(item.text)) &&
        !item.bodyExcerpt && !item.highlight && !!factClause(item.text) && !/没(?:有)?决定|尚未决定/.test(item.text))[0];
      if (choice) add(choice, choice.kind === "转折" ? "转折" : "决定");
    }
    if (lines.length < 2 && subjects[1]) {
      add(milestone(subjects[1], true), "告一段落");
      if (lines.length < 2) add(milestone(subjects[1], false), "开始");
    }
    if (!lines.length && !renamed) continue;
    if (changed || stage.reason === "calendar" && note) hasStory = true;
    lines.sort((a,b) => a.item.date.localeCompare(b.item.date));
    parts.push({ start: stage.start, end: stage.end, days: stage.dates.length, anchor: stage.dates[Math.floor(stage.dates.length / 2)],
      title: renamed || stage.title, lines, note });
  }
  return hasStory ? parts : [];
}
