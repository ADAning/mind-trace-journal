import { addLocalDays, localDateString } from "./date-utils";
import { problemMessage } from "./page-feedback";
import { parseFrontmatter } from "./saved-journal";
import { parseSavedReport } from "./saved-weekly-report-view";
import { weeklyReportFrontmatterStatus } from "./weekly-report";
import { dedupeObservationReports } from "./conversation";
import { seeingReading } from "./seeing-discoveries";
import { prepareReflections } from "./reflection-shelf";

export type SeeingSource = "reports" | "questions" | "diary";

export function collectWeeklyReportFiles(app) {
  const files = [];
  for (const file of app.vault.getMarkdownFiles()) {
    const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
    if (frontmatter?.["mind-trace-report"] !== true || frontmatter?.["report-type"] !== "weekly") {
      continue;
    }
    const start = typeof frontmatter["period-start"] === "string" ? frontmatter["period-start"] : "";
    if (start.length === 0) {
      continue;
    }
    files.push({
      file,
      start,
      end: typeof frontmatter["period-end"] === "string" ? frontmatter["period-end"] : "",
      status: weeklyReportFrontmatterStatus(frontmatter),
      generatedAt: typeof frontmatter["generated-at"] === "string" ? frontmatter["generated-at"] : "",
      days: Number(frontmatter["source-days"]) || 0,
      sessions: Number(frontmatter["source-sessions"]) || 0
    });
  }
  files.sort((left, right) => right.start.localeCompare(left.start) || right.end.localeCompare(left.end));
  return files;
}
export function collectMonthlyReportFiles(app) {
  const files = [];
  for (const file of app.vault.getMarkdownFiles()) {
    const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
    if (frontmatter?.["mind-trace-report"] !== true || frontmatter?.["report-type"] !== "monthly") {
      continue;
    }
    const start = typeof frontmatter["period-start"] === "string" ? frontmatter["period-start"] : "";
    if (start.length === 0) {
      continue;
    }
    files.push({
      file,
      start,
      end: typeof frontmatter["period-end"] === "string" ? frontmatter["period-end"] : "",
      status: frontmatter["period-status"] === "partial" ? "partial" : "complete",
      generatedAt: typeof frontmatter["generated-at"] === "string" ? frontmatter["generated-at"] : "",
      days: Number(frontmatter["source-days"]) || 0,
      sessions: Number(frontmatter["source-sessions"]) || 0,
      activeWeeks: Number(frontmatter["source-active-weeks"]) || 0
    });
  }
  files.sort((left, right) => right.start.localeCompare(left.start) || right.end.localeCompare(left.end));
  return files;
}
export async function collectSeeingReports(app, cutoff = localDateString(new Date())) {
    const weekly = collectWeeklyReportFiles(app).map((item) => ({ ...item, type: "weekly" }));
    const monthly = collectMonthlyReportFiles(app).map((item) => ({ ...item, type: "monthly" }));
    const candidates = [...weekly, ...monthly].sort((left, right) => right.end.localeCompare(left.end) || right.start.localeCompare(left.start) || (right.type === "monthly" ? 1 : -1));
    const reports = [];
    for (const item of candidates) {
      if (item.end > cutoff) continue;
      try {
        const version = item.file.stat.mtime;
        const content = await app.vault.cachedRead(item.file);
        if (version !== item.file.stat.mtime) continue;
        const frontmatter = parseFrontmatter(content, "心迹报告");
        const report = parseSavedReport(content, frontmatter);
        reports.push({
          type: item.type,
          periodStart: report.periodStart,
          periodEnd: report.periodEnd,
          periodStatus: report.periodStatus === "partial" ? "partial" : "complete",
          generatedAt: report.generatedAt,
          modifiedAt: item.file.stat.mtime,
          filePath: item.file.path,
          report
        });
      } catch {
      }
    }
    if (candidates.some(item => item.end <= cutoff) && reports.length === 0) {
      throw new Error(`找到 ${candidates.length} 份候选报告，暂时无法读取。请检查报告格式后重试。`);
    }
    const deduped = dedupeObservationReports(reports).filter((item) => item.periodStatus !== "partial");
    const newestFirst = (left, right) => right.periodEnd.localeCompare(left.periodEnd) || right.periodStart.localeCompare(left.periodStart);
    const monthlyReports = deduped.filter((item) => item.type === "monthly").sort(newestFirst);
    const weeklyReports = deduped.filter((item) => item.type === "weekly").sort(newestFirst);
    return [...weeklyReports.slice(0, 8), ...monthlyReports.slice(0, 3)].sort(newestFirst);
  }

// Both the workspace tab and a file opened in its own leaf use the same
// report cutoffs, local privacy policy and definition of a new follow-up.
export async function loadSeeingContext(plugin, current: () => boolean) {
  const [collected, saved, memory] = await Promise.allSettled([
    collectSeeingReports(plugin.app), plugin.observationRepository.list(), plugin.sharedMemorySnapshot()
  ]);
  if (!current()) return null;
  const reports = collected.status === "fulfilled" ? collected.value : [];
  const observations = saved.status === "fulfilled" ? saved.value : [];
  const unavailable: SeeingSource[] = [];
  const results = [["reports", collected], ["questions", saved], ["diary", memory]] as const;
  const warning = results.flatMap(([source, item]) => {
    if (item.status !== "rejected") return [];
    unavailable.push(source);
    return [problemMessage(item.reason) || "读取没有完成，请稍后重试。"];
  }).join("\n");
  const recentStart = localDateString(addLocalDays(new Date(), -89)), today = localDateString(new Date());
  const hasRecent = memory.status === "fulfilled" && memory.value.snapshot.eventRecords.some(e => e.date >= recentStart && e.date <= today);
  const feedback = plugin.readingFeedback, dismissed = plugin.dismissedConnections;
  const reading = memory.status === "fulfilled" && saved.status === "fulfilled" ? seeingReading(reports, memory.value.snapshot, {
    reviewState: plugin.reviewState, memories: memory.value.items, snapshots: observations, longMemory: plugin.longMemory,
    dismissed, readingFeedback: feedback, callbackHistory: plugin.callbackHistory
  }) : null;
  if (reading && memory.status === "fulfilled") {
    const live = () => current() && feedback === plugin.readingFeedback && dismissed === plugin.dismissedConnections &&
      memory.value.revision === plugin.sharedMemory?.revision && plugin.isPrivacyUnlocked();
    await prepareReflections(plugin.app, reading, today, live);
    if (!live()) return null;
  }
  return { reports, observations, memory, hasRecent, today, reading, warning, unavailable, historyAvailable: saved.status === "fulfilled", reportsAvailable: collected.status === "fulfilled" };
}
