import { Notice } from "obsidian";
import { locateJournalReference } from "./week-material";

/** Older observations only stored a day. Never apply a stale event index to a changed journal. */
export async function openSeeingSource(plugin, item) {
  if (plugin.isPrivacyUnlocked?.() === false) return;
  if (!item.filePath || !plugin.openJournalSession) return plugin.openJournalDate(item.date);
  if (!item.fingerprint) return plugin.openJournalSession(item.filePath);
  const position = await locateJournalReference(plugin.app, { ...item, eventId: item.eventId || item.sourceId });
  if (plugin.isPrivacyUnlocked?.() === false) return;
  if (!position) {
    new Notice("原片段有变化，已改为按日期查看日记。");
    return plugin.openJournalDate(item.date);
  }
  return plugin.openJournalSession(item.filePath, position.sessionIndex, position.original
    ? { kind: "answer", reference: position.original } : { eventIndex: position.eventIndex });
}
