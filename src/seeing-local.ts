import { TFile } from "obsidian";
import { normalizeInquiry } from "./life-review";
import { normalizeMirror } from "./mirror";
import { groupSeeingHistory, readSeeingDraft } from "./seeing-history";
import { verifyDiscovery, verifyJournalReferences } from "./week-material";
import type { SeeingDiscovery, SeeingSource } from "./seeing-discoveries";

export type ContinueSeeing = { snapshot: any; modifiedAt: number; sources: SeeingSource[] };
const writing = new WeakMap<object, Set<string>>();

export async function saveSeeingFollowup(plugin, previous: ContinueSeeing, thought: string, withSources = true) {
  const id = previous.snapshot?.inquiry?.id;
  if (!id || previous.snapshot.inquiry.status !== "open") throw new Error("请先把这个问题设为「继续理解」。");
  if (!thought.trim()) throw new Error("先写下这次的想法。");
  if (!writing.has(plugin)) writing.set(plugin, new Set());
  const active = writing.get(plugin);
  if (active.has(id)) throw new Error("这个问题正在保存，请稍候。");
  active.add(id);
  try {
    return await savePersonalThought(plugin, previous.snapshot.inquiry.question, thought, undefined,
      withSources ? previous : { ...previous, sources: [] });
  } finally { active.delete(id); }
}

/** A personal response is valid on its own. It never supplies an AI claim, score or new diary event. */
export async function savePersonalThought(plugin, question: string, thought: string, clue?: SeeingDiscovery, previous?: ContinueSeeing) {
  const check = () => {
    plugin.assertOperational();
    if (!plugin.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
  };
  check();
  const title = question.trim();
  const text = thought.trim();
  if (!title && !text) throw new Error("先写下一点想法，或留下一个问题。");
  if (title.length > 500 || text.length > 2000) throw new Error("问题或想法有点长，请分开保存。");
  const refs = previous?.sources ?? clue?.sources ?? [];
  const prior = previous?.snapshot;
  const changed = "这个问题已在别处更新。请先回到最新一次回看，输入的文字仍保留在这里。";
  if (previous) {
    const items = await plugin.observationRepository.list();
    check();
    const latest = groupSeeingHistory(items).find(group => group.id === prior.inquiry.id)?.latest.snapshot;
    if (!latest || latest.filePath !== prior.filePath || latest.id !== prior.id ||
      JSON.stringify(latest.inquiry) !== JSON.stringify(prior.inquiry)) throw new Error(changed);
  }
  const paths = [...new Set(refs.map(r => r.filePath))];
  const stale = "原来的记录已变化。请重新核对后再保存，或把想法单独留下。";
  const sourceFile = (filePath: string) => {
    const file = plugin.app.vault.getAbstractFileByPath(filePath);
    if (!(file instanceof TFile)) throw new Error(stale);
    return file;
  };
  const journalSources = paths.map(filePath => ({ filePath, modifiedAt: sourceFile(filePath).stat.mtime }));
  if (clue && !await verifyDiscovery(plugin.app, { evidenceRefs: refs })) throw new Error(stale);
  if (previous && refs.length && !await verifyJournalReferences(plugin.app, refs)) throw new Error(stale);
  const checkSources = () => {
    check();
    if (previous) {
      if (sourceFile(prior.filePath).stat.mtime !== previous.modifiedAt) throw new Error(changed);
      if (readSeeingDraft(plugin, prior).draft) throw new Error("上一次的想法还有未保存的修改，请先处理。");
    }
    if (journalSources.some(r => sourceFile(r.filePath).stat.mtime !== r.modifiedAt)) throw new Error(stale);
    if (clue?.input && sourceFile(clue.input.reportPath).stat.mtime !== clue.input.reportMtime) throw new Error(stale);
  };
  checkSources();
  const inquiry = previous ? normalizeInquiry({ ...prior.inquiry, origin: undefined, understanding: text }) : normalizeInquiry({ id: "inquiry-" + crypto.randomUUID(), focus: "question",
    question: title || text.split("\n")[0].slice(0, 64), understanding: text, status: "open", attempts: [] });
  const evidence = refs.map(r => ({ id: r.id, sourceId: r.eventId, date: r.date, filePath: r.filePath, fingerprint: r.fingerprint,
    title: "日记片段", summary: r.text, ...(r.verifiedQuote ? { verifiedQuote: r.verifiedQuote } : {}), quote: "", sourceReports: clue?.reportPath ? [clue.reportPath] : [] }));
  const snapshot = {
    version: 3, id: "personal-" + crypto.randomUUID(), generatedAt: new Date(Math.max(Date.now(), (Date.parse(prior?.generatedAt) || 0) + 1)).toISOString(), generation: null,
    sources: [], maturity: { stage: "personal" }, inquiry, journalSources, feedback: {}, evidence,
    analysis: { schemaVersion: 2, claims: [], summary: previous ? "又回来看了看这个问题。" : evidence.length ? "从这几天的日记留下了一点想法。" : "自己写下的记录。",
      nextObservation: "想法有了变化，随时可以回来补充。", mirror: normalizeMirror({}, [], evidence, inquiry) }
  };
  const saved = await plugin.observationRepository.save(plugin.settings, snapshot, null, checkSources);
  check();
  plugin.emitMetricsChanged();
  return saved.snapshot;
}
