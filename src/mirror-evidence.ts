import { parseLocalDate } from "./date-utils";
import { questionContexts, readingSignals } from "./seeing-related";
import type { Inquiry } from "./life-review";

const filler = /为什么|怎么样|怎么办|什么时候|这段时间|最近|以前|现在|过去|这次|自己|什么|哪些|怎么|是否|经常|总是|还是|今天|昨天|可能|一直|有没有|还有|可以|每次|已经|时候|感觉|越来越|开始|问题|情况|理解|变化|发生|不同|更多|以后|之前|之间|原因|影响|怎样|我的|有关|有什么|有了|到底|真的|继续|看看|前后|因为|相似|例如|记录|这一|那一|起来|结果|事情/gu;
const normalize = (s: string) => s.normalize("NFKC").toLocaleLowerCase();
function terms(question: string): string[] {
  const text = normalize(question).replace(filler, " ");
  const tokens = text.match(/[a-z][a-z0-9_+-]*|[\u3400-\u9fff]{2,}/gu) ?? [];
  return [...new Set(tokens.flatMap(token => {
    if (/^[a-z]/.test(token)) return [token];
    return [2, 3].flatMap(size => Array.from({ length: Math.max(0, token.length - size + 1) }, (_, i) => token.slice(i, i + size)));
  }))].slice(0, 150);
}

type Candidate = {
  id: string; type: string; date: string; time: string; title: string; summary: string; quote: string; status: string;
  sourceId?: string; sourceReports: string[]; fromReading?: boolean; userLinked?: boolean; quotes?: string[];
};
const contrast = /但是|不过|反而|没想到|例外|破例|其实|却|仍然|未能|没有|没能|并非|取消|放弃|意外|改成|放下|不再|相反|超出|才发现/;
const positive = /做到|做到了|完成|终于|成功|愿意|达成|如期|放松|顺利/;
const dayOrder = (a: Candidate, b: Candidate) => a.date.localeCompare(b.date) || String(a.time).localeCompare(String(b.time)) || a.id.localeCompare(b.id);

/** All strings used to match the question stay local. Only one short quote leaves the selector. */
export function selectMirrorEvidence(rows: Candidate[], inquiry: Inquiry | null, limit: number) {
  if (!rows.length || limit < 1) return [];
  const items = rows.filter(row => parseLocalDate(row.date) && (!inquiry?.origin || row.date <= inquiry.origin.periodEnd));
  const specific = inquiry?.focus !== "changes" && !!inquiry?.question;
  const query = terms(specific ? inquiry.question : inquiry?.priorities ?? "");
  const contexts = questionContexts(specific ? inquiry.question : "");
  const weight = new Map(query.map(term => [term, 0]));
  const candidates = items.map(item => {
    const quotes = (item.quotes ?? [item.quote]).filter(Boolean);
    const title = normalize(item.title);
    const body = normalize([item.summary, ...quotes].join(" "));
    const link = contexts.size ? readingSignals(title + " " + body).find(signal => contexts.has(signal.title)) : undefined;
    const matched = query.filter(term => title.includes(term) || body.includes(term));
    for (const term of matched) weight.set(term, weight.get(term) + 1);
    const quoteScore = (value: string) => matched.reduce((n, term) => n + Number(normalize(value).includes(term)), 0);
    const quote = quotes.sort((a,b) => quoteScore(b) - quoteScore(a))[0] ?? "";
    const value = { ...item, quote: quote.slice(0, 160) };
    delete value.quotes;
    delete value.userLinked;
    return { item: value, matched, title, score: item.userLinked ? 6 : 0, link, kind: link?.side ?? (contrast.test(body) || item.status === "blocked" ? -1 : positive.test(body) || item.status === "resolved" ? 1 : 0) };
  });
  for (const c of candidates) c.score += (c.link ? 6 : 0) + c.matched.reduce((n, term) =>
    n + (c.title.includes(term) ? 1.6 : 1) * (1 + Math.log((1 + items.length) / (1 + weight.get(term)))), 0);
  const ranked = candidates.sort((a, b) => b.score - a.score || dayOrder(b.item, a.item));
  const matches = ranked.filter(c => c.item.fromReading || c.score > 0);
  // With no related example a small sample is context only. It must not become a claim.
  const pool = specific ? matches.length ? matches : ranked.slice(0, 4) : ranked;
  const picked = new Map<string, Candidate>();
  const take = (c?: typeof ranked[number]) => {
    if (c && picked.size < limit) picked.set(c.item.id, c.item);
  };
  const byDate = [...pool].sort((a,b) => a.item.date.localeCompare(b.item.date) || b.score - a.score || dayOrder(a.item,b.item));
  const anchors = byDate.filter(c => c.item.fromReading);
  take(anchors[0]); take(anchors.at(-1)); anchors.forEach(take);
  take(pool[0]);
  // A genuinely different context and both ends of the interval get room before dense recent clusters.
  const lead = pool[0];
  const different = lead && ((lead.link && pool.find(c => c.link?.title === lead.link.title && c.kind !== lead.kind && c.item.date !== lead.item.date))
    || pool.find(c => c.kind !== 0 && c.kind !== lead.kind && c.item.date !== lead.item.date));
  take(different);
  take(byDate[0]); take(byDate.at(-1));
  // Reserve the best relevant example from each covered period before spending the remaining budget.
  const reports = new Set(pool.flatMap(c => c.item.sourceReports));
  for (const path of reports) {
    if (picked.size >= limit) break;
    if (![...picked.values()].some(item => item.sourceReports.includes(path))) take(pool.find(c => c.item.sourceReports.includes(path)));
  }
  const days = new Set([...picked.values()].map(item => item.date));
  for (const c of pool) {
    if (picked.size >= limit) break;
    if (!days.has(c.item.date)) { take(c); days.add(c.item.date); }
  }
  for (const c of pool) {
    if (picked.size >= limit) break;
    take(c);
  }
  return [...picked.values()].map(item => specific && !matches.length ? { ...item, contextOnly: true } : item);
}
