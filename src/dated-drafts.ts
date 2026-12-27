import { draftEntryDate, draftEntryTime, localDateString, parseLocalDate } from "./date-utils";
import { createDraft } from "./defaults";

// "draft" stays the live editor's object and the legacy on-disk key. Only
// other days go into the index, so no text is stored twice.
type Drafts = { draft: any; otherDrafts?: Record<string, any> };

export function restoreDrafts(data: { draft: any; otherDrafts?: unknown }): Drafts {
  const draft = data.draft;
  if (draft != null) {
    if (typeof draft !== "object" || Array.isArray(draft)) throw new Error("当前草稿格式无效");
    draft.entryDate = draftEntryDate(draft);
    draft.entryTime = draftEntryTime(draft);
  }
  const otherDrafts = {};
  if (data.otherDrafts != null) {
    if (typeof data.otherDrafts !== "object" || Array.isArray(data.otherDrafts)) throw new Error("分日草稿格式无效");
    for (const [day, value] of Object.entries(data.otherDrafts)) {
      if (!parseLocalDate(day) || !value || value.entryDate !== day || day === draft?.entryDate) {
        throw new Error("草稿日期冲突，已停止写入，请检查插件数据");
      }
      otherDrafts[day] = value;
    }
  }
  return { draft: draft ?? null, otherDrafts };
}

export function draftAt(state: Drafts, day: string) {
  return state.draft && draftEntryDate(state.draft) === day ? state.draft : state.otherDrafts?.[day] ?? null;
}

export function pendingDrafts(state: Drafts) {
  const days = Object.values(state.otherDrafts ?? {});
  if (state.draft && !state.draft.untouched) days.push(state.draft);
  return days.sort((a, b) => b.entryDate.localeCompare(a.entryDate));
}

export function selectDraftDay(state: Drafts, day: string, settings: any, move = false, now = new Date()): Drafts {
  if (!parseLocalDate(day) || day > localDateString(now)) throw new Error("记录日期不能晚于今天");
  const current = state.draft;
  if (current?.entryDate === day) return { draft: current, otherDrafts: state.otherDrafts ?? {} };
  const others = { ...state.otherDrafts };
  if (move && current) {
    if (others[day]) throw new Error("这一天已有草稿，请先切换到该日期查看");
    return { draft: { ...current, entryDate: day }, otherDrafts: others };
  }
  if (current && !current.untouched) others[draftEntryDate(current)] = current;
  const draft = others[day] ?? (day === localDateString(now) ? null : { ...createDraft(settings), entryDate: day, untouched: true });
  delete others[day];
  return { draft, otherDrafts: others };
}

export function withoutDraft(state: Drafts, draft: any): Drafts {
  if (!draft || draftAt(state, draft.entryDate) !== draft) throw new Error("草稿已更新，请重新检查");
  const others = { ...state.otherDrafts };
  delete others[draft.entryDate];
  return { draft: state.draft === draft ? null : state.draft, otherDrafts: others };
}
