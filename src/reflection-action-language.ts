import { axes, type Direction } from "./connection-language";
import { factClause } from "./later-language";
import type { ReflectionLine } from "./reflection-types";

/** A situation needs a specific choice, not just a shared person or topic.
 * The two sides are alternatives, not a score or a preferred behaviour. */
export type Scene = {
  title: string;
  occasion: string;
  question: string;
  context: RegExp;
  anticipated: RegExp;
  acted: RegExp;
  other: RegExp;
};

const sharing: Scene = {
  title: "把没做完的东西给别人看", occasion: "把没做完的东西给别人看",
  question: "这几次准备把东西给别人看时，什么让你想先发出去，或再改一改？",
  context: axes[0].context,
  anticipated: /发给|给.{1,9}看|让.{1,8}看|拿出去|发出去|交给|公开|分享|展示|拿去讨论/,
  acted: /给[^,]{1,9}看(?:了|(?=,))|让[^,]{1,9}看了|发出去了|发给了|发给[^,]{1,8}(?:了|(?=,))|交给了|分享给了|拿去讨论了|公开了|展示了|发了出去|拿出了|(?:发|交)出去(?:后|之后|以后)/,
  other: axes[0].sides[0]
};
const request: Scene = {
  title: "临时的请求", occasion: "拒绝临时的请求",
  question: "面对这些临时的请求，你当时是怎么决定要不要答应的？",
  context: /临时|额外|让我帮|请我|找我帮|替班|顶班|帮.{0,4}个忙|加塞|临近下班|突然让我|请求|拒绝(?:别人|同事|朋友|他人|对方)/,
  anticipated: /推掉|拒绝|回绝|婉拒|说不|不答应|不接下/,
  acted: /拒绝了|推掉了|婉拒了|回绝了|说了不|没(?:有)?答应|没(?:有)?接下|拒绝(?:后|之后|以后)/,
  other: /答应了|接下了|接了下来|揽了下来|同意了|(?:不好意思|没好意思|没能|没敢|没(?:有)?)(?:说不|拒绝|推掉)|还是去(?:帮|顶|替)了/
};
const help: Scene = {
  title: "遇到困难时开口求助", occasion: "遇到困难开口求助",
  question: "这几次遇到难处时，你怎么决定自己再试试，还是找人一起想？",
  context: /求助|请教|请.{1,8}帮|找.{1,8}帮|麻烦别人|自己(?:扛|硬撑|死磕)|一个人扛|难题|卡住|解决不了/,
  anticipated: /求助|请教|开口.{0,8}帮|找.{1,7}帮|请.{1,7}帮/,
  acted: /求助了|请教了|(?:主动|终于|这次|我|还是|开口)(?:向.{1,7})?(?:开口)?(?:求助|请教)了?(?!的)|(?:找|请)了?[^,]{1,7}帮(?:了忙|忙|我)|(?:求助|请教)(?:后|之后|以后)/,
  other: /没(?:有|敢|能|好意思)?(?:开口)?(?:求助|请教|找人帮|麻烦别人)|(?:自己|一个人|独自)(?:咬牙|默默|硬着头皮|硬)?(?:扛了|扛下|死磕|硬扛|硬撑|撑了|琢磨了|解决了)/
};
const discussion: Scene = {
  title: "在讨论中表达不同意见", occasion: "在讨论中说出不同意见",
  question: "再读这几次讨论，什么影响了你当时要不要开口？",
  context: /开会|会议|会上|组会|评审|例会|讨论(?:时|中|会上|的时)|讨论方案|晨会|周会|复盘会/,
  anticipated: /不同意见|不同的?看法|提意见|反对|提出异议|说出.{0,6}看法|提建议|质疑|另一种方案/,
  acted: /(?:提(?:出)?了?|说(?:出)?了?|表达了|讲出了|给出了).{0,9}(?:不同|反对|看法|意见|异议|建议|另一种方案|质疑)|(?:不同意见|反对意见|看法|异议|建议|另一种方案).{0,6}(?:说|提|讲|表达)(?:了出来|出来了)|当面反对了|主动发言了/,
  other: /没(?:有|敢|能|好意思)?(?:开口|说出来|发言|表达|提意见|说话|说出)|(?:意见|建议|想法|方案|发言).{0,6}(?:删了|咽了|收回|撤回)|一言不发|保持了沉默|忍住没说|没有说/
};
const afterWork: Scene = {
  title: "下班后去运动", occasion: "下班后去运动",
  question: "这几天下班时，你是怎么决定要不要出去动一动的？",
  context: /下班|加班到|忙完工作|忙完回家/,
  anticipated: /运动|跑步|健身|去跑|去练|锻炼|打球/,
  acted: /去(?:跑步|运动|健身|打球|锻炼)了|跑了.{0,6}(?:公里|圈|分钟|步)|打了.{0,6}球|去了健身房|运动了|锻炼了/,
  other: /没(?:有|能)?(?:去)?(?:跑步|运动|健身|锻炼|打球)|放弃了.{0,6}(?:跑步|运动|健身|锻炼|打球)|取消了.{0,6}(?:跑步|运动|健身|锻炼|打球)/
};
function confide(who: string, context: RegExp): Scene {
  return {
    title: "和" + who + "说心里话", occasion: "跟" + who + "说心里话",
    question: "这几次和" + who + "相处时，什么让你决定说出来，或先留在心里？",
    context,
    anticipated: /说出|说实话|说心里话|告诉.{0,8}感受|表达.{0,5}感受|坦白|倾诉|谈心|说真话|聊.{0,5}烦恼/,
    acted: /(?:说出|说了|讲了|表达了|坦白了|聊了|谈了).{0,9}(?:心里话|心事|感受|想法|委屈|不满|烦恼|担忧|压力|难处|心声)|(?:感受|想法|委屈|烦恼|心事).{0,6}(?:说了出来|讲了出来|告诉了)|倾诉了|说了实话/,
    other: /(?:心里话|心事|感受|委屈|烦恼|不满|想法).{0,10}(?:没(?:有|敢)?说|咽了回去|憋在心里|藏在心里)|没(?:有|敢|能)?(?:说出|表达|提起).{0,6}(?:心里话|心事|感受|委屈|烦恼|想法)|话到嘴边.{0,8}(?:咽了回去|没有说|没说)/
  };
}
const scenes = [sharing, request, help, discussion, afterWork,
  confide("家人", /父母|家人|爸妈|爸爸|妈妈|父亲|母亲|家里人/),
  confide("朋友", /(?<![男女])朋友|闺蜜|好友/),
  confide("伴侣", /爱人|伴侣|对象|男朋友|女朋友|老公|老婆|妻子|丈夫/)];
const forecast = /(?:我|一直|总是|总|原本|以前|原来|原先|有点|当时|本来|曾经|最近|很|最)?(?:担心|害怕|生怕|以为|预想|预料|估计|觉得|认为|相信|怕)|如果|要是|万一/;
const prediction = /(?:会|可能|肯定|一定|恐怕|容易|只怕|难免|免不了|搞不好|多半|大概).{2,}|添麻烦|嫌我|被拒绝|让.{0,6}(?:生气|失望|为难|尴尬|不高兴)|显得|丢脸|被笑话/;
const hearsay = /试着写|举个例|比如说|例句|模板|摘抄|转发|请描述|请写|假设一下|[“”「」『』"？?]|听说|据说|听到|转述|听人说|听朋友|看见别人|看到别人|有人说|别人说|做梦|梦见|假装|想象过/;
const negatedBelief = /(?:从来没|从没|不再|不太|没|不|没有|并不|从未)(?:真的|那么|怎么|会|曾)?(?:害怕|担心|觉得|相信|认为|怕|以为)|没什么好担心|不怕/;
const otherActor = /^(?:我(?:的)?|今天|昨天|刚刚|第一次|上周|下班后|最近|这次|这回|当时|会上|开会时|朋友的|一个|后来|原来|以前|听|看到|帮|替|陪|和我一起的){0,3}(?:他|她|你|您|别人|朋友|同事|同学|室友|爸妈|妈妈|爸爸|姐姐|弟弟|哥哥|妹妹|家人|男朋友|女朋友|对象|老公|老婆|领导|主管|老板|客户|小[\u3400-\u9fff]|老[\u3400-\u9fff])(?!和我|跟我一起)/;
const notReal = /如果|万一|假如|下周|明天|后天|打算|也许|将会|说不定|本想|本来想|原计划|本来要|假设|原以为|我以为|希望|准备要|差点|好像|似乎|计划|可能|估计|考虑|或许|设想|想象|要是/;
const hesitation = /^(?:这次|今天|昨天|这回|我|又|本来){0,3}(?:正要|准备|快要|打算)发出去(?:的时候|之前|时|前)[，, ]*(?:我|还是|又|却|仍然|有些){0,3}犹豫了.{0,6}[，, ]+(?:最后|结果|又|还是|我){0,4}自己(?:改|修改|重写)了(?:一|两|几)(?:遍|次|轮)[。！!]?$/;
const helped = /(?:帮我|帮忙|一起|提醒我|替我|给我|带我).{0,12}(?:发现|解决|指出|找出|看出|改好|弄懂|想明白|理清|看懂|找到了|改了|完成|做完)|(?:发现了|指出了|找到了|纠正了).{0,9}(?:问题|错误|漏洞|疏漏|原因)|(?:省|少|避免|减少)了.{0,7}(?:时间|麻烦|返工|弯路|功夫)|(?:很快|顺利|终于|一起|已经|就).{0,8}(?:解决了|弄好了|做完了|想通了|搞定了|改好了|找到了解法)|(?:给了|收到|得到|提了|提出了).{0,10}(?:反馈|建议|意见|帮助|办法|思路)|采纳了|接受了|支持我|认真听|愿意听|理解了我|很理解|表示理解|松了口气|好受多了|轻松了|有精神了|没(?:有)?(?:生气|不满|怪我|嫌我|责怪|拒绝|尴尬|不高兴|为难|影响|嘲笑|反对)|(?:很|挺|特别|非常)?(?:爽快|耐心|热情|乐意)|愿意帮|爽快地答应|配合了|答应了|没关系|没什么(?:影响|问题|大不了|可介意|[。!]|$)|没问题|表示支持|表示赞同|认同了|给我出了主意|帮我想了办法|没(?:有)?批评我/;
const cost = /(?:被|挨了|确实|果然|还是|真的|当场|直接).{0,6}(?:批评|拒绝|嘲笑|质疑|责怪|反对|骂|否定|为难|打回|退回|返工)|看不起我|嫌我|不专业|能力(?:很|太)?差|敷衍|不够认真|不靠谱|(?:不|没(?:有)?)(?:理解|接受|支持|同意|采纳|帮忙|解决)|(?:生气|失望|后悔|尴尬|不满|不高兴|为难|耽误|误会|吵了|冷场|沉默了|更累|累坏|睡不着|返工了|白忙|丢脸|难堪|不耐烦|麻烦了别人|添了麻烦)/;
const reply = /^(?:结果|后来|没想到|但|不过|可是|然后|反而|却|最后|当时|其实|果然|没曾想){0,2}(他|她|对方|同事|大家|朋友|领导|老板|组长|客户|妈妈|爸爸|爸妈|父母|家人|爱人|丈夫|妻子|男朋友|女朋友|老公|老婆|同学|老师|主管|同伴)(?:们)?/;
const invited = /(?:临时|突然|又|想|要)?(?:找我|请我|要我|叫我|让我|问我|请求我|希望我|给我安排).{0,14}(?:帮忙|帮|顶班|替班|接手|加班|接下|任务|工作|项目|做|支援|改|写|值班|赶|代班|整理|处理|负责)|临时.{0,6}(?:请求|安排|任务|加班)/;
const fold = (s: string) => s.normalize("NFKC").replace(/\s+/gu, "");
export type Action = { scene: Scene; line: ReflectionLine; side: Direction; effect: Direction | 0; role: "forecast" | "act" | "hesitation" };

function actorMention(prefix: string, excluded: string[]) {
  const clause = prefix.split(/[,：:]/u).at(-1);
  if (otherActor.test(clause) || /(?:发现|看到|听到|听说|原来|得知|知道|听人说)(?:他|她|朋友|同事|同学|家人|别人|领导|老板|[小老][\u3400-\u9fff])/.test(clause)) return true;
  const subject = clause.replace(/^(?:今天|这次|昨天|前天|早上|晚上|昨天晚上|这回|当时|上周|刚才|下午|上午|会上|开会时|下班后|终于|第一次){0,3}/, "");
  if (/^[张王陈李赵刘周徐宋冯吴钱朱许高杨郑孙林黄马何](?!班|末|午|会|五|六|日|天)[\u3400-\u9fff]{1,2}(?=向|在|把|又|终于|主动|和|跟|找|给|没|请|$)/.test(subject)) return true;
  return excluded.some(name => name && subject.startsWith(name) && !/^(?:向|和|跟|请|找|给|对)/.test(subject));
}

/** A recipient's reaction is evidence only after a first-person action in
 * the same answer. Never count the recipient as the person who acted. */
function response(value: string): Action["effect"] {
  if (!value || notReal.test(value) || /(?:会|能|要|得)(?:让|使|帮|理解|成功|同意|影响|浪费)|没(?:有)?(?:发现|指出|解决了|帮我)|不一定|会不会/.test(value)) return 0;
  if (/(?:他|她|朋友|同事|老板|对方|妈妈|爸爸)(?:们)?[^,，。]{0,10}(?:被|遭到|挨了)|跟这事无关|另外一件事|另一件事|另一边|另外[,，]/.test(value)) return 0;
  const positive = helped.test(value);
  const negative = cost.test(value.replace(/没(?:有)?(?:生气|不满|怪我|嫌我|责怪|拒绝|尴尬|不高兴|为难|影响|嘲笑|反对)/g, ""));
  return positive !== negative ? positive ? 1 : -1 : 0;
}

// A full stop is common between an action and the recipient's reply.
// Only a direct response, or an explicit result, can extend the citation.
export function replyToAction(first: string, second: string) {
  if (second.length > 96 || hearsay.test(second)) return 0;
  const text = fold(second);
  const match = reply.exec(text), speaker = match?.[1];
  if (speaker && !/^(?:他|她|对方)$/.test(speaker) && !first.includes(speaker)) return 0;
  const direct = speaker && /^(?:反而|却|还|也|当场|直接|很快|果然|真的|并|居然|竟然|主动){0,3}(?:帮我|替我|给我|提醒我|指出了|发现了|找出了|没有|没|表示|接受了|采纳了|生气了|拒绝了我|批评了我|很理解|很耐心|很爽快)/.test(text.slice(match[0].length));
  if (!direct && !/^(?:结果|后来|没想到|后面)(?:反而|还|却|真的|果然)?(?:省了|少了|解决了|顺利|被|挨了|白忙|累坏了|更累了)/.test(text)) return 0;
  return response(text);
}

export function inspectAction(line: ReflectionLine): Action | null {
  if (line.text.length < 5 || line.text.length > 200 || hearsay.test(line.text)) return null;
  const text = fold(line.text);
  if (hesitation.test(text)) return { scene: sharing, line, role: "hesitation", side: -1, effect: 0 };
  const forecasted = forecast.test(text) && prediction.test(text.replace(/会议|会场|会议室|例会|开会|组会|会上|周会|晨会/g, "")) && !negatedBelief.test(text);
  const fact = line.fact && fold(line.fact);
  for (const scene of scenes) {
    if (!scene.context.test(text)) continue;
    if (scene === sharing && /红包|快递|快照|微信消息|工资|短信|包裹/.test(text)) continue;
    if (forecasted && scene.anticipated.test(text) && !otherActor.test(text) &&
        !/(?<![向和跟对给请找让])(?:他|她|同事|朋友|父母|妈妈|爸爸|领导|别人)(?:也|一直|很|都)?(?:害怕|担心|以为|觉得|认为|说|告诉我)/.test(text)) {
      return { scene, line, role: "forecast", side: 1, effect: 0 };
    }
    if (notReal.test(fact || text)) continue;
    const sample = fact || text;
    if (!scene.context.test(sample)) continue;
    const tried = scene.acted.exec(sample);
    const alternative = scene.other.exec(sample);
    if (!tried && !alternative) continue;
    if (tried && alternative && (tried.index < alternative.index || tried.index >= alternative.index + alternative[0].length)) continue;
    const match = alternative || tried;
    const before = sample.slice(0, match.index);
    const rest = sample.slice(match.index + match[0].length);
    // A colleague asking *me* to help is a context, not my act of asking.
    if (scene === help && invited.test(before + match[0])) continue;
    if (actorMention(before, line.excluded) || /(?:想|会|打算|希望|应该|准备|可能|也许|即将|计划|差点|明天|下次|要不要|不敢|没敢|不能|没有|还没|并未|不愿意)(?:把.{0,12})?$/.test(before)) continue;
    if (!alternative && /(?:没(?:有|能|敢)?|未(?:能)?|不曾|不会|不愿意|不想)(?:向.{1,8}|把.{0,10}|再|真的)?$/.test(before)) continue;
    const effect = alternative ? 0 : response(rest);
    if (!alternative && !effect && !/了|过|后|这次|今天|昨天|那天|当时|还是|终于|主动|直接|最后|试着|当场|这回|后来/.test(sample.slice(0, match.index + match[0].length))) continue;
    if (!fact) {
      // factClause intentionally rejects clauses beginning with a third
      // person. Permit only a concrete request to me or a verified response.
      const pieces = before.split(",");
      const incoming = scene === request && pieces.length >= 2 && invited.test(pieces[0]) && /我/.test(pieces.at(-1));
      const feedback = effect !== 0 && reply.test(rest.slice(rest.indexOf(",") + 1));
      const start = incoming ? sample.slice(sample.indexOf(",") + 1) : sample;
      // "和妈妈说出了…" is first-person speech to a recipient; the shorter
      // substring "妈妈说" alone would incorrectly mark it as hearsay.
      const direct = start
        .replace(/(?:同事|朋友|领导|老板|客户)的(?=临时请求|请求|临时安排)/, "")
        .replace(/(?:和|跟|向|对)(?:妈妈|爸爸|爸妈|朋友|家人|男朋友|女朋友|爱人|老公|老婆)(?=说出|说了|讲了|表达了)/, "");
      if (!feedback && !incoming && direct === start) continue;
      const action = direct.split(",").filter(part => !reply.test(part)).join(",");
      if (!factClause(action) || !action.includes(match[0])) continue;
    }
    if (!alternative && !effect && line.reply) {
      return { scene, line: { ...line, source: line.reply.source }, role: "act", side: 1, effect: line.reply.effect };
    }
    return { scene, line, role: "act", side: alternative ? -1 : 1, effect };
  }
  return null;
}
