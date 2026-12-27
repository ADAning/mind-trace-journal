import { periodWeekStart } from "../date-utils";
import type { MapEntry } from "./model";
import type { StageLibrary } from "./stage-library";

export type StageChange = {
  id: string;
  kind: "first" | "return" | "more" | "less";
  from: number;
  to: number;
  before?: string;
  after?: string;
};
export interface LifeStage {
  start: string;
  end: string;
  dates: string[];
  rows: MapEntry[];
  reason: "start" | "shift" | "gap" | "calendar";
  title: string;
  mentions: Map<string, string[]>;
  topics: string[];
  changes: StageChange[];
}
export interface LifeJourney {
  library: StageLibrary;
  stages: LifeStage[];
  mentions: Map<string, string[]>;
}

type Day = { date: string; ordinal: number; week: string; rows: MapEntry[]; ids: Set<string> };
type Cut = { at: number; reason: LifeStage["reason"] };
type Frequency = { count: number; first: number; last: number };
const general = /^(?:工作|生活|日常|日常生活|情绪|心情|身体|健康|思考|感受|记录|日记|上班|事情|个人|活动|今天的事|日常记录|人际|人际关系|公司|项目|普通|朋友|家人|聊天|讨论|交流|家庭|生活记录|状态|未分类|工作相关|学习|生活琐事|无主题|随手记)$/u;
const ordinal = (date: string) => Date.parse(date) / 86400000;
export const distance = (a: string, b: string) => ordinal(b) - ordinal(a);

function collectDays(rows: MapEntry[]) {
  const days: Day[] = [];
  for (const row of rows) {
    const date = row.source.date;
    if (days.at(-1)?.date !== date) days.push({ date, ordinal: ordinal(date), week: periodWeekStart(date), rows: [], ids: new Set() });
    const day = days.at(-1);
    day.rows.push(row);
    for (const id of row.ids) day.ids.add(id);
  }
  return days;
}
function mentionsIn(days: Day[]) {
  const result = new Map<string, string[]>();
  for (const day of days) {
    for (const id of day.ids) {
      if (!result.has(id)) result.set(id, []);
      result.get(id).push(day.date);
    }
  }
  return result;
}

// Compare proportions of *recorded days*. A busy writing day and a short
// quick entry each get one vote, regardless of the number of sessions.
function frequencies(days: Day[], useful: Set<string>) {
  const result = new Map<string, Frequency>();
  for (const day of days) for (const id of day.ids) {
    if (!useful.has(id)) continue;
    const hit = result.get(id);
    if (hit) { hit.last = day.ordinal; hit.count++; }
    else result.set(id, { count: 1, first: day.ordinal, last: day.ordinal });
  }
  return result;
}
function strongest(a: Map<string, Frequency>, n: number, b: Map<string, Frequency>, m: number) {
  let best = 0;
  for (const [id, hit] of a) {
    if (hit.count < 3 || hit.last - hit.first < 7) continue;
    const diff = hit.count / n - (b.get(id)?.count ?? 0) / m;
    best = Math.max(best, diff);
  }
  return best;
}

/** Look for sustained local changes on both sides of a real recording day.
 * Keep the strongest boundary within four weeks. Missing weeks never count
 * as negative evidence, and a global break resets comparisons. */
function turningDays(days: Day[], from: number, until: number, useful: Set<string>): Cut[] {
  if (until - from < 6 || !useful.size) return [];
  const weight = (at: number, left: number, right: number) => {
    const when = days[at].ordinal;
    let start = at, end = at;
    while (start > left && when - days[start - 1].ordinal <= 42) start--;
    while (end < right && days[end].ordinal - when < 42) end++;
    const n = at - start, m = end - at;
    if (n < 3 || m < 3 || days[start].week === days[at - 1].week || days[at].week === days[end - 1].week) return 0;
    if (days[at - 1].ordinal - days[start].ordinal < 7 || days[end - 1].ordinal - when < 7) return 0;
    const past = frequencies(days.slice(start, at), useful);
    const next = frequencies(days.slice(at, end), useful);
    const gain = strongest(next, m, past, n);
    const loss = strongest(past, n, next, m);
    const density = Math.min(1, Math.max(0, (Math.min(n, m) - 10) / 26));
    if (Math.max(gain, loss) < .55 - density * .20 &&
        (Math.min(gain, loss) < .22 - density * .06 || gain + loss < .61 - density * .16)) return 0;
    // Prefer a boundary where a different subject is actually mentioned.
    return gain + loss + Math.min(n, m, 7) * .007 + Number([...days[at].ids].some(id =>
      useful.has(id) && !past.has(id) && next.get(id)?.count >= 3)) * .06;
  };
  const possible: { at: number; strength: number }[] = [];
  for (let at = from + 3; at <= until - 3; at++) {
    const strength = weight(at, from, until);
    if (strength) possible.push({ at, strength });
  }
  const selected: number[] = [];
  for (const { at } of possible.sort((a,b) => b.strength - a.strength || a.at - b.at)) {
    if (selected.some(i => Math.abs(days[i].ordinal - days[at].ordinal) < 28 || Math.abs(i - at) < 3)) continue;
    // Don't let a strong shift supply the evidence for two neighbouring cuts.
    const right = selected.findIndex(i => i > at);
    const insert = right < 0 ? selected.length : right;
    if (weight(at, selected[insert - 1] ?? from, selected[insert] ?? until)) selected.splice(insert, 0, at);
  }
  return selected.filter((at, i) => weight(at, selected[i - 1] ?? from, selected[i + 1] ?? until))
    .map(at => ({ at, reason: "shift" }));
}

function boundaries(days: Day[], useful: Set<string>) {
  const cuts: Cut[] = [];
  let start = 0;
  for (let i = 1; i <= days.length; i++) {
    if (i < days.length && days[i].ordinal - days[i - 1].ordinal < 45) continue;
    cuts.push({ at: start, reason: start ? "gap" : "start" }, ...turningDays(days, start, i, useful));
    start = i;
  }
  // Give long, quiet stretches some reading stops without suggesting
  // a change in someone's life. Label these explicitly as calendar cuts.
  return cuts.flatMap((cut, i): Cut[] => {
    const end = cuts[i + 1]?.at ?? days.length;
    const stops = [cut];
    let anchor = cut.at;
    for (let j = anchor + 1; j < end; j++) {
      if (days[end - 1].ordinal - days[anchor].ordinal < 165) break;
      const month = Number(days[j].date.slice(5,7));
      if ((month % 3) || days[j].date.slice(0,7) === days[j - 1].date.slice(0,7)) continue;
      if (days[j].ordinal - days[anchor].ordinal >= 66 && days[end - 1].ordinal - days[j].ordinal >= 35) {
        stops.push({ at: j, reason: "calendar" });
        anchor = j;
      }
    }
    return stops;
  });
}

function subjectsFor(stage: LifeStage, journey: LifeJourney) {
  const { library, mentions } = journey;
  const weight = (id: string) => {
    const count = stage.mentions.get(id).length;
    const subject = library.subjects.get(id);
    const elsewhere = (mentions.get(id).length - count) / Math.max(1, library.dates.length - stage.dates.length);
    const specific = library.projects.has(id) ? 1.16 : subject.kind === "person" ? 1.12 : 1;
    return count * specific * (general.test(subject.name) ? .35 : 1) * (1 - .65 * elsewhere);
  };
  return [...stage.mentions.keys()].sort((a,b) => weight(b) - weight(a)
    || stage.mentions.get(b).length - stage.mentions.get(a).length
    || a.localeCompare(b, "zh-CN"));
}

export function season(date: string) {
  return ["冬", "春", "夏", "秋", "冬"][Math.floor(Number(date.slice(5,7)) / 3)];
}
function titleFor(stage: LifeStage, library: StageLibrary) {
  const names: string[] = [];
  const namedProject = stage.topics.some(id => stage.mentions.get(id).length >= 2 &&
    /^(?!个人项目$).{2,14}项目$/.test(library.subjects.get(id).name));
  for (const id of stage.topics) {
    const name = library.subjects.get(id).name;
    if (namedProject && name === "个人项目") continue;
    if (stage.mentions.get(id).length < 2 || name.length > 16 || general.test(name)) continue;
    if (names.some(n => n.includes(name) || name.includes(n))) continue;
    if (names.length && (names[0].length + name.length > 17 || stage.mentions.get(id).length < .17 * stage.dates.length)) continue;
    names.push(name);
    if (names.length === 2) break;
  }
  if (names.length) return names.join("与");
  if (stage.rows.length === 1 && stage.rows[0].source.journalTitle?.trim()) return stage.rows[0].source.journalTitle.trim();
  const month = Number(stage.start.slice(5, 7));
  const year = stage.start.slice(0,4) + " 年 ";
  if (stage.start.slice(0,7) === stage.end.slice(0,7)) return year + month + " 月的日记";
  if (season(stage.start) === season(stage.end) && stage.start.slice(0,4) === stage.end.slice(0,4)) {
    return year + season(stage.start) + "天的日记";
  }
  const nextYear = stage.start.slice(0,4) === stage.end.slice(0,4) ? "" : stage.end.slice(0,4) + " 年 ";
  return year + month + " 月到 " + nextYear + Number(stage.end.slice(5,7)) + " 月";
}

function changesFor(stage: LifeStage, previous: LifeStage | undefined, last: Map<string, string>, indices: Map<string, number>, journey: LifeJourney) {
  const { library } = journey;
  const found: (StageChange & { weight: number })[] = [];
  const comparable = previous && stage.reason !== "gap" && stage.dates.length >= 3 && previous.dates.length >= 3;
  for (const id of new Set([...stage.topics, ...(comparable ? previous.topics : [])])) {
    const dates = stage.mentions.get(id) ?? [];
    const prior = previous?.mentions.get(id) ?? [];
    const from = prior.length, to = dates.length;
    const earlier = last.get(id);
    if (to) last.set(id, dates.at(-1));
    if (general.test(library.subjects.get(id).name)) continue;
    let before = earlier;
    const after = dates.find(date => {
      if (before && distance(before, date) >= 45 && indices.get(date) - indices.get(before) >= 4) return true;
      before = date;
      return false;
    });
    if (after) {
      found.push({ id, kind: "return", from, to, before, after, weight: 3 + Math.min(1, distance(before, after) / 180) });
      continue;
    }
    if (!comparable) continue;
    const diff = to / stage.dates.length - from / previous.dates.length;
    if (journey.mentions.get(id)[0] === dates[0] && to >= 2 && diff >= .12) {
      found.push({ id, kind: "first", from, to, after: dates[0], weight: 2 + diff });
    } else if (Math.abs(diff) >= .2 && (diff > 0 ? to : from) >= 3) {
      found.push({ id, kind: diff > 0 ? "more" : "less", from, to, before: prior.at(-1), after: dates[0], weight: Math.abs(diff) });
    }
  }
  return found.sort((a,b) => b.weight - a.weight || a.id.localeCompare(b.id, "zh-CN"));
}

export function lifeJourney(library: StageLibrary): LifeJourney {
  const days = collectDays(library.rows);
  const journey: LifeJourney = { library, mentions: mentionsIn(days), stages: [] };
  const useful = new Set([...journey.mentions].filter(([id, dates]) =>
    dates.length >= 3 && !general.test(library.subjects.get(id).name)).map(([id]) => id));
  const cuts = boundaries(days, useful);
  const last = new Map<string, string>();
  const indices = new Map(library.dates.map((date, i) => [date, i]));
  for (const [i, cut] of cuts.entries()) {
    const part = days.slice(cut.at, cuts[i + 1]?.at);
    const stage: LifeStage = {
      start: part[0].date, end: part.at(-1).date,
      dates: part.map(day => day.date), rows: part.flatMap(day => day.rows),
      reason: cut.reason, mentions: mentionsIn(part), topics: [], changes: [], title: ""
    };
    if (cut.reason === "gap") last.clear();
    stage.topics = subjectsFor(stage, journey);
    stage.title = titleFor(stage, library);
    stage.changes = changesFor(stage, journey.stages.at(-1), last, indices, journey);
    journey.stages.push(stage);
  }
  return journey;
}
