import { problemSummary, readingProblem, readingStatus } from "./page-feedback";
import { Modal } from "obsidian";
import { commitReportRegeneration, orderRegenerationTargets, prepareReportRegeneration, scanRegenerationTargets } from "./report-regeneration";

/** One review at a time: committed weeks become available before generating months. */
export class ReportRegenerationModal extends Modal {
  private controller = new AbortController();
  private queue: any[] = [];
  private completed = 0;
  private closed = false;
  private busy = false;
  private draft: Awaited<ReturnType<typeof prepareReportRegeneration>> | null = null;
  constructor(private host: any, private initialPath?: string) { super(host.app); }
  onOpen() {
    this.modalEl.addClass("mt-native-dialog", "mind-trace-report-regeneration");
    this.host.activeOperations.add(this);
    this.titleEl.setText("按最新标准重新生成周记／月记");
    this.host.lifecycleAbortController?.signal.addEventListener("abort", this.closeForPrivacy, { once: true });
    void this.scan();
  }
  cancelFromPlugin = () => this.close();
  private closeForPrivacy = () => this.close();
  onClose() {
    this.host.activeOperations.delete(this);
    this.closed = true; this.controller.abort(); this.draft = null;
    this.host.lifecycleAbortController?.signal.removeEventListener("abort", this.closeForPrivacy);
    this.contentEl.empty();
  }
  private valid() { return !this.closed && !this.controller.signal.aborted && this.host.isPrivacyUnlocked() && !this.host.unloading; }
  private async scan() {
    if (!this.valid()) return;
    const el = this.contentEl;
    el.empty();
    readingStatus(el, "正在查找周记与月记…", true);
    try {
      this.host.assertOperational();
      const { targets, errors } = await scanRegenerationTargets(this.app);
      if (!this.valid()) return;
      el.empty();
      el.createEl("p", { cls: "mt-regenerate-intro", text: "先整理周记，再整理月记。每篇确认替换后才写回原路径，旧文自动备份。" });
      el.createEl("p", { cls: "mt-regenerate-note", text: "当前模型会读取这些周期已保存的日记正文、自评、事件和切片，可能先补全缺失的日记事件。不会逐字重发全部问答。" });
      if (errors.length) {
        readingProblem(el, { title: `有 ${errors.length} 份回顾暂时无法读取`, error: errors.join("\n"), inline: true,
          retry: targets.length ? undefined : () => this.scan() });
      }
      if (!targets.length) {
        if (!errors.length) el.createEl("p", { text: "没有找到可重新生成的周记或月记。" });
        return;
      }
      const filters = el.createDiv({ cls: "mt-regenerate-filters", attr: { role: "group", "aria-label": "按日期选择周记和月记" } });
      const from = filters.createEl("input", { attr: { type: "date", "aria-label": "起始日期" } });
      filters.createSpan({ text: "至" });
      const to = filters.createEl("input", { attr: { type: "date", "aria-label": "截止日期" } });
      const selectOld = filters.createEl("button", { text: "选中范围内待更新记录" });
      const selected = new Set<string>(this.initialPath ? [this.initialPath] : []);
      const count = el.createDiv({ cls: "mt-regenerate-count", attr: { "aria-live": "polite" } });
      const rows = el.createDiv({ cls: "mt-regenerate-list" });
      const visible = () => targets.filter(t => (!from.value || t.period.end >= from.value) && (!to.value || t.period.start <= to.value));
      const render = () => {
        rows.empty();
        const records = visible();
        const recount = () => count.setText(records.length
          ? `范围内 ${records.length} 份 · 已选 ${records.filter(item => selected.has(item.path)).length} 份`
          : "这个日期范围内没有周记或月记。");
        recount();
        for (const item of records) {
          const label = rows.createEl("label", { cls: "mind-trace-memory-evidence" });
          const input = label.createEl("input", { attr: { type: "checkbox" } }); input.checked = selected.has(item.path);
          const copy = label.createSpan();
          copy.createEl("strong", { text: `${item.period.type === "weekly" ? "周记" : "月记"} · ${item.period.start} — ${item.period.end}` });
          copy.createEl("small", { text: item.path });
          label.createSpan({ cls: item.outdated ? "is-pending" : "", text: item.outdated ? "可更新" : "已是最新" });
          input.addEventListener("change", () => {
            if (input.checked) selected.add(item.path);
            else selected.delete(item.path);
            recount();
          });
        }
      };
      from.addEventListener("change", render); to.addEventListener("change", render);
      selectOld.addEventListener("click", () => { selected.clear(); visible().filter(t => t.outdated).forEach(t => selected.add(t.path)); render(); });
      render();
      const message = el.createEl("p", { attr: { role: "status" } });
      const start = el.createEl("button", { text: "生成选中记录的草稿", cls: "mod-cta" });
      start.addEventListener("click", () => {
        if (from.value && to.value && from.value > to.value) { message.setText("起始日期不能晚于截止日期。"); return; }
        this.queue = orderRegenerationTargets(visible().filter(t => selected.has(t.path)));
        if (!this.queue.length) { message.setText("请至少选择一份记录。"); return; }
        void this.next();
      });
    } catch (error) {
      if (!this.valid()) return;
      el.empty();
      readingProblem(el, { title: "暂时无法查找周记与月记", inline: true, error, retry: () => this.scan() });
    }
  }
  private async next() {
    if (!this.valid() || this.busy) return;
    this.draft = null;
    const el = this.contentEl; el.empty();
    if (!this.queue.length) { el.createEl("p", { text: `已完成 ${this.completed} 份替换。未确认的记录未替换。` }); return; }
    this.busy = true;
    el.createEl("p", { text: `已完成 ${this.completed} 份，待处理 ${this.queue.length} 份；当前：${this.queue[0].path}` });
    const area = el.createDiv();
    const progress = readingStatus(area, "正在准备这份回顾…", true);
    const cancel = el.createEl("button", { text: "取消并关闭", cls: "mt-care-link" });
    cancel.addEventListener("click", () => this.close());
    try {
      this.draft = await prepareReportRegeneration(this.host, this.queue[0].path, this.controller.signal, text => { if (this.valid()) progress.setText(text); });
      if (!this.valid()) { this.draft = null; return; }
      this.preview();
    } catch (e) {
      if (!this.valid()) return;
      area.empty();
      cancel.setText("关闭");
      readingProblem(area, {
        title: "这份回顾的草稿没有生成", inline: true, error: e,
        actions: [
          { text: "重试当前记录", icon: "refresh-cw", run: () => this.next() },
          { text: "跳过，继续下一份", icon: "skip-forward", run: () => { this.queue.shift(); return this.next(); } }
        ]
      });
    } finally { this.busy = false; }
  }
  private preview() {
    const draft = this.draft; if (!draft) return;
    const el = this.contentEl; el.empty();
    el.createEl("p", { cls: "mt-regenerate-intro", text: draft.target.path });
    el.createEl("p", { cls: "mt-regenerate-note", text: "旧文中手动修改的内容可能无法自动识别。请对照原文，将需要保留的结语或批注放入「我的补记」。" });
    const comparison = el.createDiv({ cls: "mt-regenerate-comparison" });
    for (const [heading, text] of [["原文", draft.original], ["新草稿", draft.rendered]]) {
      const details = comparison.createEl("details"); details.createEl("summary", { text: heading });
      const area = details.createEl("textarea", { attr: { readonly: "", rows: "14", "aria-label": heading } }); area.value = text;
    }
    const field = el.createEl("label", { cls: "mt-regenerate-notes" });
    field.createEl("strong", { text: "我的补记" });
    field.createSpan({ text: "这里的内容会在下次更新时保留。" });
    const notes = field.createEl("textarea", { attr: { rows: "6", "aria-label": "我的补记" } }); notes.value = draft.notes.replace(/^## 我的补记\s*\n/, "");
    const status = el.createDiv();
    const actions = el.createDiv({ cls: "mind-trace-dialog-actions" });
    const accept = actions.createEl("button", { text: "确认替换此篇并继续", cls: "mod-cta" });
    const skip = actions.createEl("button", { text: "保留原文，跳过此篇" });
    skip.addEventListener("click", () => { this.queue.shift(); void this.next(); });
    accept.addEventListener("click", () => { void (async () => {
      if (this.busy || !this.valid()) return;
      this.busy = true; accept.disabled = true; skip.disabled = true;
      try {
        await commitReportRegeneration(this.host, draft, notes.value);
        this.completed++; this.queue.shift(); this.busy = false;
        if (this.valid()) await this.next();
      } catch (e) {
        if (this.valid()) {
          const fallback = "暂时无法替换这份回顾";
          const title = problemSummary(e, fallback);
          readingProblem(status, { title, inline: true, error: title === fallback ? e : undefined,
            actions: [{ text: "重新读取并生成草稿", icon: "refresh-cw", run: () => this.next() }] });
        }
      } finally { this.busy = false; skip.disabled = false; }
    })(); });
  }
}
