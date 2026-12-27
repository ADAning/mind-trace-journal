import { readingProblem, readingStatus } from "./page-feedback";
import { emptyLink, emptyReading, emptyResult, firstJournal, journalSearchLink } from "./empty-reading";
import { renderHistoryReading } from "./history-reading";
import { renderSharedMemory } from "./shared-memory-ui";
import { Modal, Setting } from "obsidian";
import { EVENT_KIND_LABELS, EVENT_STATUS_LABELS } from "./conversation";
import { isOpenLoopEvent } from "./continuity";
import { LongMemory, MemoryGroup, memoryEntityKey, mergeMemoryGroup, threadTimeline } from "./long-memory";
import { editThread, followupEditor, outcomeLabels, progressRecords } from "./event-progress";
import { showMindTraceNotice } from "./runtime-preamble";

function button(parent: HTMLElement, text: string, action: () => void) {
  const el = parent.createEl("button", { text, attr: { type: "button" } });
  el.addEventListener("click", action); return el;
}
function sourceButton(parent: HTMLElement, view: any, record: any) {
  if (!record.filePath) { parent.createEl("p", { text: `${record.date} · 用户维护的记忆：${record.title}` }); return; }
  button(parent, `${record.date} · ${record.title}`, () => { void view.openJournalFile(record.filePath, record.sessionIndex, Number.isInteger(record.eventIndex) ? { eventIndex: record.eventIndex } : undefined); }).addClass("mt-memory-source");
}
class MemoryModal extends Modal {
  constructor(app, private host: any) { super(app); this.modalEl.addClass("mt-native-dialog", "mt-memory-modal"); }
  open() { if (this.host.isPrivacyUnlocked() && this.host.trackOperation(this)) super.open(); }
  cancelFromPlugin() { this.close(); }
  onClose() { this.host.untrackOperation(this); this.contentEl.empty(); }
}
/** Searchable multi-select retains selection while narrowing the list. */
class MemoryPicker extends MemoryModal {
  constructor(app, host, private heading: string, private options: { id: string; label: string }[], private chosen: Set<string>, private initialName: string, private save: (name: string, ids: string[]) => Promise<void>) { super(app, host); }
  onOpen() {
    this.setTitle(this.heading);
    this.modalEl.addClass("mt-progress-dialog");
    let name = this.initialName;
    new Setting(this.contentEl).setName("名称").addText((input) => input.setValue(name).onChange((value) => { name = value; }));
    const search = this.contentEl.createEl("input", { attr: { type: "search", placeholder: "筛选条目", "aria-label": "筛选可选条目" } });
    const counter = this.contentEl.createEl("small", { attr: { role: "status" } });
    const list = this.contentEl.createDiv({ cls: "mind-trace-memory-picker" });
    const render = () => {
      list.empty(); counter.textContent = `已选 ${this.chosen.size} 项，取消勾选可移出`;
      const matches = this.options.filter((o) => o.label.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()));
      for (const option of matches.slice(0, 100)) {
        const row = list.createEl("label");
        const input = row.createEl("input", { attr: { type: "checkbox" } }); input.checked = this.chosen.has(option.id);
        row.createSpan({ text: option.label });
        input.addEventListener("change", () => { if (input.checked) this.chosen.add(option.id); else this.chosen.delete(option.id); counter.textContent = `已选 ${this.chosen.size} 项，取消勾选可移出`; });
      }
      if (matches.length > 100) list.createEl("p", { text: `显示前 100 项，共 ${matches.length} 项，请输入关键词缩小范围。` });
    };
    search.addEventListener("input", render); render();
    const error = this.contentEl.createEl("p", { attr: { role: "alert" } });
    const footer = this.contentEl.createDiv({ cls: "mind-trace-actions" });
    const cancel = button(footer, "取消", () => this.close());
    const save = button(footer, "保存", () => {
      save.disabled = cancel.disabled = true;
      void this.save(name.trim(), [...this.chosen]).then(() => this.close()).catch((e: Error) => { error.textContent = e.message; save.disabled = cancel.disabled = false; });
    }); save.addClass("mod-cta");
  }
  onClose() { super.onClose(); }
}
function groupOptions(snapshot, kind: "entity" | "theme") {
  const options = new Map<string, string>();
  if (kind === "entity") for (const record of snapshot.eventRecords) for (const entity of record.elements) options.set(memoryEntityKey(entity), `${EVENT_KIND_LABELS[entity.kind] ?? entity.kind} · ${entity.name}`);
  else for (const entry of snapshot.entries) for (const theme of entry.themes ?? []) options.set(theme, theme);
  return options;
}
function editGroup(view: any, state: LongMemory, snapshot: any, kind: "entity" | "theme", group?: MemoryGroup) {
  const options = groupOptions(snapshot, kind);
  for (const member of group?.members ?? []) if (!options.has(member)) options.set(member, `${member}（目前无记录）`);
  new MemoryPicker(view.app, view.plugin, kind === "entity" ? "归并实体称呼" : "归并长期主题", [...options].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label)), new Set(group?.members ?? []), group?.label ?? "", async (label, members) => {
    await view.plugin.saveLongMemory(mergeMemoryGroup(state, { id: group?.id ?? crypto.randomUUID(), kind, label, members }), state);
    view.render(true);
  }).open();
}
function renderThreads(panel: HTMLElement, view: any, snapshot: any, state: LongMemory) {
  panel.addClass("mt-thread-workspace");
  const records = progressRecords(snapshot.eventRecords);
  const available = snapshot.eventRecords.filter(r => records.get(r.id) === r);
  const confirmations = new Map(state.followups.map(f => [f.eventId, f]));
  const suggestions = new Map<string, { title: string; ids: Set<string>; dates: Set<string> }>();
  for (const record of available) for (const entity of record.elements ?? []) {
    if (!["project", "activity"].includes(entity.kind) || ["工作", "上班", "开车", "沟通", "吃饭", "休息"].includes(entity.name)) continue;
    const key = memoryEntityKey(entity); const candidate = suggestions.get(key) ?? { title: entity.name, ids: new Set<string>(), dates: new Set<string>() };
    candidate.ids.add(record.id); candidate.dates.add(record.date); suggestions.set(key, candidate);
  }
  const candidates = [...suggestions.values()].filter((c) => c.dates.size >= 3 && !state.threads.some((t) => [...c.ids].every((id) => t.eventIds.includes(id)))).sort((a, b) => b.dates.size - a.dates.size).slice(0, 6);
  const loops = available.filter(r => isOpenLoopEvent(r) || confirmations.has(r.id));
  const associate = () => {
    if (panel.isConnected && view.plugin.isPrivacyUnlocked()) editThread(view, state, available);
  };
  if (!state.threads.length && !loops.length && !candidates.length) {
    const links = emptyReading(view, panel, "一件事的前前后后", available.length
      ? "选出几次提到同一件事的记录，就能按时间回看它的进展。"
      : "日记里还没有可关联的事件。整理出事件后，就能把同一件事的前后进展连起来看。");
    if (available.length) emptyLink(links, { text: "关联记录", icon: "link", run: associate });
    else journalSearchLink(view, links);
    return;
  }
  const title = panel.createDiv({ cls: "mt-thread-title" });
  title.createEl("h3", { text: "事情脉络" });
  if (available.length) button(title, "关联记录", associate).addClass("mod-cta");
  panel.createEl("p", { text: "把不同日子里写下的同一件事连起来。只显示你确认的关联，原日记保持不变。" });
  const section = (name: string, meta: string) => {
    const card = panel.createEl("details", { cls: "mind-trace-memory-card mt-thread-section" });
    const summary = card.createEl("summary", { cls: "mt-memory-line mt-thread-summary" });
    summary.createEl("strong", { text: name });
    summary.createSpan({ text: meta });
    return card;
  };
  const save = (next: LongMemory) => {
    void view.plugin.saveLongMemory(next, state).then(() => view.render(true)).catch((e: Error) => showMindTraceNotice(e.message));
  };
  const showStatus = (row: HTMLElement, record: any, detailed: boolean) => {
    const followup = confirmations.get(record.id);
    const actions = row.createDiv({ cls: "mt-thread-actions" });
    if (followup) {
      actions.createSpan({ text: outcomeLabels[followup.status], cls: "mt-thread-confirmed" });
      actions.createEl("time", { text: followup.date + " 确认", attr: { datetime: followup.date } });
    } else if (isOpenLoopEvent(record)) {
      actions.createSpan({ text: "当时" + (EVENT_STATUS_LABELS[record.status] ?? "未决") + " · 进展待确认" });
    }
    button(actions, followup ? "更新进展" : "确认进展", () => followupEditor(view, state, available, record));
    if (!followup) return;
    button(actions, "撤销确认", () => save({ ...state, followups: state.followups.filter(f => f.eventId !== record.id) }));
    if (detailed && followup.outcomeId) {
      const target = records.get(followup.outcomeId);
      const link = row.createDiv({ cls: "mt-thread-outcome" });
      if (target) {
        link.createSpan({ text: "后续记录" });
        sourceButton(link, view, target);
      } else link.createSpan({ text: "暂时找不到后续记录，重新关联前仍可能追问。" });
    }
  };
  for (const thread of state.threads) {
    const timeline = threadTimeline(thread, thread.eventIds.map(id => records.get(id)).filter(Boolean));
    const start = timeline[0]?.date;
    const end = timeline.at(-1)?.date;
    const dates = start === end ? start ?? "暂无记录" : start + " 至 " + end;
    const card = section(thread.title, dates + " · " + timeline.length + " 件");
    const tools = card.createDiv({ cls: "mt-thread-actions" });
    button(tools, "编辑关联", () => editThread(view, state, available, thread));
    const remove = button(tools, "移除脉络", () => {
      remove.hidden = true;
      const confirm = button(tools, "确认移除关联", () => save({ ...state, threads: state.threads.filter(t => t.id !== thread.id) }));
      const cancel = button(tools, "取消", () => { confirm.remove(); cancel.remove(); remove.hidden = false; remove.focus(); });
      cancel.focus();
    });
    if (timeline.length < thread.eventIds.length) card.createEl("p", { text: (thread.eventIds.length - timeline.length) + " 件事件暂时找不到，请编辑关联以核对来源。" });
    const list = card.createEl("ol", { cls: "mt-thread-history" });
    for (const [index, record] of timeline.entries()) {
      const row = list.createEl("li");
      const stage = row.createDiv({ cls: "mt-thread-stage" });
      stage.createSpan({ text: index === 0 ? "最早提起" : index === timeline.length - 1 ? "最近一次" : ["change", "decision", "progress"].includes(record.type) ? "转折与进展" : "经过" });
      sourceButton(stage, view, record);
      if (record.summary && record.title !== record.summary) row.createEl("p", { text: record.summary });
      showStatus(row, record, true);
    }
  }
  if (candidates.length) {
    const hints = section("反复提起的事", candidates.length + " 条线索");
    hints.open = !state.threads.length;
    hints.createEl("p", { text: "这些记录提到了相同的项目或活动，选出属于同一件事的记录再保存。" });
    const tools = hints.createDiv({ cls: "mt-thread-actions" });
    for (const candidate of candidates) button(tools, candidate.title + " · " + candidate.dates.size + " 天", () => editThread(view, state, available, undefined, [...candidate.ids]));
  }
  if (!loops.length) return;
  const pending = section("意向与未决的后续", loops.length + " 件");
  pending.open = !state.threads.length;
  const filters = pending.createDiv({ cls: "mt-thread-filters" });
  const search = filters.createEl("input", { attr: { type: "search", placeholder: "按日期或关键词筛选", "aria-label": "筛选意向与未决" } });
  const status = filters.createEl("select", { attr: { "aria-label": "筛选进展" } });
  for (const [value, label] of Object.entries({ "": "全部进展", pending: "待确认", ...outcomeLabels })) {
    status.createEl("option", { text: label, value });
  }
  const list = pending.createDiv({ cls: "mt-thread-loops" });
  let count = 30;
  const render = () => {
    list.empty();
    const query = search.value.trim().toLocaleLowerCase();
    const matches = loops.filter(r => (!status.value || (confirmations.get(r.id)?.status ?? "pending") === status.value) &&
      [r.date, r.title, r.summary].join(" ").toLocaleLowerCase().includes(query));
    if (!matches.length) emptyResult(list, "没有符合条件的事项。", {
      text: "清除筛选", icon: "filter-x", run: () => {
        search.value = status.value = ""; count = 30; render(); search.focus();
      }
    });
    for (const r of matches.slice(0, count)) {
      const row = list.createDiv({ cls: "mt-thread-loop" });
      sourceButton(row, view, r);
      showStatus(row, r, false);
    }
    if (matches.length > count) button(list, "显示更多", () => { count += 30; render(); });
  };
  const filter = () => { count = 30; render(); };
  search.addEventListener("input", filter);
  status.addEventListener("change", filter);
  render();
}
function renderGroups(panel: HTMLElement, view: any, snapshot: any, state: LongMemory) {
  panel.addClass("mt-clue-workspace");
  const canName = groupOptions(snapshot, "entity").size >= 2;
  const canTheme = groupOptions(snapshot, "theme").size >= 2;
  const join = (kind: "entity" | "theme") => {
    if (panel.isConnected && view.plugin.isPrivacyUnlocked()) editGroup(view, state, snapshot, kind);
  };
  if (!state.groups.length) {
    const links = emptyReading(view, panel, "同一件事，不同的叫法", canName || canTheme
      ? "把同一个人、项目或主题的不同叫法归到一起，日记里的原话会保留。"
      : "有了两种称呼或两个主题后，就可以把意思相同的归到一起。");
    if (canName) emptyLink(links, { text: "归并称呼", icon: "users", run: () => join("entity") });
    if (canTheme) emptyLink(links, { text: "归并主题", icon: "tags", run: () => join("theme") });
    if (!canName && !canTheme) journalSearchLink(view, links);
    return;
  }
  const title = panel.createDiv({ cls: "mt-thread-title" });
  title.createEl("h3", { text: "线索归并" });
  const actions = title.createDiv({ cls: "mt-thread-actions" });
  if (canName) button(actions, "归并实体称呼", () => join("entity"));
  if (canTheme) button(actions, "归并长期主题", () => join("theme"));
  panel.createEl("p", { text: "把同一条线索的不同称呼归到一起，方便在轨迹里查找。日记里仍保留原来的称呼。" });
  for (const group of state.groups) {
    const card = panel.createDiv({ cls: "mind-trace-memory-card" });
    card.createEl("strong", { text: `${group.kind === "entity" ? "实体" : "主题"} · ${group.label}` });
    const members = group.members.map(member => group.kind === "entity"
      ? member.replace(/^([^:]+):/, (_, kind) => (EVENT_KIND_LABELS[kind] ?? kind) + " ") : member);
    card.createEl("p", { text: members.join(" · ") });
    const sources = group.kind === "entity" ? snapshot.eventRecords.filter((r) => r.elements.some((e) => group.members.includes(memoryEntityKey(e)))) : snapshot.entries.filter((entry) => entry.themes.some((theme) => group.members.includes(theme))).map((entry) => ({ ...entry, title: "当天日记" }));
    const sourceList = card.createEl("details"); sourceList.createEl("summary", { text: `查看 ${sources.length} 条相关记录` });
    for (const record of sources.slice(0, 50)) sourceButton(sourceList, view, record);
    if (sources.length > 50) sourceList.createEl("p", { text: "这里展示前 50 条，完整结果可在历史提问中用归并名称查找。" });
    const tools = card.createDiv({ cls: "mt-thread-actions" });
    button(tools, "调整归并", () => editGroup(view, state, snapshot, group.kind, group));
    button(tools, "解除归并", () => { void view.plugin.saveLongMemory({ ...state, groups: state.groups.filter((g) => g.id !== group.id) }, state).then(() => view.render(true)).catch((e: Error) => showMindTraceNotice(e.message)); });
  }
}
export function renderMemoryWorkspace(panel: HTMLElement, view: any, mode: string) {
  panel.addClass("mind-trace-memory-workspace");
  panel.empty();
  const subject = { memory: "共享记忆", threads: "事情脉络", organize: "归并线索", ask: "历史记录" }[mode] ?? "历史记录";
  const alive = () => panel.isConnected && view.plugin.isPrivacyUnlocked();
  const refresh = () => { if (alive()) renderMemoryWorkspace(panel, view, mode); };
  const failed = (error: unknown) => {
    if (!alive()) return;
    panel.empty();
    readingProblem(panel, { title: "暂时无法读取" + subject, error, retry: refresh });
  };
  readingStatus(panel, "正在读取" + subject + "…");
  if (mode === "memory") { void renderSharedMemory(panel, view, refresh).catch(failed); return; }
  void view.plugin.sharedMemorySnapshot().then((shared) => {
    const snapshot = shared.snapshot;
    if (!panel.isConnected || !view.plugin.isPrivacyUnlocked()) return;
    panel.empty(); const state = view.plugin.longMemory as LongMemory;
    // Preserve saved threads, manual aliases and questions even if their
    // source diaries have since become unavailable.
    const hasContent = mode === "threads" ? state.threads.length || state.followups?.length
      : mode === "organize" ? state.groups.length : shared.items?.length || view.memoryQuestion;
    if (!snapshot.eventRecords?.length && snapshot.entries?.length === 0 && !hasContent) {
      if (mode === "threads") firstJournal(view, panel, snapshot, "一件事的前前后后", "在不同日子写到同一件事时，可以把几次记录连起来看。");
      else if (mode === "organize") firstJournal(view, panel, snapshot, "同一件事，不同的叫法", "日记里出现不同称呼后，可以把它们归到一起，原文保持不变。");
      else firstJournal(view, panel, snapshot, "问问过去的记录", "写过日记后，可以用一句话找回当时的经历和想法。");
      return;
    }
    if (snapshot.ignoredFiles) panel.createEl("p", { text: `${snapshot.ignoredFiles} 个文件无法解析，以下结果未覆盖这些记录。` });
    if (mode === "threads") renderThreads(panel, view, snapshot, state);
    else if (mode === "organize") renderGroups(panel, view, snapshot, state);
    else renderHistoryReading(panel, view, shared, id => editThread(view, state, snapshot.eventRecords, undefined, [id]));
  }).catch(failed);
}
