/** User-curated links; originals stay immutable in this derived local index. */
export interface MemoryGroup { id: string; label: string; members: string[]; kind: "entity" | "theme" }
export interface MemoryThread { id: string; title: string; eventIds: string[] }
export interface MemoryFollowup { eventId: string; outcomeId: string; status: "resolved" | "abandoned" | "paused" | "ongoing"; date: string }
export interface LongMemory { version: 1; groups: MemoryGroup[]; threads: MemoryThread[]; followups: MemoryFollowup[] }
const strings = (value: unknown): string[] => Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === "string" && v.length > 0))] : [];
export function normalizeLongMemory(value: any): LongMemory {
  return {
    version: 1,
    groups: (Array.isArray(value?.groups) ? value.groups : []).filter((g) => g && typeof g.id === "string" && typeof g.label === "string" && ["entity", "theme"].includes(g.kind)).map((g) => ({ id: g.id, label: g.label.slice(0, 80), kind: g.kind, members: strings(g.members) })),
    threads: (Array.isArray(value?.threads) ? value.threads : []).filter((t) => t && typeof t.id === "string" && typeof t.title === "string").map((t) => ({ id: t.id, title: t.title.slice(0, 100), eventIds: strings(t.eventIds) })),
    followups: (Array.isArray(value?.followups) ? value.followups : []).filter((f) => f && typeof f.eventId === "string" && ["resolved", "abandoned", "paused", "ongoing"].includes(f.status)).map((f) => ({ eventId: f.eventId, outcomeId: typeof f.outcomeId === "string" ? f.outcomeId : "", status: f.status, date: typeof f.date === "string" ? f.date : "" }))
  };
}
export function memoryEntityKey(entity: any) { return `${entity.kind}:${String(entity.name ?? "").normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim()}`; }
export function memoryGroupFor(state: LongMemory, kind: MemoryGroup["kind"], key: string) { return state.groups.find((g) => g.kind === kind && g.members.includes(key)); }
export function mergeMemoryGroup(state: LongMemory, group: MemoryGroup): LongMemory {
  if (!group.label.trim() || group.members.length < 2) throw new Error("请填写名称，并至少选择两个要归并的条目");
  if (state.groups.some((g) => g.id !== group.id && g.kind === group.kind && g.label.trim() === group.label.trim())) throw new Error("已有同名归并，请编辑原归并或使用能区分对象的名称");
  // Move membership, never leave one alias in conflicting groups.
  return { ...state, groups: [...state.groups.filter((g) => g.id !== group.id).map((g) => g.kind === group.kind ? { ...g, members: g.members.filter((m) => !group.members.includes(m)) } : g).filter((g) => g.members.length >= 2), { ...group, label: group.label.trim(), members: strings(group.members) }] };
}
export function canonicalMemoryRecords(records: any[], state: LongMemory) {
  return records.map((record) => ({ ...record, elements: (record.elements ?? []).map((entity) => {
    const group = memoryGroupFor(state, "entity", memoryEntityKey(entity));
    if (!group) return entity;
    return { ...entity, kind: group.members[0].split(":")[0], name: group.label };
  }), themes: [...new Set((record.themes ?? []).map((theme) => memoryGroupFor(state, "theme", theme)?.label ?? theme))] }));
}
export function threadTimeline(thread: MemoryThread, records: any[]) {
  const ids = new Set(thread.eventIds);
  return records.filter((r) => ids.has(r.id)).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.eventIndex - b.eventIndex);
}
export function recordFollowup(state: LongMemory, followup: MemoryFollowup, records: any[]): LongMemory {
  const source = records.find((r) => r.id === followup.eventId);
  const outcome = records.find((r) => r.id === followup.outcomeId);
  if (!source) throw new Error("原事件已经不存在，请刷新后重试");
  if (followup.outcomeId && (!outcome || outcome.id === source.id || `${outcome.date} ${outcome.time}` < `${source.date} ${source.time}`)) throw new Error("后续证据必须来自同一时刻或更晚的另一件事件");
  return { ...state, followups: [...state.followups.filter((f) => f.eventId !== followup.eventId), followup] };
}
export function callbackMemoryRecords(records: any[], state: LongMemory, asOf = "9999-12-31") {
  const closed = new Set(state.followups.filter((f) => f.date <= asOf && f.status !== "ongoing" && (!f.outcomeId || records.some((r) => r.id === f.outcomeId))).map((f) => f.eventId));
  return canonicalMemoryRecords(records, state).filter((r) => !closed.has(r.id));
}
function normalized(text: string) { return text.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, ""); }
function grams(text: string) { const t = normalized(text); return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2))); }
/** Local lexical retrieval with curated aliases. Scores select evidence, not truth. */
export function retrieveMemory(question: string, entries: any[], records: any[], state: LongMemory, limit = 16) {
  const query = normalized(question.replace(/之前|以前|最近|后来|什么时候|怎么|如何|有没有|记录|我|的|了|是|在|吗|呢|？|\?/g, " "));
  if (query.length < 2) return [];
  const queryGrams = grams(query);
  const aliasTerms = state.groups.filter((g) => normalized(question).includes(normalized(g.label)) || g.members.some((m) => normalized(question).includes(normalized(g.kind === "entity" ? m.slice(m.indexOf(":") + 1) : m)))).flatMap((g) => g.members.map((m) => g.kind === "entity" ? m.slice(m.indexOf(":") + 1) : m));
  const score = (text: string) => {
    const t = normalized(text); const ts = grams(t);
    let result = 0;
    for (const gram of queryGrams) if (ts.has(gram)) result += 1;
    if (t.includes(query)) result += 4;
    for (const alias of aliasTerms) if (alias.length >= 2 && t.includes(normalized(alias))) result += 4;
    return result;
  };
  const candidates: any[] = records.map((r) => ({ id: r.id, date: r.date, filePath: r.filePath, sessionIndex: r.sessionIndex, eventIndex: r.eventIndex, title: r.title, excerpt: r.summary, quotes: (r.traces ?? []).map((t) => t.evidence).filter(Boolean), source: "事件摘录", score: score(`${r.title} ${r.summary} ${(r.themes ?? []).join(" ")} ${(r.elements ?? []).map((e) => e.name).join(" ")}`) }));
  for (const entry of entries) {
    for (const field of (entry.fields ?? []).filter((f) => ["diary", "transcript"].includes(f.key))) {
      const fragments = String(field.text ?? "").split(/\n|(?<=[。！？])/).filter((s) => s.trim().length > 3 && !/^>\s*\*\*/.test(s));
      fragments.forEach((fragment, i) => candidates.push({ id: `${entry.id}:${field.key}:${i}`, date: entry.date, filePath: entry.filePath, sessionIndex: entry.sessionIndex, title: field.key === "transcript" ? "原始问答" : "日记正文", excerpt: fragment.replace(/^>\s?/, ""), quotes: [], source: field.key === "transcript" ? "原始回答" : "日记正文", score: score(fragment) }));
    }
  }
  const seen = new Set<string>();
  return candidates.filter((c) => c.score >= 2).sort((a, b) => b.score - a.score || b.date.localeCompare(a.date)).filter((c) => { const key = `${c.date}:${normalized(c.excerpt)}`; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, limit).map((c, i) => ({ ...c, ref: `E${i + 1}` }));
}
export function parseMemoryAnswer(raw: string, candidates: any[]) {
  const parsed = JSON.parse(raw.replace(/^\s*```(?:json)?\s*/, "").replace(/\s*```\s*$/, ""));
  if (!Array.isArray(parsed.points)) throw new Error("历史回答格式无效，请重试");
  const allowed = new Set(candidates.map((c) => c.ref));
  const points = parsed.points.slice(0, 6).map((p) => {
    if (typeof p.text !== "string" || !p.text.trim() || !Array.isArray(p.refs) || p.refs.length === 0 || p.refs.some((r) => !allowed.has(r))) throw new Error("回答包含无法核验的引用，已停止展示；可以直接查看下方记录");
    return { text: p.text.slice(0, 1200), refs: strings(p.refs) };
  });
  return points;
}
