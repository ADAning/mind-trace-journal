import { openSeeingSource } from "./seeing-source";
import { mirrorSuggestionBlock } from "./mirror";
import { Modal, Notice, TFile, setIcon } from "obsidian";
import { normalizeInquiry, type Inquiry } from "./life-review";
import { parseFrontmatter } from "./saved-journal";
import { parseSavedReport } from "./saved-weekly-report-view";
import { JOURNAL_VIEW_TYPE } from "./journal-view";
import { captureInquiryOrigin } from "./mirror-sources";
import { isAnswerReference } from "./answer-reference";
import { SEEING_CHANGES, SEEING_STATUS, forgetSeeingDraft, ownsSeeingDraft, questionForSeeing, readSeeingDraft, rememberSeeingDraft } from "./seeing-history";

/** Opening this dialog only reads local sources. Nothing is generated or saved on dismissal. */
export async function openReportInquiry(plugin, input, response?: { question: string; thought: string; onSubmit: (id: string) => void }) {
  try {
    if (!plugin.isPrivacyUnlocked()) return;
    if (!plugin.isProviderConfigured()) { plugin.openSettings(); return; }
    const file = plugin.app.vault.getAbstractFileByPath(input.reportPath);
    if (!(file instanceof TFile)) throw new Error("没有找到这份报告，请重新打开。");
    const modifiedAt = file.stat.mtime;
    const [content, history] = await Promise.all([plugin.app.vault.cachedRead(file), plugin.historyIndex.load()]);
    plugin.assertOperational();
    if (!plugin.isPrivacyUnlocked()) return;
    if (modifiedAt !== file.stat.mtime) throw new Error("报告已变化，请重新打开。");
    const report = parseSavedReport(content, parseFrontmatter(content, "心迹报告"));
    const origin = captureInquiryOrigin(input, { filePath: file.path, periodStart: report.periodStart, periodEnd: report.periodEnd,
      periodStatus: report.periodStatus, type: report.reportType, report, modifiedAt }, history);
    const text = String(input.text ?? "").trim();
    const question = String(response?.question ?? input.question ?? "").trim() || "关于「" + text.slice(0, 160) + "」，前后两次的处境和想法有什么不同？";
    const draft = normalizeInquiry({ ...questionForSeeing(null, question, "", "question"), origin, understanding: response?.thought ?? "" });
    new InquiryQuestionModal(plugin.app, draft, async inquiry => {
      if (!plugin.isPrivacyUnlocked()) return;
      await plugin.openJournal();
      plugin.assertOperational();
      if (!plugin.isPrivacyUnlocked()) return;
      const view = plugin.app.workspace.getLeavesOfType(JOURNAL_VIEW_TYPE)[0]?.view;
      if (!view?.regenerateObservation) throw new Error("请先打开照见，再从报告继续。");
      if (view.observationGenerating || (view.observationLoading && view.mode === "observation")) throw new Error("照见正在读取或生成，请稍后再试。");
      response?.onSubmit(inquiry.id);
      view.regenerateObservation(false, inquiry);
    }, plugin, text).open();
  } catch (error) {
    new Notice(error instanceof Error ? error.message : "原来的记录无法核对，请重新打开报告。");
  }
}

type RecentEvent = { date: string; filePath: string; eventId: string; fingerprint: string };
type InquiryScope = { noReports?: boolean; selectedEvents?: RecentEvent[] };
type InquiryRequest = Inquiry & { includeRecent: boolean; selectedEvents?: RecentEvent[] };

export class InquiryQuestionModal extends Modal {
  constructor(
    app, private previous: Inquiry | null, private submit: (inquiry: InquiryRequest) => void | Promise<void>,
    private plugin, private reading = "", private initialFocus: Inquiry["focus"] = "question", private seeded = false,
    private requestScope: InquiryScope = {}
  ) { super(app); }
  onOpen() {
    if (this.plugin.trackOperation?.(this) === false || !this.plugin.isPrivacyUnlocked()) { this.close(); return; }
    const origin = this.previous?.origin;
    const continuing = !!this.previous && !origin && !this.seeded;
    this.setTitle(origin ? "照见 · 从回顾继续" : continuing ? "照见 · 用 AI 回看这个问题" : "照见 · 用 AI 回看");
    this.modalEl.addClass("mt-native-dialog", "mt-visit-modal");
    this.contentEl.addClass("mind-trace-inquiry-dialog");
    const focusLabel = this.contentEl.createEl("label", { cls: "mind-trace-inquiry-field" });
    focusLabel.createSpan({ text: "这次想看" });
    const focus = focusLabel.createEl("select", { cls: "dropdown" });
    focus.createEl("option", { value: "changes", text: "看看最近的变化" });
    focus.createEl("option", { value: "question", text: "理解一个具体问题" });
    focus.value = this.previous?.focus ?? this.initialFocus;
    focusLabel.hidden = !!this.previous;
    if (origin) {
      const source = this.contentEl.createEl("aside", { cls: "mind-trace-inquiry-origin" });
      const header = source.createDiv();
      if (this.reading) setIcon(header.createSpan(), "book-open");
      header.createSpan({ text: origin.evidenceDates.join("  ·  ") });
      if (this.reading) source.createEl("p", { text: this.reading });
      source.createEl("small", { text: "仅回看到 " + origin.periodEnd + "，前后记录会一并核对。" });
    }
    const label = this.contentEl.createEl("label", { cls: "mind-trace-inquiry-field" });
    label.createSpan({ text: "我想理解的问题" });
    const question = label.createEl("textarea", { attr: { rows: "3", maxlength: "500", placeholder: "为什么最近一到晚上就什么都不想做？" } });
    if (continuing) label.createEl("small", { text: "可以微调问法，之前的想法仍会保留。想另起话题时请用「新问题」。" });
    const defaultQuestion = SEEING_CHANGES;
    question.value = this.previous?.question ?? (focus.value === "changes" ? defaultQuestion : "");
    let specific = focus.value === "question" ? question.value : "";
    focus.addEventListener("change", () => {
      if (focus.value === "changes") { specific = question.value; question.value = defaultQuestion; }
      else question.value = specific;
      question.focus();
    });
    question.addEventListener("input", () => {
      if (focus.value === "changes" && question.value.trim() !== defaultQuestion) focus.value = "question";
    });
    const options = this.contentEl.createEl("details", { cls: "mind-trace-seeing-context" });
    options.createEl("summary", { text: "我在意的方向（选填）" });
    options.open = !!this.previous?.priorities;
    const direction = options.createEl("label", { cls: "mind-trace-inquiry-field" });
    direction.createSpan({ text: "有什么想一起考虑的？" });
    const priorities = direction.createEl("textarea", { attr: { rows: "2", maxlength: "1000", placeholder: "比如，能说出自己的意见，也能听完对方的话。" } });
    priorities.value = this.previous?.priorities ?? "";
    // Scope belongs to this submission. Never infer consent from the saved inquiry.
    const required = !origin && !!this.requestScope.noReports;
    const provided = origin ? [] : this.requestScope.selectedEvents ?? [];
    const selected = provided.filter(item => !isAnswerReference(item)).map(({ date, filePath, eventId, fingerprint }) =>
      ({ date, filePath, eventId, fingerprint }));
    let recent: HTMLInputElement | undefined;
    let dates: HTMLElement | undefined;
    if (!origin) {
      const area = this.contentEl.createDiv({ cls: "mind-trace-seeing-recent" });
      const toggle = area.createEl("label");
      const description = "mind-trace-recent-" + crypto.randomUUID();
      recent = toggle.createEl("input", { attr: { type: "checkbox", "aria-describedby": description } });
      recent.checked = selected.length > 0;
      toggle.createSpan({ text: "也看看最近 90 天的日记" });
      area.createEl("small", { attr: { id: description }, text: required
        ? "还没有完整的周记或月记。这次只能从近 90 天的日记里选取记录，勾选后才能开始。"
        : "只对这次生效。未勾选时，按已有周记和月记的范围回看。" });
      if (selected.length < provided.length) {
        area.createEl("small", { text: "原话片段仅在本地对照。这次回看只会选用可核对的事件或周月记。" });
      }
      if (selected.length) {
        dates = area.createEl("small", { cls: "mind-trace-seeing-selected", text: "带入的记录 · " + [...new Set(selected.map(s => s.date))].sort().join(" · ") });
      }
    }
    this.contentEl.createEl("small", { text: "日记只选取结构化事件摘要和短原话，不发送日记全文。所选模型还会收到问题、个人想法、记忆修正" +
      (required ? "。" : "和相关回顾。") + "结果会另存一份。" });
    const error = this.contentEl.createDiv({ attr: { role: "alert" } });
    const actions = this.contentEl.createDiv({ cls: "mind-trace-actions" });
    const cancel = actions.createEl("button", { text: "取消", attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    const run = actions.createEl("button", { text: "开始回看", cls: "mod-cta", attr: { type: "button" } });
    let submitting = false;
    const syncScope = () => {
      run.disabled = submitting || (required && !recent?.checked);
      if (dates) dates.hidden = !recent?.checked;
    };
    recent?.addEventListener("change", syncScope);
    syncScope();
    const start = async () => {
      if (submitting || (required && !recent?.checked)) return;
      const text = question.value.trim();
      if (!text) { error.setText("请先写下想理解的问题。"); question.focus(); return; }
      if (!this.plugin.isPrivacyUnlocked()) { this.close(); return; }
      submitting = true;
      syncScope();
      const includeRecent = !origin && !!recent?.checked;
      try {
        const inquiry = questionForSeeing(this.previous, text, priorities.value, focus.value === "changes" ? "changes" : "question");
        await this.submit({ ...inquiry, includeRecent, ...(includeRecent && selected.length ? { selectedEvents: selected } : {}) });
        this.close();
      } catch (e) {
        error.setText(e instanceof Error ? e.message : "暂时无法读取，请稍后重试。");
        submitting = false;
        syncScope();
      }
    };
    run.addEventListener("click", () => void start());
    question.focus();
  }
  cancelFromPlugin() { this.close(); }
  onClose() { this.plugin.untrackOperation?.(this); this.contentEl.empty(); }
}

export function focusSeeingThought(host: HTMLElement) {
  const thought = host.querySelector<HTMLTextAreaElement>("textarea.mind-trace-seeing-thought");
  if (!thought) return;
  const editor = thought.closest?.("details");
  if (editor) editor.open = true;
  thought.focus({ preventScroll: true });
  thought.scrollIntoView({ block: "center" });
}

const attemptStates = { trying: "尝试中", reviewed: "已回看", stopped: "已停止" } as const;

export function renderPastInquiry(host: HTMLElement, inquiry: Inquiry) {
  const block = host.createEl("section", { cls: "mt-visit-past" });
  if (inquiry.understanding) {
    block.createEl("h3", { text: "当时的想法" });
    block.createEl("p", { text: inquiry.understanding });
  }
  if (inquiry.priorities) block.createEl("p", { text: "当时在意的事 · " + inquiry.priorities });
  if (inquiry.attempts.length) block.createEl("h3", { text: "当时的尝试" });
  for (const item of inquiry.attempts) {
    const line = block.createDiv({ cls: "mt-attempt-read" });
    line.createEl("strong", { text: item.action });
    line.createEl("small", { text: attemptStates[item.status] });
    if (item.outcome) line.createEl("p", { text: item.outcome });
  }
}

export function renderInquiry(host: HTMLElement, snapshot, plugin, refreshed: (value) => void,
    onContinue?: (value) => void | Promise<void>, onDirty?: (dirty: boolean) => void) {
  const original = normalizeInquiry(snapshot.inquiry);
  if (!original || plugin.isPrivacyUnlocked?.() === false) return;
  const restored = readSeeingDraft(plugin, snapshot);
  const current = restored.edited;
  const form = host.createEl("form", { cls: "mt-visit-form" });
  const thought = form.createEl("details", { cls: "mt-visit-thought" });
  const thoughtLabel = thought.createEl("summary");
  thoughtLabel.createEl("strong", { text: "我的想法" });
  const pencil = thoughtLabel.createSpan({ cls: "mt-visit-pencil" });
  setIcon(pencil.createSpan({ attr: { "aria-hidden": "true" } }), "pencil-line");
  pencil.createSpan({ text: current.understanding ? "编辑" : "写下想法" });
  thoughtLabel.createSpan({ cls: "mt-visit-fold", text: "收起" });
  thought.open = !!restored.conflict || !!restored.draft &&
    (current.understanding !== original.understanding || current.priorities !== original.priorities);
  const understanding = thought.createEl("textarea", {
    cls: "mind-trace-seeing-thought",
    attr: { "aria-label": "我的想法", rows: "3", maxlength: "2000", placeholder: "这一次，我是怎么想的？" }
  });
  understanding.value = current.understanding;
  const extras = thought.createEl("details", { cls: "mt-visit-priority" });
  extras.createEl("summary", { text: "下次回看时，我在意什么" });
  extras.open = !!restored.draft?.expanded || current.priorities !== original.priorities;
  const priorities = extras.createEl("textarea", { attr: {
    "aria-label": "下次回看时，我在意什么", rows: "2", maxlength: "1000", placeholder: "想特别留意的事，可以写在这里。"
  } });
  priorities.value = current.priorities ?? "";
  const copy = form.createEl("p", { cls: "mt-visit-words", text: current.understanding });
  const list = form.createEl("section", { cls: "mt-attempts" });
  if (current.attempts.length) list.createEl("h3", { text: "我的尝试 · " + current.attempts.length });
  const attempts = current.attempts.map(item => {
    const row = list.createEl("details", { cls: "mt-attempt" });
    const previous = original.attempts.find(old => old.id === item.id);
    row.open = !previous || item.outcome !== previous.outcome || item.status !== previous.status;
    const summary = row.createEl("summary");
    const label = summary.createSpan();
    label.createEl("strong", { text: item.action });
    const excerpt = label.createEl("small", { text: item.outcome });
    const state = summary.createSpan({ cls: "mt-attempt-state", text: attemptStates[item.status] });
    if (item.signal) row.createEl("small", { text: "留意一下 · " + item.signal });
    const field = row.createEl("label");
    field.createSpan({ text: "后来怎么样了" });
    const outcome = field.createEl("textarea", { attr: { "data-mind-trace-focus-key": "visit-outcome-" + item.id, rows: "2", maxlength: "1000", placeholder: "写下这次尝试的结果或感受。" } });
    outcome.value = item.outcome;
    const statusBar = row.createEl("label", { cls: "mt-attempt-status" });
    statusBar.createSpan({ text: "尝试状态" });
    const select = statusBar.createEl("select", { cls: "dropdown", attr: { "aria-label": item.action + " · 尝试状态" } });
    for (const [value,text] of Object.entries(attemptStates)) select.createEl("option", { value, text });
    select.value = item.status;
    outcome.addEventListener("input", () => excerpt.setText(outcome.value));
    select.addEventListener("change", () => state.setText(attemptStates[select.value]));
    return { item, outcome, select };
  });
  const add = list.createEl("details", { cls: "mt-attempt-new" });
  add.open = !!restored.draft?.action;
  const addLabel = add.createEl("summary");
  setIcon(addLabel.createSpan({ attr: { "aria-hidden": "true" } }), "plus");
  addLabel.createSpan({ text: "记一个尝试" });
  const action = add.createEl("textarea", { attr: { rows: "2", maxlength: "1000", "aria-label": "记一个尝试", placeholder: "接下来想试试什么？" } });
  action.value = restored.draft?.action ?? "";
  const result = form.createDiv({ cls: "mt-visit-alert", attr: { role: "status", "aria-live": "polite" } });
  const actions = form.createDiv({ cls: "mt-visit-save" });
  const note = actions.createEl("small");
  const save = actions.createEl("button", { text: "保存修改", cls: "mod-cta", attr: { type: "submit" } });
  const resume = onContinue ? actions.createEl("button", { text: "保存后用 AI 回看", attr: { type: "button" } }) : null;
  const cancel = actions.createEl("button", { text: "放弃修改", attr: { type: "button" } });
  let discardPending = false;
  let draft = restored.draft;
  let saving = false;
  let conflict = restored.conflict;
  const collect = () => normalizeInquiry({ ...current, priorities: priorities.value, understanding: understanding.value,
    attempts: attempts.map(({ item, outcome, select }) => ({ ...item, outcome: outcome.value, status: select.value })) });
  const display = () => {
    copy.setText(understanding.value);
    note.setText(saving ? "正在保存…" : "仅修改这一次回看");
    actions.hidden = !draft || conflict;
    save.disabled = saving || conflict || !draft;
    cancel.disabled = saving || conflict;
    if (resume) resume.disabled = saving || conflict || !draft;
    onDirty?.(!!draft || saving || conflict);
  };
  cancel.addEventListener("click", () => {
    if (saving || conflict || plugin.isPrivacyUnlocked?.() === false) return;
    if (!discardPending) {
      discardPending = true;
      cancel.setText("确认放弃");
      result.setText("再点一次会放弃这次未保存的修改。");
      return;
    }
    forgetSeeingDraft(plugin, draft);
    refreshed(snapshot);
  });

  const remember = () => {
    if (saving || conflict || !form.isConnected || plugin.isPrivacyUnlocked?.() === false) return;
    if (discardPending) {
      discardPending = false;
      cancel.setText("放弃修改");
      result.empty();
    }
    // A second open leaf may still be showing the file as it was when
    // opened. Its stale values must never overwrite the other leaf's draft.
    if (!ownsSeeingDraft(plugin, snapshot, draft)) {
      conflict = true;
      result.empty();
      result.createEl("p", { text: "另一处的草稿已经更新。当前输入仍在上方，请先保留需要的内容。" });
      const reload = result.createEl("button", { text: "放弃这里的输入，重新读取", attr: { type: "button" } });
      reload.addEventListener("click", () => {
        if (plugin.isPrivacyUnlocked?.() !== false) refreshed(snapshot);
      });
      display();
      return;
    }
    draft = rememberSeeingDraft(plugin, snapshot, original, collect(), action.value, extras.open);
    display();
  };
  const fields = form.querySelectorAll<HTMLTextAreaElement | HTMLSelectElement>("textarea, select");
  if (conflict) {
    fields.forEach(field => field.disabled = true);
    result.createEl("p", { text: "其他位置也改了这些内容。请先核对，草稿仍在上方。" });
    const compare = result.createEl("details");
    compare.createEl("summary", { text: "查看文件里保存的内容" });
    for (const text of [original.understanding, original.priorities, SEEING_STATUS[original.status],
      ...original.attempts.map(item => [item.action, item.outcome].filter(Boolean).join(" · "))]) {
      if (text) compare.createEl("p", { text });
    }
    if (current.attempts.length === original.attempts.length) {
      const keep = result.createEl("button", { text: "保留草稿继续编辑", attr: { type: "button" } });
      keep.addEventListener("click", () => {
        conflict = false;
        fields.forEach(field => field.disabled = false);
        result.empty();
        remember();
      });
    }
    const discard = result.createEl("button", { text: "放弃草稿，读取文件内容", attr: { type: "button" } });
    discard.addEventListener("click", () => {
      forgetSeeingDraft(plugin, draft);
      refreshed(snapshot);
    });
  }
  display();
  form.addEventListener("input", remember);
  form.addEventListener("change", remember);
  extras.addEventListener("toggle", () => {
    if (draft && !saving && !conflict && form.isConnected && ownsSeeingDraft(plugin, snapshot, draft))
      draft.expanded = extras.open;
  });
  const commit = async (again: boolean) => {
    if (saving || conflict || !form.isConnected || plugin.isPrivacyUnlocked?.() === false) return;
    remember();
    if (conflict || !draft) return;
    const pending = draft;
    result.empty();
    saving = true;
    display();
    fields.forEach(field => field.disabled = true);
    let updated = snapshot;
    try {
      if (pending) {
        const now = new Date().toISOString();
        const next = structuredClone(pending.edited);
        for (const attempt of next.attempts) {
          const previous = original.attempts.find(row => row.id === attempt.id);
          if (!previous) throw new Error("这条尝试已在其他地方更改，请先核对。");
          if (attempt.status !== previous.status || attempt.outcome !== previous.outcome) attempt.reviewedAt = now;
        }
        if (pending.action.trim()) {
          next.attempts.push({ id: "attempt-" + crypto.randomUUID(), action: pending.action.trim(), startedAt: now, outcome: "", reviewedAt: "", status: "trying" });
        }
        updated = await plugin.observationRepository.updateCurrentInquiry(snapshot.filePath, next, original);
        forgetSeeingDraft(plugin, pending);
        draft = null;
        if (plugin.isPrivacyUnlocked?.() === false) return;
        refreshed(updated);
        new Notice("这次回看已更新");
      }
      if (again && plugin.isPrivacyUnlocked?.() !== false) await onContinue?.(updated);
    } catch (error) {
      if (plugin.isPrivacyUnlocked?.() === false) return;
      const message = error instanceof Error ? error.message : "保存失败，草稿已保留。";
      if (form.isConnected) result.setText(message);
      else new Notice(message);
    } finally {
      saving = false;
      fields.forEach(field => field.disabled = false);
      display();
    }
  };
  form.addEventListener("submit", event => { event.preventDefault(); void commit(false); });
  resume?.addEventListener("click", () => void commit(true));
}

export function renderMirrorSuggestions(host, snapshot, plugin, refreshed) {
  const suggestions = snapshot.analysis?.mirror?.suggestions ?? [];
  if (!suggestions.length || !snapshot.inquiry) return;
  const section = host.createEl("details", { cls: "mt-visit-suggestions" });
  section.createEl("summary", { text: "如果还想试一试 · " + suggestions.length + " 条建议" });
  section.createEl("p", { text: "加入「我的尝试」后，可以随时记录结果或停下来。" });
  const original = normalizeInquiry(snapshot.inquiry);
  for (const suggestion of suggestions) {
    const card = section.createEl("article", { cls: "mt-visit-suggestion" });
    card.createEl("h4", { text: suggestion.action });
    card.createEl("p", { text: suggestion.reason });
    const evidence = (snapshot.evidence ?? []).filter(item => suggestion.evidenceRefs.includes(item.id));
    mirrorDates(card, plugin, evidence, "建议依据");
    if (suggestion.signal) card.createEl("p", { text: "回看时留意 · " + suggestion.signal });
    if (suggestion.reflectionQuestion) card.createEl("p", { text: "问问自己 · " + suggestion.reflectionQuestion });
    const adopted = original.attempts.find(item => item.action === suggestion.action);
    const dismissed = original.dismissedSuggestions.includes(suggestion.action);
    const blocked = mirrorSuggestionBlock(snapshot, suggestion, plugin.app.vault);
    const status = card.createEl("p", { attr: { role: "status", "aria-live": "polite" } });
    status.textContent = adopted ? `已加入自己的尝试${adopted.outcome ? `：${adopted.outcome}` : ""}` : dismissed ? "已标记不适合，可以重新考虑。" : blocked;
    if (adopted || (blocked && !dismissed)) continue;
    const controls = card.createDiv({ cls: "mt-visit-actions" });
    for (const [label, decision] of (dismissed ? [["重新考虑", "restore"]] : [["加入我的尝试", "adopt"], ["不适合我", "dismiss"]])) {
      const button = controls.createEl("button", { text: label, attr: { type: "button" } });
      button.addEventListener("click", async () => {
        if (button.disabled || !button.isConnected || !plugin.isPrivacyUnlocked()) return;
        if (readSeeingDraft(plugin, snapshot).draft) {
          status.textContent = "请先保存或放弃上面未完成的修改。";
          return;
        }
        controls.querySelectorAll("button").forEach(item => item.disabled = true);
        try {
          const next = normalizeInquiry(original);
          if (decision === "adopt") next.attempts.push({ id: `attempt-${Date.now()}`, action: suggestion.action, startedAt: new Date().toISOString(), outcome: "", reviewedAt: "", status: "trying", signal: suggestion.signal, sourceSuggestionId: `${snapshot.id}:${suggestion.id}` });
          else if (decision === "dismiss") next.dismissedSuggestions.push(suggestion.action);
          else next.dismissedSuggestions = next.dismissedSuggestions.filter(action => action !== suggestion.action);
          const updated = await plugin.observationRepository.updateCurrentInquiry(snapshot.filePath, next, original, current => {
            if (decision !== "adopt") return;
            const latest = current.analysis.mirror.suggestions.find(item => item.id === suggestion.id);
            if (!latest || JSON.stringify(latest) !== JSON.stringify(suggestion)) throw new Error("建议已发生变化，请重新打开照见。");
            const reason = mirrorSuggestionBlock(current, latest, plugin.app.vault);
            if (reason) throw new Error(reason);
          });
          if (plugin.isPrivacyUnlocked() && host.isConnected) refreshed(updated);
        } catch (error) {
          status.textContent = error instanceof Error ? error.message : String(error);
          controls.querySelectorAll("button").forEach(item => item.disabled = false);
        }
      });
    }
  }
}


function mirrorDates(host: HTMLElement, plugin, sources, label: string) {
  if (!sources.length) return;
  const dates = host.createDiv({ cls: "mt-visit-dates" });
  const seen = new Set<string>();
  for (const item of [...sources].sort((a,b) => a.date.localeCompare(b.date))) {
    const key = JSON.stringify([item.date, item.filePath, item.eventId || item.sourceId || item.id]);
    if (seen.has(key)) continue;
    seen.add(key);
    const description = "查看" + label + "的日记 " + item.date + (item.title ? " · " + item.title : "");
    const link = dates.createEl("button", { text: item.date.replaceAll("-", "."), attr: { type: "button", "aria-label": description, title: description } });
    setIcon(link.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
    link.addEventListener("click", () => void openSeeingSource(plugin, item));
  }
}

export function renderMirrorOrigins(host, snapshot, plugin) {
  const origin = snapshot.inquiry?.origin;
  if (!origin) return;
  const section = host.createEl("aside", { cls: "mt-visit-origin" });
  setIcon(section.createSpan({ attr: { "aria-hidden": "true" } }), "book-open");
  section.createSpan({ text: "从回顾继续 · 截至 " + origin.periodEnd });
  mirrorDates(section, plugin, origin.sources.filter(source => origin.evidenceDates.includes(source.date)), "当时引用");
  if (plugin.app.vault.getAbstractFileByPath(origin.reportPath)?.stat?.mtime !== origin.reportMtime) {
    section.createEl("small", { text: "原报告有变化。请从最新报告重新选取记录。", attr: { role: "status" } });
  }
}

export function renderMirrorComparison(card, snapshot, comparison, plugin) {
  if (!comparison) return;
  const pair = card.createEl("ol", { cls: "mt-visit-comparison", attr: { "aria-label": "前后的记录" } });
  for (const [label, text, refs] of [["此前", comparison.before, comparison.beforeRefs], ["后来", comparison.now, comparison.nowRefs]]) {
    const part = pair.createEl("li");
    const line = part.createDiv();
    line.createEl("strong", { text: label });
    mirrorDates(line, plugin, (snapshot.evidence ?? []).filter(item => refs.includes(item.id)), label);
    part.createEl("p", { text });
  }
  const claim = snapshot.analysis.claims.find(row => row.key === comparison.claimKey);
  const seen = new Set([claim?.statement, comparison.before, comparison.now, snapshot.analysis.summary].map(value => value?.trim()));
  for (const value of [comparison.meaning, comparison.context, comparison.growth]) {
    if (!value?.trim() || seen.has(value.trim())) continue;
    seen.add(value.trim());
    card.createEl("p", { cls: "mt-visit-reading", text: value });
  }
}
