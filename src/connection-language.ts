/**
 * Local reading cues, never ratings. Compare choices (an action + a state
 * of readiness, for example) independently of the thing being worked on.
 * A topic word or a person's name by itself is not an observation.
 */
type Axis = {
  title: string;
  prompt: string;
  related: RegExp;
  sides: [RegExp, RegExp];
  context?: RegExp;
};
export const axes: Axis[] = [
  {
    title: "准备到哪一步，才拿给别人看？",
    prompt: "哪些时候我想再改一改，哪些时候我更想先听听别人的看法？",
    related: /准备好|完美|完善|不够好|发出去|给别人看|拿给.{0,5}看|听听意见|公开作品|发表|发布/,
    context: /没(?:有)?(?:完全|全|都)?(?:做好|写好|做完|写完|完成|想清楚|想好|弄好|准备好|定稿|完善|剪完|画完|改完|准备充分)|不够(?:好|完美|成熟|完善)|不完(?:整|美|善)|未完成|不成熟|不太满意|没想得很完整|还差一点|还在打磨|只做了个|半成品|粗糙|初稿|草稿|雏形|原型|样稿|草图|只(?:做|写|画|剪)了|[一二三四五六七八九十半两1-9]成|[1-9]\d?%|一半|(?:等|拖到|直到).{0,9}(?:完美|准备好|满意|改完)/,
    sides: [
      /(?:没|未|不敢|不愿|不肯|不想|不太敢|没敢|没能|没好意思)(?:有|再|能|敢|把.{0,8})?(?:发(?:出去|表|布|给|了|帖|上|[，。！]|$)|交(?:给|出去|上去|稿)|公开|上传|分享|投(?:稿|出去)|拿(?:出去|给)|给.{1,7}看|让.{1,6}看)|搁置了|压着没发|(?:等|拖到|直到).{0,10}才(?:发|交|分享|展示)/,
      /(?:先|就|还是|直接|已经|照样|也|便|试着|大胆地)(?:把.{0,10})?(?:发(?:了|出去|表了|布了|给|上)|交(?:了|给|出去|上去)|投(?:了|稿了|出去)|拿.{0,14}(?:讨论|看|分享|问|试用|征求)|给.{1,8}看|和.{1,6}讨论|公开了|分享了|演示了|上传了)|发给.{1,10}(?:看|试|听|反馈|建议|了)|拿给.{1,9}看了|拿去.{0,9}讨论了|发出去(?:了|，)|发布了|展示了|分享给了/
    ]
  },
  {
    title: "自己扛，还是找人一起想",
    prompt: "这几次遇到困难时，什么让我愿意开口求助？",
    related: /求助|请教|找人帮忙|自己(?:扛|解决)|麻烦别人|开口请人/,
    sides: [
      /(?:不想|怕|不好意思|没好意思|不愿|不敢)麻烦(?:别人|人家|同事|朋友|大家|他人)|(?:不敢|没有|没敢|没好意思|不好意思|不愿)(?:开口)?(?:求助|请教|找人帮忙)|(?:独自|自己|一个人)(?:硬着头皮|默默|硬)?(?:扛了|扛下|死磕|硬扛|硬撑|撑了)/,
      /(?:主动|终于|直接|试着|还是|这次|我)(?:开口|去|向.{1,7})?(?:求助了|请教了|找.{1,8}帮(?:了|忙)|请.{1,7}帮(?:我|忙))|向.{1,7}(?:求助了|请教了)|开口求助|找.{1,6}帮了忙|请.{1,6}帮我.{1,9}了/
    ]
  },
  {
    title: "还没准备好时，怎么开始",
    prompt: "哪些时候我会等一等，哪些时候愿意先试一次？",
    related: /开始|第一步|准备好|先试|没把握|有把握|迈出|拖延/,
    context: /没(?:什么|完全|有|有完全|有十足的)?(?:准备好|把握|想清楚|想好|学会|练好|经验|弄懂|搞懂)|不太会|不确定|还不会|不熟练|怕失败|准备不够|怕做不好|怕出错|担心.{0,8}不好/,
    sides: [
      /(?:没敢|迟迟没|一直没|没能|没有|还是没|没)(?:有)?(?:参加|报名|开始|去试|去做|去成|行动|动手|出发|动笔|迈出)|搁置了|一拖再拖|又拖了|放弃了/,
      /(?:先|就|还是|已经|终于|直接|干脆|照样|也)(?:去|动手|试着)?(?:报了名|报名了|开始了|参加了|试了|动手了|出发了|去了|上场了|动笔了|做了|练了|上手了)/
    ]
  },
  {
    title: "临时多出来的事，怎么回应",
    prompt: "同样是临时的请求，哪一次我接了下来，哪一次我留出了自己的时间？",
    related: /拒绝|推掉|说不|边界|答应|临时的请求|临时加班/,
    context: /临时|额外|又让我|请我|想让我|叫我|找我|让我帮|帮.{0,3}个忙|替班|顶班/,
    sides: [
      /(?:不好意思|没能|不敢|没好意思|没敢|没(?:有)?)(?:说不|拒绝|推掉)|(?:还是|又|就|一口|直接|我)(?:答应了|接下了|接了下来|揽了下来)/,
      /(?:婉拒了|拒绝了|回绝了|推掉了|没(?:有)?答应|没(?:有)?接下|说了不|明确说不)/
    ]
  },
  {
    title: "累的时候，还有什么想做",
    prompt: "回到这些晚上，哪些事我还有兴趣做，哪些时候只想休息？",
    related: /精力|没劲|疲惫|累|没精神|提不起劲|不想动|不想做|没有力气|动力|提不起兴趣/,
    context: /下班|工作|加班|回家|到家|晚上|夜里|周末|休息了|放假|休假|在家|上班|忙了|忙完|忙到/,
    sides: [
      /(?:没|没有|毫无|一点.{0,2}都没有)(?:有|什么|多少|一点)?(?:精力|劲|精神|力气|动力)|什么(?:也|都)不想(?:干|做)|动都不想动|提不起(?:劲|精神|兴趣)|只想(?:躺|睡|瘫)|累(?:得|到|坏了)|筋疲力尽|疲惫不堪/,
      /(?:还|仍|很|又|挺|特别|居然|反而|依然)(?:是|然|旧|有|是很有|很有)?(?:精力|精神|干劲|兴致|劲头|力气|动力)|(?:还|又|仍然|反而|依然)(?:想|愿意|忍不住|有兴趣)(?:继续|接着|去|再|研究|练|学|写|做|画|看)|(?:居然|竟然|仍然|还是|还|却|反而|又).{0,14}(?:打了.{0,8}球|去打球|跑了.{0,8}公里|游了.{1,8}米|运动了|练了.{1,9}(?:琴|舞|小时)|画了.{1,9}画|写了.{1,9}(?:代码|文章|小时))|精力充沛/
    ]
  }
];

// A question about a particular choice needs more than an ambiguous word
// like 开始 or 累. The old diary and 照见 share this boundary.
export function questionMatchesAxis(axis: Axis, text: string) {
  return axis.related.test(text) && (!axis.context || axis.context.test(text) ||
    /求助|完美|拿给|发出去|准备好|没把握|拒绝|临时的请求|说不|精力|疲惫|不想动|提不起劲/.test(text));
}
export function mentionedActivities(text: string) {
  return text.match(/搬家|转岗|跳槽|辞职|读博|考研|跑步|游泳|租房|学车|健身|骑行|练琴|画画|学琴|转行|加班|失眠|熬夜|早起|通勤|出差|养猫|买房|徒步|戒烟|写作|编程|出国|面试|休学|创业|打球|驾照|旅行|跳舞|登山|学医|结婚|买车|装修|合唱|存钱|相亲|摄影|马拉松|复职|读研|竞聘|转学|换工作/gu) ?? [];
}
export const experienced = /已[经在]|开始|终于|参加|决定|放弃了|没有再|还是没|又没|没去|没能|最终|第一次|后来|取消|搁置|暂停|坚持|结果|发现|原来|完成|成功|没想到|没再|不再|一直在|打消了|没通过|迟迟没有|(?:到|看|练|去|考|学|试|搬|买|过|报|选|跑|写|做|游|来|读|谈|签|进|住|交|换|学会|恢复|继续|申请|找到|加入|拿到|放下|辞职|离职|入职)了/;

export type Direction = 1 | -1;
export function choices(text: string) {
  const result = new Map<number, Direction>();
  if (/[?？]|(?:如果|假如|要是|希望|准备明天|打算|下次一定|明天要|计划明天|以后要|要不要|或许应该|原本以为|原以为|本来以为)/u.test(text)) return result;
  for (const [i, rule] of axes.entries()) {
    if (rule.context && !rule.context.test(text)) continue;
    const withheld = rule.sides[0].test(text);
    const tried = rule.sides[1].test(text);
    if (withheld !== tried) result.set(i, withheld ? -1 : 1);
  }
  return result;
}

export function ownQuestion(text: string) {
  if (text.length < 7 || text.length > 112 || /(?:我|大家)问(?:过|了)?[他她你]|[你您]|问我|[“”「」]|(?:昨天|那天)的天气|几点了|什么时间开会/.test(text)) return false;
  return /(?:[?？]$|我(?:还|也|一直|真的|仍然|到现在)?(?:不明白|想不明白|不确定|在纠结|没想好|想不通|搞不懂|不知道|没想明白|还没想好))/.test(text) &&
    /为什么|为啥|到底|究竟|要不要|应不应该|该不该|怎么才能|该怎么|如何|能不能|有没有可能|是不是|值不值得|怎么办|能否|需不需要|怎么总|还要继续|是不是该/.test(text);
}

export function secondHand(text: string) {
  // Suppress third-person anecdotes even when an adverb separates actor
  // and verb. "我和朋友…" and "向同事请教" still refer to the writer.
  if (/^(?:今天|昨天|后来|结果|听说|刚刚|这回|这次)?(?:他|她|朋友|同事|同学|妈妈|爸爸|老板|客户|领导|邻居|室友|男朋友|女朋友|爱人|妻子|丈夫|[小老][\u3400-\u9fff])(?:在|说|做|终于|没有|其实|都|也|主动|选择|决定|问|想|没敢|试了|觉得|写的|剪的|的(?:文章|视频|工作|方案))/.test(text)) return true;
  return /^(?:听说|据说|听到|听人说)|(?:他|她|对方|朋友|同事|同学|妈妈|爸爸|家人|老板|领导|别人|客户|网友|小[\u3400-\u9fff]|老[\u3400-\u9fff])(?:也|今天|以前|一直|这次|又|还是|已经)?(?:说|问|觉得|认为|准备|打算|告诉我|写了|没敢|没有|接了|终于|决定|想|发了|先拿)|^(?:他|她)(?!们和我)|[“「][^”」]{3,}/.test(text);
}

// Use open vocabulary for the actual subject of a question. Index concrete
// phrases, not a shared date, feeling, person, place or general activity.
const filler = /[\s\p{P}]+|我(?:的|们)?|自己|最近|每天|到底|究竟|一[直样]|是不是|应该|要不要|为什么|有必要|该不该|怎么办|不知道|有没有|想不明白|能不能|想要|怎么|如何|还要|继续|还是|现在|今天|明天|之前|过去|这次|已经|感觉|其实|开始|时候|什么|身边|想法|真的|事情|非常|工作|公司|朋友|同事|项目|生活|问题|部门|觉得|时间|如果|每次|可以|需要|这样|一个|会不会|那么|以后|不想|总是|最好|这件事|做点|日记|记录|又是|越来越|还没|不要|心情|精力|压力|似乎|但是|然后|决定|还能|再去|这么|这种|可能|好像|办法|原来|注意到/gu;
export function subjectKeys(text: string, excluded: string[]) {
  let value = text.normalize("NFKC").toLowerCase();
  for (const term of excluded) if (term) value = value.replaceAll(term.normalize("NFKC").toLowerCase(), " ");
  const keys = new Set<string>();
  if (/换(?:一份|个|份|一个|新的|一份新的)?工作|辞职|跳槽|转职|离职|提了?辞呈|递交了?辞呈/.test(value)) keys.add("换工作");
  if (/换(?:个|一个|了)?住处|搬(?:了?家|到|去|进)|租房|签了租约/.test(value)) keys.add("搬家");
  for (const token of value.replace(filler, " ").match(/[a-z][a-z0-9_+-]{2,}|[\u3400-\u9fff]{3,}/gu) ?? []) {
    if (/^[a-z]/.test(token)) keys.add(token);
    else for (let i = 0; i + 3 <= token.length; i++) keys.add(token.slice(i, i + 3));
  }
  for (const word of mentionedActivities(value)) keys.add(word);
  return keys;
}

// The speech around the action is more useful than the topic alone. Learn
// unfamiliar actions from the journal itself (e.g. 上台, 投稿, 竞选). Limit
// segmentation to text after an explicit cue, never the whole diary.
let words: Intl.Segmenter | undefined;
const avoidAction = /(?:没敢|没好意思|不敢|没勇气|不愿意|一直没有敢|迟迟没有|始终没能|始终没有|最后没有|忍住没|放弃了)(?:再|去|主动|当众)?([\p{Script=Han}]{2,14})/u;
const takeAction = /(?:终于(?:敢|愿意|肯|主动)?|主动|第一次(?:主动|敢)?|硬着头皮|鼓起勇气|还是主动|大着胆子|试着)(?:去|当众|尝试|站出来)?([\p{Script=Han}]{2,14})/u;
const notAction = /^(?:觉得|感觉|想到|看到|知道|想过|相信|明白|见到|发现|认为|决定|打算|希望|发生|开始|得到|面对|接受|喜欢|愿意|一样|过来|回来|一起|答应|公开|别人|能够|没有|完全|这么|这样|那个|自己|承认|继续|拿给|因为|有人|好好|参加|准备|提出|完成|进行|联系|离开|过去|遇到|碰到|工作|尝试|也是|已经|可以|意识|一个|适应|想要|做到|稍微|主动|开口|直接|找到|一点|选择|不用|不想|那么|真的|承受|再次|允许|失去|申请|确定|事情|错误|出来|学会|明白了|听说|写完|要求|说话|试过|回家|提到|看见|以为|敢于)$/u;
export function actionCue(value: string, isQuestion: boolean): { word: string; direction: Direction } | null {
  if (typeof Intl.Segmenter !== "function" || (!isQuestion && /[?？]|如果|假如|打算|计划|下次|明天|希望|也许|应该|原本以为|原以为|本来以为/.test(value))) return null;
  const no = avoidAction.exec(value), yes = takeAction.exec(value);
  if (!!no === !!yes || (!no && !isQuestion && !/了|过|成功|完成|当场|做成|第一次|总算/.test(value))) return null;
  const phrase = (no || yes)[1];
  words ??= new Intl.Segmenter("zh-CN", { granularity: "word" });
  const word = words.segment(phrase).containing(0)?.segment;
  if (!word || word.length < 2 || word.length > 5 || notAction.test(word) || /^(?:没|很|不|太|能|去|给|想)|(?:着|了|地)$/.test(word)) return null;
  return { word, direction: no ? -1 : 1 };
}

// Keep each quote a literal slice. A diary can be a single long paragraph
// with an old question at the end. Prefer clause boundaries to cutting words.
export function* journalSentences(answer: string) {
  for (const part of answer.split(/(?<=[。！？!?；;\n])|(?<=\.)(?=\s|[\u3400-\u9fff])/u)) {
    const text = part.trim();
    const limit = /[?？]$/.test(text) ? 112 : 200;
    if (text.length <= limit) { yield text; continue; }
    if (/[“”「」]|问我|告诉我/.test(text)) continue;
    const clauses = text.split(/(?<=[，,、])/u);
    const groups: string[] = [];
    let tail = "";
    for (let i = clauses.length - 1; i >= 0; --i) {
      const clause = clauses[i];
      if (tail && (clause.length + tail.length > limit || ownQuestion(tail.trim()))) {
        groups.push(tail.trim());
        tail = "";
      }
      tail = clause + tail;
    }
    groups.push(tail.trim());
    yield* groups.reverse();
  }
}
