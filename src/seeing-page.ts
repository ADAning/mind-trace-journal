import type { SeeingSource } from "./seeing-context";
import { fileProblem, readingProblem } from "./page-feedback";
import { renderSeeingRecord, visitButton, type SeeingIntent } from "./seeing-record";
import { findMindTraceScroller, openMindTraceOperation } from "./providers";
import { readingOptions } from "./reading-feedback-ui";
import { Notice, setIcon, TFile } from "obsidian";
import { InquiryQuestionModal, openReportInquiry } from "./inquiry-ui";
import { SEEING_STATUS, groupSeeingHistory, readSeeingDraft, activeSeeingFollowup, skipSeeingFollowup, seeingDateText as dateText, questionForSeeing, type SeeingGroup } from "./seeing-history";
import type { verifiedViewpointChanges } from "./evidence";
import type { SeeingDiscovery } from "./seeing-discoveries";
import { isReflection, reflectionLabels } from "./reflection-types";
import { savePersonalThought, saveSeeingFollowup, type ContinueSeeing } from "./seeing-local";
import { openSeeingSource } from "./seeing-source";
import { renderConnection } from "./connection-reading-ui";
import type { SeeingFollowup } from "./seeing-links";

function action(host: HTMLElement, text: string, icon: string, run: () => void, cls = "") {
  const button = host.createEl("button", { cls: "mind-trace-seeing-action" + (cls ? " " + cls : ""), attr: { type: "button" } });
  if (icon) setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), icon);
  button.createSpan({ text });
  button.addEventListener("click", run);
  return button;
}

type ReturnPoint = { selection: "mine" | "discover" | "saved"; path: string; clueId: string };
type Writing = { back?: ReturnPoint; question: string; thought: string; clue?: SeeingDiscovery; previous?: ContinueSeeing; omitted?: Set<string>; busy?: boolean; error?: string };
type Selection = "discover" | "mine" | "saved" | "new";

export function renderSeeingPair(parent: HTMLElement, items, plugin) {
  const list = parent.createEl("ol", { cls: "mind-trace-seeing-pair", attr: { "aria-label": "按时间回看原记录" } });
  for (const item of items) {
    const row = list.createEl("li");
    const source = item.filePath && plugin.app.vault.getAbstractFileByPath(item.filePath);
    if (source instanceof TFile) {
      const button = action(row, item.date, "arrow-up-right", () => void openSeeingSource(plugin, item), "mind-trace-seeing-date");
      button.setAttribute("aria-label", "回到 " + item.date + " 的日记");
    } else row.createEl("time", { text: item.date });
    row.createEl("p", { text: item.verifiedQuote ? "“" + item.verifiedQuote + "”" : item.text || item.summary });
  }
}

/** One reading surface. Raw diary extracts and unsaved personal writing only live in this view. */
export class SeeingPage {
  selection: Selection = "discover";
  clues: SeeingDiscovery[] = [];
  understandings: SeeingDiscovery[] = [];
  reflections: SeeingDiscovery[] = [];
  comparisons: ReturnType<typeof verifiedViewpointChanges> = [];
  clueId = "";
  warning = "";
  unavailable: SeeingSource[] = [];
  get warningTitle() {
    const labels: Record<SeeingSource, string> = { reports: "往期回顾", questions: "我的问题", diary: "日记线索" };
    return (this.unavailable.map(key => labels[key]).join("、") || "部分记录") + "暂时无法读取";
  }
  hasRecent = false;
  reportsAvailable = true;
  private pending?: { path: string; intent: SeeingIntent };
  writing: Writing | null = null;
  followups = new Map<string, SeeingFollowup>();
  private search = "";
  private awaitingFocus = "";
  private pin = false;


  clear() {
    this.selection = "discover";
    this.clues = [];
    this.understandings = [];
    this.reflections = [];
    this.followups.clear();
    this.search = "";
    this.comparisons = [];
    this.hasRecent = false;
    this.pending = undefined;
    this.reportsAvailable = true;
    this.clueId = "";
    this.writing = null;
    this.unavailable = [];
    this.warning = this.awaitingFocus = "";
    this.pin = false;
    this.submitted = null;
  }

  selectPath(path: string, intent?: SeeingIntent) {
    this.pending = path && intent ? { path, intent } : undefined;
    this.selection = path ? "saved" : "discover";
    this.pin = !!path;
  }

  private choose(view, selection: Selection, path = "") {
    this.pending = undefined;
    if (view.contentEl && (selection === "new" || selection === "saved" || selection !== this.selection))
      findMindTraceScroller(view.contentEl).scrollTop = 0;
    this.pin = true;
    this.selection = selection;
    if (path) view.observationSelectedPath = path;
    this.awaitingFocus = selection === "new" ? "textarea" : "h2";
    view.render(true);
  }

  private write(view, clue?: SeeingDiscovery) {
    if (!this.writing) this.writing = { question: clue?.question ?? "", thought: "", clue };
    this.writing.back ??= {
      selection: this.selection === "new" ? "discover" : this.selection,
      path: view.observationSelectedPath, clueId: clue?.id ?? this.clueId
    };
    this.choose(view, "new");
  }

  comparisonAction(view, parent: HTMLElement, clue?: SeeingDiscovery) {
    if (!clue) return;
    const label = this.writing ? "继续没写完的想法" : "写下我的理解";
    action(parent, label, "pencil-line", () => this.write(view, clue), "mt-seeing-compare-write");
  }

  followup(group: SeeingGroup, plugin) {
    return activeSeeingFollowup(plugin, group, this.followups);
  }

  private later(view, parent: HTMLElement, item: SeeingFollowup) {
    action(parent, "这次略过", "", () => {
      skipSeeingFollowup(view.plugin, item);
      view.render(true);
    }, "mt-seeing-skip");
  }

  render(view, parent: HTMLElement) {
    const plugin = view.plugin;
    const shell = parent.createDiv({ cls: "mind-trace-page-shell mind-trace-observation-page mind-trace-seeing" });
    const groups = groupSeeingHistory(view.observationFiles);
    const group = groups.find(g => g.versions.some(v => v.file.path === view.observationSelectedPath));
    const noHistory = !!view.observationError || this.unavailable.includes("questions");
    if (this.selection === "saved" && !group && !noHistory && view.observationReports !== null && !view.observationLoading) {
      this.pending = undefined;
      this.selection = "mine";
    }
    const hasDiscoveries = this.clues.length || this.reflections.length || this.comparisons.length || this.understandings.length;
    if (!this.pin && !this.warning && !view.observationError && this.selection === "discover" && !hasDiscoveries && groups.some(g => g.status === "open" && !g.unreadable)) this.selection = "mine";
    const head = shell.createEl("header", { cls: "mind-trace-seeing-head mt-reflect-bar" });
    if (view.observationGenerating) shell.createDiv({ cls: "mt-task-slot" });
    const tabs = head.createDiv({ cls: "mind-trace-seeing-name mt-reflect-tabs", attr: { role: "group", "aria-label": "照见" } });
    const fromNotes = action(tabs, "从日记里发现", "", () => this.choose(view, "discover"));
    fromNotes.setAttribute("aria-pressed", String(this.selection === "discover"));
    const waiting = groups.filter(group => this.followup(group, view.plugin));
    const mine = action(tabs, "我的问题", "", () => this.choose(view, "mine"));
    if (waiting.length) {
      mine.addClass("has-followups");
      mine.setAttribute("aria-label", "我的问题，" + waiting.length + " 个问题有新记录");
    }
    mine.setAttribute("aria-pressed", String(this.selection === "mine" || this.selection === "saved"));
    const commands = head.createDiv({ cls: "mind-trace-seeing-actions" });
    if (!view.observationGenerating && (this.selection === "mine" || this.selection === "discover") && (view.observationReports?.length || this.hasRecent)) {
      action(commands, plugin.isProviderConfigured() ? "用 AI 回看近期" : "配置模型", plugin.isProviderConfigured() ? "sparkles" : "settings", () => {
        if (!plugin.isProviderConfigured()) { plugin.openSettings(); return; }
        new InquiryQuestionModal(view.app, null, inquiry => view.regenerateObservation(false, inquiry), plugin, "", "changes", false, { noReports: !view.observationReports?.length }).open();
      });
    }
    const localDraft = this.selection === "saved" && this.writing?.previous && this.writing.previous.snapshot.inquiry.id === group?.id && group?.status === "open" && view.observationSelectedPath === group?.latest.file.path;
    // The empty page offers the same action beside the illustration.
    const blocked = this.selection !== "new" && (this.selection === "discover"
      ? !hasDiscoveries && (noHistory || this.unavailable.includes("diary"))
      : !group && !groups.length && noHistory);
    const introAction = !blocked && view.observationReports !== null && !view.observationLoading &&
      (this.selection === "mine" && !groups.length || this.selection === "discover" && !hasDiscoveries);
    if (this.selection !== "new" && !localDraft && !introAction) {
      action(commands, this.writing ? "继续草稿" : "新问题", this.writing ? "pencil" : "plus", () => this.write(view), "mt-seeing-add");
    }
    if (view.observationReports === null && !view.observationLoading) queueMicrotask(() => {
      if (shell.isConnected && plugin.isPrivacyUnlocked()) void view.loadObservationReports();
    });
    if (view.observationLoading || view.observationReports === null) {
      if (this.selection !== "new") { view.renderObservationStatus(shell); return; }
    }
    if (view.observationError || this.warning) {
      readingProblem(shell, {
        title: view.observationError ? "暂时无法读取照见" : this.warningTitle,
        inline: !blocked, error: view.observationError || this.warning,
        retry: () => {
          if (!plugin.isPrivacyUnlocked()) return;
          view.observationReports = null;
          return view.loadObservationReports();
        }
      });
      if (blocked) return;
    }
    const grid = shell.createDiv({ cls: "mind-trace-seeing-grid" });
    const reader = grid.createEl("section", { cls: "mind-trace-seeing-reader", attr: { "aria-label": "照见正文" } });
    if (this.selection === "new" && this.writing?.previous) this.revisit(view, reader, this.writing);
    else if (this.selection === "new" && this.writing) this.composer(view, reader, this.writing);
    else if (this.selection === "saved" && group) this.saved(view, reader, group);
    else if (this.selection === "mine") this.mine(view, reader, groups);
    else if (hasDiscoveries) this.discover(view, reader);
    else this.empty(view, reader);
    if (this.selection === "discover" && waiting.length) {
      const item = waiting[0], pending = this.followup(item, view.plugin);
      const resume = reader.createEl("aside", { cls: "mt-seeing-return" });
      const line = resume.createDiv();
      line.createEl("small", { text: "上次留下的问题 · 多了 " + pending.sources.length + " 天相关记录" });
      action(line, item.label, "arrow-up-right", () => this.choose(view, "saved", item.latest.file.path));
      this.later(view, resume, pending);
    }
    if (this.awaitingFocus) {
      const target = reader.querySelector<HTMLElement>(this.awaitingFocus);
      this.awaitingFocus = "";
      if (target) {
        if (target.tagName === "H2") target.tabIndex = -1;
        view.ownerWindow.requestAnimationFrame(() => {
          if (!target.isConnected || !plugin.isPrivacyUnlocked() || reader.contains(reader.ownerDocument.activeElement)) return;
          target.focus({ preventScroll: true });
          if (target.getBoundingClientRect().top < 0 || target.getBoundingClientRect().bottom > view.ownerWindow.innerHeight)
            target.scrollIntoView({ block: "center" });
        });
      }
    }
  }

  private introduction(reader: HTMLElement, title: string, note: string) {
    const intro = reader.createEl("header", { cls: "mt-seeing-intro" });
    const copy = intro.createDiv();
    copy.createEl("h2", { text: title });
    copy.createEl("p", { text: note });
    intro.createDiv({ cls: "mt-seeing-landscape", attr: { "aria-hidden": "true" } });
    return copy;
  }

  private invite(view, copy: HTMLElement, label: string) {
    const bar = copy.createDiv({ cls: "mind-trace-seeing-actions" });
    action(bar, this.writing ? "继续草稿" : label, "pencil-line", () => this.write(view), "mt-seeing-invite");
    return bar;
  }

  private mine(view, reader: HTMLElement, groups: SeeingGroup[]) {
    const revisited = groups.filter(group => group.versions.length > 1).length;
    const note = groups.length ? `留下了 ${groups.length} 个问题` + (revisited ? `，其中 ${revisited} 个后来又想过` : "")
      : "不急着回答，等有了新想法再回来接着写。";
    const copy = this.introduction(reader, "我想弄明白的事", note);
    if (!groups.length) {
      this.invite(view, copy, "写下第一个问题");
      return;
    }
    const filter = reader.createDiv({ cls: "mt-seeing-filter" });
    const list = reader.createEl("nav", { cls: "mind-trace-seeing-rail mt-seeing-questions", attr: { "aria-label": "我的问题" } });
    setIcon(filter.createSpan({ attr: { "aria-hidden": "true" } }), "search");
    const input = filter.createEl("input", { attr: { type: "search", placeholder: "搜索问题、以前的想法和尝试", "aria-label": "搜索我的问题" } });
    input.value = this.search;
    const count = filter.createEl("small", { attr: { role: "status" } });
    const fold = (value: string) => value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/gu, "");
    const indexed = groups.map(group => ({
      group, versions: group.versions.map(v => {
        const q = v.snapshot?.inquiry;
        return { item: v, text: fold([group.label, q?.question, q?.understanding, q?.priorities, v.snapshot?.analysis?.summary,
          ...(q?.attempts ?? []).flatMap(a => [a.action, a.outcome]), ...Object.values<any>(v.snapshot?.feedback ?? {}).map(f => f.correction)].join(" ")) };
      })
    }));
    const populate = () => {
      list.empty();
      this.search = input.value;
      const term = fold(input.value);
      let total = 0;
      for (const status of ["open", "resting", "closed"]) {
        const items = indexed.filter(row => row.group.status === status).map(row =>
          ({ group: row.group, match: row.versions.find(v => v.text.includes(term))?.item })).filter(row => row.match);
        if (!items.length) continue;
        total += items.length;
        list.createEl("h3", { text: SEEING_STATUS[status] + " · " + items.length });
        for (const { group, match } of items) {
          const button = list.createEl("button", { cls: "mind-trace-seeing-link", attr: { type: "button" } });
          const copy = button.createSpan();
          copy.createEl("strong", { text: group.label });
          const thought = match.snapshot?.inquiry?.understanding?.trim();
          const excerpt = thought || match.snapshot?.analysis?.summary?.trim();
          const past = match !== group.latest;
          if (excerpt && excerpt !== group.label) {
            const line = copy.createEl("small");
            line.createEl("em", { text: past ? "以前的回看" : thought ? "我的想法" : "上次照见" });
            line.createSpan({ text: excerpt });
          }
          const next = !past && this.followup(group, view.plugin);
          if (next) copy.createSpan({ cls: "mt-seeing-arrival", text: "有 " + next.sources.length + " 天新记录" });
          const stats = [group.unreadable ? group.statusLabel : dateText(match.snapshot?.generatedAt).split(" ")[0],
            group.versions.length > 1 ? group.versions.length + " 次回看" : ""].filter(Boolean);
          button.createEl("small", { text: stats.join(" · ") });
          setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-right");
          button.addEventListener("click", () => this.choose(view, "saved", match.file.path));
        }
      }
      count.setText(term ? total + " 个结果" : "");
      if (!total) list.createEl("p", { text: "没有找到相关问题，试试换个词。" });
    };
    input.addEventListener("input", populate);
    populate();
    if (this.awaitingFocus) this.awaitingFocus = "h2";
  }

  private async save(view, reader: HTMLElement, draft: Writing, detach = false) {
    const plugin = view.plugin;
    if (draft.busy || !plugin.isPrivacyUnlocked()) return;
    draft.busy = true;
    reader.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement | HTMLInputElement>("button, textarea, input").forEach(el => el.disabled = true);
    try {
      const result = draft.previous ? await saveSeeingFollowup(plugin, { ...draft.previous,
        sources: draft.previous.sources.filter(s => !draft.omitted?.has(s.eventId)) }, draft.thought, !detach)
        : await savePersonalThought(plugin, draft.question, draft.thought, detach ? undefined : draft.clue);
      if (this.writing !== draft || !plugin.isPrivacyUnlocked()) return;
      this.writing = null;
      this.selectPath(result.filePath);
      view.observationSelectedPath = result.filePath;
      view.observationReports = null;
      if (view.mode === "observation") void view.loadObservationReports();
    } catch (error) {
      if (this.writing !== draft || !plugin.isPrivacyUnlocked()) return;
      draft.error = error instanceof Error ? error.message : "暂时无法保存，请重试。";
      draft.busy = false;
      view.render(true);
    }
  }

  private discover(view, reader: HTMLElement) {
    // Only one entry per kind in the main switcher. Other situations
    // within the same kind can be read without leaving the current page.
    const options = this.clues.filter(item => !isReflection(item.connection));
    const readings: SeeingDiscovery[] = [];
    for (const key of Object.keys(reflectionLabels)) {
      const group = this.reflections.filter(item => item.connection === key);
      if (group.length) readings.push(group.find(item => item.id === this.clueId) ?? group[0]);
    }
    options.unshift(...readings);
    const selected = this.understandings.find(item => item.id === this.clueId) ?? this.understandings[0];
    const position = options.findIndex(item => item.connection === "understanding");
    if (selected && position < 0) options.push(selected);
    else if (selected) options[position] = selected;
    const clue = options.find(c => c.id === this.clueId) ?? options[0];
    const comparing = this.comparisons.length && (!clue || this.clueId === "viewpoint-pairs");
    const top = reader.createDiv({ cls: "mt-seeing-topics", attr: { role: "group", "aria-label": "切换线索" } });
    if (options.length === 1 && !this.comparisons.length) top.remove();
    for (const [i, item] of options.entries()) {
      const label = isReflection(item.connection) ? reflectionLabels[item.connection] :
        item.connection === "understanding" ? "理解的变化" : item.connection === "choice" ? "不同的选择" :
        item.title.length > 18 ? item.title.slice(0, 17) + "…" : item.title;
      const pick = action(top, label || "线索 " + (i + 1), "", () => {
        this.clueId = item.id;
        this.choose(view, "discover");
      });
      pick.title = item.title;
      pick.setAttribute("aria-pressed", String(!comparing && item.id === clue.id));
    }
    if (this.comparisons.length && options.length) {
      const compare = action(top, "观点对照", "", () => {
        this.clueId = "viewpoint-pairs";
        this.choose(view, "discover");
      });
      compare.setAttribute("aria-pressed", String(!!comparing));
    }
    if (comparing) {
      if (!options.length) top.remove();
      view.renderViewpointChanges(reader, this.comparisons);
      return;
    }
    const peers = isReflection(clue.connection) ? this.reflections.filter(item => item.connection === clue.connection)
      : clue.connection === "understanding" ? this.understandings : [];
    if (peers.length > 1) {
      const subjects = reader.createDiv({ cls: "mt-understanding-topics", attr: { role: "group", "aria-label": "选择要回读的想法" } });
      for (const item of peers) {
        const button = action(subjects, item.title.replace(/^关于/, ""), "", () => {
          this.clueId = item.id;
          this.choose(view, "discover");
        });
        button.setAttribute("aria-pressed", String(item.id === clue.id));
      }
    }
    if (clue.connection) {
      const question = this.writing?.clue?.id === clue.id ? this.writing.question : clue.question;
      renderConnection(reader, question === clue.question ? clue : { ...clue, question }, view.plugin, false, !this.writing || this.writing.clue?.id === clue.id);
    } else {
      this.readDiscovery(view, reader, clue);
    }
    this.response(view, reader, clue);
  }

  private readDiscovery(view, reader: HTMLElement, clue: SeeingDiscovery) {
    const journal = clue.kind === "journal";
    reader.createEl("h2", { text: clue.title });
    if (!journal && clue.text !== clue.title) reader.createEl("p", { cls: "mind-trace-seeing-lead", text: clue.text });
    const sources = reader.createDiv({ cls: "mind-trace-seeing-kicker mt-seeing-sources" });
    sources.createEl("strong", { text: journal ? clue.reason || "日记片段" : clue.kind === "monthly" ? "月记里的线索" : "周记里的线索" });
    if (journal) sources.createSpan({ text: clue.sources.length + " 段日记" });
    const dates = clue.sources.map(s => Date.parse(s.date)).filter(Number.isFinite);
    if (dates.length >= 2) {
      const days = Math.round((Math.max(...dates) - Math.min(...dates)) / 86400000);
      if (days > 0) sources.createSpan({ text: `相隔 ${days} 天` });
    }
    if (clue.input) action(sources, "读原文", "book-open", () => void view.openWeeklyReportFile(clue.reportPath));
    if (!this.writing || this.writing.clue?.id === clue.id) readingOptions(sources, view.plugin, clue.sources, { id: clue.id });
    renderSeeingPair(reader, clue.sources, view.plugin);
    reader.createEl("p", { cls: "mind-trace-seeing-question", text: this.writing?.clue?.id === clue.id ? this.writing.question : clue.question });
  }

  private response(view, reader: HTMLElement, clue: SeeingDiscovery) {
    if (this.writing && this.writing.clue?.id !== clue.id) {
      action(reader, "继续上次没写完的想法", "pencil-line", () => this.write(view), "mod-cta");
      return;
    }
    const draft: Writing = this.writing ?? { question: clue.question, thought: "", clue, back: { selection: "discover", clueId: clue.id, path: "" } };
    const jot = reader.createDiv({ cls: "mt-seeing-jot" });
    const field = jot.createEl("textarea", { attr: { rows: "2", maxlength: "2000", placeholder: "这一次，我的想法是……", "aria-label": "我的想法" } });
    field.value = draft.thought;
    const save = () => {
      this.writing = draft;
      void this.save(view, reader, draft);
    };
    const store = action(jot, "保存想法", "", save, "mod-cta");
    const foot = reader.createDiv({ cls: "mind-trace-seeing-actions mt-seeing-foot" });
    const questionOnly = action(foot, "只留下问题", "bookmark", save);
    action(foot, "编辑问题", "pencil-line", () => this.write(view, clue));
    const update = () => {
      // Keep the reading in place while typing. Clearing the draft must
      // restore its actions even after returning from another topic.
      reader.classList.toggle("is-jotting", !!this.writing);
      store.disabled = !!draft.busy || !draft.thought.trim();
      questionOnly.hidden = !!draft.thought.trim();
    };
    field.addEventListener("input", () => {
      draft.thought = field.value;
      this.writing = draft.thought || draft.question !== clue.question ? draft : null;
      const add = reader.closest(".mind-trace-seeing")?.querySelector(".mt-seeing-add");
      const label = add?.querySelector("span:last-child");
      const caption = this.writing ? "继续草稿" : "新问题";
      if (label && label.textContent !== caption) {
        label.setText(caption);
        const icon = add.querySelector<HTMLElement>("span:first-child");
        if (icon) setIcon(icon, this.writing ? "pencil" : "plus");
      }
      update();
    });
    update();
    if (draft.error) {
      reader.createDiv({ cls: "mind-trace-seeing-warning", text: draft.error, attr: { role: "alert" } });
      action(foot, "只保存想法", "", () => void this.save(view, reader, draft, true));
    }
    if (!view.observationGenerating && !clue.connection && view.plugin.isProviderConfigured()) {
      action(foot, "用 AI 回看", "sparkles", () => {
        if (!view.plugin.isProviderConfigured()) { view.plugin.openSettings(); return; }
        if (clue.input) {
          void openReportInquiry(view.plugin, clue.input, { question: draft.question, thought: draft.thought, onSubmit: this.trackSubmission(draft) });
          return;
        }
        const current = questionForSeeing(null, draft.question, "", "question");
        current.understanding = draft.thought;
        const submitted = this.trackSubmission(draft);
        new InquiryQuestionModal(view.app, current, inquiry => {
          submitted(inquiry.id);
          view.regenerateObservation(false, inquiry);
        }, view.plugin, "", "question", true, { noReports: !view.observationReports?.length, selectedEvents: clue.sources }).open();
      });
    }
    if (draft.busy) reader.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement | HTMLInputElement>("button, textarea, input").forEach(el => el.disabled = true);
  }

  private empty(view, reader: HTMLElement) {
    const copy = this.introduction(reader, "最近有什么事，让你改变了想法？",
      "还没找到适合对照的两段日记。可以先记下现在的想法，过些日子再来看。");
    const bar = this.invite(view, copy, "写下我的想法");
    if (!view.observationReports?.length) action(bar, "前往回顾", "book-open", () => view.setMode("reports"));
    if (view.observationFiles?.length) {
      const recent = groupSeeingHistory(view.observationFiles).filter(group => group.status === "open" && !group.unreadable).slice(0, 3);
      if (recent.length) {
        const resume = reader.createDiv({ cls: "mt-seeing-resume" });
        resume.createEl("strong", { text: "回到以前的问题" });
        for (const question of recent) {
          action(resume, question.label, "arrow-up-right", () => this.choose(view, "saved", question.latest.file.path));
        }
      }
    }
  }

  private composer(view, reader: HTMLElement, draft: Writing) {
    const plugin = view.plugin;
    reader.addClass("mt-thought-sheet");
    const actionRow = reader.createDiv({ cls: "mind-trace-seeing-kicker" });
    actionRow.createEl("h2", { text: draft.clue ? "从这几天继续" : "写下一个问题" });
    const back = () => {
      this.clueId = draft.back?.clueId ?? draft.clue?.id ?? this.clueId;
      this.choose(view, draft.back?.selection ?? "discover", draft.back?.path);
    };
    const leave = action(actionRow, "先放一放", "arrow-left", () => {
      if (!draft.question.trim() && !draft.thought.trim()) this.writing = null;
      back();
    });
    const makeField = (name, value, hint, maxLength, rows) => {
      const label = reader.createEl("label", { cls: "mind-trace-seeing-field" });
      label.createSpan({ text: name });
      const field = label.createEl("textarea", { attr: { rows: String(rows), maxlength: String(maxLength), placeholder: hint } });
      field.value = value;
      return field;
    };
    const question = makeField("我想弄明白", draft.question, "我最近为什么更愿意先试试看了？", 500, 2);
    if (draft.clue) renderSeeingPair(reader, draft.clue.sources, plugin);
    const thought = makeField("我现在的想法", draft.thought, "也可以先只留下问题。", 2000, 5);
    question.addEventListener("input", () => { draft.question = question.value; });
    thought.addEventListener("input", () => { draft.thought = thought.value; });
    reader.createEl("small", { cls: "mind-trace-seeing-privacy", text: "保存会在库中写下一份照见记录，不会调用模型。未保存的内容只保留到页面关闭或锁定。" });
    const feedback = reader.createDiv({ cls: "mind-trace-seeing-warning", attr: { role: "status" } });
    feedback.setText(draft.error || "");
    const bar = reader.createDiv({ cls: "mind-trace-seeing-actions" });
    const store = action(bar, "保存到照见", "bookmark", () => void this.save(view, reader, draft), "mod-cta");
    store.disabled = !!draft.busy || !(draft.question.trim() || draft.thought.trim());
    if (draft.error && draft.clue) action(bar, "只保存想法", "", () => void this.save(view, reader, draft, true));
    if (draft.clue?.connection) {
      reader.createEl("small", { cls: "mind-trace-seeing-privacy", text: "这些跨日期的片段仅在本地对照。" });
    } else if (!view.observationGenerating && (view.observationReports?.length || this.hasRecent)) {
      action(bar, plugin.isProviderConfigured() ? "用 AI 回看" : "配置模型后深入回看", "sparkles", () => {
        if (!plugin.isProviderConfigured()) { plugin.openSettings(); return; }
        if (!draft.question.trim()) { question.focus(); feedback.setText("先写下想理解的问题。"); return; }
        if (draft.clue?.input) {
          void openReportInquiry(plugin, draft.clue.input, {
            question: draft.question, thought: draft.thought, onSubmit: this.trackSubmission(draft)
          });
          return;
        }
        const current = questionForSeeing(null, draft.question, "", "question");
        current.understanding = draft.thought;
        const submitted = this.trackSubmission(draft);
        new InquiryQuestionModal(view.app, current, inquiry => {
          submitted(inquiry.id);
          view.regenerateObservation(false, inquiry);
        }, plugin, "", "question", true, { noReports: !view.observationReports?.length,
          selectedEvents: draft.clue?.kind === "journal" ? draft.clue.sources : undefined }).open();
      });
    } else reader.createEl("small", { cls: "mind-trace-seeing-privacy", text: "有了近期日记或完整周月记，还可以结合记录深入回看。" });
    const discard = action(bar, "取消", "", () => {
      if (draft.thought.trim() || (draft.question.trim() && draft.question !== draft.clue?.question)) {
        if (discard.dataset.confirm !== "yes") {
          discard.dataset.confirm = "yes";
          discard.setText("确认舍弃");
          feedback.setText("尚未保存，再点一次将舍弃本次输入。");
          return;
        }
      }
      this.writing = null;
      back();
    });
    if (draft.busy) reader.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement | HTMLInputElement>("button, textarea, input").forEach(el => el.disabled = true);
    for (const field of [question, thought]) field.addEventListener("input", () => {
      store.disabled = !!draft.busy || !(draft.question.trim() || draft.thought.trim());
      if (!discard.dataset.confirm) return;
      delete discard.dataset.confirm;
      discard.setText("取消");
      feedback.setText(draft.error || "");
    });
    if (draft.clue && !draft.busy && this.awaitingFocus) this.awaitingFocus = ".mind-trace-seeing-field:last-of-type textarea";
    leave.disabled = !!draft.busy;
  }

  private submitted: { id: string; draft: Writing; question: string; thought: string } | null = null;

  // Capture before opening the dialog. The same editor can be used while a
  // report is loading or while the model continues in the background.
  private trackSubmission(draft: Writing) {
    const { question, thought } = draft;
    return (id: string) => { this.submitted = { id, draft, question, thought }; };
  }

  finishSubmission() { this.submitted = null; }

  generated(snapshot) {
    const sent = this.submitted;
    this.finishSubmission();
    if (sent && sent.id === snapshot.inquiry?.id && sent.draft === this.writing &&
      sent.question === this.writing.question && sent.thought === this.writing.thought) this.writing = null;
    if (this.writing && this.selection === "new") {
      new Notice("回看已存入「我的问题」，当前草稿已保留。");
      return;
    }
    this.selectPath(snapshot.filePath);
  }

  private revisit(view, reader: HTMLElement, draft: Writing) {
    const previous = draft.previous;
    const snapshot = previous.snapshot;
    const returnTo = () => {
      if (!draft.thought.trim()) this.writing = null;
      this.choose(view, "saved", snapshot.filePath);
    };
    reader.addClass("mt-seeing-revisit", "mt-thought-sheet");
    action(reader, "回到这个问题", "arrow-left", returnTo, "mt-seeing-back");
    reader.createEl("h2", { text: draft.question });
    const thought = snapshot.inquiry.understanding.trim();
    if (thought) {
      const last = reader.createEl("section", { cls: "mt-seeing-last" });
      last.createEl("h3", { text: "上次我写下 · " + dateText(snapshot.generatedAt).split(" ")[0] });
      last.createEl("p", { text: thought });
    }
    if (previous.sources.length) {
      const from = reader.createEl("section", { cls: "mt-seeing-pick" });
      from.createEl("h3", { text: "这次想一起留下的日记" });
      renderSeeingPair(from, previous.sources, view.plugin);
      const rows = from.querySelectorAll<HTMLLIElement>("li");
      previous.sources.forEach((source, index) => {
        const check = rows[index].createEl("input", { attr: { type: "checkbox", "aria-label": "附上 " + source.date + " 的片段" } });
        check.checked = !draft.omitted.has(source.eventId);
        check.addEventListener("change", () => {
          if (!check.checked) draft.omitted.add(source.eventId);
          else draft.omitted.delete(source.eventId);
        });
      });
    }
    const label = reader.createEl("label", { cls: "mind-trace-seeing-field" });
    label.createSpan({ text: "这次，我想补充" });
    const field = label.createEl("textarea", { attr: { rows: "5", maxlength: "2000", placeholder: "后来发生了什么？我还认同当时的想法吗？" } });
    field.value = draft.thought;
    reader.createEl("small", { cls: "mind-trace-seeing-privacy", text: "另存为这个问题的一次回看，保留上次的原文。只写入当前库，不调用模型。" });
    const notice = reader.createDiv({ cls: "mind-trace-seeing-warning", attr: { role: "status" } });
    notice.setText(draft.error || "");
    const bar = reader.createDiv({ cls: "mind-trace-seeing-actions" });
    const save = action(bar, "保存这次回看", "bookmark", () => void this.save(view, reader, draft), "mod-cta");
    save.disabled = !!draft.busy || !field.value.trim();
    field.addEventListener("input", () => {
      draft.thought = field.value;
      save.disabled = !!draft.busy || !draft.thought.trim();
      if (!cancel.dataset.confirm) return;
      delete cancel.dataset.confirm;
      cancel.setText("取消");
      notice.setText(draft.error || "");
    });
    if (draft.error && previous.sources.length) action(bar, "不附日记保存", "", () => void this.save(view, reader, draft, true));
    if (draft.error) action(bar, "核对最新记录", "refresh-cw", () => {
      view.observationReports = null;
      this.selection = "saved";
      view.observationSelectedPath = snapshot.filePath;
      void view.loadObservationReports();
    });
    const cancel = action(bar, "取消", "", () => {
      if (draft.thought.trim() && cancel.dataset.confirm !== "yes") {
        notice.setText("这次的想法还没保存，再点一次将舍弃本次输入。");
        cancel.dataset.confirm = "yes";
        cancel.setText("确认舍弃");
        return;
      }
      this.writing = null;
      returnTo();
    });
    if (draft.busy) reader.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement | HTMLInputElement>("button, textarea, input").forEach(el => el.disabled = true);
  }


  private saved(view, reader: HTMLElement, group: SeeingGroup) {
    const { plugin } = view;
    const path = view.observationSelectedPath;
    const item = group.versions.find(version => version.file.path === path);
    const top = reader.createDiv({ cls: "mt-visit-top" });
    action(top, "我的问题", "arrow-left", () => this.choose(view, "mine"), "mt-seeing-back");
    const edit = () => {
      const file = plugin.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile && plugin.isPrivacyUnlocked()) void plugin.openProtectedMarkdownSource(view.leaf, file);
    };
    if (!item?.snapshot) {
      this.pending = undefined;
      fileProblem(reader, "这份照见记录", item?.error, edit);
      return;
    }
    const snapshot = item.snapshot;
    const next = this.followup(group, view.plugin);
    const existing = this.writing?.previous;
    const same = existing?.snapshot.inquiry.id === group.id;
    const modifiedAt = item.modifiedAt ?? item.file.stat?.mtime;
    const stale = same && (existing.snapshot.filePath !== path || existing.modifiedAt !== modifiedAt);
    const writeLabel = stale ? "沿用草稿，接着最新记录写" : same ? "继续写这次回看" : "接着写";
    const permitted = () => {
      if (!plugin.isPrivacyUnlocked() || this.selection !== "saved" || view.observationSelectedPath !== path || view.mode !== "observation") return false;
      if (group.latest.file.path !== path || group.status !== "open") {
        new Notice("请先回到最新一次，并将问题设为「继续理解」。");
        return false;
      }
      if (readSeeingDraft(plugin, snapshot).draft) {
        new Notice("这次回看还有未保存的修改，请先处理。");
        return false;
      }
      return true;
    };
    const write = () => {
      if (!permitted() || !group.id) return;
      if (!this.writing || stale) {
        this.writing = { question: group.question, thought: this.writing?.thought ?? "", omitted: new Set(),
          previous: { snapshot, modifiedAt, sources: next?.sources ?? [] } };
      }
      this.choose(view, "new");
    };
    const review = !view.observationGenerating && plugin.isProviderConfigured() && (view.observationReports?.length || this.hasRecent)
      ? updated => { if (permitted()) view.regenerateObservation(true, null, updated, next?.sources); } : undefined;
    renderSeeingRecord(reader, {
      plugin, group, path, verified: true, reports: this.reportsAvailable ? view.observationReports : undefined,
      followup: next, skip: next ? () => { skipSeeingFollowup(plugin, next); view.render(true); } : undefined,
      write: this.writing && !same ? undefined : write, writeLabel, draftElsewhere: !!this.writing && !same, review, version: target => this.choose(view, "saved", target),
      update: updated => {
        if (!plugin.isPrivacyUnlocked()) return;
        item.snapshot = updated;
        item.modifiedAt = item.file.stat?.mtime;
        if (reader.isConnected && view.mode === "observation") view.render(true);
      }
    });
    const tools = reader.createEl("details", { cls: "mt-visit-tools" });
    tools.createEl("summary", { text: "文件操作" });
    visitButton(tools, "编辑 Markdown", edit, "file-pen");
    visitButton(tools, "删除这次回看", () => {
      openMindTraceOperation(view.app, plugin, {
        eyebrow: "照见 · 删除确认", title: "删除这次回看？", description: "只删除当前照见记录，不影响其他版本、来源报告或日记。", confirmLabel: "删除", warning: true,
        run: async () => plugin.deleteSelfObservation(path),
        onSuccess: () => {
          if (view.observationSelectedPath !== path) return;
          view.observationSelectedPath = "";
          view.observationReports = null;
          view.observationFiles = [];
          this.choose(view, "mine");
        },
        successTitle: "照见已移到废纸篓", successDetail: "其他照见版本和来源仍然保留。", backgroundSuccess: "照见已删除"
      });
    }, "trash-2");
    // Only act on the exact requested visit, after history has been verified.
    const pending = this.pending;
    if (pending?.path === path) queueMicrotask(() => {
      if (!reader.isConnected || this.pending !== pending) return;
      this.pending = undefined;
      if (pending.intent === "write") {
        if (this.writing && !same) { new Notice("已有未写完的草稿，请先保存或取消那份草稿。"); return; }
        write();
      } else if (review) review(snapshot);
      else if (plugin.isPrivacyUnlocked()) new Notice("当前没有可用于 AI 回看的记录或尚未配置模型。");
    });
  }
}
