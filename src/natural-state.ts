import { answerReference } from "./answer-reference";
import { journalSentences, secondHand } from "./connection-language";
import { addLocalDays, comparisonPeriod, localDateString, parseLocalDate } from "./date-utils";
import type { SeeingSource } from "./seeing-discoveries";

export const stateDimensions = {
  mood: { name: "心情", icon: "heart" },
  energy: { name: "精力", icon: "sun" },
  stress: { name: "压力", icon: "leaf" }
};
export type Dimension = keyof typeof stateDimensions;
export type StateEntry = {
  date: string; filePath: string; sessionIndex?: number; answerTexts?: string[];
  events?: any[]; eventState?: string;
};
export type StateMark = {
  dimension: Dimension; label: string; when: string; date: string;
  words: string; activity: string; source: SeeingSource;
};
type Range = { start: string; end: string };

// The label must be supported by actual words. An activity alone (even
// overtime or little sleep) gives us no state, score, or cause.
const expressions: [Dimension, string, RegExp][] = [
  ["mood", "有成就感", /(?:有|感到|很|挺|特别|满满的|一点)成就感|很有收获/],
  ["mood", "开心", /开心(?!果)|很高兴|挺高兴|特别高兴|好高兴|真高兴|高兴极了|心情(?:特别|挺|很|真|还)?(?:好极了|不错|很好|挺好|真好|好)(?!像|点|了些)|很愉快|好快乐|很快乐|好幸福/],
  ["mood", "满足", /很满足|特别满足|好满足|挺满足|心满意足|很幸福|觉得幸福/],
  ["mood", "平静", /内心(?:很|挺|十分)?平静|心里(?:很|挺|十分)?(?:平静|踏实|安定)|心情(?:很|挺|十分)?平静|很安心|心安了/],
  ["mood", "感动", /很感动|有点感动|特别感动|被感动了|好感动/],
  ["mood", "不开心", /(?:不太|不怎么|没那么|不够|不)开心(?!果)|心情(?:有点|很|比较|特别|非常)?(?:不好|糟|差|不太好)/],
  ["mood", "低落", /(?:心情|情绪)(?:有点|很|比较|特别|非常)?低落|很沮丧|有点沮丧|挺失落|有点失落|很失落/],
  ["mood", "焦虑", /(?:有点|感到|特别|很|有些|开始|十分|挺|好|让我|我)焦虑/],
  ["mood", "放松", /(?:很|特别|一下子|终于|感到|让我|感觉|挺|比较|十分)放松|整个人都?放松下来/],
  ["mood", "难过", /(?:很|挺|特别|有点|真|好|依然|感到|觉得|让我|我|还是)难过|很伤心|心里很难受|有些难过/],
  ["mood", "烦闷", /(?:很|特别|真|我|心里|挺|有点|有些|好)(?:烦躁|烦闷|郁闷|烦)(?!琐|人|恼)|心烦意乱/],
  ["mood", "生气", /(?:很|特别|有点|好|真|我)生气|气坏了|很愤怒|气死我了/],
  ["energy", "精力充足", /精力(?:很|还|特别)?(?:旺盛|充沛|充足|很好|不错)|精神(?:饱满|很好|不错|十足)|(?:有|很有|还有|依然有|十分有)(?:精力|精神|干劲|劲头|力气)|浑身是劲|活力满满/],
  ["energy", "缓过来了", /(?:精力|精神|体力).{0,5}(?:恢复|好些|好了不少|好多了)|(?:终于|睡醒后|休息后|总算)缓过来了/],
  ["energy", "提不起劲", /(?:没|没什么|没有|没有什么|毫无|一点也没|没有多少)(?:精力|精神|力气|干劲|动力)|提不起(?:劲|精神)|没劲儿|精力不太?够/],
  ["energy", "疲惫", /(?:累得|累的(?:不想|直|动不|只想|没)|累到|累坏|累瘫|累死|累趴|好累|很累|太累|特别累|挺累|真累|有点累|非常累|累极了|累惨|累透|已经累了|我累了|累了一天|筋疲力尽|精疲力尽|疲惫|疲倦|精力耗尽|很疲劳|困得睁不开眼)/],
  ["energy", "不太累", /(?:并不|不怎么|没那么|不太|一点也不|一点都不|完全不|根本不|并没有很|感觉不|并没有觉得)累|(?:不觉得|没觉得)累/],
  ["stress", "压力大", /压力(?:又|有点|很|真的|太|特别|非常|比较|越来越|有些|挺|好|还挺|真)?(?:大|重|上来了|更大了|好大|很大|好重|不小)|(?:背着|顶着|感到|有)(?:很大|很重|不小|巨大的|很大的)压力|压得我喘不过气|压力山大|倍感压力/],
  ["stress", "有压力", /(?:感到|感觉到|有点|有些|觉得有|有了|有)(?:一点)?压力|压力让我/],
  ["stress", "压力缓了些", /压力.{0,4}(?:小了|轻了|减轻|放下|变小|少了|缓解|消了|没(?:有)?那么大)|松了(?:一大|一|口)口?气|如释重负|卸下了?重担/],
  ["stress", "没什么压力", /(?:没什么|毫无|没感到|没有|没多少|没)(?:太大|什么|多少|任何)?压力|压力(?:并不|不太|不)大/]
];
// Most diary sentences contain no named feeling. Do one inexpensive scan
// before doing any speaker, time, or activity segmentation.
const hasExpression = new RegExp(expressions.map(([, , pattern]) => pattern.source).join("|"));
const negative = /(?:不|没|无|没有|不太|不算|谈不上|算不上|并非|不是|并不|未必|不够|不再|没有觉得|没感到|没有感到|不觉得|一点也不|不怎么|没有那么|没那么)(?:真的|感觉|感到|很|太|特别|挺|那么|这么|觉得|是|会|再|有|什么|非常|怎么|点|有点){0,3}$/;
const timing = /清晨|凌晨|早晨|早上|上午|中午|午后|下午|傍晚|晚上|夜里|深夜|睡前|下班后|下班以后|回到家|回家后|一早|今早|今晚/;
const hypothetical = /[?？“”「」"『』]|如果|(?<![主需重])要是|假如|将来|明天|下周|以后会|但愿|希望|听说|据说|可能会|会不会|应该会|不想再|以为会|担心会|是不是|祝你|下次|想象|他人|别人都|据他|梦里|不一定|不见得|开不开心/;
const past = /昨天|昨晚|前天|以前|之前|那天|当初|小时候|上周|去年|上个月/;
const actor = /^(?:而|可是|可|但是|但|不过|至于|然后|只有|可惜)?(?:今天|刚才|刚刚|现在|最近|下班后|回到家|下午|晚上|早上|到了|后来|这次|午后|昨晚|今早|今晚|上午|中午)*/;
const person = /^(?:我(?:的)?(?=家人|朋友|同事|爱人|爸|妈|弟|妹|哥|姐|老婆|老公|孩子|女友|男友))?(?:小[\u3400-\u9fff]|老[\u3400-\u9fff]|妈|爸|母亲|父亲|朋友|同事|她|他|你|孩子|大家(?!一起)|对方|妹|姐|弟|哥|同桌|同学|家人|室友|对象|老板|女友|男友|爱人|领导|老师|经理|客户|项目经理|同伴|学生|女儿|儿子|患者|男朋友|女朋友)(?!们?和我)/u;
const activities: [string, RegExp][] = [
  ["散步", /散步|散了.{0,5}步|遛弯|走路回家/], ["跑步", /跑步|慢跑|跑了.{1,6}(?:公里|圈)|晨跑|夜跑/],
  ["打球", /打了?.{0,8}(?:篮球|乒乓球|羽毛球|网球|排球)|打球|打了.{0,8}球/], ["游泳", /游泳|游了.{1,6}米/],
  ["运动", /健身|运动|骑行|爬山|骑车|骑了.{1,8}公里/], ["和朋友见面", /(?:跟|和|约).{0,6}(?:朋友|老友).{0,9}(?:聊|饭|聚|见面)|朋友聚会/],
  ["家人", /和.{0,5}(?:妈妈|爸爸|父母|家人)|给.{0,5}(?:爸妈|妈妈|爸爸)打电话|全家一起/],
  ["加班", /加班|赶工|赶进度/], ["开会", /开(?:了|完)?会|会上|会议|评审会/], ["通勤", /通勤|挤地铁|堵车|赶公交/],
  ["项目交付", /(?:项目|产品).{0,12}(?:上线|交付|验收|发版|发布)/], ["写代码", /写代码|写程序|编程|调试程序/],
  ["读书", /读书|看书|看完了?.{1,4}本书/], ["画画", /画画|画了.{0,8}画|画完|素描/], ["做饭", /做饭|做菜|下厨|烘焙/],
  ["休息", /休息|午睡|睡了个午觉|睡了个好觉/], ["出差", /出差/], ["演讲", /上台|演讲|公开分享/]
];

function mentionedActivity(text: string, entry: StateEntry) {
  for (const [name, pattern] of activities) {
    const match = pattern.exec(text);
    if (match && !/(?:没|没有|不|取消|放弃|未|想|准备)(?:去|再|要|参加)?$/.test(text.slice(0, match.index))) return name;
  }
  for (const event of entry.events ?? []) {
    if (event.status === "planned" || event.status === "uncertain") continue;
    for (const { entity } of event.arguments ?? []) {
      const name = entity?.name;
      if (entity?.kind === "activity" && name?.length >= 2 && name.length <= 10 &&
          !/工作|生活|学习|日常|心情|压力|精力|情绪|其他/.test(name) && text.includes(name)) return name;
    }
  }
  return "";
}

function matchClause(text: string) {
  const result = new Map<Dimension, string>();
  for (const [key, label, pattern] of expressions) {
    if (result.has(key)) continue;
    const match = pattern.exec(text);
    if (!match || negative.test(text.slice(0, match.index))) continue;
    if (key === "stress" && label === "压力大" && /压力大(?:小|概|致)|压力大不大/.test(text)) continue;
    result.set(key, label);
  }
  return result;
}

export function stateMarks(entry: StateEntry): StateMark[] {
  const result: StateMark[] = [];
  if (entry.eventState === "invalid" || !Array.isArray(entry.answerTexts)) return result;
  const answers = entry.answerTexts.filter(s => typeof s === "string" && s.trim());
  const people = new Set<string>();
  for (const event of entry.events ?? []) {
    for (const entity of [...(event.elements ?? []), ...(event.arguments ?? []).map(a => a.entity)]) {
      if (entity?.kind === "person" && entity.name?.length >= 2 && !/^(我|自己|本人|叙述者)$/.test(entity.name)) people.add(entity.name);
    }
  }
  for (const answer of new Set(answers)) {
    if (answers.indexOf(answer) !== answers.lastIndexOf(answer)) continue;
    for (const words of journalSentences(answer)) {
      if (!words || words.length > 200 || !hasExpression.test(words) || hypothetical.test(words)) continue;
      if (/(?:说|问|告诉我|转述|提到|回复|发来消息)[：:]/.test(words)) continue;
      let when = "", activity = "", foreign = false, historical = false;
      let source: SeeingSource;
      const seen = new Set<string>();
      for (const clause of words.split(/[，,、：:]/)) {
        const text = clause.trim();
        if (!text) continue;
        const plain = text.replace(actor, "");
        const other = person.test(plain) || secondHand(text) || [...people].some(name => plain.startsWith(name)) ||
          /(?:觉得|发现|看见|看着|看到|看|说|问|听到|告诉我|让|担心)(?:小[一-龥]|他|她|同事|朋友|妈妈|爸爸|大家)|转述|别人说/.test(text);
        if (other) foreign = true;
        else if (/^我(?!们)/.test(plain)) foreign = false;
        if (past.test(text)) historical = true;
        else if (/今天|现在|刚才|此刻/.test(text)) historical = false;
        if (foreign || historical) { when = ""; activity = ""; continue; }
        const time = timing.exec(text)?.[0];
        if (time && time !== when) { when = time; activity = ""; }
        activity = mentionedActivity(text, entry) || activity;
        for (const [dimension, label] of matchClause(text)) {
          const signal = [dimension, label, when, activity].join("/");
          if (seen.has(signal)) continue;
          seen.add(signal);
          source ??= answerReference(entry, answer, words);
          result.push({ dimension, label, when, date: entry.date, words, activity, source });
        }
      }
    }
  }
  return result;
}

export function marksIn(entries: StateEntry[], range: Range) {
  return entries.filter(e => e.date >= range.start && e.date <= range.end && parseLocalDate(e.date) && e.eventState !== "invalid")
    .flatMap(entry => stateMarks(entry).reverse()).sort((a,b) => b.date.localeCompare(a.date));
}

export const countDates = (marks: {date:string}[]) => new Set(marks.map(row => row.date)).size;

export function groupMarks(marks: StateMark[]) {
  const labels = new Map<string, StateMark[]>();
  for (const mark of marks) {
    if (!labels.has(mark.label)) labels.set(mark.label, []);
    labels.get(mark.label).push(mark);
  }
  return [...labels].map(([label, records]) => ({ label, dates: countDates(records), records }))
    .sort((a,b) => b.dates - a.dates || b.records[0].date.localeCompare(a.records[0].date));
}

// Use exactly the chosen date bounds, and compare only identical kinds of
// observations. The denominator is recorded days, never unrecorded days.
export function statePeriod(entries: StateEntry[], period: Range, range: string) {
  let previous: Range | undefined;
  const start = parseLocalDate(period.start), end = parseLocalDate(period.end);
  if (start && end && (range === "month" || /^\d{4}-\d{2}$/.test(range))) {
    const full = addLocalDays(end, 1).getDate() === 1;
    previous = comparisonPeriod({ type: "monthly", ...period, status: full ? "complete" : "partial" });
  } else if (start && end && ["7","30","90"].includes(range)) {
    previous = { start: localDateString(addLocalDays(start, -Number(range))), end: localDateString(addLocalDays(start, -1)) };
  }
  const current = marksIn(entries, period);
  const previousMarks = previous ? marksIn(entries, previous) : [];
  const days = (range: Range) => countDates(entries.filter(e => e.date >= range.start && e.date <= range.end && parseLocalDate(e.date) && e.eventState !== "invalid"));
  const contexts = new Map<string, StateMark[]>();
  for (const mark of current) if (mark.activity) {
    if (!contexts.has(mark.activity)) contexts.set(mark.activity, []);
    contexts.get(mark.activity).push(mark);
  }
  const activities = [...contexts].map(([name, records]) => ({ name, days: countDates(records), records, labels: groupMarks(records) }))
    .filter(item => item.days >= 2).sort((a,b) => b.days - a.days || b.labels.length - a.labels.length);
  return { current, previous, previousMarks, days: days(period), priorDays: previous ? days(previous) : 0, activities };
}
