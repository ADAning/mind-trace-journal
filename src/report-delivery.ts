import { problemDetails, readingStatus } from "./page-feedback";
import { Component } from "obsidian";
import { addLocalDays, completedPeriod, localDateString } from "./date-utils";

type ReportType = "weekly" | "monthly";
type Receipt = { revision: string; read: boolean; laterUntil: string };
export function normalizeReportReceipts(value: unknown): Record<string, Receipt> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key, item]) =>
    /^(weekly|monthly):\d{4}-\d{2}-\d{2}$/.test(key) && item && typeof item === "object" && typeof item.revision === "string"
  ).sort(([a], [b]) => b.slice(-10).localeCompare(a.slice(-10))).slice(0, 120).map(([key, item]) => [key, {
    revision: item.revision.slice(0, 300), read: item.read === true,
    laterUntil: typeof item.laterUntil === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.laterUntil) ? item.laterUntil : ""
  }]));
}

/** One queue per plugin, shared by home, review and diary views. No modal or timer owns generation. */
export class ReportDelivery {
  states: Partial<Record<ReportType, any>> = {};
  private listeners = new Set<() => void>();
  private attempted = new Set<string>();
  private failures = new Map<string, string>();
  private flight: Promise<void> | null = null;
  private dirty = true;
  private abort = new AbortController();
  private checkedDay = "";
  constructor(private host: any, private now = () => new Date()) {}
  invalidate() { this.dirty = true; }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit() { for (const listener of this.listeners) listener(); }
  private available() { return !this.host.unloading && this.host.isPrivacyUnlocked(); }
  pause() { this.abort.abort(); this.states = {}; this.dirty = true; }
  dispose() { this.pause(); this.listeners.clear(); }
  check() {
    if (!this.available()) return Promise.resolve();
    if (this.flight !== null) return this.flight;
    const today = localDateString(this.now());
    if (!this.dirty && this.checkedDay === today) return Promise.resolve();
    this.abort = new AbortController();
    this.dirty = false;
    this.checkedDay = today;
    this.flight = (async () => {
      for (const type of ["weekly", "monthly"] as const) {
        if (!this.available() || this.abort.signal.aborted) break;
        await this.load(type);
      }
    })().finally(() => { this.flight = null; });
    return this.flight;
  }
  private async load(type: ReportType, manual = false) {
    const period = completedPeriod(type, this.now());
    const key = `${type}:${period.start}`;
    const statusMethod = type === "weekly" ? "weeklyReportStatus" : "monthlyReportStatus";
    const generateMethod = type === "weekly" ? "generateWeeklyReport" : "generateMonthlyReport";
    this.states[type] = { kind: "loading", period };
    this.emit();
    try {
      let status = await this.host[statusMethod](period);
      if (!this.available() || this.abort.signal.aborted) { this.dirty = true; return; }
      const automatic = this.host.settings[`${type}ReportAutoGenerate`] !== false && (type !== "monthly" || !Array.isArray(status.source?.weekStats) || status.source.weekStats.length >= (Number(this.host.settings.monthlyReportMinimumWeeks) || 4));
      const canComplete = status.kind === "stale" && status.preview && status.autoComplete === true;
      const autoRun = !manual && automatic && !this.attempted.has(key);
      if ((status.kind === "missing" && (manual || autoRun)) || (canComplete && autoRun)) {
        // A busy manual weekly task is not an automatic failure; check again on the next visit.
        if (type === "weekly" && this.host.reportCoordinator.weeklyBusy) {
          this.dirty = true;
        } else {
          this.attempted.add(key);
          status = await this.host[generateMethod](period, false, autoRun, (progress: any) => {
            if (!this.available() || this.abort.signal.aborted) { this.dirty = true; return; }
            this.states[type] = { kind: "loading", period, progress };
            this.emit();
          }, this.abort.signal);
          this.failures.delete(key);
        }
      }
      if (!this.available() || this.abort.signal.aborted) { this.dirty = true; return; }
      if (status.kind === "missing" && this.failures.has(key)) status = { ...status, kind: "error", message: this.failures.get(key) };
      this.states[type] = status;
    } catch (error) {
      const message = error instanceof Error ? error.message : "暂时无法整理回顾，请重试";
      this.failures.set(key, message);
      if (this.available()) this.states[type] = { kind: "error", period, message };
    }
    if (this.available()) this.emit();
  }
  async retry(type: ReportType) {
    if (this.flight !== null) await this.flight;
    if (!this.available()) { this.dirty = true; return; }
    if (this.flight !== null) return this.flight;
    this.abort = new AbortController();
    this.host.reportCoordinator.clearSourceCaches();
    this.flight = this.load(type, true).finally(() => { this.flight = null; });
    await this.flight;
  }
  visible(type: ReportType, state: any) {
    const receipt = this.host.reportReceipts[`${type}:${state.period.start}`];
    if (!receipt || receipt.revision !== this.revision(state)) return true;
    return !receipt.read && receipt.laterUntil <= localDateString(this.now());
  }
  private revision(state: any) { return `${state.file?.path ?? ""}|${state.generatedAt ?? ""}`; }
  async later(type: ReportType, state: any) {
    await this.saveReceipt(`${type}:${state.period.start}`, {
      revision: this.revision(state), read: false, laterUntil: localDateString(addLocalDays(this.now(), 1))
    });
  }
  async markRead(type: ReportType, start: string, path: string, generatedAt: string) {
    const key = `${type}:${start}`;
    const revision = `${path}|${generatedAt ?? ""}`;
    if (this.host.reportReceipts[key]?.read && this.host.reportReceipts[key]?.revision === revision) return;
    await this.saveReceipt(key, { revision, read: true, laterUntil: "" });
  }
  private async saveReceipt(key: string, receipt: Receipt) {
    const previous = this.host.reportReceipts;
    const next = normalizeReportReceipts({ ...previous, [key]: receipt });
    this.host.reportReceipts = next;
    try { await this.host.persist(); }
    catch (error) {
      if (this.host.reportReceipts === next) this.host.reportReceipts = previous;
      throw error;
    }
    this.emit();
  }
}

/** Mount only in unlocked reading surfaces; removeChild on rerender releases subscriptions and timer. */
export class ReportDeliveryCard extends Component {
  constructor(private host: any, private container: HTMLElement) { super(); }
  onload() {
    this.register(this.host.reportDelivery.subscribe(() => this.render()));
    const win = this.container.ownerDocument.defaultView;
    if (win) {
      const timer = win.setInterval(() => {
        if (this.container.isConnected && !this.container.ownerDocument.hidden) void this.host.reportDelivery.check();
      }, 60000);
      this.register(() => win.clearInterval(timer));
    }
    this.render();
    void this.host.reportDelivery.check();
  }
  render() {
    this.container.empty();
    if (this.host.unloading || !this.host.isPrivacyUnlocked()) return;
    const service: ReportDelivery = this.host.reportDelivery;
    for (const type of ["weekly", "monthly"] as const) {
      const state = service.states[type];
      if (!state || !service.visible(type, state)) continue;
      const ready = state.kind === "ready" || state.kind === "stale";
      const days = Number(state.source?.stats?.days) || 0;
      if (state.kind === "insufficient" && days === 0) continue;
      const label = type === "weekly" ? "上周" : "上月";
      const card = this.container.createEl("section", { cls: "mind-trace-delivery-card", attr: { "aria-label": `${label}回顾` } });
      const meta = card.createDiv({ cls: "mind-trace-delivery-meta" });
      meta.createEl("h2", { text: `${label}回顾` });
      meta.createEl("p", { cls: "mind-trace-delivery-period", text: type === "weekly" ? `${state.period.start.slice(5).replace("-", "/")}–${state.period.end.slice(5).replace("-", "/")}` : state.period.start.slice(0, 7).replace("-", " / ") });
      const copy = card.createDiv({ cls: "mind-trace-delivery-preview" });
      if (ready) card.addClass("is-ready");
      if (state.kind === "loading") {
        readingStatus(copy, state.progress?.title || "正在核对记录…", true);
      } else if (state.kind === "error") {
        copy.createEl("p", { cls: "mind-trace-delivery-copy", text: "这份回顾暂时没能整理好。", attr: { role: "alert" } });
        problemDetails(copy, state.message);
      } else {
        const text = ready ? state.summary || "回顾已保存，可以打开阅读。" :
          state.kind === "insufficient" ? `这次先回看原日记。完整回顾需要 ${state.minimum} 个记录日。` :
          state.kind === "unconfigured" ? "配置日记使用的模型后，即可整理回顾。" : "已有足够记录，可以整理一份回顾。";
        copy.createEl("p", { cls: "mind-trace-delivery-copy", text });
      }
      if (state.kind === "missing" || state.kind === "error") copy.createEl("p", { cls: "mind-trace-delivery-note", text: "整理时会发送日记正文、自评、事件及相关历史线索给当前模型，缺失的事件会补写回原日记。" });
      if (state.kind === "stale") copy.createEl("p", { cls: "mind-trace-delivery-note", text: state.preview ? "这是之前保存的预览，可在「回顾」中补成完整回顾。" : "日记已有变化，可在「回顾」中更新。" });
      const actions = card.createDiv({ cls: "mind-trace-delivery-actions" });
      let failure: HTMLElement | undefined;
      const action = (label: string, run: () => any) => {
        const button = actions.createEl("button", { text: label, attr: { type: "button" } });
        button.addEventListener("click", () => {
          if (!card.isConnected || !this.host.isPrivacyUnlocked()) return;
          button.disabled = true;
          failure?.remove();
          Promise.resolve().then(run).catch(error => {
            if (!card.isConnected || !this.host.isPrivacyUnlocked()) return;
            failure?.remove();
            failure = copy.createDiv({ attr: { role: "alert" } });
            failure.createSpan({ text: "操作未完成，请重试。" });
            problemDetails(failure, error);
          }).finally(() => { button.disabled = false; });
        });
      };
      if (ready) action(type === "weekly" ? "阅读周记 →" : "阅读月记 →", () => this.host.openWeeklyReportFile(state.file.path));
      if (state.kind === "missing" || state.kind === "error") action(state.kind === "error" ? "重试整理" : "整理回顾", () => service.retry(type));
      if (state.kind === "unconfigured") action("配置模型", () => this.host.openSettings());
      if (state.kind === "insufficient") {
        for (const entry of (state.source?.entries ?? []).slice(-3)) action(entry.date, () => this.host.openJournalDate(entry.date));
      }
      if (state.kind !== "loading") action("明天再看", () => service.later(type, state));
    }
  }
}
