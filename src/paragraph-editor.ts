import { writingActions, writingDialog, writingField } from "./writing-dialog";
import { quickDateLabel } from "./record-date";
import { Modal, setIcon } from "obsidian";
import { paragraphTargets, reviseParagraph, type ParagraphEdit } from "./paragraph-edit";
import type { ReadingChange } from "./journal-reading";

type Save = (change: ReadingChange) => Promise<void>;
type Target = Pick<ParagraphEdit, "start" | "before">;

class ParagraphEditor extends Modal {
  private closed = false;
  constructor(private host: any, private source: string, private session: any, private target: Target,
      private day: string, private save: Save) { super(host.app); }

  cancelFromPlugin() { this.close(); }
  onClose() {
    this.closed = true;
    this.host.untrackOperation(this);
    this.contentEl.empty();
  }
  onOpen() {
    if (!this.host.isPrivacyUnlocked() || !this.host.trackOperation(this)) { this.close(); return; }
    this.modalEl.addClass("mt-revise-modal");
    const root = writingDialog(this, "修改这一段", "pencil-line", this.host.settings.journalRuledLines !== false);
    const { before } = this.target;
    const original = root.createEl("details", { cls: "mt-revise-original" });
    const summary = original.createEl("summary");
    const day = summary.createSpan({ cls: "mt-note-day" });
    setIcon(day.createSpan({ attr: { "aria-hidden": "true" } }), "calendar-days");
    day.createEl("time", { text: quickDateLabel(this.day), attr: { datetime: this.day } });
    const compare = summary.createSpan({ cls: "mt-note-compare" });
    const label = compare.createSpan({ text: "对照原文" });
    setIcon(compare.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-down");
    original.addEventListener("toggle", () => label.setText(original.open ? "收起原文" : "对照原文"));
    original.createEl("p", { text: before });
    const input = writingField(root, "修改段落", before);
    const info = root.createDiv({ cls: "mt-quick-status", attr: { role: "status" } });
    const error = root.createDiv({ cls: "mt-revise-error", attr: { role: "alert" } });
    const { cancel, submit: accept } = writingActions(this, input, "保存修改", () => void submit());
    const sync = () => {
      const change = { ...this.target, after: input.value };
      accept.disabled = true;
      error.empty();
      info.empty();
      try {
        const plan = reviseParagraph(this.source, this.session, change);
        accept.disabled = plan.diary === this.session.diary;
        const warning = plan.highlights.filter(h => h.pending).length;
        info.setText((plan.paired ? "对应的原始回答会同步修改。" : "只改正文，原始问答和事件保留。") +
          "保存前会保留旧版。" + (warning ? "修改后有 " + warning + " 处划线需要重新定位。" : ""));
      } catch (e) { error.setText(e instanceof Error ? e.message : "暂时无法核对这一段。"); }
    };
    const submit = async () => {
      if (this.closed || accept.disabled || !this.host.isPrivacyUnlocked()) return;
      input.disabled = cancel.disabled = accept.disabled = true;
      try {
        await this.save({ paragraph: { ...this.target, after: input.value } });
        if (!this.closed) this.close();
      } catch (e) {
        if (this.closed) return;
        input.disabled = cancel.disabled = accept.disabled = false;
        error.setText(e instanceof Error ? e.message : "暂时无法保存，修改的文字仍在这里。");
      }
    };
    input.addEventListener("input", sync);
    sync();
    input.focus();
    input.setSelectionRange(before.length,before.length);
  }
}

// CSS places the pen in the indent or the page margin. No text nodes are
// added, so paragraph wrapping, selection and evidence offsets stay put.
export function mountParagraphEditing(root: HTMLElement, plugin, source: string, day: string, session, save: Save) {
  const reader = root.querySelector<HTMLElement>(".mind-trace-saved-diary");
  if (!reader || !session.diary) return;
  const rows = Array.from(reader.querySelectorAll<HTMLElement>(":scope > p"));
  const targets = paragraphTargets(session, rows.map(p => p.textContent ?? ""));
  const buttons: HTMLButtonElement[] = [];
  for (const [i, row] of rows.entries()) {
    const target = targets[i];
    if (!target) continue;
    const pen = row.createEl("button", { cls: "mt-paragraph-pen", attr: {
      type: "button", "aria-label": "修改第 " + (i + 1) + " 段", title: "修改这一段" } });
    setIcon(pen, "pencil-line");
    pen.addEventListener("click", () => {
      if (reader.isConnected && plugin.isPrivacyUnlocked()) new ParagraphEditor(plugin,source,session,target,day,save).open();
    });
    buttons.push(pen);
  }
  if (!buttons.length) return;
  const menu = root.querySelector<HTMLElement>(".mind-trace-saved-header-actions");
  if (!menu) return;
  const edit = menu.createEl("button", { cls: "mt-revise-toggle", attr: { type: "button", "aria-pressed": "false" } });
  setIcon(edit.createSpan({ attr: { "aria-hidden":"true" } }), "pencil-line");
  edit.createSpan({ text: "修改正文" });
  menu.prepend(edit);
  edit.addEventListener("click", () => {
    const on = reader.classList.toggle("mt-pens-visible");
    edit.setAttribute("aria-pressed", String(on));
    if (on) {
      root.querySelector<HTMLButtonElement>(".mt-reader-toggle[aria-expanded=true]")?.click();
      buttons[0].focus();
    }
  });
}
