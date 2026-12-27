/**
 * Concrete contexts and observable details used for local retrieval. A statement about a
 * meeting alone is not an instance of speaking up. Polarity only diversifies examples,
 * it is neither a sentiment score nor an assessment of the writer.
 */
type Pattern = {
  title: string; question: string; context: RegExp; subject: RegExp; one: RegExp; other: RegExp;
};
const patterns: Pattern[] = [
  {
    title: "在讨论中表达意见", question: "这几次讨论里，什么情况下我更容易开口？",
    context: /会议|开会|例会|评审|讨论|组会|会上|周会|晨会|复盘会|研讨|发言/,
    subject: /不同意见|提意见|表达|开口|说出|发言|反对|提议|另一种方案|提出|质疑|说出看法|说出想法/,
    one: /没(?:有|能|敢|再)?(?:开口|说|提|讲|发言|表达)|没把.{0,8}说|不敢(?:说|开口|提)|(?:意见|建议|想法|方案|发言).{0,6}(?:删|咽|收|撤回)|(?:忍住|憋着|保持沉默|一言不发)|话到嘴边/,
    other: /(?:提出|说出|讲出|表达|说了|说起|提了|讲了|给出|提到).{0,9}(?:意见|异议|不同|另一|反对|建议|想法|提议|看法|方案|疑问)|主动发言|开口(?:提|说|反对)|当面反对/
  },
  {
    title: "通勤与下班后的精力", question: "除了通勤，这几天下班时的精力还可能和什么有关？",
    context: /通勤|挤地铁|上下班路上|地铁.{0,6}(?:回家|上班|下班)|(?:在家|居家|远程)(?:办公|工作|上班)|不用去公司/,
    subject: /精神|精力|累|疲|困|没劲|想睡|体力|有劲|状态/,
    one: /(?:没|没有|毫无|没什么|提不起)(?:精神|精力|劲|力气)|疲(?:惫|劳|倦)|累得|好累|很累|太累|真累|累坏|累了|想睡|犯困|筋疲力尽|有点累|还是累|只想躺/,
    other: /(?:有|很有|还有|挺有|特别有)(?:精神|精力|劲|力气)|精神(?:很好|不错|好多了)|精力(?:充沛|很好|还行)|不(?:太|怎么|觉得|再)?累|轻松多了/
  },
  {
    title: "面对临时的请求", question: "面对临时的请求，什么情况下我更容易说不？",
    context: /帮(?:忙|个忙|我|他|她)|请求|请托|请我|替班|临时.{0,6}(?:任务|加班|安排|工作)|(?:让我|叫我).{0,8}(?:接手|做|顶班|加班)/,
    subject: /拒绝|说不|推掉|答应|接下|帮忙|回绝|界限|边界/,
    one: /(?:没有|没能|没敢|不敢|不好意思|没法|不便)(?:说不|拒绝|推掉|回绝)|答应了|接下了|一口答应/,
    other: /拒绝了|推掉了|没(?:有)?答应|回绝了|婉拒|说了不|没有接下|(?:直接|明确)拒绝/
  },
  {
    title: "睡前用手机和入睡", question: "睡前用手机和入睡快慢，这几次有什么联系？",
    context: /(?:睡前|躺下|睡觉前|夜里|晚上|熄灯后).{0,12}(?:手机|短视频|刷屏|刷剧)|(?:手机|短视频).{0,8}(?:睡前|卧室|床头|睡觉|入睡)/,
    subject: /睡眠|入睡|失眠|睡不着|睡得|晚睡|熬夜|睡着/,
    one: /失眠|睡不着|难以入睡|翻来覆去|熬夜|睡得很晚|才睡着|才入睡/,
    other: /很快(?:就)?(?:睡着|入睡)|早早(?:就)?睡|睡得(?:很|挺|特别)?好|一觉到|没再失眠|睡得很香/
  }
];

export type ReadingSignal = { title: string; side: -1 | 1 };
export function readingSignals(value: string): ReadingSignal[] {
  const text = value.normalize("NFKC");
  return patterns.flatMap<ReadingSignal>(p => {
    if (!p.context.test(text)) return [];
    const a = p.one.test(text), b = p.other.test(text.replace(/没有精神|没有精力|没能说出|没有提出/gu, " "));
    // Do not infer a direction if the same passage contains both experiences.
    return a === b ? [] : [{ title: p.title, side: a ? -1 : 1 }];
  });
}

export function reflectionQuestion(title: string) {
  return patterns.find(pattern => pattern.title === title)?.question ?? "再看「" + title + "」，哪一次和我原先想的不一样？";
}

export function questionContexts(question: string) {
  return new Set(patterns.filter(p => question.includes(p.title) || p.context.test(question) && p.subject.test(question)).map(p => p.title));
}

const fold = (text: string) => text.normalize("NFKC").toLocaleLowerCase().replace(/[\s\p{P}]/gu, "");
const weak = /这两次|这几次|有什么|你注意到|记录|日记|问题|我想|我会|为什么|什么|怎么|是不是|自己|今天|这个|最近|继续|总是|觉得|关于|我在|现在|我的|时候|还是|有没有|愿意|发生|发现|以前|这些|那次|那个|这样|上次|之前|以后|当时|已经|一直|可以|变化|哪些|越来越|工作|感觉|公司|项目|同事|朋友|生活|事情|需要|更加|开始|如果|所以|但是|大家|可能|想法|应该|我对|这件事|这段时间/gu;
const common = /^(?:活动|周末|学习|回家|运动|交流|休息|状态|开会|上班|下班|关系|沟通|安排|任务|时间|情绪|准备|计划|知道|起来|不同|看看|理解|想起|怎样|比较|因为|想要|还有|改变)$/u;

/** Stricter than model retrieval. Never prompt again on just a person, a place or a generic word. */
export function questionMatcher(question: string) {
  const contexts = questionContexts(question);
  const text = question.normalize("NFKC").toLocaleLowerCase().replace(weak, " ");
  const tokens = text.match(/[a-z][a-z0-9_+-]{2,}|[\u3400-\u9fff]{3,}/gu) ?? [];
  const phrases = [...new Set(tokens.flatMap(token => /^[a-z]/.test(token) ? [token] :
    Array.from({ length: token.length - 2 }, (_, index) => token.slice(index, index + 3))))];
  const topic = fold(question);
  return (event: { text: string; names: string[]; excluded: string[]; signals: ReadingSignal[] }) => {
    if (event.signals.some(signal => contexts.has(signal.title))) return true;
    if (event.names.some(name => {
      const key = fold(name);
      return key.length >= 2 && !common.test(key) && topic.includes(key);
    })) return true;
    if (contexts.size) return false;
    let body = event.text.normalize("NFKC").toLocaleLowerCase();
    for (const excluded of event.excluded) {
      if (excluded) body = body.replaceAll(excluded.normalize("NFKC").toLocaleLowerCase(), " ");
    }
    return phrases.some(phrase => body.includes(phrase));
  };
}
