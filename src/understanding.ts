import { ownQuestion, subjectKeys } from "./connection-language";
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";
import type { Connection } from "./reading-connections";
import type { SeeingSource } from "./seeing-discoveries";

// A topic is a retrieval cue. Only the writer's dated statements are shown.
// A shared topic, two different activities, or an AI summary cannot on their
// own establish a change of mind.
type Lens = { topic: string; anchor: RegExp; positions: [RegExp, RegExp] };
const lenses: Lens[] = [
  { topic: "休息", anchor: /休息|停下来|歇一歇|歇一会|放空|什么都没做|偷懒/,
    positions: [
      /(?:做完|干完|完成|忙完|全部结束).{0,9}才.{0,6}(?:休息|歇|停下来)|休息.{0,5}(?:浪费|偷懒|内疚|负罪|不安|奢侈)|没做完.{0,8}(?:不能|不配|不敢|不该)休息/,
      /休息.{0,10}(?:生活|工作|必要|一部分|很重要|正常|理所当然|权利|不需要|值得)|(?:随时|没做完|累了|没有做完|没干完).{0,7}(?:可以|也能|就该|就能|也该|应该|允许自己)休息|休息.{0,6}(?:不用|不是|不再|不必)/
    ] },
  { topic: "工作的价值", anchor: /工作|忙碌|做得越多|忙了一天|忙了一整天|优先级|值得做的事|做对的事|做了很多事/,
    positions: [
      /越(?:多|忙|久).{0,10}越(?:有|大|重要|好|能)|工作.{0,6}(?:时长|时间|数量).{0,9}(?:代表|决定|衡量|价值)|忙碌.{0,6}(?:证明|等于|价值)/,
      /(?:选择|挑选|找出|选对|想清楚).{0,12}(?:值得|重要|对的事)|(?:值得做|做对的事|选对方向|重要的事|做什么).{0,12}(?:更|才|最)重要|(?:工作时间|工作时长|忙碌).{0,6}(?:不等于|不代表|不决定|未必)/
    ] },
  { topic: "失败", anchor: /失败|做砸|没成功|搞砸|犯错|试错|摔了跟头/,
    positions: [
      /(?:失败|搞砸|犯错).{0,12}(?:能力不|不够好|不行|没用|不适合|没本事|没天赋|丢人)/,
      /(?:失败|犯错|试错).{0,15}(?:修正|反馈|重新|教会|学会|提醒|知道|机会|经验|再试|找到|调整|不代表|并不意味)/
    ] },
  { topic: "表达分歧", anchor: /分歧|冲突|不同意见|争执|意见不合|争论|不同看法|避免争吵/,
    positions: [
      /(?:避免|不能有|不应该有|不该有|尽量减少|不要有|不要发生|不该表达).{0,10}(?:分歧|冲突|争执|不同意见)|(?:冲突|分歧).{0,10}(?:伤感情|不好|避免|伤害|破坏)/,
      /(?:分歧|冲突|不同意见|不同看法).{0,12}(?:值得|可以|应该|也能|有必要|不一定|未必|不可怕|很正常)|(?:值得|应该|可以|更愿意).{0,10}(?:分歧|不同意见|不同看法)/
    ] },
  { topic: "开口求助", anchor: /求助|请教|找人帮忙|麻烦别人|一个人扛|自己扛/,
    positions: [
      /(?:求助|麻烦别人).{0,12}(?:软弱|不够|丢人|欠人情|无能|麻烦)|(?:都该|应该|只能|必须).{0,10}(?:自己扛|一个人扛|自己解决)/,
      /(?:求助|找人帮忙|请教).{0,10}(?:正常|也可以|合作|没关系|不丢人|不代表|也是|并不)|(?:可以|不妨|应该|愿意).{0,6}(?:求助|请教|找人帮忙)/
    ] },
  { topic: "下班后的精力", anchor: /(?:下班|晚上|夜里|回家).{0,20}(?:精力|期待|精神|不想动|不想做|疲惫|动力|太累)|(?:精力|疲惫|动力).{0,16}(?:下班|晚上|工作)/,
    positions: [
      /(?:工作|上班|加班|白天).{0,16}(?:太累|消耗|耗尽|透支|累坏|很累)/,
      /(?:没什么|缺少|没有|缺的|缺乏|真正|更需要).{0,16}(?:期待|感兴趣|喜欢的事|想做的事|盼头)/
    ] }
];
const belief = /我(?:曾经|过去|现在|一直|原本|当时|还是|总是|总|越来越|开始|才|也|更|曾|以前|会|渐渐|慢慢)?(?:觉得|发现|以为|相信|明白|认为|意识到|在意|看重|理解|认定|希望|想通|决定|确信|倾向于|怀疑)|在我看来|对我(?:来说|而言)|(?:以前|曾经|本来|原先|原来|过去|开始|现在|一直|当时|最近|渐渐|才|慢慢|后来)(?:我)?(?:觉得|认为|以为|相信|明白|发现|意识到|想通|更在意|更看重)|我的(?:看法|理解|想法)|对.{1,8}的看法/;
const rethink = /(?:现在|后来|如今|这阵子|这段时间|这次|最近).{0,8}(?:反而|更看重|不再|才明白|才发现|开始|更愿意|不同|改变|改了|不这么想|换了个想法|重新)|重新理解|改变了.{0,5}看法|想法变了|我(?:才|逐渐|慢慢|开始)(?:明白|意识到|怀疑|觉得|发现)|不再(?:认为|相信|觉得|坚持)|原来.{1,12}也可以/;
const doubt = /还(?:是)?没想(?:好|清楚|明白)|仍(?:然)?(?:不知道|不确定|没想好|在犹豫)|还在(?:犹豫|纠结)|我也?说不准|还不确定|尚不清楚/;
const occasion = /今天|昨天|昨晚|那天|周[末一二三四五六日]|这次|那次|试着|了一|了两|结果|反而|居然|没想到|第一次|终于/;
const exception = /也有例外|也有时候|有(?:些)?时候|有时|偶尔|唯独|但(?:是)?这次|这次却|又觉得|仍然会|还是会|依旧会|却又|不过有/;
const unsuitable = /如果|假如|听说|打算明天|你觉得|有人说|(?:他说|她说|对方说)|[“”「」"『』]|(?:同事|家人|朋友|大家|别人|父母)的(?:意见|想法|观点|看法)|(?:没有|从没|并不|不曾|从未|没|不)(?:真的|这么)?(?:觉得|认为|相信|说过)|原本以为|本来以为/;
const reversal = /不再(?:觉得|认为|相信|坚持)|不意味着|不代表|不是|不等于|不决定|并不意味/;
const generic = /^(工作|学习|生活|自己|最近|大家|他人|这个|明天|今天|她们|他们|我们|我自己|这件事|有些事|什么|一个人|所有人|有时候|很多事|有些人|这种事|这个事|这样|这种|这些|一切|事情|东西|时间|别人|就是|其实)$/;
// A repeated subject in the writer's own sentence (e.g. "独立游戏最重要的…")
// is preferable to inventing a title from an arbitrary shared substring.
function statedTopic(text: string) {
  const direct = /(?:关于|对于|我对)([\p{Script=Han}a-zA-Z0-9]{2,10}?)(?:这件事|的看法|的理解|而言|来说|[，,])/u.exec(text);
  const clause = /(?:觉得|认为|相信|发现|明白|意识到|在我看来)[，, ]*([\p{Script=Han}a-zA-Z0-9]{2,10}?)(?:最重要|应该|必须|只能|一定要|意味着|就是|才是|需要|不一定|不需要|不必|离不开|的关键|的意义|的价值|对我来说)/u.exec(text);
  return direct?.[1] || clause?.[1];
}
const fold = (s: string) => s.normalize("NFKC").replace(/[\p{P}\s]/gu, "").toLowerCase();

type Candidate = { name: string; stance: number; uncertainty: boolean; view: boolean; revised: boolean; exception: boolean };
type Step = Candidate & { source: SeeingSource };

export class UnderstandingReader {
  private groups = new Map<string, Step[]>();

  inspect(text: string, excluded: string[]): Candidate | null {
    if (text.length < 7 || text.length > 150 || unsuitable.test(text)) return null;
    const uncertain = ownQuestion(text) || doubt.test(text);
    if (!uncertain && /[?？]/.test(text)) return null;
    const revised = rethink.test(text);
    const opinion = belief.test(text) || revised;
    let name = "";
    let stance = 0;
    for (const lens of lenses) {
      if (!lens.anchor.test(text)) continue;
      // A specific view on evening energy beats a passing mention of work.
      name ||= lens.topic;
      const [a, b] = lens.positions.map(pattern => pattern.test(text));
      if (!a && !b) continue;
      name = lens.topic;
      if (a !== b) stance = a ? -1 : 1;
      if (a && reversal.test(text)) stance = 1;
      break;
    }
    const explicit = statedTopic(text);
    if (explicit && excluded.includes(explicit)) return null;
    if (!stance && explicit && !generic.test(explicit)) name = explicit;
    if (!name && (opinion || uncertain || this.groups.size && occasion.test(text))) {
      // A concrete subject in the writer's vocabulary can get a history,
      // too. Generic overlapping fragments are never enough.
      const terms = [...subjectKeys(text, excluded)].filter(s => s.length === 2 || /^[a-z]/.test(s));
      name = terms.find(s => this.groups.has(s)) || terms[0];
      if (!name || excluded.includes(name) || generic.test(name)) return null;
    }
    if (!name) return null;
    const view = !uncertain && (opinion || stance !== 0);
    if (!view && !uncertain && !(this.groups.has(name) && (exception.test(text) || occasion.test(text)))) return null;
    return { name, stance, uncertainty: uncertain, view, revised, exception: exception.test(text) };
  }

  keep(candidate: Candidate, source: SeeingSource) {
    if (!source.verifiedQuote) return;
    const list = this.groups.get(candidate.name) ?? [];
    if (candidate.view || list.length) {
      list.push({ ...candidate, source });
      this.groups.set(candidate.name, list);
    }
  }

  read(): Connection[] {
    const result: Connection[] = [];
    for (const [name, rows] of this.groups) {
      const newest = [...rows].reverse();
      const later = newest.find(row => row.view && !row.exception && (row.stance || row.revised));
      if (!later) continue;
      const cutoff = localDateString(addLocalDays(parseLocalDate(later.source.date), -7));
      const earlier = rows.find(row => row.view && !row.exception && row.source.date <= cutoff &&
        fold(row.source.text) !== fold(later.source.text) && (row.stance * later.stance === -1 ||
          later.revised && (!row.stance || !later.stance)));
      if (!earlier) continue;
      const between = rows.filter(row => row.source.date > earlier.source.date && row.source.date < later.source.date);
      const extra = newest.find(row => row.uncertainty && row.source.date > earlier.source.date);
      const counter = newest.find(row => row !== later && row.source.date > earlier.source.date &&
        (row.exception || row.view && row.stance * later.stance === -1));
      const event = between.find(row => !row.view && !row.uncertainty && row !== counter);
      const pivot = between.find(row => row.revised || row.view && row.stance * earlier.stance === -1);
      const used = new Set<string>(), days = new Set<string>();
      const selected: { source: SeeingSource; step: string }[] = [];
      const add = (row: Step | undefined, step: string) => {
        if (!row || used.has(fold(row.source.text)) || days.has(row.source.date)) return;
        used.add(fold(row.source.text));
        days.add(row.source.date);
        selected.push({ source: row.source, step });
      };
      add(earlier, "较早的想法");
      add(later, "后来的理解");
      add(extra, extra && extra.source.date > later.source.date ? "仍有疑问" : "那时的疑问");
      add(counter, counter?.exception ? "也有例外" : "另一种想法");
      add(event ?? pivot, event ? "那次经历" : "中间的想法");
      selected.sort((a,b) => a.source.date.localeCompare(b.source.date));
      result.push({ type: "understanding", title: "关于" + name, sources: selected.map(item => item.source),
        steps: selected.map(item => item.step), prompt: "再看这些关于" + name + "的记录，我现在怎么想？",
        lead: "把不同日子的想法和经历一起读。它们之间有什么联系，由你判断。" });
    }
    return result;
  }
}
