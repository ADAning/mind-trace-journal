import { watchPaneToolbar } from "./reader-bar";
import { mountRecordDate } from "./record-date";
import { problemMessage, problemSummary, readingProblem, readingStatus } from "./page-feedback";
import { emptyResult, firstJournal, journalSearchLink } from "./empty-reading";
import { JournalNeedsCheck, inspectionHint } from "./journal-days";
import { inspectionLink } from "./journal-inspection-ui";
import { timelineNotes, timelineCount } from "./timeline-notes";
import { SeeingPosition } from "./seeing-position";
import { readingOptions } from "./reading-feedback-ui";
import { renderTrajectoryStats } from "./trajectory-stats";
import { marksIn, type StateMark } from "./natural-state";
import { eligibleEntries, readingSnapshot } from "./local-diary";
import { renderHomeFeelings } from "./state-reading-ui";
import { cleanJournalTitle, suggestedJournalTitle } from "./journal-reading";
import { quickAnswers, renderQuickAnswers } from "./quick-entry";
import { originalJournal } from "./original-journal";
import { readProof, replaceProof, watchProof } from "./proof-draft";
import { mountWritingTools, ratingStateWord, renderFollowUpPause, renderWritingRatings, type FollowUpPause, type WritingPreferences } from "./record-writing";
import { composeFolio, PageLandscape } from "./journal-folio";
import { LifeMap } from "./life-map/view";
import { NativeHome, homeDays, homeBrand, homeAction } from "./native-home";
import type { LandscapeModal } from "./landscape/modal";
import { NativeReview } from "./native-review";
import { JournalHighlights } from "./journal-highlights";
import { SeeingPage } from "./seeing-page";
import { isReflection } from "./reflection-types";
import { collectWeeklyReportFiles, collectMonthlyReportFiles, collectSeeingReports, loadSeeingContext } from "./seeing-context";
import { groupSeeingHistory } from "./seeing-history";
import { canFinishWriting, skipRemainingQuestions, skippedJournalQuestions, rememberSkippedQuestion, recoverSkippedAnswer } from "./journal-skipped-questions";
import { moveWritingQuestion, writingNavigation } from "./journal-navigation";
import { facetCategoryKey, journalTextKey, mergeJournalFacets, uniqueJournalText } from "./journal-dedup";
import { writingQuery } from "./memory-queries";
import { writingMaterials } from "./follow-up-context";
import { ReportDeliveryCard } from "./report-delivery";
import { InquiryQuestionModal } from "./inquiry-ui";
import { draftInputKey, draftInputText, storeDraftInput } from "./draft-autosave";
import { pendingDrafts } from "./dated-drafts";
import { mountDraftSyncNote, mountSyncReminder } from "./device-sync-ui";
import { renderMemoryWorkspace } from "./memory-workspace";
import { canonicalMemoryRecords } from "./long-memory";
import { resolveJournalFolder } from "./paths";
// src/journal-view.ts
import * as obsidian from "obsidian";
import { EVENT_KIND_LABELS, EVENT_STATUS_LABELS, EVENT_TYPES, EVENT_TYPE_LABELS, metricSnapshot, normalizeDiaryText, recordAnswer, validateEvents } from "./conversation";
import { DashboardComponent } from "./dashboard";
import { addLocalDays, completedPeriod, draftEntryDate, draftEntryDateTime, draftEntryTime, entryDateWithTime, localDateString, parseLocalDate, periodEntries, startOfLocalWeek } from "./date-utils";
import { configuredCoreQuestionSkippable, createDraft, draftAdaptiveQuestionLimit, draftCoreQuestions, emptySelfObservation } from "./defaults";
import { ThemeEditor, generateFollowUp, generateJournal } from "./generation";
import { callbackCorrectionDetected, callbackShownToday } from "./continuity";
import { openSeeingSource } from "./seeing-source";
import { collectMetrics, filterMetrics } from "./metrics";
import { renderPrivacyGate } from "./privacy";
import { captureMindTraceContext, findMindTraceScroller, openMindTraceOperation, restoreMindTraceContext } from "./providers";
import { mindTraceDocument, mindTraceWindow, showMindTraceNotice } from "./runtime-preamble";
import { renderJournalSurface } from "./journal-surface";
import { llmGenerationFromProvider } from "./llm-metadata";
import { SAVED_JOURNAL_VIEW_TYPE, createHistoryQuery, createTrajectoryQuery, eventElementKey, filterTrajectoryEventRecords, flattenHistoryEventRecords, historyExcerpt, historyQueryIsActive, historyQueryTextIsActive, historySearchTokens, mapWithConcurrency, normalizeHistoryText, queryHistorySessions, readParsedJournal, rediscoverHistorySessions, renderDailyEvents, renderEventTraces, trajectoryEntitySummaries, trajectoryEventStats } from "./saved-journal";

export { JOURNAL_VIEW_TYPE, JournalView, autoGrow, errorMessage, showMindTraceFieldError };

var JOURNAL_VIEW_TYPE = "mind-trace-journal-view";
function errorMessage(error) {
  return problemMessage(error) || "发生了未知错误";
}
var TRAJECTORY_EVENT_ICONS = {
  all: "layers",
  interaction: "users",
  decision: "check",
  action: "zap",
  progress: "trending-up",
  obstacle: "alert-circle",
  change: "sparkles",
  experience: "book-open",
  intention: "target",
  open_loop: "hourglass",
  other: "circle-dot"
};
function trajectoryEventIcon(type) {
  return TRAJECTORY_EVENT_ICONS[type] ?? TRAJECTORY_EVENT_ICONS.other;
}
function ratingDifferenceText(selfScore, aiScore) {
  const difference = aiScore - selfScore;
  if (difference === 0) {
    return "两种读法一致";
  }
  return `AI ${difference > 0 ? "高" : "低"} ${Math.abs(difference)} 分`;
}
function showMindTraceFieldError(target, message) {
  const ownerWindow = mindTraceWindow(target);
  if (!(target instanceof ownerWindow.HTMLElement)) {
    return;
  }
  const scope = target.closest(".mind-trace-journal-shell, .mind-trace-settings-section, form") ?? target.parentElement;
  scope?.querySelectorAll(".mind-trace-field-error").forEach((element) => element.remove());
  scope?.querySelectorAll(".is-invalid").forEach((element) => {
    element.removeClass("is-invalid");
    element.removeAttribute("aria-invalid");
  });
  target.dispatchEvent(new ownerWindow.Event("mt-reveal-field", { bubbles: true }));
  target.addClass("is-invalid");
  target.setAttribute("aria-invalid", "true");
  const error = target.parentElement?.createEl("p", { cls: "mind-trace-field-error", text: message, attr: { role: "alert" } });
  if (error !== null && error !== void 0) {
    target.insertAdjacentElement("afterend", error);
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "center", behavior: ownerWindow.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const clear = () => {
    target.removeClass("is-invalid");
    target.removeAttribute("aria-invalid");
    error?.remove();
  };
  target.addEventListener("input", clear, { once: true });
  target.addEventListener("change", clear, { once: true });
}
const growingInputs = new WeakSet<HTMLTextAreaElement>();
function autoGrow(textarea) {
  const ownerDocument = mindTraceDocument(textarea);
  const ownerWindow = mindTraceWindow(textarea);
  const keepCaretVisible = () => {
    if (ownerDocument.activeElement !== textarea || textarea.selectionEnd !== textarea.value.length) {
      return;
    }
    let parent = textarea.parentElement;
    let scroller = null;
    while (parent !== null) {
      const overflowY = ownerWindow.getComputedStyle(parent).overflowY;
      if (overflowY === "auto" || overflowY === "scroll") {
        scroller = parent;
        if (parent.scrollHeight > parent.clientHeight) {
          break;
        }
      }
      parent = parent.parentElement;
    }
    if (scroller === null) {
      return;
    }
    const textareaRect = textarea.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    const safeBottom = Math.min(scrollerRect.bottom, ownerWindow.innerHeight) - 72;
    if (textareaRect.bottom > safeBottom) {
      scroller.scrollTop += textareaRect.bottom - safeBottom;
    }
  };
  const resize = (followCaret) => {
    textarea.setCssProps({ height: "auto" });
    textarea.setCssProps({ height: `${textarea.scrollHeight}px` });
    if (followCaret) {
      ownerWindow.requestAnimationFrame(keepCaretVisible);
    }
  };
  if (!growingInputs.has(textarea)) {
    growingInputs.add(textarea);
    textarea.addEventListener("input", () => resize(true));
  }
  ownerWindow.requestAnimationFrame(() => resize(false));
}
function weekdayText(dateString) {
  const date = parseLocalDate(dateString);
  if (date === null) {
    return "";
  }
  return `周${"日一二三四五六"[date.getDay()]}`;
}
function monthDayText(dateString) {
  const date = parseLocalDate(dateString);
  if (date === null) {
    return dateString;
  }
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}
function monthLabelText(dateString) {
  const date = parseLocalDate(dateString);
  if (date === null) {
    return dateString;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月`;
}
function draftProgressText(draft) {
  if (draft.generated !== null) {
    return "日记已生成，还差最后一步保存。";
  }
  if (draft.inputBuffer?.text?.trim()) return "有一段还没写完的回答。";
  const notes = quickAnswers(draft).length;
  const answered = draft.answers.length - notes;
  if (notes) return [`${notes} 条随手记`, answered ? `已回答 ${answered} 个问题` : ""].filter(Boolean).join(" · ");
  return answered === 0 ? "还没有写完。" : `已回答 ${answered} 个问题。`;
}
function homeWeekSummary(current, previous) {
  if (current.days === 0) {
    return "这周还没有写日记。想补写哪一天，可以在日历里选。";
  }
  const parts = [`已记录 ${current.days} 天`];
  if (current.mood !== null && previous.mood !== null) {
    const delta = current.mood - previous.mood;
    parts.push(Math.abs(delta) < 0.15 ? "心情与上周接近" : `心情较上周${delta > 0 ? "上升" : "下降"} ${Math.abs(delta).toFixed(1)}`);
  }
  if (current.stress !== null && previous.stress !== null) {
    const delta = current.stress - previous.stress;
    if (Math.abs(delta) >= 0.15) {
      parts.push(`压力${delta > 0 ? "上升" : "下降"} ${Math.abs(delta).toFixed(1)}`);
    }
  }
  return `${parts.join("，")}。`;
}
function homeStreakStats(entries, now = /* @__PURE__ */ new Date()) {
  const dates = [...new Set(
    entries
      .map((entry) => entry.date)
      .filter((date) => parseLocalDate(date) !== null)
  )].sort();
  if (dates.length === 0) {
    return {
      firstDate: null,
      current: 0,
      longest: 0,
      totalDays: 0
    };
  }
  let longest = 1;
  let run = 1;
  for (let index = 1; index < dates.length; index += 1) {
    const previous = parseLocalDate(dates[index - 1]);
    if (previous !== null && localDateString(addLocalDays(previous, 1)) === dates[index]) {
      run += 1;
      longest = Math.max(longest, run);
    } else {
      run = 1;
    }
  }
  const today = localDateString(now);
  const yesterday = localDateString(addLocalDays(now, -1));
  const latest = dates[dates.length - 1];
  let current = 0;
  if (latest === today || latest === yesterday) {
    current = 1;
    for (let index = dates.length - 1; index > 0; index -= 1) {
      const previous = parseLocalDate(dates[index - 1]);
      if (previous === null || localDateString(addLocalDays(previous, 1)) !== dates[index]) {
        break;
      }
      current += 1;
    }
  }
  return {
    firstDate: dates[0],
    current,
    longest,
    totalDays: dates.length
  };
}
var MIND_TRACE_MODES = [
  { id: "home", label: "主页", icon: "home" },
  { id: "record", label: "记录", icon: "notebook-pen" },
  { id: "trajectory", label: "轨迹", icon: "route" },
  { id: "reports", label: "回顾", icon: "book-open" },
  { id: "observation", label: "照见", icon: "sunrise" }
];
type FollowUpWait = FollowUpPause & {
  draft: any;
  cancelFromPlugin: () => void;
};
var JournalView = class extends obsidian.ItemView {
  declare plugin: any;
  constructor(leaf, plugin) {
    super(leaf);
    watchPaneToolbar(this);
    this.plugin = plugin;
    this.scope = new obsidian.Scope(this.app.scope);
  }
  get ownerWindow() {
    return mindTraceWindow(this.containerEl);
  }
  get ownerDocument() {
    return mindTraceDocument(this.containerEl);
  }
  deliveryCard: ReportDeliveryCard | null = null;
  busy = false;
  busyText = "";
  mode = "home";
  unsubscribeDraft = null;
  unsubscribeMetrics = null;
  insightsCache = null;
  unsubscribeReportActivity = null;
  reportTab = "recent";
  nativeReview = new NativeReview();
  journalHighlights = new JournalHighlights();
  renderToken = 0;
  homeDashboard = null;
  nativeHome: NativeHome | null = null;
  private homeFeelings: StateMark[] = [];
  private folioArt: PageLandscape | null = null;
  private writingScope: obsidian.Component | null = null;
  private writingPrefs: WritingPreferences = { focus: false, outline: true };
  private followUp: FollowUpWait | null = null;
  homeDetailsOpen = false;
  homeClueIndex = 0;
  focusHistoryAfterLoad = false;
  historySnapshot = null;
  memoryQuestion = "";
  memoryAnswer: any = null;
  pendingHistoryAnswer: object | null = null;
  memorySelection: { question: string; rows: Map<string, string> } | null = null;
  historyLoading = false;
  historyError = "";
  historyProgress = { done: 0, total: 0 };
  historyQuery = createHistoryQuery();
  historyVisibleCount = 30;
  historySectionEl = null;
  historyProgressEl = null;
  historySearchTimer = null;
  metricsRenderTimer = null;
  homeLoadTimer = null;
  historyLoadToken = 0;
  trajectoryView = "map";
  lifeMapAnchor?: string;
  statsRange = "month";
  lifeMap: LifeMap | null = null;
  mapPanel: HTMLElement | null = null;
  trajectoryQuery = createTrajectoryQuery();
  trajectoryVisibleCount = 40;
  trajectoryEventPanelEl = null;
  trajectoryEntityExpanded = false;
  seeing = new SeeingPage();
  private seeingPosition = new SeeingPosition();
  observationLoading = false;
  observationGenerating = false;
  observationReports = null;
  observationFiles = [];
  observationSelectedPath = "";
  observationError = "";
  sessionCallbackCount = 0;
  lastShownCallback = null;
  dismissedPreference = "";
  pendingCalibration = null;
  observationLoadToken = 0;
  observationDashboardCardEl = null;
  getViewType() {
    return JOURNAL_VIEW_TYPE;
  }
  getDisplayText() {
    return "心迹";
  }
  getIcon() {
    return "notebook-pen";
  }
  onOpen() {
    this.unsubscribeDraft = this.plugin.onDraftChanged(() => {
      if (this.followUp && this.plugin.draft !== this.followUp.draft) this.followUp.cancelFromPlugin();
      if (!this.busy) {
        this.render(true);
      }
    });
    this.unsubscribeReportActivity = this.plugin.reportCoordinator.onReportActivity(() => this.nativeReview.refreshActivity?.());
    this.unsubscribeMetrics = this.plugin.onMetricsChanged(() => {
      this.insightsCache = null;
      this.historyLoadToken += 1;
      this.historySnapshot = null;
      this.historyLoading = false;
      this.historyProgress = { done: 0, total: 0 };
      this.observationReports = null;
      this.seeing.clues = [];
      this.seeing.understandings = [];
      this.seeing.reflections = [];
      this.homeFeelings = [];
      this.seeing.comparisons = [];
      this.seeing.followups.clear();
      this.pendingCalibration = null;
      if (!this.observationGenerating) {
        this.observationLoadToken++;
        this.observationLoading = false;
        this.observationFiles = [];
      }
      if (!this.busy && (this.mode === "home" || this.mode === "reports" || this.mode === "trajectory" || this.mode === "observation")) {
        if (this.metricsRenderTimer !== null) {
          this.ownerWindow.clearTimeout(this.metricsRenderTimer);
        }
        this.metricsRenderTimer = this.ownerWindow.setTimeout(() => {
          this.metricsRenderTimer = null;
          this.render(true);
        }, 150);
      }
    });
    this.render();
    return Promise.resolve();
  }
  onClose() {
    this.followUp?.cancelFromPlugin();
    this.nativeReview.unmount();
    this.removeLifeMap();
    this.clearSeeingState();
    if (this.deliveryCard) this.removeChild(this.deliveryCard);
    this.deliveryCard = null;
    this.unsubscribeReportActivity?.();
    this.unsubscribeReportActivity = null;
    if (this.writingScope) this.removeChild(this.writingScope);
    this.writingScope = null;
    if (this.folioArt) this.removeChild(this.folioArt);
    this.folioArt = null;
    if (this.nativeHome) this.removeChild(this.nativeHome);
    this.nativeHome = null;
    this.homeDashboard?.destroy?.();
    this.homeDashboard = null;
    this.unsubscribeDraft?.();
    this.unsubscribeDraft = null;
    this.unsubscribeMetrics?.();
    this.unsubscribeMetrics = null;
    this.historyLoadToken += 1;
    this.historyLoading = false;
    if (this.historySearchTimer !== null) {
      this.ownerWindow.clearTimeout(this.historySearchTimer);
      this.historySearchTimer = null;
    }
    if (this.metricsRenderTimer !== null) {
      this.ownerWindow.clearTimeout(this.metricsRenderTimer);
      this.metricsRenderTimer = null;
    }
    if (this.homeLoadTimer !== null) {
      this.ownerWindow.clearTimeout(this.homeLoadTimer);
      this.homeLoadTimer = null;
    }
    return Promise.resolve();
  }
  clearSeeingState() {
    this.observationLoadToken++;
    this.observationReports = null;
    this.observationLoading = false;
    this.observationGenerating = false;
    this.observationFiles = [];
    this.observationSelectedPath = this.observationError = "";
    this.seeing.clear();
    this.seeingPosition.clear();
    this.homeFeelings = [];
    this.pendingCalibration = null;
  }
  clearHistoryState() {
    this.removeLifeMap();
    this.journalHighlights = new JournalHighlights();
    this.clearSeeingState();
    this.homeClueIndex = 0;
    this.homeDetailsOpen = false;
    this.focusHistoryAfterLoad = false;
    this.memoryQuestion = "";
    this.memoryAnswer = null;
    this.pendingHistoryAnswer = null;
    this.memorySelection = null;
    this.historyLoadToken += 1;
    this.historySnapshot = null;
    this.historyLoading = false;
    this.historyError = "";
    this.historyProgress = { done: 0, total: 0 };
    this.historyQuery = createHistoryQuery();
    this.historyVisibleCount = 30;
    this.statsRange = "month";
    this.trajectoryQuery = createTrajectoryQuery();
    this.trajectoryVisibleCount = 40;
    this.trajectoryEntityExpanded = false;
    this.historySectionEl = null;
    this.historyProgressEl = null;
    if (this.historySearchTimer !== null) {
      this.ownerWindow.clearTimeout(this.historySearchTimer);
      this.historySearchTimer = null;
    }
  }
  render(preserveContext = false) {
    this.removeLifeMap();
    if (this.deliveryCard) this.removeChild(this.deliveryCard);
    this.deliveryCard = null;
    this.seeingPosition.before(this.contentEl, preserveContext && this.mode === "observation" &&
      this.seeing.selection === "saved" && this.plugin.isPrivacyUnlocked());
    const context = preserveContext ? captureMindTraceContext(this.contentEl) : null;
    const landscape = this.mode === "home" && this.plugin.isPrivacyUnlocked() ? this.nativeHome?.takeLandscape() : null;
    const previousQuestion = this.mode === "record" && this.contentEl.querySelector<HTMLElement>(".mt-record-writing")?.dataset.questionId;
    if (this.writingScope) this.removeChild(this.writingScope);
    this.writingScope = null;
    if (this.folioArt) this.removeChild(this.folioArt);
    this.folioArt = null;
    if (this.nativeHome) this.removeChild(this.nativeHome);
    this.nativeHome = null;
    this.homeDashboard?.destroy?.();
    this.homeDashboard = null;
    this.renderToken += 1;
    const container = this.contentEl;
    this.nativeReview.unmount();
    container.empty();
    container.addClass("mind-trace-surface", "mind-trace-view");
    if (renderPrivacyGate(container, this.plugin)) {
      landscape?.close();
      return;
    }
    const shell = container.createDiv({ cls: "mind-trace-app mt-native-pane" });
    this.renderNav(shell);
    const mode = MIND_TRACE_MODES.find((item) => item.id === this.mode) ?? MIND_TRACE_MODES[0];
    const panel = shell.createDiv({
      cls: "mind-trace-tabpanel",
      attr: {
        role: "tabpanel",
        "aria-labelledby": `mind-trace-tab-${mode.id}`,
        id: `mind-trace-panel-${mode.id}`
      }
    });
    switch (mode.id) {
      case "record":
        this.renderJournal(panel);
        break;
      case "reports":
        this.renderReports(panel);
        break;
      case "trajectory":
        this.renderTrajectory(panel);
        break;
      case "observation":
        this.renderObservation(panel);
        break;
      default:
        this.renderHome(panel, landscape);
        break;
    }
    for (const item of MIND_TRACE_MODES) {
      if (item.id === mode.id) {
        continue;
      }
      shell.createDiv({
        cls: "mind-trace-tabpanel mind-trace-tabpanel-placeholder",
        attr: {
          role: "tabpanel",
          id: `mind-trace-panel-${item.id}`,
          "aria-labelledby": `mind-trace-tab-${item.id}`,
          hidden: "true"
        }
      });
    }
    const question = this.mode === "record" && container.querySelector<HTMLElement>(".mt-record-writing")?.dataset.questionId;
    if (question && question !== previousQuestion) {
      // A long answer can leave the pane scrolled all the way down to its footer.
      // Only restore scroll and caret when we are still on the same question.
      findMindTraceScroller(container).scrollTop = 0;
    } else if (!this.seeingPosition.restore(container) && context !== null) {
      restoreMindTraceContext(container, context);
    }
  }
  renderNav(shell) {
    const nav = shell.createEl("nav", {
      cls: "mind-trace-nav",
      attr: { "aria-label": "心迹模块导航" }
    });
    const brand = nav.createDiv({ cls: "mind-trace-nav-brand" });
    homeBrand(brand.createSpan({ cls: "mind-trace-nav-brand-mark", attr: { "aria-hidden": "true" } }));
    const brandCopy = brand.createSpan({ cls: "mind-trace-nav-brand-copy" });
    brandCopy.createSpan({ cls: "mind-trace-nav-brand-name", text: "心迹" });

    const items = nav.createDiv({ cls: "mind-trace-nav-items mind-trace-tabs is-primary is-scrollable", attr: { role: "tablist", "aria-label": "心迹模块" } });
    for (const [index, mode] of MIND_TRACE_MODES.entries()) {
      const active = this.mode === mode.id;
      const button = items.createEl("button", {
        cls: `mind-trace-nav-item mind-trace-tab${active ? " is-active" : ""}`,
        attr: {
          id: `mind-trace-tab-${mode.id}`,
          type: "button",
          role: "tab",
          "aria-selected": String(active),
          "aria-controls": `mind-trace-panel-${mode.id}`,
          "aria-label": mode.label,
          "data-mind-trace-focus-key": `mind-trace-mode-${mode.id}`,
          tabindex: active ? "0" : "-1"
        }
      });
      (0, obsidian.setIcon)(button.createSpan({ cls: "mind-trace-nav-icon", attr: { "aria-hidden": "true" } }), mode.icon);
      button.createSpan({ text: mode.label });
      button.addEventListener("click", () => {
        if (mode.id === "trajectory" && this.mode !== mode.id) this.trajectoryView = "map";
        this.setMode(mode.id);
        this.ownerWindow.requestAnimationFrame(() => {
          const target = this.contentEl.querySelector(`[data-mind-trace-focus-key="mind-trace-mode-${mode.id}"]`);
          if (target !== null && target.instanceOf(this.ownerWindow.HTMLElement)) {
            target.focus();
          }
        });
      });
      button.addEventListener("keydown", (event) => {
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
          return;
        }
        event.preventDefault();
        const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? MIND_TRACE_MODES.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + MIND_TRACE_MODES.length) % MIND_TRACE_MODES.length;
        const next = MIND_TRACE_MODES[nextIndex];
        if (next.id === "trajectory") this.trajectoryView = "map";
        this.setMode(next.id);
        this.ownerWindow.requestAnimationFrame(() => {
          const target = this.contentEl.querySelector(`[data-mind-trace-focus-key="mind-trace-mode-${next.id}"]`);
          if (target !== null && target.instanceOf(this.ownerWindow.HTMLElement)) {
            target.focus();
          }
        });
      });
    }
    const tools = nav.createDiv({ cls: "mt-nav-tools" });
    homeAction(tools, "搜索日记", "search", () => this.showJournalHistory(true), "mt-nav-tool", true);
    homeAction(tools, "打开日历", "calendar-days", () => {
      this.homeDetailsOpen = true;
      if (this.mode !== "home") this.setMode("home");
      else this.render(true);
      this.ownerWindow.requestAnimationFrame(() => {
        const target = this.contentEl.querySelector<HTMLElement>(".mind-trace-home-overview-calendar, .mt-first-calendar");
        target?.scrollIntoView({ block: "center" });
        (target?.querySelector<HTMLButtonElement>("button.is-today") ?? target?.querySelector("button"))?.focus({ preventScroll: true });
      });
    }, "mt-nav-tool", true);
  }
  showJournalHistory(focusSearch: boolean) {
    this.focusHistoryAfterLoad = focusSearch;
    this.trajectoryView = "journal";
    this.mode = "trajectory";
    if (!focusSearch) {
      this.historyQuery = createHistoryQuery();
      this.historyVisibleCount = 30;
    }
    this.render();
    if (focusSearch && this.historySnapshot !== null) {
      this.focusHistoryAfterLoad = false;
      this.renderHistoryContent(true, true);
    }
  }
  openSeeing(path = "", intent?: import("./seeing-record").SeeingIntent) {
    this.mode = "observation";
    this.seeing.selectPath(path, intent);
    findMindTraceScroller(this.contentEl).scrollTop = 0;
    if (path) {
      this.observationSelectedPath = path;
      this.observationReports = null;
    }
    this.render();
  }
  setMode(mode) {
    if (mode === "record") { void this.startWizard(); return; }
    this.dateRequest += 1;
    if (this.mode === mode) {
      return;
    }
    if (mode === "observation") this.seeing.selectPath("");
    if (mode !== "trajectory") this.lifeMapAnchor = undefined;
    this.mode = mode;
    this.render();
    if (mode === "home") void this.plugin.checkDeviceSync?.().catch(() => {});
  }
  private dateRequest = 0;
  async startWizard(targetDate = null, move = false, time?: string) {
    // Returning to the ongoing conversation must keep its skip action reachable.
    if (this.followUp && this.isCurrentWritingDraft(this.followUp.draft) && !move && !time &&
        (!targetDate || targetDate === draftEntryDate(this.followUp.draft))) {
      if (this.mode !== "record") {
        this.mode = "record";
        this.render();
      }
      return;
    }
    if (this.busy) { showMindTraceNotice("请等当前记录处理完成后再切换日期"); return; }
    const request = ++this.dateRequest;
    let day = targetDate;
    try {
      if (!move && !time && this.mode !== "record" && this.plugin.checkDeviceSync) {
        await this.plugin.checkDeviceSync();
        if (request !== this.dateRequest || this.leaf.view !== this || !this.plugin.isPrivacyUnlocked() || this.busy) return;
      }
      const previous = this.plugin.draft;
      day ??= previous ? draftEntryDate(previous) : localDateString(new Date());
      if (!parseLocalDate(day) || day > localDateString(new Date())) throw new Error("记录日期不能晚于今天");
      if (this.plugin.openDraftConflict?.(day)) return;
      const existing = await this.plugin.repository.findDateFileFresh(resolveJournalFolder(this.plugin.settings), day);
      if (request !== this.dateRequest || this.leaf.view !== this || !this.plugin.isPrivacyUnlocked() || this.busy) return;
      if (existing) {
        if (move) throw new Error("这一天已有日记，草稿仍保留在原日期");
        await this.openJournalFile(existing.path);
        return;
      }
      if ((move || time) && this.plugin.draft !== previous) throw new Error("草稿已切换，请重新选择日期");
      await this.plugin.selectDraftDate(day, move, time);
      if (request !== this.dateRequest || this.leaf.view !== this || !this.plugin.isPrivacyUnlocked()) return;
      if (previous !== this.plugin.draft) {
        this.lastShownCallback = null;
        this.sessionCallbackCount = 0;
      }
      this.mode = "record";
      this.render();
    } catch (error) {
      if (request !== this.dateRequest || this.leaf.view !== this || !this.plugin.isPrivacyUnlocked()) return;
      if (error instanceof JournalNeedsCheck) { this.plugin.openJournalInspection({ day }); return; }
      showMindTraceNotice(errorMessage(error));
    }
  }
  async openJournalFile(filePath, sessionIndex = null, focusEvent = null) {
    await this.plugin.openSavedJournalFile(filePath, sessionIndex, focusEvent);
  }
  async openWeeklyReportFile(filePath) {
    await this.plugin.openWeeklyReportFile(filePath);
  }
  async loadInsights(range, entries = null) {
    const allEntries = entries ?? collectMetrics(this.app).entries;
    const filtered = filterMetrics(allEntries, range);
    const facetCounts = new Map();
    const aiByDate = /* @__PURE__ */ new Map();
    const recentEvents = [];
    const results = await mapWithConcurrency(filtered, 4, async (entry) => {
      try {
        const file = this.app.vault.getAbstractFileByPath(entry.filePath);
        if (!(file instanceof obsidian.TFile)) {
          return null;
        }
        const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
        const document2 = await readParsedJournal(this.app, file, frontmatter);
        const localFacets = /* @__PURE__ */ new Map();
        const localEvents = [];
        const localAi = /* @__PURE__ */ new Map();
        let sessions = 0;
        for (const [sessionIndex, session] of document2.sessions.entries()) {
          sessions += 1;
          for (const facet of session.facets) {
            localFacets.set(facet.category, (localFacets.get(facet.category) ?? 0) + 1);
          }
          for (const event of session.events) {
            localEvents.push({
              date: document2.date,
              time: session.time,
              typeKey: event.type,
              type: EVENT_TYPE_LABELS[event.type] ?? EVENT_TYPE_LABELS.other,
              status: EVENT_STATUS_LABELS[event.status] ?? EVENT_STATUS_LABELS.uncertain,
              title: event.title,
              summary: event.summary,
              filePath: entry.filePath,
              sessionIndex
            });
          }
          for (const key of ["mood", "energy", "stress"]) {
            const rating = session.ratings[key];
            if (rating.aiScore !== void 0) {
              let day = localAi.get(document2.date);
              if (day === void 0) {
                day = {
                  mood: { sum: 0, count: 0 },
                  energy: { sum: 0, count: 0 },
                  stress: { sum: 0, count: 0 }
                };
                localAi.set(document2.date, day);
              }
              day[key].sum += rating.aiScore;
              day[key].count += 1;
            }
          }
        }
        return { localFacets, localEvents, localAi, sessions };
      } catch {
        return null;
      }
    });
    let sessionCount = 0;
    for (const result of results) {
      if (result === null) {
        continue;
      }
      sessionCount += result.sessions;
      for (const [category, count] of result.localFacets) {
        facetCounts.set(category, (facetCounts.get(category) ?? 0) + count);
      }
      recentEvents.push(...result.localEvents);
      for (const [date, day] of result.localAi) {
        const target = aiByDate.get(date);
        if (target === void 0) {
          aiByDate.set(date, day);
          continue;
        }
        for (const key of ["mood", "energy", "stress"]) {
          target[key].sum += day[key].sum;
          target[key].count += day[key].count;
        }
      }
    }
    recentEvents.sort((left, right) => right.date.localeCompare(left.date) || right.time.localeCompare(left.time));
    return {
      facets: [...facetCounts.entries()].map(([category, count]) => ({ category, count })).sort(
        (left, right) => right.count - left.count || left.category.localeCompare(right.category)
      ).slice(0, 8),
      recentEvents: recentEvents.slice(0, 24),
      series: filtered.map((entry) => {
        const aiDay = aiByDate.get(entry.date);
        const ai = { mood: null, energy: null, stress: null };
        for (const key of ["mood", "energy", "stress"]) {
          const aggregate = aiDay?.[key];
          if (aggregate !== void 0 && aggregate.count > 0) {
            ai[key] = aggregate.sum / aggregate.count;
          }
        }
        return {
          date: entry.date,
          self: {
            mood: entry.mood,
            energy: entry.energy,
            stress: entry.stress
          },
          ai
        };
      }),
      sessionCount
    };
  }
  async loadAndRenderInsights(range, entries = null) {
    const token = this.renderToken;
    if (this.insightsCache === null || this.insightsCache.range !== range) {
      this.insightsCache = { range, data: await this.loadInsights(range, entries) };
    }
    if (token !== this.renderToken || this.mode !== "home" || this.plugin.settings.dashboardRange !== range) {
      return;
    }
    this.homeDashboard?.renderInsights(this.insightsCache.data);
  }
  renderHome(container, landscape?: LandscapeModal | null) {
    const result = collectMetrics(this.app);
    const allEntries = homeDays(result.entries);
    const shell = container.createDiv({ cls: "mt-native-home" });
    const home = new NativeHome(this, shell, allEntries, landscape);
    home.hero();
    renderHomeFeelings(shell, this.homeFeelings, this);
    mountSyncReminder(shell, this.plugin, home);
    const drafts = pendingDrafts(this.plugin);
    let list = shell;
    if (drafts.length > 1) {
      const fold = shell.createEl("details", { cls: "mt-home-drafts" });
      fold.createEl("summary", { text: `未完成的记录 · ${drafts.length} 天` });
      fold.open = drafts.length <= 3;
      list = fold.createDiv();
    }
    for (const draft of drafts) {
      const day = draftEntryDate(draft);
      const card = list.createDiv({ cls: "mind-trace-home-draft" });
      const copy = card.createDiv({ cls: "mind-trace-home-draft-copy" });
      copy.createDiv({
        cls: "mind-trace-home-draft-title",
        text: drafts.length > 1 ? day : `${day} 的记录还未完成`
      });
      copy.createEl("p", { text: draftProgressText(draft) });
      const actions = card.createDiv({ cls: "mind-trace-home-draft-actions" });
      const resumeButton = actions.createEl("button", {
        cls: "mind-trace-home-draft-resume",
        text: "继续",
        attr: { type: "button", "aria-label": `继续 ${day} 的记录` }
      });
      resumeButton.addEventListener("click", () => {
        void this.startWizard(draftEntryDate(draft));
      });
      const clearButton = actions.createEl("button", {
        cls: "mind-trace-clear-button",
        text: "清除草稿",
        attr: { type: "button", "aria-label": `清除 ${day} 的草稿` }
      });
      clearButton.disabled = this.busy;
      clearButton.addEventListener("click", () => {
        void this.clearDraft(draft);
      });
    }
    const columns = shell.createDiv({ cls: "mt-home-columns" });
    const missing = allEntries.length ? "" : inspectionHint(this.app, result);
    home.recentSection(columns, missing);
    const observationCell = columns.createDiv({ cls: "mind-trace-home-support-observation mt-home-seeing" });
    this.renderObservationDashboardCard(observationCell);
    home.shortcuts();
    const delivery = shell.createDiv({ cls: "mind-trace-delivery" });
    this.deliveryCard = this.addChild(new ReportDeliveryCard(this.plugin, delivery));
    home.reviews(this.observationReports ?? []);
    this.nativeHome = this.addChild(home);
    if (result.ignoredFiles > 0 && !missing) {
      shell.createEl("p", { cls: "mind-trace-warning", text: `有 ${result.ignoredFiles} 篇心迹日记的属性格式无效，已忽略。` });
    }
    const details = shell.createEl("details", { cls: "mt-home-details" });
    details.createEl("summary", { text: allEntries.length ? "日历、长期趋势与事件" : "按日期补写日记" });
    const mount = () => {
      if (this.homeDashboard || !this.plugin.isPrivacyUnlocked() || this.nativeHome !== home) return;
      this.renderHomeDetails(details.createDiv({ cls: "mind-trace-home-shell" }), allEntries);
    };
    details.open = this.homeDetailsOpen;
    if (details.open) mount();
    details.addEventListener("toggle", () => {
      if (this.nativeHome !== home) return;
      this.homeDetailsOpen = details.open;
      if (details.open) mount();
    });
    if (this.homeLoadTimer !== null) this.ownerWindow.clearTimeout(this.homeLoadTimer);
    this.homeLoadTimer = this.ownerWindow.setTimeout(() => {
      this.homeLoadTimer = null;
      if (this.leaf.view !== this || this.mode !== "home") return;
      void this.loadObservationReports();
    }, 0);
  }
  renderHomeDetails(shell, allEntries) {
    const now = new Date();
    const today = localDateString(now);
    if (allEntries.length) this.renderWeeklyHomeHeader(shell, now, allEntries);
    const dashboard = new DashboardComponent(
      this.app,
      shell,
      this.plugin.settings.dashboardRange,
      async (range) => {
        this.plugin.settings.dashboardRange = range;
        await this.plugin.saveSettings();
        this.render(true);
      },
      (filePath, dateString) => {
        if (filePath) {
          void this.plugin.openJournalDate(dateString);
        } else {
          void this.startWizard(dateString);
        }
      },
      (theme) => {
        this.historyQuery.themes.add(theme);
        this.trajectoryView = "journal";
        this.historyVisibleCount = 30;
        this.setMode("trajectory");
      },
      (event) => {
        void this.openJournalFile(event.filePath, event.sessionIndex, event);
      }
    );
    if (!allEntries.length) {
      this.homeDashboard = dashboard;
      const calendar = shell.createDiv({ cls: "mt-first-calendar" });
      dashboard.renderCalendar(allEntries, calendar);
      return;
    }
    const latestRating = [...allEntries].reverse().find(entry =>
      entry.date <= today && [entry.mood, entry.energy, entry.stress].some(Number.isFinite));
    if (latestRating) this.renderHomeStateBand(shell, latestRating);
    const filtered = filterMetrics(allEntries, this.plugin.settings.dashboardRange);
    const currentStart = addLocalDays(new Date(), -(this.plugin.settings.dashboardRange - 1));
    const previousEnd = localDateString(addLocalDays(currentStart, -1));
    const previousStart = localDateString(addLocalDays(currentStart, -this.plugin.settings.dashboardRange));
    const previousFiltered = allEntries.filter((entry) => entry.date >= previousStart && entry.date <= previousEnd);
    const overview = shell.createDiv({ cls: "mind-trace-home-overview" });
    const calendarCell = overview.createDiv({ cls: "mind-trace-home-overview-calendar" });
    const trendCell = overview.createDiv({ cls: "mind-trace-home-overview-trend" });
    dashboard.renderCalendar(allEntries, calendarCell);
    dashboard.renderTrend(trendCell, filtered, this.plugin.settings.dashboardRange, previousFiltered);
    const secondary = shell.createDiv({ cls: "mind-trace-home-secondary" });
    const eventsCell = secondary.createDiv({ cls: "mind-trace-home-workspace-events" });
    const eventsCard = dashboard.renderEventsCard(eventsCell);
    const eventsFooter = eventsCard.createDiv({ cls: "mind-trace-events-footer" });
    const eventsLink = eventsFooter.createEl("button", {
      cls: "mind-trace-home-support-link",
      text: "查看完整事件脉络",
      attr: { type: "button" }
    });
    eventsLink.addEventListener("click", () => {
      this.trajectoryQuery = createTrajectoryQuery();
      this.trajectoryVisibleCount = 40;
      this.trajectoryView = "events";
      this.setMode("trajectory");
    });
    dashboard.setEventsContextButton(eventsLink);

    this.homeDashboard = dashboard;
    void this.loadAndRenderInsights(this.plugin.settings.dashboardRange, allEntries);
  }
  private renderWeeklyHomeHeader(shell, now, allEntries) {
    const streak = homeStreakStats(allEntries, now);
    const today = localDateString(now);
    const weekStart = localDateString(startOfLocalWeek(now));
    const currentWeek = metricSnapshot(allEntries.filter((entry) => entry.date >= weekStart && entry.date <= today));
    const lastWeek = metricSnapshot(periodEntries(allEntries, completedPeriod("weekly")));
    const header = shell.createDiv({ cls: "mind-trace-home-header" });
    const heading = header.createDiv({ cls: "mind-trace-home-header-copy" });
    heading.createDiv({ cls: "mind-trace-eyebrow", text: "心迹" });
    const dateBand = heading.createDiv({ cls: "mind-trace-home-date-band" });
    dateBand.createSpan({ cls: "mind-trace-home-date-label", text: "今天" });
    dateBand.createEl("time", {
      cls: "mind-trace-home-date-value",
      text: today,
      attr: { datetime: today }
    });
    dateBand.createSpan({ cls: "mind-trace-home-date-weekday", text: weekdayText(today) });
    heading.createDiv({
      cls: "mind-trace-home-title",
      text: currentWeek.days > 0 ? `本周已记录 ${currentWeek.days} 天` : "本周记录",
      attr: { role: "heading", "aria-level": "2" }
    });
    heading.createEl("p", {
      text: homeWeekSummary(currentWeek, lastWeek)
    });
    if (streak.firstDate !== null) {
      const streakSummary = heading.createDiv({ cls: "mind-trace-home-streak-summary", attr: { "aria-label": "记录连续性统计" } });
      const addStreakStat = (label, value) => {
        const item = streakSummary.createDiv({ cls: "mind-trace-home-streak-stat" });
        item.createSpan({ cls: "mind-trace-home-streak-label", text: label });
        item.createSpan({ cls: "mind-trace-home-streak-value", text: value });
      };
      addStreakStat("开始于", streak.firstDate);
      addStreakStat("当前连续", `${streak.current} 天`);
      addStreakStat("最长连续", `${streak.longest} 天`);
      addStreakStat("累计记录", `${streak.totalDays} 天`);
    }
  }
  renderHomeStateBand(container, entry) {
    const band = container.createEl("section", {
      cls: "mind-trace-home-state-band",
      attr: { "aria-labelledby": "mind-trace-home-state-title" }
    });
    const heading = band.createDiv({ cls: "mind-trace-home-state-heading" });
    const title = heading.createDiv({ cls: "mind-trace-home-section-title mind-trace-home-heading-with-icon", attr: { id: "mind-trace-home-state-title", role: "heading", "aria-level": "2" } });
    (0, obsidian.setIcon)(title.createSpan({ cls: "mind-trace-home-heading-icon", attr: { "aria-hidden": "true" } }), "activity");
    title.createSpan({ text: "最近一次自评" });
    heading.createSpan({ cls: "mind-trace-home-state-source", text: entry === null ? "等待第一条记录" : `来自 ${entry.date} 的自评` });
    const channels = band.createDiv({ cls: "mind-trace-home-state-channels" });
    for (const [key, label, icon] of [["mood", "心情", "heart"], ["energy", "精力", "zap"], ["stress", "压力", "gauge"]] as const) {
      const channel = channels.createDiv({ cls: `mind-trace-home-state-channel is-${key}` });
      const channelLabel = channel.createDiv({ cls: "mind-trace-home-state-label" });
      (0, obsidian.setIcon)(channelLabel.createSpan({ cls: "mind-trace-home-state-icon", attr: { "aria-hidden": "true" } }), icon);
      channelLabel.createSpan({ text: label });
      const score = entry === null ? null : entry[key];
      const value = channel.createDiv({ cls: "mind-trace-home-state-value" });
      value.createEl("strong", { text: score === null ? "—" : `${Number(score.toFixed(1))}/5` });
      value.createSpan({ text: score === null ? "尚无记录" : ratingStateWord(key, Math.round(score)) });
      const track = channel.createDiv({ cls: "mind-trace-home-state-track", attr: { "aria-hidden": "true" } });
      for (let level = 1; level <= 5; level += 1) {
        track.createSpan({ cls: `mind-trace-home-state-segment${score !== null && level <= Math.round(score) ? " is-filled" : ""}` });
      }
    }
  }
  renderHistoryCenter(container) {
    const section = container.createEl("section", {
      cls: "mind-trace-home-section mind-trace-history-center",
      attr: { "aria-label": "查找日记" }
    });
    this.historySectionEl = section;
    this.renderHistoryContent();
  }
  async loadAndRenderHistory() {
    if (this.historyLoading || (this.mode !== "home" && this.mode !== "trajectory") || !this.plugin.isPrivacyUnlocked()) {
      return;
    }
    if (this.historySnapshot !== null) {
      if (this.mode === "trajectory" && this.trajectoryEventPanelEl !== null && this.trajectoryEventPanelEl.isConnected) {
        if (this.trajectoryView === "events") this.renderTrajectoryEvents(this.trajectoryEventPanelEl);
        if (this.trajectoryView === "stats") renderTrajectoryStats(this, this.trajectoryEventPanelEl);
      }
      return;
    }
    const token = ++this.historyLoadToken;
    this.historyLoading = true;
    this.historyError = "";
    this.historyProgress = { done: 0, total: 0 };
    this.renderHistoryContent();
    try {
      const snapshot = await this.plugin.historyIndex.load((progress) => {
        if (token !== this.historyLoadToken || this.historySectionEl === null || !this.historySectionEl.isConnected) {
          return;
        }
        this.historyProgress = progress;
        if (this.historyProgressEl !== null && this.historyProgressEl.isConnected) {
          this.historyProgressEl.textContent = progress.total > 0 ? `正在整理历史记录 ${progress.done}/${progress.total}…` : "正在整理你的历史记录…";
        }
      });
      if (token !== this.historyLoadToken || (this.mode !== "home" && this.mode !== "trajectory") || !this.plugin.isPrivacyUnlocked()) {
        return;
      }
      this.historySnapshot = snapshot;
    } catch (error) {
      if (token === this.historyLoadToken) {
        this.historyError = errorMessage(error);
      }
    } finally {
      if (token === this.historyLoadToken) {
        this.historyLoading = false;
        const focus = this.focusHistoryAfterLoad && this.mode === "trajectory" && this.trajectoryView === "journal";
        this.focusHistoryAfterLoad = false;
        this.renderHistoryContent(focus, focus);
        if (this.mode === "trajectory" && this.trajectoryView === "map") this.renderLifeMap();
        if (this.mode === "trajectory" && this.trajectoryEventPanelEl !== null && this.trajectoryEventPanelEl.isConnected) {
          if (this.trajectoryView === "events") this.renderTrajectoryEvents(this.trajectoryEventPanelEl);
          if (this.trajectoryView === "stats") renderTrajectoryStats(this, this.trajectoryEventPanelEl);
        }
      }
    }
  }
  renderHistoryContent(focusSearch = false, alignHistory = false) {
    const section = this.historySectionEl;
    if (section === null || !section.isConnected) {
      return;
    }
    section.empty();
    this.historyProgressEl = null;
    const snapshot = this.historySnapshot;
    if (snapshot && !snapshot.entries.length && !this.historyError) {
      firstJournal(this, section, snapshot, "想找回哪一天？", "写过日记后，就能按日期、关键词或主题找回原文。", true);
      return;
    }
    const heading = section.createDiv({ cls: "mind-trace-history-heading" });
    const headingCopy = heading.createDiv();
    const historyTitle = headingCopy.createDiv({
      cls: "mind-trace-home-section-title",
      attr: { id: "mind-trace-history-title", role: "heading", "aria-level": "2" }
    });
    historyTitle.addClass("mind-trace-home-heading-with-icon");
    (0, obsidian.setIcon)(historyTitle.createSpan({ cls: "mind-trace-home-heading-icon", attr: { "aria-hidden": "true" } }), "search");
    historyTitle.createSpan({ text: "查找日记" });
    headingCopy.createEl("p", { text: "在标题、正文、事件、主题和问答中搜索。仅在本地查找。" });
    if (this.mode === "trajectory") {
      const ask = heading.createEl("button", { cls: "mt-ask-history", text: "历史提问", attr: { type: "button" } });
      obsidian.setIcon(ask.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
      ask.addEventListener("click", () => {
        if (!this.plugin.isPrivacyUnlocked() || !ask.isConnected) return;
        this.memoryQuestion = this.historyQuery.text.trim().slice(0, 500);
        this.trajectoryView = "ask";
        this.render();
      });
    }
    if (this.historyLoading && this.historySnapshot === null) {
      const progressText = this.historyProgress.total > 0 ? `正在整理历史记录 ${this.historyProgress.done}/${this.historyProgress.total}…` : "正在整理你的历史记录…";
      this.historyProgressEl = readingStatus(section, progressText, true);
      return;
    }
    if (this.historyError.length > 0) {
      const actions = readingProblem(section, {
        title: "暂时无法读取日记", error: this.historyError, inline: true,
        retry: () => this.loadAndRenderHistory()
      });
      inspectionLink(actions, this.plugin);
      return;
    }
    if (snapshot === null) {
      this.historyProgressEl = readingStatus(section, "正在读取日记…", true);
      return;
    }
    this.renderHistoryControls(section, snapshot);
    if (!historyQueryIsActive(this.historyQuery)) {
      const slot = section.createDiv({ cls: "mt-reading-returns" });
      const feedback = this.plugin.readingFeedback;
      void this.plugin.observationRepository.list().then(observations => {
        if (!slot.isConnected || !this.plugin.isPrivacyUnlocked() || this.historySnapshot !== snapshot ||
          feedback !== this.plugin.readingFeedback || historyQueryIsActive(this.historyQuery)) return;
        const safe = readingSnapshot(snapshot, this.plugin, [], observations);
        this.renderHistoryDiscoveries(slot, safe.entries, safe.policy);
      }).catch(() => { /* A missing privacy source disables only automatic suggestions. */ });
    }
    this.renderHistoryResults(section, snapshot);
    if (focusSearch || alignHistory) {
      this.ownerWindow.requestAnimationFrame(() => {
        const input = section.querySelector(".mind-trace-history-search-input");
        if (input instanceof this.ownerWindow.HTMLInputElement) {
          if (focusSearch) {
            input.focus({ preventScroll: true });
          }
          input.setSelectionRange(input.value.length, input.value.length);
        }
        if (alignHistory) {
          section.scrollIntoView({ behavior: "auto", block: "nearest" });
        }
      });
    }
  }
  renderHistoryDiscoveries(section, entries, policy) {
    const discoveries = rediscoverHistorySessions(entries, new Date(), {
      policy, dismissed: this.plugin.dismissedConnections, groups: this.plugin.longMemory?.groups
    });
    if (discoveries.length === 0) {
      return;
    }
    const wrap = section.createDiv({ cls: "mind-trace-history-discoveries" });
    const label = wrap.createDiv({ cls: "mind-trace-history-discovery-label" });
    label.createSpan({ text: "今日回望" });
    label.createEl("small", { text: "从日期、经历和写下的感受里回望" });
    const grid = wrap.createDiv({ cls: "mind-trace-history-discovery-grid" });
    for (const discovery of discoveries) {
      const item = grid.createEl("article", { cls: "mt-rediscovery" });
      const card = item.createEl("button", {
        cls: `mind-trace-history-discovery-card is-${discovery.kind}`,
        attr: { type: "button", "aria-label": `打开 ${discovery.entry.date} ${discovery.entry.time} 的日记《${discovery.entry.journalTitle}》` }
      });
      const cardHeading = card.createDiv({ cls: "mind-trace-history-discovery-card-heading" });
      cardHeading.createSpan({ text: discovery.label });
      cardHeading.createEl("time", { text: discovery.entry.date.replaceAll("-", "."), attr: { datetime: discovery.entry.date } });
      card.createDiv({ cls: "mind-trace-history-discovery-reason", text: discovery.reason });
      const title = discovery.entry.journalTitle?.trim();
      if (title && !/^(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日\s*(?:随手记|随记|日记)$/.test(title)
        && !discovery.excerpt?.startsWith(title)) card.createEl("strong", { cls: "mt-history-title", text: title });
      card.createEl("p", { text: historyExcerpt(discovery.excerpt ?? discovery.entry.diary, [], 88) });
      card.addEventListener("click", () => discovery.original ? void openSeeingSource(this.plugin, discovery.original)
        : void this.openJournalFile(discovery.entry.filePath, discovery.entry.sessionIndex));
      readingOptions(item, this.plugin, discovery.refs, { onlyFirst: true, onDone: () => item.remove() });
    }
  }
  renderHistoryControls(section, snapshot) {
    const controls = section.createDiv({ cls: "mind-trace-history-controls" });
    const searchRow = controls.createDiv({ cls: "mind-trace-history-search-row" });
    const searchWrap = searchRow.createDiv({ cls: "mind-trace-history-search" });
    (0, obsidian.setIcon)(searchWrap.createSpan({ cls: "mind-trace-history-search-icon", attr: { "aria-hidden": "true" } }), "search");
    const search = searchWrap.createEl("input", {
      cls: "mind-trace-history-search-input",
      attr: {
        type: "search",
        placeholder: "搜索…（空格 and，or，-排除，\"短语\"）",
        "aria-label": "搜索历史记录"
      }
    });
    search.value = this.historyQuery.text;
    search.addEventListener("input", () => {
      const wasEmpty = !historyQueryTextIsActive(this.historyQuery.text);
      this.historyQuery.text = search.value;
      const isEmpty = !historyQueryTextIsActive(this.historyQuery.text);
      if (wasEmpty && !isEmpty) {
        this.historyQuery.sort = "relevance";
      } else if (isEmpty) {
        this.historyQuery.sort = "latest";
      }
      this.historyVisibleCount = 30;
      if (this.historySearchTimer !== null) {
        this.ownerWindow.clearTimeout(this.historySearchTimer);
      }
      this.historySearchTimer = this.ownerWindow.setTimeout(() => {
        this.historySearchTimer = null;
        this.renderHistoryContent(true, true);
      }, 200);
    });
    const sort = searchRow.createEl("select", { cls: "mind-trace-history-sort", attr: { "aria-label": "排序方式" } });
    sort.createEl("option", { text: "最新优先", value: "latest" });
    sort.createEl("option", { text: "相关度优先", value: "relevance" });
    sort.value = this.historyQuery.sort;
    sort.disabled = historySearchTokens(this.historyQuery.text).length === 0;
    sort.addEventListener("change", () => {
      this.historyQuery.sort = sort.value === "relevance" ? "relevance" : "latest";
      this.historyVisibleCount = 30;
      this.renderHistoryContent();
    });
    const filters = controls.createEl("details", { cls: "mind-trace-history-filters" });
    const filterSummary = filters.createEl("summary");
    filterSummary.createSpan({ text: "筛选历史" });
    const activeCount = this.historyFilterCount();
    if (activeCount > 0) {
      filterSummary.createSpan({ cls: "mind-trace-history-filter-count", text: String(activeCount) });
      filters.open = true;
    }
    const filterBody = filters.createDiv({ cls: "mind-trace-history-filter-body" });
    this.renderHistoryDateFilter(filterBody);
    this.renderHistoryValueFilter(filterBody, "主题", snapshot.themes ?? new Set(snapshot.entries.flatMap(entry => entry.themes ?? [])), this.historyQuery.themes);
    this.renderHistoryValueFilter(filterBody, "切片类别", snapshot.facets ?? new Set(snapshot.entries.flatMap(entry => entry.facets ?? [])), this.historyQuery.facets);
    this.renderHistoryRatingFilters(filterBody);
    this.renderHistoryActiveFilters(controls);
  }
  renderHistoryDateFilter(container) {
    const group = container.createDiv({ cls: "mind-trace-history-filter-group" });
    group.createEl("label", { text: "日期" });
    const select = group.createEl("select", { attr: { "aria-label": "日期范围" } });
    for (const [value, label] of [["all", "全部时间"], ["7", "最近 7 天"], ["30", "最近 30 天"], ["90", "最近 90 天"], ["year", "本年"], ["custom", "自定义"]]) {
      select.createEl("option", { value, text: label });
    }
    select.value = this.historyQuery.datePreset;
    select.addEventListener("change", () => {
      this.historyQuery.datePreset = select.value;
      this.historyVisibleCount = 30;
      this.renderHistoryContent();
    });
    if (this.historyQuery.datePreset === "custom") {
      const dates = group.createDiv({ cls: "mind-trace-history-date-range" });
      for (const [key, label] of [["dateStart", "开始日期"], ["dateEnd", "结束日期"]]) {
        const input = dates.createEl("input", { attr: { type: "date", "aria-label": label, max: localDateString(new Date()) } });
        input.value = this.historyQuery[key];
        input.addEventListener("change", () => {
          this.historyQuery[key] = input.value;
          if (this.historyQuery.dateStart.length > 0 && this.historyQuery.dateEnd.length > 0 && this.historyQuery.dateStart > this.historyQuery.dateEnd) {
            if (key === "dateStart") {
              this.historyQuery.dateEnd = input.value;
            } else {
              this.historyQuery.dateStart = input.value;
            }
          }
          this.historyVisibleCount = 30;
          this.renderHistoryContent();
        });
      }
    }
  }
  renderHistoryValueFilter(container, label, values, selected) {
    const group = container.createDiv({ cls: "mind-trace-history-filter-group" });
    group.createEl("label", { text: label });
    const select = group.createEl("select", { attr: { "aria-label": `添加${label}筛选` } });
    select.createEl("option", { value: "", text: `添加${label}…` });
    for (const value of values ?? []) {
      if (!selected.has(value)) {
        select.createEl("option", { value, text: value });
      }
    }
    select.addEventListener("change", () => {
      if (select.value.length > 0) {
        selected.add(select.value);
        this.historyVisibleCount = 30;
        this.renderHistoryContent();
      }
    });
    if (selected.size > 0) {
      const selectedValues = group.createDiv({ cls: "mind-trace-history-selected-values" });
      for (const value of selected) {
        const chip = selectedValues.createEl("button", { text: value, attr: { type: "button", "aria-label": `移除${label}筛选 ${value}` } });
        (0, obsidian.setIcon)(chip.createSpan({ cls: "mind-trace-chip-remove-icon", attr: { "aria-hidden": "true" } }), "x");
        chip.addEventListener("click", () => {
          selected.delete(value);
          this.historyVisibleCount = 30;
          this.renderHistoryContent();
        });
      }
    }
  }
  renderHistoryRatingFilters(container) {
    const group = container.createDiv({ cls: "mind-trace-history-filter-group mind-trace-history-rating-filters" });
    group.createEl("label", { text: "状态范围" });
    for (const [key, label] of [["mood", "心情"], ["energy", "精力"], ["stress", "压力"]]) {
      const row = group.createDiv({ cls: `mind-trace-history-rating-range is-${key}` });
      row.createSpan({ text: label });
      for (const bound of ["min", "max"]) {
        const select = row.createEl("select", { attr: { "aria-label": `${label}${bound === "min" ? "最低" : "最高"}` } });
        for (let score = 1; score <= 5; score += 1) {
          select.createEl("option", { value: String(score), text: String(score) });
        }
        select.value = String(this.historyQuery.ratings[key][bound]);
        select.addEventListener("change", () => {
          const value = Number(select.value);
          this.historyQuery.ratings[key][bound] = value;
          if (bound === "min" && value > this.historyQuery.ratings[key].max) {
            this.historyQuery.ratings[key].max = value;
          }
          if (bound === "max" && value < this.historyQuery.ratings[key].min) {
            this.historyQuery.ratings[key].min = value;
          }
          this.historyVisibleCount = 30;
          this.renderHistoryContent();
        });
        if (bound === "min") {
          row.createSpan({ cls: "mind-trace-history-rating-separator", text: "—" });
        }
      }
    }
  }
  historyFilterCount() {
    let count = this.historyQuery.datePreset === "all" ? 0 : 1;
    count += this.historyQuery.themes.size + this.historyQuery.facets.size;
    count += ["mood", "energy", "stress"].filter((key) => this.historyQuery.ratings[key].min !== 1 || this.historyQuery.ratings[key].max !== 5).length;
    return count;
  }
  renderHistoryActiveFilters(container) {
    if (!historyQueryIsActive(this.historyQuery)) {
      return;
    }
    const row = container.createDiv({ cls: "mind-trace-history-active-filters" });
    const chips = row.createDiv({ cls: "mind-trace-history-active-filter-chips" });
    const addChip = (label, onRemove) => {
      const chip = chips.createEl("button", { cls: "mind-trace-history-active-filter-chip", text: label, attr: { type: "button", "aria-label": `移除筛选 ${label}` } });
      (0, obsidian.setIcon)(chip.createSpan({ cls: "mind-trace-chip-remove-icon", attr: { "aria-hidden": "true" } }), "x");
      chip.addEventListener("click", () => {
        onRemove();
        this.historyVisibleCount = 30;
        this.renderHistoryContent();
      });
    };
    if (historyQueryTextIsActive(this.historyQuery.text)) {
      addChip(`关键词：${this.historyQuery.text.trim()}`, () => {
        this.historyQuery.text = "";
        this.historyQuery.sort = "latest";
      });
    }
    if (this.historyQuery.datePreset !== "all") {
      const dateLabels = { "7": "最近 7 天", "30": "最近 30 天", "90": "最近 90 天", year: "本年", custom: "自定义日期" };
      addChip(dateLabels[this.historyQuery.datePreset] ?? "日期", () => {
        this.historyQuery.datePreset = "all";
        this.historyQuery.dateStart = "";
        this.historyQuery.dateEnd = "";
      });
    }
    for (const theme of this.historyQuery.themes) {
      addChip(`主题：${theme}`, () => this.historyQuery.themes.delete(theme));
    }
    for (const facet of this.historyQuery.facets) {
      addChip(`切片：${facet}`, () => this.historyQuery.facets.delete(facet));
    }
    for (const [key, label] of [["mood", "心情"], ["energy", "精力"], ["stress", "压力"]]) {
      const range = this.historyQuery.ratings[key];
      if (range.min !== 1 || range.max !== 5) {
        addChip(`${label} ${range.min}–${range.max}`, () => {
          range.min = 1;
          range.max = 5;
        });
      }
    }
    const clear = row.createEl("button", { text: "全部清除", attr: { type: "button" } });
    clear.addEventListener("click", () => {
      this.historyQuery = createHistoryQuery();
      this.historyVisibleCount = 30;
      this.renderHistoryContent(true, true);
    });
  }
  renderHistoryResults(section, snapshot) {
    const results = queryHistorySessions(snapshot.entries, this.historyQuery);
    const hint = inspectionHint(this.app, snapshot);
    if (!results.length) {
      const line = emptyResult(section, "没有找到匹配的日记。试试换个关键词，或减少筛选条件。");
      if (hint) inspectionLink(line, this.plugin, hint + " · 去核对");
      return;
    }
    const head = section.createDiv({ cls: "mind-trace-history-results-heading", attr: { "aria-live": "polite" } });
    head.createSpan({ text: `${new Set(results.map((result) => result.entry.date)).size} 天日记` });
    inspectionLink(head, this.plugin, hint ? hint + " · 去核对" : "检查记录完整性");
    const list = section.createDiv({ cls: "mind-trace-history-results" });
    for (const result of results.slice(0, this.historyVisibleCount)) {
      this.renderHistoryResult(list, result);
    }
    if (results.length > this.historyVisibleCount) {
      const more = section.createEl("button", { cls: "mind-trace-history-load-more", text: `再显示 ${Math.min(30, results.length - this.historyVisibleCount)} 条`, attr: { type: "button" } });
      more.addEventListener("click", () => {
        this.historyVisibleCount += 30;
        this.renderHistoryContent();
      });
    }
  }
  renderHistoryResult(container, result) {
    const { entry } = result;
    const card = container.createEl("article", { cls: "mind-trace-history-result" });
    const open = card.createEl("button", {
      cls: "mind-trace-history-result-open",
      attr: { type: "button", "aria-label": `打开 ${entry.date} ${entry.time} 的日记《${entry.journalTitle}》` }
    });
   const top = open.createDiv({ cls: "mind-trace-history-result-top" });
    (0, obsidian.setIcon)(top.createSpan({ cls: "mind-trace-history-result-icon", attr: { "aria-hidden": "true" } }), "search");
   const date = top.createDiv({ cls: "mind-trace-history-result-date" });
    date.createEl("time", { text: entry.date, attr: { datetime: entry.date } });
    date.createSpan({ text: `${weekdayText(entry.date)} · ${entry.time}` });
    const scores = top.createDiv({ cls: "mind-trace-home-scores" });
    for (const [key, label] of [["mood", "心"], ["energy", "精"], ["stress", "压"]]) {
      if (!Number.isFinite(entry[key])) continue;
      const score = scores.createSpan({ cls: `mind-trace-home-score mind-trace-home-score-${key}` });
      score.createSpan({ cls: "mind-trace-home-score-label", text: label });
      score.createSpan({ cls: "mind-trace-home-score-value", text: String(entry[key]) });
    }
    if (result.tokens.length) open.createSpan({ cls: "mind-trace-history-match-label", text: result.matchLabel });
    const title = open.createEl("strong", { cls: "mt-history-title" });
    this.appendHistoryHighlight(title, entry.journalTitle, result.tokens);
    const excerpt = open.createEl("p", { cls: "mind-trace-history-result-excerpt" });
    this.appendHistoryHighlight(excerpt, result.excerpt, result.tokens);
    (0, obsidian.setIcon)(open.createSpan({ cls: "mind-trace-history-result-arrow", attr: { "aria-hidden": "true" } }), "arrow-right");
    open.addEventListener("click", () => void this.openJournalFile(entry.filePath, entry.sessionIndex));
    if (entry.themes.length > 0) {
      const themes = card.createDiv({ cls: "mind-trace-history-result-themes", attr: { "aria-label": "记录主题" } });
      for (const theme of entry.themes.slice(0, 5)) {
        const chip = themes.createEl("button", { cls: "mind-trace-home-chip", text: theme, attr: { type: "button", "aria-label": `查看主题“${theme}”的历史` } });
        chip.addEventListener("click", () => this.selectHistoryTheme(theme));
      }
    }
  }
  appendHistoryHighlight(container, text, tokens) {
    if (tokens.length === 0 || text.length === 0) {
      container.appendText(text);
      return;
    }
    const normalized = normalizeHistoryText(text);
    const ranges = [];
    for (const token of tokens) {
      let offset = 0;
      while (offset < normalized.length) {
        const index = normalized.indexOf(token, offset);
        if (index === -1) {
          break;
        }
        ranges.push([index, index + token.length]);
        offset = index + Math.max(1, token.length);
      }
    }
    ranges.sort((left, right) => left[0] - right[0]);
    const merged = [];
    for (const range of ranges) {
      const previous = merged[merged.length - 1];
      if (previous !== void 0 && range[0] <= previous[1]) {
        previous[1] = Math.max(previous[1], range[1]);
      } else {
        merged.push([...range]);
      }
    }
    let cursor = 0;
    for (const [start, end] of merged) {
      container.appendText(text.slice(cursor, start));
      container.createEl("mark", { text: text.slice(start, end) });
      cursor = end;
    }
    container.appendText(text.slice(cursor));
  }
  selectHistoryTheme(theme) {
    this.historyQuery.themes.add(theme);
    this.historyVisibleCount = 30;
    this.renderHistoryContent();
    this.ownerWindow.requestAnimationFrame(() => {
      const reducedMotion = this.ownerWindow.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const section = this.historySectionEl;
      const input = section?.querySelector(".mind-trace-history-search-input");
      if (input instanceof this.ownerWindow.HTMLInputElement) {
        input.focus({ preventScroll: true });
      }
      section?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    });
  }
  async renderHomeList(container) {
    // Share the search build, including when the calendar is expanded before it finishes.
    const snapshot = this.historySnapshot ?? await this.plugin.historyIndex.load().catch(() => null);
    if (!container.isConnected || !this.plugin.isPrivacyUnlocked()) return;
    const titles = new Map<string, string>();
    for (const item of snapshot?.entries ?? []) titles.set(item.filePath, item.journalTitle);
    const section = container.createDiv({ cls: "mind-trace-home-section" });
    const title = section.createDiv({
      cls: "mind-trace-home-section-title",
      attr: { role: "heading", "aria-level": "2" }
    });
    title.addClass("mind-trace-home-heading-with-icon");
    (0, obsidian.setIcon)(title.createSpan({ cls: "mind-trace-home-heading-icon", attr: { "aria-hidden": "true" } }), "book-open");
    title.createSpan({ text: "日记" });
    const entries = [...collectMetrics(this.app).entries].reverse();
    if (entries.length === 0) {
      emptyResult(section, "还没有可以按月份浏览的日记。");
      return;
    }
    let monthKey = "";
    let rows = null;
    for (const entry of entries) {
      const entryMonth = entry.date.slice(0, 7);
      if (entryMonth !== monthKey) {
        monthKey = entryMonth;
        const group = section.createDiv({ cls: "mind-trace-home-month" });
        group.createDiv({
          cls: "mind-trace-home-month-label",
          text: monthLabelText(entry.date),
          attr: { role: "heading", "aria-level": "3" }
        });
        rows = group.createDiv({ cls: "mind-trace-home-rows" });
      }
      this.renderHomeRow(rows, entry, titles.get(entry.filePath));
    }
  }
  renderHomeRow(rows, entry, journalTitle?: string) {
    const row = rows.createEl("button", {
      cls: "mind-trace-home-row",
      attr: {
        type: "button",
        "aria-label": `打开 ${entry.date} 的日记` + (journalTitle ? `《${journalTitle}》` : "")
      }
    });
    const rail = row.createSpan({
      cls: "mind-trace-home-rail",
      attr: { "aria-hidden": "true" }
    });
    const heatLevel = entry.mood == null ? "none" : Math.max(1, Math.min(4, Math.round(entry.mood) - 1));
    rail.createSpan({
      cls: `mind-trace-home-dot mind-trace-heat-${heatLevel}`
    });
    const main = row.createSpan({ cls: "mind-trace-home-row-main" });
    const date = main.createSpan({ cls: "mind-trace-home-date" });
    date.createSpan({ cls: "mind-trace-home-date-day", text: entry.date.slice(5) });
    date.createSpan({ cls: "mind-trace-home-date-week", text: weekdayText(entry.date) });
    const scores = main.createSpan({ cls: "mind-trace-home-scores" });
    for (const [key, label] of [["mood", "心"], ["energy", "精"], ["stress", "压"]]) {
      if (!Number.isFinite(entry[key])) continue;
      const score = scores.createSpan({
        cls: `mind-trace-home-score mind-trace-home-score-${key}`
      });
      score.createSpan({ cls: "mind-trace-home-score-label", text: label });
      score.createSpan({ cls: "mind-trace-home-score-value", text: entry[key].toFixed(1) });
    }
    const summary = main.createSpan({ cls: "mt-archive-summary" });
    if (journalTitle) summary.createEl("strong", { cls: "mt-history-title", text: journalTitle });
    const themes = summary.createSpan({ cls: "mind-trace-home-themes" });
    const visibleThemeLimit = 5;
    for (const theme of entry.themes.slice(0, visibleThemeLimit)) {
      themes.createSpan({ cls: "mind-trace-home-chip", text: theme });
    }
    if (entry.themes.length > visibleThemeLimit) {
      themes.createSpan({
        cls: "mind-trace-home-chip is-more",
        text: `+${entry.themes.length - visibleThemeLimit} 个`,
        attr: {
          title: entry.themes.join("、"),
          "aria-label": `还有 ${entry.themes.length - visibleThemeLimit} 个主题：${entry.themes.slice(visibleThemeLimit).join("、")}`
        }
      });
    }
    (0, obsidian.setIcon)(main.createSpan({ cls: "mind-trace-home-row-arrow", attr: { "aria-hidden": "true" } }), "arrow-right");
    const open = () => {
      void this.openJournalFile(entry.filePath);
    };
    row.addEventListener("click", open);
  }
  collectObservationReports(cutoff = localDateString(new Date())) {
    return collectSeeingReports(this.app, cutoff);
  }
  async loadObservationReports() {
    if (this.observationLoading || this.observationReports !== null) {
      return;
    }
    const token = ++this.observationLoadToken;
    this.observationLoading = true;
    this.observationError = "";
    if (this.mode !== "home") this.render(true);
    try {
      const current = () => token === this.observationLoadToken && this.plugin.isPrivacyUnlocked() && this.leaf.view === this;
      const data = await loadSeeingContext(this.plugin, current);
      if (!data || !current()) return;
      const { reports, observations, reading, memory, today } = data;
      this.observationReports = reports;
      this.observationFiles = observations;
      this.seeing.warning = data.warning;
      this.seeing.unavailable = data.unavailable;
      this.seeing.reportsAvailable = data.reportsAvailable;
      this.seeing.hasRecent = data.hasRecent;
      if (data.historyAvailable && this.observationSelectedPath && !observations.some(item => item.file.path === this.observationSelectedPath)) {
        this.observationSelectedPath = "";
      }
      this.seeing.comparisons = reading?.comparisons ?? [];
      this.seeing.clues = reading?.clues ?? [];
      this.seeing.understandings = reading?.understandings ?? [];
      this.seeing.reflections = reading?.reflections ?? [];
      this.homeFeelings = memory.status === "fulfilled" && data.historyAvailable
        ? marksIn(eligibleEntries(memory.value.snapshot, this.plugin, memory.value.items, observations),
          { start: localDateString(addLocalDays(new Date(), -6)), end: today }) : [];
      this.seeing.followups = reading?.followups ?? new Map();
    } catch (error) {
      if (token !== this.observationLoadToken) return;
      this.observationReports = [];
      this.observationError = errorMessage(error);
    } finally {
      if (token === this.observationLoadToken) this.observationLoading = false;
      if (token === this.observationLoadToken && (this.mode === "home" || this.mode === "observation") && this.leaf.view === this) {
        this.render(true);
      }
    }
  }
  renderObservationStatus(container) {
    if (!this.observationGenerating) readingStatus(container, "正在核对日记和回顾…");
  }
  currentObservationSnapshot() {
    const selected = this.observationFiles.find((item) => item.file.path === this.observationSelectedPath && item.snapshot !== null)?.snapshot;
    if (selected !== void 0) return selected;
    const latest = this.observationFiles.find((item) => item.snapshot !== null)?.snapshot;
    if (latest !== void 0) return latest;
    return emptySelfObservation();
  }
  renderObservation(container) {
    this.seeing.render(this, container);
    const sketch = container.querySelector(".mt-seeing-landscape");
    if (sketch) this.mountPageLandscape(sketch);
  }
  mountPageLandscape(sketch: HTMLElement) {
    if (this.folioArt) this.removeChild(this.folioArt);
    const now = new Date();
    const today = localDateString(now);
    const days = new Set(collectMetrics(this.app).entries.filter(entry => entry.date <= today).map(entry => entry.date));
    this.folioArt = this.addChild(new PageLandscape(this.app, sketch, now, days.size));
  }
  renderViewpointChanges(reader, changes) {
    reader.createEl("h2", { text: "同一话题，前后怎么说" });
    reader.createEl("p", { cls: "mind-trace-seeing-lead", text: "从原始回答中找出谈到同一件事的两段话。想法有没有变，由你判断。" });
    for (const change of changes) {
      const card = reader.createEl("section", { cls: "mt-viewpoint-pair" });
      const top = card.createDiv({ cls: "mind-trace-seeing-kicker" });
      top.createEl("strong", { text: change.subject });
      top.createSpan({ text: change.kindLabel + " · 相隔 " + change.spanDays + " 天" });
      const quotes = (host, signals) => {
        const list = host.createEl("ol", { cls: "mind-trace-seeing-pair" });
        for (const signal of signals) {
          const row = list.createEl("li");
          const date = row.createEl("button", { cls: "mind-trace-seeing-action mind-trace-seeing-date", attr: { type: "button", "aria-label": "回到 " + signal.date + " 的记录" } });
          date.createSpan({ text: signal.date });
          obsidian.setIcon(date.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
          date.addEventListener("click", () => void openSeeingSource(this.plugin, signal.source ?? signal));
          row.createEl("p", { text: "“" + signal.evidence + "”" });
        }
      };
      quotes(card, [change.before, change.now]);
      if (change.middle.length) {
        const middle = card.createEl("details");
        middle.createEl("summary", { text: "中间的 " + change.middle.length + " 次表达" });
        quotes(middle, change.middle);
      }
      const feedback = card.createDiv({ cls: "mind-trace-observation-feedback-row" });
      feedback.createSpan({ cls: "mind-trace-observation-feedback-prompt", text: "你觉得想法变了吗？" });
      this.renderCalibrationFeedback(feedback, change);
      this.seeing.comparisonAction(this, feedback, change.clue);
    }
  }
  renderCalibrationFeedback(host, change) {
    const existing = this.plugin.userCalibratedMemory.find((item) => item.id === change.id) ?? null;
    if (existing !== null) {
      const labels = { confirmed: "有变化", partial: "有一点", rejected: "没变化", uncertain: "还说不清" };
      host.createSpan({ cls: "mind-trace-viewpoint-change-state", text: labels[existing.feedback] ?? "已校准" });
      if (existing.feedback === "confirmed" && existing.experiment.length > 0) {
        host.createSpan({ cls: "mind-trace-observation-muted", text: "小实验：" + existing.experiment });
      }
      return;
    }
    const choices = host.createDiv({ cls: "mind-trace-observation-feedback-choices", attr: { role: "group", "aria-label": "看法的变化" } });
    for (const [value, label] of [["confirmed", "有变化"], ["partial", "有一点"], ["rejected", "没变化"], ["uncertain", "还说不清"]]) {
      const button = choices.createEl("button", { text: label, attr: { type: "button" } });
      button.addEventListener("click", () => {
        if (value === "confirmed") {
          this.pendingCalibration = change;
        } else {
          this.plugin.recordCalibration(change, value);
        }
        this.render(true);
      });
    }
    if (this.pendingCalibration?.id === change.id) {
      const experimentHost = host.createDiv({ cls: "mind-trace-viewpoint-change-experiment" });
      experimentHost.createSpan({ text: "想试一个小实验吗？（可留空）" });
      const input = experimentHost.createEl("input", { attr: { type: "text", placeholder: "例如：下次开始前先写清楚什么时候停", "aria-label": "小实验" } });
      const save = experimentHost.createEl("button", { cls: "mod-cta", text: "保存", attr: { type: "button" } });
      save.addEventListener("click", () => {
        this.plugin.recordCalibration(change, "confirmed", input.value.trim());
        this.pendingCalibration = null;
        this.render(true);
      });
      const skip = experimentHost.createEl("button", { text: "不写小实验", attr: { type: "button" } });
      skip.addEventListener("click", () => {
        this.plugin.recordCalibration(change, "confirmed", "");
        this.pendingCalibration = null;
        this.render(true);
      });
    }
  }
  regenerateObservation(overwrite = false, selectedInquiry = null, continued = null, additional = []) {
    if (this.observationGenerating) return;
    if (!this.plugin.isProviderConfigured()) {
      this.plugin.openSettings();
      return;
    }
    if (!selectedInquiry) {
      const snapshot = continued ?? this.currentObservationSnapshot();
      const previous = overwrite && snapshot.inquiry ? { ...snapshot.inquiry, origin: undefined } : null;
      const earliest = localDateString(addLocalDays(new Date(), -89));
      const prior = snapshot.maturity?.stage === "personal" ? (snapshot.evidence ?? []).filter(e => e.date >= earliest && e.fingerprint)
        .map(e => ({ date: e.date, eventId: e.sourceId, filePath: e.filePath, fingerprint: e.fingerprint })) : [];
      const selectedEvents = [...new Map([...prior, ...additional].map(item => [item.eventId, item])).values()];
      new InquiryQuestionModal(this.app, previous, inquiry => this.regenerateObservation(overwrite, inquiry, snapshot),
        this.plugin, "", "question", false, { noReports: !this.observationReports?.length, selectedEvents }).open();
      return;
    }
    const finishWithoutResult = () => {
      this.seeing.finishSubmission();
      this.observationGenerating = false;
      if (this.mode === "observation" && this.leaf.view === this) this.render(true);
    };
    openMindTraceOperation(this.app, this.plugin, {
      generationTarget: () => this.contentEl.querySelector(".mind-trace-observation-page > .mt-task-slot"),
      eyebrow: "心迹 · 照见",
      title: overwrite ? "用最新记录再看？" : "开始回看？",
      runningHeading: "正在回看这段经历",
      runningDetail: "核对所选记录后，会保存为一份新的照见。",
      errorTitle: "这次回看没有完成",
      description: "核对已选记录并保存为一份新的照见。之前的记录仍可查看。",
      confirm: false,
      confirmLabel: "开始回看",
      run: async (_update, { signal }) => {
        // The task owns generation progress. Keep loaded pages readable
        // while it runs and leave local read errors with their own retry.
        this.observationGenerating = true;
        this.mode = "observation";
        this.render(true);
        const previous = continued ?? this.currentObservationSnapshot();
        const reports = await this.collectObservationReports(selectedInquiry.origin?.periodEnd);
        return this.plugin.generateSelfObservation(reports, signal, selectedInquiry, previous.inquiry?.id === selectedInquiry.id ? previous : null);
      },
      onSuccess: (snapshot) => {
        this.observationLoadToken++;
        this.observationGenerating = false;
        this.observationLoading = false;
        this.observationReports = null;
        this.observationSelectedPath = snapshot.filePath ?? "";
        this.seeing.generated(snapshot);
        this.observationFiles = [];
        if (this.mode === "observation" || this.mode === "home") void this.loadObservationReports();
        return snapshot;
      },
      onError: finishWithoutResult,
      onCancel: finishWithoutResult,
      successLabel: "阅读照见",
      onViewResult: snapshot => this.plugin.openSeeing(snapshot.filePath ?? ""),
      successTitle: "照见已经生成",
      successDetail: "你可以逐条确认、修正或否认这些线索。",
      backgroundSuccess: "照见已经生成"
    });
  }

  renderObservationDashboardCard(container) {
    const card = container.createEl("section", { cls: "mind-trace-home-section mind-trace-observation-dashboard-card", attr: { "aria-labelledby": "mind-trace-observation-dashboard-title" } });
    this.observationDashboardCardEl = card;
    card.classList.remove("is-copy-roomy", "is-copy-compact");
    const header = card.createDiv({ cls: "mind-trace-observation-dashboard-head" });
    const title = header.createDiv({ cls: "mind-trace-home-section-title mind-trace-home-heading-with-icon", attr: { id: "mind-trace-observation-dashboard-title", role: "heading", "aria-level": "2" } });
    (0, obsidian.setIcon)(title.createSpan({ cls: "mind-trace-home-heading-icon", attr: { "aria-hidden": "true" } }), "sunrise");
    title.createSpan({ text: "照见" });
    const body = card.createDiv({ cls: "mind-trace-observation-dashboard-body" });
    const clue = this.seeing.clues[this.homeClueIndex % this.seeing.clues.length];
    const groups = groupSeeingHistory(this.observationFiles).filter(g => !g.unreadable && g.status === "open");
    const group = groups.find(g => this.seeing.followup(g, this.plugin)) ?? groups[0];
    const related = group && this.seeing.followup(group, this.plugin);
    if (this.observationReports === null || this.observationLoading) {
      readingStatus(body, "正在翻阅最近的记录…", true);
      return card;
    }
    if (!clue && !group && (this.observationError || this.seeing.warning)) {
      readingProblem(body, { title: this.observationError ? "暂时无法读取照见" : this.seeing.warningTitle, inline: true, error: this.observationError || this.seeing.warning,
        retry: () => {
          if (!this.plugin.isPrivacyUnlocked()) return;
          this.observationReports = null;
          const loading = this.loadObservationReports();
          container.empty();
          this.renderObservationDashboardCard(container);
          return loading;
        }
      });
      return card;
    }
    if (this.seeing.clues.length > 1) {
      homeAction(header, "换一条", "refresh-cw", () => {
        this.homeClueIndex = (this.homeClueIndex + 1) % this.seeing.clues.length;
        container.empty();
        this.renderObservationDashboardCard(container);
        container.querySelector(".mt-home-link")?.focus({ preventScroll: true });
      });
    } else header.createSpan({ cls: "mind-trace-observation-dashboard-eyebrow", text: clue ? "从日记里发现" : related ? "这个问题有新记录" : group ? "上次留下的问题" : "留一点时间给自己" });
    if (clue) readingOptions(header, this.plugin, clue.sources, { id: clue.id });
    const oldQuestion = clue?.connection === "question";
    const introduction = oldQuestion ? body.createDiv({ cls: "mt-home-question" }) : body;
    introduction.createDiv({ cls: "mind-trace-observation-dashboard-summary", text: oldQuestion ? clue.question : clue?.title ?? group?.label ?? "最近有什么事，让你改变了想法？" });
    if (clue) {
      if (oldQuestion) homeAction(introduction, clue.sources[0].date.replaceAll("-", ".") + " 写下的疑问", "arrow-up-right",
        () => void openSeeingSource(this.plugin, clue.sources[0]));
      const clues = body.createDiv({ cls: "mind-trace-observation-dashboard-clues", attr: { "aria-label": "前后的记录" } });
      const sample = oldQuestion ? clue.sources.slice(1) : clue.connection === "understanding"
        ? clue.sources.filter((_, i) => !i || clue.steps?.[i] === "后来的理解" || i === clue.sources.length - 1) : clue.sources;
      const showYears = sample.some(item => item.date.slice(0, 4) !== String(new Date().getFullYear()));
      // A reflection has at most four dates. Dropping a middle date can
      // hide the only change of perspective or the only contrary outcome.
      const preview = sample.length <= 3 || isReflection(clue.connection) ? sample : [sample[0], sample.at(-1)];
      for (const item of preview) {
        const row = clues.createEl("button", { cls: "mind-trace-observation-dashboard-clue", attr: { type: "button", "aria-label": "读 " + item.date + " 的日记" } });
        row.addEventListener("click", () => void openSeeingSource(this.plugin, item));
        row.createSpan({ cls: "mind-trace-observation-dashboard-clue-dimension", text: showYears ? item.date.replaceAll("-", ".") : item.date.slice(5).replace("-", "/") });
        row.createSpan({ cls: "mind-trace-observation-dashboard-clue-value", text: item.text });
      }
    } else if (group) {
      body.createDiv({ cls: "mind-trace-observation-dashboard-meta", text: group.latest.snapshot.inquiry?.understanding || group.latest.snapshot.analysis.summary });
    }
    const actions = body.createDiv({ cls: "mind-trace-observation-dashboard-actions" });
    const button = actions.createEl("button", { cls: "mind-trace-home-primary-action mt-home-link", text: clue ? "继续看看" : "打开照见", attr: { type: "button" } });
    obsidian.setIcon(button.createSpan({ cls: "mt-action-icon" }), "arrow-right");
    button.addEventListener("click", () => {
      this.seeing.clueId = clue?.id ?? "";
      this.openSeeing(clue ? "" : group?.latest.file.path ?? "");
    });
    return card;
  }
  renderPreferenceCard(container, generated) {
    const preference = typeof generated?.preference === "string" ? generated.preference.trim() : "";
    if (preference.length === 0) return;
    const remembered = this.plugin.preferences.some((item) => item.text === preference);
    const card = container.createEl("section", { cls: "mind-trace-preference-card" });
    const heading = card.createDiv({ cls: "mind-trace-card-heading" });
    heading.createDiv({ cls: "mind-trace-card-title", text: "想记住一个偏好？" });
    heading.createSpan({ text: "只在你自己确认后写入，用于追问与整理方式" });
    card.createDiv({ cls: "mind-trace-preference-quote", text: preference });
    if (remembered) {
      card.createSpan({ cls: "mind-trace-preference-state", text: "已记住" });
      return;
    }
    if (this.dismissedPreference === preference) {
      card.createSpan({ cls: "mind-trace-preference-state", text: "已忽略" });
      return;
    }
    const actions = card.createDiv({ cls: "mind-trace-actions" });
    const remember = actions.createEl("button", { cls: "mod-cta", text: "记住", attr: { type: "button" } });
    remember.addEventListener("click", () => {
      this.plugin.recordPreference(preference);
      this.render(true);
    });
    const ignore = actions.createEl("button", { text: "忽略", attr: { type: "button" } });
    ignore.addEventListener("click", () => {
      this.dismissedPreference = preference;
      this.render(true);
    });
  }
  renderReports(container) {
    const shell = container.createDiv({ cls: "mind-trace-page-shell mind-trace-reports-page" });
    const bar = shell.createDiv({ cls: "mt-reflect-bar" });
    const reportTabs = bar.createDiv({ cls: "mind-trace-report-tabs mt-reflect-tabs", attr: { role: "tablist", "aria-label": "回顾内容" } });
    const reportTabOptions = [["recent", "近七天"], ["weekly", "周记"], ["monthly", "月记"], ["yearly", "年度回顾"], ["highlights", "我的划线"]];
    const reportTabButtons = [];
    for (const [id, label] of reportTabOptions) {
      const active = this.reportTab === id;
      const tab = reportTabs.createEl("button", { cls: `mind-trace-report-tab mind-trace-tab${active ? " is-active" : ""}`, text: label, attr: { type: "button", role: "tab", id: `mind-trace-report-tab-${id}`, "aria-selected": String(active), "aria-controls": `mind-trace-report-panel-${id}`, tabindex: active ? "0" : "-1" } });
      reportTabButtons.push(tab);
      tab.addEventListener("click", () => {
        this.reportTab = id;
        this.render();
        findMindTraceScroller(this.contentEl).scrollTop = 0;
        this.contentEl.querySelector<HTMLElement>(`#mind-trace-report-tab-${id}`)?.focus({ preventScroll: true });
      });
      tab.addEventListener("keydown", (event) => {
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
          return;
        }
        event.preventDefault();
        const currentIndex = reportTabButtons.indexOf(tab);
        const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? reportTabButtons.length - 1 : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + reportTabButtons.length) % reportTabButtons.length;
        this.reportTab = reportTabOptions[nextIndex][0];
        this.render();
        findMindTraceScroller(this.contentEl).scrollTop = 0;
        this.ownerWindow.requestAnimationFrame(() => {
          const target = this.contentEl.querySelector(`#mind-trace-report-tab-${reportTabOptions[nextIndex][0]}`);
          if (target !== null && target.instanceOf(this.ownerWindow.HTMLElement)) target.focus();
        });
      });
    }
    const reportPanel = shell.createDiv({
      cls: "mind-trace-report-panel",
      attr: {
        role: "tabpanel",
        id: `mind-trace-report-panel-${this.reportTab}`,
        "aria-labelledby": `mind-trace-report-tab-${this.reportTab}`
      }
    });
    for (const [id] of reportTabOptions) {
      if (id === this.reportTab) continue;
      shell.createDiv({
        cls: "mind-trace-report-panel is-inactive",
        attr: {
          role: "tabpanel",
          id: `mind-trace-report-panel-${id}`,
          "aria-labelledby": `mind-trace-report-tab-${id}`,
          hidden: "true"
        }
      });
    }
    if (this.reportTab === "highlights") {
      void this.journalHighlights.mount(this, reportPanel);
      return;
    }
    const issues = this.reportTab === "monthly" ? collectMonthlyReportFiles(this.app) : this.reportTab === "weekly" ? collectWeeklyReportFiles(this.app) : [];
    this.nativeReview.mount(this, bar, reportPanel, issues);
    void this.plugin.reportDelivery?.check();
  }
  removeLifeMap() {
    if (this.lifeMap) this.removeChild(this.lifeMap);
    this.lifeMap = null;
    this.mapPanel = null;
  }
  renderLifeMap() {
    const panel = this.mapPanel;
    if (!panel || this.lifeMap || !this.plugin.isPrivacyUnlocked()) return;
    panel.empty();
    if (this.historyError) {
      readingProblem(panel, { title: "暂时无法读取日记", error: this.historyError, retry: () => {
        const pending = this.loadAndRenderHistory();
        this.renderLifeMap();
        return pending;
      } });
    } else if (!this.historySnapshot) {
      readingStatus(panel, "正在从日记里整理线索…");
    } else if (!this.historySnapshot.entries.length) {
      firstJournal(this, panel, this.historySnapshot, "从第一篇日记开始", "有了日记，就能沿着生活阶段，回看常出现的人、地点和主题。");
    } else {
      this.lifeMap = this.addChild(new LifeMap(panel, this, this.historySnapshot));
    }
  }
  renderTrajectory(container) {
    const shell = container.createDiv({ cls: "mind-trace-page-shell mind-trace-trajectory-page" });
    const primary = [["map", "人生地图"], ["events", "时间线"], ["journal", "查找"], ["stats", "统计"]];
    const extra = [["threads", "事情脉络", "git-branch"], ["memory", "共享记忆", "brain"], ["ask", "历史提问", "messages-square"], ["organize", "线索归并", "combine"]];
    const current = this.trajectoryView;
    const secondary = extra.find(([id]) => id === current);
    if (secondary) primary.push(secondary);
    if (current === "map") shell.addClass("has-life-map");

    const nav = shell.createDiv({ cls: "mt-trajectory-nav" });
    const tabs = nav.createDiv({ cls: "mind-trace-trajectory-tabs", attr: { role: "tablist", "aria-label": "轨迹视图" } });
    const activate = (nextView: string) => {
      if (this.trajectoryView === nextView || !this.plugin.isPrivacyUnlocked() || !shell.isConnected) return;
      this.trajectoryView = nextView;
      this.render();
      this.ownerWindow.requestAnimationFrame(() => {
        this.contentEl.querySelector<HTMLElement>(`#mind-trace-trajectory-tab-${nextView}`)?.focus({ preventScroll: true });
      });
    };
    for (const [index, [view, label]] of primary.entries()) {
      const active = current === view;
      const tab = tabs.createEl("button", {
        cls: `mind-trace-trajectory-tab${active ? " is-active" : ""}`,
        text: label,
        attr: { type: "button", role: "tab", id: `mind-trace-trajectory-tab-${view}`, "aria-selected": String(active), "aria-controls": `mind-trace-trajectory-panel-${view}`, tabindex: active ? "0" : "-1" }
      });
      tab.addEventListener("click", () => activate(view));
      tab.addEventListener("keydown", (event) => {
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const offset = event.key === "ArrowRight" ? 1 : -1;
        const next = event.key === "Home" ? 0 : event.key === "End" ? primary.length - 1 : (index + offset + primary.length) % primary.length;
        activate(primary[next][0]);
      });
    }
    const more = nav.createEl("button", {
      cls: "mt-trajectory-more",
      attr: { type: "button", "aria-label": "更多轨迹工具", "aria-haspopup": "menu", title: "事情脉络、共享记忆、历史提问、线索归并" }
    });
    obsidian.setIcon(more.createSpan({ cls: "mind-trace-trajectory-tab-icon", attr: { "aria-hidden": "true" } }), "ellipsis");
    more.addEventListener("click", () => {
      const menu = new obsidian.Menu();
      for (const [id, title, icon] of extra) {
        menu.addItem(item => item.setTitle(title).setIcon(icon).setChecked(id === current).onClick(() => activate(id)));
      }
      const rect = more.getBoundingClientRect();
      menu.showAtPosition({ x: rect.left, y: rect.bottom }, more.ownerDocument);
    });
    nav.createDiv({ cls: "mt-trajectory-tools" });
    for (const [view] of primary) {
      const active = current === view;
      const panel = shell.createDiv({
        cls: `mind-trace-trajectory-panel is-${view}${active ? " is-active" : ""}`,
        attr: { role: "tabpanel", id: `mind-trace-trajectory-panel-${view}`, "aria-labelledby": `mind-trace-trajectory-tab-${view}` }
      });
      panel.hidden = !active;
      if (!active) continue;
      if (view === "map") {
        this.mapPanel = panel;
        this.renderLifeMap();
      } else if (view === "events") {
        this.trajectoryEventPanelEl = panel;
        this.renderTrajectoryEvents(panel);
      } else if (view === "stats") {
        this.trajectoryEventPanelEl = panel;
        renderTrajectoryStats(this, panel);
      } else if (view === "journal") {
        this.renderTrajectoryJournalSearch(panel);
      } else {
        renderMemoryWorkspace(panel, this, view);
      }
    }
    if (this.historySnapshot === null) {
      void this.loadAndRenderHistory();
    }
  }
  renderTrajectoryJournalSearch(panel) {
    const { entries } = collectMetrics(this.app);
    // Let the full journal index distinguish a new vault from missing or
    // unreadable records, even while Obsidian's metadata cache is empty.
    if (!entries.length || this.historySnapshot?.entries.length === 0) {
      this.renderHistoryCenter(panel);
      return;
    }
    const browse = panel.createEl("details", { cls: "mt-trajectory-browse" });
    browse.createEl("summary", { text: "按日历和月份浏览" });
    browse.addEventListener("toggle", () => {
      if (!browse.open || !browse.isConnected || !this.plugin.isPrivacyUnlocked() || browse.childElementCount > 1) return;
      const calendarSection = browse.createEl("section", { cls: "mind-trace-home-section mind-trace-trajectory-calendar" });
      const calendarContainer = calendarSection.createDiv();
      const calendar = new DashboardComponent(
        this.app,
        calendarContainer,
        this.plugin.settings.dashboardRange,
        async (range) => {
          this.plugin.settings.dashboardRange = range;
          await this.plugin.saveSettings();
        },
        (filePath, dateString) => {
          if (filePath) void this.plugin.openJournalDate(dateString);
          else void this.startWizard(dateString);
        }
      );
      calendar.renderYearHeatmap(entries, calendarContainer);
      void this.renderHomeList(browse);
    });
    this.renderHistoryCenter(panel);
  }
  renderTrajectoryEvents(panel) {
    panel.empty();
    panel.toggleClass("is-entity-filtered", this.trajectoryQuery.entityKey.length > 0);
    const snapshot = this.historySnapshot;
    if (snapshot === null) {
      if (this.historyError.length > 0 && !this.historyLoading) {
        readingProblem(panel, { title: "暂时无法读取时间线", error: this.historyError, retry: () => {
          const pending = this.loadAndRenderHistory();
          this.renderTrajectoryEvents(panel);
          return pending;
        } });
        return;
      }
      readingStatus(panel, "正在按时间整理日记和事件…");
      return;
    }
    const events = Array.isArray(snapshot.eventRecords) ? snapshot.eventRecords : flattenHistoryEventRecords(snapshot.entries);
    const notes = timelineNotes(snapshot.entries);
    const records = canonicalMemoryRecords([...events, ...notes], this.plugin.longMemory);
    if (!records.length && !snapshot.entries.length) {
      firstJournal(this, panel, snapshot, "那些天，发生了什么？", "日记和事件会按时间排在这里。随手记下的一两句也能回看。");
      return;
    }
    const stats = trajectoryEventStats(snapshot.entries, events);
    const overview = panel.createEl("details", { cls: "mt-trajectory-summary" });
    overview.createEl("summary", { text: `全部记录 · ${stats.firstDate || "尚无日记"}${stats.lastDate && stats.lastDate !== stats.firstDate ? " — " + stats.lastDate : ""} · ${stats.days} 天记录 · ${timelineCount(records.length, notes.length)}` });
    const ruler = overview.createDiv({ cls: "mind-trace-trajectory-ruler", attr: { "aria-label": "轨迹概览" } });
    const rulerItems = [
      ["calendar-range", "记录跨度", stats.firstDate.length > 0 ? `${stats.firstDate} — ${stats.lastDate}` : "—"],
      ["calendar-days", "记录日", String(stats.days)],
      ["list-checks", "日记原文与事件", timelineCount(records.length, notes.length)],
      ["flame", "当前连续记录", `${stats.currentStreak} 天`],
      ["trophy", "最长连续记录", `${stats.longestStreak} 天`]
    ];
    for (const [icon, label, value] of rulerItems) {
      const item = ruler.createDiv({ cls: "mind-trace-trajectory-ruler-item" });
      const labelElement = item.createSpan({ cls: "mind-trace-trajectory-ruler-label" });
      (0, obsidian.setIcon)(labelElement.createSpan({ cls: "mind-trace-trajectory-ruler-icon", attr: { "aria-hidden": "true" } }), icon);
      labelElement.createSpan({ text: label });
      item.createEl("strong", { cls: "mind-trace-trajectory-ruler-value", text: value });
    }
    if (notes.length) overview.createEl("p", { cls: "mt-timeline-about", text: "未整理的日记按原文列出，人物和活动从本地文字中查找。原文不计入事件数。" });
    const hint = inspectionHint(this.app, snapshot);
    if (hint) inspectionLink(panel.createDiv({ cls: "mind-trace-trajectory-quiet-note" }), this.plugin, hint + " · 去核对");
    if (records.length === 0) {
      journalSearchLink(this, emptyResult(panel, "暂时没有可以排进时间线的记录。"));
      return;
    }
    const layout = panel.createDiv({ cls: "mind-trace-trajectory-layout" });
    const filtered = filterTrajectoryEventRecords(records, this.trajectoryQuery);
    const reset = () => {
      if (!panel.isConnected || !this.plugin.isPrivacyUnlocked()) return;
      this.trajectoryQuery = createTrajectoryQuery();
      this.trajectoryVisibleCount = 40;
      this.render(true);
    };
    this.renderTrajectoryFilters(layout, records, filtered.length ? reset : null);
    const results = layout.createDiv({ cls: "mind-trace-trajectory-results" });
    if (!filtered.length) {
      emptyResult(results, "没有符合当前筛选条件的记录。", { text: "清除筛选", icon: "filter-x", run: reset });
      return;
    }
    const resultHeading = results.createDiv({ cls: "mind-trace-trajectory-results-heading", attr: { "aria-live": "polite" } });
    (0, obsidian.setIcon)(resultHeading.createSpan({ cls: "mind-trace-trajectory-results-icon", attr: { "aria-hidden": "true" } }), "route");
    const resultContext = resultHeading.createSpan({ cls: "mind-trace-trajectory-results-context", text: "最近的记录" });
    if (this.trajectoryQuery.entityKey.length > 0) {
      const entity = trajectoryEntitySummaries(filtered).find((item) => item.key === this.trajectoryQuery.entityKey);
      if (entity !== void 0) {
        resultContext.textContent = `${entity.name} · ${entity.firstDate}${entity.firstDate === entity.lastDate ? "" : " — " + entity.lastDate}`;
      }
    }
    resultHeading.createEl("strong", { cls: "mind-trace-trajectory-results-count", text: timelineCount(filtered.length, filtered.filter(row => row.type === "journal").length) });
    // Jump within the current result set, keeping all existing filters.
    const counts = new Map<string, number>();
    const noteCounts = new Map<string, number>();
    for (const event of filtered) {
      counts.set(event.date, (counts.get(event.date) ?? 0) + 1);
      if (event.type === "journal") noteCounts.set(event.date, (noteCounts.get(event.date) ?? 0) + 1);
    }
    const dayCount = (date: string) => timelineCount(counts.get(date) ?? 0, noteCounts.get(date) ?? 0);
    const anchors = new Map<string, HTMLElement>();
    const latest = parseLocalDate(filtered[0].date);
    if (latest && counts.size > 1) {
      const days = Array.from({ length: 7 }, (_, i) => localDateString(addLocalDays(latest, i - 6)));
      const scale = Math.max(1, ...days.map(day => counts.get(day) ?? 0));
      const strip = results.createDiv({ cls: "mt-event-days", attr: { role: "group", "aria-label": "最近一次匹配及此前六天的记录，点按跳至当天" } });
      for (const date of days) {
        const n = counts.get(date) ?? 0;
        const label = `${date} · ${dayCount(date)}`;
        const button = strip.createEl("button", { attr: { type: "button", title: label, "aria-label": label } });
        button.disabled = n === 0;
        button.createSpan({ text: n ? String(n) : "—" });
        const bar = button.createDiv().createEl("i");
        bar.setCssProps({ "--mt-event-height": `${100 * n / scale}%` });
        button.createEl("time", { text: date.slice(5).replace("-", "."), attr: { datetime: date } });
        button.addEventListener("click", () => {
          if (!anchors.has(date)) {
            this.trajectoryVisibleCount = Math.max(this.trajectoryVisibleCount, filtered.findIndex(event => event.date === date) + 1);
            this.renderTrajectoryEvents(panel);
          }
          const target = anchors.get(date) ?? panel.querySelector(`[data-event-day="${date}"]`);
          if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: "start" }); }
        });
      }
    }
    const visible = filtered.slice(0, this.trajectoryVisibleCount);
    let monthKey = "";
    let dayKey = "";
    let month = null;
    let day = null;
    for (const record of visible) {
      const nextMonth = record.date.slice(0, 7);
      if (nextMonth !== monthKey) {
        monthKey = nextMonth;
        dayKey = "";
        month = results.createEl("section", { cls: "mind-trace-trajectory-month" });
        month.createDiv({ cls: "mind-trace-trajectory-month-label", text: monthLabelText(record.date), attr: { role: "heading", "aria-level": "3" } });
        month.createDiv({ cls: "mind-trace-trajectory-ribbon" });
      }
      if (record.date !== dayKey) {
        dayKey = record.date;
        day = month.createEl("section", { cls: "mind-trace-trajectory-day" });
        const date = day.createDiv({ cls: "mind-trace-trajectory-day-label", attr: { role: "heading", "aria-level": "4", tabindex: "-1", "data-event-day": record.date } });
        date.createEl("time", { text: String(Number(dayKey.slice(8))) + " 日", attr: { datetime: dayKey } });
        date.createSpan({ text: weekdayText(dayKey) + " · " + dayCount(dayKey) });
        anchors.set(dayKey, date);
      }
      this.renderTrajectoryEventCard(day, record, this.trajectoryQuery.entityKey);
    }
    if (filtered.length > this.trajectoryVisibleCount) {
      const more = results.createEl("button", { cls: "mind-trace-trajectory-more", text: `再显示 ${Math.min(40, filtered.length - this.trajectoryVisibleCount)} 条`, attr: { type: "button" } });
      more.addEventListener("click", () => { this.trajectoryVisibleCount += 40; this.render(true); });
    }
  }
  renderTrajectoryFilters(panel, records, reset: (() => void) | null) {
    const controls = panel.createDiv({ cls: "mind-trace-trajectory-controls" });
    const dateRow = controls.createDiv({ cls: "mind-trace-trajectory-filter-row is-date" });
    const dateLabel = dateRow.createSpan({ cls: "mind-trace-trajectory-filter-label" });
    (0, obsidian.setIcon)(dateLabel.createSpan({ cls: "mind-trace-trajectory-filter-icon", attr: { "aria-hidden": "true" } }), "clock");
    dateLabel.createSpan({ text: "时间" });
    for (const [value, label] of [["all", "全部"], ["30", "近30天"], ["90", "近90天"], ["year", "本年"], ["custom", "自定义"]]) {
      const chip = dateRow.createEl("button", { cls: `mind-trace-trajectory-chip${this.trajectoryQuery.datePreset === value ? " is-active" : ""}`, text: label, attr: { type: "button", "aria-pressed": String(this.trajectoryQuery.datePreset === value) } });
      chip.addEventListener("click", () => {
        this.trajectoryQuery.datePreset = value;
        if (value !== "custom") {
          this.trajectoryQuery.dateStart = "";
          this.trajectoryQuery.dateEnd = "";
        }
        this.trajectoryVisibleCount = 40;
        this.render(true);
      });
    }
    if (this.trajectoryQuery.datePreset === "custom") {
      const range = dateRow.createDiv({ cls: "mind-trace-trajectory-date-range" });
      for (const [key, label] of [["dateStart", "开始日期"], ["dateEnd", "结束日期"]]) {
        const input = range.createEl("input", { attr: { type: "date", max: localDateString(/* @__PURE__ */ new Date()), "aria-label": label } });
        input.value = this.trajectoryQuery[key];
        input.addEventListener("change", () => {
          const today = localDateString(/* @__PURE__ */ new Date());
          if (input.value.length > 0 && (parseLocalDate(input.value) === null || input.value > today)) {
            input.value = this.trajectoryQuery[key];
            showMindTraceFieldError(input, "日期必须有效且不能晚于今天");
            return;
          }
          this.trajectoryQuery[key] = input.value;
          if (this.trajectoryQuery.dateStart.length > 0 && this.trajectoryQuery.dateEnd.length > 0 && this.trajectoryQuery.dateStart > this.trajectoryQuery.dateEnd) {
            if (key === "dateStart") this.trajectoryQuery.dateEnd = input.value;
            else this.trajectoryQuery.dateStart = input.value;
          }
          this.trajectoryVisibleCount = 40;
          this.render(true);
        });
      }
    }
    const typeRow = controls.createDiv({ cls: "mind-trace-trajectory-filter-row is-type" });
    const typeLabel = typeRow.createSpan({ cls: "mind-trace-trajectory-filter-label" });
    (0, obsidian.setIcon)(typeLabel.createSpan({ cls: "mind-trace-trajectory-filter-icon", attr: { "aria-hidden": "true" } }), "list");
    typeLabel.createSpan({ text: "类型" });
    const types = [...new Set(records.map((record) => record.type).filter((type) => EVENT_TYPES.includes(type)))];
    const allTypeActive = this.trajectoryQuery.eventType === "all" && !this.trajectoryQuery.actionObstacle;
    const allType = typeRow.createEl("button", { cls: `mind-trace-trajectory-chip${allTypeActive ? " is-active" : ""}`, attr: { type: "button", "aria-pressed": String(allTypeActive) } });
    (0, obsidian.setIcon)(allType.createSpan({ cls: "mind-trace-trajectory-chip-icon", attr: { "aria-hidden": "true" } }), trajectoryEventIcon("all"));
    allType.createSpan({ text: "全部" });
    allType.addEventListener("click", () => { this.trajectoryQuery.eventType = "all"; this.trajectoryQuery.actionObstacle = false; this.trajectoryVisibleCount = 40; this.render(true); });
    const kinds = EVENT_TYPES.filter(item => types.includes(item));
    if (records.some(record => record.type === "journal")) kinds.unshift("journal");
    for (const type of kinds) {
      const active = this.trajectoryQuery.eventType === type;
      const chip = typeRow.createEl("button", { cls: `mind-trace-trajectory-chip is-event-${type}${active ? " is-active" : ""}`, attr: { type: "button", "aria-pressed": String(active) } });
      (0, obsidian.setIcon)(chip.createSpan({ cls: "mind-trace-trajectory-chip-icon", attr: { "aria-hidden": "true" } }), type === "journal" ? "notebook-pen" : trajectoryEventIcon(type));
      chip.createSpan({ text: type === "journal" ? "日记原文" : EVENT_TYPE_LABELS[type] });
      chip.addEventListener("click", () => { this.trajectoryQuery.eventType = type; this.trajectoryQuery.actionObstacle = false; this.trajectoryVisibleCount = 40; this.render(true); });
    }
    const quick = typeRow.createEl("button", { cls: `mind-trace-trajectory-chip is-action-obstacle${this.trajectoryQuery.actionObstacle ? " is-active" : ""}`, attr: { type: "button", "aria-pressed": String(this.trajectoryQuery.actionObstacle) } });
    (0, obsidian.setIcon)(quick.createSpan({ cls: "mind-trace-trajectory-chip-icon", attr: { "aria-hidden": "true" } }), "zap");
    quick.createSpan({ text: "行动与未决" });
    quick.addEventListener("click", () => { this.trajectoryQuery.actionObstacle = !this.trajectoryQuery.actionObstacle; this.trajectoryQuery.eventType = "all"; this.trajectoryVisibleCount = 40; this.render(true); });
    quick.hidden = types.length === 0 && !this.trajectoryQuery.actionObstacle;
    const inRange = filterTrajectoryEventRecords(records, { ...this.trajectoryQuery, entityKey: "" });
    const entities = trajectoryEntitySummaries(inRange).filter(entity => entity.count >= 2 || entity.key === this.trajectoryQuery.entityKey);
    const selected = entities.find(entity => entity.key === this.trajectoryQuery.entityKey);
    if (selected && entities.indexOf(selected) >= 16) {
      entities.splice(entities.indexOf(selected), 1);
      entities.unshift(selected);
    }
    if (entities.length > 0) {
      const entityWrap = controls.createDiv({ cls: "mind-trace-trajectory-entities" });
      const entityLabel = entityWrap.createDiv({ cls: "mind-trace-trajectory-filter-label" });
      (0, obsidian.setIcon)(entityLabel.createSpan({ cls: "mind-trace-trajectory-filter-icon", attr: { "aria-hidden": "true" } }), "search");
      entityLabel.createSpan({ text: "沿线索查看" });
      entityLabel.setAttribute("id", "mind-trace-trajectory-entities-label");
      const list = entityWrap.createDiv({ cls: "mind-trace-trajectory-entity-chips", attr: { role: "group", "aria-labelledby": "mind-trace-trajectory-entities-label" } });
      const ordered = this.trajectoryEntityExpanded ? entities : entities.slice(0, 16);
      for (const entity of ordered) {
        const active = this.trajectoryQuery.entityKey === entity.key;
        const chip = list.createEl("button", { cls: `mind-trace-trajectory-entity-chip${active ? " is-active" : ""}${entity.count >= 2 ? " is-recurring" : ""}`, text: `${EVENT_KIND_LABELS[entity.kind]} · ${entity.name} · ${entity.count}`, attr: { type: "button", "aria-pressed": String(active), title: `${entity.count} 条记录 · ${entity.firstDate} — ${entity.lastDate}` } });
        chip.addEventListener("click", () => { this.trajectoryQuery.entityKey = active ? "" : entity.key; this.trajectoryVisibleCount = 40; this.render(true); });
      }
      if (entities.length > 16) {
        const moreEntities = entityWrap.createEl("button", { cls: "mind-trace-trajectory-entities-more", text: this.trajectoryEntityExpanded ? "收起实体线索" : `更多实体（${entities.length - 16}）`, attr: { type: "button" } });
        moreEntities.addEventListener("click", () => { this.trajectoryEntityExpanded = !this.trajectoryEntityExpanded; this.render(true); });
      }
    }
    const active = this.trajectoryQuery.datePreset !== "all" || this.trajectoryQuery.dateStart.length > 0 || this.trajectoryQuery.dateEnd.length > 0 || this.trajectoryQuery.eventType !== "all" || this.trajectoryQuery.entityKey.length > 0 || this.trajectoryQuery.actionObstacle;
    if (active && reset) {
      const clear = controls.createEl("button", { cls: "mind-trace-trajectory-clear", text: "清除筛选", attr: { type: "button" } });
      clear.addEventListener("click", reset);
    }
  }
  renderTrajectoryEventCard(container, record, selectedEntityKey = "") {
    const original = record.type === "journal";
    const card = container.createEl("article", { cls: `mind-trace-trajectory-event-card is-${record.type}` });
    const openButton = card.createEl("button", { cls: "mind-trace-trajectory-event-open", attr: { type: "button", "aria-label": `打开 ${record.date} ${record.time} 的${record.label ?? EVENT_TYPE_LABELS[record.type] ?? "事件"}，${original ? record.summary.slice(0, 60) : record.title}`, title: `打开 ${record.date} 的日记` } });
    const marker = card.createDiv({ cls: "mind-trace-trajectory-event-marker", attr: { "aria-hidden": "true" } });
    marker.createSpan({ text: record.time || "—" });
    const body = card.createDiv({ cls: "mind-trace-trajectory-event-body" });
    const meta = body.createDiv({ cls: "mind-trace-trajectory-event-meta" });
    const type = meta.createSpan({ cls: `mind-trace-trajectory-event-type is-${record.type}` });
    (0, obsidian.setIcon)(type.createSpan({ cls: "mind-trace-trajectory-event-type-icon", attr: { "aria-hidden": "true" } }), original ? "notebook-pen" : trajectoryEventIcon(record.type));
    type.createSpan({ text: record.label ?? EVENT_TYPE_LABELS[record.type] ?? EVENT_TYPE_LABELS.other });
    if (!original) {
      meta.createSpan({ text: EVENT_STATUS_LABELS[record.status] ?? "待确认" });
      body.createDiv({ cls: "mind-trace-trajectory-event-title", text: record.title });
    }
    if (record.summary && record.summary !== record.title) {
      body.createEl("p", { cls: "mind-trace-trajectory-event-summary", text: record.summary });
    }
    const seen = new Set([record.title, record.summary].map(text => String(text || "").trim()));
    const traces = (record.traces ?? []).filter(trace => {
      const text = trace.text?.trim();
      if (!text || seen.has(text)) return false;
      seen.add(text);
      return true;
    });
    renderEventTraces(body, traces, { showEvidence: false });
    if (record.elements.length > 0) {
      const elements = body.createDiv({ cls: "mind-trace-trajectory-event-elements", attr: { "aria-label": "事件实体" } });
      for (const element of record.elements) {
        const chip = elements.createSpan({ cls: `mind-trace-trajectory-event-entity is-${element.kind}${eventElementKey(element) === selectedEntityKey ? " is-selected" : ""}` });
        chip.createSpan({ cls: "mind-trace-trajectory-event-entity-kind", text: EVENT_KIND_LABELS[element.kind] ?? EVENT_KIND_LABELS.topic });
        chip.createSpan({ text: element.name });
      }
    }
    if (record.relations?.length > 0) {
      const relations = body.createDiv({ cls: "mind-trace-trajectory-event-relations", attr: { "aria-label": "明确关系" } });
      for (const relation of record.relations) {
        relations.createSpan({ text: `${relation.subject.name} —${relation.label}→ ${relation.object.name}` });
      }
    }
    const focus = original ? (record.reference ? { kind: "answer", reference: record.reference } : null) : record;
    const open = () => void this.openJournalFile(record.filePath, record.sessionIndex, focus);
    openButton.addEventListener("click", open);
  }
  renderJournal(container) {
    const draft = this.plugin.draft ?? createDraft(this.plugin.settings);
    draft.entryDate = draftEntryDate(draft);
    draft.entryTime = draftEntryTime(draft);
    const shell = container.createDiv({
      cls: `mind-trace-journal-shell mt-record ${draft.generated !== null ? "is-preview" : "is-question"}`,
      attr: { "aria-busy": this.busy && !this.followUp ? "true" : "false" }
    });
    const updates = new Map<string, (score: number) => void>();
    this.writingScope = this.addChild(new obsidian.Component());
    this.renderWritingSheet(shell, draft, updates);
    this.mountWritingFolio(shell, draft, updates);
    if (!draft.generated) {
      mountWritingTools(this.writingScope, shell, this.writingPrefs);
      if (this.followUp?.draft === draft) renderFollowUpPause(this.writingScope, shell, this.followUp);
    }
  }
  mountWritingFolio(shell: HTMLElement, draft, updates: Map<string, (score: number) => void>) {
    const art = composeFolio(shell, {
      app: this.app, entries: collectMetrics(this.app).entries, date: draftEntryDate(draft),
      mode: draft.generated ? "proof" : "write", ratings: draft.ratings,
      answerTexts: draft.generated ? draft.answers.map(row => row.answer) : [],
      syncRatings: updates, ruled: this.plugin.settings.journalRuledLines,
      indent: this.plugin.settings.journalFirstLineIndent
    });
    if (art) this.folioArt = this.addChild(art);
  }
  renderWritingSheet(shell: HTMLElement, draft, updates: Map<string, (score: number) => void>) {
    const header = shell.createDiv({ cls: "mt-record-top" });
    this.renderEntryDate(header, draft);
    mountDraftSyncNote(shell, this.plugin, this.writingScope, draft.entryDate);
    const folder = resolveJournalFolder(this.plugin.settings);
    if (this.plugin.repository.findDateFiles?.(folder, draft.entryDate)?.length > 1) {
      readingProblem(shell, {
        title: `${draft.entryDate} 有多份日记`, hint: "请先核对当天的记录，未完成的草稿会保留。", inline: true,
        actions: [{ text: "核对当天日记", icon: "files", run: () => this.plugin.openJournalInspection({ day: draft.entryDate }) }]
      });
      return;
    }
    const existingDiary = this.plugin.repository.findDateFile(folder, draft.entryDate);
    if (existingDiary) {
      shell.createEl("p", { text: `${draft.entryDate} 已有日记。每天保留一篇，请在原日记中修改或补充。${this.plugin.draft ? "未完成的草稿仍保留。" : ""}` });
      const open = shell.createEl("button", { text: "打开当天日记", cls: "mod-cta", attr: { type: "button" } });
      open.addEventListener("click", () => void this.openJournalFile(existingDiary.path));
      if (this.plugin.draft) {
        const clear = shell.createEl("button", { text: "清除草稿", attr: { type: "button" } });
        clear.addEventListener("click", () => void this.clearDraft());
      }
      return;
    }
    if (draft.generated !== null) {
      const tools = header.createDiv({ cls: "mt-proof-tools" });
      tools.createSpan({ cls: "mt-proof-status", text: draft.proof ? "校样已暂存" : "待保存", attr: { role: "status" } });
      this.renderDraftClear(tools);
    }
    if (!draft.generated) {
      renderQuickAnswers(shell, draft, this.busy ? undefined : (index, row) => this.openHistoryAnswerEditor(draft, index, row));
    }
    if (this.busy && this.busyText && !this.followUp) readingStatus(shell, this.busyText, true);
    if (this.busy && !this.busyText) shell.createDiv({ cls: "mt-task-slot" });
    if (draft.generated !== null) {
      this.renderPreview(shell, draft, updates);
    } else {
      this.renderQuestion(shell, draft);
      this.renderSkippedQuestions(shell, draft);
    }
  }
  renderDraftClear(container: HTMLElement) {
    const clear = container.createEl("button", {
      cls: "mt-record-link mt-record-clear",
      text: "清除草稿",
      attr: { type: "button", "aria-label": "清除未完成草稿" }
    });
    clear.hidden = !this.plugin.draft || !!this.plugin.draft.untouched;
    clear.disabled = this.busy;
    clear.addEventListener("click", () => void this.clearDraft());
    return clear;
  }
  renderEntryDate(container, draft) {
    const entryDate = draftEntryDate(draft);
    const entryTime = draftEntryTime(draft);
    const label = `${entryDate.slice(0, 4)} 年 ${monthDayText(entryDate)} · ${weekdayText(entryDate)}`;
    if (draft.generated !== null) {
      const date = container.createDiv({ cls: "mind-trace-saved-date-row" });
      date.createEl("h1", { text: label });
      date.createSpan({ cls: "mind-trace-saved-weekday", text: parseLocalDate(entryDate).toLocaleDateString("zh-CN", { weekday: "long" }) });
      date.createEl("time", { cls: "mind-trace-saved-session-time", text: entryTime, attr: { datetime: `${entryDate}T${entryTime}` } });
      return;
    }
    mountRecordDate(container, {
      day: entryDate, time: entryTime, label, disabled: this.busy,
      entries: () => new Set(collectMetrics(this.app).entries.map(entry => entry.date)),
      drafts: () => new Set(pendingDrafts(this.plugin).map(item => draftEntryDate(item))),
      apply: (day, move, time) => this.startWizard(day, move, time)
    });
    if (entryDate < localDateString(new Date())) {
      container.createSpan({ cls: "mt-record-date-note", text: "补记 · 问题里的“今天”指这一天" });
    }
  }
  renderRatings(container: HTMLElement, draft, onChange: () => void) {
    renderWritingRatings(container, draft.ratings, this.busy, onChange);
  }
  renderQuestion(container: HTMLElement, draft) {
    const local = this.plugin.isProviderConfigured?.() === false;
    const coreQuestions = draftCoreQuestions(draft);
    const adaptiveQuestionLimit = draftAdaptiveQuestionLimit(draft);
    const { current, edit, previous, next } = writingNavigation(draft);
    // On return to the tab mid-request, show the submitted question in the
    // same editor. The draft itself has already advanced to the next step.
    const waiting = this.followUp?.draft === draft;
    const past = waiting ? previous : current;
    const activeCoreStep = Math.max(1, draft.step);
    const coreQuestion = coreQuestions[activeCoreStep - 1];
    const question = past?.question ?? coreQuestion ?? draft.pendingQuestion;
    const sheet = container.createEl("section", { cls: "mt-record-sheet" });
    if (this.busy && !this.busyText) {
      // The task row may be minimized. Keep the current state clear in either case.
      sheet.createDiv({ cls: "mt-record-heading", text: "正在整理日记…", attr: { role: "heading", "aria-level": "1" } });
      sheet.createEl("p", { text: "校样生成后，你可以修改再保存。" });
      this.renderRatings(sheet, draft, () => {});
      this.renderTimelineHistory(container, draft);
      return;
    }
    if (question === null) {
      const more = draft.adaptiveCount < adaptiveQuestionLimit;
      sheet.createDiv({
        cls: "mt-record-heading",
        text: local ? "把这些原话写成日记" : more ? "还想再聊一点吗？" : "准备好整理日记了吗？",
        attr: { role: "heading", "aria-level": "1" }
      });
      sheet.createEl("p", { text: local ? "保存后仍可以继续补写。" : `已回答 ${draft.answers.length - quickAnswers(draft).length} 个问题。${more ? "可以再聊一个细节，也可以直接整理。" : ""}` });
      this.renderRatings(sheet, draft, () => {
        void this.plugin.saveDraftSilently(draft).catch(error => showMindTraceNotice(errorMessage(error)));
      });
      const footer = sheet.createDiv({ cls: "mt-record-footer" });
      this.renderDraftClear(footer);
      const actions = footer.createDiv({ cls: "mt-record-actions" });
      if (more && !local) {
        const ask = actions.createEl("button", { cls: "mt-record-link", text: "再问我一个问题", attr: { type: "button" } });
        ask.disabled = this.busy;
        ask.addEventListener("click", () => void this.decideFollowUp(draft));
      }
      this.renderOriginalSave(actions, draft, local);
      if (!local) {
        const generate = actions.createEl("button", { cls: "mod-cta", text: "整理成日记", attr: { type: "button" } });
        generate.disabled = this.busy;
        generate.addEventListener("click", () => {
          if (generate.disabled || !generate.isConnected || this.busy || !this.isCurrentWritingDraft(draft)) return;
          generate.disabled = true;
          this.generateEntry(draft);
        });
      }
      this.renderTimelineHistory(container, draft);
      return;
    }
    const isAdaptiveQuestion = past ? past.kind === "adaptive" : coreQuestion === void 0;
    const step = past?.step ?? (isAdaptiveQuestion ? draft.adaptiveCount + 1 : activeCoreStep);
    const total = isAdaptiveQuestion ? adaptiveQuestionLimit : coreQuestions.length;
    sheet.createDiv({
      cls: "mt-record-heading",
      text: question,
      attr: { role: "heading", "aria-level": "1" }
    });
    if ((!past || waiting) && isAdaptiveQuestion && this.lastShownCallback?.question === question) {
      const candidate = this.lastShownCallback.candidate;
      const context = sheet.createDiv({ cls: "mind-trace-callback-context" });
      (0, obsidian.setIcon)(context.createSpan({ cls: "mind-trace-callback-icon", attr: { "aria-hidden": "true" } }), candidate.kind === "growth" ? "sparkles" : "history");
      context.createSpan({ cls: "mind-trace-callback-prefix", text: `想起了 ${candidate.date} 的记录：` });
      const open = context.createEl("a", {
        cls: "mind-trace-callback-link",
        text: candidate.title,
        attr: {
          href: "#mind-trace-callback-event",
          "aria-label": `打开 ${candidate.date} 的记录：${candidate.title}`,
          "aria-describedby": "mind-trace-callback-detail",
          "aria-expanded": "false"
        }
      });
      const detail = context.createDiv({
        cls: "mind-trace-callback-popover",
        attr: { id: "mind-trace-callback-detail", role: "tooltip", "aria-hidden": "true" }
      });
      const detailMeta = detail.createDiv({ cls: "mind-trace-callback-popover-meta" });
      detailMeta.createSpan({ text: candidate.time ? `${candidate.date} · ${candidate.time}` : candidate.date });
      const kindLabel = candidate.kind === "growth" ? "成长线索" : candidate.kind === "open_loop" ? "未决事件" : candidate.type ? EVENT_TYPE_LABELS[candidate.type] ?? candidate.type : "相关事件";
      detailMeta.createSpan({ cls: "mind-trace-callback-popover-kind", text: kindLabel });
      if (candidate.status && candidate.kind !== "growth") {
        detailMeta.createSpan({ cls: "mind-trace-callback-popover-status", text: EVENT_STATUS_LABELS[candidate.status] ?? candidate.status });
      }
      if (Number.isInteger(candidate.sessionIndex) && Number.isInteger(candidate.eventIndex) && candidate.kind !== "growth") {
        detailMeta.createSpan({ text: `记录 ${candidate.sessionIndex + 1} · 事件 ${candidate.eventIndex + 1}` });
      }
      detail.createDiv({ cls: "mind-trace-callback-popover-title", text: candidate.title });
      if (candidate.summary) {
        detail.createEl("p", { cls: "mind-trace-callback-popover-summary", text: candidate.summary });
      }
      renderEventTraces(detail, candidate.traces, { showEvidence: true });
      const eventArguments = Array.isArray(candidate.arguments) ? candidate.arguments : [];
      const eventElements = Array.isArray(candidate.elements) ? candidate.elements : [];
      if (eventArguments.length > 0 || eventElements.length > 0) {
        const elements = detail.createDiv({ cls: "mind-trace-callback-popover-elements", attr: { "aria-label": "事件论元与实体" } });
        const seenElements = new Set();
        for (const argument of eventArguments) {
          const entity = argument?.entity ?? argument;
          const name = String(entity?.name ?? "").trim();
          if (name.length === 0) continue;
          const key = `${entity?.kind ?? "topic"}:${name}`;
          seenElements.add(key);
          const chip = elements.createSpan({ cls: "mind-trace-callback-popover-element" });
          chip.createSpan({ text: String(argument?.label ?? "相关") });
          chip.createEl("strong", { text: name });
        }
        for (const entity of eventElements) {
          const name = String(entity?.name ?? "").trim();
          if (name.length === 0) continue;
          const key = `${entity?.kind ?? "topic"}:${name}`;
          if (seenElements.has(key)) continue;
          const chip = elements.createSpan({ cls: "mind-trace-callback-popover-element" });
          chip.createSpan({ text: EVENT_KIND_LABELS[entity?.kind] ?? EVENT_KIND_LABELS.topic });
          chip.createEl("strong", { text: name });
        }
      }
      const relations = Array.isArray(candidate.relations) ? candidate.relations : [];
      if (relations.length > 0) {
        const relationList = detail.createDiv({ cls: "mind-trace-callback-popover-relations", attr: { "aria-label": "明确关系" } });
        for (const relation of relations) {
          relationList.createSpan({ text: `${relation.subject?.name ?? ""} —${relation.label ?? "关系"}→ ${relation.object?.name ?? ""}` });
        }
      }
      open.addEventListener("focus", () => {
        detail.setAttribute("aria-hidden", "false");
        open.setAttribute("aria-expanded", "true");
      });
      open.addEventListener("blur", () => {
        detail.setAttribute("aria-hidden", "true");
        open.setAttribute("aria-expanded", "false");
      });
      open.addEventListener("click", (event) => {
        event.preventDefault();
        if (candidate.kind === "growth" && typeof candidate.reportPath === "string" && candidate.reportPath.length > 0) {
          void this.openWeeklyReportFile(candidate.reportPath);
        } else if (typeof candidate.filePath === "string" && candidate.filePath.length > 0) {
          void this.openJournalFile(candidate.filePath, candidate.sessionIndex, { eventIndex: candidate.eventIndex });
        }
      });
    }
    const answer = sheet.createEl("textarea", {
      cls: "mind-trace-question-editor mt-record-writing",
      attr: {
        rows: "6",
        "aria-label": question,
        placeholder: isAdaptiveQuestion ? "写下你想继续说的，也可以跳过。" :
          step === 1 ? "从早到晚，挑一两件小事，慢慢写。" : "一句话、几个关键词，都可以。",
        "data-question-id": `${isAdaptiveQuestion ? "adaptive" : "core"}:${step - 1}`,
        "data-mind-trace-focus-key": "journal-answer"
      }
    });
    const original = past?.saved?.answer ?? past?.skipped?.text ?? "";
    answer.value = past ? edit?.text ?? original : draftInputText(draft, question);
    if (past) answer.setSelectionRange(0, 0);
    answer.disabled = this.busy && !waiting;
    const inputKey = draftInputKey(draft, question);
    this.renderRatings(sheet, draft, () => saveInput());
    const footer = sheet.createDiv({ cls: "mt-record-footer" });
    const footnote = footer.createDiv({ cls: "mt-record-note" });
    const saveState = footnote.createSpan({
      text: waiting ? (past?.skipped ? "这题已跳过" : "已提交回答") :
        past?.skipped ? "这题已跳过，可以补答" :
        !past && answer.value.length > 0 ? "已恢复未完成的输入" : "输入会自动保存为本地草稿",
      attr: { role: "status", "aria-live": "polite" }
    });
    const retrySave = footnote.createEl("button", { cls: "mt-record-link mt-retry-save", text: "重试保存", attr: { type: "button" } });
    retrySave.hidden = true;
    const wordCount = footnote.createSpan({ cls: "mt-writing-count" });
    const updateCount = () => {
      const length = Array.from(answer.value.replace(/\s+/g, "")).length;
      wordCount.setText(length ? `${length} 字` : "");
    };
    updateCount();
    answer.addEventListener("input", updateCount);
    const clear = this.renderDraftClear(footnote);
    let inputRevision = 0;
    let ownsDraft = this.plugin.draft === draft;
    const saveInput = () => {
      if (!answer.isConnected || !this.plugin.isPrivacyUnlocked()) return;
      if ((ownsDraft || this.plugin.draft !== null) && this.plugin.draft !== draft) return;
      ownsDraft = true;
      const revision = ++inputRevision;
      clear.hidden = false;
      retrySave.hidden = true;
      saveState.title = "";
      saveState.textContent = "正在保存草稿…";
      void this.plugin.saveDraftSilently(draft).then(() => {
        if (revision === inputRevision && saveState.isConnected) saveState.textContent = "草稿已自动保存";
      }).catch((error) => {
        if (revision !== inputRevision || !saveState.isConnected || !this.plugin.isPrivacyUnlocked()) return;
        saveState.textContent = "草稿尚未保存";
        saveState.title = errorMessage(error);
        retrySave.hidden = false;
      });
    };
    retrySave.addEventListener("click", () => {
      if (!retrySave.hidden && !this.busy && !answer.readOnly) saveInput();
    });
    answer.addEventListener("input", () => {
      if (this.busy || answer.readOnly || !this.plugin.isPrivacyUnlocked() || !answer.isConnected) return;
      if ((ownsDraft || this.plugin.draft !== null) && this.plugin.draft !== draft) return;
      if (edit) {
        if (draft.revisiting !== edit) return;
        if (answer.value === original) delete edit.text;
        else edit.text = answer.value;
        saveInput();
      } else if (storeDraftInput(draft, inputKey, question, answer.value)) saveInput();
    });
    const actions = footer.createDiv({ cls: "mt-record-actions" });
    const progress = actions.createSpan({
      cls: "mt-record-progress",
      attr: { "aria-label": isAdaptiveQuestion ? `追问第 ${step} 题，最多 ${total} 题` : `核心问题第 ${step} 题，共 ${total} 题` }
    });
    const segments = progress.createSpan({ attr: { "aria-hidden": "true" } });
    for (let i = 0; i < total; i++) segments.createEl("i", { cls: i < step ? "is-complete" : "" });
    progress.createSpan({ text: `${isAdaptiveQuestion ? "追问 " : ""}${step} / ${total}` });
    if (waiting) {
      this.renderTimelineHistory(container, draft, past?.saved);
      return;
    }
    if (!past) this.renderTimelineHistory(container, draft);
    if (previous) {
      const back = actions.createEl("button", { cls: "mt-record-link", attr: { type: "button" } });
      obsidian.setIcon(back.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-left");
      back.createSpan({ text: "上一题" });
      back.disabled = this.busy;
      back.addEventListener("click", () => navigate(previous));
    }
    const direct = local && !past;
    if (direct) {
      progress.remove();
      const setup = actions.createEl("button", { cls: "mt-record-link", text: "设置 AI 整理", attr: { type: "button" } });
      setup.addEventListener("click", () => this.plugin.openSettings());
    }
    const originalSave = !past && this.renderOriginalSave(actions, draft, direct, answer, question, isAdaptiveQuestion);
    const finalQuestion = !past && step >= total && (isAdaptiveQuestion || adaptiveQuestionLimit === 0);
    const submit = direct ? originalSave : actions.createEl("button", {
      cls: "mod-cta",
      text: finalQuestion ? "" : past || !isAdaptiveQuestion && step < total ? "下一题" : "继续",
      attr: { type: "button", "aria-keyshortcuts": "Control+Enter Meta+Enter" }
    });
    if (!direct) {
      if (finalQuestion) {
        const label = submit.createSpan();
        const sync = () => label.setText(!answer.value.trim() && canFinishWriting(draft, false) ? "跳过并整理" : "整理成日记");
        sync();
        answer.addEventListener("input", sync);
      }
      obsidian.setIcon(submit.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-right");
      submit.disabled = this.busy;
    }
    const advance = (action: () => Promise<void>) => {
      if (answer.disabled || answer.readOnly || this.busy) return;
      if (container.querySelector(".mind-trace-history-edit-form")) {
        showMindTraceNotice("请先完成回答的修改");
        return;
      }
      answer.readOnly = true;
      for (const control of container.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input")) control.disabled = true;
      void action().catch(error => {
        showMindTraceNotice(errorMessage(error));
        if (sheet.isConnected) this.render(true);
      });
    };
    const navigate = (target: typeof past | undefined) => {
      if (!answer.isConnected || !this.plugin.isPrivacyUnlocked() || this.plugin.draft !== draft) return;
      if (past && draft.revisiting !== edit) return;
      if (past?.saved && !answer.value.trim()) {
        showMindTraceFieldError(answer, "回答不能留空");
        return;
      }
      advance(() => moveWritingQuestion(draft, past, target, value => this.plugin.setDraft(value)));
    };
    if (!direct) submit.addEventListener("click", () => {
      if (past) {
        navigate(next);
        return;
      }
      const value = answer.value.trim();
      if (value.length === 0) {
        if (finalQuestion && canFinishWriting(draft, false)) {
          advance(() => this.persistAndGenerate(draft));
          return;
        }
        showMindTraceFieldError(answer, "先写下一点内容再继续");
        return;
      }
      advance(() => this.submitAnswer(draft, question, value, !isAdaptiveQuestion));
    });
    if (past) {
      const reset = actions.createEl("button", { cls: "mt-record-link", text: "撤销修改", attr: { type: "button" } });
      reset.disabled = this.busy;
      const syncReset = () => { reset.hidden = answer.value === original; };
      syncReset();
      answer.addEventListener("input", syncReset);
      reset.addEventListener("click", () => {
        answer.value = original;
        answer.dispatchEvent(new this.ownerWindow.Event("input", { bubbles: true }));
        answer.focus({ preventScroll: true });
      });
    } else if (!direct && !finalQuestion && coreQuestion !== void 0 && configuredCoreQuestionSkippable(draft)[activeCoreStep - 1]) {
      const skipCore = actions.createEl("button", {
        cls: "mt-record-link", text: "跳过这题",
        attr: { type: "button" }
      });
      skipCore.disabled = this.busy;
      const syncSkip = () => { skipCore.hidden = answer.value.trim().length > 0; };
      syncSkip();
      answer.addEventListener("input", syncSkip);
      skipCore.addEventListener("click", () => {
        if (answer.value.trim()) {
          showMindTraceFieldError(answer, "已有内容，请提交回答，或清空后跳过");
          return;
        }
        if (activeCoreStep === coreQuestions.length && draft.answers.length === 0) {
          showMindTraceFieldError(answer, "至少留下一点内容，才能整理成日记");
          return;
        }
        advance(() => this.skipCoreQuestion(draft));
      });
    }
    if (!past && !direct && !finalQuestion) {
      const finish = actions.createEl("button", {
        cls: "mt-record-link mt-finish-writing",
        attr: { type: "button", title: "把已答内容和当前输入一起整理成日记，不再追问" }
      });
      const syncFinish = () => {
        const hasInput = !!answer.value.trim();
        finish.hidden = !canFinishWriting(draft, hasInput);
        finish.setText(isAdaptiveQuestion && !hasInput ? "跳过并整理" : "直接整理");
      };
      syncFinish();
      answer.addEventListener("input", syncFinish);
      finish.disabled = this.busy;
      finish.addEventListener("click", () => {
        const value = answer.value.trim();
        if (!answer.isConnected || !this.isCurrentWritingDraft(draft) || !canFinishWriting(draft, !!value)) return;
        advance(() => value ? this.submitAnswer(draft, question, value, !isAdaptiveQuestion, true) : this.persistAndGenerate(draft));
      });
    }
    actions.appendChild(submit);
    const submitShortcut = (event: KeyboardEvent) => {
      if (event.target !== answer || event.isComposing || event.defaultPrevented) return;
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      submit.click();
      return false;
    };
    // Obsidian can handle Mod+Enter before it reaches the textarea.
    const shortcut = this.scope.register(["Mod"], "Enter", submitShortcut);
    this.writingScope.register(() => this.scope.unregister(shortcut));
    answer.addEventListener("keydown", submitShortcut);
    if (!this.busy && (draft.step > 1 || draft.answers.length)) {
      this.ownerWindow.requestAnimationFrame(() => {
        if (answer.isConnected && !container.contains(container.ownerDocument.activeElement)) answer.focus({ preventScroll: true });
      });
    }
  }
  renderTimelineHistory(container: HTMLElement, draft, displayed?: { question: string; answer: string }) {
    const count = draft.answers.filter(answer => answer.kind !== "quick" && answer !== displayed).length;
    if (!count) return;
    const history = container.createEl("details", { cls: "mt-record-past" });
    const summary = history.createEl("summary");
    obsidian.setIcon(summary.createSpan({ attr: { "aria-hidden": "true" } }), "messages-square");
    summary.createSpan({ text: "刚才的回答" });
    summary.createSpan({ cls: "mt-recover-count", text: `${count} 条` });
    obsidian.setIcon(summary.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-down");
    let ordinal = 0;
    for (const [index, answer] of draft.answers.entries()) {
      if (answer.kind === "quick") continue;
      ordinal += 1;
      if (answer === displayed) continue;
      const item = history.createEl("article", { attr: { "data-mind-trace-history-index": String(index) } });
      const copy = item.createDiv({ cls: "mind-trace-conversation-history-copy" });
      const header = copy.createDiv({ cls: "mt-record-past-title" });
      header.createSpan({ text: `${ordinal}. ${answer.question}` });
      const edit = header.createEl("button", {
        cls: "mt-record-link", text: "修改",
        attr: { type: "button", "aria-label": `修改第 ${ordinal} 个回答` }
      });
      edit.disabled = this.busy;
      edit.addEventListener("click", () => this.openHistoryAnswerEditor(draft, index, item));
      copy.createEl("p", { cls: "mind-trace-conversation-history-answer", text: answer.answer });
    }
  }
  openHistoryAnswerEditor(draft, index, historyItem) {
    const answer = draft.answers[index];
    const copy = historyItem.querySelector(".mind-trace-conversation-history-copy");
    const answerCopy = historyItem.querySelector(".mind-trace-conversation-history-answer");
    if (answer === void 0 || !(copy instanceof HTMLElement) || !(answerCopy instanceof HTMLElement)) {
      return;
    }
    const active = copy.querySelector<HTMLTextAreaElement>(".mind-trace-history-edit-input");
    if (active) {
      active.focus();
      return;
    }
    answerCopy.hide();
    const form = copy.createEl("form", {
      cls: "mind-trace-history-edit-form"
    });
    const input = form.createEl("textarea", {
      cls: "mind-trace-history-edit-input",
      text: answer.answer,
      attr: {
        rows: "4",
        "aria-label": answer.kind === "quick" ? answer.question : `第 ${index + 1} 个回答`
      }
    });
    if (!this.ownerWindow.CSS.supports("field-sizing", "content")) autoGrow(input);
    const actions = form.createDiv({ cls: "mind-trace-actions" });
    const cancel = actions.createEl("button", {
      text: "取消",
      attr: { type: "button" }
    });
    const save = actions.createEl("button", {
      cls: "mod-cta",
      text: "保存修改",
      attr: { type: "submit" }
    });
    const finish = () => {
      form.remove();
      answerCopy.show();
    };
    cancel.addEventListener("click", finish);
    input.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        finish();
      } else if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (value.length === 0) {
        showMindTraceFieldError(input, "回答不能留空");
        return;
      }
      const previous = answer.answer;
      answer.answer = value;
      save.disabled = cancel.disabled = input.disabled = true;
      save.textContent = "保存中…";
      void this.plugin.saveDraftSilently(draft).then(() => {
        answerCopy.textContent = value;
        finish();
        showMindTraceNotice("回答已更新");
      }).catch((reason) => {
        answer.answer = previous;
        save.disabled = cancel.disabled = input.disabled = false;
        save.textContent = "保存修改";
        showMindTraceNotice(errorMessage(reason));
      });
    });
    this.ownerWindow.requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }
  renderPreview(container, draft, updates?: Map<string, (score: number) => void>) {
    const generated = draft.proof ?? draft.generated;
    if (generated === null) {
      return;
    }
    const generatedEvents = Array.isArray(generated.events) ? [...generated.events] : [];
    container.addClass("is-preview");
    const time = draftEntryTime(draft);
    const header = container.querySelector(".mt-proof-tools");
    const proofToggle = header.createEl("button", {
      cls: "mt-record-link mt-proof-toggle", text: "编辑正文", attr: { type: "button" }
    });
    header.querySelector(".mt-record-clear")?.before(proofToggle);
    const title = container.createEl("textarea", {
      cls: "mt-proof-title",
      attr: { rows: "1", maxlength: "60", placeholder: "给这一天起个标题", "aria-label": "日记标题" }
    });
    title.value = generated.journalTitle ?? suggestedJournalTitle(generated);
    title.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); title.blur(); }
    });
    title.addEventListener("blur", () => { title.value = cleanJournalTitle(title.value); remember(); });
    const ratingEditors: Record<string, any> = {};
    const controls: HTMLButtonElement[] = [];
    let pendingEvents = draft.proof?.pendingEvents;
    let editing = false;
    const setEditing = (value: boolean) => {
      editing = value;
      controls.forEach(button => { button.disabled = this.busy || editing; });
    };
    const bindings = renderJournalSurface(container, {
      status: "draft",
      time,
      diary: generated.diary,
      transcriptAnswers: draft.answers,
      events: generatedEvents,
      facets: draft.proof ? generated.facets : mergeJournalFacets(generated.facets ?? []),
      insights: draft.proof ? generated.insights : uniqueJournalText(generated.insights ?? []),
      microAction: generated.microAction,
      selfQuestion: generated.selfQuestion,
      themes: uniqueJournalText(generated.themes ?? []),
      ratings: draft.ratings,
      aiAssessment: draft.aiAssessment
    }, {
      editable: true,
      proofToggle,
      resumeProof: !!draft.proof,
      resumeEventEdit: !!pendingEvents,
      autoGrow,
      hideSessionMeta: true,
      editDraftEvents: (host, focusIndex, finish) => {
        const close = (values?) => {
          pendingEvents = undefined;
          setEditing(false);
          finish(values);
          remember();
        };
        setEditing(true);
        const editor = renderDailyEvents(host, { events: pendingEvents?.events ?? generatedEvents, eventState: "ready" }, {
          editing: true, draft: true, resumeDraft: !!pendingEvents, focusIndex: pendingEvents?.focusIndex ?? focusIndex,
          onSaveEvents: close, onCancelEdit: close
        });
        let previous = JSON.stringify(editor.events);
        const capture = () => {
          if (!host.isConnected) return;
          const next = JSON.stringify(editor.events);
          if (next === previous) return;
          previous = next;
          pendingEvents = { events: structuredClone(editor.events), focusIndex: [...editor.expandedIndexes][0] ?? 0 };
          remember();
        };
        for (const event of ["input", "change", "click"]) host.addEventListener(event, capture);
      },
      renderProofRatings: (host, marked) => {
        // Keep the live inputs separate from the last persisted proof. The
        // snapshot writer owns draft.ratings and updates it on every change.
        const values = { ...draft.ratings };
        const comparisons = new Map<string, () => void>();
        const scales = renderWritingRatings(host, values, this.busy, key => {
          comparisons.get(key)?.();
          updates?.get(key)?.(values[key]);
          bindings.refreshProof?.();
          remember();
        }, true);
        for (const key of marked) {
          ratingEditors[key] = { getValue: () => values[key] };
          const detail = draft.aiAssessment?.[key];
          if (!Number.isInteger(detail?.score) || detail.score < 1 || detail.score > 5) continue;
          const row = scales.querySelector<HTMLElement>(".mt-record-scale.is-" + key);
          const note = row.createEl("details", { cls: "mt-score-observation" });
          const caption = note.createEl("summary");
          const update = () => caption.setText(`AI 观察 ${detail.score}/5 · ${ratingDifferenceText(values[key], detail.score)}`);
          comparisons.set(key, update);
          update();
          note.createEl("p", { text: detail.reason || "只根据当时的回答作出的观察，未参考你的自评。" });
        }
        return ratingEditors;
      },
      renderThemeEditor: (host, themes) => new ThemeEditor(host, themes, () => remember())
    });
    bindings.themes.input.value = draft.proof?.themeInput ?? "";
    const status = header.querySelector(".mt-proof-status");
    const retry = header.createEl("button", { cls: "mt-record-link mt-retry-save", text: "重试暂存", attr: { type: "button" } });
    retry.hidden = true;
    const remember = watchProof(draft, () => readProof(title, bindings, pendingEvents),
      () => !this.busy && container.isConnected && this.plugin.draft === draft && this.plugin.isPrivacyUnlocked(),
      () => this.plugin.saveDraftSilently(draft),
      (message, error) => {
        if (!status.isConnected || !this.plugin.isPrivacyUnlocked()) return;
        status.title = error ? errorMessage(error) : "";
        status.setText(message);
        retry.hidden = !error;
      });
    retry.addEventListener("click", () => remember(true));
    container.addEventListener("input", () => remember());
    // Removing a row changes the bound arrays without firing an input event.
    container.addEventListener("click", (event: MouseEvent) => {
      if ((event.target as Element).closest(".mt-note-remove, .mind-trace-followup-item button, .mind-trace-followup-add")) remember();
    });
    if (this.busy) container.querySelectorAll("input, textarea, select, button").forEach(control => { control.disabled = true; });
    this.renderPreferenceCard(container, draft.generated);
    this.renderSkippedQuestions(container, draft);
    if (draft.recoveredAnswersPending) container.createEl("p", {
      cls: "mt-recover-notice", text: "有补答还没加入正文，请先重新整理。", attr: { role: "status" }
    });
    const footer = container.createDiv({ cls: "mind-trace-preview-footer" });
    const footerCopy = footer.createDiv();
    footerCopy.createDiv({ cls: "mind-trace-preview-ready", text: "保存这篇日记" });
    footerCopy.createEl("p", { text: "保存后仍可以补充日记、校正事件。" });
    const actions = footer.createDiv({ cls: "mind-trace-actions" });
    if (draft.previousProof) {
      const restore = actions.createEl("button", { cls: "mind-trace-secondary-button",
        text: draft.previousProof.newer ? "返回新版" : "恢复上一版", attr: { type: "button" } });
      controls.push(restore);
      restore.addEventListener("click", () => {
        if (this.plugin.draft !== draft || !this.plugin.isPrivacyUnlocked()) return;
        void this.runBusy("正在切换校样…", () => replaceProof(draft, () => this.plugin.setDraft(draft)));
      });
    }
    const regenerate = actions.createEl("button", { cls: "mind-trace-secondary-button", text: "重新整理", attr: { type: "button" } });
    regenerate.addEventListener("click", () => this.generateEntry(draft, true));
    const save = actions.createEl("button", { cls: "mod-cta mind-trace-save-button", text: "锁定并保存", attr: { type: "button" } });
    controls.push(regenerate, save);
    setEditing(editing);
    save.addEventListener("click", () => {
      if (draft.recoveredAnswersPending) { showMindTraceNotice("有新补答尚未整理，请先点击“重新整理”。"); return; }
      const entry = this.previewEntry(
        bindings.diary,
        generatedEvents,
        bindings.facets,
        bindings.insights,
        bindings.action,
        bindings.selfQuestion,
        bindings.themes
      );
      if (entry === null) {
        return;
      }
      draft.generated = { ...entry, journalTitle: cleanJournalTitle(title.value) };
      draft.ratings = {
        mood: ratingEditors.mood?.getValue() ?? null,
        energy: ratingEditors.energy?.getValue() ?? null,
        stress: ratingEditors.stress?.getValue() ?? null
      };
      void this.saveDraftEntry(draft, draft.generated);
    });
  }
  previewEntry(diary, events, facets, insights, action, selfQuestion, themes) {
    const facetValues = facets.map((facet) => ({
      category: facet.category.value.trim(),
      summary: facet.summary.value.trim()
    }));
    const insightValues = uniqueJournalText(insights.map((value) => value.value.trim()).filter(Boolean));
    const themeValues = uniqueJournalText(themes.getValues());
    let eventValues;
    try {
      eventValues = validateEvents(Array.isArray(events) ? events : []);
    } catch (error) {
      const eventTarget = diary.closest(".mind-trace-journal-shell")?.querySelector(".mind-trace-event-preview-digest") ?? diary;
      if (eventTarget instanceof this.ownerWindow.HTMLElement) eventTarget.tabIndex = -1;
      showMindTraceFieldError(eventTarget, error instanceof Error ? error.message : "今日事件格式不正确");
      return null;
    }
    const diaryValue = normalizeDiaryText(diary.value);
    if (diaryValue.length === 0) {
      showMindTraceFieldError(diary, "日记正文不能为空");
      return null;
    }
    const invalidFacetIndex = facetValues.findIndex((facet) => facet.category.length === 0 || facet.summary.length === 0);
    if (invalidFacetIndex !== -1) {
      const facet = facets[invalidFacetIndex];
      showMindTraceFieldError(facetValues[invalidFacetIndex].category.length === 0 ? facet.category : facet.summary, "生活切片的类别和内容不能为空");
      return null;
    }
    if (facetValues.length > 8) {
      showMindTraceFieldError(facets[0]?.category ?? diary, "生活切片最多 8 条");
      return null;
    }
    const categories = new Set<string>();
    const summaries = new Set<string>();
    for (const [index, facet] of facetValues.entries()) {
      const category = facetCategoryKey(facet.category);
      const summary = journalTextKey(facet.summary);
      if (categories.has(category) || summaries.has(summary)) {
        const field = categories.has(category) ? "category" : "summary";
        showMindTraceFieldError(facets[index][field], `切片${field === "category" ? "类别" : "总结"}重复，请修改或移除这张切片。`);
        return null;
      }
      categories.add(category);
      summaries.add(summary);
    }
    if (insightValues.length > 3) {
      showMindTraceFieldError(insights.find((input) => input.value.trim().length === 0) ?? insights[0] ?? diary, "今日回声最多保留 3 条");
      return null;
    }
    const actionValues = uniqueJournalText(action.map(input => input.value.trim()).filter(Boolean));
    const questionValues = uniqueJournalText(selfQuestion.map(input => input.value.trim()).filter(Boolean));
    if (actionValues.length > 3 || questionValues.length > 2) {
      showMindTraceFieldError(diary, "明日行动最多 3 项，问题最多 2 个");
      return null;
    }
    if (themeValues.length < 1 || themeValues.length > 5) {
      showMindTraceFieldError(themes.input ?? diary, "主题需要保留 1–5 个");
      return null;
    }
    return {
      diary: diaryValue,
      events: eventValues,
      facets: facetValues,
      insights: insightValues,
      microAction: actionValues,
      selfQuestion: questionValues,
      themes: themeValues
    };
  }
  renderSkippedQuestions(container, draft) {
    const displayed = container.querySelector(".mt-record-writing")?.dataset.questionId;
    const skipped = skippedJournalQuestions(draft).filter(item => item.id !== displayed);
    if (!skipped.length) return;
    const panel = container.createEl("details", { cls: "mind-trace-skipped-questions" });
    const summary = panel.createEl("summary");
    obsidian.setIcon(summary.createSpan({ attr: { "aria-hidden": "true" } }), "corner-down-left");
    summary.createSpan({ text: "已跳过的问题" });
    const count = summary.createSpan({ cls: "mt-recover-count" });
    obsidian.setIcon(summary.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-down");
    // A parallel save can still roll back. Count only confirmed writes.
    let remaining = skipped.length;
    const sync = () => count.setText(remaining ? `${remaining} 题可补答` : "已全部补答");
    sync();
    panel.createEl("p", { cls: "mt-recover-hint", text: draft.generated ?
      "保存补答后，重新整理就能把它写进正文。" : "补答会一起整理，正在写的内容会保留。" });
    for (const item of skipped) {
      const row = panel.createEl("article", { cls: "mt-recover-row" });
      const heading = row.createDiv({ cls: "mt-recover-heading" });
      heading.createEl("strong", { text: item.question });
      const save = heading.createEl("button", { cls: "mt-record-link", text: "保存补答", attr: { type: "button" } });
      const input = row.createEl("textarea", { attr: { rows: "2", placeholder: "写下想补充的话…",
        "aria-label": `补答：${item.question}`, "aria-keyshortcuts": "Control+Enter Meta+Enter" } });
      input.value = item.text ?? "";
      input.disabled = this.busy;
      save.disabled = this.busy || !input.value.trim();
      const message = row.createEl("p", { attr: { role: "status", "aria-live": "polite" } });
      let revision = 0;
      input.addEventListener("input", () => {
        if (!this.plugin.isPrivacyUnlocked() || this.plugin.draft !== draft || input.disabled) return;
        const current = ++revision;
        item.text = input.value;
        save.disabled = !input.value.trim();
        message.setText("");
        message.title = "";
        void this.plugin.saveDraftSilently(draft).catch(error => {
          if (current !== revision || !input.isConnected || this.plugin.draft !== draft || !this.plugin.isPrivacyUnlocked()) return;
          message.setText("草稿尚未保存，可以点击「保存补答」。");
          message.title = errorMessage(error);
        });
      });
      input.addEventListener("keydown", event => {
        if (event.isComposing || event.defaultPrevented || event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        save.click();
      });
      save.addEventListener("click", () => { void (async () => {
        if (this.busy || !this.plugin.isPrivacyUnlocked() || this.plugin.draft !== draft) return;
        if (!input.value.trim()) { message.setText("先写下一点内容再保存补答。"); return; }
        revision++;
        message.title = "";
        message.setText("正在保存补答…");
        save.disabled = true; input.disabled = true;
        try {
          const saved = await recoverSkippedAnswer(draft, item.id, input.value, value => this.plugin.saveDraftSilently(value));
          if (!input.isConnected || this.plugin.draft !== draft || !this.plugin.isPrivacyUnlocked()) return;
          if (!saved) { this.render(true); return; }
          message.setText(draft.generated ? "已补答，重新整理后会加入正文。" : "已补答，会一起整理进日记。");
          input.hidden = save.hidden = true;
          remaining--;
          sync();
        } catch (error) {
          message.setText(problemSummary(error, "补答尚未保存，文字仍在这里。"));
          message.title = errorMessage(error);
          save.disabled = false; input.disabled = false;
        }
      })(); });
    }
  }
  async skipCoreQuestion(draft) {
    const step = Math.max(1, draft.step);
    if (this.busy || step > draftCoreQuestions(draft).length || !configuredCoreQuestionSkippable(draft)[step - 1]) return;
    if (step === draftCoreQuestions(draft).length && draft.answers.length === 0) return;
    rememberSkippedQuestion(draft, draftCoreQuestions(draft)[step - 1], "core", `core:${step - 1}`);
    delete draft.inputBuffer;
    draft.step = step + 1;
    this.lastShownCallback = null;
    await this.advanceAfterCoreQuestion(draft);
  }
  async submitAnswer(draft, question, answer, core, finish = false) {
    if (draft.answers.every(item => item.kind === "quick")) {
      this.sessionCallbackCount = 0;
      this.lastShownCallback = null;
    }
    const answeredCallback = this.lastShownCallback;
    if (answeredCallback && callbackCorrectionDetected(answer)) {
      this.plugin.recordCallbackFeedback(answeredCallback.candidate.sourceId, "rejected");
    }
    if (draft.step === 0 && core) {
      // The first answer advances the zero-based initial draft to question two.
      draft.step = 1;
    }
    recordAnswer(draft, question, answer, core);
    try {
      if (finish) await this.persistAndGenerate(draft);
      else await this.advanceAfterCoreQuestion(draft);
    } finally {
      // Keep the reference visible if the waiting page has to be remounted.
      if (this.lastShownCallback === answeredCallback) this.lastShownCallback = null;
    }
  }
  async advanceAfterCoreQuestion(draft) {
    const coreComplete = draft.step > draftCoreQuestions(draft).length;
    if (coreComplete && draft.adaptiveCount < draftAdaptiveQuestionLimit(draft)) {
      await this.decideFollowUp(draft, true);
      return;
    }
    await this.plugin.setDraft(draft);
    if (coreComplete && this.isCurrentWritingDraft(draft)) this.generateEntry(draft);
  }
  private isCurrentWritingDraft(draft) {
    return this.leaf.view === this && !this.plugin.unloading && this.plugin.isPrivacyUnlocked() && this.plugin.draft === draft;
  }
  private async requestFollowUp(draft, signal: AbortSignal) {
    const recalled = await this.recallJournalMemory(draft, "follow-up");
    if (signal.aborted || !this.isCurrentWritingDraft(draft)) return null;
    const callbacks = this.sessionCallbackCount === 0 && !callbackShownToday(this.plugin.callbackHistory)
      ? { history: this.plugin.callbackHistory, now: draftEntryDateTime(draft) } : undefined;
    const { history, candidates } = recalled ? writingMaterials(recalled, callbacks) : { history: "", candidates: [] };
    const decision = await generateFollowUp(this.plugin.createProvider(signal), draft, history, candidates, []);
    return { decision, candidates, recalled };
  }
  async decideFollowUp(draft, saveAnswer = false) {
    if (this.busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    const stopped = new Promise<null>(resolve => signal.addEventListener("abort", () => resolve(null), { once: true }));
    const current = () => this.isCurrentWritingDraft(draft);
    let shouldGenerate = false;
    const wait: FollowUpWait = {
      draft, startedAt: Date.now(), skipped: false,
      skip: () => {
        if (this.followUp !== wait || signal.aborted || !current()) return;
        wait.skipped = true;
        controller.abort();
      },
      cancelFromPlugin: () => {
        wait.skipped = false;
        controller.abort();
      }
    };
    if (this.plugin.trackOperation?.(wait) === false) return;
    try {
      await this.runBusy("正在准备一个贴合你的追问…", async () => {
        // Always finish saving the answer. Only the optional lookup and model call
        // can lose this race, and neither is allowed to update the draft itself.
        if (saveAnswer) await this.plugin.setDraft(draft);
        if (!current()) return;
        const result = signal.aborted ? null : await Promise.race([stopped, this.requestFollowUp(draft, signal)]);
        if (!current()) return;
        if (!result || signal.aborted) {
          shouldGenerate = wait.skipped;
          return;
        }
        const { decision, candidates, recalled } = result;
        this.plugin.assertSharedMemoryCurrent(recalled);
        if (!decision.continue || draft.adaptiveCount >= draftAdaptiveQuestionLimit(draft)) {
          shouldGenerate = true;
          return;
        }
        draft.pendingQuestion = decision.question;
        await this.plugin.setDraft(draft);
        if (!current()) return;
        // The waiting footer remains visible during the final local write.
        if (signal.aborted) {
          if (wait.skipped) {
            draft.pendingQuestion = null;
            await this.plugin.setDraft(draft);
            shouldGenerate = true;
          }
          return;
        }
        const selectedCandidate = candidates.find((candidate) => candidate.id === decision.usedCandidateId);
        if (selectedCandidate !== void 0 && !callbackShownToday(this.plugin.callbackHistory) && this.plugin.recordCallbackShown(selectedCandidate)) {
          this.sessionCallbackCount += 1;
          this.lastShownCallback = { question: decision.question, candidate: selectedCandidate };
        }
      }, wait);
    } finally {
      this.plugin.untrackOperation?.(wait);
    }
    if (shouldGenerate && current() && (!signal.aborted || wait.skipped)) this.generateEntry(draft);
  }
  generateEntry(draft, regenerate = false) {
    openMindTraceOperation(this.app, this.plugin, {
      generationTarget: () => this.contentEl.querySelector(".mt-record .mt-task-slot"),
      runningHeading: "正在整理日记", errorTitle: "日记整理未完成",
      eyebrow: "今日心迹 · 整理",
      title: regenerate ? "重新整理这篇日记？" : "把这些回答整理成日记",
      description: regenerate ? "将根据原始问答重新整理，保留自评。当前校样和手动修改会作为上一版保留，保存日记前可切换。只保留最近两版。" : "心迹会参考本次回答和设置中的近期记录，整理日记和事件。",
      confirm: regenerate,
      confirmLabel: regenerate ? "重新整理" : "开始整理",
      warning: regenerate,
      stages: ["读取近期记录", "整理日记与事件", "核对来源", "生成校样"],
      run: async (update, { signal }) => {
        this.busy = true;
        this.render(true);
        await this.generateEntryContent(draft, update, signal);
        update({ stage: 4, total: 4, title: "生成校样", detail: "正在准备可以继续修改的日记校样。" });
        return draft;
      },
      onSuccess: async () => {
        this.busy = false;
        this.render(true);
        await new Promise((resolve) => this.ownerWindow.requestAnimationFrame(resolve));
      },
      onError: () => {
        this.busy = false;
        this.render(true);
      },
      onCancel: () => {
        this.busy = false;
        this.render(true);
      },
      onViewResult: async () => {
        if (!this.plugin.isPrivacyUnlocked()) return;
        if (this.leaf.view !== this) { await this.plugin.openJournal(); return; }
        await this.app.workspace.revealLeaf(this.leaf);
        if (this.mode !== "record") await this.startWizard(draftEntryDate(draft));
        findMindTraceScroller(this.contentEl).scrollTo({ top: 0, behavior: this.ownerWindow.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      },
      successTitle: "日记校样已经整理好",
      successDetail: "可以继续修改正文、事件、回声和主题，确认后再保存。",
      successLabel: "查看校样",
      backgroundSuccess: "日记校样已经整理好"
    });
  }
  async persistAndGenerate(draft) {
    skipRemainingQuestions(draft);
    this.lastShownCallback = null;
    await this.plugin.setDraft(draft);
    if (this.isCurrentWritingDraft(draft)) this.generateEntry(draft);
  }
  async recallJournalMemory(draft, purpose: "journal" | "follow-up") {
    return this.plugin.querySharedMemory(writingQuery(purpose, draft.answers.map(answer => answer.answer).join("\n"),
      draftEntryDate(draft), this.plugin.settings.historyDays));
  }
  async generateEntryContent(draft, onProgress = null, signal = null) {
    onProgress?.({ stage: 1, total: 4, title: "读取记录上下文", detail: "正在读取与本次记录相关的近期日记。" });
    const provider = this.plugin.createProvider(signal);
    const recalled = await this.recallJournalMemory(draft, "journal");
    const history = recalled ? writingMaterials(recalled).history : "";
    onProgress?.({ stage: 2, total: 4, title: "整理日记与事件", detail: "根据今天的原话整理经历和感受。" });
    const generated = await generateJournal(provider, draft, history, this.plugin.settings, []);
    onProgress?.({ stage: 3, total: 4, title: "核对来源", detail: "检查整理期间记录是否有变化。" });
    this.plugin.assertSharedMemoryCurrent(recalled);
    if (signal?.aborted) throw new Error("任务已取消");
    await replaceProof(draft, () => this.plugin.setDraft(draft), {
      generated, aiAssessment: undefined, generation: llmGenerationFromProvider(provider)
    });
  }
  renderOriginalSave(actions: HTMLElement, draft, primary: boolean, input?: HTMLTextAreaElement, question?: string, adaptive = false) {
    const button = actions.createEl("button", {
      cls: primary ? "mod-cta" : "mt-record-link mt-original-save",
      text: "原样保存",
      attr: { type: "button", title: "用本次全部回答和随手记直接保存日记，不调用模型" }
    });
    const sync = () => {
      const empty = !draft.answers.length && !input?.value.trim();
      button.disabled = this.busy || empty;
      button.hidden = !primary && empty;
    };
    sync();
    input?.addEventListener("input", sync);
    button.addEventListener("click", () => {
      if (button.disabled || !button.isConnected || this.busy || !this.plugin.isPrivacyUnlocked()) return;
      if (draft.revisiting || this.contentEl.querySelector(".mind-trace-history-edit-form")) {
        showMindTraceNotice("请先完成回答的修改");
        return;
      }
      const answers = draft.answers.slice();
      const text = input?.value.trim();
      if (text) answers.push({ kind: adaptive ? "adaptive" : "core", question, answer: text });
      if (!answers.length) return;
      if (input && question) storeDraftInput(draft, draftInputKey(draft, question), question, input.value);
      void this.saveDraftEntry(draft, originalJournal(answers), { answers, ratings: draft.ratings });
    });
    return button;
  }
  async saveDraftEntry(draft, entry, source = draft) {
    await this.runBusy("正在保存日记…", async () => {
      const snapshot = () => JSON.stringify([draft.answers, draft.inputBuffer, draft.ratings, draft.entryTime, draft.entryDate]);
      const before = snapshot();
      await this.plugin.setDraft(draft);
      if (this.plugin.assertDaySynced) await this.plugin.assertDaySynced(draftEntryDate(draft));
      const check = () => {
        if (!this.plugin.isPrivacyUnlocked()) throw new Error("请先解锁心迹");
        if (this.plugin.draft !== draft || before !== snapshot()) throw new Error("草稿已在别处更新，请检查后再保存");
      };
      check();
      const file = await this.plugin.saveEntry(
        source,
        entry,
        entryDateWithTime(draftEntryDate(draft), draftEntryTime(draft)),
        check
      );
      try {
        check();
        await this.plugin.discardDraft(draft);
        showMindTraceNotice(`心迹已保存：${file.path}`);
      } catch {
        showMindTraceNotice("日记已保存，未清除草稿。请核对后再处理草稿。");
      }
      if (!this.plugin.isPrivacyUnlocked() || this.leaf.view !== this) return;
      await this.leaf.setViewState({
        type: SAVED_JOURNAL_VIEW_TYPE,
        state: { file: file.path },
        active: true
      });
    });
  }
  async clearDraft(draft = this.plugin.draft) {
    if (!draft) {
      return;
    }
    openMindTraceOperation(this.app, this.plugin, {
      eyebrow: "心迹 · 草稿",
      title: `清除 ${draftEntryDate(draft)} 的草稿？`,
      description: "只清除这一天的随手记、评分、问答和校样。其他日期的草稿会保留。",
      confirmLabel: "清除草稿",
      warning: true,
      stages: ["清除未完成内容"],
      run: async (update) => {
        update({ stage: 1, total: 1, title: "清除未完成内容", detail: "正在更新本地草稿状态。" });
        await this.plugin.discardDraft(draft);
      },
      onSuccess: () => {
        this.mode = "home";
        this.render();
      },
      successTitle: "草稿已清除",
      successDetail: "未完成的评分、问答和校样已经清除。",
      successLabel: "返回首页",
      backgroundSuccess: "心迹草稿已清除"
    });
  }
  async runBusy(text, action, followUp: FollowUpWait | null = null) {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.busyText = text;
    this.followUp = followUp;
    try {
      const sheet = followUp && this.mode === "record"
        ? this.contentEl.querySelector<HTMLElement>(".mt-record.is-question") : null;
      if (sheet?.querySelector(".mt-record-writing")) {
        renderFollowUpPause(this.writingScope, sheet, followUp);
      } else {
        this.render(true);
      }
      await action();
    } catch (error) {
      showMindTraceNotice(errorMessage(error), 8e3);
    } finally {
      this.busy = false;
      this.busyText = "";
      this.followUp = null;
      if (this.leaf.view === this && !this.plugin.unloading) {
        this.render(true);
      }
    }
  }
};
