import { axes, choices as choiceSignals, experienced, mentionedActivities, ownQuestion, questionMatchesAxis, secondHand } from "./connection-language";
import { concreteNames } from "./history-recall";
import type { MemoryGroup } from "./long-memory";

// The text is always shown verbatim. These cues select a passage; they do not
// update the event, turn an intention into an outcome, or rate a decision.
export type LaterStage = "进展" | "转折" | "结果" | "近况" | "已关联";
export type LaterSubject = {
  key: string; title: string; minimumDays?: number; matches: (text: string) => boolean;
  stage: (text: string) => LaterStage | null;
};
const fold = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
const clean = (text: string) => text.replace(/[「“]([^」”]{2,16}(?:项目|方案|申请|展览|计划|比赛))[」”]/gu, "$1");
const question = /打算|准备|想(?:把|要|去|换|试|做|留|给|申请|搬|辞职|学|报名)|犹豫|还没|担心|犯愁|纠结|卡在|卡住|有点怕|害怕|考虑|不知道|不确定|在等|等着|等通知|刚接手|着手|刚开始|开始做|开始了|决定|选择|放弃了|暂时不|暂缓|推迟了|没接|拒绝了|答应了|报名了|已报名|申请了|递交了|投了|希望|要不要|能不能|能否|来不及|什么时候|该不该|计划(?:去|要|在|做|把|换|搬)|目标是|准备好|好想|想好了|[?？]/;
const hearsay = /(?:他说|她说|听说|据说|听人说|转述|说不定|朋友说|告诉我说|听朋友|看见别人|看到别人)|(?:朋友|同事|同学|室友|邻居|别人|家人|弟弟|妹妹|姐姐|哥哥|小[\u3400-\u9fff])(?:的|也|去|已经|最近|刚|终于|昨天|下周|后来|想|决定|要|在|打算|计划|准备|又)/;
const future = /[?？]|万一|假设|一旦|假如|如果|要是|明天|明早|明晚|后天|改天|来年|明年|下(?:个)?(?:周|星期|月)|以后要|(?:想|打算|准备)(?:等|把|拿到|搬到|搬去|入职|辞职|正式|通过|考上)|准备(?:要|去|在|交付|上线|完成|签|申请)|打算|可能|也许|应该|预计|有望|据说|估计|计划(?:将|要|去|在|于|到|把|上|交|完)|将(?:要|会|于|在|正式)|快要|快能|快(?:拿到|入职|考上|签|交付|完成|上线)|等到|盼着|期望|希望|要不要|能否|能不能|不确定|担心|以为|差点|好像|似乎|大概|或许|想象|梦见|想起|记得|去年的|还没决定|之前已经|等通知|会(?:完成|通过|签|交付|上线|解决)|就要|即将|还要|还得|听说|教程|攻略|相关的文章/;
const notDone = /(?:没(?:有|能|有能)?|未|尚未|还未|未能|并未|无法|不会|不能|不敢|不打算|差点|想要|不算|不一定|就差|快要|还差)(?:把.{0,10}|如期|提前|按时|正式|顺利|真的|算是|终于|彻底|可以){0,2}(?:办完|办好|完成|通过|签|考|验收|交付|上线|进入|拿到|辞职|离职|跳槽|入职|解决|结束|交了|成功|收到|定下|做到|搬|做完|录取)|(?:交付|上线|完成|通过|签好|验收|解决|结束)(?:了就|了吗|不了|不了解|还早|还要|才行)|没去成/;
const another = /另(?:外)?一(?:个|项|次|家|场)|另一个同名|同名的|接手了新|全新的|新一轮|第二次申请|又一次报名|重新报名|重新申请/;
// A clause about someone else's new job or licence is not the writer's outcome.
const thirdParty = /(?:^|[，,：:])(?:我(?:的)?|今天|昨天|这次|听说|后来|最近|刚刚|结果|原来|上周|上个月|那个|一个|隔壁|以前的|大学|高中|初中|小学|同组的|周末|早上|下午|晚上){0,3}(?:他|她|朋友|同事|同学|邻居|室友|同桌|家人|爸妈|妈妈|爸爸|姐姐|弟弟|哥哥|妹妹|男朋友|女朋友|爱人|别人|对象|老公|老婆|领导|老板|客户|[小老](?!区|时|伙|家|旧|型|板|师|孩)[\u3400-\u9fff])(?:们)?(?!和我|跟我一起)/;
const aboutOthers = /(?:得知|听到|看到|听见|看见|帮|陪|替|恭喜|祝贺|我问|我劝|我让|说起|说到)(?:了|着|说|我的|一个)?(?:他|她|朋友|同事|同学|家人|室友|爸妈|哥哥|姐姐|弟弟|妹妹|别人|[小老][\u3400-\u9fff])|(?:隔壁|另一个|其他)(?:部门|团队|公司|组|单位)/;
export const actorOther = (text: string) => secondHand(clean(text)) || hearsay.test(text) || thirdParty.test(text.trim()) || aboutOthers.test(text);
const pending = /(?:再过|还要等|还有|还差|只要再|只差|过个?).{0,7}(?:天|周|星期|月|年).{0,5}就|(?:在等|等着|等待|等我|等到|就等|一直没来|一直没有来|迟迟未到|还没到|没等到)|(?:能|能够|可以|快|准备|将要|就快|打算|希望)(?:正式|顺利|如期|按时)?(?:交付|入职|拿到|上线|离职|完成|考上|签约|搬家)|(?:交付|完成|入职|上线|驾照|录取通知|毕业|验收)(?:以后|之后|后)(?:再|才|就|便|我|准备|打算|能)|(?:交付|完成|上线|入职)的(?:压力|目标|愿望|希望|信心|风险|把握|难度|计划|概率|承诺|条件|可能|准备)/;
const possibleOrigin = (text: string) => !actorOther(text) && (question.test(text) || ownQuestion(text));
function datedFact(text: string) {
  return !actorOther(text) && !future.test(text) && !pending.test(text) && !another.test(text) && !/(?:的消息|据传|愿望|要是能|待确认|尚待|传言|传闻|没(?:有|能)?(?:延期|推迟|改期|取消|放弃)|能按时交付|交付后再|还要等|看样子|说是要)/.test(text);
}

const change = /改成了?|改为|改了主意|换了方向|决定(?:先|暂时|还是|继续|不|留|放弃|换|推迟|暂停|搬)|不再考虑|搁置了|放弃了|取消了|暂缓了|被拒绝|落选了|没(?:有)?(?:通过|考上|拿到录取)|没能如愿|推迟了?|延期了?|延后了?|被退回|叫停了|中止了|停了下来|暂停了|终止了|改期了/;
const progress = /签(?:了|好|完|下|字|署)|拿到|收到|看了(?:房|新家|场地|样品)|跑了(?:一趟|手续)|递交了?|投递了?|约了|面试了|复试了|考了|报名了|交了|提交了?|发出了?|寄出了?|定了|敲定了|谈了|商量了|问了|试了|试过|开始了?|动工|开工|开题|初稿|做完|完成了|通过了|验收通过|做了|改了|改完了?|改好|做好了|解决了|处理了|上线了|交付了|搬了|搬进|批了|审批通过|定下来|选好了|达成了|进行到|进展到|过了|有了进展|终于有了|走完了|搞定了|确定了|安排好了|落地了|定稿了/;
const delivered = /(?:已经|已|终于|如期|按时|提前|顺利|正式|成功|完成了?)交付|交付(?:了|完毕|完成|成功|给了)|交完了|移交给了/;
const launched = /(?:已|终于|正式|顺利|如期)上线|上线(?:了|成功)/;
const finished = /(?:终于|已经|正式|顺利|如期|提前|成功)(?:完成|结束|落地|发布|结项|收尾)|结项了|圆满结束|告一段落|收尾了|正式发布|完成了[。！!，,]?$|顺利通过(?:了)?验收|验收通过了?/;

// A sentence can contain a completed action and tomorrow's plan. The
// latter must not qualify the former or provide the name of its subject.
export function factClause(text: string) {
  if (datedFact(text)) return text;
  const match = /^([^，,]+)[，,]\s*(?:明天|明早|明晚|后天|下周|下个月|明年)/.exec(text);
  return match && datedFact(match[1]) ? match[1] : "";
}

export function namedStage(origin: string, text: string): LaterStage | null {
  if (change.test(text)) return "转折";
  if (notDone.test(text)) return null;
  const goal = /交付|交不|交得|交货|移交/.test(origin) ? delivered : /上线/.test(origin) ? launched : null;
  const partial = /(?:第一|第二|首|试用|测试|部分|初|其中|阶段性)(?:批|阶段|版|稿|期|功能|模块|成果|交付)|交付了?(?:一半|部分|样品|初稿|草图|验收单|一份)|(?:材料|单据|验收单|文档|样品|附件|子任务|测试环境|外包部分|设计稿|演示版|图纸|原型|初稿|试用版|测试版|阶段成果).{0,10}(?:交付|上线|完成)/.test(text);
  if (!partial && (goal?.test(text) || !goal && (delivered.test(text) || launched.test(text) || finished.test(text)))) return "结果";
  if (progress.test(text) || delivered.test(text) || launched.test(text) || finished.test(text)) return "进展";
  return null;
}

type LifeSubject = { title: string; start: RegExp; later: RegExp; result: RegExp; progress?: RegExp };
const changedEquipment = /(?:换了?|新的?)工作(?:电脑|手机|服|地点|方式|模式|时间|设备|环境|内容|安排|软件)/;
const choices: LifeSubject[] = [
  { title: "换工作", start: /辞职|离职|跳槽|换(?:一份|份|个|一家公司|新的)?工作|找工作|换公司/,
    later: /辞职|辞了职|离职|跳槽|换(?:了|了份|了一个|了个|份|一份)?工作|新工作|入职|新公司|新单位|新岗位|录用通知|劳动合同|面试|简历|offer|辞呈|留在原(?:公司|单位)/i,
    result: /辞了职|辞职了|办完了?.{0,5}离职|离职了|入职了|正式入职|办(?:好|完)了?入职手续|去了新公司|找到(?:了)?新工作|开始了新工作|跳槽了|换了(?:份|个|一份)?工作|接受了.{0,6}offer|决定留在原/iu },
  { title: "转岗", start: /转岗|调岗|换部门/, later: /转岗|调岗|换部门|新部门|新岗位|调动申请/,
    result: /(?:转岗|调岗)成功|正式转岗|到了新部门|转到了|调到了|换了部门/ },
  { title: "搬家", start: /搬家|搬去|搬到|搬进|搬回|搬往|换住处|换个住处|租房|换房/,
    later: /搬家|搬进|搬到|搬去|搬往|搬回|搬了家|租房|看房|租约|交房|签了房租合同|退租|新住处|新家|房子|租下/,
    result: /搬进了|搬好了|搬完了|搬了家|搬到(?:了|家)|搬去了|搬回了|已经搬到|终于搬到|住进了|安顿了下来|搬家了/ },
  { title: "驾照", start: /驾照|驾考|学车|科目[一二三四]/,
    later: /驾照|驾驶证|驾考|学车|驾校|练车|科目[一二三四]/, result: /(?:拿到|领到|收到了?)(?:了|自己的|我的|机动车|新|第一本|正式的){0,3}(?:驾驶证|驾照)(?!的?(?:准考证|报名表|考试|资料|照片|复印件|分数|成绩|申请|教材))|(?:驾驶证|驾照)(?:我|今天|终于|已经|顺利|正式|也|总算){0,4}(?:到手|拿到了|领到了)/,
    progress: /练了车|练车了|练了.{1,5}车|科目[一二三四].{0,6}(?:过了|通过)/ },
  { title: "读博", start: /读博|申请博士|博士申请|念博士|考博/,
    later: /读博|博士|考博|博导/, result: /(?:收到|拿到|接到|等来)了?.{0,8}博士.{0,6}(?:录取通知|录取邮件|offer)|博士.{0,5}(?:录取通知|offer).{0,4}(?:到了|收到了|拿到了)|正式开始读博|开始读博了?|考上了博士|被.{0,8}博士.{0,6}录取/i },
  { title: "考研", start: /考研|研究生考试|考研究生|读研/, later: /考研|研究生|读研|研考|考上研/,
    result: /考上研|考上了研究生|(?:拿到|收到).{0,8}研究生.{0,6}录取|被.{0,5}研究生院录取|考研上岸/ },
  { title: "论文", start: /毕业论文|论文答辩|毕业答辩/, later: /毕业论文|论文答辩|毕业答辩|毕业设计/,
    result: /答辩(?:顺利)?通过|顺利通过了?.{0,4}答辩|毕业论文.{0,5}通过了/ },
  { title: "装修", start: /装修|装新房/, later: /装修|装新房|新房完工|硬装|软装|装修合同/,
    result: /装修(?:完|结束)|新房完工|装修.{0,6}竣工/ }
];
const week = /周末|周六|周日|周天|星期六|星期日|星期天|双休|休息日/;
const keepFree = /留给自己|腾出|空(?:出|了出|下来|了下)|不想.{0,6}(?:加班|工作|接活)|不(?:再|去)?(?:加班|工作|接活)|想休息|休息一下|想把.{0,6}留|给自己留/;
const laterFree = /(?:在|又|还|照常|都|去|忙着|继续|没|不用|没有|还是).{0,3}加班|加了班|接了.{0,5}(?:活|工作|项目|单)|还在工作|临时小活|腾出|空(?:出|了出|下来|了下)|留给了自己|休息了|没工作|没再接活|没有接活|不用上班/;
const generic = /^(?:一|这|那|另|新|旧|大|小|有个|一个|几个|去年|今年|那个|这个|最近|之前|现在|临时|长期|短期|重要|手头|下个|我们|个人|自己|公司|部门|单位|工作|创业|新的|日常|所有|这些|那些|另外|其他|同一个|自己做的|第.个|不同)?(?:项目|工作|任务|计划|方案|考试|比赛|申请|产品|活动|生活|学习|事情|开会|会议|展览|安排|交付|上班|加班|运动|周末|出差|聚会|旅行|出行|装修|论文)$/;
export function namedEntities(entry: { events?: any[] }) {
  return (entry.events ?? []).flatMap(e => [...(e.elements ?? []), ...(e.arguments ?? []).map(a => a.entity)])
    .filter(a => a?.kind === "project" || a?.kind === "product")
    .map(a => a.name).filter(Boolean);
}

export function namesIn(text: string) {
  return concreteNames(clean(text).replace(/[「“]([^」”]{2,16})[」”](?=项目|方案|申请|展览|计划|比赛)/gu, "$1"))
    .map(n => n.replace(/^(?:我(?:们)?|要不要|能不能|还是|终于|已经|决定|又|先|一直|这次|还在|好在|希望|暂时|暂缓|打算|想要|想|把|不接|不做|没接|接下|接了|给|拿到|完成了|接到|接手|接|准备做|开始做|开始了|着手|负责|参与|在做|做|昨天|上周|上午|下午|晚上|刚刚|刚|总算|顺利|如期|按时|提前|正式|忙着|忙|讨论了?|说起|开会聊了?|盘了?|又看了看|梳理了?|刚开完|拒绝了?|继续|担心|怕|推掉了?|放弃了?|答应了?|拿下了?)+(?=[\p{L}\d_-]{2,}(?:项目|方案|申请|展览|计划|比赛|考试)$)/u, ""));
}
// Resolve a demonstrative only within adjacent sentences of the same
// paragraph. The resolved string is a search key, never the displayed quote.
export function withSubject(text: string, previous: string) {
  const pronoun = /(?:这个|那个|这项|那项)(项目|方案|申请|比赛|展览|考试)/.exec(text);
  if (!pronoun || !previous || actorOther(previous) || another.test(previous) || /[和与、及].{2,10}项目/.test(previous)) return text;
  const candidates = [...new Set(namesIn(previous).filter(n => distinctive(n) && n.endsWith(pronoun[1])))];
  return candidates.length === 1 ? text.replace(pronoun[0], () => candidates[0]) : text;
}

function distinctive(s: string) {
  return typeof s === "string" && s.trim().length >= 2 && s.length <= 26 && !generic.test(s) &&
    !/^(?:那个|这个|一个|最近|上次|上回|公司|单位|部门|手头|另外|以前|还是|其他|同名|好多|刚才|驾照考试|研究生考试|博士申请|转岗申请|离职申请)/.test(s);
}
function contains(text: string, name: string) {
  const raw = fold(text), key = fold(name);
  const i = raw.indexOf(key);
  if (i < 0) return false;
  const before = raw.slice(0, i), after = raw.slice(i + key.length);
  if (/[a-z0-9]$/iu.test(before) && /^[a-z0-9]/iu.test(key) || /[a-z0-9]$/iu.test(key) && /^[a-z0-9]/iu.test(after)) return false;
  return !/(?:同名的?|另一个|其他的?|别人的?|同事的|朋友的|新|旧)$/.test(before)
    && !/^(?:的?第?[一二三四五六七八九十\d]+期|二版|续集|的续集|的下一期|[A-Za-z0-9]+版)/.test(after);
}

// Reuse the questions people can already revisit in 照见. An activity
// alone cannot close a question, nor does a similar experience answer it.
function openQuestion(origin: string): LaterSubject | null {
  const question = ownQuestion(origin);
  if (!question && !/想学|准备学|打算学|考虑要不要学|想报名|报名了|想去试试/.test(origin)) return null;
  const activities = [...new Set(mentionedActivities(origin))];
  if (activities.length === 1) {
    const title = activities[0];
    return { key: "activity:" + title, title, minimumDays: 7, matches: text => text.includes(title),
      stage: text => {
        if (notDone.test(text) || /(?:聊起|说起|听到|旁观|看了|看到|看见|谈到|刷到|讲起|还想|准备去|想去|想学|想试试|要去|不久就)/.test(text)) return null;
        if (change.test(text)) return "转折";
        if (!experienced.test(text) || ownQuestion(text)) return null;
        return /终于|第一次|开始了|报名了|学会了|坚持了/.test(text) ? "进展" : "近况";
      } };
  }
  if (!question || activities.length) return null;
  const matches = axes.filter(axis => questionMatchesAxis(axis, origin));
  if (matches.length !== 1) return null;
  const axis = matches[0], index = axes.indexOf(axis);
  return { key: "question:" + index, title: axis.title, minimumDays: 7,
    matches: text => axis.sides.some(pattern => pattern.test(text)),
    stage: text => !ownQuestion(text) && choiceSignals(text).has(index) ? "近况" : null };
}

export function laterSubject(origin: string, entities: string[], groups: MemoryGroup[] = []): LaterSubject | null {
  if (!possibleOrigin(origin) || another.test(origin) || changedEquipment.test(origin)) return null;
  // A stated reason can be more specific than the work that brought it up.
  if (week.test(origin) && keepFree.test(origin)) {
    return { key: "weekend", title: "周末的时间", matches: text => week.test(text) && laterFree.test(text),
      stage: text => /第一次|终于|改成|不再|开始/.test(text) ? "转折" : "近况" };
  }
  const aliases = groups.filter(g => g.kind === "entity" && g.members.some(x => /^(?:project|product|activity):/.test(x)))
    .map(g => [g.label, ...g.members.filter(m => /^(?:project|product|activity):/.test(m)).map(m => m.slice(m.indexOf(":") + 1))].filter(distinctive))
    .filter(g => g.some(n => contains(origin, n)));
  const names = [...new Set([...namesIn(origin), ...entities].filter(name => distinctive(name) && contains(origin, name)))];
  if (aliases.length > 1) return null;
  const group = aliases[0] ?? [];
  const title = group[0] || names.sort((a,b) => b.length - a.length)[0];
  if (title) {
    const options = group.length ? group : [title];
    // A longer proper name can contain the entire shorter name. Only a
    // bare project name and the same name with 项目 may be interchanged.
    const identity = (n: string) => fold(n).replace(/项目$/u, "");
    const same = (n: string) => options.some(o => identity(n) === identity(o));
    if (names.some(n => !same(n))) return null;
    return { key: "name:" + fold(title), title,
      matches: text => options.some(n => contains(text, n)),
      stage: text => {
        if (namesIn(text).some(n => distinctive(n) && !same(n))) return null;
        return namedStage(origin, text);
      } };
  }
  const topics = choices.filter(d => d.start.test(origin));
  if (!topics.length) return openQuestion(origin);
  if (topics.length !== 1) return null;
  const topic = topics[0];
  const destination = topic.title === "搬家"
    ? origin.match(/搬(?:去|到|往|回)([\u3400-\u9fff]{2,6}?)(?=读书|工作|生活|发展|定居|租房|买房|[。？，,?!！]|$)/)?.[1] : "";
  const place = destination && !/^(?:那边|别处|别的地方|另一个城市|新家|新房|新住处|哪里)$/.test(destination) ? destination : "";
  return { key: topic.title + place, title: place ? "搬去" + place : topic.title,
    matches: text => {
      if (!topic.later.test(text) || place && !text.includes(place)) return false;
      if (!place) return true;
      const to = text.match(/搬(?:到|往|去|回|进)了?([^。，,！!?？]+)/)?.[1];
      return !to || to.startsWith(place);
    },
    stage: text => {
      if (change.test(text)) return "转折";
      if (notDone.test(text)) return null;
      if (topic.title === "换工作" && changedEquipment.test(text)) return null;
      if (topic.title === "换工作" && /去了新公司/.test(text) && /面试|参观|谈薪|谈待遇|复试|笔试/.test(text)) return "进展";
      if (topic.title === "换工作" && !/辞职|离职/.test(origin) && /辞了职|辞职了|离职了/.test(text) && !/入职|新工作/.test(text)) return "进展";
      if (topic.result.test(text)) return "结果";
      return topic.progress?.test(text) || progress.test(text) ? "进展" : null;
    } };
}
