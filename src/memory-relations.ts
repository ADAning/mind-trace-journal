import { memoryEntityKey, type LongMemory, type MemoryFollowup } from "./long-memory";
import { parseLocalDate } from "./date-utils";
import type { readingPolicy } from "./reading-feedback";

type Entity = { name: string; kind: string };
type Event = {
  id: string; date: string; time?: string; status?: string; dirty?: boolean;
  elements?: Entity[]; arguments?: { entity?: Entity }[];
  traces?: { kind?: string; evidence?: string }[];
};
type Policy = ReturnType<typeof readingPolicy>;
type LinkKind = "thread" | "outcome" | "alias" | "project";
type Track = { key: string; title: string; type: LinkKind; ids: Set<string> };
export type MemoryLink = { type: LinkKind; from: string; title: string };
export const foldTerm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
const generic = /^(?:自己|我们|对方|别人|大家|朋友|同事|同学|客户|家人|公司|部门|今天|昨天|明天|最近|现在|之前|后来|工作|生活|日常|其他|心情|情绪|感受|想法|项目|事情|问题|日记|记录|活动|任务|计划|方案|产品|比赛|考试|申请|会议|这件事|这个项目|那个项目|工作项目|个人项目)$/u;
const specific = (name: string) => typeof name === "string" && foldTerm(name).length >= 2 && !generic.test(foldTerm(name));
const priority: Record<LinkKind, number> = { outcome: 4, thread: 3, alias: 2, project: 1 };

/** Alias membership is typed. A person, a product and a theme that share
 * the same label must not become interchangeable across readers. */
export function memoryAliases(memory?: Partial<LongMemory>) {
  const entities = new Map<string, { key: string; title: string; terms: string[]; kind: string }>();
  const themes = new Map<string, { title: string; terms: string[] }>();
  for (const group of memory?.groups ?? []) {
    if (typeof group?.label !== "string" || !group.label.trim() || !Array.isArray(group.members)) continue;
    const title = group.label.trim();
    if (group.kind === "theme") {
      const alias = { title, terms: [title, ...group.members] };
      for (const key of group.members) themes.set(key, alias);
    } else if (group.kind === "entity") {
      const terms = [title, ...group.members.map(m => m.slice(m.indexOf(":") + 1))];
      const alias = { key: group.id || title, title, terms, kind: group.members[0]?.split(":")[0] };
      for (const key of group.members) entities.set(foldTerm(key), alias);
    }
  }
  const entity = (e: Entity) => entities.get(foldTerm(memoryEntityKey(e)));
  return { entity, themes };
}

/** A local inverted index, not new evidence. A person or feeling is a
 * search term, never an edge. Only explicit links and distinctive subjects
 * can point to another event. No transitive expansion across subjects. */
export function eventRelations<T extends Event>(records: T[], memory: Partial<LongMemory> | undefined,
    asOf: string, policy?: Policy) {
  const events = new Map<string, T>(), ambiguous = new Set<string>();
  const byEvent = new Map<string, Track[]>(), tracks = new Map<string, Track>();
  const aliases = memoryAliases(memory);
  const names = new Map<string, string[]>();
  const topics = new Map<string, string[]>();
  const attach = (id: string, type: LinkKind, key: string, title: string) => {
    if (!events.has(id)) return;
    const token = type + ":" + key;
    if (!tracks.has(token)) tracks.set(token, { key: token, type, title, ids: new Set() });
    const track = tracks.get(token);
    if (track.ids.has(id)) return;
    track.ids.add(id);
    if (!byEvent.has(id)) byEvent.set(id, []);
    byEvent.get(id).push(track);
  };
  for (const event of records) {
    if (!event?.id || !event.date || !parseLocalDate(event.date) || event.date > asOf || event.dirty || policy?.isPaused(event.id)) continue;
    if (events.has(event.id)) ambiguous.add(event.id);
    events.set(event.id, event);
  }
  for (const id of ambiguous) events.delete(id);
  for (const thread of memory?.threads ?? []) {
    if (typeof thread?.title !== "string" || !thread.title.trim() || !Array.isArray(thread.eventIds)) continue;
    for (const id of thread.eventIds) attach(id, "thread", thread.id || thread.title, thread.title.trim());
  }
  const followups = new Map<string, MemoryFollowup>();
  for (const follow of memory?.followups ?? []) {
    const from = events.get(follow.eventId), to = events.get(follow.outcomeId);
    if (!from || !follow.date || !parseLocalDate(follow.date) || follow.date > asOf || follow.date < from.date) continue;
    if (follow.outcomeId && (!to || to.id === from.id || to.date > follow.date ||
        to.date < from.date || (to.date === from.date && to.time && from.time && to.time < from.time) ||
        policy?.separated([from.id, to.id]))) continue;
    followups.set(from.id, follow);
    if (!to || !["ongoing", "resolved"].includes(follow.status)) continue;
    attach(from.id, "outcome", from.id, "");
    attach(to.id, "outcome", from.id, "");
  }
  for (const [id, record] of events) {
    const words = new Set<string>(), named = new Set<string>();
    const entities = [...(record.elements ?? []), ...(record.arguments ?? []).map(a => a?.entity)];
    for (const entity of entities) {
      if (!entity?.kind || typeof entity.name !== "string" || !entity.name.trim()) continue;
      const key = foldTerm(memoryEntityKey(entity)), alias = aliases.entity(entity);
      const terms = alias?.terms ?? [entity.name];
      for (const term of terms) {
        if (!specific(term)) continue;
        words.add(term);
        if (["person", "project", "product", "organization"].includes(entity.kind)) named.add(foldTerm(term));
      }
      if (alias && ["activity", "project", "product"].includes(entity.kind)) attach(id, "alias", alias.key, alias.title);
      else if (["project", "product"].includes(entity.kind) && specific(entity.name))
        attach(id, "project", key, entity.name);
    }
    for (const track of byEvent.get(id) ?? []) if (track.type === "thread") words.add(track.title);
    names.set(id, [...named]);
    topics.set(id, [...words]);
  }
  function related(ids: Iterable<string>, direction: "earlier" | "later" | "both" = "both", rules = policy) {
    const found = new Map<string, MemoryLink>();
    const seeds = new Set(ids);
    // Visit each track once even when a whole period contains the same project.
    const visited = new Set<string>();
    for (const from of seeds) {
      if (rules?.isPaused(from)) continue;
      for (const track of byEvent.get(from) ?? []) {
        if (direction === "both" && !rules?.dates.size && visited.has(track.key)) continue;
        visited.add(track.key);
        for (const id of track.ids) {
          if (seeds.has(id) || rules?.isPaused(id) || rules?.separated([from, id])) continue;
          const date = events.get(id).date, anchor = events.get(from).date;
          if (direction === "earlier" && date >= anchor || direction === "later" && date <= anchor) continue;
          const prior = found.get(id);
          if (!prior || priority[track.type] > priority[prior.type])
            found.set(id, { from, type: track.type, title: track.title });
        }
      }
    }
    return found;
  }
  const matches = (source: Event[], state: Partial<LongMemory> | undefined, cutoff: string) =>
    !policy && source === records && state === memory && asOf === cutoff;
  return { events, ambiguous, names, topics, byEvent, followups, related, matches, aliases };
}

export type EventRelations = ReturnType<typeof eventRelations>;
export function linkReason(type: LinkKind) {
  return ({ thread: "你关联的事情脉络", outcome: "你标记的进展", alias: "你归并的事项，需核对", project: "同名项目，需核对" })[type];
}
