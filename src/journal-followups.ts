import { uniqueJournalText } from "./journal-dedup";

/** Follow-ups use optional text lists. */
export function followupItems(value: unknown): string[] {
  return uniqueJournalText((Array.isArray(value) ? value : [])
    .filter((item): item is string => typeof item === "string")
    .map(item => item.trim()).filter(Boolean));
}
export function validateFollowups(value: unknown, maximum: number, label: string): string[] {
  if (value != null && (!Array.isArray(value) || value.some(item => typeof item !== "string"))) throw new Error(`${label}必须为文本列表`);
  const items = followupItems(value);
  if (items.length > maximum) throw new Error(`${label}最多 ${maximum} 项`);
  return items;
}
export function followupMarkdown(value: unknown): string {
  return followupItems(value).map(item => `- ${item.replace(/\n/g, "\n  ")}`).join("\n");
}
export function parseFollowupMarkdown(text: string): string[] {
  if (!text.trim()) return [];
  if (!text.trimStart().startsWith("- ")) throw new Error("行动和问题必须使用列表格式");
  return text.trim().split(/\n(?=- )/).map(item => item.replace(/^- /, "").replace(/\n {2}/g, "\n").trim()).filter(Boolean);
}
