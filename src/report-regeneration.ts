import { TFile } from "obsidian";
import { parseFrontmatter } from "./saved-journal";
import { addLocalDays, localDateString, parseLocalDate, periodWeekStart } from "./date-utils";
import { generateMonthlyReport, generateWeeklyReport } from "./generation";
import { monthlyReportMarkdown, weeklyReportMarkdown } from "./weekly-report";
import { parseSavedReport } from "./saved-weekly-report-view";
import { llmGenerationFromProvider } from "./llm-metadata";
import { localReviewAnalysis } from "./review-engine";
import { memoryContext } from "./shared-memory";

import { reportStandard, personalReportNotes, regeneratedMarkdown } from "./report-format";
export { REPORT_STANDARD, WEEKLY_STANDARD, personalReportNotes, regeneratedMarkdown } from "./report-format";
export function reportRegenerationTarget(path: string, content: string) {
  const fm = parseFrontmatter(content);
  if (fm["mind-trace-report"] !== true || !["weekly", "monthly"].includes(String(fm["report-type"]))) return null;
  const start = fm["period-start"], end = fm["period-end"];
  if (typeof start !== "string" || typeof end !== "string" || !parseLocalDate(start) || !parseLocalDate(end) || start > end) throw new Error(`${path} 的周期日期无效，需先修正`);
  if (end > localDateString(new Date())) throw new Error(`${path} 的截止日期在未来，请先核对周期`);
  return { path, period: { type: fm["report-type"], start, end, status: fm["period-status"] === "partial" ? "partial" : "complete" }, outdated: fm["report-standard"] !== reportStandard(fm["report-type"]) };
}
export function orderRegenerationTargets<T extends { path: string; period: { type: string; start: string } }>(targets: T[]) {
  return [...targets].sort((a, b) => a.period.type === b.period.type ? a.period.start.localeCompare(b.period.start) || a.path.localeCompare(b.path) : a.period.type === "weekly" ? -1 : 1);
}
export async function scanRegenerationTargets(app: any) {
  const targets = [], errors = [];
  for (const file of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm?.["mind-trace-report"]) continue;
    try { const target = reportRegenerationTarget(file.path, await app.vault.read(file)); if (target) targets.push(target); }
    catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
  }
  return { targets: orderRegenerationTargets(targets), errors };
}
function assertVersions(host: any, versions: { path: string; mtime: number }[]) {
  host.assertOperational();
  if (host.isPrivacyUnlocked && !host.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
  for (const version of versions) {
    const file = host.app.vault.getAbstractFileByPath(version.path);
    if (!(file instanceof TFile) || file.stat.mtime !== version.mtime) throw new Error("报告或日记在生成期间发生变化，请重新生成草稿；原报告未替换。");
  }
}
async function collectStableSource(host: any, repository: any, period: any) {
  const before = new Map(host.app.vault.getMarkdownFiles().map(file => [file.path, file.stat.mtime]));
  const source = await repository.collect(period);
  for (const file of source.sourceFiles ?? []) {
    if (before.get(file.path) !== file.stat.mtime) throw new Error("读取期间日记已变化，请重试；原报告未替换");
  }
  return source;
}
/** Drafts do not replace reports or commit derived memory. */
export async function prepareReportRegeneration(host: any, path: string, signal: AbortSignal, progress: (text: string) => void = () => {}) {
  host.assertOperational();
  if (!host.isProviderConfigured()) throw new Error("请先在设置中配置模型");
  const file = host.app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) throw new Error("报告已移动或删除，请重新扫描");
  const version = { path, mtime: file.stat.mtime };
  const original = await host.app.vault.read(file);
  const target = reportRegenerationTarget(path, original);
  if (!target) throw new Error("请选择周记或月记文件");
  const monthly = target.period.type === "monthly";
  const repository = monthly ? host.monthlyReportRepository : host.weeklyReportRepository;
  progress("读取已保存的日记正文、自评、事件与切片");
  let source = await collectStableSource(host, repository, target.period);
  if (!source.stats.days) throw new Error("没有找到该周期的日记，原报告保留");
  const check = () => { assertVersions(host, [version]); if (signal.aborted) throw new Error("已取消；原报告未替换"); };
  check();
  if ((source.eventMissingSessions ?? []).length) {
    progress("补全日记中缺少的事件");
    if (monthly) await host.reportCoordinator.calibrateMonthlyEvents(source, null, undefined, signal);
    else await host.reportCoordinator.calibrateWeeklyEvents(source, null, undefined, signal);
    source = await collectStableSource(host, repository, target.period);
  }
  const versions = [version, ...(source.sourceFiles ?? []).map(f => ({ path: f.path, mtime: f.stat.mtime }))];
  let reviewInput;
  if (monthly) {
    source.memoryContext = await host.reportCoordinator.buildReportMemory(source, true);
    if (source.sharedMemory) {
      source.sharedMemory = { ...source.sharedMemory, items: source.sharedMemory.items.filter(item => item.documentPath !== path) };
      source.memoryContext = memoryContext(source.sharedMemory);
    }
    source.narrativeMemoryContext = "";
    reviewInput = host.reportCoordinator.prepareReviewSource(source);
  } else {
    reviewInput = await host.reportCoordinator.prepareWeeklySource(source, path);
  }
  progress("按最新标准生成草稿"); check();
  const provider = host.createProvider(signal);
  const report = { ...await (monthly ? generateMonthlyReport(provider, source, host.settings) : generateWeeklyReport(provider, source, host.settings)), generation: llmGenerationFromProvider(provider) };
  const reviewAnalysis = monthly ? host.reportCoordinator.finalizeReviewReport(source, report, reviewInput) : localReviewAnalysis(reviewInput);
  check(); assertVersions(host, versions);
  host.assertSharedMemoryCurrent?.(source.sharedMemory);
  const rendered = monthly ? monthlyReportMarkdown(source, report) : weeklyReportMarkdown(source, report);
  parseSavedReport(rendered, parseFrontmatter(rendered));
  return { target, file, version, versions, original, rendered, source, signal, report, reviewInput, reviewAnalysis, notes: personalReportNotes(original), generation: crypto.randomUUID() };
}
export async function commitReportRegeneration(host: any, draft: Awaited<ReturnType<typeof prepareReportRegeneration>>, notes: string) {
  const guard = () => {
    if (draft.signal.aborted) throw new Error("已取消；原报告未替换");
    assertVersions(host, draft.versions);
    host.assertSharedMemoryCurrent?.(draft.source.sharedMemory);
  };
  guard();
  const repository = draft.target.period.type === "monthly" ? host.monthlyReportRepository : host.weeklyReportRepository;
  const fresh = await collectStableSource(host, repository, draft.target.period);
  const previousPaths = draft.versions.slice(1).map(v => v.path).sort();
  const currentPaths = (fresh.sourceFiles ?? []).map(f => f.path).sort();
  if (JSON.stringify(previousPaths) !== JSON.stringify(currentPaths)) throw new Error("日记来源范围已变化，请重新生成草稿");
  guard();
  host.assertSharedMemoryCurrent?.(draft.source.sharedMemory);
  if (await host.app.vault.read(draft.file) !== draft.original) throw new Error("原文已改变，请重新生成草稿");
  const content = regeneratedMarkdown(draft.rendered, notes, draft.generation);
  parseSavedReport(content, parseFrontmatter(content));
  // The repository snapshots the original and compares it again inside Vault.process.
  await host.weeklyReportRepository.replaceExisting(draft.file, content, draft.version, "报告", guard);
  await host.commitReportState(draft.reviewInput, draft.reviewAnalysis, draft.report, draft.file);
  host.reportCoordinator.clearSourceCaches();
  host.emitMetricsChanged([draft.file.path]);
  return draft.file;
}

/** Isolated read-only path. It never calls a backfill, a report-status transition or a save. */
export async function trialWeek(host: any, date: string, signal: AbortSignal, now = new Date()) {
  const today = localDateString(now);
  const start = periodWeekStart(date);
  if (!start || date > today) throw new Error("请选择今天或之前的日期");
  const sunday = localDateString(addLocalDays(parseLocalDate(start), 6));
  const period = { type: "weekly", start, end: sunday >= today ? today : sunday, status: sunday >= today ? "partial" : "complete" };
  const versions: { path: string; mtime: number }[] = [];
  const check = () => {
    if (signal.aborted) throw new Error("已取消试写");
    assertVersions(host, versions);
  };
  check();
  if (!host.isProviderConfigured()) throw new Error("请先在设置中配置模型");
  const repository = host.weeklyReportRepository;
  const file = repository.find(host.settings, period);
  if (file) versions.push({ path: file.path, mtime: file.stat.mtime });
  const original = file ? await host.app.vault.cachedRead(file) : "";
  const source = await collectStableSource(host, repository, period);
  if (!source.stats.days) throw new Error("这一周还没有可读取的日记");
  versions.push(...source.sourceFiles.map(f => ({ path: f.path, mtime: f.stat.mtime })));
  check();
  await host.reportCoordinator.prepareWeeklySource(source, file?.path);
  check();
  const provider = host.createProvider(signal);
  const counts = { requests: 0, repairs: 0, backfills: 0 };
  const begin = Date.now();
  const report = await generateWeeklyReport({ generate: async (messages, mode) => {
    check();
    counts.requests++;
    if (mode === "repair") counts.repairs++;
    return provider.generate(messages, mode);
  } }, source, host.settings);
  check();
  host.assertSharedMemoryCurrent?.(source.sharedMemory);
  const rendered = weeklyReportMarkdown(source, report);
  parseSavedReport(rendered, parseFrontmatter(rendered));
  const old = original ? parseFrontmatter(original) : {};
  return { period, original, rendered, days: source.stats.days, missing: source.eventMissingSessions.length + source.eventInvalidSessions.length,
    oldStandard: old["report-standard"] || "旧版", oldVersion: old["mind-trace-report-version"] || "未知", ...counts, elapsed: Date.now() - begin };
}
