import { journalSentences, subjectKeys } from "./connection-language";
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";
import { foldTerm as fold, linkReason, type EventRelations } from "./memory-relations";
import type { MemoryItem, MemoryQuery, MemorySource } from "./shared-memory";
import type { readingPolicy } from "./reading-feedback";

type Ranked = { item: MemoryItem; score: number; continuity: number; mention: boolean; reason?: string };
export type WritingScope = {
  recentStart: string;
  limit: number;
  score: (item: MemoryItem) => number;
  required: (item: MemoryItem) => boolean;
  policy?: ReturnType<typeof readingPolicy>;
  relations: EventRelations;
};

const session = (s: MemorySource) => s.filePath + "#" + (s.sessionIndex ?? 0);
const clarification = /误[解会]|澄清|解释|说开了|说清楚|讲清楚|没(?:有)?那个意思|和好了|道歉|聊开了/u;
const outcome = /回复|回应|答复|回信|回了消息|有了?(?:结果|进展|下文|消息)|终于|总算|搞定|解决了|通过了|批下来|没通过|拒绝了|取消了|改主意|定下来了|完成了/u;
const reference = /(?:昨天|前天|之前|前几天|上次).{0,10}(?:说|提|聊|谈|问|担心|约|那)|那件事|上回的|接着|后来/u;
const interpretation = /误[解会]|想[偏错]了|没听懂|不明白|曲解|误读|分歧|矛盾|冲突|争[执吵]|闹别扭|冷战|看不起|不(?:太|够|能|肯|愿意)?(?:相信|认同|理解|认可|尊重|信任|支持|重视|在乎)|没(?:有)?(?:懂我|理解|认可|看见)|被忽视/u;
const feeling = /担心|难过|伤心|委屈|生气|失望|不满|在意|难受|沮丧|气愤|害怕/u;
const pending = /还没|尚未|等待|等.{0,8}(?:消息|通知|回复)|打算|计划|申请|准备|担心|不确定/u;

// A name elsewhere in a long answer must not turn every event with that
// person into a continuation. Look near the cue, within one answer only.
function continuationCues(text: string, names: string[]) {
  const cues: { name?: string; clarification: boolean; outcome: boolean; subjects: Set<string> }[] = [];
  for (const answer of text.split("\n")) {
    let previous = "";
    for (const part of journalSentences(answer)) {
      const line = fold(part);
      const explain = clarification.test(line), progress = outcome.test(line);
      if (explain || progress || reference.test(line)) {
        const here = names.filter(name => line.includes(name));
        const nearby = here.length ? here : names.filter(name => previous.includes(name));
        cues.push({ name: nearby.length === 1 ? nearby[0] : undefined, clarification: explain,
          outcome: progress, subjects: subjectKeys(line, names) });
      }
      previous = (previous + line).slice(-100);
    }
  }
  return cues;
}

// Pick an actual passage, even when the relevant sentence is past the
// beginning of a long diary. Never take raw answers or reconstruct a day
// from the unfiltered index.
function diaryPassage(item: MemoryItem, names: string[], subjects: Set<string>, cues: ReturnType<typeof continuationCues>, sameDay: string[]) {
  const lines = [...journalSentences(item.text)].filter(Boolean);
  const covered = (line: string) => sameDay.some(t => fold(t).includes(fold(line).replace(/[。！？.!?]$/u, "")));
  let best = -1, high = 0;
  for (const [i, line] of lines.entries()) {
    const text = fold(line);
    const shared = [...subjectKeys(line, names)].filter(k => subjects.has(k)).length;
    const matched = names.filter(name => text.includes(name));
    const cue = cues.find(c => c.name && (matched.includes(c.name) ||
      (!matched.length && i > 0 && fold(lines[i - 1]).includes(c.name))));
    const adjacent = cue && (cue.clarification && (interpretation.test(line) || feeling.test(line)) || cue.outcome && pending.test(line));
    const strength = Math.min(6, shared) + (matched.length ? 2 : 0) + (adjacent ? 4 : 0);
    if (strength > high && !covered(line)) { high = strength; best = i; }
  }
  if (best < 0) return null;
  // Keep the neighbouring sentence for a pronoun or a reason given just after the event.
  const excerpt = lines.slice(Math.max(0, best - 1), best + 2).join("\n");
  return { excerpt, strength: high };
}

export function selectWritingMemories(eligible: MemoryItem[], query: MemoryQuery, scope: WritingScope) {
  const { recentStart, limit, policy, required, score, relations } = scope;
  const text = fold(query.text);
  const start = localDateString(addLocalDays(parseLocalDate(query.asOf), -3));
  const eventOf = (item: MemoryItem) => !item.revision && item.id.startsWith("event:") ? relations.events.get(item.id.slice(6)) : undefined;
  const matchedNames = new Set<string>();
  const namesByEvent = new Map<string, string[]>();
  for (const item of eligible) {
    const event = eventOf(item);
    if (!event) continue;
    const names = (relations.names.get(event.id) ?? []).filter(name => text.includes(name));
    namesByEvent.set(item.id, names);
    for (const name of names) matchedNames.add(name);
  }
  // Short original entries may have no event metadata. A form of address
  // directly next to a speech verb can still locate a passage in the diary.
  for (const match of text.matchAll(/([小老阿]\p{Script=Han})(?=(?:今天|后来|终于|刚才)?(?:说|解释|回复|告诉我|跟我|和我|澄清|道歉))/gu)) {
    matchedNames.add(match[1]);
  }
  const names = [...matchedNames];
  const cues = continuationCues(query.text, names);
  const subjects = subjectKeys(query.text, names);
  const bySession = new Map<string, string[]>();
  for (const item of eligible) if (eventOf(item)) {
    for (const source of item.sources) {
      const key = session(source);
      if (!bySession.has(key)) bySession.set(key, []);
      bySession.get(key).push(item.text);
    }
  }
  const ranked: Ranked[] = [];
  const seeds = new Set<string>();
  const byEvent = new Map<string, MemoryItem>();
  for (let item of eligible) {
    if (item.status === "paused" || !item.text.trim()) continue;
    const direct = required(item);
    const recent = item.end >= recentStart && item.end >= start;
    const event = eventOf(item);
    if (event) byEvent.set(event.id, item);
    const diary = !item.revision && item.id.startsWith("diary:") && item.kind === "experience";
    let weight = score(item);
    let matched = namesByEvent.get(item.id) ?? [];
    let focus = item.text;
    if (diary) {
      const sameDay = item.sources.flatMap(s => bySession.get(session(s)) ?? []);
      if (!direct && sameDay.length && (!recent || policy?.dates.has(item.end))) continue;
      const passage = diaryPassage(item, names, subjects, cues, sameDay);
      if (sameDay.length && !direct && !passage) continue;
      if (passage) {
        focus = passage.excerpt;
        matched = names.filter(name => fold(focus).includes(name));
        weight = Math.max(score({ ...item, text: focus, topics: [] }), passage.strength);
        item = { ...item, text: focus, sources: item.sources.map(s => ({ ...s, text: focus })) };
      }
    }
    if (!direct && item.kind !== "preference" && (!text || weight < 2)) continue;
    let continuity = 0;
    let reason: string | undefined;
    const keys = event || diary ? subjectKeys(focus, names) : new Set<string>();
    const shared = [...keys].some(key => subjects.has(key));
    const namedSubject = event && relations.byEvent.get(event.id)?.some(track =>
      track.title.length >= 2 && text.includes(fold(track.title)));
    if (recent && item.origin === "journal" && (event || diary) && item.status !== "resolved") {
      const thought = event?.traces?.some(t => ["thought", "judgment"].includes(t.kind));
      const emotion = event?.traces?.some(t => t.kind === "emotion") || feeling.test(focus);
      const open = item.kind === "commitment" || ["planned", "ongoing", "blocked", "uncertain"].includes(event?.status);
      for (const cue of cues) {
        const sameName = cue.name && matched.includes(cue.name);
        const common = [...cue.subjects].filter(key => keys.has(key)).length;
        if (!sameName && !common) continue;
        const fit = cue.clarification
          ? (interpretation.test(focus) ? 5 : 0) + (thought ? 2 : 0) + (emotion ? 2 : 0)
          : cue.outcome && (open || pending.test(focus)) ? 5 : 0;
        // Recency and a person are retrieval hints, never a claim of identity.
        if (!common && !fit) continue;
        const strength = (sameName ? 2 : 0) + fit + Math.min(5, common * 2);
        if (strength > continuity) {
          continuity = strength;
          reason = cue.clarification && fit ? "可能的前情 · 当时的想法或感受" :
            cue.outcome && fit ? "可能的前情 · 此前还在等待进展" : "可能的前情 · 提到了相同的事情";
        }
      }
    }
    if (event && (direct || namedSubject || continuity >= 5)) seeds.add(event.id);
    const mention = query.purpose === "follow-up" && !item.hypothesis && item.kind !== "preference" &&
      item.status !== "resolved" && item.sources.length > 0 && !!(shared || namedSubject || continuity >= 5);
    ranked.push({ item, score: direct ? weight + 1000 : weight, continuity, mention, reason });
  }
  // Expand once from a strong match. An inferred link is background only.
  // Never recover a source that failed the original scope/feedback checks.
  const existing = new Map(ranked.map(row => [row.item.id, row]));
  for (const [id, link] of relations.related(seeds, "both", policy)) {
    const item = byEvent.get(id);
    if (!item || !item.text.trim()) continue;
    const manual = link.type === "thread" || link.type === "outcome";
    if (!manual && item.kind !== "commitment" && item.status !== "resolved") continue;
    const row = existing.get(item.id);
    if (row?.continuity) continue;
    const strength = manual ? 6 : 3;
    if (row) {
      row.continuity = strength;
      row.reason = linkReason(link.type);
    } else ranked.push({ item, score: strength, continuity: strength, mention: false, reason: linkReason(link.type) });
  }
  const rank = (a: Ranked, b: Ranked) => b.score - a.score || b.item.end.localeCompare(a.item.end);
  ranked.sort(rank);
  const selected: MemoryItem[] = [];
  const seen = new Set<string>(), seenText = new Set<string>(), sources = new Set<string>();
  function take(rows: Ranked[], count: number) {
    for (const { item, reason, mention } of rows) {
      if (count <= 0 || selected.length >= limit) break;
      const key = item.end + "|" + fold(item.text);
      if (seen.has(item.id) || seenText.has(key)) continue;
      const refs = [...item.sources, ...item.counterSources].map(s => s.id.replace(/^event:/, ""));
      if (policy && refs.some(id => policy.separatedFrom(sources, id))) continue;
      seen.add(item.id);
      seenText.add(key);
      for (const id of refs) sources.add(id);
      const control = item.kind === "preference" || !!item.revision;
      selected.push({ ...item, use: control ? "control" : mention ? "mention" : "background",
        reason: item.revision ? "你的修正" : item.kind === "preference" ? "已确认偏好" :
          reason ?? (item.status === "resolved" ? "已经结束，不再催问" : "与当前回答相关") });
      count--;
    }
  }
  take(ranked.filter(row => required(row.item)), limit);
  const preferences = ranked.filter(row => row.item.kind === "preference");
  take(preferences, query.preferencesOnly ? limit : 2);
  const rest = limit - selected.length;
  const share = Math.ceil(rest / 3);
  const continuation = ranked.filter(row => row.continuity > 0).sort((a, b) =>
    b.continuity - a.continuity || b.item.end.localeCompare(a.item.end) || rank(a, b));
  // Give different recent days a chance before spending all the slots on one day.
  const perDay = new Map<string, number>();
  const rounds = continuation.map(row => {
    const round = perDay.get(row.item.end) ?? 0;
    perDay.set(row.item.end, round + 1);
    return { row, round };
  });
  take(rounds.sort((a, b) => a.round - b.round).map(r => r.row), share);
  take(ranked.filter(row => row.item.end >= recentStart), Math.round(rest / 3));
  take(ranked.filter(row => row.item.end < recentStart), Math.floor(rest / 3));
  take(ranked, limit);
  return selected;
}
