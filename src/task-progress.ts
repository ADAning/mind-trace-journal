import { setIcon } from "obsidian";
import { waitingBoat } from "./page-feedback";

type Step = { title: string; detail: string; stage: number; total: number; current?: number; count?: number };
type Action = { label: string; run: () => void };

// Share one stack per Obsidian window. A progress row can move between the
// page and this stack without starting a second job or losing the abort signal.
export class GenerationProgress {
  private readonly root: HTMLElement;
  private inline = false;
  private step?: HTMLElement;
  private position?: HTMLElement;
  private rail?: HTMLElement;
  private sequence?: HTMLElement;
  private detail?: HTMLElement;
  private elapsed?: HTMLElement;
  private expanded = false;

  constructor(private doc: Document, private target: () => HTMLElement | null, private stages: string[] = []) {
    this.root = doc.defaultView.createDiv({ cls: "mt-task-view" });
  }

  private move(parent?: HTMLElement) {
    const previous = this.root.parentElement;
    if (parent && previous !== parent) parent.append(this.root);
    if (!parent) this.root.remove();
    if (previous?.classList.contains("mt-task-dock") && !previous.childElementCount) previous.remove();
  }

  private dock() {
    this.inline = false;
    const stack = this.doc.body.querySelector<HTMLElement>(":scope > .mt-task-dock") ??
      this.doc.body.createDiv({ cls: "mind-trace-surface mt-task-dock" });
    this.move(stack);
  }

  // A reading page can be redrawn while a model is answering. Only reattach
  // to the same period/file. A hidden tab should leave a reachable cancel link.
  attach() {
    const target = this.target();
    if (!target?.isConnected || target.ownerDocument !== this.doc) return false;
    this.move(target);
    this.inline = true;
    return this.root.getClientRects().length > 0;
  }

  lostPage() {
    return this.inline && (!this.root.isConnected || !this.root.getClientRects().length) && !this.attach();
  }

  private line(phase: "running" | "success" | "error", title: string) {
    this.root.empty();
    this.root.dataset.phase = phase;
    const row = this.root.createDiv({ cls: "mt-task-row" });
    if (phase === "running") waitingBoat(row);
    else setIcon(row.createSpan({ cls: "mt-task-mark", attr: { "aria-hidden": "true" } }), phase === "success" ? "check" : "circle-alert");
    const copy = row.createDiv({ cls: "mt-task-copy", attr: { role: phase === "error" ? "alert" : "status", "aria-atomic": "true" } });
    this.step = copy.createSpan({ cls: "mt-task-step", text: title });
    const actions = row.createDiv({ cls: "mt-task-actions" });
    return { copy, actions };
  }

  private button(host: HTMLElement, label: string, run: () => void) {
    const button = host.createEl("button", { cls: "mt-task-link", text: label, attr: { type: "button" } });
    button.addEventListener("click", run);
    return button;
  }

  running(heading: string, minimized: boolean, toggle: () => void, cancel: () => void) {
    const { copy, actions } = this.line("running", heading);
    this.root.toggleClass("is-compact", minimized);
    this.position = copy.createSpan({ cls: "mt-task-position" });
    let activity: HTMLElement | undefined;
    if (minimized) {
      this.button(actions, "展开", toggle).setAttribute("aria-label", "展开任务进度");
    } else {
      this.rail = this.root.createDiv({ cls: "mt-task-rail", attr: { "aria-hidden": "true" } });
      const notes = this.root.createDiv({ cls: "mt-task-notes" });
      this.detail = notes.createDiv();
      this.elapsed = notes.createSpan({ cls: "mt-task-elapsed", attr: { "aria-hidden": "true" } });
      activity = notes.createDiv({ cls: "mind-trace-llm-inline-status" });
      if (this.stages.length > 1) {
        this.sequence = notes.createEl("ol", { cls: "mt-task-sequence", attr: { "aria-label": "处理步骤" } });
        for (const stage of this.stages) this.sequence.createEl("li", { text: stage });
      }
      const sync = () => {
        notes.hidden = !this.expanded;
        details.setAttribute("aria-expanded", String(this.expanded));
        details.setText(this.expanded ? "收起" : "详情");
      };
      const details = this.button(actions, "详情", () => { this.expanded = !this.expanded; sync(); });
      sync();
      this.button(actions, "后台继续", toggle);
    }
    this.button(actions, minimized ? "取消" : "取消任务", cancel).setAttribute("aria-label", "取消任务");
    if (minimized || !this.attach()) this.dock();
    return activity;
  }

  update(progress: Step, elapsedSeconds: number) {
    const { stage, total, current, count, title, detail } = progress;
    const small = this.root.hasClass("is-compact");
    const numbered = total > 1;
    const set = (el: HTMLElement | undefined, value: string) => {
      if (el && el.textContent !== value) el.textContent = value;
    };
    set(this.position, numbered ? `${stage} / ${total}` : "");
    if (small) return;
    if (numbered && title) set(this.step, title);
    set(this.detail, current != null && count != null ? `${detail}（${current}/${count}）` : detail);
    set(this.elapsed, `已用 ${elapsedSeconds} 秒`);
    if (!this.rail || !numbered) return;
    if (this.rail.childElementCount === total && this.rail.dataset.step === String(stage)) return;
    this.rail.dataset.step = String(stage);
    if (this.rail.childElementCount !== total) {
      this.rail.empty();
      for (let i = 0; i < total; i++) this.rail.createSpan();
    }
    Array.from(this.rail.children).forEach((item, i) => {
      item.classList.toggle("is-done", i + 1 < stage);
      item.classList.toggle("is-current", i + 1 === stage);
      const label = this.sequence?.children[i];
      if (i + 1 === stage) label?.setAttribute("aria-current", "step");
      else label?.removeAttribute("aria-current");
    });
  }

  result(phase: "success" | "error", title: string, action: Action | undefined, close: () => void) {
    const { actions } = this.line(phase, title);
    this.root.addClass("is-compact");
    if (action) this.button(actions, action.label, action.run);
    const dismiss = this.button(actions, "", close);
    dismiss.setAttribute("aria-label", "关闭任务提示");
    setIcon(dismiss, "x");
    this.dock();
  }

  close() { this.move(); }
}
