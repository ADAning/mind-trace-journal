import { localDateString, parseLocalDate } from "./date-utils";
import { memoryEntityKey, type LongMemory } from "./long-memory";
import { questionMatcher, readingSignals } from "./seeing-related";
import type { SeeingSource } from "./seeing-discoveries";

type RecordLink = { key: string; title: string; type: "thread" | "alias" | "contrast"; side?: number };
type Reading = {
  event: any; names: string[]; excluded: string[]; text: string;
  signals: ReturnType<typeof readingSignals>; links: RecordLink[];
};
export type SeeingFollowup = {
  id: string; path: string; sources: SeeingSource[]; since: string;
  /** Local verification only, never added to the new version or the editor. */
  anchors?: SeeingSource[];
};
const list = (v: unknown): any[] => Array.isArray(v) ? v : [];
const clean = (v: unknown) => typeof v === "string" ? v.trim() : "";

/** Raw events stay intact. User-created threads and aliases only add keys to the in-memory index. */
export function linkedReadings(records: any[], memory: LongMemory | undefined, names: (event) => string[]): Reading[] {
  const threads = new Map<string, RecordLink[]>();
  for (const thread of memory?.threads ?? []) {
    if (!thread.title.trim()) continue;
    for (const id of thread.eventIds) {
      if (!threads.has(id)) threads.set(id, []);
      threads.get(id).push({ key: "thread:" + thread.id, title: thread.title.trim(), type: "thread" });
    }
  }
  const groups = new Map<string, RecordLink>();
  for (const group of memory?.groups ?? []) {
    if (group.kind !== "entity" || !group.label.trim()) continue;
    for (const member of group.members) {
      if (/^(?:activity|project):/.test(member)) groups.set(member, { key: "alias:" + group.id, title: group.label.trim(), type: "alias" });
    }
  }
  return records.map(event => {
    const entities = [...list(event.elements), ...list(event.arguments).map(a => a?.entity)].filter(e => e?.kind && clean(e.name));
    const excluded = entities.filter(e => ["person", "place", "organization"].includes(e.kind)).map(e => clean(e.name));
    const links = [...(threads.get(event.id) ?? []), ...new Set(entities.map(e => groups.get(memoryEntityKey(e))).filter(Boolean))];
    const text = [event.title, event.summary].map(clean).join(" ");
    const signals = ["planned", "uncertain"].includes(event.status) ? [] : readingSignals(text);
    const titles = [...new Set([...names(event), ...links.map(l => l.title)])];
    for (const { title, side } of signals) links.push({ key: "contrast:" + title, title, type: "contrast", side });
    // An explicitly named activity can supply the context even when it is not in the phrase list.
    if (!["planned", "uncertain"].includes(event.status)) {
      const missed = event.status === "blocked" || /没(?:有|能|去|再)?(?:完成|参加|坚持|赶上|做好|去|动手|到场|做到)|中途放弃|临时取消|未能|没去成/u.test(text);
      const done = event.status === "resolved" || /完成了|参加了|坚持到|亲自去了|终于去了|按时到场|做到了|顺利结束|如期出发/u.test(text);
      if (missed !== done) {
        for (const title of names(event)) links.push({ key: "activity:" + title, title, type: "contrast", side: missed ? -1 : 1 });
      }
    }
    return { event, text, names: titles, excluded, signals, links };
  });
}

export function linkedExamples(readings: Reading[], recent: string, distinctTargets: (a, b) => boolean) {
  const tracks = new Map<string, { link: RecordLink; rows: { event: any; side?: number }[] }>();
  for (const { event, links } of readings) {
    for (const link of links) {
      if (!tracks.has(link.key)) tracks.set(link.key, { link, rows: [] });
      tracks.get(link.key).rows.push({ event, side: link.side });
    }
  }
  const examples = [];
  for (const { link, rows } of tracks.values()) {
    const last = rows.at(-1);
    if (last.event.date < recent || ["planned", "uncertain"].includes(last.event.status)) continue;
    const earlier = rows.filter(row => row.event.date < last.event.date && row.event.summary !== last.event.summary
      && (link.type === "thread" || !distinctTargets(row.event, last.event)));
    if (!earlier.length) continue;
    // Keep both ends and the most recent contrary experience between them (A → B → A).
    const opposite = [...earlier].reverse().find(row => row.side !== last.side);
    if (link.type === "contrast" && !opposite) continue;
    const first = earlier[0];
    const middle = opposite ?? earlier.at(-1);
    const selected = [first, ...(middle.event.date > first.event.date ? [middle] : []), last];
    examples.push({ link, records: selected.map(row => row.event) });
  }
  return examples;
}

export function followupReadings(readings: Reading[], snapshots: any[], snippet: (e) => SeeingSource,
  skip: (ids: string[]) => boolean, reserve: (ids: string[]) => void,
  eligible: (prior: Set<string>, event: any, matchesFact: (text: string) => boolean) => boolean): Map<string, SeeingFollowup> {
  const result = new Map<string, SeeingFollowup>();
  const used = new Map<string, Set<string>>();
  const latest = new Map<string, any>();
  for (const snapshot of snapshots) {
    const id = clean(snapshot.inquiry?.id);
    if (!id) continue;
    if (!latest.has(id)) { latest.set(id, snapshot); used.set(id, new Set()); }
    for (const ref of [...list(snapshot.evidence), ...list(snapshot.inquiry.origin?.sources)]) {
      const source = ref.sourceId || ref.eventId || (ref.id?.startsWith("event:") ? ref.id.slice(6) : "");
      if (source) used.get(id).add(source);
    }
  }
  for (const [id, snapshot] of latest) {
    const inquiry = snapshot.inquiry;
    if (inquiry.status !== "open" || inquiry.focus === "changes" || !clean(inquiry.question)) continue;
    const when = parseLocalDate(snapshot.generatedAt) ?? new Date(snapshot.generatedAt);
    if (!Number.isFinite(when.getTime())) continue;
    const since = localDateString(when);
    const matches = questionMatcher(inquiry.question);
    const prior = readings.filter(r => used.get(id).has(r.event.id));
    const anchors = new Set(prior.flatMap(r => r.links.map(l => l.key)));
    const counts = new Map<string, number>();
    for (const row of prior) for (const name of row.names) counts.set(name, (counts.get(name) ?? 0) + 1);
    const shared = new Set([...counts].filter(([, count]) => count >= 2).map(([name]) => name));
    const related = readings.filter(row => row.links.some(l => anchors.has(l.key))
      || row.names.some(n => shared.has(n)) || matches(row));
    const hasTime = typeof snapshot.generatedAt === "string" && snapshot.generatedAt.includes("T");
    const lastMinute = when.getHours() * 60 + when.getMinutes();
    const fresh = related.filter(({ event, names, excluded }) => {
      if (event.date < since || used.get(id).has(event.id) || ["planned", "uncertain"].includes(event.status)) return false;
      if (!eligible(used.get(id), event, text => matches({
        text, names: names.filter(name=>text.includes(name)), excluded, signals: readingSignals(text)
      }))) return false;
      if (event.date > since) return true;
      if (!hasTime || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(event.time)) return false;
      const [h, m] = event.time.split(":").map(Number);
      return h * 60 + m > lastMinute;
    }).reverse();
    const selected = [];
    const days = new Set<string>();
    const add = (row?: Reading) => {
      const e = row?.event;
      if (!e || selected.length >= 3 || days.has(e.date) || skip([...selected.map(prev => prev.id), e.id])) return;
      selected.push(e);
      days.add(e.date);
    };
    const newest = fresh[0];
    add(newest);
    // A run of similar recent days should not hide the one different outcome.
    if (newest) add(fresh.find(row => row.event.date !== newest.event.date && row.links.some(link => link.side &&
      newest.links.some(other => other.key === link.key && other.side !== link.side))));
    for (const row of fresh) {
      if (selected.length >= 3) break;
      add(row);
    }
    // A pair belonging to an existing question should not invite another copy on Discover.
    reserve(related.map(r => r.event.id));
    if (selected.length) result.set(id, { id, path: snapshot.filePath, sources: selected.sort((a,b) => a.date.localeCompare(b.date)).map(e => snippet(e)), since });
  }
  return result;
}
