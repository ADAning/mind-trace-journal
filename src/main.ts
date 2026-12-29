import { JournalInspection, type InspectionOptions } from "./journal-inspection-ui";
import { journalMetadata, rememberDays } from "./journal-days";
import { writingMemoryScope } from "./local-diary";
import { eventRelations } from "./memory-relations";
import { writingMaterials } from "./follow-up-context";
import { normalizeQuietRules, type QuietRule } from "./reading-feedback";
import { mirrorReadingEvidence } from "./mirror";
import { clearLandscapeCache } from "./landscape";
import { normalizeInquiry } from "./life-review";
import { discoveryFingerprint } from "./week-editor";
import { clearSeeingDrafts, groupSeeingHistory } from "./seeing-history";
import { applyMirrorCorrections, mirrorMemoryContext, reportsForInquiry } from "./mirror-sources";
import { mergeReportState } from "./review-engine";
import { WeekTrialModal } from "./week-trial-ui";
import { ReportRegenerationModal } from "./report-regeneration-ui";
import { SharedMemoryState, MemoryItem, MemoryQuery, normalizeSharedMemory, projectMemory, applyMemoryRevisions, queryMemory, memoryContext, preferenceRecall, reviseMemory } from "./shared-memory";
import { MemoryDocumentIndex, projectDocumentMemory, applyReportMemoryConstraints, invalidateReplacedReportMemory, retrospectiveWeeklyHints } from "./document-memory";
import { ReportDelivery, normalizeReportReceipts } from "./report-delivery";
import { DraftDataWriter } from "./draft-autosave";
import { DeviceSync, type SyncConflict, type SyncStatus } from "./device-sync";
import { BaselineChanged, SyncUnavailable } from "./sync-files";
import { openDeviceSync } from "./device-sync-ui";
import { restoreDrafts, selectDraftDay, withoutDraft } from "./dated-drafts";
import { addQuickAnswer, quickDestination, QuickEntryModal, type QuickAnswer, type QuickTarget } from "./quick-entry";
import { originalJournal } from "./original-journal";
import { resolveJournalFolder } from "./paths";
import { LongMemory, normalizeLongMemory } from "./long-memory";
import { changedNames, readStageNames, type StageName } from "./life-map/stage-names";
// src/main.ts
import * as obsidian from "obsidian";
import { computeObservationMaturity, observationEvidenceCatalog } from "./conversation";
import { callbackHistoryEntry, callbackShownToday, normalizeCallbackHistory } from "./continuity";
import { calibratedMemoryEntry, echoFeedbackEntry, experimentMemoryEntry, normalizeEchoFeedback, normalizePreferences, normalizeUserCalibratedMemory, preferenceEntry } from "./evidence";
import { credentialAvailable, resolveCredential } from "./credentials";
import { completedPeriod, entryDateWithTime, localDateString, parseLocalDate } from "./date-utils";
import { createDraft, DEFAULT_SETTINGS, emptySelfObservation, normalizePluginSettings } from "./defaults";
import { generateObservation } from "./generation";
import { JOURNAL_VIEW_TYPE, JournalView } from "./journal-view";
import { clearMetricsIndex, collectMetrics, metricsFileTracked, removeMetricsFile, renameMetricsFile, updateMetricsFile } from "./metrics";
import { PrivacyController } from "./privacy-controller";
import { HttpLlmProvider, OBSERVATION_VIEW_TYPE, SavedObservationView, isBaseUrlProvider } from "./providers";
import { llmGenerationFromProvider } from "./llm-metadata";
import { ReportCoordinator } from "./report-coordinator";
import { mindTraceWorkspaceDocument, showMindTraceNotice } from "./runtime-preamble";
import { parseFrontmatter, JournalHistoryIndex, SAVED_JOURNAL_VIEW_TYPE, SavedJournalView, clearParsedJournalCaches, invalidateParsedJournal } from "./saved-journal";
import { SavedWeeklyReportView, WEEKLY_REPORT_VIEW_TYPE } from "./saved-weekly-report-view";
import { MindTraceSettingTab } from "./settings";
import { JournalRepository } from "./storage";
import { MonthlyReportRepository, ObservationRepository, WeeklyReportRepository } from "./weekly-report";
import { applyReviewFeedback, createReviewState, markReviewStateDirty, mergeReviewAnalysis, narrativeFeedback, normalizeReviewState, prepareReviewAnalysis, registerWeeklyNarrative, ReviewAnalysisInput, ReviewFeedbackValue, ReviewState, ValidatedReviewAnalysis } from "./review-engine";

function isSettingsManager(value) {
  return typeof value === "object" && value !== null && typeof Reflect.get(value, "open") === "function" && typeof Reflect.get(value, "openTabById") === "function";
}

var MindTracePlugin = class extends obsidian.Plugin {
  settings: any = structuredClone(DEFAULT_SETTINGS);
  draft: any = null;
  otherDrafts: Record<string, any> = {};
  private supersededDrafts = new WeakSet<object>();
  private deviceSync: DeviceSync | null = null;
  private deviceQueue: Promise<void> = Promise.resolve();
  private syncListeners = new Set<() => void>();
  private syncReadProblem = "";
  private syncWriteProblem = "";
  private get syncProblem() { return this.syncWriteProblem || this.syncReadProblem; }
  private syncChecking = false;
  private syncGeneration = 0;
  private dataWriter = new DraftDataWriter(
    snapshot => {
      if (this.deviceSync) return this.queueDevice(async () => { await this.deviceSync.write(snapshot); }, true);
      if (this.manifest?.id) return Promise.reject(new SyncUnavailable());
      return this.saveData(snapshot);
    },
    data => this.deviceSync ? this.deviceSync.capture(data) : JSON.parse(JSON.stringify(data))
  );
  longMemory: LongMemory = normalizeLongMemory(null);
  sharedMemory: SharedMemoryState = normalizeSharedMemory(null);
  private sharedMemoryWrite: Promise<void> = Promise.resolve();
  private memoryWrite: Promise<void> = Promise.resolve();
  repository;
  weeklyReportRepository;
  monthlyReportRepository;
  observationRepository;
  historyIndex;
  callbackHistory = [];
  preferences = [];
  userCalibratedMemory = [];
  echoFeedback = [];
  dismissedConnections: string[] = [];
  readingFeedback: QuietRule[] = [];
  lifeStageNames: StageName[] = [];
  reviewState: ReviewState = createReviewState(new Date());
  private reviewStateWrite: Promise<void> = Promise.resolve();
  reportCoordinator;
  reportDelivery: ReportDelivery;
  reportReceipts = {};
  sourceEditLeaves = /* @__PURE__ */ new WeakMap();
  privacyController;
  private settingsTab?: InstanceType<typeof MindTraceSettingTab>;
  metricsListeners = /* @__PURE__ */ new Set<() => void>();
  draftListeners = /* @__PURE__ */ new Set<() => void>();
  llmActivities = /* @__PURE__ */ new Map();
  llmActivitySequence = 0;
  unloading = false;
  lifecycleAbortController = new AbortController();
  activeOperations = /* @__PURE__ */ new Set<{ cancelFromPlugin?: () => void }>();
  pendingTimeouts = /* @__PURE__ */ new Map();
  openMindTraceFileTimers = /* @__PURE__ */ new Map();
  get ownerWindow() {
    return mindTraceWorkspaceDocument(this.app).defaultView ?? activeWindow;
  }
  async onload() {
    this.unloading = false;
    this.lifecycleAbortController = new AbortController();
    let loading = false;
    let retry: number | null = null;
    const start = async (manual: boolean) => {
      if (loading || this.unloading || this.privacyController) return;
      loading = true;
      this.cancelTimeout(retry);
      const waiting = retry !== null;
      try {
        await this.loadPluginData();
      } catch (error) {
        if (this.unloading) return;
        if (!(error instanceof SyncUnavailable)) throw error;
        // iCloud may deliver the head before its analysis or another head.
        // Do not mount a partial journal or let a stale privacy gate open.
        if (manual) showMindTraceNotice("心迹暂未打开。" + error.message + "将自动重试，也可以运行「检查多设备同步」。", 9000);
        retry = this.scheduleTimeout(() => { void start(false); }, 30_000);
        return;
      } finally {
        loading = false;
      }
      if (this.unloading) return;
      this.startWorkspace();
      if (waiting) showMindTraceNotice("同步文件已就绪，可以打开心迹。");
    };
    this.addCommand({ id: "check-device-sync", name: "检查多设备同步", callback: () => {
      if (this.privacyController) openDeviceSync(this);
      else void start(true);
    } });
    await start(true);
  }
  private startWorkspace() {
    const assertOperational = () => this.assertOperational();
    this.repository = new JournalRepository(this.app, assertOperational);
    this.weeklyReportRepository = new WeeklyReportRepository(this.app, assertOperational);
    this.monthlyReportRepository = new MonthlyReportRepository(this.app, assertOperational);
    this.observationRepository = new ObservationRepository(this.app, () => {
      assertOperational();
      if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    });
    this.historyIndex = new JournalHistoryIndex(this);
    this.reportCoordinator = new ReportCoordinator(this);
    this.reportDelivery = new ReportDelivery(this);
    this.privacyController = new PrivacyController(this);
    this.registerView(
      JOURNAL_VIEW_TYPE,
      (leaf) => new JournalView(leaf, this)
    );
    this.registerView(
      SAVED_JOURNAL_VIEW_TYPE,
      (leaf) => new SavedJournalView(leaf, this)
    );
    this.registerView(
      WEEKLY_REPORT_VIEW_TYPE,
      (leaf) => new SavedWeeklyReportView(leaf, this)
    );
    this.registerView(
      OBSERVATION_VIEW_TYPE,
      (leaf) => new SavedObservationView(leaf, this)
    );
    this.addRibbonIcon("notebook-pen", "打开心迹记录", () => {
      void this.openJournal();
    });
    this.addCommand({
      id: "open-journal",
      name: "打开记录",
      callback: () => {
        void this.openJournal();
      }
    });
    this.addCommand({
      id: "lock",
      name: "立即锁定",
      callback: () => {
        this.lockPrivacy(true);
      }
    });
    this.addCommand({ id: "check-journal-integrity", name: "检查记录完整性", callback: () => this.openJournalInspection() });
    this.addCommand({ id: "quick-entry", name: "随手记", callback: () => this.openQuickEntry() });
    this.addCommand({ id: "open-seeing", name: "打开照见", callback: () => { void this.openSeeing(); } });
    this.addCommand({ id: "trial-week", name: "只读试写周记", callback: () => this.openWeekTrial() });
    this.addCommand({ id: "regenerate-period-reports", name: "按最新标准重新生成周记／月记", callback: () => { this.openReportRegeneration(); } });
    this.settingsTab = new MindTraceSettingTab(this.app, this);
    this.addSettingTab(this.settingsTab);
    this.registerEvent(
      this.app.metadataCache.on("changed", (file) => {
        if (file.extension === "md") {
          const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
          if (this.isPrivacyUnlocked() && journalMetadata(frontmatter)) rememberDays(this.app, [frontmatter.date]);
          const tracked = metricsFileTracked(this.app, file.path);
          const mindTraceFile = frontmatter?.["mind-trace"] === true || frontmatter?.["mind-trace-report"] === true || frontmatter?.["mind-trace-observation"] === true;
          if (!tracked && !mindTraceFile && !this.historyIndex.hasPath(file.path)) return;
          if (tracked || frontmatter?.["mind-trace"] === true || this.historyIndex.hasPath(file.path)) void this.markReviewStateDirty([file.path]);
          updateMetricsFile(this.app, file);
          invalidateParsedJournal(file.path);
          this.historyIndex.invalidate(file.path);
          this.observationRepository.invalidatePath(file.path, frontmatter?.["mind-trace-observation"] === true);
          this.emitMetricsChanged([file.path]);
          this.refreshWeeklyEventViews();
          this.scheduleOpenMindTraceFile(file);
        }
      })
    );
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        this.scheduleOpenMindTraceFile(file, 100);
      })
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        const view = leaf?.view;
        if (view instanceof SavedWeeklyReportView) view.markDeliveryRead();
        if (view instanceof obsidian.MarkdownView) {
          if (!(view.file instanceof obsidian.TFile) || this.sourceEditLeaves.get(leaf) !== view.file.path) {
            this.sourceEditLeaves.delete(leaf);
          }
          this.scheduleOpenMindTraceFile(view.file);
        } else if (leaf !== null) {
          this.sourceEditLeaves.delete(leaf);
        }
      })
    );
    this.app.workspace.onLayoutReady(() => {
      if (this.unloading) return;
      this.watchDeviceSync();
      this.rememberJournalDays();
      void this.protectOpenMindTraceFiles();
    });
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (file instanceof obsidian.TFile && file.extension === "md") {
          this.observationRepository.invalidatePath(file.path, false);
          const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
          const relevant = metricsFileTracked(this.app, file.path) || this.historyIndex.hasPath(file.path) || frontmatter?.["mind-trace"] === true || frontmatter?.["mind-trace-report"] === true || frontmatter?.["mind-trace-observation"] === true;
          if (!relevant) return;
          if (metricsFileTracked(this.app, file.path) || this.historyIndex.hasPath(file.path) || frontmatter?.["mind-trace"] === true) void this.markReviewStateDirty([file.path]);
          removeMetricsFile(this.app, file.path);
          invalidateParsedJournal(file.path);
          this.historyIndex.invalidate(file.path);
          this.emitMetricsChanged([file.path]);
          this.refreshWeeklyEventViews();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (file instanceof obsidian.TFile && file.extension === "md") {
          this.observationRepository.invalidatePath(oldPath, false);
          const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
          this.observationRepository.invalidatePath(file.path, frontmatter?.["mind-trace-observation"] === true ? true : null);
          const relevant = metricsFileTracked(this.app, oldPath) || metricsFileTracked(this.app, file.path) || this.historyIndex.hasPath(oldPath) || this.historyIndex.hasPath(file.path) || frontmatter?.["mind-trace"] === true || frontmatter?.["mind-trace-report"] === true || frontmatter?.["mind-trace-observation"] === true;
          if (!relevant) return;
          if (metricsFileTracked(this.app, oldPath) || metricsFileTracked(this.app, file.path) || this.historyIndex.hasPath(oldPath) || this.historyIndex.hasPath(file.path) || frontmatter?.["mind-trace"] === true) void this.markReviewStateDirty([oldPath, file.path]);
          renameMetricsFile(this.app, oldPath, file);
          invalidateParsedJournal(oldPath);
          invalidateParsedJournal(file.path);
          this.historyIndex.invalidate(oldPath);
          this.historyIndex.invalidate(file.path);
          this.emitMetricsChanged([oldPath, file.path]);
          this.refreshWeeklyEventViews();
        }
      })
    );
  }
  onunload() {
    clearLandscapeCache();
    this.unloading = true;
    clearSeeingDrafts(this);
    this.reportDelivery?.dispose();
    this.lifecycleAbortController.abort();
    for (const operation of [...this.activeOperations]) operation.cancelFromPlugin?.();
    this.activeOperations.clear();
    for (const [timeout, ownerWindow] of this.pendingTimeouts) ownerWindow.clearTimeout(timeout);
    this.pendingTimeouts.clear();
    this.openMindTraceFileTimers.clear();
    this.privacyController?.dispose();
    this.historyIndex?.clear();
    this.memoryDocumentIndex = null;
    this.reportCoordinator?.clearSourceCaches();
    clearParsedJournalCaches();
    clearMetricsIndex(this.app);
    this.metricsListeners.clear();
    this.draftListeners.clear();
    this.syncListeners.clear();
    this.llmActivities.clear();
    this.sourceEditLeaves = /* @__PURE__ */ new WeakMap();
  }
  assertOperational() {
    if (this.unloading || this.lifecycleAbortController.signal.aborted) {
      throw new Error("心迹插件已停止，未继续写入数据");
    }
  }
  trackOperation(operation) {
    if (this.unloading) return false;
    this.activeOperations.add(operation);
    return true;
  }
  untrackOperation(operation) {
    this.activeOperations.delete(operation);
  }
  scheduleTimeout(callback, delay) {
    if (this.unloading) return null;
    const ownerWindow = mindTraceWorkspaceDocument(this.app).defaultView ?? activeWindow;
    const timeout = ownerWindow.setTimeout(() => {
      this.pendingTimeouts.delete(timeout);
      if (!this.unloading) callback();
    }, delay);
    this.pendingTimeouts.set(timeout, ownerWindow);
    return timeout;
  }
  cancelTimeout(timeout) {
    if (timeout === null || timeout === void 0) return;
    const ownerWindow = this.pendingTimeouts.get(timeout) ?? (mindTraceWorkspaceDocument(this.app).defaultView ?? activeWindow);
    ownerWindow.clearTimeout(timeout);
    this.pendingTimeouts.delete(timeout);
  }
  scheduleOpenMindTraceFile(file, delay = 0) {
    if (!(file instanceof obsidian.TFile) || this.unloading) return;
    const path = file.path;
    const existing = this.openMindTraceFileTimers.get(path);
    if (existing !== void 0) this.cancelTimeout(existing);
    const timeout = this.scheduleTimeout(() => {
      this.openMindTraceFileTimers.delete(path);
      const current = this.app.vault.getAbstractFileByPath(path);
      if (current instanceof obsidian.TFile) void this.openMindTraceFile(current);
    }, delay);
    if (timeout !== null) this.openMindTraceFileTimers.set(path, timeout);
  }
  async saveLongMemory(next: LongMemory, expected: LongMemory) {
    const task = this.memoryWrite.then(async () => {
      this.assertOperational();
      if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
      if (this.longMemory !== expected) throw new Error("线索已在另一个窗口更新，请刷新后重试");
      const previous = this.longMemory;
      this.longMemory = normalizeLongMemory(next);
      try { await this.persist(); } catch (error) { this.longMemory = previous; throw error; }
      this.reportCoordinator?.clearSourceCaches();
      this.emitMetricsChanged([]);
    });
    this.memoryWrite = task.catch(() => {});
    return task;
  }
  private memoryDocumentIndex: MemoryDocumentIndex | null = null;
  async sharedMemorySnapshot(asOf = localDateString(new Date()), preferencesOnly = false) {
    this.assertOperational();
    if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    const snapshot = preferencesOnly ? { entries: [], eventRecords: [], ignoredFiles: 0 } : { ...await this.historyIndex.load() };
    const historyVersion = preferencesOnly ? undefined : this.historyIndex.version;
    this.assertOperational();
    if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    const documents = preferencesOnly ? { documents: [], versions: [], ignored: 0 } : await (this.memoryDocumentIndex ??= new MemoryDocumentIndex(this.app)).load();
    this.assertOperational();
    if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    if (historyVersion !== undefined && this.historyIndex.version !== historyVersion) throw new Error("日记已变化，请重新读取记忆。");
    const relations = eventRelations(snapshot.eventRecords ?? [], this.longMemory, asOf);
    Object.defineProperties(snapshot, { recallGroups: { value: this.longMemory.groups }, relations: { value: relations } });
    const base = projectMemory(snapshot, { ...this.longMemory, calibrated: this.userCalibratedMemory }, invalidateReplacedReportMemory(this.reviewState, documents.documents), this.preferences, asOf, relations);
    base.push(...projectDocumentMemory(documents.documents, snapshot, base, asOf, this.reviewState.narrativeCallbacks));
    snapshot.ignoredFiles = (snapshot.ignoredFiles ?? 0) + documents.ignored;
    return { snapshot, base, items: applyMemoryRevisions(base, this.sharedMemory, asOf), revision: this.sharedMemory.revision,
      historyVersion, documentVersions: documents.versions };
  }
  async reportReconstructionHints(source) {
    this.assertOperational();
    if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    const indexed = await (this.memoryDocumentIndex ??= new MemoryDocumentIndex(this.app)).load();
    const snapshot = { entries: source.entries ?? [], eventRecords: source.events?.records ?? [] };
    const base = projectMemory(snapshot, {}, {}, [], source.period.end);
    const hints = retrospectiveWeeklyHints(indexed.documents, snapshot, base, source.period, new Set(this.sharedMemory.revisions.map(r => r.memoryId)), this.reviewState.narrativeCallbacks);
    if (source.sharedMemory) source.sharedMemory.documentVersions = [...new Map([...(source.sharedMemory.documentVersions ?? []), ...indexed.versions].map(v => [v.path, v])).values()];
    return hints;
  }
  async querySharedMemory(query: MemoryQuery) {
    const syncGeneration = this.syncGeneration;
    if (query.purpose !== "history" && this.deviceSync?.recallChanged) throw new Error("其他设备已更新记忆或偏好，请先返回首页接收更新。");
    const writing = query.purpose === "follow-up" || query.purpose === "journal";
    const historyDays = writing ? this.settings.historyDays : undefined;
    if (historyDays === 0) query = { ...query, preferencesOnly: true };
    const { snapshot, items, revision, historyVersion, documentVersions } = await this.sharedMemorySnapshot(query.asOf, preferenceRecall(query));
    if (writing && historyDays !== this.settings.historyDays) throw new Error("记忆偏好已修改，请重新整理。");
    // User-initiated search can still find a quiet record. Automatic recall
    // never routes it back through a report, a diary summary or an alias.
    const automatic = query.purpose !== "history";
    const available = automatic ? writingMemoryScope(snapshot, items, this.readingFeedback, query.asOf) :
      { items, policy: undefined, blockedEvidenceIds: [] };
    const result = { ...queryMemory(available.items, snapshot, query, available.policy), revision, historyVersion, documentVersions };
    result.blockedEvidenceIds = [...new Set([...(result.blockedEvidenceIds ?? []), ...available.blockedEvidenceIds])];
    if (available.policy) {
      const allowed = new Set(available.items.map(m => m.id));
      result.excludedIds.push(...items.filter(m => !allowed.has(m.id)).map(m => m.id));
    }
    if (automatic) Object.defineProperties(result, {
      syncGeneration: { value: syncGeneration },
      readingFeedback: { value: this.readingFeedback }, longMemory: { value: this.longMemory },
      historyDays: { value: historyDays }, preferences: { value: this.preferences }
    });
    return result;
  }
  assertSharedMemoryCurrent(result: { revision?: number; syncGeneration?: number; readingFeedback?: QuietRule[]; longMemory?: LongMemory; historyVersion?: number;
    historyDays?: number; preferences?: unknown[]; documentVersions?: { path: string; mtime: number }[] } | null) {
    if (result?.syncGeneration !== undefined && (result.syncGeneration !== this.syncGeneration || this.deviceSync?.recallChanged)) {
      throw new Error("其他设备已更新记忆，请重新整理。");
    }
    if (result?.readingFeedback && result.readingFeedback !== this.readingFeedback) throw new Error("回望偏好已修改，请重新整理。");
    if (result?.longMemory && result.longMemory !== this.longMemory) throw new Error("事情关联或进展已修改，请重新整理。");
    if (result?.historyVersion !== undefined && this.historyIndex.version !== result.historyVersion) throw new Error("生成期间日记已修改，请重新整理。");
    if (result?.historyDays !== undefined && result.historyDays !== this.settings.historyDays ||
        result?.preferences && result.preferences !== this.preferences) throw new Error("记忆偏好已修改，请重新整理。");
    if (result?.documentVersions?.some(version => { const file = this.app.vault.getAbstractFileByPath(version.path); return !(file instanceof obsidian.TFile) || file.stat.mtime !== version.mtime; })) throw new Error("生成期间回顾或照见记录已修改，请重试");
    this.assertOperational();
    if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    if (result?.revision !== undefined && result.revision !== this.sharedMemory.revision) throw new Error("生成期间记忆已更新，请重新整理以使用最新修正");
  }
  async sharedMemoryContext(query: MemoryQuery) {
    const result = await this.querySharedMemory(query);
    return query.purpose === "follow-up" || query.purpose === "journal" ? writingMaterials(result).history : memoryContext(result);
  }
  async reviseSharedMemory(current: MemoryItem, patch: Parameters<typeof reviseMemory>[2], expectedRevision: number) {
    const task = this.sharedMemoryWrite.then(async () => {
      const { base } = await this.sharedMemorySnapshot();
      const live = base.find(item => item.id === current.id);
      if (live && live.fingerprint !== current.fingerprint) throw new Error("记忆来源已变化，请刷新后重新核对");
      const previous = this.sharedMemory;
      this.sharedMemory = reviseMemory(previous, live ?? current, patch, expectedRevision, new Date(), base);
      try { await this.persist(); } catch (error) { this.sharedMemory = previous; throw error; }
      this.reportCoordinator?.clearSourceCaches();
      this.emitMetricsChanged([]);
    });
    this.sharedMemoryWrite = task.catch(() => {});
    return task;
  }
  async saveSettings() {
    this.reportCoordinator?.clearSourceCaches();
    this.reportDelivery?.invalidate();
    await this.persist();
  }
  async setDisplayPreference(key: "journalRuledLines" | "journalFirstLineIndent" | "aiTasksInBackground", enabled: boolean) {
    const previous = this.settings[key];
    if (previous === enabled) return;
    this.settings[key] = enabled;
    try {
      await this.persist();
    } catch (error) {
      this.settings[key] = previous;
      throw error;
    }
    if (key === "aiTasksInBackground") return;
    // A full render here would discard unsaved text and move the caret.
    const className = key === "journalRuledLines" ? "mt-ruled" : "mt-indented";
    for (const type of [JOURNAL_VIEW_TYPE, SAVED_JOURNAL_VIEW_TYPE]) {
      for (const { view } of this.app.workspace.getLeavesOfType(type)) {
        if (view instanceof JournalView || view instanceof SavedJournalView) {
          view.contentEl.querySelectorAll(".mt-journal-folio:is(.is-preview,.mt-reader-page)")
            .forEach(page => page.classList.toggle(className, enabled));
        }
      }
    }
  }
  async updateReviewState(updater: (state: ReviewState) => ReviewState) {
    const task = this.reviewStateWrite.then(async () => {
      this.assertOperational();
      const previous = this.reviewState;
      this.reviewState = updater(previous);
      try { await this.persist(); } catch (error) { this.reviewState = previous; throw error; }
    });
    this.reviewStateWrite = task.catch(() => {});
    return task;
  }
  markReviewStateDirty(changedPaths: string[]) {
    if (this.unloading || !Array.isArray(changedPaths) || changedPaths.length === 0) return Promise.resolve();
    const task = this.updateReviewState((state) => markReviewStateDirty(state, changedPaths, new Date()));
    this.observeBackgroundSave(task);
    return task;
  }
  private observeBackgroundSave(task: Promise<void>) {
    // Metadata events and callback feedback have no owning dialog. Keep the
    // original rejection for callers that await it, and handle fire-and-forget
    // invocations without publishing raw file errors in the console.
    void Promise.resolve(task).catch(() => {
      if (!this.unloading && this.isPrivacyUnlocked()) showMindTraceNotice(this.syncProblem || "心迹的本次修改未能保存，请检查存储空间。");
    });
  }
  prepareReviewAnalysis(source: any): ReviewAnalysisInput {
    return prepareReviewAnalysis(source, this.reviewState, new Date());
  }
  async commitReportState(input, analysis, report, file) {
    const expected = { path: file.path, mtime: file.stat.mtime };
    const metadata = parseFrontmatter(await this.app.vault.read(file));
    const generation = String(metadata["report-generation"] ?? "");
    if (!generation) throw new Error("报告缺少生成标识，无法关联回顾状态");
    await this.updateReviewState(state => {
      if (file.path !== expected.path || file.stat.mtime !== expected.mtime || this.app.vault.getAbstractFileByPath(expected.path) !== file) throw new Error("报告在关联分析状态前发生变化，请重新生成以重新核对");
      return mergeReportState(state, input, analysis, report, file.path, generation, new Date());
    });
  }
  async commitReviewAnalysis(input: ReviewAnalysisInput, analysis: ValidatedReviewAnalysis) {
    await this.updateReviewState((state) => mergeReviewAnalysis(state, input, analysis, new Date()));
  }
  reviewFeedbackFor(kind: "observation" | "light-change", id: string) {
    const collection = kind === "observation" ? this.reviewState.observations : this.reviewState.lightChanges;
    return collection.find((item) => item.id === id)?.feedback ?? null;
  }
  reviewEvidenceFor(id: string) {
    return this.reviewState.evidence.find((item) => item.id === id) ?? null;
  }
  async recordReviewFeedback(kind: "observation" | "light-change", id: string, value: ReviewFeedbackValue) {
    await this.updateReviewState((state) => applyReviewFeedback(state, kind, id, value, new Date()));
  }
  narrativeFeedbackFor(kind: "callback" | "attribution" | "experiment", id: string) {
    if (kind === "callback") return this.reviewState.narrativeCallbacks.find((item) => item.id === id)?.feedback ?? null;
    if (kind === "attribution") return this.reviewState.narrativeAttributions.find((item) => item.id === id)?.feedback ?? null;
    return this.reviewState.experiments.find((item) => item.id === id)?.decision ?? "pending";
  }
  async recordNarrativeFeedback(kind: "callback" | "attribution" | "experiment", id: string, value: string) {
    await this.updateReviewState((state) => narrativeFeedback(state, kind, id, value, new Date()));
  }
  async commitWeeklyNarrative(report: any, period: { start: string; end: string }) {
    await this.updateReviewState((state) => registerWeeklyNarrative(state, report, period, new Date()));
  }
  async saveObservationFeedback(filePath, key, feedback, expectedMtime = null) {
    if (typeof filePath !== "string" || filePath.length === 0 || typeof key !== "string" || key.length === 0) return null;
    const snapshot = await this.observationRepository.updateFeedback(filePath, key, feedback, expectedMtime);
    this.emitMetricsChanged();
    this.refreshJournalViews();
    return snapshot;
  }
  async deleteSelfObservation(filePath) {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!(file instanceof obsidian.TFile)) throw new Error("照见记录已不存在");
    this.assertOperational();
    await this.app.fileManager.trashFile(file);
    clearSeeingDrafts(this, filePath);
    this.emitMetricsChanged();
    this.refreshJournalViews();
  }
  async generateSelfObservation(reports, signal = null, inquiry = null, previousSnapshot = null) {
    this.assertOperational?.();
    if (this.isPrivacyUnlocked?.() === false) throw new Error("请先解锁心迹");
    if (!inquiry?.question?.trim()) throw new Error("请先选择这次想理解的问题");
    if (!Array.isArray(reports) || (!reports.length && (!inquiry.includeRecent || inquiry.origin))) {
      throw new Error("需要至少一份完整周记、月记，或选用近期日记。");
    }
    const history = await this.historyIndex.load();
    if (signal?.aborted) throw new Error("任务已取消");
    const cutoff = inquiry.origin?.periodEnd ?? localDateString(new Date());
    reports = reportsForInquiry(reports, history, inquiry, undefined, this.longMemory);
    const verifyReports = () => {
      for (const descriptor of reports) {
        if (descriptor.type === "journal" || descriptor.modifiedAt == null) continue;
        const file = this.app.vault.getAbstractFileByPath(descriptor.filePath);
        if (!(file instanceof obsidian.TFile) || file.stat.mtime !== descriptor.modifiedAt) throw new Error("来源报告已变化，请重新打开报告核对");
      }
    };
    verifyReports();
    if (!reports.some(descriptor => descriptor.report.eventSnapshot.records.length)) throw new Error("当前日记没有可核对的事件依据，请先补全日记事件");
    const journalSources = [...new Set<string>(reports.flatMap(descriptor => descriptor.report.eventSnapshot.records.map(record => record.filePath)))].map(path => {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof obsidian.TFile)) throw new Error("来源日记已经移动或删除，请重新核对");
      return { filePath: path, modifiedAt: file.stat.mtime };
    });
    const verifyJournals = () => {
      if (journalSources.some(source => {
        const file = this.app.vault.getAbstractFileByPath(source.filePath);
        return !(file instanceof obsidian.TFile) || file.stat.mtime !== source.modifiedAt;
      })) throw new Error("生成期间日记发生修改，请基于最新记录重新查看");
    };
    const existing = await this.observationRepository.list();
    const latest = groupSeeingHistory(existing).find(group => group.id === inquiry.id)?.latest.snapshot;
    if (previousSnapshot?.filePath && latest && (latest.filePath !== previousSnapshot.filePath ||
      JSON.stringify(latest.inquiry) !== JSON.stringify(previousSnapshot.inquiry))) throw new Error("这个问题已更新，请从最新一次回看继续。");
    const current = latest ?? previousSnapshot ?? emptySelfObservation();
    const currentFile = current.filePath ? this.app.vault.getAbstractFileByPath(current.filePath) : null;
    if (current.filePath && !(currentFile instanceof obsidian.TFile)) throw new Error("原来的照见记录已移动或删除。");
    const currentMtime = currentFile instanceof obsidian.TFile ? currentFile.stat.mtime : null;
    // Carry forward explicit corrections even if the latest visit was written without the model.
    const feedbackByKey = new Map<string, any>();
    const priorVersions = existing.map(item => item.snapshot).filter(s => s?.inquiry?.id === inquiry.id);
    for (const version of [current, ...priorVersions]) {
      for (const claim of version.analysis?.claims ?? []) {
        const value = version.feedback?.[claim.key];
        if (!value || (value.status === "pending" && !value.correction) || feedbackByKey.has(claim.key) || feedbackByKey.size >= 24) continue;
        feedbackByKey.set(claim.key, { type: "claim", text: claim.statement, status: value.status, correction: value.correction ?? "" });
      }
    }
    const feedbackContext = Object.fromEntries(feedbackByKey);
    const provider = this.createProvider(signal);
    const candidates = observationEvidenceCatalog(reports, 60, inquiry);
    const recalled = await this.querySharedMemory?.({ purpose: "mirror", text: inquiry.question, asOf: cutoff, limit: 24,
      requiredIds: candidates.flatMap(item => item.sourceId && !("contextOnly" in item) ? [`event:${item.sourceId}`] : []) });
    reports = applyMirrorCorrections(applyReportMemoryConstraints(reports, recalled), recalled);
    const maturity = computeObservationMaturity(reports);
    verifyReports();
    verifyJournals();
    this.assertOperational?.();
    if (this.isPrivacyUnlocked?.() === false) throw new Error("请先解锁心迹");
    if (signal?.aborted) throw new Error("任务已取消");
    const analysis = await generateObservation(provider, reports, feedbackContext, maturity, inquiry, mirrorMemoryContext(recalled));
    const checkBeforeSave = () => {
      this.assertSharedMemoryCurrent?.(recalled);
      verifyReports();
      verifyJournals();
      if (signal?.aborted) throw new Error("任务已取消");
      this.assertOperational?.();
      if (this.isPrivacyUnlocked?.() === false) throw new Error("请先解锁心迹");
      if (currentMtime !== null) {
        const file = this.app.vault.getAbstractFileByPath(current.filePath);
        if (!(file instanceof obsidian.TFile) || file.stat.mtime !== currentMtime) throw new Error("生成期间你的理解或反馈发生修改，请重试");
      }
    };
    checkBeforeSave();
    const catalog = observationEvidenceCatalog(reports, 60, inquiry);
    const evidence = mirrorReadingEvidence(catalog, analysis.claims, inquiry).map(item => {
      // Attach private locations after generation, only for a unique source in the checked journal.
      const originals = history.eventRecords.filter(e => e.id === item.sourceId && e.date === item.date);
      return originals.length === 1 ? { ...item, filePath: originals[0].filePath, fingerprint: discoveryFingerprint(originals[0]) } : item;
    });
    const generatedAt = (/* @__PURE__ */ new Date()).toISOString();
    const snapshot = {
      version: 3,
      id: `obs-${generatedAt.replace(/[^0-9]/g, "").slice(0, 17)}-${Math.random().toString(36).slice(2, 8)}`,
      generatedAt,
      generation: llmGenerationFromProvider(provider),
      sources: reports.filter(item => item.type !== "journal").map((item) => {
        const file = this.app.vault.getAbstractFileByPath(item.filePath);
        return { type: item.type, periodStart: item.periodStart, periodEnd: item.periodEnd, periodStatus: item.periodStatus === "partial" ? "partial" : "complete", filePath: item.filePath, generatedAt: item.generatedAt, modifiedAt: file instanceof obsidian.TFile ? file.stat.mtime : 0 };
      }),
      maturity,
      inquiry: normalizeInquiry(inquiry),
      journalSources,
      analysis,
      evidence,
      feedback: {}
    };
    const saved = await this.observationRepository.save(this.settings, snapshot, null, checkBeforeSave);
    this.emitMetricsChanged();
    this.refreshJournalViews();
    return saved.snapshot;
  }

  async saveProviderSettings() {
    this.settings.credentialInitialized = true;
    await this.persist();
    this.refreshJournalViews();
  }
  async setDraft(draft) {
    await this.saveDraftSilently(draft);
    for (const listener of this.draftListeners) {
      listener();
    }
  }
  async saveDraftSilently(draft) {
    if (draft && (this.supersededDrafts.has(draft) || this.draft !== draft && (this.draft || this.otherDrafts[draft.entryDate]))) {
      throw new Error("正在编辑的草稿已切换，请返回原日期继续记录");
    }
    if (draft) delete draft.untouched;
    this.draft = draft;
    await this.persist();
  }
  private retireDrafts(next: { draft: any; otherDrafts?: Record<string, any> }) {
    // A late autosave can outlive a deletion, a move or a selected version.
    // Track object identity so a genuinely new draft on that day is allowed.
    const live = new Set([next.draft, ...Object.values(next.otherDrafts ?? {})]);
    const retired = [this.draft, ...Object.values(this.otherDrafts)].filter(draft => draft && !live.has(draft));
    for (const draft of retired) this.supersededDrafts.add(draft);
    return retired;
  }
  private async changeDraftSelection(next: { draft: any; otherDrafts?: Record<string, any> }) {
    const previous = { draft: this.draft, otherDrafts: this.otherDrafts };
    const retired = this.retireDrafts(next);
    this.draft = next.draft;
    const others = this.otherDrafts = next.otherDrafts ?? {};
    try {
      await this.persist();
    } catch (error) {
      if (this.otherDrafts === others && this.draft === next.draft) {
        Object.assign(this, previous);
        for (const draft of retired) this.supersededDrafts.delete(draft);
      }
      throw error;
    }
    for (const listener of this.draftListeners) listener();
  }
  async selectDraftDate(day: string, move = false, time?: string) {
    if (this.deviceSync && (move || time)) {
      const previous = this.draft;
      await this.assertDaySynced(day);
      if (this.draft !== previous) throw new Error("草稿已切换，请重新选择日期");
    }
    this.requireCurrentDraft(day);
    if (move && this.draft) this.requireCurrentDraft(this.draft.entryDate);
    if (!time && this.draft?.entryDate === day) return;
    if (!time && !this.draft && !this.otherDrafts[day] && day === localDateString(new Date())) return;
    if (time) entryDateWithTime(day, time);
    const next = selectDraftDay(this, day, this.settings, move);
    // Persist a date and a deliberate time edit together. Never change the
    // time on a draft discovered at the destination while the picker was open.
    if (time && !this.otherDrafts[day]) {
      const empty = next.draft ?? { ...createDraft(this.settings), untouched: true };
      next.draft = { ...empty, entryDate: day, entryTime: time };
    }
    await this.changeDraftSelection(next);
  }
  async discardDraft(draft) {
    if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    if (this.deviceSync && draft) await this.assertDaySynced(draft.entryDate);
    await this.changeDraftSelection(withoutDraft(this, draft));
  }
  private rememberJournalDays() {
    if (!this.unloading && this.isPrivacyUnlocked() && this.app.saveLocalStorage) {
      rememberDays(this.app, collectMetrics(this.app).entries.map(entry => entry.date));
    }
  }
  openJournalInspection(options: InspectionOptions = {}) {
    if (!this.isPrivacyUnlocked()) { void this.openJournal(); return; }
    new JournalInspection(this, options).open();
  }
  openQuickEntry(day = localDateString(new Date()), readerPath?: string) {
    if (!this.isPrivacyUnlocked()) { void this.openJournal(); return; }
    new QuickEntryModal(this, day, readerPath).open();
  }
  async saveQuickEntry(target: QuickTarget, note: QuickAnswer) {
    this.assertOperational();
    if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    if (!parseLocalDate(target.day) || target.day > localDateString(new Date())) throw new Error("请选择今天或更早的日期");
    const file = await this.repository.quickEntryFile(resolveJournalFolder(this.settings), target.day, target.readerPath);
    this.assertOperational();
    if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    if (file?.path !== target.path || file?.stat.mtime !== target.mtime) {
      throw new Error("当天的日记已变化，请重新选择日期确认保存位置");
    }
    if (!file) {
      if (this.deviceSync) await this.assertDaySynced(target.day);
      const writing = this.app.workspace.getLeavesOfType(JOURNAL_VIEW_TYPE);
      if (writing.some(({view}) => view instanceof JournalView && (view.busy || view.contentEl.querySelector(".mind-trace-history-edit-form")))) {
        throw new Error("记录页还有操作未完成，请稍后再试");
      }
      const mode = target.mode ?? quickDestination(this, target.day);
      const check = () => {
        this.assertOperational();
        if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
        const current = quickDestination(this, target.day);
        if (current !== mode && !(mode === "draft" && current === "original")) {
          throw new Error("当天草稿已变化，请核对保存位置");
        }
      };
      check();
      if (mode === "draft" || mode === "proof") {
        await this.changeDraftSelection(addQuickAnswer(this, target.day, note));
        return;
      }
      const answers = [note];
      const emptySheet = this.draft?.untouched && this.draft.entryDate === target.day ? this.draft : null;
      await this.saveEntry({ answers }, originalJournal(answers), entryDateWithTime(target.day, note.time), check);
      // A day selected on the calendar can have a transient, untouched sheet.
      // It was never persisted. Never clear a sheet the writer has since edited.
      if (emptySheet?.untouched && this.draft === emptySheet) this.draft = null;
      this.refreshWeeklyEventViews();
      for (const listener of this.draftListeners) listener();
      return;
    }
    const readers = this.app.workspace.getLeavesOfType(SAVED_JOURNAL_VIEW_TYPE)
      .map(leaf => leaf.view).filter((v): v is InstanceType<typeof SavedJournalView> => v instanceof SavedJournalView && v.file === file);
    if (readers.some(v => v.editingEventSessionIndex !== null || v.journalRegenerationBusy || v.contentEl.querySelector(".mt-title-form") || v.dailyEchoConversationSaving || v.eventSaveBusy)) {
      throw new Error("这篇日记还在编辑，请完成后再试");
    }
    const updated = await this.repository.supplementDiary(file, [note], target.mtime, target.day);
    invalidateParsedJournal(file.path);
    this.historyIndex.invalidate(file.path);
    void this.markReviewStateDirty([file.path]);
    this.emitMetricsChanged([file.path]);
    this.refreshWeeklyEventViews();
    for (const reader of readers) {
      if (reader.file === file && reader.leaf.view === reader && this.isPrivacyUnlocked()) reader.setViewData(updated, false);
    }
  }
  createProvider(signal = null) {
    this.assertOperational();
    const kind = this.settings.activeProvider;
    const configuration = this.settings.providers[kind];
    const secret = resolveCredential(
      configuration,
      (secretId) => this.app.secretStorage.getSecret(secretId)
    );
    return new HttpLlmProvider(
      kind,
      this.settings.providers,
      secret,
      (operation) => this.beginLlmActivity(kind, operation),
      signal ?? this.lifecycleAbortController.signal
    );
  }
  beginLlmActivity(providerKind, operation) {
    if (this.unloading) return () => {};
    const id = ++this.llmActivitySequence;
    this.llmActivities.set(id, {
      providerKind,
      operation,
      startedAt: Date.now()
    });
    let finished = false;
    return () => {
      if (finished) {
        return;
      }
      finished = true;
      this.llmActivities.delete(id);
    };
  }
  llmActivitySnapshot() {
    return [...this.llmActivities.values()];
  }
  isProviderConfigured() {
    const kind = this.settings.activeProvider;
    const configuration = this.settings.providers[kind];
    if (configuration.model.trim().length === 0) {
      return false;
    }
    if (isBaseUrlProvider(kind)) {
      if (configuration.baseUrl.trim().length === 0) {
        return false;
      }
    }
    return credentialAvailable(
      configuration,
      (secretId) => this.app.secretStorage.getSecret(secretId)
    );
  }
  activeCredentialStatus() {
    const configuration = this.settings.providers[this.settings.activeProvider];
    switch (configuration.credentialSource) {
      case "secret-storage":
        return credentialAvailable(
          configuration,
          (secretId) => this.app.secretStorage.getSecret(secretId)
        ) ? "已选择可用密钥" : "尚未选择可用密钥";
      case "none":
        return "不使用鉴权";
      default:
        return "尚未选择可用密钥";
    }
  }
  openSettings() {
    // Obsidian 1.11.x exposes no public API for opening a specific settings tab.
    // Keep this private-API compatibility shim isolated and retain the fallback notice.
    const settingsManager = Reflect.get(this.app, "setting");
    if (!isSettingsManager(settingsManager)) {
      showMindTraceNotice("请在 Obsidian 设置的第三方插件中打开“心迹”");
      return;
    }
    try {
      Reflect.apply(Reflect.get(settingsManager, "open"), settingsManager, []);
      Reflect.apply(Reflect.get(settingsManager, "openTabById"), settingsManager, [this.manifest.id]);
    } catch {
      showMindTraceNotice("无法自动打开设置，请在 Obsidian 设置的第三方插件中选择“心迹”");
    }
  }
  async openProtectedMarkdownSource(leaf, file) {
    if (!this.isPrivacyUnlocked()) {
      return;
    }
    this.sourceEditLeaves.set(leaf, file.path);
    try {
      await leaf.setViewState({
        type: "markdown",
        state: {
          file: file.path,
          mode: "source"
        },
        active: true
      });
      await this.app.workspace.revealLeaf(leaf);
    } catch (error) {
      this.sourceEditLeaves.delete(leaf);
      throw error;
    }
  }
  async saveEntry(draft, entry, date = /* @__PURE__ */ new Date(), check = () => {}) {
    const file = await this.repository.save(draft, entry, this.settings, date, check);
    rememberDays(this.app, [localDateString(date)]);
    this.historyIndex.invalidate(file.path);
    void this.markReviewStateDirty([file.path]);
    this.emitMetricsChanged([file.path]);
    return file;
  }
  weeklyReportStatus(period = completedPeriod("weekly")) {
    return this.reportCoordinator.weeklyReportStatus(period);
  }
  openWeekTrial(date?: string) {
    if (!this.isPrivacyUnlocked()) { void this.openJournal(); return; }
    new WeekTrialModal(this, date).open();
  }
  openReportRegeneration(path?: string) {
    if (!this.isPrivacyUnlocked()) { void this.openJournal(); return; }
    new ReportRegenerationModal(this, path).open();
  }
  generateWeeklyReport(period = completedPeriod("weekly"), overwrite = false, automatic = false, onProgress = null, signal = null) {
    return this.reportCoordinator.generateWeeklyReport(period, overwrite, automatic, onProgress, signal);
  }
  monthlyReportStatus(period = completedPeriod("monthly")) {
    return this.reportCoordinator.monthlyReportStatus(period);
  }
  generateMonthlyReport(period = completedPeriod("monthly"), overwrite = false, automatic = false, onProgress = null, signal = null) {
    return this.reportCoordinator.generateMonthlyReport(period, overwrite, automatic, onProgress, signal);
  }
  regenerateInvalidEvents(source, onProgress = null, progressPlan = { model: 2, write: 3, reload: 4, total: 4 }, signal = null) {
    return this.reportCoordinator.regenerateInvalidEvents(source, onProgress, progressPlan, signal);
  }
  calibrateWeeklyEvents(source, onProgress = null, progressPlan = { model: 2, write: 3, reload: 4, total: 5 }, signal = null) {
    return this.reportCoordinator.calibrateWeeklyEvents(source, onProgress, progressPlan, signal);
  }
  calibrateMonthlyEvents(source, onProgress = null, progressPlan = { model: 2, write: 3, reload: 4, total: 5 }, signal = null) {
    return this.reportCoordinator.calibrateMonthlyEvents(source, onProgress, progressPlan, signal);
  }
  onMetricsChanged(callback) {
    this.metricsListeners.add(callback);
    return () => {
      this.metricsListeners.delete(callback);
    };
  }
  onDraftChanged(callback) {
    this.draftListeners.add(callback);
    return () => {
      this.draftListeners.delete(callback);
    };
  }
  isPasswordConfigured() {
    return this.privacyController.isPasswordConfigured();
  }
  isPrivacyGateEnabled() {
    return this.privacyController.isGateEnabled();
  }
  isPrivacyUnlocked() {
    return this.privacyController?.isUnlocked() ?? false;
  }
  verifyPrivacyPassword(password) {
    return this.privacyController.verifyPassword(password);
  }
  configurePrivacyPassword(password) {
    return this.privacyController.configurePassword(password);
  }
  skipPrivacySetup() {
    return this.privacyController.skipSetup();
  }
  unlockPrivacy(password) {
    return this.privacyController.unlock(password);
  }
  changePrivacyPassword(currentPassword, newPassword) {
    return this.privacyController.changePassword(currentPassword, newPassword);
  }
  removePrivacyPassword(currentPassword) {
    return this.privacyController.removePassword(currentPassword);
  }
  activatePrivacyUnlock() {
    this.privacyController.activateUnlock();
  }
  setAutoLockMinutes(minutes: number) {
    return this.privacyController.setAutoLockMinutes(minutes);
  }
  lockPrivacy(showNotice = false) {
    this.privacyController.lock(showNotice);
  }
  handlePrivacyLock(showNotice = false) {
    clearSeeingDrafts(this);
    this.memoryDocumentIndex = null;
    this.reportDelivery?.pause();
    for (const operation of [...this.activeOperations]) operation.cancelFromPlugin?.();
    for (const leaf of this.app.workspace.getLeavesOfType(WEEKLY_REPORT_VIEW_TYPE)) {
      if (leaf.view instanceof SavedWeeklyReportView) leaf.view.clearEventState();
    }
    for (const leaf of this.app.workspace.getLeavesOfType(OBSERVATION_VIEW_TYPE)) {
      if (leaf.view instanceof SavedObservationView) leaf.view.render();
    }
    this.refreshProtectedViews();
    // A shorter duration can expire while the settings pane is still open.
    if (this.settingsTab?.containerEl.isConnected) this.settingsTab.display(true);
    void this.closeProtectedSources();
    if (showNotice) showMindTraceNotice("心迹已锁定");
  }
  refreshJournalViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(JOURNAL_VIEW_TYPE)) {
      if (leaf.view instanceof JournalView) {
        if (!this.isPrivacyUnlocked()) {
          leaf.view.clearHistoryState();
        }
        leaf.view.render(true);
      }
    }
  }
  refreshWeeklyEventViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(WEEKLY_REPORT_VIEW_TYPE)) {
      if (leaf.view instanceof SavedWeeklyReportView) {
        leaf.view.invalidateEventSource();
      }
    }
  }
  refreshProtectedViews() {
    this.rememberJournalDays();
    this.refreshJournalViews();
    for (const leaf of this.app.workspace.getLeavesOfType(SAVED_JOURNAL_VIEW_TYPE)) {
      if (leaf.view instanceof SavedJournalView) {
        leaf.view.render(true);
      }
    }
    for (const leaf of this.app.workspace.getLeavesOfType(WEEKLY_REPORT_VIEW_TYPE)) {
      if (leaf.view instanceof SavedWeeklyReportView) {
        leaf.view.render(true);
      }
    }
    for (const leaf of this.app.workspace.getLeavesOfType(OBSERVATION_VIEW_TYPE)) {
      if (leaf.view instanceof SavedObservationView) leaf.view.render();
    }
  }
  async closeProtectedSources() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof obsidian.MarkdownView) || !(view.file instanceof obsidian.TFile) || !await this.isMindTraceFile(view.file)) {
        continue;
      }
      this.sourceEditLeaves.delete(leaf);
      await leaf.setViewState({
        type: await this.protectedViewType(view.file),
        state: { file: view.file.path },
        active: leaf === this.app.workspace.getMostRecentLeaf()
      });
    }
  }
  async openSavedJournalFile(filePath, sessionIndex = null, focusEvent = null, reader?: obsidian.WorkspaceLeaf) {
    if (!this.isPrivacyUnlocked() || filePath.length === 0) {
      return;
    }
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!(file instanceof obsidian.TFile)) {
      showMindTraceNotice("对应的心迹日记已经移动或删除");
      return;
    }
    const existing = this.app.workspace.getLeavesOfType(SAVED_JOURNAL_VIEW_TYPE).find((leaf) => {
      const currentPath = leaf.view instanceof SavedJournalView ? leaf.view.file?.path : leaf.getViewState()?.state?.file;
      return currentPath === file.path;
    });
    if (existing !== void 0) {
      await this.app.workspace.revealLeaf(existing);
      if (sessionIndex !== null && existing.view instanceof SavedJournalView) {
        if (focusEvent !== null) {
          existing.view.focusEvent(focusEvent);
        }
      }
      return;
    }
    const leaf = reader?.view instanceof SavedJournalView && !reader.getViewState().pinned
      ? reader : this.app.workspace.getLeaf("tab");
    await leaf.setViewState({
      type: SAVED_JOURNAL_VIEW_TYPE,
      state: { file: file.path },
      active: true
    });
    await this.app.workspace.revealLeaf(leaf);
    if (sessionIndex !== null && leaf.view instanceof SavedJournalView) {
      if (focusEvent !== null) {
        leaf.view.focusEvent(focusEvent);
      }
    }
  }
  async openWeeklyReportFile(filePath) {
    if (filePath.length === 0) {
      return;
    }
    const existing = this.app.workspace.getLeavesOfType(WEEKLY_REPORT_VIEW_TYPE).find((leaf) => {
      const currentPath = leaf.view instanceof SavedWeeklyReportView ? leaf.view.file?.path : leaf.getViewState()?.state?.file;
      return currentPath === filePath;
    });
    if (existing !== void 0) {
      await this.app.workspace.revealLeaf(existing);
      if (existing.view instanceof SavedWeeklyReportView) existing.view.markDeliveryRead(true);
      return;
    }
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.setViewState({
      type: WEEKLY_REPORT_VIEW_TYPE,
      state: { file: filePath },
      active: true
    });
    await this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof SavedWeeklyReportView) leaf.view.markDeliveryRead(true);
  }
  async openJournalDate(date, reader?: obsidian.WorkspaceLeaf) {
    if (!this.isPrivacyUnlocked()) {
      return;
    }
    if (!parseLocalDate(date)) return;
    let matches: obsidian.TFile[];
    try {
      matches = await this.repository.findDateFilesFresh(resolveJournalFolder(this.settings), date);
    } catch {
      if (this.isPrivacyUnlocked() && !this.unloading) this.openJournalInspection({ day: date });
      return;
    }
    if (!this.isPrivacyUnlocked() || this.unloading) return;
    if (matches.length > 1) { this.openJournalInspection({ day: date }); return; }
    if (!matches.length) {
      showMindTraceNotice(`未找到 ${date} 的心迹日记`);
      return;
    }
    await this.openSavedJournalFile(matches[0].path, 0, null, reader);
  }
  async openJournalSession(filePath, sessionIndex = 0, focusEvent = null) {
    if (!this.isPrivacyUnlocked() || filePath.length === 0) {
      return;
    }
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!(file instanceof obsidian.TFile)) {
      showMindTraceNotice("对应的心迹日记已经移动或删除");
      return;
    }
    await this.openSavedJournalFile(file.path, sessionIndex, focusEvent);
  }
  async openSeeing(path = "", intent?: import("./seeing-record").SeeingIntent) {
    await this.openJournal();
    if (this.unloading) return;
    const view = this.app.workspace.getLeavesOfType(JOURNAL_VIEW_TYPE)[0]?.view;
    if (!(view instanceof JournalView)) return;
    this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
    view.openSeeing(this.isPrivacyUnlocked() ? path : "", intent);
  }
  async openJournal() {
    const journalLeaves = this.app.workspace.getLeavesOfType(JOURNAL_VIEW_TYPE);
    let leaf = journalLeaves[0];
    if (leaf === void 0) {
      leaf = this.app.workspace.getLeaf("tab");
      await leaf.setViewState({
        type: JOURNAL_VIEW_TYPE,
        active: true
      });
    }
    await this.app.workspace.revealLeaf(leaf);
  }
  async openMindTraceFile(file) {
    if (!(file instanceof obsidian.TFile)) {
      return;
    }
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (view instanceof obsidian.MarkdownView && view.file === file && this.sourceEditLeaves.get(leaf) !== file.path) {
        this.sourceEditLeaves.delete(leaf);
      }
    }
    if (!await this.isMindTraceFile(file)) {
      return;
    }
    const viewType = await this.protectedViewType(file);
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof obsidian.MarkdownView) || view.file !== file) {
        continue;
      }
      const privacyUnlocked = this.isPrivacyUnlocked();
      const explicitlyEditing = this.sourceEditLeaves.get(leaf) === file.path;
      const sourceModeEditing = privacyUnlocked && view.getMode() === "source";
      if (privacyUnlocked && (explicitlyEditing || sourceModeEditing)) {
        continue;
      }
      this.sourceEditLeaves.delete(leaf);
      await leaf.setViewState({
        type: viewType,
        state: { file: file.path },
        active: leaf === this.app.workspace.getMostRecentLeaf()
      });
    }
  }
  async protectOpenMindTraceFiles() {
    const files = /* @__PURE__ */ new Set();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (view instanceof obsidian.MarkdownView && view.file instanceof obsidian.TFile) {
        files.add(view.file);
      }
    }
    for (const file of files) {
      await this.openMindTraceFile(file);
    }
  }
  async isMindTraceFile(file) {
    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    if (frontmatter !== void 0) {
      return frontmatter["mind-trace"] === true || frontmatter["mind-trace-report"] === true || frontmatter["mind-trace-observation"] === true;
    }
    const content = await this.app.vault.cachedRead(file);
    const info = (0, obsidian.getFrontMatterInfo)(content);
    if (!info.exists) {
      return false;
    }
    const parsed = (0, obsidian.parseYaml)(info.frontmatter);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return false;
    }
    return Reflect.get(parsed, "mind-trace") === true || Reflect.get(parsed, "mind-trace-report") === true || Reflect.get(parsed, "mind-trace-observation") === true;
  }
  async protectedViewType(file) {
    const cached = this.app.metadataCache.getFileCache(file)?.frontmatter;
    if (cached?.["mind-trace-observation"] === true) {
      return OBSERVATION_VIEW_TYPE;
    }
    if (cached?.["mind-trace-report"] === true) {
      return WEEKLY_REPORT_VIEW_TYPE;
    }
    if (cached !== void 0) {
      return SAVED_JOURNAL_VIEW_TYPE;
    }
    try {
      const content = await this.app.vault.cachedRead(file);
      const info = (0, obsidian.getFrontMatterInfo)(content);
      const parsed = info.exists ? (0, obsidian.parseYaml)(info.frontmatter) : null;
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (Reflect.get(parsed, "mind-trace-observation") === true) return OBSERVATION_VIEW_TYPE;
        if (Reflect.get(parsed, "mind-trace-report") === true) return WEEKLY_REPORT_VIEW_TYPE;
      }
      return SAVED_JOURNAL_VIEW_TYPE;
    } catch {
      return SAVED_JOURNAL_VIEW_TYPE;
    }
  }
  emitMetricsChanged(changedPaths = []) {
    this.reportDelivery?.invalidate();
    if (changedPaths.length > 0) this.reportCoordinator?.invalidateSourceCaches(changedPaths);
    for (const listener of this.metricsListeners) {
      listener();
    }
  }
  onDeviceSyncChange(listener: () => void) {
    this.syncListeners.add(listener);
    return () => { this.syncListeners.delete(listener); };
  }
  syncStatus(): SyncStatus {
    const store = this.deviceSync;
    const visible = !!store && !this.unloading && this.isPrivacyUnlocked();
    const conflicts = visible ? store.conflicts.map(item => ({
      ...item,
      versions: item.versions.map(version => {
        const value = version.value;
        // The dialog only needs writing, simple settings and the state of
        // the privacy gate. In particular never expose a verifier or secret id.
        return { ...version, value: item.kind === "draft" ? structuredClone(value)
          : item.key === "setting:security" ? { enabled: value?.enabled !== false }
          : typeof value === "boolean" || typeof value === "number" ? value : undefined };
      })
    })) : [];
    return { enabled: !!store, devices: store?.devices ?? 0, pending: visible && store.pending,
      problem: visible ? this.syncProblem : "", conflicts };
  }
  private syncIndicator() {
    const store = this.deviceSync;
    return JSON.stringify([this.syncProblem, store?.devices, store?.pendingVersion,
      store?.conflicts.map(c => [c.key, c.signature])]);
  }
  private queueDevice(task: () => Promise<void>, saving = false) {
    const job = this.deviceQueue.then(async () => {
      this.assertOperational();
      const before = this.syncIndicator();
      try {
        await task();
        if (saving) this.syncWriteProblem = "";
        else {
          this.syncReadProblem = "";
          if (this.syncWriteProblem && !this.deviceSync.locallyChanged(this.durableData())) this.syncWriteProblem = "";
        }
      } catch (error) {
        const message = error instanceof BaselineChanged
          ? error.message
          : saving ? "本机修改尚未保存。请检查可用空间或文件权限，再重试。"
          : "同步未完成，当前内容已保留。请等文件下载完整或结束编辑后重新检查。";
        if (saving) this.syncWriteProblem = message;
        else this.syncReadProblem = message;
        // Never forward raw adapter errors or invalid file contents to the UI.
        throw new Error(message);
      } finally {
        if (!this.unloading && before !== this.syncIndicator()) {
          for (const listener of [...this.syncListeners]) {
            try { listener(); } catch { /* A closed view cannot undo a committed write. */ }
          }
        }
      }
    });
    this.deviceQueue = job.catch(() => {});
    return job;
  }
  private watchDeviceSync() {
    if (!this.deviceSync) return;
    const win = this.ownerWindow;
    const refresh = () => {
      if (this.unloading || this.syncChecking || win.document.hidden || !this.isPrivacyUnlocked()) return;
      this.syncChecking = true;
      void this.checkDeviceSync().catch(() => {}).finally(() => { this.syncChecking = false; });
    };
    this.registerDomEvent(win, "focus", refresh);
    this.registerDomEvent(win.document, "visibilitychange", refresh);
    this.registerInterval(win.setInterval(refresh, 30_000));
    this.registerEvent(this.app.workspace.on("active-leaf-change", leaf => {
      if (leaf?.view instanceof JournalView) refresh();
    }));
  }
  async onExternalSettingsChange() {
    const store = this.deviceSync;
    if (!store || this.unloading) return;
    // Older installations may still be writing the imported file. Never
    // replace the in-memory state or attach our deltas to a new baseline.
    store.invalidateBaseline();
    await this.checkDeviceSync().catch(() => {});
  }
  private canApplyDevice() {
    if (this.unloading || !this.isPrivacyUnlocked() || this.dataWriter.busy || this.llmActivities.size) return false;
    if ([...this.activeOperations].some(operation => !("deviceSyncDialog" in operation))) return false;
    const editing = "textarea:focus, input:focus, [contenteditable=true]:focus, .mt-title-form, .mind-trace-history-edit-form";
    if (this.settingsTab?.containerEl.isConnected && this.settingsTab.containerEl.querySelector(editing)) return false;
    for (const type of [JOURNAL_VIEW_TYPE, SAVED_JOURNAL_VIEW_TYPE, WEEKLY_REPORT_VIEW_TYPE, OBSERVATION_VIEW_TYPE]) {
      for (const { view } of this.app.workspace.getLeavesOfType(type)) {
        if (view instanceof JournalView && (view.busy || view.mode === "record" || view.observationGenerating)) return false;
        if (view instanceof SavedJournalView && (view.editingEventSessionIndex != null || view.eventSaveBusy ||
          view.dailyEchoConversationOpen || view.dailyEchoConversationSaving || view.journalRegenerationBusy)) return false;
        if (view instanceof obsidian.ItemView && view.contentEl?.querySelector(editing)) return false;
      }
    }
    return !this.deviceSync.locallyChanged(this.durableData());
  }
  private applyDeviceState() {
    const store = this.deviceSync;
    if (!store?.pending || !this.canApplyDevice()) return;
    const next = Object.create(this);
    // Validate the whole projection before changing even one live field.
    next.installData(store.materialize(this.draft?.entryDate));
    const prior = this.settings;
    // A remote keystroke should not interrupt reading, restart report
    // checks, invalidate an unrelated memory editor or reset its scroll.
    const changed = Object.keys(next).filter(key => {
      if (JSON.stringify(this[key]) !== JSON.stringify(next[key])) return true;
      next[key] = this[key];
      return false;
    });
    store.accept(next.durableData());
    if (!changed.length) return;
    this.retireDrafts(next);
    Object.assign(this, next);
    const profileChanged = changed.some(key => key !== "draft" && key !== "otherDrafts" && key !== "reportReceipts");
    if (profileChanged) {
      this.syncGeneration++;
      this.historyIndex?.clear();
      this.memoryDocumentIndex = null;
      this.reportCoordinator?.clearSourceCaches();
    }
    if (this.privacyController && (JSON.stringify(prior.security) !== JSON.stringify(this.settings.security) ||
        this.settings.autoLockMinutes < prior.autoLockMinutes) && this.isPrivacyGateEnabled()) {
      this.privacyController.lock(false);
      return;
    }
    if (this.settingsTab?.containerEl.isConnected) this.settingsTab.display(true);
    if (changed.some(key => key === "draft" || key === "otherDrafts" || key === "reportReceipts" || key === "settings")) {
      for (const listener of this.draftListeners) listener();
    }
    if (!profileChanged) return;
    for (const listener of this.metricsListeners) listener();
    this.refreshWeeklyEventViews();
    for (const { view } of this.app.workspace.getLeavesOfType(SAVED_JOURNAL_VIEW_TYPE)) {
      if (view instanceof SavedJournalView) view.render(true);
    }
  }
  async checkDeviceSync() {
    if (!this.deviceSync || this.unloading || !this.isPrivacyUnlocked()) return;
    await this.queueDevice(async () => {
      if (await this.deviceSync.read()) this.applyDeviceState();
    });
  }
  async resolveSyncConflict(conflict: SyncConflict, versionId: string) {
    if (!this.deviceSync || !this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    await this.queueDevice(async () => {
      await this.deviceSync.resolve(conflict, versionId, () => this.canApplyDevice());
      this.applyDeviceState();
    });
  }
  private requireCurrentDraft(day: string) {
    if (this.deviceSync?.draftChanged(day)) throw new Error("这天的草稿在其他设备上有更新。请先返回首页，在「多设备同步」中核对。");
  }
  draftSyncNotice(day: string) {
    if (this.unloading || !this.deviceSync || !this.isPrivacyUnlocked()) return "";
    if (this.syncProblem) return this.syncProblem;
    if (!this.deviceSync.draftChanged(day)) return "";
    return this.deviceSync.conflicts.some(c => c.day === day)
      ? "这天有不同版本。等草稿保存后，返回首页比较并选择。"
      : "其他设备更新了这天的草稿。返回首页可接收更新，继续写会保留两份。";
  }
  async assertDaySynced(day: string) {
    if (!this.deviceSync) return;
    await this.queueDevice(async () => { await this.deviceSync.read(); });
    this.assertOperational();
    if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
    this.requireCurrentDraft(day);
  }
  openDraftConflict(day: string) {
    if (!this.deviceSync?.conflicts.some(item => item.day === day)) return false;
    openDeviceSync(this);
    return true;
  }
  async loadPluginData() {
    let loaded;
    try { loaded = await this.loadData(); } catch { throw new SyncUnavailable(); }
    const legacy = JSON.stringify(loaded);
    const dir = this.manifest?.dir ?? (this.manifest?.id && this.app.vault.configDir
      ? obsidian.normalizePath(this.app.vault.configDir + "/plugins/" + this.manifest.id) : "");
    if (loaded === null) {
      this.settings = structuredClone(DEFAULT_SETTINGS);
      this.draft = null;
      this.reviewState = createReviewState(new Date(0));
    } else this.installData(loaded);
    if (!dir) {
      // Isolated hosts without a vault never start a device session.
      if (this.manifest?.id) throw new Error("找不到插件目录，未写入任何同步数据。");
      await this.applyCredentialInitialization(loaded === null, false);
      if (JSON.stringify(this.durableData()) !== legacy) await this.persist();
      return;
    }
    // Once both installations use this format, data.json is a read-only
    // import. An opening, normalization or a remote pull never republishes it.
    try {
      this.deviceSync = await DeviceSync.open(this.app, dir, legacy, this.durableData());
      this.installData(this.deviceSync.materialize());
    } catch (error) {
      this.deviceSync = null;
      throw error instanceof SyncUnavailable ? error : new SyncUnavailable();
    }
    this.deviceSync.accept(this.durableData());
    if (loaded === null && !this.deviceSync.hasWriters) await this.applyCredentialInitialization(true);
  }
  private installData(loaded: any) {
    if (typeof loaded !== "object" || Array.isArray(loaded) || !("settings" in loaded) || !("draft" in loaded)) {
      throw new Error("心迹插件数据格式无效");
    }
    const data = loaded;
    const loadedSettings = typeof data.settings === "object" && data.settings !== null && !Array.isArray(data.settings) ? data.settings : {};

    if (loadedSettings.pathSchemaVersion !== 2) throw new Error("不支持旧目录配置，请先更新配置后加载插件");
    const providers = structuredClone(DEFAULT_SETTINGS.providers);
    if (typeof loadedSettings.providers === "object" && loadedSettings.providers !== null && !Array.isArray(loadedSettings.providers)) {
      for (const kind of Object.keys(providers)) {
        const provider = loadedSettings.providers[kind];
        if (typeof provider === "object" && provider !== null && !Array.isArray(provider)) {
          providers[kind] = { ...providers[kind], ...provider };
        }
      }
    }
    this.settings = {
      ...structuredClone(DEFAULT_SETTINGS),
      ...loadedSettings,
      providers
    };
    this.settings = normalizePluginSettings(this.settings);
    this.callbackHistory = normalizeCallbackHistory(data.callbackHistory, this.settings.callbackHistoryCap);
    this.preferences = normalizePreferences(data.preferences);
    this.userCalibratedMemory = normalizeUserCalibratedMemory(data.userCalibratedMemory);
    this.echoFeedback = normalizeEchoFeedback(data.echoFeedback);
    this.dismissedConnections = Array.isArray(data.dismissedConnections)
      ? data.dismissedConnections.filter(id => typeof id === "string" && /^seeing_[a-f0-9]{8}$/.test(id)).slice(-100) : [];
    this.readingFeedback = normalizeQuietRules(data.readingFeedback);
    this.lifeStageNames = readStageNames(data.lifeStageNames);
    this.reviewState = normalizeReviewState(data.reviewState, new Date(0));
    this.longMemory = normalizeLongMemory(data.longMemory);
    this.sharedMemory = normalizeSharedMemory(data.sharedMemory);
    this.reportReceipts = normalizeReportReceipts(data.reportReceipts);
    Object.assign(this, restoreDrafts(data));
  }
  listSecretIds() {
    try {
      const secrets = this.app.secretStorage.listSecrets();
      return Array.isArray(secrets) ? [...secrets] : [];
    } catch {
      return [];
    }
  }

  isPristineProviderConfiguration() {
    if (this.settings.activeProvider !== DEFAULT_SETTINGS.activeProvider) {
      return false;
    }
    for (const [kind, defaults] of Object.entries(DEFAULT_SETTINGS.providers)) {
      const provider = this.settings.providers[kind];
      const defaultProvider = defaults as Record<string, any>;
      if (typeof provider !== "object" || provider === null) {
        return false;
      }
      if (provider.model !== defaultProvider.model || provider.baseUrl !== defaultProvider.baseUrl || provider.credentialSource !== defaultProvider.credentialSource) {
        return false;
      }
      if (typeof provider.secretId === "string" && provider.secretId.length > 0) {
        return false;
      }
    }
    return true;
  }
  async applyCredentialInitialization(fresh, persistChanges = true) {
    const secrets = this.listSecretIds();
    if (secrets.length === 0) {
      return false;
    }
    const firstKey = secrets.sort((a, b) => a.localeCompare(b, void 0, { numeric: true, sensitivity: "base" }))[0];
    if (fresh || this.settings.credentialInitialized !== true && this.isPristineProviderConfiguration()) {
      this.settings.activeProvider = "gemini";
      const gemini = this.settings.providers.gemini;
      gemini.model = DEFAULT_SETTINGS.providers.gemini.model;
      gemini.credentialSource = "secret-storage";
      gemini.secretId = firstKey;
      this.settings.credentialInitialized = true;
      if (persistChanges) {
        await this.persist();
      }
      return true;
    }
    const active = this.settings.providers[this.settings.activeProvider];
    if (active === void 0 || active === null || active.credentialSource !== "secret-storage") {
      return false;
    }
    const currentId = typeof active.secretId === "string" ? active.secretId.trim() : "";
    if (currentId.length > 0 && secrets.includes(currentId)) {
      return false;
    }
    active.secretId = firstKey;
    this.settings.credentialInitialized = true;
    if (persistChanges) {
      await this.persist();
    }
    return true;
  }
  durableData() {
    const settings: any = { ...this.settings };
    delete settings.selfObservation;
    return {
      settings,
      draft: this.draft?.untouched ? null : this.draft,
      ...(Object.keys(this.otherDrafts ?? {}).length ? { otherDrafts: this.otherDrafts } : {}),
      callbackHistory: this.callbackHistory,
      preferences: this.preferences,
      userCalibratedMemory: this.userCalibratedMemory,
      echoFeedback: this.echoFeedback,
      ...(this.dismissedConnections.length ? { dismissedConnections: this.dismissedConnections } : {}),
      ...(this.readingFeedback.length ? { readingFeedback: this.readingFeedback } : {}),
      ...(this.lifeStageNames.length ? { lifeStageNames: this.lifeStageNames } : {}),
      reviewState: this.reviewState,
      reportReceipts: this.reportReceipts,
      sharedMemory: this.sharedMemory,
      longMemory: this.longMemory
    };
  }
  recordCallbackShown(candidate) {
    if (!candidate || typeof candidate.sourceId !== "string" || candidate.sourceId.length === 0) return false;
    if (callbackShownToday(this.callbackHistory)) return false;
    this.callbackHistory = normalizeCallbackHistory([
      callbackHistoryEntry(candidate, "shown", "none"),
      ...this.callbackHistory
    ], this.settings.callbackHistoryCap);
    this.observeBackgroundSave(this.persist());
    return true;
  }
  recordPreference(text) {
    const trimmed = String(text ?? "").trim().slice(0, 120);
    if (trimmed.length === 0) return;
    this.preferences = normalizePreferences([preferenceEntry(trimmed), ...this.preferences]);
    this.observeBackgroundSave(this.persist());
  }
  recordEchoFeedback(reportPath, key, feedback) {
    if (typeof reportPath !== "string" || reportPath.length === 0 || typeof key !== "string" || key.length === 0) return;
    const entry = echoFeedbackEntry(reportPath, key, feedback);
    this.echoFeedback = normalizeEchoFeedback([entry, ...this.echoFeedback.filter((item) => item.id !== entry.id)]);
    this.observeBackgroundSave(this.persist());
  }
  adoptSuggestion(reportPath, key, text) {
    if (typeof reportPath !== "string" || reportPath.length === 0 || typeof key !== "string" || key.length === 0) return;
    this.userCalibratedMemory = normalizeUserCalibratedMemory([experimentMemoryEntry(text, reportPath, key), ...this.userCalibratedMemory]);
    this.recordEchoFeedback(reportPath, key, "adopted");
  }
  recordCalibration(change, feedback, experiment = "") {
    this.userCalibratedMemory = normalizeUserCalibratedMemory([calibratedMemoryEntry(change, feedback, experiment), ...this.userCalibratedMemory]);
    this.observeBackgroundSave(this.persist());
  }
  removeCalibration(id) {
    this.userCalibratedMemory = normalizeUserCalibratedMemory(this.userCalibratedMemory.filter((item) => item.id !== id));
    this.observeBackgroundSave(this.persist());
  }
  removePreference(id) {
    this.preferences = normalizePreferences(this.preferences.filter((item) => item.id !== id));
    this.observeBackgroundSave(this.persist());
  }
  recordCallbackFeedback(sourceId, feedback) {
    if (typeof sourceId !== "string" || sourceId.length === 0) return;
    const prior = this.callbackHistory.find((entry) => entry.id === sourceId);
    this.callbackHistory = normalizeCallbackHistory([
      { id: sourceId, date: localDateString(/* @__PURE__ */ new Date()), type: prior?.type ?? "event", status: "shown", feedback },
      ...this.callbackHistory
    ], this.settings.callbackHistoryCap);
    this.observeBackgroundSave(this.persist());
  }
  async renameLifeStage(span: Pick<StageName, "start" | "end">, expected: string, title: string) {
    const task = this.memoryWrite.then(async () => {
      if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
      const previous = this.lifeStageNames;
      this.lifeStageNames = changedNames(previous, span, expected, title);
      try { await this.persist(); }
      catch (error) { this.lifeStageNames = previous; throw error; }
    });
    this.memoryWrite = task.catch(() => {});
    return task;
  }
  async setReadingRule(rule: QuietRule, enabled: boolean) {
    const [checked] = normalizeQuietRules([rule]);
    if (!checked) throw new Error("无法核对要调整的原记录");
    return this.writeReadingFeedback(() => {
      const next = this.readingFeedback.filter(r => r.id !== checked.id);
      if (enabled) next.push(checked);
      this.readingFeedback = next;
    });
  }
  async setConnectionHidden(id: string, hidden: boolean) {
    if (!/^seeing_[0-9a-f]{8}$/.test(id)) throw new Error("这组记录已变化");
    return this.writeReadingFeedback(() => {
      const next = this.dismissedConnections.filter(item => item !== id);
      if (hidden) next.push(id);
      this.dismissedConnections = next.slice(-100);
    });
  }
  private async writeReadingFeedback(update: () => void) {
    const task = this.memoryWrite.then(async () => {
      if (!this.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
      const before = this.readingFeedback, dismissed = this.dismissedConnections;
      update();
      try { await this.persist(); }
      catch (error) {
        this.readingFeedback = before;
        this.dismissedConnections = dismissed;
        throw error;
      }
      this.emitMetricsChanged();
      this.refreshWeeklyEventViews();
      for (const leaf of this.app?.workspace?.getLeavesOfType?.(SAVED_JOURNAL_VIEW_TYPE) ?? []) {
        if (leaf.view instanceof SavedJournalView) leaf.view.refreshReadingFeedback();
      }
    });
    this.memoryWrite = task.catch(() => {});
    return task;
  }
  async persist() {
    this.assertOperational();
    await this.dataWriter.save(this.durableData());
  }
};

export default MindTracePlugin;
