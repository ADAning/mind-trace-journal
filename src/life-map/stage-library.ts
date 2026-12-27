import { localDateString, parseLocalDate } from "../date-utils";
import { memoryEntityKey, normalizeLongMemory, type LongMemory } from "../long-memory";
import { buildLibrary, type HistorySource, type JournalSource, type MapLibrary, type Trace } from "./model";

type Mention = { kind: string; name: string };
export type StageLibrary = MapLibrary & {
  projects: Set<string>;
  events: Map<string, { record: Trace; ids: Set<string> }[]>;
  cues: Map<string, Set<string>>;
  ignored: number;
};
export const sessionKey = (row: Pick<JournalSource, "filePath" | "sessionIndex">) => JSON.stringify([row.filePath, row.sessionIndex ?? 0]);
export const normalizeName = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
const subjectId = (kind: string, name: string) =>
  (kind === "person" || kind === "group" ? "person" : kind === "place" ? "place" : "theme") + ":" + normalizeName(name);

export function includesTerm(text: string, term: string) {
  if (!term) return false;
  const word = /[a-z0-9_]/;
  for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + 1)) {
    if (word.test(term[0]) && word.test(text[at - 1] ?? "")) continue;
    if (word.test(term.at(-1)) && word.test(text[at + term.length] ?? "")) continue;
    return true;
  }
  return false;
}

/** A day may include unrelated events. Use the event's own entities or an
 * exact name in its text, never a tag it merely shares with the journal. */
export function eventsFor(library: StageLibrary, source: JournalSource, id = "") {
  const events = library.events.get(sessionKey(source)) ?? [];
  if (!id) return events.map(item => item.record);
  const name = normalizeName(library.subjects.get(id)?.name ?? "");
  return events.filter(({ record, ids }) => ids.has(id) ||
    (name.length >= 2 && includesTerm(normalizeName([record.title, record.summary].join(" ")), name)))
    .map(item => item.record);
}

// Reuse specific names from eligible entries for later quick notes. A name
// shared by a person and a place cannot be disambiguated from a literal hit.
function knownMentions(traces: Map<string, Mention[]>, sessions: Map<string, JournalSource>) {
  const names = new Map<string, Mention>();
  const ambiguous = new Set<string>();
  const collect = (item: Mention) => {
    const token = normalizeName(item.name);
    if (token.length < 2 || token.length > 40 || /^(?:公司|家里|工作|最近|自己|朋友|家人|同事|老师|生活|项目|活动|日常|状态|日记|对方|未知|其他|大家|身体|情绪|今天)$/u.test(token)) return;
    if (!names.has(token)) names.set(token, item);
    else if (item.kind !== "theme" && names.get(token).kind !== item.kind) ambiguous.add(token);
  };
  for (const elements of traces.values()) for (const item of elements) {
    if (["person", "group", "place", "project", "product", "activity"].includes(item.kind)) collect(item);
  }
  for (const source of sessions.values()) {
    for (const name of source.themes ?? []) if (typeof name === "string") collect({ name, kind: "theme" });
  }
  const initials = new Map<string, string[]>();
  for (const token of names.keys()) {
    if (ambiguous.has(token)) continue;
    const first = Array.from(token)[0];
    if (!initials.has(first)) initials.set(first, []);
    initials.get(first).push(token);
  }
  const find = (text: string, add: (entry: Mention) => void) => {
    const value = normalizeName(text);
    for (const initial of new Set(value)) {
      for (const token of initials.get(initial) ?? []) if (includesTerm(value, token)) add(names.get(token));
    }
  };
  return { find, ambiguous };
}

// Plain quick notes have no event extraction. A literal cue can fill that
// gap locally. The reader will still show exactly what the user wrote.
const vocabulary: [string, RegExp][] = [
  ["职业方向", /职业方向|职业规划|职业选择|职业发展|职业道路|职业转型|职业生涯/],
  ["换工作", /换(?:一份|一份新|份|个|一家)?工作|找工作|跳槽|投简历|面试|辞职|离职|转岗|转行/],
  ["工作与生活", /工作和生活|工作与生活|工作稳定性|工作的稳定性|工作节奏|稳定的工作|工作时间|弹性工作/],
  ["个人项目", /个人项目|自己的项目|独立开发|自己的产品|独立产品|副业项目|业余项目/],
  ["编程", /写代码|写程序|编程|代码重构|重构代码|开发插件|写插件/],
  ["搬家", /搬家|租房|看房|搬到新家|搬进新家|换城市|换个城市/],
  ["读书", /看书|读书|读完了?.{0,4}本书|看完了?.{0,4}本书|读了.{0,4}页/],
  ["跑步", /跑步|跑了.{0,5}公里|晨跑|夜跑|慢跑|马拉松|跑团|跑鞋/],
  ["骑行", /骑行|骑车|骑自行车|骑了.{0,5}公里/],
  ["散步", /散步|散了.{0,4}步|遛弯|走路回家/],
  ["摄影", /摄影|拍照|拍了.{0,5}照片|胶卷|相机/],
  ["画画", /画画|画了.{0,5}画|水彩|写生|画室|素描/],
  ["写作", /写作|写文章|写稿|投稿|写小说|写了.{0,5}字/],
  ["练琴", /练琴|钢琴|小提琴|大提琴|吉他|琴房/],
  ["做饭", /做饭|下厨|做菜|烘焙|做了.{0,3}饭/],
  ["游泳", /游泳|游了.{0,5}米/],
  ["爬山", /爬山|登山|徒步/],
  ["旅行", /旅行|旅游|自驾游|自由行/],
  ["加班", /加班|赶工/],
  ["睡眠", /睡眠|失眠|熬夜|早起|早睡|睡不着|睡得|午睡/],
  ["休息", /休息|放空|歇一会|歇一歇|什么都没做/],
  ["学习", /自学|复习|备考|上课|学习计划/],
  ["论文", /论文|答辩/],
  ["健身", /健身|力量训练|撸铁/],
  ["球类运动", /打了?.{0,5}球|踢球|踢足球/],
  ["朋友聚会", /朋友聚会|老朋友|老同学|重逢|聚餐/]
];
export function literalMentions(text: string, add: (kind: string, name: string, cue?: string) => void) {
  if (!text.trim()) return;
  for (const [name, pattern] of vocabulary) {
    const matched = pattern.exec(text);
    if (matched) add("activity", name, matched[0]);
  }
  for (const match of text.matchAll(/(?:^|[\s，。？！,、]|今天|早上|下午|晚上|跟|陪|和|约|同|认识了|偶遇|见到|找|见了|遇到|给|带着|关于|联系了|朋友|同事)(妈妈|爸爸|爷爷|奶奶|姥姥|姥爷|外婆|外公|爸妈|姐姐|哥哥|妹妹|弟弟|儿子|女儿|爱人|[小阿老][陈李王张周杨刘赵吴林郭何黄钱孙朱方许江沈陆宁郑冯宋曹唐徐高罗马苏胡秦于卢齐杜肖谢邹钟余白黎云欣宇明东南北冬夏秋青安禾桐森辰新远川岚晓文源然乔])/gu)) {
    add("person", match[1]);
  }
  const projects = text.replace(/今天|负责|完成|发布|接手|担心|参与|开始做|在做|准备|关于|想做|推进|重启|交付|继续做|着手做|重构|开发|修改|做了|我的|把|给/gu, " ");
  for (const match of projects.matchAll(/(?:^|[\s，。？！,、])([a-zA-Z0-9_-]{2,18}|[\p{Script=Han}]{2,6})(项目|工作室|插件)/gu)) {
    if (!/^(?:有个|个人|自己|这次|公司|之前|上个|这个|那个|新的|一个|还有|工作|主要|整个|我们|我想|我在|我和|我又)|[的了在个做开写交把]$/u.test(match[1])) {
      add("project", match[1] + match[2]);
    }
  }
  for (const match of text.matchAll(/《([^《》\n]{2,20})》/gu)) add("theme", "《" + match[1] + "》");
}

/** Use the same canonical subjects in both the time and network views.
 * Keep exact session objects: raw answers and resolved highlights are deliberately
 * non-enumerable and must not be copied into model input or persistent state. */
export function stageLibrary(snapshot: HistorySource, memory?: LongMemory, today = localDateString(new Date())): StageLibrary {
  const groups = normalizeLongMemory(memory).groups;
  const aliases = new Map(groups.flatMap(group => group.members.map(key => [group.kind + "/" + key, group] as const)));
  const sessions = new Map<string, JournalSource>();
  const events: StageLibrary["events"] = new Map();
  const traces = new Map<string, Mention[]>();
  const projects = new Set<string>();
  const cues = new Map<string, Set<string>>();
  const canonical = (kind: string, name: string) => {
    const alias = aliases.get("entity/" + memoryEntityKey({ name, kind }));
    return { label: alias?.label ?? name, type: alias?.members[0]?.split(":")[0] ?? kind };
  };
  const noteCue = (kind: string, name: string, cue: string) => {
    const id = subjectId(kind, name);
    if (kind === "project" || kind === "product") projects.add(id);
    if (!cues.has(id)) cues.set(id, new Set());
    cues.get(id).add(cue);
  };
  for (const entry of snapshot.entries ?? []) {
    if (!entry?.filePath || !parseLocalDate(entry.date) || entry.date > today || entry.eventState === "invalid") continue;
    const key = sessionKey(entry);
    if (!sessions.has(key)) sessions.set(key, entry);
  }
  for (const record of snapshot.eventRecords ?? []) {
    if (!record?.filePath) continue;
    const key = sessionKey(record);
    const source = sessions.get(key);
    if (!source || record.date && source.date !== record.date) continue;
    if (!traces.has(key)) traces.set(key, []);
    const elements = record.elements?.length ? record.elements : (record.arguments ?? []).map(a => a?.entity);
    const ids = new Set<string>();
    for (const item of elements) {
      if (typeof item?.name !== "string" || !item.name.trim() || typeof item.kind !== "string") continue;
      traces.get(key).push(item);
      const { type, label } = canonical(item.kind, item.name);
      ids.add(subjectId(type, label));
    }
    if (record.title?.trim() || record.summary?.trim()) {
      if (!events.has(key)) events.set(key, []);
      events.get(key).push({ record, ids });
    }
  }
  const records: HistorySource["eventRecords"] = [];
  const entries: JournalSource[] = [];
  const known = knownMentions(traces, sessions);
  for (const [key, source] of sessions) {
    const seen = new Set<string>();
    const elements: Mention[] = [];
    const add = (kind: string, name: string, cue = name) => {
      const { label, type } = canonical(kind, name);
      noteCue(type, label, cue);
      if (seen.has(subjectId(type, label))) return;
      seen.add(subjectId(type, label));
      elements.push({ kind: type, name: label });
    };
    for (const e of traces.get(key) ?? []) add(e.kind, e.name);
    const themes = (source.themes ?? []).filter(t => typeof t === "string" && t.trim()).map(theme => {
      const label = aliases.get("theme/" + theme)?.label ?? theme;
      noteCue("theme", label, theme);
      return label;
    });
    const tagged = new Set([...themes, ...elements.map(e => e.name)].map(normalizeName));
    if (!tagged.size || !traces.get(key)?.length) {
      const text = source.answerTexts?.length ? source.answerTexts.join("\n") : source.diary ?? "";
      known.find(text, ({ name, kind }) => {
        const label = kind === "theme" ? aliases.get("theme/" + name)?.label ?? name : name;
        add(kind, label, name);
        tagged.add(normalizeName(label));
      });
      literalMentions(text, (kind, name, cue = name) => {
        if (known.ambiguous.has(normalizeName(name))) return;
        const label = kind === "person" || kind === "project" ? name : aliases.get("theme/" + name)?.label ?? name;
        if (!tagged.has(normalizeName(label))) add(kind, label, cue);
      });
    }
    entries.push({ date: source.date, filePath: source.filePath, sessionIndex: source.sessionIndex, themes, diary: source.diary });
    if (elements.length) records.push({ filePath: source.filePath, sessionIndex: source.sessionIndex, elements });
  }
  const library = buildLibrary({ entries, eventRecords: records });
  for (const row of library.rows) row.source = sessions.get(sessionKey(row.source));
  return { ...library, projects, cues, events, ignored: snapshot.ignoredFiles ?? 0 };
}
