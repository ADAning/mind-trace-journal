import { actorOther, factClause, laterSubject, namedEntities, namesIn, type LaterSubject } from "./later-language";
import type { MemoryGroup } from "./long-memory";
import type { Moment } from "./period-life";
import type { SeeingSource } from "./seeing-discoveries";

type Role = "起初" | "经过" | "转折" | "结果";
export type Step = Moment & { role: Role; inReport?: boolean };
export type Story = {
  title: string; topic: string; before: Step; point?: Step; after: Step; steps: Step[];
};
export type StoryOptions = {
  start: string; monthly: boolean; groups?: MemoryGroup[];
  allow?: (refs: SeeingSource[]) => boolean;
};
type Line = { date: string; text: string; moment: () => Moment };
type Event = Line & { role: Role; weight: number };
type Thread = { subject: LaterSubject; start: Line; middle: Event[] };

const origin = /打算|想要|想去|想做|准备|计划|纠结|考虑|还在等|担心|犹豫|还没|一直在等|在想|不确定|不知道|理不清|有点怕|卡在|开始|刚接手|着手|能不能|要不要|希望|申请了|报名了|想搬|想换|想学|想找/;
const obstacle = /卡在|卡住|被退回|被打回|没通过|失败了|出了问题|超出预算|超预算|遇到|没想到|意外|没谈拢|不合适|没法|顾虑|不够|不顺利|比.{0,12}(?:贵|便宜|多|少|远|近|长|短)|(?:贵|少|多|便宜|远|近)了[一二两三四五六七八九十百千\d]/;
const concrete = /看了|看过|跑了|问了|试了|试过|谈了|算了|算过|量了|聊了|商量|对比|比较了|拿到了|查了|约了|面试|复试|看房|试住|试跑|试用|试点|测试|报价|房租|租金|预算|原型|初稿|样品|反馈|重新|发现|原来/;
const pivot = /改成|改了主意|改为|换了方向|最后决定|决定(?:先|还是|暂时|暂缓|放弃|留|不|继续|推迟|换|搬)|不再考虑|暂时不(?:去|做|搬|换|考虑|继续|参加|申请|推进)|暂时留在|暂缓|搁置了|先不去|取消了|放弃了|推迟了|没(?:有)?通过|没考上|被拒绝|没能如愿|没去成/;
const newEpisode = /新一轮|重新开始|重新申请|重新报名|又开始考虑|第二次申请|另一个|另一次|同名的/;
const viewing = /(?:看|看过|看了|看完了?|跑了)(?:好几|[一二两三四五六七八九十几\d]+)(?:套|处|间)(?:出租)?房|看(?:了|过|完了?)?(?:一?下)?(?:出租房|房源|房子)|(?:中介|房东).{0,9}(?:带我看|租金|房租|报价)|(?:月租|租金|房租).{0,8}(?:涨|贵|便宜|元|块|千|万|预算|\d)/;
const unrelatedHousing = /别人家|朋友的房|同事的房|房东(?:自己|去|在|也|考虑)|房屋(?:装修|设计)|样板房|售楼|老家的房|别人的房|看房视频|看房攻略|房产新闻|分享.{0,4}房源|代看|房产中介工作/;
const secondary: [string, RegExp, RegExp, RegExp][] = [
  ["换城市", /换(?:一座|个|一个)?城市/, /换(?:一座|个|一个)?城市|留在(?:这里|原地|这座城市|本地|现在的城市)/, /已经换了城市|搬到了新的城市/],
  ["旅行", /这趟旅行|那趟旅行|旅行计划/, /这趟旅行|那趟旅行|旅行计划/, /结束了|回来了|成行了/],
  ["论文", /论文/, /论文|答辩/, /通过了答辩|答辩通过|见刊了|发表了|录用了/]
];

function subjectFor(key: string, entry, groups?: MemoryGroup[]) {
  if (!origin.test(key) || newEpisode.test(key) || actorOther(key)) return null;
  const subject = laterSubject(key, namedEntities(entry), groups);
  // A shared feeling or an activity alone is not a continuing event.
  if (subject) return /^(question:|activity:)/.test(subject.key) ? null : subject;
  for (const [title, start, later, finish] of secondary) if (start.test(key)) {
    return { key: title, title, matches: s => later.test(s), stage: s => finish.test(s) ? "结果" : null } as LaterSubject;
  }
  return null;
}

function classify(subject: LaterSubject, text: string): Pick<Event, "role" | "weight"> | null {
  if (/(?:没有|没|尚未|还未|不是|并非|并未|不曾|不想|谈不上|不能|不是说)(?:真的|正式|就此)?(?:决定|最后决定|改成|改为|暂缓|转向|搬家|放弃|取消|推迟)|还没想好|还没定下来|没决定|尚在考虑|(?:能否|是否|或许会|会不会)/.test(text)) return null;
  const housing = subject.key === "搬家";
  if (housing && unrelatedHousing.test(text)) return null;
  const visit = housing && viewing.test(text);
  if (!visit && !subject.matches(text)) return null;
  if (subject.key.startsWith("name:") && namesIn(text).some(n => !subject.matches(n) && /(?:项目|方案|申请|比赛|展览)$/.test(n))) return null;
  const stage = subject.stage(text);
  if (stage === "结果") return { role: "结果", weight: 8 };
  if (stage === "转折" || pivot.test(text)) return { role: "转折", weight: 7 };
  if (obstacle.test(text) || visit || stage === "进展" || concrete.test(text)) {
    return { role: "经过", weight: (obstacle.test(text) ? 5 : visit ? 4 : concrete.test(text) ? 3 : 1)
      + Number(/[\d一二两三四五六七八九十][天次周个套万千百元块倍%]|预算|验收|失败/.test(text)) };
  }
  return null;
}

const compact = (s: string) => s.normalize("NFKC").replace(/[\s\p{P}]/gu, "").toLowerCase();
export function overlaps(text: string, other: string) {
  const a = compact(text), b = compact(other);
  if (!a || !b) return false;
  if (a === b || (Math.min(a.length,b.length) >= 5 && (b.includes(a) || a.includes(b)))) return true;
  if (Math.min(a.length,b.length) < 10) return false;
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= a.length; i++) grams.add(a.slice(i, i + 3));
  return [...grams].filter(t => b.includes(t)).length >= Math.max(5, .55 * (Math.min(a.length, b.length) - 2));
}

function build(thread: Thread, last: Event, shown: string[], allow: StoryOptions["allow"]): Story | null {
  const { subject, start, middle } = thread;
  const covered = (item: Line) => shown.some(quote => overlaps(item.text, quote));
  // Keep both a concrete experience and a later change of course. A series
  // of similar progress updates should not fill all the space in between.
  const chosen: Event[] = [];
  const range = middle.filter(item => start.date < item.date && item.date < last.date && !covered(item) &&
    !overlaps(start.text, item.text) && !overlaps(last.text, item.text));
  for (const item of range.sort((a,b) => b.weight - a.weight || b.date.localeCompare(a.date))) {
    if (chosen.some(row => row.date === item.date || overlaps(row.text, item.text))) continue;
    if (chosen.some(row => row.role === item.role) && (item.role === "转折" || item.weight < 3)) continue;
    chosen.push(item);
    if (chosen.length === 2) break;
  }
  if ((covered(start) || covered(last)) && !chosen.length) return null;
  const before: Step = { ...start.moment(), role: "起初", inReport: covered(start) };
  const after: Step = { ...last.moment(), role: last.role, inReport: covered(last) };
  const points: Step[] = chosen.sort((a,b) => a.date.localeCompare(b.date)).map(e => ({ ...e.moment(), role: e.role }));
  const steps = [before, ...points, after];
  if (allow && !allow(steps.map(m => m.ref))) return null;
  return { before, point: points[0], after, steps, topic: subject.title,
    title: after.role === "转折" ? "事情有了转折" : "后来怎么样了" };
}

/** One pass over dated originals. Never extend a closed episode into the
 * next, and never match an unnamed price, a date or a tag on its own. */
export class PeriodStories {
  private open = new Map<string, Thread>();
  private completed = new Map<Thread, Event>();
  constructor(private options: StoryOptions) {}

  add(line: Line, key: string, entry, pending: boolean) {
    const fact = !pending && this.open.size && !newEpisode.test(key) ? factClause(key) : "";
    if (fact) {
      for (const [id, thread] of this.open) {
        if (thread.start.date >= line.date) continue;
        const step = classify(thread.subject, fact);
        if (!step) continue;
        const event = { ...line, ...step };
        if (event.role === "转折" || event.role === "结果") {
          if (event.date >= this.options.start) this.completed.set(thread, event);
          if (event.role === "结果" || /终止了|放弃了|取消了|决定不再|告一段落/.test(fact)) {
            this.open.delete(id);
            continue;
          }
        }
        thread.middle.push(event);
      }
    }
    // A plan can open the story. It can never be an experience or result.
    if (fact && (pivot.test(fact) || /交付了|通过了|拿到了|搬完了|结束了/.test(fact))) return;
    const subject = subjectFor(key, entry, this.options.groups);
    if (!subject || this.open.has(subject.key)) return;
    this.open.set(subject.key, { subject, start: line, middle: [] });
  }

  select(shown: string[]) {
    const stories = [...this.completed].map(([thread, end]) => build(thread, end, shown, this.options.allow)).filter(Boolean);
    const chosen: Story[] = [];
    for (const story of stories.sort((a,b) => b.steps.length - a.steps.length || b.after.date.localeCompare(a.after.date))) {
      if (chosen.some(s => s.topic === story.topic || s.steps.some(m => story.steps.some(t => overlaps(t.text, m.text))))) continue;
      chosen.push(story);
      if (chosen.length === (this.options.monthly ? 2 : 1)) break;
    }
    return chosen.sort((a,b) => a.after.date.localeCompare(b.after.date));
  }
}
