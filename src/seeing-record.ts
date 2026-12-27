import { Notice, setIcon, TFile } from "obsidian";
import { deriveObservationFreshness, observationClaimMetrics } from "./conversation";
import { focusSeeingThought, renderInquiry, renderMirrorComparison, renderMirrorOrigins, renderMirrorSuggestions, renderPastInquiry } from "./inquiry-ui";
import { otherMirrorReadings } from "./mirror";
import { ObservationFeedbackModal } from "./providers";
import { SEEING_CHANGES, SEEING_STATUS, readSeeingDraft, seeingDateText, type SeeingGroup } from "./seeing-history";
import type { SeeingFollowup } from "./seeing-links";
import { openSeeingSource } from "./seeing-source";

export type SeeingIntent = "write" | "review";
type Visit = {
  plugin: any;
  group: SeeingGroup;
  path: string;
  reports?: any[];
  verified: boolean;
  followup?: SeeingFollowup | null;
  skip?: () => void;
  write?: () => void;
  writeLabel?: string;
  draftElsewhere?: boolean;
  review?: (snapshot) => void;
  version: (path: string) => void;
  update: (snapshot) => void;
};
export function visitButton(parent: HTMLElement, text: string, run: () => void, icon = "", cls = "") {
  const button = parent.createEl("button", { cls: "mt-visit-link" + (cls ? " " + cls : ""), attr: { type: "button" } });
  if (icon) setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), icon);
  button.createSpan({ text });
  button.addEventListener("click", run);
  return button;
}

// A date-only link belongs to an older record. Preserve that fallback but
// prefer the exact reference, including its fingerprint, whenever available.
function citation(parent: HTMLElement, plugin, item, showTitle = false) {
  const row = parent.createEl("li");
  const file = item.filePath && plugin.app?.vault.getAbstractFileByPath(item.filePath);
  const report = item.sourceReports?.find(path => plugin.app?.vault.getAbstractFileByPath(path) instanceof TFile);
  const words = item.verifiedQuote ? "“" + item.verifiedQuote + "”" : item.summary || item.text || item.title;
  if (!item.filePath) {
    const legacy = row.createEl("button", { cls: "mt-visit-legacy", text: item.date + " · " + words, attr: { type: "button" } });
    legacy.addEventListener("click", () => {
      if (plugin.isPrivacyUnlocked?.() === false) return;
      if (report && !item.date) void plugin.openWeeklyReportFile(report);
      else void plugin.openJournalDate(item.date);
    });
    return;
  }
  if (file instanceof TFile || report) {
    const journal = file instanceof TFile;
    const link = visitButton(row, item.date.replaceAll("-", "."), () => {
      if (plugin.isPrivacyUnlocked?.() === false) return;
      if (journal) void openSeeingSource(plugin, item);
      else void plugin.openWeeklyReportFile(report);
    }, "arrow-up-right", "mt-visit-date");
    link.setAttribute("aria-label", "查看 " + item.date + (journal ? " 的原记录" : " 的来源回顾"));
  } else row.createEl("time", { text: item.date, attr: { title: "原文件不可用" } });
  const copy = row.createDiv();
  if (showTitle && !item.verifiedQuote && item.title && item.title !== words && item.title !== "日记片段") copy.createEl("strong", { text: item.title });
  copy.createEl("p", { text: words });
}

function entries(parent: HTMLElement, items, plugin, withTitle = false) {
  const list = parent.createEl("ol", { cls: "mt-visit-quotes" });
  for (const item of [...items].sort((a,b) => a.date.localeCompare(b.date))) citation(list, plugin, item, withTitle);
}

function versions(parent: HTMLElement, options: Visit) {
  const { group, path, version } = options;
  if (group.versions.length < 2) return;
  const history = parent.createEl("details", { cls: "mt-visit-versions" });
  history.createEl("summary", { text: "历次回看 · " + group.versions.length });
  const nav = history.createEl("nav", { attr: { "aria-label": "这个问题的历次回看" } });
  for (const [index,item] of group.versions.entries()) {
    const s = item.snapshot;
    const current = item.file.path === path;
    const label = (index ? "第 " + (group.versions.length - index) + " 次" : "最新")
      + " · " + (s.maturity?.stage === "personal" ? "自己写下" : "结合记录");
    const line = nav.createEl("button", { attr: { type: "button" } });
    line.createEl("time", { text: seeingDateText(s.generatedAt) });
    const content = line.createSpan();
    content.createEl("strong", { text: label });
    if (current) {
      line.setAttribute("aria-current", "true");
      content.createEl("small", { text: "正在读" });
      line.disabled = true;
    } else {
      content.createSpan({ text: s.inquiry?.understanding || s.analysis?.summary || "当时只留下了问题。" });
      line.addEventListener("click", () => version(item.file.path));
    }
  }
}

function basis(parent: HTMLElement, snapshot, plugin, personal: boolean) {
  const remaining = personal ? snapshot.evidence ?? [] : otherMirrorReadings(snapshot);
  if (!remaining.length) return;
  const detail = parent.createEl("details", { cls: "mt-visit-evidence" });
  detail.open = personal ? !snapshot.inquiry?.understanding : !snapshot.analysis.claims.length;
  const label = personal ? "当时一起留下的日记" : "一起回看的日记";
  detail.createEl("summary", { text: label + " · " + remaining.length });
  entries(detail, remaining, plugin);
}

function claimBasis(card: HTMLElement, claim, snapshot, plugin) {
  const metrics = observationClaimMetrics(claim, snapshot.evidence ?? [], snapshot.sources ?? []);
  const { support, counter, independentPeriods, spanDays } = metrics;
  const facts = [support.length ? support.length + " 条依据" : "", counter.length ? counter.length + " 条反例" : "",
    independentPeriods > 0 ? independentPeriods + " 个独立周期" : "", spanDays > 0 ? "相隔 " + spanDays + " 天" : ""].filter(Boolean);
  const why = card.createEl("details", { cls: "mt-visit-evidence" });
  const head = why.createEl("summary");
  head.createSpan({ text: "查看依据" });
  if (facts.length) head.createEl("small", { text: facts.join(" · ") });
  if (support.length) entries(why, support, plugin, true);
  else why.createEl("p", { text: "这份记录没有保留可展开的依据。" });
  if (counter.length) {
    why.createEl("h4", { text: "也有不同的时候" });
    entries(why, counter, plugin, true);
  }
  const limits = [["另一种解释",claim.alternative],["还不清楚",claim.missingInformation],["留给自己",claim.verificationQuestion]];
  if (!limits.some(([,value]) => value)) return;
  const extra = why.createEl("dl");
  for (const [label,value] of limits) {
    if (!value) continue;
    extra.createEl("dt", { text: label });
    extra.createEl("dd", { text: value });
  }
}

const verdict = { confirmed: "符合", partial: "部分符合", rejected: "不符合", uncertain: "暂时不确定" };
function feedback(parent: HTMLElement, card: HTMLElement, claim, snapshot, options: Visit, editable: boolean) {
  const { plugin, group, path, update } = options;
  const current = snapshot.feedback?.[claim.key] ?? { status: "pending", correction: "" };
  const label = verdict[current.status];
  const controls = card.createDiv({ cls: "mt-visit-feedback" });
  if (label) controls.createSpan({ text: "我的反馈 · " + label });
  if (options.verified) {
    const mtime = group.versions.find(v => v.file.path === path)?.modifiedAt ?? plugin.app.vault.getAbstractFileByPath(path)?.stat?.mtime;
    visitButton(controls, label ? "修改反馈" : "这符合我的感受吗？", () => {
      if (!plugin.isPrivacyUnlocked()) return;
      new ObservationFeedbackModal(plugin.app, plugin, { text: claim.statement }, { ...current }, async value => {
        const updated = await plugin.saveObservationFeedback(path, claim.key, value, mtime);
        if (!updated) throw new Error("没有找到这条观察，请重新打开。");
        if (parent.isConnected && plugin.isPrivacyUnlocked()) update(updated);
      }).open();
    }, "message-circle");
    if (editable) visitButton(controls, "写下不同的想法", () => focusSeeingThought(parent), "pencil-line");
  }
  if (current.correction) card.createEl("p", { cls: "mt-visit-correction", text: current.correction });
}

function reportSources(host: HTMLElement, sources, plugin) {
  const section = host.createEl("details", { cls: "mt-visit-evidence mt-visit-sources" });
  section.createEl("summary", { text: "来源回顾 · " + sources.length });
  const list = section.createEl("ul");
  for (const source of sources) {
    const row = list.createEl("li");
    const label = (source.type === "monthly" ? "月记 · " : "周记 · ") + source.periodStart + " — " + source.periodEnd
      + (source.periodStatus === "partial" ? "（当时尚未结束）" : "");
    if (plugin.app.vault.getAbstractFileByPath(source.filePath) instanceof TFile) {
      visitButton(row, label, () => { if (plugin.isPrivacyUnlocked()) void plugin.openWeeklyReportFile(source.filePath); }, "arrow-up-right");
    } else row.createSpan({ text: label + "（原文件不可用）" });
    if (source.generatedAt) row.createEl("small", { text: "生成于 " + seeingDateText(source.generatedAt) });
  }
}

function analysisBody(reader: HTMLElement, snapshot, options: Visit, editable: boolean) {
  const { plugin, update } = options;
  const { analysis } = snapshot;
  const claims = analysis.claims ?? [];
  const sources = snapshot.sources ?? [];
  const section = reader.createEl("section", { cls: "mt-visit-analysis" });
  const dates = new Set((snapshot.evidence ?? []).map(item => item.date));
  const counts = [dates.size ? dates.size + " 天日记" : "", sources.length ? sources.length + " 份回顾" : ""].filter(Boolean);
  const start = sources.map(item => item.periodStart).filter(Boolean).sort()[0];
  const end = sources.map(item => item.periodEnd).filter(Boolean).sort().at(-1);
  const head = section.createDiv({ cls: "mt-visit-heading" });
  head.createEl("h3", { text: "从记录里看到的" });
  if (start && end) counts.unshift(start + " — " + end);
  if (counts.length) head.createEl("small", { text: counts.join(" · ") });
  renderMirrorOrigins(section, snapshot, plugin);
  const seen = new Set([snapshot.inquiry?.understanding, ...claims.map(claim => claim.statement)].map(value => value?.trim()));
  if (analysis.summary?.trim() && !seen.has(analysis.summary.trim()))
    section.createEl("p", { cls: "mt-visit-overview", text: analysis.summary });
  const priorities = analysis.mirror?.priorities;
  if (priorities && priorities !== snapshot.inquiry?.priorities) section.createEl("p", { text: "当时在意的事 · " + priorities });
  const index = claims.length > 1 ? section.createEl("nav", { cls: "mt-visit-index", attr: { "aria-label": "跳到一条观察" } }) : null;
  for (const [i, claim] of claims.entries()) {
    const card = section.createEl("section", { cls: "mt-visit-claim", attr: { "data-observation-claim": claim.key, tabindex: "-1" } });
    const number = String(i + 1).padStart(2, "0");
    if (index) visitButton(index, number + "  " + claim.dimension, () => {
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: "start" });
    });
    const heading = card.createDiv({ cls: "mt-visit-heading" });
    heading.createEl("h4", { text: (index ? number + "  " : "") + claim.dimension });
    heading.createEl("small", { text: ({ fact: "记录事实", inference: "暂时理解", hypothesis: "待核对的假设" })[claim.layer] ?? "暂时理解" });
    card.createEl("p", { cls: "mt-visit-statement", text: claim.statement });
    const comparison = analysis.mirror?.comparisons?.find(item => item.claimKey === claim.key);
    renderMirrorComparison(card, snapshot, comparison, plugin);
    claimBasis(card, claim, snapshot, plugin);
    feedback(reader, card, claim, snapshot, options, editable);
  }
  basis(section, snapshot, plugin, false);
  if (editable) renderMirrorSuggestions(section, snapshot, plugin, update);
  if (analysis.nextObservation && !seen.has(analysis.nextObservation.trim()) && analysis.nextObservation !== analysis.summary) {
    const closing = section.createEl("aside", { cls: "mt-visit-closing" });
    closing.createEl("h4", { text: "以后还可以留意" });
    closing.createEl("p", { text: analysis.nextObservation });
  }
  if (sources.length) reportSources(section, sources, plugin);
}

function changeState(meta: HTMLElement, reader: HTMLElement, snapshot, options: Visit) {
  const { plugin, group, path, update } = options;
  const state = meta.createEl("select", { cls: "dropdown mt-visit-state", attr: { "aria-label": "更改问题状态，选择后立即保存", title: "选择后立即保存" } });
  for (const [value, text] of Object.entries(SEEING_STATUS)) state.createEl("option", { value, text });
  state.value = group.status;
  const save = async () => {
    if (state.disabled || !plugin.isPrivacyUnlocked() || !reader.isConnected || state.value === group.status) return;
    if (readSeeingDraft(plugin, snapshot).draft) {
      state.value = group.status;
      new Notice("请先处理这次回看中尚未保存的修改。");
      return;
    }
    state.disabled = true;
    const fields = reader.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement | HTMLSelectElement>("textarea:enabled, select:enabled, button:enabled");
    fields.forEach(el => el.disabled = true);
    try {
      const updated = await plugin.observationRepository.updateCurrentInquiry(path, { ...snapshot.inquiry, status: state.value }, snapshot.inquiry);
      if (!plugin.isPrivacyUnlocked()) return;
      if (reader.isConnected) update(updated);
      plugin.emitMetricsChanged();
    } catch (error) {
      state.value = group.status;
      state.disabled = false;
      fields.forEach(el => el.disabled = false);
      if (plugin.isPrivacyUnlocked()) new Notice(error instanceof Error ? error.message : "问题状态未能保存。");
    }
  };
  state.addEventListener("change", () => void save());
  return state;
}

/** One reader for a visit, whether opened from a file leaf or from 我的问题.
 * A file without verified siblings can still be read, but can't edit a question. */
export function renderSeeingRecord(parent: HTMLElement, options: Visit) {
  const { plugin, group, path, version, verified, reports, update } = options;
  const index = group.versions.findIndex(item => item.file.path === path);
  const snapshot = group.versions[index]?.snapshot;
  if (!snapshot || plugin.isPrivacyUnlocked?.() === false) return;
  const latest = index === 0;
  const editable = latest && verified && !!snapshot.inquiry;
  const personal = snapshot.maturity?.stage === "personal";
  const reader = parent.createEl("article", { cls: "mt-visit", attr: { "data-visit-id": snapshot.id || path } });
  const meta = reader.createDiv({ cls: "mt-visit-meta" });
  if (!verified) meta.createSpan({ text: personal ? "照见 · 个人记录" : "照见 · 只读" });
  const state = editable ? changeState(meta, reader, snapshot, options) : null;
  if (!state && snapshot.inquiry) meta.createSpan({ text: latest ? group.statusLabel : "当时 · " + (SEEING_STATUS[snapshot.inquiry.status] ?? group.statusLabel) });
  if (snapshot.generatedAt) meta.createEl("time", { text: seeingDateText(snapshot.generatedAt) });
  if (group.versions.length > 1) meta.createSpan({ text: "第 " + (group.versions.length - index) + " 次回看" });
  const thought = snapshot.inquiry?.understanding?.trim();
  const question = snapshot.inquiry?.question;
  const autoTitle = personal && thought && question === thought.split("\n")[0].slice(0, 64);
  reader.createEl("h2", { text: autoTitle ? "留下的想法" : question === SEEING_CHANGES ? "最近的变化" : question || group.label });
  versions(reader, options);
  if (!latest) {
    const past = reader.createDiv({ cls: "mt-visit-past-note" });
    past.createSpan({ text: "这是之前的记录。接着写或修改问题状态，请回到最新一次。" });
    visitButton(past, "回到最新", () => version(group.latest.file.path), "history");
  }
  if ((snapshot.journalSources ?? []).some(source => {
    const file = plugin.app.vault.getAbstractFileByPath(source.filePath);
    return !(file instanceof TFile) || file.stat.mtime !== source.modifiedAt;
  })) reader.createEl("p", { cls: "mt-visit-hint", text: "有来源日记已改变，以下保留了当时的理解。", attr: { role: "status" } });
  if (latest && reports && snapshot.sources?.length && !snapshot.inquiry?.origin) {
    const freshness = deriveObservationFreshness(snapshot, reports, new Set(plugin.app.vault.getMarkdownFiles().map(file => file.path)));
    if (freshness.stale) reader.createEl("p", { cls: "mt-visit-hint", text: freshness.reason || "来源回顾有变化，仍可查看当时的内容。", attr: { role: "status" } });
  }
  const canContinue = latest && verified && group.status === "open";
  const review = canContinue ? options.review : undefined;
  const writing = canContinue && editable && group.id ? options.write : undefined;
  const body = reader.createDiv({ cls: "mt-visit-current" });
  let continuation: HTMLElement | undefined;
  if (editable) {
    renderInquiry(body, snapshot, plugin, update, review, dirty => {
      state.disabled = dirty;
      state.title = dirty ? "请先处理这次回看中尚未保存的修改" : "选择后立即保存";
      if (continuation) continuation.hidden = dirty;
    });
  } else if (snapshot.inquiry) {
    renderPastInquiry(body, snapshot.inquiry);
    const draft = readSeeingDraft(plugin, snapshot).draft;
    if (draft) {
      const previous = body.createEl("details", { cls: "mt-visit-evidence" });
      previous.createEl("summary", { text: "此版本还有未保存的草稿 · 只读" });
      renderPastInquiry(previous, draft.edited);
      if (draft.action) previous.createEl("p", { text: draft.action });
    }
  }
  if (personal) basis(reader, snapshot, plugin, true);
  continuation = reader.createEl("section", { cls: "mt-visit-next" });
  continuation.hidden = !!state?.disabled;
  if (canContinue && options.followup?.sources.length) {
    const head = continuation.createDiv({ cls: "mt-visit-heading" });
    head.createEl("h3", { text: "后来又发生了这些事" });
    if (options.skip) visitButton(head, "这次略过", options.skip);
    entries(continuation, options.followup.sources, plugin);
  }
  if (canContinue && options.draftElsewhere) {
    continuation.createEl("p", { cls: "mt-visit-hint", text: "还有另一份草稿。先点上方「继续草稿」处理它，就可以在这里接着写。" });
  }
  if (writing || review) {
    const actions = continuation.createDiv({ cls: "mt-visit-actions" });
    if (writing) visitButton(actions, options.writeLabel || "接着写", writing, "pencil-line", "mod-cta");
    if (review) visitButton(actions, "用 AI 回看", () => review(snapshot), "sparkles");
    actions.createEl("small", { text: "另存一次回看，保留原文" });
  }
  if (!personal && snapshot.analysis) analysisBody(reader, snapshot, options, editable);
  return reader;
}
