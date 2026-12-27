import { journalTextKey } from "./journal-dedup";

function clauses(text: string) {
  return text.split(/[。！？!?；;\n]|[.](?:\s|$)/).map(part => part.trim()).filter(Boolean);
}

const stop = /^(?:没有了?|没了|不想说了|就这些|没有什么想补充的|没什么要补充的|先到这[里儿]?|今天就到这[里儿]?|不聊了|直接整理)[。.!！\s]*$/;
const correction = /(?:刚才|前面|上面).{0,7}(?:不是说|已经说|说过了|写过了)|(?:已经做了的行动|刚说过|你没看见|你没看到|我不是说了|刚才不是)/;
const actionCue = /明天|明早|明晚|后天|下周[一二三四五六日天]?|周末[要去]|打算|我准备|计划|决定|记得要|别忘了|提醒我|约好|我要去|下一步/;
const speculation = /还没决定|没打算|不打算|不准备|不要|不用|不去|不再|不想|不必|要不要|会不会|要不|也许|或许|如果|可能|算了|取消|[?？]|[吗呢]$/;
const attributed = /(?:他|她|朋友|同事|别人|老师|领导)(?:们)?(?:说|觉得|明天|打算|准备|计划|希望|建议|让我)/;
const deferred = /(?:留给自己|想继续想|想再想|留个问题|留个疑问|想继续观察|想弄明白|想再看看|想问自己|想再琢磨)/;

export function wantsToFinish(draft: any) {
  return stop.test(String(draft.answers?.at(-1)?.answer ?? "").trim());
}

export function unnecessaryQuestion(question: string, answers: any[]) {
  if (/还是/.test(question) && /放心|挂心|内疚|过意不去|松了?.?口气|害怕|想逃|踏实|失落|愧疚|焦虑|担心|交差|委屈|不甘心|不自在/.test(question)) return true;
  const said = answers.map(a => a.answer ?? "").join("\n");
  if (/运动|动起来|锻炼|活动一下/.test(question) && /打算|准备|具体|还是|想过|有没/.test(question)
    && /(?:已[经]?|晚上|下午|早上|今天|中午|出去).{0,14}(?:散步|走了|遛弯|跑了|跑步|运动了|健身|游泳)/.test(said)
    && !/明天|下周|后续|接下来/.test(question)) return true;
  return false;
}

// Catch a strong, local contradiction without assigning dates to an undated activity.
function checkDates(original: string[], generated: string[]) {
  const collect = (texts: string[]) => texts.flatMap(text => [...text.matchAll(/(昨天|昨日|昨晚|今天|今日|早上|今早|今晚|明天|明早|明晚)(?:上午|下午|早上|晚上)?(?:我)?([^。，,.！？!?；;\n]{5,})/gu)]
    .map(match => ({ day: match[1].startsWith("昨") ? -1 : match[1].startsWith("明") ? 1 : 0, action: match[2].trim().slice(0, 8) })));
  const originals = collect(original);
  for (const item of collect(generated)) {
    const match = originals.filter(o => o.action.startsWith(item.action) || item.action.startsWith(o.action));
    if (match.length && !match.some(o => o.day === item.day)) throw new Error("同一动作在日记或事件中的日期与原回答不符，请保留原先时间");
  }
}

/** Only new output is edited here. Loading and hand-editing an old journal remain lossless. */
export function editNewEntry(entry: any, draft: any) {
  const answers = draft.answers ?? [];
  const texts = answers.map(a => String(a.answer ?? ""));
  const userClauses = texts.flatMap(clauses);
  checkDates(texts, [entry.diary, ...entry.events.flatMap(e => [e.title, e.summary])]);
  if (texts.some(t => correction.test(t)) && correction.test(entry.diary)) throw new Error("日记包含用户对追问的纠正，请只保留更正后的事实");
  const matches = (phrase, part) => {
    const key = journalTextKey(phrase);
    return key.length >= 2 && journalTextKey(part).includes(key);
  };
  const plans = answers.flatMap(a => String(a.answer ?? "").split(/(?<=[。！？!?；;\n])/u).map(part => part.trim()).filter(part =>
    (actionCue.test(part) || (a.kind === "core" && /明天.*(?:做|安排|计划)|下一步.*做/.test(a.question)))
    && !speculation.test(part) && !attributed.test(part) && !correction.test(part)));
  const questions = userClauses.filter(part => deferred.test(part));
  return {
    ...entry,
    events: entry.events.map(e => ({ ...e, traces: e.traces.filter(t =>
      texts.some(text => text.includes(t.evidence)) && !correction.test(t.evidence)) })),
    insights: entry.insights.filter(text => !correction.test(text) && !entry.diary.includes(text)).slice(0, 1),
    microAction: entry.microAction.filter(text => plans.some(plan => matches(text, plan))),
    selfQuestion: entry.selfQuestion.filter(text => questions.some(part => matches(text, part)))
  };
}
