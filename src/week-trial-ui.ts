import { problemSummary, readingProblem, readingStatus } from "./page-feedback";
import { Modal } from "obsidian";
import { completedPeriod, localDateString } from "./date-utils";
import { trialWeek } from "./report-regeneration";

// Compare only the reading text. Do not render embeds, metadata or active links from a draft.
function paper(parent: HTMLElement, title: string, markdown: string) {
  const section = parent.createEl("section", { cls: "mind-trace-trial-paper", attr: { tabindex: "0", "aria-label": title } });
  const label = section.createEl("strong", { text: title });
  const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^## 本周数字\s*\n(?:\|.*\n|\s*\n)*/gm, "")
    .split(/<details>|^## (?:我的补记|本周事件|事件附录)/m)[0];
  for (const line of body.split(/\r?\n/)) {
    const text = line.replace(/^#+\s*/, "").replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\*\*|^>\s?/g, "").trim();
    if (text) section.createEl(line.startsWith("#") ? "h4" : line.startsWith(">") ? "blockquote" : "p", { text });
  }
  return label;
}

export class WeekTrialModal extends Modal {
  private controller = new AbortController();
  constructor(private host: any, private date = completedPeriod("weekly").start) { super(host.app); }
  cancelFromPlugin = () => this.close();
  onClose() {
    this.controller.abort();
    this.host.activeOperations.delete(this);
    this.host.lifecycleAbortController?.signal.removeEventListener("abort", this.cancelFromPlugin);
    this.contentEl.empty();
  }
  onOpen() {
    this.host.activeOperations.add(this);
    this.host.lifecycleAbortController?.signal.addEventListener("abort", this.cancelFromPlugin, { once: true });
    this.modalEl.addClass("mt-native-dialog", "mind-trace-trial");
    this.titleEl.setText("只读试写周记");
    const el = this.contentEl;
    el.createEl("p", { text: "选一周试读。当前模型将读取这周的日记正文、自评、事件、切片和相关历史线索。不会补写事件、保存报告或更新记忆。" });
    const bar = el.createDiv({ cls: "mind-trace-trial-bar" });
    const label = bar.createEl("label", { text: "周内任一天" });
    const date = label.createEl("input", { attr: { type: "date", max: localDateString(new Date()) } });
    date.value = this.date;
    const run = bar.createEl("button", { text: "试写这一周", cls: "mod-cta" });
    const close = bar.createEl("button", { text: "关闭" });
    const status = el.createDiv();
    const results = el.createDiv();
    const reset = () => { results.empty(); status.empty(); };
    date.addEventListener("change", reset);
    close.addEventListener("click", () => this.close());
    const signal = this.controller.signal;
    const active = () => !signal.aborted && this.host.isPrivacyUnlocked() && !this.host.unloading;
    const compare = async () => {
      if (!active() || run.disabled) return;
      reset();
      date.disabled = run.disabled = true;
      close.setText("取消并关闭");
      readingStatus(status, "正在整理这一周的记录…", true);
      try {
        const trial = await trialWeek(this.host, date.value, signal);
        if (!active()) return;
        status.empty();
        const summary = status.createEl("p", { attr: { role: "status" } });
        summary.setText(`${trial.period.start} 至 ${trial.period.end} · ${trial.days} 个记录日 · 请求 ${trial.requests} 次，含修复 ${trial.repairs} 次 · ${(trial.elapsed / 1000).toFixed(1)} 秒`
          + (trial.missing ? ` · ${trial.missing} 篇仅使用现有正文，未补写事件` : ""));
        const grid = results.createDiv({ cls: "mind-trace-trial-columns" });
        if (!trial.original) {
          paper(grid, "试写稿", trial.rendered);
          results.createEl("p", { text: "这一周还没有对应的旧稿。关闭后试写稿即丢弃。" });
        } else {
          const oldFirst = Math.random() < 0.5;
          const left = paper(grid, "甲", oldFirst ? trial.original : trial.rendered);
          const right = paper(grid, "乙", oldFirst ? trial.rendered : trial.original);
          const reveal = results.createEl("button", { text: "查看哪篇是试写稿" });
          reveal.addEventListener("click", () => {
            (oldFirst ? left : right).setText(`原文 · v${trial.oldVersion} · ${trial.oldStandard}`);
            (oldFirst ? right : left).setText("试写稿");
            reveal.remove();
          });
        }
      } catch (error) {
        if (active()) {
          status.empty();
          readingProblem(status, { title: problemSummary(error, "这次试写没有完成"), inline: true, error });
        }
      } finally {
        if (active()) { date.disabled = run.disabled = false; close.setText("关闭"); }
      }
    };
    run.addEventListener("click", () => void compare());
  }
}
