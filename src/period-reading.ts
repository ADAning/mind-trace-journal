import { parseLocalDate } from "./date-utils";

/** One order for the reading view and the portable note. The snapshot stays intact. */
export function readingChapters(report) {
  return report.chapters.map(chapter => {
    const enabled = report.preferencesSnapshot?.topicAnalysisDepth !== "off";
    const insight = enabled ? chapter.topicInsight : null;
    const callback = enabled ? chapter.callback : null;
    const previous = chapter.trajectory?.previous;
    return {
      ...chapter,
      context: previous?.evidenceIds?.length && previous.text !== callback?.text ? previous : null,
      topicInsight: insight,
      callback: callback?.text && callback.text !== insight?.observation ? callback : null
    };
  });
}

export const monthSections = [
  { key: "arc", selector: ".mind-trace-narrative-arc", title: "几件事，走到了这里" },
  { key: "moments", selector: ".mind-trace-narrative-moments", title: "想留住的片段" },
  { key: "noticings", selector: ".mind-trace-month-noticings", title: "现在回头看" },
  { key: "openEnds", selector: ".mind-trace-narrative-openends", title: "进入下个月" }
] as const;

export function handoffGroups(handoff) {
  return [
    ["resolved", "有了结果"], ["closed", "已经结束"], ["continuing", "仍在发生"],
    ["fading", "渐出视野"], ["unconfirmed", "尚无后续记录"]
  ].filter(([key]) => handoff[key]?.length).map(([key, label]) => ({ key, label, items: handoff[key] }));
}

export function callbackTitle(callback) {
  return callback.confidence === "possible" ? "可能有关的两段记录" : "从前到现在";
}

export function evidenceDays(item): string[] {
  return [...new Set<string>((Array.isArray(item?.evidenceDates) ? item.evidenceDates : [])
    .filter(date => typeof date === "string" && parseLocalDate(date)))].sort();
}

/** Respect custom journal folders. Do not interpret a path as Markdown or create a missing note. */
export function dateLinks(source) {
  const paths = new Map<string, string>();
  for (const entry of [...(source.comparisonEntries ?? []), ...(source.entries ?? [])]) {
    if (entry.filePath) paths.set(entry.date, entry.filePath);
  }
  return (date: string, item?: any) => {
    const path = item?.evidenceRefs?.find(ref => ref.date === date)?.filePath ?? paths.get(date);
    if (!parseLocalDate(date) || typeof path !== "string" || !path.endsWith(".md")
        || /[\n\r|#^[\]<>:\\]/.test(path) || path.startsWith("/") || path.split("/").includes("..")) return date;
    return `[[${path.slice(0, -3)}|${date}]]`;
  };
}

export function inquiryFromDiscovery(item, report, reportPath: string, subject: string) {
  const text = item.observation || item.text;
  const question = item.question?.trim() || (subject
    ? `关于「${subject}」，这些记录里有什么变化，又有哪些例外？`
    : `「${text}」这件事在别的日子里也一样吗？`);
  return {
    text, question, reportPath, periodEnd: report.periodEnd,
    evidenceDates: evidenceDays(item),
    evidenceIds: item.evidenceIds ?? [...(item.previousEvidenceIds ?? []), ...(item.currentEvidenceIds ?? [])],
    evidenceKeys: item.evidenceKeys,
    sources: item.evidenceRefs
  };
}
