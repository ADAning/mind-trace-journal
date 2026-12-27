import { answerReference } from "./answer-reference";
import { journalSentences } from "./connection-language";
import { addLocalDays, localDateString, parseLocalDate, periodWeekStart } from "./date-utils";
import { withSubject } from "./later-language";
import { pendingQuotes } from "./local-diary";
import { overlaps, PeriodStories, type Story, type StoryOptions } from "./period-story";
import { highlightText } from "./journal-reading";
import type { Highlight } from "./reading-highlights";
import type { SeeingSource } from "./seeing-discoveries";

export type Moment = {
  date: string; filePath: string; sessionIndex: number; text: string;
  highlight?: Highlight; ref?: SeeingSource; bodyExcerpt?: boolean;
};
type Candidate = Moment & { priority: number; kind: string; cue?: string };
type Bounds = StoryOptions & { end: string; stories?: boolean; cover?: string[]; records?: any[] };
export type PeriodLife = { stories: Story[]; supplements?: Story[]; kept: Moment[]; ordinary: Moment[] };
export const storiesIn = (life: PeriodLife) => [...life.stories, ...life.supplements ?? []];
const sceneTypes: [string, RegExp][] = [
  ["重逢", /重逢|久别|(?:好久|很久|多年)(?:没见|不见)|难得聚|意外碰见|偶遇|久违/],
  ["长谈", /长谈|聊到(?:深夜|凌晨|半夜|天亮)|聊了.{0,6}(?:小时|一夜|整晚)|彻夜|说了很多心里话/],
  ["相伴", /(?:陪|和|跟|带着?)(?:了|着)?(?:爸妈|爸爸|妈妈|家人|奶奶|姥姥|外婆|爷爷|外公|孩子|女儿|儿子|女友|男友|爱人|老朋友|朋友|同学|小[\u3400-\u9fff]).{0,14}(?:吃|喝|逛|坐|走|散步|聊天|聊了|待了|玩|看|听|打球|骑|做饭|包饺子)|(?:一起|并肩).{0,4}(?:走回|散步|逛|看星|做饭|骑车|看电影|看日落|晒太阳)/],
  ["惊喜", /(?:意外|没想到|居然|碰巧|偶然).{0,8}(?:看到|遇到|发现|捡到|收到|碰上|撞见)|小惊喜|第一次见到|偷偷.{0,6}(?:送|留下|放了)|收到.{0,8}(?:花|礼物|明信片|来信|贺卡)|双彩虹|流星雨/],
  ["家里", /家(?:里|人|里的)|妈妈|爸爸|外婆|爷爷|奶奶|姥姥|父母|小院|全家|爸妈/],
  ["路上", /夕阳|晚霞|日落|日出|天边|月亮|星星|云彩|落日|微风|风吹|下雪|飘雪|初雪|雪花|树影|雨后|雨声|彩虹|阳光|路灯|河边|海边|街角|花开|开花|桂花|花店|向日葵|春风|落叶/],
  ["一餐", /早餐|早饭|午饭|晚饭|晚餐|一起吃|下厨|煮了|做了饭|吃了|烤了|做菜|包饺子|小面馆|咖啡|奶茶|一杯茶|火锅|宵夜|夜宵/],
  ["闲暇", /发呆|闲逛|闲坐|逛书店|慢慢走|晒了.{0,5}太阳|看了.{0,6}(?:电影|书)|弹了.{0,5}琴|拼图|织了|陶艺|拼了|睡了.{0,6}觉|晒太阳|睡到自然醒|看书|读完|看完|散步|走了走|遛弯|听歌|听了|追剧|电影|打了.{0,7}球|逛了|骑车|骑行|画了|钓鱼|插花|拍了|坐在|什么都没做|无所事事|打游戏|玩了.{0,6}游戏/],
  ["小事", /猫|小狗|小鸟|遛狗|毛孩子|拥抱|抱了|亲了|牵(?:着手|手)|陪我|给我带|收到.{0,8}(?:花|礼物|明信片)|笑了|笑得|笑出声|生日|纪念日|绕路|买了.{0,6}(?:枝|束|本|盒)/]
];
const hypothetical = /[？?]|如果|要是|假如|明天|以后要|改天|希望能|下周|下个月|准备去|计划去|想去|打算|可能会|要不要|还没决定|没去成/;
const noise = /会议纪要|周报|报销|考核|工时|待办|项目进度|心情\s*\d|精力\s*\d|压力\s*\d|[!！]\[|https?:\/\/|^#+|^[-*] /;
const office = /明确|观点|总结|需求|部门|提交|加薪|甲方|汇报|上司|客户|辞职|面试|不得不|上班打卡|评审|开会|会议|同事|项目|方案|工作|加班|赶稿|办公室|改代码|发版|合同|投标|业务|任务|上线|预算/;
const relayed = /听说|据说|听朋友|刷到|短视频|朋友圈里|梦见|可能会|也许|假设|要是|本来想|没有去|没能去|取消了|希望|正准备|准备明|计划|还没来得及|没能一起/;
const weight: Record<string, number> = { "重逢": 5, "长谈": 4, "相伴": 5, "惊喜": 5, "家里": 3, "路上": 3, "闲暇": 3 };

function scene(text: string) {
  if (text.length > 110 || hypothetical.test(text) || relayed.test(text)) return null;
  if (/看(?:了|过)?(?:[一二两三四五六七八九十几\d]+套)?房|房租|租金|看(?:了|过)?(?:一?下)?房源|看过合同|看了.{0,6}方案/.test(text)) return null;
  for (const [kind, pattern] of sceneTypes) {
    const cue = pattern.exec(text)?.[0];
    if (!cue) continue;
    if (kind === "家里" && !/打电话|来电|电话|一起|说|做了|花|照片|回家|吃|聊|笑|小院|买了|晚饭|带了|回去|抱|牵/.test(text)) continue;
    const special = kind === "重逢" || kind === "长谈";
    if (office.test(text) && !(kind === "相伴" || /(?:下班|加班|开会)(?:后|结束后|回来|回家)/.test(text) ||
      special && /朋友|同学|家人|爸妈|心里话/.test(text))) return null;
    const priority = (weight[kind] ?? 2) + Number(/第一次|难得|悄悄|久违|特意|出乎意料|意外|居然|没想到|好久|竟然|终于|惊喜/.test(text))
      - 2 * Number(/照例|像往常|和平时一样|每天都|又是一样/.test(text));
    return { kind, cue, priority, special };
  }
  return null;
}

export function reportText(report) {
  const fields = [report?.headline, report?.summary];
  for (const row of [...(report?.sideNotes ?? []), ...(report?.moments ?? []), ...(report?.arc ?? []), ...(report?.chapters ?? [])]) {
    fields.push(row.text, row.quote, row.synopsis, row.observation, row.callback?.text);
    for (const event of row.eventSequence ?? []) fields.push(event.text, event.quote);
  }
  return fields.filter(field => typeof field === "string" && field);
}

/** Local, dated reading material. A report cannot fabricate a quote, and a
 * favorite line never gets sent to a provider as an extra prompt. */
export function periodLife(entries: any[], bounds: Bounds, report?: any, visible: string[] = []): PeriodLife {
  const result: PeriodLife = { stories: [], kept: [], ordinary: [] };
  const first = parseLocalDate(bounds.start);
  if (!first || !parseLocalDate(bounds.end) || bounds.start > bounds.end) return result;
  const since = localDateString(addLocalDays(first, bounds.monthly ? -120 : -56));
  const shown = [...reportText(report), ...visible].filter(Boolean);
  const candidates: Candidate[] = [];
  const featured: Candidate[] = [];
  const stories = bounds.stories === false ? null : new PeriodStories(bounds);
  const excluded = pendingQuotes(bounds.records ?? []);
  const mentions = new Map<string, Set<string>>();
  const dates = entries.filter(e => e.filePath && e.eventState !== "invalid" && e.date >= since && e.date <= bounds.end && parseLocalDate(e.date))
    .sort((a,b) => a.date.localeCompare(b.date));
  for (const entry of dates) {
    const { date, filePath, sessionIndex = 0 } = entry;
    const current = date >= bounds.start;
    if (current && entry.keptLines?.length) {
      const body = highlightText({ diary: entry.diary ?? "", ratings: { mood: entry.mood, energy: entry.energy, stress: entry.stress } });
      for (const line of entry.keptLines) {
        if (line.pending || !Number.isInteger(line.start) || line.start < 0 || !line.text?.trim() || body.slice(line.start,line.start+line.text.length) !== line.text) continue;
        featured.push({ date, filePath, sessionIndex, text: line.text, highlight: line, priority: 7, kind: "划线" });
      }
    }
    if (entry.transcriptError) continue;
    const originals: string[] = (entry.answerTexts ?? []).filter(t => typeof t === "string" && t.trim());
    const pending = excluded(entry);
    for (const answer of new Set(originals)) {
      if (originals.indexOf(answer) !== originals.lastIndexOf(answer)) continue;
      let previous = "";
      for (const text of journalSentences(answer)) {
        const context = previous && answer.includes(previous + text) ? previous : "";
        previous = "";
        if (text.length < 4 || text.length > 168 || noise.test(text)) continue;
        if (answer.indexOf(text) !== answer.lastIndexOf(text) || originals.some(a => a !== answer && a.includes(text))) continue;
        const moment = () => ({ date, filePath, sessionIndex, text, ref: answerReference(entry, answer, text) });
        stories?.add({ date, text, moment }, withSubject(text, context), entry, pending.has(text));
        if (pending.has(text)) continue;
        previous = text;
        if (!current) continue;
        const match = scene(text);
        if (!match) continue;
        const { special, ...detail } = match;
        if (!mentions.has(match.cue)) mentions.set(match.cue, new Set());
        mentions.get(match.cue).add(date);
        (special ? featured : candidates).push({ ...moment(), ...detail });
      }
    }
  }
  const arcs = stories?.select(shown) ?? [];
  for (const arc of arcs) {
    if (arc.before.inReport || arc.after.inReport) (result.supplements ??= []).push(arc);
    else result.stories.push(arc);
  }
  const picked: Moment[] = arcs.flatMap(s => s.steps);
  const choose = (pool: Candidate[], bucket: Moment[], count: number) => {
    const weeks = new Set<string>();
    const kinds = new Set<string>();
    // The cover can switch to the day's title for a highlighted line or a
    // story. An ordinary excerpt already in the cover needs no second spot.
    const available = pool.filter(row => !shown.some(s => overlaps(row.text, s)) &&
      (row.highlight || !(bounds.cover ?? []).some(s => overlaps(row.text, s))));
    while (bucket.length < count) {
      const days = new Set(picked.map(row => row.date));
      const rank = (m: Candidate) => m.priority - Math.min(4, Math.log2(mentions.get(m.cue)?.size || 1)) - (days.has(m.date) && !m.highlight ? 2 : 0) +
        (bounds.monthly && !weeks.has(periodWeekStart(m.date)) ? 1.5 : 0) + (kinds.has(m.kind) ? 0 : 1);
      const next = available.filter(row => !bucket.some(m => m.date === row.date) &&
        !picked.some(item => overlaps(row.text, item.text))).sort((a,b) => rank(b) - rank(a) || a.date.localeCompare(b.date))[0];
      if (!next) break;
      bucket.push(next);
      picked.push(next);
      kinds.add(next.kind);
      weeks.add(periodWeekStart(next.date));
    }
    bucket.sort((a,b) => a.date.localeCompare(b.date));
  };
  choose(featured, result.kept, bounds.monthly ? 2 : 1);
  choose(candidates, result.ordinary, bounds.monthly ? 3 : 2);
  return result;
}
