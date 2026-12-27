import { questionContexts, readingSignals } from "./seeing-related";

const trend = /越来越|逐渐|渐渐|一贯|一向|一直以来|一再|持续(?:地|出现|变|在|性|改善|增长|下降|进步)|长期(?:以来|稳定|保持|习惯|如此)|多次|反复(?:出现|表现|发生|提到)|总是|每次都|始终|从来|经常|反复证明|稳定(?:的)?(?:趋势|规律|模式)|已(?:经)?(?:变得|形成|养成|习惯)|(?:比(?:以前|过去|之前|原来)|现在|如今)更|更(?:加)?敢(?:于|说|提|开口|表达)|开始(?:变得|习惯|更)|不再(?:害怕|回避|需要|担心|沉默)|(?:趋势|习惯)(?:已经|正在|初步)形成/u;
const wordKey = (value: string) => value.normalize("NFKC").toLocaleLowerCase().replace(/[\s\p{P}]/gu, "");

/** Run only for fresh model output. Never rewrite a historical snapshot on open. */
export function guardMirrorClaims(analysis, evidence, inquiry, feedback = {}) {
  const byId = new Map<string, any>(evidence.map(item => [item.id, item]));
  const rejected = new Set(Object.values<any>(feedback).filter(f => f?.status === "rejected" && f.text)
    .map(item => wordKey(item.text)).filter(Boolean));
  const repeats = (value: string) => [...rejected].some(statement => wordKey(value).includes(statement));
  const contexts = questionContexts(inquiry?.question ?? "");
  const signals = new Map<string, { title: string; side: number }>();
  if (contexts.size) {
    for (const e of evidence) {
      const link = readingSignals([e.title, e.summary, e.quote].join(" ")).find(s => contexts.has(s.title));
      if (link) signals.set(e.id, link);
    }
  }
  const different = (ids: string[]) => {
    const selected = ids.map(id => signals.get(id)).filter(Boolean);
    return selected.length > 0 && selected.every(s => s.title === selected[0].title && s.side === selected[0].side)
      && [...signals.values()].some(s => s.title === selected[0].title && s.side !== selected[0].side);
  };
  const days = (ids: string[]) => new Set(ids.map(id => byId.get(id)?.date).filter(Boolean)).size;
  let declined = false;
  analysis.claims = analysis.claims.filter(claim => {
    if (repeats(claim.statement)) { declined = true; return false; }
    if (!trend.test(claim.statement)) return true;
    const support = claim.supportEvidenceRefs;
    if (different(support) && /每次都|总是|始终|从来|一贯|无一例外/.test(claim.statement)) return false;
    return days(support) > 1 && (!different(support) || claim.counterEvidenceRefs.some(id => {
      const first = support.map(key => signals.get(key)).find(Boolean), counter = signals.get(id);
      return first && counter && counter.title === first.title && counter.side !== first.side;
    }));
  });
  const support = analysis.claims.flatMap(c => c.supportEvidenceRefs);
  if (declined || repeats(analysis.summary)) {
    analysis.summary = "你曾经修正过这条理解。这次先保留你的判断。";
    analysis.nextObservation = "如果想法有变化，可以用自己的话再写一次。";
  } else if (evidence.length && (!analysis.claims.length || (trend.test(analysis.summary) && (days(support) < 2 || different(support))))) {
    analysis.summary = days([...byId.keys()]) < 2 ? "目前只有一天的相关记录，还看不出前后变化。" :
      "这几次经历还不足以说明有稳定的变化。可以先看看当时各自的情境。";
    analysis.nextObservation = "下次遇到类似的事，可以再回到这个问题。";
  }
  if (repeats(analysis.nextObservation) || (days(support) < 2 && trend.test(analysis.nextObservation))) {
    analysis.nextObservation = "下次遇到类似的事，可以再回到这个问题。";
  }
}

/** Preserve selected dates and relevant exceptions without manufacturing a model citation. */
export function mirrorReadingEvidence(catalog, claims, inquiry) {
  const cited = new Set(claims.flatMap(c => [...c.supportEvidenceRefs, ...c.counterEvidenceRefs]));
  const visible = catalog.filter(e => !e.contextOnly);
  const keep = new Set<string>(visible.filter(e => e.fromReading || cited.has(e.id)).map(e => e.id));
  const contexts = questionContexts(inquiry?.question ?? "");
  const kinds = new Set<string>();
  const extraDays = new Set<string>();
  for (const item of visible.filter(e => keep.has(e.id))) {
    for (const signal of readingSignals([item.title, item.summary, item.quote].join(" "))) kinds.add(signal.title + signal.side);
  }
  for (const item of visible) {
    if (keep.has(item.id) || extraDays.has(item.date) || extraDays.size >= 3 || !item.sourceId) continue;
    const signal = readingSignals([item.title, item.summary, item.quote].join(" ")).find(s => contexts.has(s.title));
    const addsContext = signal && !kinds.has(signal.title + signal.side);
    if (!addsContext && (cited.size || inquiry?.focus === "changes")) continue;
    if (signal) kinds.add(signal.title + signal.side);
    keep.add(item.id);
    extraDays.add(item.date);
  }
  return visible.filter(e => keep.has(e.id));
}

export function otherMirrorReadings(snapshot) {
  const cited = new Set(snapshot.analysis.claims.flatMap(c => [...c.supportEvidenceRefs, ...c.counterEvidenceRefs]));
  return (snapshot.evidence ?? []).filter(e => !cited.has(e.id) && e.filePath && e.fingerprint)
    .sort((a,b) => a.date.localeCompare(b.date));
}

/** Current mirror format: evidence-bound comparisons and optional recommendations. */
const text = (value, limit = 800) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const unique = value => [...new Set<string>(Array.isArray(value) ? value.filter(item => typeof item === "string") : [])];
export function normalizeMirror(value, claims, evidence, inquiry) {
  const byId = new Map(evidence.map(item => [item.id, item]));
  const comparisons = [];
  for (const raw of (Array.isArray(value?.comparisons) ? value.comparisons : []).slice(0, 6)) {
    if (!raw || typeof raw !== "object") continue;
    const claim = claims.find(item => item.key === raw.claimKey || item.statement === raw.statement);
    if (!claim) continue;
    const allowed = new Set([...claim.supportEvidenceRefs, ...claim.counterEvidenceRefs]);
    const beforeRefs = unique(raw.beforeRefs).filter(id => allowed.has(id) && byId.has(id));
    const nowRefs = unique(raw.nowRefs).filter(id => allowed.has(id) && byId.has(id) && !beforeRefs.includes(id));
    const beforeDates = beforeRefs.map(id => (byId.get(id) as any).date).sort();
    const nowDates = nowRefs.map(id => (byId.get(id) as any).date).sort();
    if (!beforeDates.length || !nowDates.length || beforeDates.at(-1) >= nowDates[0]) continue;
    const before = text(raw.before); const now = text(raw.now);
    if (!before || !now || comparisons.some(item => item.claimKey === claim.key)) continue;
    comparisons.push({ claimKey: claim.key, before, now, beforeRefs, nowRefs,
      meaning: text(raw.meaning), context: text(raw.context),
      growth: inquiry?.priorities?.trim() ? text(raw.growth) : "" });
  }
  const validClaimEvidence = new Set(claims.flatMap(item => item.supportEvidenceRefs));
  const suggestions = [];
  for (const raw of (Array.isArray(value?.suggestions) ? value.suggestions : []).slice(0, 3)) {
    if (!raw || typeof raw !== "object") continue;
    const evidenceRefs = unique(raw.evidenceRefs).filter(id => byId.has(id) && validClaimEvidence.has(id));
    const action = text(raw.action, 500); const reason = text(raw.reason); const signal = text(raw.signal, 400);
    if (!evidenceRefs.length || !action || !reason || !signal) continue;
    if (suggestions.some(item => item.action === action)) continue;
    if ((inquiry?.attempts ?? []).some(item => item.action === action) || (inquiry?.dismissedSuggestions ?? []).includes(action)) continue;
    suggestions.push({ id: `mirror-${suggestions.length + 1}`, action, reason, signal, evidenceRefs,
      reflectionQuestion: text(raw.reflectionQuestion, 400) });
  }
  return { version: 1, priorities: text(inquiry?.priorities, 1000), comparisons, suggestions };
}
export function mirrorMarkdown(mirror) {
  if (!mirror) throw new Error("照见缺少结构化变化与建议");
  const safe = value => JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  const prose = value => String(value ?? "").replace(/</g, "&lt;").split("\n").map(line => `> ${line}`).join("\n");
  return ["## 照见的变化与建议", "", `<!-- mind-trace-mirror: ${safe(mirror)} -->`, "",
    ...mirror.comparisons.flatMap(item => [prose(`${item.before} → ${item.now}`), "", prose(item.meaning),
      item.context ? prose(`情境与其他解释：${item.context}`) : "", item.growth ? prose(`与你在意的方向：${item.growth}`) : "", ""]),
    ...mirror.suggestions.flatMap(item => [prose(`可以尝试：${item.action}`), "", prose(item.reason), prose(`留意：${item.signal}`),
      item.reflectionQuestion ? prose(`问问自己：${item.reflectionQuestion}`) : "", ""])
  ].join("\n");
}
export function readMirror(content, claims, evidence, inquiry) {
  const match = /<!-- mind-trace-mirror: (\{[^\n]+\}) -->/.exec(content);
  if (!match) throw new Error("照见缺少结构化变化与建议，请重新生成");
  const raw = JSON.parse(match[1]);
  if (raw.version !== 1 || !Array.isArray(raw.comparisons) || !Array.isArray(raw.suggestions) || typeof raw.priorities !== "string") throw new Error("照见分析结构无法识别");
  // Preserve recommendations already adopted: they remain part of this historical snapshot.
  const result = normalizeMirror(raw, claims, evidence, { ...inquiry, priorities: raw.priorities, attempts: [], dismissedSuggestions: [] });
  if (result.comparisons.length !== raw.comparisons?.length || result.suggestions.length !== raw.suggestions?.length) throw new Error("照见的变化或建议依据已失效，请重新生成");
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (result.comparisons.some((item, index) => !same(item.beforeRefs, raw.comparisons[index].beforeRefs) || !same(item.nowRefs, raw.comparisons[index].nowRefs)) || result.suggestions.some((item, index) => !same(item.evidenceRefs, raw.suggestions[index].evidenceRefs))) throw new Error("照见包含无效依据，请重新生成");
  return result;
}

/** Rechecked inside the repository transaction, not just when rendering controls. */
export function mirrorSuggestionBlock(snapshot, suggestion, vault): string {
  const supported = snapshot.analysis.claims.some(claim => snapshot.feedback?.[claim.key]?.status !== "rejected" && claim.supportEvidenceRefs.some(id => suggestion.evidenceRefs.includes(id)));
  if (!supported) return "相关判断已被否定，请更新理解后再考虑建议。";
  if ((snapshot.journalSources ?? []).some(source => vault.getAbstractFileByPath(source.filePath)?.stat?.mtime !== source.modifiedAt)) return "来源已经变化，请先更新照见。";
  return "";
}
