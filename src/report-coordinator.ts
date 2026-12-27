import { unchangedPreview } from "./report-format";
import { attachMonthHistory, attachWeekHistory } from "./month-source";
import { knownBy } from "./report-state";
import { memoryContext } from "./shared-memory";
import { TFile } from "obsidian";
import { completedPeriod, periodWeekStart } from "./date-utils";
import { generateEventBackfill, generateMonthlyReport, generateWeeklyReport } from "./generation";
import { showMindTraceNotice } from "./runtime-preamble";
import { llmGenerationFromProvider } from "./llm-metadata";
import { eventEntityDisambiguationProfiles, parseFrontmatter } from "./saved-journal";
import { reportSummaryFromMarkdown } from "./weekly-report";
import { localReviewAnalysis, narrativeMemoryContext, prepareReviewAnalysis, reviewPromptContext, stableReviewId, validateReviewAnalysis } from "./review-engine";

type ProgressCallback = ((progress: any) => void) | null;

function throwIfAborted(signal: AbortSignal | null) {
  if (signal?.aborted) throw new Error("任务已取消");
}

function missingEventSessions(source: any) {
  const sessions = Array.isArray(source.eventMissingSessions) ? source.eventMissingSessions : source.eventCalibrationSessions;
  return Array.isArray(sessions) ? sessions.filter((session: any) => session.eventState === "missing") : [];
}

function eventCountForWeek(source: any, week: string) {
  return (source.events?.records ?? []).filter((record: any) => (periodWeekStart(record.date) ?? record.date) === week).length;
}

export class ReportCoordinator {
  private readonly weeklyReportAttempts = new Set<string>();
  private readonly weeklyReportInFlight = new Map<string, Promise<any>>();
  private readonly weeklyReportSourceCache = new Map<string, any>();
  private readonly monthlyReportAttempts = new Set<string>();
  private readonly monthlyReportInFlight = new Map<string, Promise<any>>();
  private readonly monthlyReportSourceCache = new Map<string, any>();

  private readonly weeklyActivity = new Map<string, { state: string; message?: string }>();
  reportRunning(period: { type: string; start: string; end: string; status: string }) {
    const queue = period.type === "weekly" ? this.weeklyReportInFlight : this.monthlyReportInFlight;
    return queue.has(`${period.start}--${period.end}--${period.status ?? "complete"}`);
  }
  private readonly activityListeners = new Set<() => void>();
  weeklyTask(start: string) { return this.weeklyActivity.get(start); }
  get weeklyBusy() { return [...this.weeklyActivity.values()].some((item) => item.state === "running"); }
  onReportActivity(callback: () => void) { this.activityListeners.add(callback); return () => this.activityListeners.delete(callback); }
  private announceActivity() { for (const listener of this.activityListeners) listener(); }
  constructor(private readonly host: any) {}

  clearSourceCaches() {
    this.weeklyReportSourceCache.clear();
    this.monthlyReportSourceCache.clear();
  }

  invalidateSourceCaches(changedPaths: string[]) {
    // A newly created day cannot occur in a previously collected list of source files.
    if (changedPaths.length) this.clearSourceCaches();
  }

  private async sourceFor(cache: Map<string, Promise<any>>, key: string, repository: any, period: any) {
    let pending = cache.get(key);
    if (pending === undefined) {
      pending = Promise.resolve(repository.collect(period));
      cache.set(key, pending);
    }
    try { return await pending; }
    catch (error) {
      if (cache.get(key) === pending) cache.delete(key);
      throw error;
    }
  }

  async weeklyReportStatus(period = completedPeriod("weekly")) {
    const key = `${period.start}--${period.end}--${period.status ?? "complete"}`;
    const source = await this.sourceFor(this.weeklyReportSourceCache, key, this.host.weeklyReportRepository, period);
    const minimum = Math.min(7, Math.max(4, Number(this.host.settings.weeklyReportMinimumDays) || 5));
    const { file, completingPreview } = this.host.weeklyReportRepository.resolveWriteTarget(this.host.settings, period);
    if (file !== null) {
      const savedMtime = file.stat.mtime;
      const content = await this.host.app.vault.cachedRead(file);
      let metadata: Record<string, any> = {};
      try {
        metadata = parseFrontmatter(content);
      } catch {
      }
      const sourceChanged = metadata["period-end"] !== period.end || Number(metadata["mind-trace-report-version"]) !== 7 || Number(metadata["source-days"]) !== source.stats.days || Number(metadata["source-sessions"]) !== source.stats.sessions;
      return {
        kind: completingPreview || sourceChanged || this.host.weeklyReportRepository.isStale(file, source) ? "stale" : "ready",
        period,
        source,
        file,
        preview: completingPreview,
        savedThrough: metadata["period-end"],
        savedMtime,
        minimum,
        autoComplete: completingPreview && metadata["mind-trace-report"] === true && metadata["report-type"] === "weekly" &&
          metadata["period-start"] === period.start && source.stats.days >= minimum && this.host.isProviderConfigured() && unchangedPreview(content),
        recordedDays: Number(metadata["source-days"]) || 0,
        generatedAt: metadata["generated-at"] ?? "",
        summary: reportSummaryFromMarkdown(content)
      };
    }
    if (source.stats.days < minimum) return { kind: "insufficient", period, source, minimum };
    if (!this.host.isProviderConfigured()) return { kind: "unconfigured", period, source };
    return { kind: "missing", period, source };
  }

  memorySection(content, heading) {
    const marker = `## ${heading}`;
    const start = content.indexOf(marker);
    if (start === -1) return "";
    const contentStart = start + marker.length;
    const nextHeading = content.indexOf("\n## ", contentStart);
    return content.slice(contentStart, nextHeading === -1 ? content.length : nextHeading).trim();
  }
  async buildReportMemory(source, monthly) {
    if (!monthly) source.previousHandoff = [];
    source.reconstructionHints = [];
    const lines = [];
    if (typeof this.host.querySharedMemory === "function") {
      source.sharedMemory = await this.host.querySharedMemory({ purpose: monthly ? "monthly" : "weekly",
        subjects: [...new Set<string>((source.events?.records ?? []).flatMap(record => [record.title, ...(record.elements ?? []).map(entity => entity.name)]).filter(Boolean))].slice(0, 12),
        text: (source.events?.records ?? []).map(record => `${record.title} ${(record.elements ?? []).map(entity => entity.name).join(" ")}`).join("\n").slice(0, 12000),
        asOf: source.period.end, currentPeriodStart: source.period.start, recentDays: monthly ? 31 : 7, historyDays: monthly ? 365 : this.host.settings.weeklyReportExperience?.callbackRange === "previous-week" ? 14 : this.host.settings.weeklyReportExperience?.callbackRange === "four-weeks" ? 35 : 365, limit: 24 });
      lines.push(memoryContext(source.sharedMemory), "共享记忆中的用户修正、结束、搁置和否定优先于旧报告的描述。旧报告中的计划只是当时的快照，必须核对当前状态。");
    }
    if (monthly && this.host.reportReconstructionHints) source.reconstructionHints = await this.host.reportReconstructionHints(source);
    if (monthly && source.sharedMemory) {
      await attachMonthHistory(this.host.app, source);
      this.host.assertSharedMemoryCurrent?.(source.sharedMemory);
    }
    const preferences = Array.isArray(this.host.preferences) ? this.host.preferences : [];
    for (const item of (source.sharedMemory ? [] : preferences.filter(item => item.date && item.date <= source.period.end)).slice(0, 6)) lines.push(`偏好：${item.text}`);
    const calibrated = !source.sharedMemory && Array.isArray(this.host.userCalibratedMemory) ? this.host.userCalibratedMemory : [];
    const kindLabels = { judgment: "判断", thought: "想法", intention: "意向", goal: "目标" };
    for (const item of calibrated) {
      if (item.feedback !== "confirmed" || !item.date || item.date > source.period.end) continue;
      if (item.type === "experiment") {
        lines.push(`已采纳的小实验：${item.experiment}（不要重复建议；变化回响可追问效果）`);
      } else {
        lines.push(`已确认的变化（${kindLabels[item.kind] ?? item.kind}，${item.beforeDate}→${item.nowDate}）`);
      }
    }
    const confirmedFollowups = (source.sharedMemory ? [] : this.host.longMemory?.followups ?? []).filter((item) => item.date <= source.period.end);
    if (confirmedFollowups.length > 0) {
      const snapshot = await this.host.historyIndex.load();
      for (const item of confirmedFollowups) {
        const original = snapshot.eventRecords.find((record) => record.id === item.eventId);
        const outcome = snapshot.eventRecords.find((record) => record.id === item.outcomeId);
        if (!original || original.date > source.period.end || (item.outcomeId && (!outcome || outcome.date > source.period.end))) continue;
        const labels = { resolved: "已完成", abandoned: "已放下", paused: "暂时搁置", ongoing: "仍在继续" };
        lines.push(`用户在 ${item.date} 确认：${original.date} 的“${original.title}”${labels[item.status]}${outcome ? `；关联后续为 ${outcome.date} 的“${outcome.title}”` : "（当前确认，未关联日记证据）"}。不要继续把已完成、已放下或搁置的事项当作新待办。`);
      }
    }
    if (monthly && source.sharedMemory) return lines.join("\n");
    const comparison = source?.comparisonPeriod;
    if (comparison !== null && comparison !== void 0 && typeof comparison.start === "string") {
      const repository = monthly ? this.host.monthlyReportRepository : this.host.weeklyReportRepository;
      const previous = repository.find(this.host.settings, { start: comparison.start, end: comparison.end });
      if (previous !== null) {
        try {
          const content = await this.host.app.vault.cachedRead(previous);
          const priorMetadata = parseFrontmatter(content);
          if (!knownBy(priorMetadata["generated-at"], source.period.end)) return lines.join("\n");
          const continuities = this.memorySection(content, "几件事，走到了这里") || this.memorySection(content, "持续存在于生活里的东西") || this.memorySection(content, "最近持续出现");
          const openEnds = this.memorySection(content, "进入下个月") || this.memorySection(content, "还留到现在的事情") || this.memorySection(content, "还没有结束");
          const callbacks = this.memorySection(content, "有了后续") || this.memorySection(content, "记忆回响");
          if (!monthly) {
            const match = /<!-- mind-trace-weekly-narrative: ([\s\S]*?) -->/.exec(content);
            if (match) {
              const previousReport = JSON.parse(match[1]);
              const previousItems = previousReport.timeHandoff ?? {};
              source.previousHandoff = ["carryForward", "continuing"].flatMap((key) => (Array.isArray(previousItems[key]) ? previousItems[key] : []).map((entry) => ({ ...entry, kind: key, id: stableReviewId("handoff", `${entry.text}|${(entry.evidenceIds ?? []).join(",")}`) })));
            }
          }
          if (source.sharedMemory) {
            const requiredIds = (source.previousHandoff ?? []).flatMap(entry => entry.evidenceIds ?? []);
            source.sharedMemory = await this.host.querySharedMemory({ ...source.sharedMemory.query, requiredIds });
            const blocked = new Set(source.sharedMemory.blockedEvidenceIds ?? []);
            source.previousHandoff = (source.previousHandoff ?? []).filter(entry => !(entry.evidenceIds ?? []).some(id => blocked.has(id)));
            lines[0] = memoryContext(source.sharedMemory);
            // Old prose has no reliable revision links. Use source-backed memory and verified handoff instead.
            return lines.join("\n");
          }
          const handoff = this.memorySection(content, "时间交接");
          const nextWeek = this.memorySection(content, "带到下周");
          if (continuities.length > 0) {
            lines.push(`上期持续出现（用于判断继续出现与重新出现）：\n${continuities.slice(0, 800)}`);
          }
          if (openEnds.length > 0 || callbacks.length > 0) {
            const pending = [openEnds, callbacks].filter((part) => part.length > 0).join("\n");
            lines.push(`上期留下的未决与后续（先回应：有进展就写、无进展一句带过、没提到就安静跳过）：\n${pending.slice(0, 1200)}`);
          }
          if (handoff.length > 0 || nextWeek.length > 0) lines.push(`上期时间交接（只用于识别延续与明确带入本周的内容）：\n${[handoff, nextWeek].filter(Boolean).join("\n").slice(0, 1400)}`);
        } catch {
          if (source.sharedMemory) source.previousHandoff = [];
        }
      }
    }
    return lines.join("\n");
  }
  prepareReviewSource(source) {
    source.memoryExcludedIds = source.sharedMemory?.excludedIds ?? [];
    source.memoryEvidence = source.sharedMemory?.reviewEvidence ?? [];
    const input = prepareReviewAnalysis(source, this.host.reviewState, new Date());
    source.reviewInput = input;
    source.review = { comparison: input.comparison };
    source.reviewContext = reviewPromptContext(input);
    return input;
  }
  finalizeReviewReport(source, report, input) {
    const model = validateReviewAnalysis(report, input);
    const local = localReviewAnalysis(input);
    const modelCandidateIds = new Set(model.lightChanges.flatMap((item) => item.comparisonCandidateIds));
    const modelThreadIds = new Set(model.threadUpdates.map((item) => item.candidateId));
    const combined = {
      threadUpdates: [...model.threadUpdates, ...local.threadUpdates.filter((item) => !modelThreadIds.has(item.candidateId))],
      observations: model.observations.length > 0 ? model.observations : local.observations,
      lightChanges: [...model.lightChanges, ...local.lightChanges.filter((item) => !item.comparisonCandidateIds.some((id) => modelCandidateIds.has(id)))],
      compareHighlights: model.compareHighlights.length > 0 ? model.compareHighlights : local.compareHighlights,
      reflectionCandidates: model.reflectionCandidates,
      topicPulse: model.topicPulse ?? local.topicPulse
    };
    const evidenceDates = (ids) => [...new Set(input.evidenceCatalog.filter((item) => ids.includes(item.id)).map((item) => item.date))].sort();
    report.schemaVersion = 6;
    report.threadUpdates = combined.threadUpdates;
    report.observations = combined.observations.slice(0, input.periodType === "monthly" ? 4 : 3).map((item) => ({ ...item, id: stableReviewId("observation", stableReviewId("observation", `${item.type}|${String(item.statement).normalize("NFKC").toLocaleLowerCase()}`)), evidenceDates: evidenceDates(item.evidenceIds) }));
    report.lightChanges = combined.lightChanges.slice(0, input.periodType === "monthly" ? 5 : 3).map((item) => ({ ...item, id: stableReviewId("light-change", stableReviewId("change", `${item.type}|${String(item.statement).normalize("NFKC").toLocaleLowerCase()}`)), evidenceDates: evidenceDates(item.evidenceIds) }));
    report.compareHighlights = combined.compareHighlights;
    report.reflectionCandidates = combined.reflectionCandidates;
    report.topicPulse = combined.topicPulse;
    return combined;
  }
  async prepareWeeklySource(source, excludePath = "") {
    source.memoryContext = await this.buildReportMemory(source, false);
    if (excludePath && source.sharedMemory) {
      source.sharedMemory = { ...source.sharedMemory, items: source.sharedMemory.items.filter(item => item.documentPath !== excludePath) };
      source.memoryContext = memoryContext(source.sharedMemory);
    }
    if (source.sharedMemory) {
      const memory = source.sharedMemory;
      const selected = new Set(memory.items.flatMap(m => (m.sources ?? []).map(ref => ref.id)));
      memory.reviewEvidence = (memory.reviewEvidence ?? []).filter(ref => !ref.eventId || selected.has("event:" + ref.eventId));
      if (await attachWeekHistory(this.host.app, source)) source.memoryContext = memoryContext(memory);
      this.host.assertSharedMemoryCurrent?.(memory);
    }
    source.reviewPreferences = { ...this.host.settings.weeklyReportExperience };
    source.weeklyMinimumDays = Math.min(7, Math.max(4, Number(this.host.settings.weeklyReportMinimumDays) || 5));
    const reviewInput = this.prepareReviewSource(source);
    const evidenceById = new Map(reviewInput.evidenceCatalog.map((entry) => [entry.id, entry]));
    source.previousHandoff = (source.previousHandoff ?? []).map((entry) => ({ ...entry,
      evidenceIds: (entry.evidenceIds ?? []).filter((id) => evidenceById.has(id)),
      evidence: (entry.evidenceIds ?? []).map((id) => evidenceById.get(id)).filter(Boolean)
    })).filter((entry) => entry.evidenceIds.length > 0);
    source.narrativeMemoryContext = source.sharedMemory ? "" : narrativeMemoryContext(this.host.reviewState, source.period);
    return reviewInput;
  }
  async generateWeeklyReport(period = completedPeriod("weekly"), overwrite = false, automatic = false, onProgress: ProgressCallback = null, signal: AbortSignal | null = null) {
    const key = `${period.start}--${period.end}--${period.status ?? "complete"}`;
    if (automatic && this.weeklyReportAttempts.has(key)) return await this.weeklyReportStatus(period);
    const existingFlight = this.weeklyReportInFlight.get(key);
    if (existingFlight !== undefined) return await existingFlight;
    if (automatic) this.weeklyReportAttempts.add(key);
    if (this.weeklyBusy) throw new Error("另一个周记正在生成，请完成后再试");
    this.weeklyActivity.set(period.start, { state: "running" });
    this.announceActivity();
    const task = (async () => {
      onProgress?.({ stage: 1, total: 8, title: "读取本周记录", detail: "正在收集日记、已有事件和周记状态。" });
      this.weeklyReportSourceCache.delete(key);
      const status = await this.weeklyReportStatus(period);
      if (automatic && this.host.settings.weeklyReportAutoGenerate === false) return status;
      if (status.file && (automatic ? !status.autoComplete : !overwrite)) return status;
      if (status.file && status.source.stats.days < status.minimum) throw new Error(`至少需要 ${status.minimum} 个记录日才能更新回顾`);
      if (status.file && !this.host.isProviderConfigured()) throw new Error("请先在心迹设置中配置模型与 API Key");
      if (status.kind === "insufficient") throw new Error(`至少需要 ${status.minimum} 个记录日才能生成周记`);
      if (status.kind === "unconfigured") throw new Error("请先在心迹设置中配置模型与 API Key");
      throwIfAborted(signal);
      const expectedReportVersion = this.host.weeklyReportRepository.captureWriteVersion(this.host.settings, period);
      if ((expectedReportVersion?.path ?? null) !== (status.file?.path ?? null) || expectedReportVersion?.mtime !== status.savedMtime) {
        throw new Error("回顾文件发生了变化，请重新检查后再试");
      }
      if (automatic && status.file) expectedReportVersion.requireUnchangedPreview = true;
      let source = { ...status.source };
      const calibrationCount = missingEventSessions(source).length;
      onProgress?.({ stage: 2, total: 8, title: "整理图谱事件", detail: calibrationCount > 0 ? `发现 ${calibrationCount} 篇记录缺少事件，准备补全。` : "现有事件已经可以直接用于本周图谱。" });
      if (calibrationCount > 0) source = await this.calibrateWeeklyEvents(source, onProgress, { model: 3, write: 4, reload: 7, total: 8 }, signal);
      const versions = new Map((source.sourceFiles ?? []).map(file => [file.path, file.stat.mtime]));
      onProgress?.({ stage: 5, total: 8, title: "生成周记内容", detail: "正在根据整理后的日记和图谱事件生成本周回顾。" });
      throwIfAborted(signal);
      const reviewInput = await this.prepareWeeklySource(source, status.file?.path);
      throwIfAborted(signal);
      const provider = this.host.createProvider(signal);
      const report = {
        ...await generateWeeklyReport(provider, source, this.host.settings),
        generation: llmGenerationFromProvider(provider)
      };
      const reviewAnalysis = localReviewAnalysis(reviewInput);
      onProgress?.({ stage: 6, total: 8, title: "保存周记", detail: "正在把周记写入本地 Vault。" });
      throwIfAborted(signal);
      this.host.assertSharedMemoryCurrent?.(source.sharedMemory);
      const latest = await this.host.weeklyReportRepository.collect(period);
      throwIfAborted(signal);
      if ((latest.sourceFiles ?? []).length !== versions.size || (latest.sourceFiles ?? []).some(file => versions.get(file.path) !== file.stat.mtime)) {
        this.weeklyReportSourceCache.delete(key);
        throw new Error("生成周记期间日记已更新，请重新整理");
      }
      this.host.assertSharedMemoryCurrent?.(source.sharedMemory);
      const file = await this.host.weeklyReportRepository.save(this.host.settings, source, report, overwrite || (automatic && status.autoComplete === true), expectedReportVersion);
      await this.host.commitReportState(reviewInput, reviewAnalysis, report, file);
      onProgress?.({ stage: 7, total: 8, title: "构建图谱数据", detail: "正在重新汇总事件进展、体验/方向线索、实体和明确关系。" });
      this.host.emitMetricsChanged(source.currentSourceFiles?.map((file: TFile) => file.path) ?? source.sourceFiles?.map((file: TFile) => file.path) ?? []);
      return { kind: "ready", period, source, file, generatedAt: parseFrontmatter(await this.host.app.vault.cachedRead(file))["generated-at"] ?? "", summary: report.summary };
    })();
    this.weeklyReportInFlight.set(key, task);
    try {
      const result = await task;
      this.weeklyActivity.delete(period.start);
      return result;
    } catch (error) {
      if (signal?.aborted) this.weeklyActivity.delete(period.start);
      else this.weeklyActivity.set(period.start, { state: "error", message: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      this.weeklyReportInFlight.delete(key);
      this.announceActivity();
    }
  }

  async monthlyReportStatus(period = completedPeriod("monthly")) {
    const key = `${period.start}--${period.end}--${period.status ?? "complete"}`;
    const source = await this.sourceFor(this.monthlyReportSourceCache, key, this.host.monthlyReportRepository, period);
    const file = this.host.monthlyReportRepository.find(this.host.settings, period);
    if (file !== null) {
      const savedMtime = file.stat.mtime;
      const content = await this.host.app.vault.cachedRead(file);
      let metadata: Record<string, any> = {};
      try {
        metadata = parseFrontmatter(content);
      } catch {
      }
      if (metadata["mind-trace-report"] !== true || metadata["report-type"] !== "monthly" || metadata["period-start"] !== period.start) {
        throw new Error("月记路径下已有其他文件，请先核对原文件");
      }
      const sourceChanged = metadata["period-end"] !== period.end || Number(metadata["mind-trace-report-version"]) !== 6 || Number(metadata["source-days"]) !== source.stats.days || Number(metadata["source-sessions"]) !== source.stats.sessions || Number(metadata["source-active-weeks"]) !== source.stats.activeWeeks || metadata["period-status"] !== (period.status ?? "complete") || metadata["comparison-start"] !== source.comparisonPeriod.start || metadata["comparison-end"] !== source.comparisonPeriod.end;
      return {
        kind: sourceChanged || this.host.monthlyReportRepository.isStale(file, source) ? "stale" : "ready",
        preview: metadata["period-status"] === "partial" && period.status !== "partial",
        savedThrough: metadata["period-end"],
        savedMtime,
        minimum: 1,
        autoComplete: period.status !== "partial" && source.stats.days >= 1 && this.host.isProviderConfigured() && unchangedPreview(content),
        recordedDays: Number(metadata["source-days"]) || 0,
        period,
        source,
        file,
        generatedAt: metadata["generated-at"] ?? "",
        summary: reportSummaryFromMarkdown(content, "本月概览")
      };
    }
    const minimum = 1;
    if (source.stats.days < minimum) return { kind: "insufficient", period, source, minimum };
    if (!this.host.isProviderConfigured()) return { kind: "unconfigured", period, source };
    return { kind: "missing", period, source };
  }

  async generateMonthlyReport(period = completedPeriod("monthly"), overwrite = false, automatic = false, onProgress: ProgressCallback = null, signal: AbortSignal | null = null) {
    const key = `${period.start}--${period.end}--${period.status ?? "complete"}`;
    if (automatic && this.monthlyReportAttempts.has(key)) return await this.monthlyReportStatus(period);
    const existingFlight = this.monthlyReportInFlight.get(key);
    if (existingFlight !== undefined) return await existingFlight;
    if (automatic) this.monthlyReportAttempts.add(key);
    const task = (async () => {
      onProgress?.({ stage: 1, total: 8, title: "读取本月记录", detail: "正在收集日记、已有事件和月记状态。" });
      this.monthlyReportSourceCache.delete(key);
      const status = await this.monthlyReportStatus(period);
      if (automatic && this.host.settings.monthlyReportAutoGenerate === false) return status;
      if (status.file && (automatic ? !status.autoComplete : !overwrite)) return status;
      if (status.file && status.source.stats.days < status.minimum) throw new Error(`至少需要 ${status.minimum} 个记录日才能更新回顾`);
      if (status.file && !this.host.isProviderConfigured()) throw new Error("请先在心迹设置中配置模型与 API Key");
      if (status.kind === "insufficient") throw new Error("本月至少需要 1 个记录日才能生成月记");
      if (status.kind === "unconfigured") throw new Error("请先在心迹设置中配置模型与 API Key");
      if (automatic && (status.source.weekStats?.length ?? 0) < Math.max(1, Number(this.host.settings.monthlyReportMinimumWeeks) || 4)) return status;
      throwIfAborted(signal);
      const expectedReportVersion = this.host.monthlyReportRepository.captureWriteVersion(this.host.settings, period);
      if ((expectedReportVersion?.path ?? null) !== (status.file?.path ?? null) || expectedReportVersion?.mtime !== status.savedMtime) {
        throw new Error("回顾文件发生了变化，请重新检查后再试");
      }
      if (automatic && status.file) expectedReportVersion.requireUnchangedPreview = true;
      let source = { ...status.source };
      const calibrationCount = missingEventSessions(source).length;
      onProgress?.({ stage: 2, total: 8, title: "整理月度事件", detail: calibrationCount > 0 ? `发现 ${calibrationCount} 篇记录缺少事件，准备按自然周补全。` : "现有事件已经可以直接用于本月图谱。" });
      if (calibrationCount > 0) source = await this.calibrateMonthlyEvents(source, onProgress, { model: 3, write: 4, reload: 7, total: 8 }, signal);
      const versions = new Map((source.sourceFiles ?? []).map(file => [file.path, file.stat.mtime]));
      onProgress?.({ stage: 5, total: 8, title: "回看这一个月", detail: "正在对照不同周的日记，核实事情的后续和例外。" });
      throwIfAborted(signal);
      source.memoryContext = await this.buildReportMemory(source, true);
      const reviewInput = this.prepareReviewSource(source);
      const provider = this.host.createProvider(signal);
      const report = {
        ...await generateMonthlyReport(provider, source, this.host.settings),
        generation: llmGenerationFromProvider(provider)
      };
      const reviewAnalysis = this.finalizeReviewReport(source, report, reviewInput);
      onProgress?.({ stage: 6, total: 8, title: "保存月记", detail: "正在把月记写入本地 Vault。" });
      throwIfAborted(signal);
      const latest = await this.host.monthlyReportRepository.collect(period);
      throwIfAborted(signal);
      if ((latest.sourceFiles ?? []).length !== versions.size || (latest.sourceFiles ?? []).some(file => versions.get(file.path) !== file.stat.mtime)) {
        this.monthlyReportSourceCache.delete(key);
        throw new Error("生成月记期间日记已更新，原月记已保留，请重新整理");
      }
      this.host.assertSharedMemoryCurrent?.(source.sharedMemory);
      const file = await this.host.monthlyReportRepository.save(this.host.settings, source, report, overwrite || (automatic && status.autoComplete === true), expectedReportVersion);
      await this.host.commitReportState(reviewInput, reviewAnalysis, report, file);
      onProgress?.({ stage: 7, total: 8, title: "构建月度图谱", detail: "正在重新汇总整月事件进展、体验/方向线索、实体和明确关系。" });
      this.host.emitMetricsChanged(source.currentSourceFiles?.map((file: TFile) => file.path) ?? source.sourceFiles?.map((file: TFile) => file.path) ?? []);
      return { kind: "ready", period, source, file, generatedAt: parseFrontmatter(await this.host.app.vault.cachedRead(file))["generated-at"] ?? "", summary: report.summary };
    })();
    this.monthlyReportInFlight.set(key, task);
    this.announceActivity();
    try {
      return await task;
    } finally {
      this.monthlyReportInFlight.delete(key);
      this.announceActivity();
    }
  }

  async regenerateInvalidEvents(source: any, onProgress: ProgressCallback = null, progressPlan = { model: 2, write: 3, reload: 4, total: 4 }, signal: AbortSignal | null = null) {
    const mutable = source.eventInvalidSessions;
    if (mutable.length === 0) return source;
    const monthly = source.period.type === "monthly";
    const grouped = new Map<string, any[]>();
    for (const session of mutable) {
      const week = periodWeekStart(session.date) ?? session.date;
      const values = grouped.get(week) ?? [];
      values.push(session);
      grouped.set(week, values);
    }
    const readySessions = Array.isArray(source.eventReadySessions) ? source.eventReadySessions : [...source.eventReviewedSessions, ...source.eventCalibrationSessions.filter((session: any) => session.eventState === "ready")];
    const weeklyLimit = Number(this.host.settings.weeklyEventLimit) || 50;
    const plans = [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([week, sessions]) => {
      const preservedSessions = readySessions.filter((session: any) => (periodWeekStart(session.date) ?? session.date) === week);
      const preservedCount = preservedSessions.reduce((sum: number, session: any) => sum + session.events.length, 0);
      return { week, sessions, preservedSessions, preservedCount, maximum: Math.max(0, weeklyLimit - preservedCount) };
    });
    const fullWeek = plans.find((plan) => plan.maximum === 0);
    if (fullWeek !== undefined) throw new Error(`${fullWeek.week} 已有 ${fullWeek.preservedCount} 件有效事件，达到每周上限；未改写结构不匹配的记录。请提高每周事件上限后重试。`);
    const results: any[] = [];
    onProgress?.({ stage: progressPlan.model, total: progressPlan.total, title: monthly ? "按自然周重新抽取" : "重新抽取事件", detail: monthly ? `正在依次处理 ${plans.length} 个自然周中的 ${mutable.length} 篇记录。` : `正在从 ${mutable.length} 篇记录的正文与切片重新抽取详细事件。` });
    let segment = 0;
    for (const plan of plans) {
      throwIfAborted(signal);
      segment += 1;
      const knownElements = eventEntityDisambiguationProfiles(source.events.records, monthly ? 60 : 50, plan.sessions);
      const provider = this.host.createProvider(signal);
      const generated = await generateEventBackfill(provider, plan.sessions, knownElements, plan.maximum, plan.preservedSessions);
      const generation = llmGenerationFromProvider(provider);
      results.push(...generated.map((result) => ({ ...result, generation })));
      onProgress?.({ stage: progressPlan.model, total: progressPlan.total, title: monthly ? "按自然周重新抽取" : "重新抽取事件", detail: monthly ? `已完成 ${segment}/${plans.length} 个自然周。` : `已完成 ${plan.sessions.length} 篇记录的模型抽取。` });
    }
    throwIfAborted(signal);
    onProgress?.({ stage: progressPlan.write, total: progressPlan.total, title: "校验并逐篇写回", detail: "正在校验新事件并替换对应章节；已有效事件保持不变。", current: 0, count: new Set(results.map((result) => result.source.filePath)).size });
    const outcome = await this.host.repository.applyEventBackfill(results, (current: number, count: number) => onProgress?.({ stage: progressPlan.write, total: progressPlan.total, title: "校验并逐篇写回", detail: "正在保存通过校验的新事件。", current, count }));
    await this.host.markReviewStateDirty([...new Set(outcome.succeeded.map((item: any) => item.filePath))]);
    if (outcome.failed.length > 0) {
      const succeededFiles = new Set(outcome.succeeded.map((item: any) => item.filePath)).size;
      const failedFiles = new Set(outcome.failed.map((item: any) => item.filePath)).size;
      throw new Error(`批量重新生成部分完成：已写回 ${succeededFiles} 篇文件，${failedFiles} 篇未写回。${[...new Set<string>(outcome.failed.map((failure: any) => failure.message))].join("；")}`);
    }
    onProgress?.({ stage: progressPlan.reload, total: progressPlan.total, title: "重新汇总图谱", detail: "正在读取写回后的事件并更新图谱数据。" });
    return await (monthly ? this.host.monthlyReportRepository : this.host.weeklyReportRepository).collect(source.period);
  }

  async calibrateWeeklyEvents(source: any, onProgress: ProgressCallback = null, progressPlan = { model: 2, write: 3, reload: 4, total: 5 }, signal: AbortSignal | null = null) {
    const mutable = missingEventSessions(source);
    if (mutable.length === 0) return source;
    const existing = source.events?.records?.length ?? 0;
    const maximum = Math.max(0, (Number(this.host.settings.weeklyEventLimit) || 50) - existing);
    if (maximum === 0) {
      showMindTraceNotice(`本周已有 ${existing} 件有效事件，已达到设置上限；未补全缺失事件。`, 8e3);
      return source;
    }
    const knownElements = eventEntityDisambiguationProfiles(source.events.records, 60, mutable);
    const preservedSessions = source.eventReviewedSessions;
    onProgress?.({ stage: progressPlan.model, total: progressPlan.total, title: "补全图谱事件", detail: `正在从 ${mutable.length} 篇缺少事件的记录中提取事件、实体和关系。` });
    throwIfAborted(signal);
    const provider = this.host.createProvider(signal);
    const generated = await generateEventBackfill(provider, mutable, knownElements, maximum, preservedSessions);
    const generation = llmGenerationFromProvider(provider);
    const results = generated.map((result) => ({ ...result, generation }));
    throwIfAborted(signal);
    onProgress?.({ stage: progressPlan.write, total: progressPlan.total, title: "写回日记事件", detail: "正在逐篇保存补全结果。", current: 0, count: new Set(results.map((result) => result.source.filePath)).size });
    const outcome = await this.host.repository.applyEventBackfill(results, (current: number, count: number) => onProgress?.({ stage: progressPlan.write, total: progressPlan.total, title: "写回日记事件", detail: "正在保存通过校验的补全结果。", current, count }));
    await this.host.markReviewStateDirty([...new Set(outcome.succeeded.map((item: any) => item.filePath))]);
    if (outcome.failed.length > 0) {
      const succeededFiles = new Set(outcome.succeeded.map((item: any) => item.filePath)).size;
      const failedFiles = new Set(outcome.failed.map((item: any) => item.filePath)).size;
      throw new Error(`事件补全部分完成：已写回 ${succeededFiles} 篇，${failedFiles} 篇未写回。${[...new Set<string>(outcome.failed.map((failure: any) => failure.message))].join("；")}`);
    }
    onProgress?.({ stage: progressPlan.reload, total: progressPlan.total, title: "重新汇总图谱", detail: "正在读取写回后的事件并重建图谱数据。" });
    return await this.host.weeklyReportRepository.collect(source.period);
  }

  async calibrateMonthlyEvents(source: any, onProgress: ProgressCallback = null, progressPlan = { model: 2, write: 3, reload: 4, total: 5 }, signal: AbortSignal | null = null) {
    const mutable = missingEventSessions(source);
    if (mutable.length === 0) return source;
    const grouped = new Map<string, any[]>();
    for (const session of mutable) {
      const week = periodWeekStart(session.date) ?? session.date;
      const values = grouped.get(week) ?? [];
      values.push(session);
      grouped.set(week, values);
    }
    const preserved = source.eventReviewedSessions;
    const results: any[] = [];
    const expectedMtimes = new Map(source.sourceFiles.map((file: TFile) => [file.path, file.stat.mtime]));
    onProgress?.({ stage: progressPlan.model, total: progressPlan.total, title: "按周补全月度事件", detail: `正在依次整理 ${grouped.size} 个自然周片段。` });
    let segment = 0;
    for (const [week, sessions] of [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right))) {
      throwIfAborted(signal);
      segment += 1;
      const preservedSessions = preserved.filter((item: any) => (periodWeekStart(item.date) ?? item.date) === week);
      const existing = eventCountForWeek(source, week);
      const maximum = Math.max(0, (Number(this.host.settings.weeklyEventLimit) || 50) - existing);
      if (maximum === 0) {
        onProgress?.({ stage: progressPlan.model, total: progressPlan.total, title: "按周补全月度事件", detail: `${week} 已有 ${existing} 件有效事件，达到每周上限，跳过缺失事件补全。` });
        continue;
      }
      const knownElements = eventEntityDisambiguationProfiles(source.events.records, 60, sessions);
      const provider = this.host.createProvider(signal);
      const generated = await generateEventBackfill(provider, sessions, knownElements, maximum, preservedSessions);
      const generation = llmGenerationFromProvider(provider);
      results.push(...generated.map((result) => ({ ...result, generation })));
      onProgress?.({ stage: progressPlan.model, total: progressPlan.total, title: "按周补全月度事件", detail: `已完成 ${segment}/${grouped.size} 个自然周片段。` });
    }
    if (results.length === 0) return source;
    throwIfAborted(signal);
    const changed = source.sourceFiles.find((file: TFile) => {
      const current = this.host.app.vault.getAbstractFileByPath(file.path);
      return !(current instanceof TFile) || current.stat.mtime !== expectedMtimes.get(file.path);
    });
    if (changed !== undefined) throw new Error(`月度补全期间日记发生了修改，已停止写回：${changed.path}`);
    onProgress?.({ stage: progressPlan.write, total: progressPlan.total, title: "写回月度事件", detail: "正在逐篇保存各自然周补全结果。", current: 0, count: new Set(results.map((result) => result.source.filePath)).size });
    const outcome = await this.host.repository.applyEventBackfill(results, (current: number, count: number) => onProgress?.({ stage: progressPlan.write, total: progressPlan.total, title: "写回月度事件", detail: "正在逐篇保存各自然周补全结果。", current, count }));
    await this.host.markReviewStateDirty([...new Set(outcome.succeeded.map((item: any) => item.filePath))]);
    if (outcome.failed.length > 0) {
      const succeededFiles = new Set(outcome.succeeded.map((item: any) => item.filePath)).size;
      const failedFiles = new Set(outcome.failed.map((failure: any) => failure.filePath)).size;
      throw new Error(`月度事件补全部分完成：已写回 ${succeededFiles} 篇文件，${failedFiles} 篇未写回。${[...new Set<string>(outcome.failed.map((failure: any) => failure.message))].join("；")}`);
    }
    onProgress?.({ stage: progressPlan.reload, total: progressPlan.total, title: "重新汇总月度图谱", detail: "正在读取写回后的事件并重建月度图谱数据。" });
    return await this.host.monthlyReportRepository.collect(source.period);
  }
}
