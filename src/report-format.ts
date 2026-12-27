import { memoryFingerprint } from "./shared-memory";

export const REPORT_STANDARD = "2026-11-16";
export const WEEKLY_STANDARD = "weekly-story-1";
export const reportStandard = (type: unknown) => type === "weekly" ? WEEKLY_STANDARD : REPORT_STANDARD;
const noteStart = "<!-- mind-trace-personal-notes:start -->";
const noteEnd = "<!-- mind-trace-personal-notes:end -->";
export function personalReportNotes(content: string) {
  const start = content.indexOf(noteStart), end = content.indexOf(noteEnd);
  return start >= 0 && end > start ? content.slice(start + noteStart.length, end).trim() : "";
}
export function regeneratedMarkdown(content: string, notes: string, generation: string) {
  // Fresh renderer output only; never patch arbitrary old YAML.
  const marked = content.replace(/^---\n/, `---\nreport-standard: ${reportStandard(/^report-type: weekly$/m.test(content.split("\n---\n", 1)[0]) ? "weekly" : "monthly")}\nreport-generation: ${generation}\n`);
  const rendered = marked + (notes.trim() ? `\n${noteStart}\n\n## 我的补记\n\n${notes.trim().replace(/^## 我的补记\s*\n/, "")}\n\n${noteEnd}\n` : "");
  if (!/^period-status: partial$/m.test(rendered.split("\n---\n", 1)[0])) return rendered;
  return rendered.replace(/^---\n/, `---\npreview-revision: ${memoryFingerprint(rendered)}\n`);
}

// Only a preview whose entire saved text is unchanged may be completed automatically.
// Never infer this from mtime (sync can change it), or from an older unmarked preview.
export function unchangedPreview(content: string) {
  const text = content.replace(/\r\n/g, "\n");
  const marker = /^---\npreview-revision: ([0-9a-f]+)\n/.exec(text);
  if (!marker || !/^period-status: partial$/m.test(text.split("\n---\n", 1)[0])) return false;
  return marker[1] === memoryFingerprint("---\n" + text.slice(marker[0].length));
}
