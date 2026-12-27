import { mentionedActivities, ownQuestion } from "./connection-language";
import { actorOther } from "./later-language";
import type { ReflectionLine, Reflection } from "./reflection-types";

// A question followed by an event already belongs to「后来呢」. Here the
// writer has to revisit the dilemma AND name what they are weighing.
type Note = {
  line: ReflectionLine;
  words: string;
  doubt: boolean;
  reconsidered: boolean;
  exception: boolean;
  subjects: string[];
};
const fold = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
const unsuitable = /假如|假设|如果|倘若|万一|(?<!主)要是|一旦|设想|想象|梦见|梦到|听说|据说|传闻|转述|听到.{0,9}说|好比|比如说|举个例|模板|例句|示例|请问|请写|请描述|试着写|(?:问题|回答|提问|例子)[:：]|转发|摘抄|[「」“”『』"你您]|问我|告诉我|建议我|劝我|我问(?:了|过)?(?:他|她|别人)|我(?:从没|从未|没有|并不|不曾|没再)(?:真的|这样)?(?:想过|纠结|犹豫|困惑|发现|觉得|认为)|明天再|计划下|打算明/;
const attributed = /(?:他|她|朋友|同事|同学|父母|爸妈|妈妈|爸爸|家人|别人|有人|室友|邻居|对象|爱人|弟弟|妹妹|姐姐|哥哥|领导|老板|网友|[小老阿][\u3400-\u9fff])(?:们)?(?:最近|一直|也|仍然|总|现在|今天|终于|才|还|很|在|最|更|真正|其实|反而|也许|开始){0,4}(?:认为|以为|觉得|说|担心|想|问|犹豫|纠结|不知道|不明白|发现|意识到|困惑|在意)|(?:看到|看了|读到).{0,8}(?:文章|小说|帖子|报道|故事)|书上说|网上说/;
const dilemma = /要不要|该不该|应不应该|需不需要|究竟要|到底要|值不值得|还要不要|是否(?:要|该|继续)|有没有必要|换不换|搬不搬|辞不辞|去不去|考不考|买不买|留不留|结不结|读不读/;
const unsure = /纠结|犹豫|困惑|苦恼|犯愁|迟疑|想不(?:通|明白|清楚|透)|搞不懂|想不出答案|没(?:有)?想(?:明白|好|清楚|通)|没有答案|拿不定主意|下不了决心|不知道|不确定|说不准|不明白|不知该|左右为难|反复琢磨|一直困扰|困扰了我/;
const settled = /不(?:再|用再|怎么|太)(?:纠结|犹豫|困惑)|不再是问题|没有再(?:纠结|犹豫)/;
const revisit = /一直|反复|又在|又想|还在|还是|仍然|依然|总在|每次|这阵子|最近|至今|有时|这几|这么久|到现在|几个月|好久/;
const insight = /(?:我|后来|最近|回头看|这次|现在|渐渐|慢慢|终于|才|开始|逐渐|突然|这阵子|如今)(?:才|终于|慢慢|渐渐|开始|逐渐|突然)?(?:发现|意识到|明白|想通|意识到了|看清|想明白|想清楚|懂了)|原来我|回过头看|现在想来/;
const concern = /在意|担心|害怕|舍不得|放心不下|放不下|看重|顾虑|过不去|卡住|想要|需要|怕的|怕自己|怕我|问的是|想弄清|想知道|在乎|介意|想解决|难以割舍|牵挂|不舍得|(?:犹豫|纠结|困惑|困扰|为难)(?:的|我|是|在于)/;
const changed = /(?:不(?:再)?是|不只是|与其说|比起|过去|之前|原来|以前).{1,32}(?:而是|反而是|不如说|现在|其实是|更在意|更担心|更看重|[,，]是)|(?:现在|这次|后来|如今|开始|反而|最近)(?:我)?(?:更|最|真正|反而|换了个|不再)(?:在意|担心|看重|害怕|犹豫|纠结|想问|关心|在乎|想要)|(?:纠结|犹豫|担心|在意|顾虑|困惑|害怕|看重)的(?:事|东西|问题)?(?:又|已经|却)?变成了/;
const exception = /又开始|又回到|又犹豫|又纠结|又觉得|又有点|也有例外|有时候|偶尔|唯独|但这次|但有时|这次却|仍然|依然|还是没|还没有想/;
const clarify = /(?:我|自己)(?:真正|其实|原来|想的|要的|想要的|需要的|怕的)?(?:并)?不是.{1,25}(?:而是|[,，]是)|(?:我|自己)(?:之所以|更想|最想|更怕|最怕)|让我.{1,9}的是|因为|其实是|真正|关键是|原因是/;
const vague = /^(?:我|大家|自己|别人|工作|生活|事情|这事|那件事|这件事|这个|那个|这个问题|问题|选择|未来|以后|以前|今天|明天|过去|现在|一直|学习|继续|时间|公司|关系|孩子|家人|父母|同事|朋友|项目|计划|决定|想法|地方|城市|回去|留下|开始|离开|放弃|再试|试试|改变|坚持|接受|拒绝|说出来|答应|怎么办|这么做|怎么做|这样|那样|这次|什么|为什么|怎么|如何|值得|有用|努力|其他|这条路|这样的生活|再等等)$/;

// Normalise only the particular decision, not incidental terms such as
// "工作" or "晚上". An unfamiliar decision must recur in the writer's words.
const subjects: [string, RegExp][] = [
  ["换工作", /换(?:不换|一份新的|一份|份|个|一个|新的)?工作(?!服|方式|时间|地点|电脑|手机|环境|内容|岗位|证)|跳槽|辞不辞职|辞职|离职|换公司/],
  ["搬家", /搬(?:不搬)?家|换住处|换个住处/],
  ["转岗", /转岗|调岗|换部门/],
  ["转行", /转行|换行业/],
  ["加班", /加班/],
  ["读博", /读(?:不读)?博|念博士|考博|申请博士/],
  ["考研", /考(?:不考)?研|读研|考研究生/],
  ["结婚", /结(?:不结)?婚|领结婚证/],
  ["要孩子", /生(?:不生)?(?:个|小)?孩子|要(?:不要)?(?:个|小)?孩子|生育/],
  ["分手", /分手|分不分手/],
  ["买房", /买(?:不买)?(?:套|一套)?房/],
  ["照顾父母", /照顾(?:好)?(?:爸妈|父母)|陪伴(?:爸妈|父母)/],
  ["下班后的精力", /(?:下班|回到家|晚上).{0,12}(?:精力|没精神|没劲|疲惫|不想动|没力气|提不起劲|什么都不想做)/],
  ["开口求助", /求助|向别人开口|麻烦别人|找人帮忙/],
  ["表达不同意见", /表达(?:自己的)?(?:分歧|不同意见)|说出(?:自己的)?不同意见|提出不同意见/],
  ["失眠", /失眠|睡不着|入睡困难/]
];
const directTopic = /(?:要不要|该不该|应不应该|需不需要|是否要|有没有必要|值不值得|关于|对于)(?:再|去|继续|试着|开始|坚持)*([\p{Script=Han}a-z0-9_-]{2,14}?)(?=这件事|这个问题|这条路|这回事|到底|还是|呢|吗|啊|[，。！？,.?!：:；;]|$)/u;
const namedVoice = /^(?:又|也|最近|一直|还在|现在|今天|仍然|才|刚|开始|更|最|真正|其实){0,3}(?:说|提到|认为|问|想|犹豫|纠结|发现|困惑|意识到|觉得|担心|在意)/;
function otherVoice({ text, excluded }: ReflectionLine) {
  // A recipient in e.g. “答应家人的事” is not the narrator.
  const own = text.replace(/(?:答应|留给|陪伴|照顾|看望)(?:朋友|同事|家人|爸妈)的/g, "")
    .replace(/(?:时间|周末|晚上|有空|能|可以|想)(?:多|经常|好好|回家)?陪(?:陪|伴)?(?:父母|家人|爸妈|孩子)(?=[，。！？,.?!;；]|$)/g, "");
  if (actorOther(own)) return true;
  return excluded.some(name => {
    if (!name || name === "我") return false;
    const at = text.indexOf(name);
    return at >= 0 && namedVoice.test(text.slice(at + name.length));
  });
}
function topics(line: ReflectionLine) {
  const text = fold(line.text);
  const excluded = new Set(line.excluded.map(fold));
  const direct = directTopic.exec(text)?.[1];
  const matched = (part: string) => subjects.filter(([, re]) => re.test(part)).map(([name]) => name);
  if (direct && !vague.test(direct) && !excluded.has(direct) && !/^(?:他|她|让|这样|那个|这个|我|自己|怎么|做点|说点)/.test(direct)) {
    const concrete = matched(direct);
    if (concrete.length === 1) return concrete;
    if (!concrete.length && !direct.startsWith("换工作")) return [direct];
  }
  const names = matched(text);
  if (names.length) return names;
  return [...new Set(mentionedActivities(text).filter(name => !excluded.has(name) && name !== "换工作"))];
}

function inspect(line: ReflectionLine): Note | null {
  const { text } = line;
  if (text.length < 7 || text.length > 180 || unsuitable.test(text) || attributed.test(text) || otherVoice(line)) return null;
  const recurring = revisit.test(text);
  const question = ownQuestion(text) || dilemma.test(text) || /(?:在想|想知道|琢磨)[，, ]*(?:我|自己)?(?:为啥|为什么|怎么|到底|是不是|究竟)/.test(text);
  const doubt = !settled.test(text) && (unsure.test(text) || question) &&
    (/我|自己/.test(text) || recurring || /^(?:到底|究竟|要不要|该不该|不知道|纠结|犹豫|关于)/.test(text));
  // The new consideration must follow the writer's reflective cue. A
  // separate observation at the end of the same sentence is not a shift.
  const from = insight.exec(text)?.index;
  const thought = from === undefined ? "" : text.slice(from);
  const repeated = /(?:还是|始终|仍然|依然|一直|依旧)(?:在)?(?:为.{0,10})?(?:担心|纠结|犹豫|拿不定主意)(?:要不要)?[^，,。！？]{0,10}[。！!]?$/.test(thought);
  const reconsidered = !/[?？]$/.test(text) && !repeated &&
    (changed.test(text) && concern.test(text) || concern.test(thought) || clarify.test(thought));
  const counter = exception.test(text) && (doubt || concern.test(text) || /又觉得|我(?:还是|却)?觉得|我(?:又|还是)?想/.test(text));
  if (!doubt && !reconsidered && !counter) return null;
  const words = fold(text).replace(/[\p{P}]/gu, "");
  const names = topics(line);
  if (reconsidered && from > 0 && names.length) {
    const inThought = topics({ ...line, text: thought });
    if (inThought.length && !names.some(name => inThought.includes(name))) return null;
    if (!inThought.length && !/(?:担心|纠结|在意|舍不得|犹豫|想要|需要|顾虑|怕|看重|困惑)的|真正|最想|更想|更在意|不是.{1,16}而是/.test(thought)) return null;
  }
  return { line, words, doubt, reconsidered, exception: counter, subjects: names };
}

function read(name: string, notes: Note[]): Reflection | null {
  const first = notes.find(n => n.doubt && !n.reconsidered);
  if (!first) return null;
  const rest = notes.filter(n => n.line.date > first.line.date && n.words !== first.words);
  const latest = [...rest].reverse();
  const pivot = latest.find(n => n.reconsidered);
  if (!pivot) return null;
  const otherDay = (n: Note) => n.line.date !== pivot.line.date && n.words !== pivot.words;
  // Prefer a second question from before the new perspective. If several
  // later doubts follow, keep the latest without crowding out that history.
  const repeated = latest.find(n => n.doubt && otherDay(n) && n.line.date < pivot.line.date) ??
    latest.find(n => n.doubt && otherDay(n));
  if (!repeated) return null;
  const chosen = [first, repeated, pivot];
  const extra = latest.filter(n => !chosen.some(c => c.line.date === n.line.date || c.words === n.words));
  const last = extra.find(n => (n.exception || n.doubt) && n.line.date > pivot.line.date && n.line.date > repeated.line.date) ??
    extra.find(n => n.reconsidered || n.exception && !n.doubt);
  if (last) chosen.push(last);
  chosen.sort((a,b) => a.line.date.localeCompare(b.line.date));
  if (Date.parse(chosen.at(-1).line.date) - Date.parse(first.line.date) < 14 * 86400000) return null;
  const steps = chosen.map(n => n === first ? "那时的疑问" : n === pivot ? "后来想到的" :
    n.doubt && n.line.date > pivot.line.date ? "仍有疑问" :
    n.exception && !n.doubt ? "另一种感受" : n.reconsidered ? "当时的想法" : "又一次想起");
  return {
    type: "concern", title: name,
    lead: "把几次写下的疑问和当时在意的事放在一起读。",
    prompt: "今天再想起「" + name + "」，你会怎样问自己？",
    steps, sources: chosen.map(n => n.line.source())
  };
}

export function concernReflections(lines: ReflectionLine[]): Reflection[] {
  const notes = lines.map(inspect).filter(Boolean);
  const groups = new Map<string, Note[]>();
  for (const note of notes) {
    if (!note.doubt || note.reconsidered || note.subjects.length !== 1) continue;
    const name = note.subjects[0];
    if (!groups.has(name)) groups.set(name, []);
  }
  const open = [...groups.keys()].filter(name => !subjects.some(([title]) => name === title));
  for (const note of notes) {
    const matches = [...new Set([...note.subjects, ...open.filter(name => note.words.includes(name))])]
      .filter(name => groups.has(name) && !note.line.excluded.includes(name));
    if (matches.length === 1) groups.get(matches[0]).push(note);
  }
  return [...groups].map(([name, rows]) => read(name, rows)).filter(Boolean);
}
