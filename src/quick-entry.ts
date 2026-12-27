import { mountRecordDate, quickDateLabel } from "./record-date";
import { collectMetrics } from "./metrics";
import { writingActions, writingDialog, writingField } from "./writing-dialog";
import { problemDetails, problemSummary, readingProblem } from "./page-feedback";
import { AmbiguousJournal, JournalNeedsCheck } from "./journal-days";
import { Modal, setIcon } from "obsidian";
import { draftEntryDate, localDateString, localTimeString, parseLocalDate } from "./date-utils";
import { createDraft } from "./defaults";
import { draftAt, pendingDrafts } from "./dated-drafts";
import { resolveJournalFolder } from "./paths";
import { showMindTraceNotice } from "./runtime-preamble";

export type QuickAnswer = { kind: "quick"; question: string; answer: string; time: string };
export type QuickTarget = { day: string; path?: string; mtime?: number; readerPath?: string; mode?: "original" | "draft" | "proof" | "append" };

export function quickDestination(host, day: string): QuickTarget["mode"] {
  const draft = draftAt(host, day);
  if (draft?.generated) return "proof";
  return draft && !draft.untouched ? "draft" : "original";
}

export function quickAnswer(value: string, now = new Date()): QuickAnswer {
  const answer = value.replace(/\r\n?/g, "\n").trim();
  if (!answer) throw new Error("先写下一点内容");
  const time = localTimeString(now);
  return { kind: "quick", question: "随手记 · " + time, answer, time };
}

// Quick notes are separate transcript entries. They don't advance the
// guided questions or replace the unsent answer in the editor.
export function addQuickAnswer(state, date: string, note: QuickAnswer) {
  if (!parseLocalDate(date) || date > localDateString(new Date())) throw new Error("记录日期不能晚于今天");
  const prior = draftAt(state, date) ?? { ...createDraft(state.settings), entryDate: date };
  const next = { ...prior, answers: [...prior.answers, note] };
  delete next.untouched;
  if (next.generated) {
    const key = next.proof ? "proof" : "generated";
    const page = next[key];
    next[key] = { ...page, diary: [page.diary, note.answer].filter(Boolean).join("\n\n") };
  }
  if (state.draft && state.draft.entryDate !== date) {
    return { draft: state.draft, otherDrafts: { ...state.otherDrafts, [date]: next } };
  }
  const others = { ...state.otherDrafts };
  delete others[date];
  return { draft: next, otherDrafts: others };
}

export function quickAnswers(draft): QuickAnswer[] {
  return draft.answers.filter(item => item.kind === "quick");
}

export function renderQuickAnswers(host: HTMLElement, draft, edit?: (index: number, item: HTMLElement) => void) {
  const notes = quickAnswers(draft);
  if (!notes.length) return;
  const details = host.createEl("details", { cls: "mt-quick-list" });
  const summary = details.createEl("summary");
  setIcon(summary.createSpan({ attr: { "aria-hidden": "true" } }), "notebook-pen");
  summary.createSpan({ text: `随手记 · ${notes.length} 条` });
  summary.createEl("small", { text: "整理时一起带入" });
  details.open = draft.step === 0;
  for (const note of notes) {
    const row = details.createEl("article");
    row.createEl("time", { text: note.time, attr: { datetime: note.time } });
    const copy = row.createDiv({ cls: "mind-trace-conversation-history-copy" });
    copy.createEl("p", { cls: "mind-trace-conversation-history-answer", text: note.answer });
    if (edit) {
      const button = row.createEl("button", { cls: "mt-record-link", text: "修改", attr: { type: "button" } });
      button.addEventListener("click", () => edit(draft.answers.indexOf(note), row));
    }
  }
}

export class QuickEntryModal extends Modal {
  private userClosed = false;
  constructor(private host: any, private day: string, private readerPath?: string) { super(host.app); }
  cancelFromPlugin() { this.close(); }
  onClose() {
    this.userClosed = true;
    this.host.untrackOperation(this);
    this.contentEl.empty();
  }
  onOpen() {
    const host = this.host;
    if (!host.isPrivacyUnlocked() || !host.trackOperation(this)) { this.close(); return; }
    this.modalEl.addClass("mt-quick-note");
    const area = writingDialog(this, "随手记", "notebook-pen", host.settings.journalRuledLines !== false);
    const header = area.createDiv({ cls: "mt-quick-date" });
    let selectedDay = this.day;
    const calendar = mountRecordDate(header, {
      day: selectedDay, label: quickDateLabel(selectedDay), time: localTimeString(new Date()), disabled: false,
      entries: () => new Set(collectMetrics(host.app).entries.map(item => item.date)),
      drafts: () => new Set(pendingDrafts(host).map(item => draftEntryDate(item))),
      onPick: day => {
        selectedDay = day;
        void choose();
        text.focus();
      }
    });
    this.scope.register([], "Escape", event => {
      if (event.isComposing) return;
      if (calendar.trigger.getAttribute("aria-expanded") === "true") calendar.close();
      else this.close();
      return false;
    });
    const text = writingField(area, "随手记内容");
    text.placeholder = "这一刻，想记下什么？";
    text.addEventListener("focus", () => {
      if (calendar.trigger.getAttribute("aria-expanded") === "true") {
        calendar.close(false);
      }
    });
    const status = area.createDiv({ cls: "mt-quick-status", attr: { role: "status" } });
    const { actions, cancel, submit } = writingActions(this, text, "记下", () => void save());
    const later = actions.createEl("button", { cls: "mt-quick-later", attr: { type: "button" } });
    setIcon(later.createSpan({ attr: { "aria-hidden": "true" } }), "file-pen-line");
    later.createSpan({ text: "留在草稿" });
    actions.prepend(later);
    later.hidden = true;
    let version = 0;
    let target: QuickTarget | null = null;
    const valid = () => !this.userClosed && host.isPrivacyUnlocked() && !host.unloading;
    const report = (e: unknown, fallback: string) => {
      const message = problemSummary(e, fallback);
      status.setText(message);
      if (message === fallback) problemDetails(status, e);
    };
    const choose = async () => {
      const id = ++version;
      const day = selectedDay;
      target = null;
      later.hidden = true;
      submit.disabled = true;
      submit.setText("记下");
      if (!parseLocalDate(day) || day > localDateString(new Date())) { status.setText("请选择今天或更早的日期"); return; }
      status.setText("正在检查当天记录…");
      try {
        const readerPath = day === this.day ? this.readerPath : undefined;
        const file = await host.repository.quickEntryFile(resolveJournalFolder(host.settings), day, readerPath);
        if (!valid() || id !== version) return;
        if (file) {
          target = { day, path: file.path, mtime: file.stat.mtime, readerPath, mode: "append" };
          submit.setText("补入日记");
          status.setText("这天已有日记，会把原话补在文末。");
        } else {
          const mode = quickDestination(host, day);
          target = { day, mode };
          later.hidden = mode !== "original";
          submit.setText(mode === "proof" ? "补入校样" : mode === "draft" ? "补入草稿" : "存为日记");
          status.setText(mode === "proof" ? "会把原话补到待保存的正文和问答里。" :
            mode === "draft" ? "这天有草稿，可以回到记录页一起保存。" : "按原话保存，之后还可以补写。");
        }
        submit.disabled = false;
      } catch (e) {
        if (!valid() || id !== version) return;
        if (e instanceof JournalNeedsCheck || e instanceof AmbiguousJournal) report(e, "请先核对当天的记录。");
        if (e instanceof JournalNeedsCheck && !(e instanceof AmbiguousJournal)) {
          const check = status.createEl("button", { cls: "mt-care-link", text: "核对当天日记", attr: { type: "button" } });
          check.addEventListener("click", () => host.openJournalInspection({ day }));
        } else if (e instanceof AmbiguousJournal) {
          const select = status.createEl("button", { cls: "mt-care-link", text: "选择要补写的日记", attr: { type: "button" } });
          select.addEventListener("click", () => host.openJournalInspection({
            day, choose: file => {
              if (!valid() || id !== version || day !== selectedDay) return;
              target = { day, path: file.path, mtime: file.stat.mtime, readerPath: file.path, mode: "append" };
              status.setText("补到 " + file.path);
              submit.disabled = false;
              submit.setText("补入这篇");
              text.focus();
            }
          }));
        } else {
          status.empty();
          readingProblem(status, { title: problemSummary(e, "暂时无法核对当天的记录"), error: e, inline: true,
            actions: [{ text: "重新检查", icon: "refresh-cw", run: () => {
              if (valid() && id === version) return choose();
            } }]
          });
        }
      }
    };
    const save = async (asDraft = false) => {
      if (!valid() || !target || submit.disabled || target.day !== selectedDay) return;
      if (!text.value.trim()) { text.focus(); status.setText("先写下一点内容"); return; }
      calendar.close(false);
      const chosen: QuickTarget = asDraft ? { ...target, mode: "draft" } : target;
      calendar.trigger.disabled = text.disabled = cancel.disabled = submit.disabled = later.disabled = true;
      try {
        const note = quickAnswer(text.value);
        await host.saveQuickEntry(chosen, note);
        if (valid()) {
          this.close();
          showMindTraceNotice(chosen.path ? "已补入日记" : chosen.mode === "original" ? "已保存为日记" :
            chosen.mode === "proof" ? "已补入待保存的校样" : "已留在当天草稿");
        }
      } catch (e) {
        if (!valid()) return;
        calendar.trigger.disabled = text.disabled = cancel.disabled = submit.disabled = later.disabled = false;
        await choose();
        if (!valid()) return;
        if (target) report(e, "这次保存没有完成，文字仍在这里。");
        text.focus();
      }
    };
    later.addEventListener("click", () => { if (!later.hidden) void save(true); });
    void choose();
  }
}
