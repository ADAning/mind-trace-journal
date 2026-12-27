import type { SeeingFollowup } from "./seeing-links";
import { normalizeInquiry, type Inquiry } from "./life-review";

export const SEEING_CHANGES = "最近的生活里，我的想法、行动、认知或价值取舍有哪些变化？有哪些进步、反复或值得重新理解的地方？";
export const SEEING_STATUS = { open: "继续理解", resting: "暂时放下", closed: "已收束" } as const;

type SeeingItem = { file: { path: string; basename?: string; stat?: { mtime?: number } }; snapshot: any; error?: string; modifiedAt?: number };
export type SeeingGroup<T extends SeeingItem = SeeingItem> = {
  id: string; key: string; question: string; label: string; updatedAt: string;
  status: Inquiry["status"]; statusLabel: string; latest: T; versions: T[]; unreadable: boolean;
};

export function seeingDateText(value: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return new Date(value).toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

function versionTime(item: SeeingItem) {
  const generated = Date.parse(item.snapshot?.generatedAt);
  return Number.isFinite(generated) ? generated : item.file.stat?.mtime ?? 0;
}

/** Do not join two questions based on wording, or mistake a later edit to an old file for a new version. */
export function groupSeeingHistory<T extends SeeingItem>(items: T[]): SeeingGroup<T>[] {
  const groups = new Map<string, SeeingGroup<T>>();
  const sorted = [...items].sort((a, b) => Number(!a.snapshot) - Number(!b.snapshot) ||
    versionTime(b) - versionTime(a) || b.file.path.localeCompare(a.file.path));
  for (const item of sorted) {
    const inquiry = item.snapshot?.inquiry;
    const id = typeof inquiry?.id === "string" ? inquiry.id.trim() : "";
    const key = id ? "inquiry:" + id : "file:" + item.file.path;
    const existing = groups.get(key);
    if (existing) { existing.versions.push(item); continue; }
    const question = String(inquiry?.question ?? "").trim();
    const unreadable = !item.snapshot;
    const status: Inquiry["status"] = ["resting", "closed"].includes(inquiry?.status) ? inquiry.status : "open";
    const label = unreadable ? item.file.basename || item.file.path :
      !question || question === SEEING_CHANGES ? "最近的变化" : question.replace(/\s+/g, " ");
    groups.set(key, { key, id, question, label, latest: item, versions: [item], status, unreadable,
      statusLabel: unreadable ? "暂时无法读取" : SEEING_STATUS[status], updatedAt: item.snapshot?.generatedAt ?? "" });
  }
  return [...groups.values()];
}

export function questionForSeeing(previous: Inquiry | null, question: string, priorities: string, focus: Inquiry["focus"]) {
  const id = previous?.id || "inquiry-" + crypto.randomUUID();
  return normalizeInquiry({ ...previous, id, question, priorities, focus });
}

type SeeingDraft = {
  path: string; key: string; original: Inquiry; edited: Inquiry; action: string; expanded: boolean;
};
const drafts = new WeakMap<object, Map<string, SeeingDraft>>();
const keyFor = snapshot => JSON.stringify([snapshot.filePath, snapshot.id, snapshot.inquiry?.id]);

// A temporary skip applies to both entrances, and expires on lock or when
// the set of sources changes. It never writes a decision into the journal.
const skipped = new WeakMap<object, Set<string>>();
const skipKey = (item: SeeingFollowup) => JSON.stringify([item.id, item.path, item.sources.map(s => s.fingerprint)]);
export function skipSeeingFollowup(plugin: object, item: SeeingFollowup) {
  if (!skipped.has(plugin)) skipped.set(plugin, new Set());
  skipped.get(plugin).add(skipKey(item));
}
export function activeSeeingFollowup(plugin: object, group: SeeingGroup, items?: Map<string, SeeingFollowup>) {
  const item = items?.get(group.id);
  return item && group.status === "open" && item.path === group.latest.file.path && !skipped.get(plugin)?.has(skipKey(item)) ? item : null;
}

export function clearSeeingDrafts(plugin: object, filePath?: string) {
  if (!filePath) { drafts.delete(plugin); skipped.delete(plugin); return; }
  for (const [key, draft] of drafts.get(plugin) ?? []) {
    if (draft.path === filePath) drafts.get(plugin).delete(key);
  }
}

export function ownsSeeingDraft(plugin: object, snapshot, expected: SeeingDraft | null) {
  return (drafts.get(plugin)?.get(keyFor(snapshot)) ?? null) === expected;
}

export function rememberSeeingDraft(plugin, snapshot, original: Inquiry, edited: Inquiry, action: string, expanded: boolean) {
  if (plugin.isPrivacyUnlocked?.() === false) { clearSeeingDrafts(plugin); return null; }
  const key = keyFor(snapshot);
  if (!action && JSON.stringify(edited) === JSON.stringify(original)) {
    drafts.get(plugin)?.delete(key);
    return null;
  }
  const draft = { key, path: snapshot.filePath, original, edited, action, expanded };
  if (!drafts.has(plugin)) drafts.set(plugin, new Map());
  drafts.get(plugin).set(key, draft);
  return draft;
}

export function forgetSeeingDraft(plugin, draft: SeeingDraft | null) {
  if (draft && drafts.get(plugin)?.get(draft.key) === draft) drafts.get(plugin).delete(draft.key);
}

/** Merge only fields edited here, preserving e.g. an independently adopted suggestion. */
export function readSeeingDraft(plugin, snapshot) {
  if (plugin.isPrivacyUnlocked?.() === false) clearSeeingDrafts(plugin);
  const draft = drafts.get(plugin)?.get(keyFor(snapshot));
  const latest = normalizeInquiry(snapshot.inquiry);
  if (!draft) return { draft: null, edited: latest, conflict: false };
  const { original, edited } = draft;
  const merged = structuredClone(latest);
  let conflict = original.question !== latest.question;
  function include(base, local, current, fields) {
    for (const key of fields) {
      if (base[key] === local[key]) continue;
      if (current[key] !== base[key] && current[key] !== local[key]) conflict = true;
      current[key] = local[key];
    }
  }
  include(original, edited, merged, ["priorities", "understanding", "status"]);
  for (const [i, base] of original.attempts.entries()) {
    const local = edited.attempts[i];
    if (!local || (base.status === local.status && base.outcome === local.outcome)) continue;
    const current = merged.attempts.find(a => a.id === base.id && a.action === base.action);
    if (!current) { conflict = true; merged.attempts.push(local); continue; }
    include(base, local, current, ["outcome", "status"]);
  }
  return { draft, edited: merged, conflict };
}
