import { addLocalDays, localDateString, parseLocalDate, startOfLocalWeek } from "./date-utils";
import { actionCue, axes, journalSentences, secondHand } from "./connection-language";
import type { MemoryItem } from "./shared-memory";
import type { MemoryGroup } from "./long-memory";

// A search term describes a situation. The outcome in the question must not
// decide which examples the reader gets to see.
const situations: [string, RegExp][] = [
  ["跑步", /跑步|慢跑|晨跑|夜跑|长跑|跑(?:了|完|过|上)?[零一二三四五六七八九十百半两几\d.]+(?:个)?(?:公里|千米|圈|km)|去跑了?一会/iu],
  ["散步", /散步|散了.{0,4}步|遛弯|出门走走|走路回家|饭后走了走/],
  ["骑行", /骑车|骑行|骑自行车|骑单车|骑了.{1,6}公里/],
  ["游泳", /游泳|游了.{1,5}米|泳池/],
  ["搬家", /搬家|换(?:个|一个|了)?住处|搬了家|搬到新家|搬进|租房|看房|签了租约/],
  ["换工作", /换(?:一份|份|个|新的|一份新的)?工作|跳槽|辞职|离职|转职|辞呈|辞掉.{0,4}工作|找工作|换(?:了)?(?:一家)?公司|新工作/],
  ["转岗", /转岗|调岗|换部门|调到.{1,8}部门/],
  ["睡眠", /失眠|睡眠|睡不着|入睡|没睡好|睡得|睡着了|睡不好|难眠|睡不踏实|辗转反侧|夜里醒|躺.{0,10}(?:脑子|清醒)|脑子.{0,5}停不下来/],
  ["加班", /加班|赶工|赶进度|熬夜.{0,6}(?:工作|写|改|做)|忙到(?:深夜|凌晨)|(?:半夜|凌晨).{0,5}下班/],
  ["通勤", /通勤|挤地铁|赶公交|上下班路上|上班堵车|上下班往返/],
  ["居家办公", /居家办公|远程办公|在家(?:里)?(?:办公|工作|上班)|在家干活/],
  ["开会", /开会|开了.{0,4}会|会议|散会|例会|评审会|会上发言/],
  ["求助", /求助|请教|找.{1,6}帮(?:了)?忙|请.{1,5}帮忙|(?:自己|独自|一个人)(?:默默|硬)?(?:扛|撑|死磕)|麻烦别人|开口求援/],
  ["读博", /读博|申请博士|博士申请|博士录取|念博士/],
  ["编程", /编程|写代码|敲代码|写程序|写了.{0,5}代码|调试程序/],
  ["读书", /看书|读书|看完了?.{1,5}本书|读了一.{0,4}书/],
  ["交付", /交付|验收(?:单|通过|完成)|上线了|项目收尾|签收/],
  ["驾照", /驾照|驾考|学车|科目[一二三四]/],
  ["旅行", /旅行|旅游|出游|自驾游/],
  ["做饭", /做饭|做菜|下厨|烧菜/],
  ["锻炼", /健身|运动了|锻炼|去健身房/],
  ["工作安排", /工作安排|临时.{0,6}(?:任务|工作|开会|要求)|安排.{0,5}(?:工作|任务)|分配任务/],
  ["改变主意", /改变(?:了)?(?:看法|想法|主意)|改(?:了)?主意|原来以为|以前一直以为|不再觉得|重新考虑/],
  ["写作", /写作|写了.{0,6}文章|写文章|写稿|写小说|写完稿子/],
  ["画画", /画画|画了.{0,6}(?:画|素描|速写)|绘画|素描|画完了?/],
  ["面试", /面试|初面|复试|二面|终面/],
  ["就诊", /就诊|看病|看医生|去医院|去看大夫|门诊|复诊/],
  ["道歉", /道歉|赔礼|说了?对不起|认错/],
  ["出差", /出差|外派|去.{2,6}公干/],
  ["公开表达", /公开分享|公开发言|演讲|在台上|上台发言|站上讲台/],
  ["放假", /放假|休假|请了?.{0,4}年假|调休/],
  ["存钱", /存钱|储蓄|攒钱|攒下了?/],
  ["养猫", /养猫|领养.{0,4}猫|喂猫|铲屎/],
  ["沟通", /沟通|表达.{0,6}(?:想法|感受)|好好聊|谈心|聊了很久|长谈/]
];

const fold = (s: string) => s.normalize("NFKC").toLocaleLowerCase().replace(/[\s\p{P}]/gu, "");
const distinct = (arr: string[]) => [...new Set(arr.filter(Boolean))];
export function situationKeys(text: string) {
  return situations.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}
const actor = /(?:看到|看见|碰到|遇见|听说|听到|路过|看着|发现)(?:了)?[^。！？；，,]{0,15}$|(?:她|他|别人|朋友|同事|领导|舍友|家人|父母|妈妈|爸爸|小[\u3400-\u9fff]|老[\u3400-\u9fff])(?:今天|又|去了?|到|在|正在|也|还在|昨天|晚上|早上|已经|喜欢|想|开始|坚持|一个人|每天|河边|江边|楼下|公园|操场|公司|家里|刚|准备|打算|下班后|决定|总是|常常|周末){0,7}$/u;
const hypothetical = /[?？]|如果|假如|要是|下次|明天|打算|想去|计划|准备去|希望|也许|差点|本来想|原本想|听说/;
export function ownSituation(text: string, name: string, people: string[] = []) {
  const pattern = situations.find(([key]) => key === name)?.[1];
  const index = pattern ? text.search(pattern) : text.indexOf(name);
  if (index < 0 || secondHand(text) || hypothetical.test(text)) return false;
  const before = text.slice(0, index);
  if (name !== "求助" && /(?:不|没|未|没能|取消|放弃|本想|想)(?:有|去|再|参加|继续|要){0,2}$/.test(before)) return false;
  return /(?:和我|我和|跟我|我跟|一起|我们)[^，。]{0,14}$/.test(before) ||
    (!actor.test(before) && !people.some(p => before.split(/[，,。]/).at(-1).includes(p)));
}

export type ReadingTone = "lighter" | "harder" | "mixed" | "open" | "mention";
export const toneLabels: Record<ReadingTone, string> = {
  lighter: "轻松或顺利", harder: "不适或受阻", mixed: "感受交织", open: "其他片段", mention: "仅提及"
};
const lighter = /没那么累了|好多了|没那么焦虑了|放松|轻松|松了口气|舒坦|好受|开心|高兴|心情好|舒服|平静|踏实|有精神|很有劲|挺好|顺利|睡着了|睡得好|解决了|有帮助|奏效|做到了|成功了|完成了|通过了|缓解|管用|不再烦躁|不累了|不焦虑了/;
const harder = /烦躁|郁闷|沮丧|紧张|焦虑|难受|头疼|头痛|很累|累了|疲惫|越.{1,3}越累|筋疲力尽|不舒服|睡不着|没睡好|睡不好|失眠|清醒得很|更清醒|越写越清醒|搞砸了|失败|受挫|推迟了|被拒绝|卡住了|没通过|不顺利|没效果|没用|没能完成/;
const negated = /(?:并没有|不怎么|没有|没能|并不|没有感觉|谈不上|一点也不|不是|不太|不再|不|没|未)(?:觉得|感到|很|那么|太|能|让我|特别|更|有|什么){0,3}$/;
export function readingTone(text: string): ReadingTone {
  if (secondHand(text) || hypothetical.test(text)) return "mention";
  let good = false, hard = false;
  for (const part of text.split(/[，,。；;！\n]|但是|不过|却|反而/)) {
    const yes = part.match(lighter), no = part.match(harder);
    if (yes) {
      if (negated.test(part.slice(0, yes.index))) hard = true;
      else good = true;
    }
    if (no && !negated.test(part.slice(0, no.index))) hard = true;
  }
  return good && hard ? "mixed" : good ? "lighter" : hard ? "harder" : "open";
}

// A filter asking for “没有放松” needs the negation of that exact word.
// A difficult morning elsewhere in the passage is not enough.
function hasRequestedOutcome(text: string, word: string, negative: boolean) {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
    if (negated.test(text.slice(0, at)) === negative) return true;
  }
  return false;
}

export function concreteNames(text: string, query = false) {
  const names: string[] = [];
  for (const match of text.matchAll(/《([^》]{2,30})》|「([^」]{2,30})」|“([^”]{2,30})”|([\p{L}\d_-]{2,32}?)(项目|方案|计划|展览|申请|比赛|考试)/gu)) {
    if (!match[4]) {
      if (match[1] || query) names.push(match[1] ?? match[2] ?? match[3]);
      continue;
    }
    const name = match[4].split(/关于|记得|以前|之前|现在|今天|我在|我想|我们|查找|想问|到了|的|考虑|担心|接手|负责|完成|参与|做完|做过|在做|推进|处理|决定|写过|说过|提过|提到过?|做了|有关|当时|那个|这次|准备|聊聊|接了|接下|有没有|启动|加入|跟进|回顾|看到|分享/gu).at(-1);
    if (name.length < 2 || name.length > 16 || /^(?:这个|那个|一个|上次|之前|另外|公司|手里|一项|这个月|长期|短期|重要|下次|今年|明年|所有|最近|几个|什么|哪些|其他|新|以前|不同|工作|正在|别的|我们|下一个|怎么|有什么|有几个)$/.test(name)) continue;
    names.push(name + match[5]);
  }
  return distinct(names);
}

const normalizeQuery = (q: string) => q.normalize("NFKC").replace(/\s+(?=[年月日号周天])|(?<=[年月])\s+(?=\d)/gu, "")
  .replace(/(?<![\d./-])((?:19|20)\d\d)(?=$|\s)/gu, "$1年");
const dateWord = /(?:19|20)\d{2}(?:年(?:\d{1,2}月(?:\d{1,2}[日号])?)?|[-/.]\d{1,2}(?:[-/.]\d{1,2})?)|(?:今年|去年|前年)(?:\d{1,2}月(?:\d{1,2}[日号])?)?|上个月|这个月|本月|上月|本周|上周|这周|今天|昨天|(?:最近|过去|近)(?:\d{1,4}|[一两二三四五六七八九十半])个?(?:天|周|月|年)/g;
function dateSpan(token: string, asOf: string) {
  const now = parseLocalDate(asOf);
  const year = now.getFullYear(), month = now.getMonth();
  const days = (first: Date, last: Date) => [localDateString(first), localDateString(last)];
  if (token === "今天" || token === "昨天") {
    const date = addLocalDays(now, token === "昨天" ? -1 : 0);
    return days(date, date);
  }
  if (/^(?:上|本|这)周$/.test(token)) {
    const start = addLocalDays(startOfLocalWeek(now), token === "上周" ? -7 : 0);
    return days(start, addLocalDays(start, 6));
  }
  if (/^(?:上个?|本|这个)月$/.test(token)) {
    const m = month - Number(token.startsWith("上"));
    return days(new Date(year, m, 1), new Date(year, m + 1, 0));
  }
  if (/^(?:最近|过去|近)/.test(token)) {
    const raw = token.replace(/^(?:最近|过去|近)|个?[天周月年]$/g, "").replace("两", "二");
    const n = Number(raw) || (raw === "半" ? 0.5 : "〇一二三四五六七八九十".indexOf(raw));
    const back = Math.min(36500, Math.round(n * ({ 天: 1, 周: 7, 月: 30, 年: 365 }[token.at(-1)] ?? 1)));
    return days(addLocalDays(now, 1 - back), now);
  }
  const y = /^(?:今年|去年|前年)/.test(token) ? year - ["今年", "去年", "前年"].indexOf(token.slice(0, 2)) : Number(token.slice(0, 4));
  const [m, d] = token.replace(/^(?:今年|去年|前年|\d{4}年?)/, "").match(/\d+/g)?.map(Number) ?? [];
  const start = new Date(y, (m ?? 1) - 1, d ?? 1);
  if (start.getFullYear() !== y || (m !== undefined && start.getMonth() !== m - 1) || (d !== undefined && start.getDate() !== d)) return ["9999-12-31", "0000-01-01"];
  return days(start, d ? start : m ? new Date(y, m, 0) : new Date(y, 11, 31));
}

export function historyRange(text: string, asOf: string, days?: number) {
  const spans = [...normalizeQuery(text).matchAll(dateWord)].map(m => dateSpan(m[0], asOf));
  const cutoff = days === undefined ? "" : localDateString(addLocalDays(parseLocalDate(asOf), 1 - Math.max(1, days)));
  const start = [cutoff, spans[0]?.[0] ?? ""].sort().at(-1);
  const end = [asOf, spans.at(-1)?.[1] ?? asOf].sort()[0];
  return { start, end, explicit: spans.length > 0 };
}

const filler = /什么时候|什么样|是什么|我之前|我们|我自己|我|自己|以前|之前|过去|后来|最近|经常|每次|通常|有时候|时候|当时|那些|这些|哪些|先前|是不是|有没有|会不会|都是|总是|总会|有过|还有|发生过|怎么|怎样|如何|感觉|感受|状态|心情|想知道|为什么|什么|关于|记录|日记|以前的|有没有过|到底|遇到|类似的?|情况|事情|那一次|那几次|只看|只找|只要|只想看|筛选|查看|查找|找找|帮我|写过|提过|提到|对我|有什么|一直|之后|以后|这样|了吗|吗|呢|是否|也会|一般|一个人|那时|大家|结果|改变|变化|影响|[的了很和]?时候|[？?，,。！!\s]/gu;
const unhelpful = /^(?:有点|那个|这个|知道|问题|一直|总是|之后|那么|什么|这样|可以|真的|以后|一直|一次|时候|相关|事情|想要|已经|以前|经常|现在|感受|感觉|每次|一样|自己|还有|情况|特别|最近|觉得|有人|因为|但是|后来|怎么|有没有|时候|身体|记录|想起|等到|都会|有些|怎样|怎么样|也会|通常|不会|表现|需要|东西|其实|只有|作用|办法|时候|或者|一直|情绪|带来|那些|这一|还是|哪次|几次|哪些|更多|主动|影响|一般)$/;
let words: Intl.Segmenter;
function keywords(phrase: string) {
  const reduced = phrase.replace(filler, " ");
  const terms = reduced.split(/[\s，？。、！：]+/).map(t => t.replace(/^(?:在|会|都|是|去|也|对|更|再|就|找|从|能|要|想|很)+|[时后的]$/g, ""));
  if (typeof Intl.Segmenter === "function") {
    words ??= new Intl.Segmenter("zh-CN", { granularity: "word" });
    for (const segment of words.segment(reduced)) if (segment.isWordLike) terms.push(segment.segment);
  }
  return distinct(terms.filter(t => t.length >= 2 && !unhelpful.test(t)).map(fold));
}

export type RecallMatch = {
  score: number; tone: ReadingTone; excerpt: string; reason: string; original: boolean;
  direction?: number; additional?: RecallMatch[];
};
export function historyMatcher(question: string, groups: MemoryGroup[] = []) {
  const cleanQuestion = normalizeQuery(question);
  const stripped = cleanQuestion.replace(dateWord, " ").trim();
  const literal = fold(stripped);
  const keys = situationKeys(stripped);
  const aliases = groups.map(g => distinct([g.label, ...(g.members ?? []).map(raw =>
    g.kind === "entity" ? raw.slice(raw.indexOf(":") + 1) : raw)].map(fold)).filter(s => s.length > 1))
    .filter(group => group.some(term => literal.includes(term)));
  const specific = concreteNames(stripped, true).map(fold);
  const terms = keywords(stripped);
  const linkedAxes = axes.filter(a => a.related.test(stripped));
  const restrict = /只(?:看|找|要|想看|想找|列出)|筛选/.test(stripped);
  const filterWords = stripped.replace(/(?:只(?:看|找|要|想看|想找|列出)|筛选)(?:出)?/, "");
  const requestedWord = restrict ? filterWords.match(lighter)?.[0] ?? filterWords.match(harder)?.[0] : "";
  const negativeRequest = !!requestedWord && negated.test(filterWords.slice(0, filterWords.indexOf(requestedWord)));
  const requestTone = restrict ? readingTone(stripped.replace(/[？?]/g, "")) : "open";
  const topic = keys.length > 0 || aliases.length > 0 || specific.length > 0;
  const focus = terms.filter(term => !lighter.test(term) && !harder.test(term));
  const namedPeople = (stripped.match(/[\u3400-\u9fff](?:老师|师傅|医生|同学)|(?:小|老)[\u3400-\u9fff]/gu) ?? [])
    .filter(p => !/^(?:小时|小事|小心|小组|小说|小区|小猫|小狗|老家|老是|老师|老公|老婆|老板|老同学|看医生|找医生|和同学|和老师)$/.test(p));
  const places = stripped.match(/河边|江边|海边|公园|操场|周末|早晨|晚上|早上|上午|下午|夜里|下班后|上班前|睡前/gu) ?? [];
  const names = distinct([...specific, ...namedPeople, ...places]);
  const personSpecified = namedPeople.length || /别人|朋友|同事|父亲|母亲|妈妈|爸爸|老婆|老公|小孩|家人|同学|他|她/.test(stripped);
  const includeIntentions = /想过|想要|打算|计划|准备|决定|犹豫|考虑|担心|希望|没去|没能|放弃|不想/.test(stripped);
  const personal = !personSpecified && !includeIntentions &&
    /我|自己|通常|总是|每次|会不会|感受|[?？吗呢]|以后|之后/.test(stripped.replace(/帮我|替我|我记得|我写过/g, ""));
  const baseTerms = focus.length ? focus : terms;
  const topicTerms = keys.map(key => situations.find(([k]) => k === key));
  const common = (value: string, source: string, people: string[]) => {
    if (!literal) return stripped ? 0 : 2;
    const direct = value.includes(literal);
    const alias = aliases.length && aliases.every(group => group.some(term => value.includes(term)));
    if (!direct && names.some(name => !value.includes(name) && !aliases.some(a => a.includes(name) && a.some(t => value.includes(t))))) return 0;
    if (!direct && aliases.length && !alias) return 0;
    if (keys.length) {
      const found = topicTerms.filter(([, re]) => re.test(source));
      if (!direct && found.length !== topicTerms.length && !topicTerms.every(([key, re]) => re.test(source) ||
        aliases.some(a => a.includes(key) && a.some(t => value.includes(t))))) return 0;
      if (found.length && personal && found.every(([key]) => !ownSituation(source, key, people))) return 0;
      if (found.length) return 12 + (direct ? 2 : 0) + Math.min(4, found.length * 2) + Number(!!alias);
    }
    if (direct) return 20;
    if (alias || names.length) return 14;
    if (linkedAxes.some(a => a.sides.some(re => re.test(source)))) return 10;
    if (literal.length <= 2) return 0;
    const hits = baseTerms.filter(t => value.includes(t));
    if (hits.length) return Math.min(12, Math.max(...hits.map(s => s.length)) + hits.length * 2);
    return 0;
  };
  return (item: MemoryItem, entry?: any): RecallMatch | undefined => {
    if (!literal && !cleanQuestion.match(dateWord)) return;
    const full = item.text ?? "";
    const people = (entry?.events ?? []).flatMap(e => (e.elements ?? []).filter(p => p?.kind === "person" && p.name?.length >= 2 && !/^(?:自己|本人)$/.test(p.name)).map(p => p.name));
    const isDiary = !!entry && !item.revision;
    const originals: string[] = isDiary && !entry.transcriptError ? entry.answerTexts ?? [] : [];
    let best: RecallMatch;
    const passages = new Map<string, RecallMatch>();
    const inspect = (text: string, original: boolean, extra = "") => {
      if (!text.trim()) return;
      const source = text + (extra ? " " + extra : "");
      const value = fold(source);
      const score = common(value, source, people);
      if (score < 2) return;
      const factual = !secondHand(text) && !hypothetical.test(text) && (!keys.length || keys.some(k => ownSituation(text, k, people)));
      const tone = factual ? readingTone(text) : "mention";
      if (requestedWord && !hasRequestedOutcome(text, requestedWord, negativeRequest)) return;
      if (restrict && (requestTone === "lighter" || requestTone === "harder") && tone !== requestTone && tone !== "mixed") return;
      const quality = score + (original ? 3 : 0) + Number(factual) + (tone === "mention" ? -2 : 0);
      if (!original && best && best.score >= quality) return;
      const reason = item.revision ? "按修正后的记忆查找" : literal && fold(text).includes(literal) ? "原文包含搜索词" :
        topic && aliases.some(a => a.some(t => value.includes(t))) ? "已归并的称呼" :
        keys.length ? "同一情境 · " + keys.join("、") : literal ? "相关说法" : "在所选日期内";
      const match: RecallMatch = { score: Math.max(2, quality), tone, excerpt: text.slice(0, 1600), original, reason };
      if (original) {
        const axis = linkedAxes.find(a => a.sides.some(test => test.test(text)));
        if (axis) match.direction = axis.sides[0].test(text) ? -1 : 1;
        else if (tone === "open") match.direction = actionCue(text, false)?.direction;
        const key = match.excerpt;
        if (!passages.has(key) || passages.get(key).score < quality) passages.set(key, match);
      }
      if (!best || best.score < match.score) best = match;
    };
    for (const answer of originals) {
      const lines = [...journalSentences(answer)].filter(Boolean);
      let offset = 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i], next = lines[i + 1] ?? "";
        const related = /^(?:回来|回到家|跑完|完事|做完|结束后|回家后|那之后|后来|结果|然后|反倒|没想到|当时|这次|但是|不过)/.test(next) && readingTone(next) !== "open";
        const start = answer.indexOf(line, offset);
        if (start === -1) continue;
        offset = start + line.length;
        const end = related ? answer.indexOf(next, offset) : -1;
        // Keep adjacent sentences contiguous and never pull an unrelated
        // intervening passage into the quoted text.
        inspect(end >= offset && !answer.slice(offset, end).trim() ? answer.slice(start, end + next.length) : line, true);
      }
    }
    if (best && passages.size > 1) {
      best.additional = [...passages.values()].filter(m => m !== best && !best.excerpt.includes(m.excerpt));
    }
    if (isDiary && !best) {
      for (const line of journalSentences(full)) inspect(line, false);
    }
    if (!isDiary || !best) {
      const extra = [...(item.topics ?? []), item.retrievalText ?? "", entry?.journalTitle ?? ""].join(" ").trim();
      if (!isDiary) inspect(full, false, extra);
      else if (!restrict && extra && common(fold(extra), extra, people) >= 2) {
        best = { score: 2, tone: "mention", excerpt: extra.slice(0, 240), original: false, reason: "匹配标题或主题" };
      }
    }
    return best;
  };
}

// Reserve a place for divergent accounts before filling the remaining slots.
// One anecdote is not a trend. Labels describe the words, not a causal effect.
export function variedMatches<T extends { m: MemoryItem; match?: RecallMatch }>(ranked: T[], limit: number): T[] {
  const picked = new Set<T>();
  const add = (row?: T) => { if (row && picked.size < limit) picked.add(row); };
  add(ranked[0]);
  for (const tone of ["lighter", "harder", "mixed", "open"] as ReadingTone[]) {
    add(ranked.find(r => r.match?.tone === tone && r.m.origin === "journal"));
  }
  for (const direction of [-1, 1]) add(ranked.find(r => r.match?.direction === direction));
  const days = new Set([...picked].map(row => row.m.end));
  for (const row of ranked) {
    if (picked.size >= limit) break;
    if (!days.has(row.m.end)) { add(row); days.add(row.m.end); }
  }
  for (const row of ranked) add(row);
  return [...picked];
}
