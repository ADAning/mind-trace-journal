import { Component, Modal, Setting, setIcon, type App } from "obsidian";
import { localDateString } from "./date-utils";
import { recordFollowup, threadTimeline, type LongMemory, type MemoryThread, type MemoryFollowup } from "./long-memory";
import { showMindTraceNotice } from "./runtime-preamble";

type EventRef = {
  id: string; filePath: string; date: string; time: string; sessionIndex: number; eventIndex: number;
  title: string; summary: string;
};
type EventHost = {
  app: App;
  longMemory: LongMemory;
  historyIndex: { load(): Promise<{ eventRecords: EventRef[] }> };
  isPrivacyUnlocked(): boolean;
  onMetricsChanged(fn: () => void): () => void;
  saveLongMemory(next: LongMemory, expected: LongMemory): Promise<void>;
  openSavedJournalFile(path: string, session: number, event: EventRef): Promise<void>;
  trackOperation(dialog: Modal): boolean;
  untrackOperation(dialog: Modal): void;
};
type EditorView = { plugin: EventHost; render(preserve: boolean): void };
export const outcomeLabels = { ongoing: "仍在继续", resolved: "已完成", paused: "暂时放下", abandoned: "不再继续" };

/** A duplicate event id cannot identify a single source in the shared index. */
export function progressRecords(records: EventRef[], today = localDateString(new Date())) {
  const unique = new Map<string, EventRef>();
  const duplicate = new Set<string>();
  for (const record of records) {
    if (!record.id || !record.filePath || !record.date || record.date > today) continue;
    if (unique.has(record.id)) duplicate.add(record.id);
    unique.set(record.id, record);
  }
  for (const id of duplicate) unique.delete(id);
  return unique;
}

function requireSameEvent(current: Map<string, EventRef>, expected?: EventRef) {
  const event = current.get(expected?.id);
  if (!expected || !event || event.filePath !== expected.filePath || event.date !== expected.date ||
      event.sessionIndex !== expected.sessionIndex || event.time !== expected.time ||
      event.title !== expected.title || event.summary !== expected.summary) {
    throw new Error("事件已变动或无法唯一定位，请重新打开记录后再试。");
  }
  return event;
}

/** Walk only explicitly confirmed paths. In particular, two different plans
 * that cite the same outcome are not automatically each other's history. */
export function eventConnections(state: LongMemory, id: string) {
  const threads = state.threads.filter(thread => thread.eventIds.includes(id));
  const next = new Map<string, MemoryFollowup>();
  const previous = new Map<string, string[]>();
  for (const item of state.followups) {
    next.set(item.eventId, item);
    if (item.outcomeId) {
      const parents = previous.get(item.outcomeId) ?? [];
      parents.push(item.eventId);
      previous.set(item.outcomeId, parents);
    }
  }
  const ids = new Set([id]);
  for (const ancestor of ids) for (const parent of previous.get(ancestor) ?? []) ids.add(parent);
  let outcome = next.get(id)?.outcomeId;
  while (outcome && !ids.has(outcome)) {
    ids.add(outcome);
    outcome = next.get(outcome)?.outcomeId;
  }
  const confirmedIds = [...ids];
  for (const thread of threads) for (const related of thread.eventIds) ids.add(related);
  return { threads, ids, confirmedIds, confirmation: next.get(id), next };
}

export function linkEvents(state: LongMemory, records: Map<string, EventRef>, before: Map<string, EventRef>,
  eventIds: string[], title: string, thread?: MemoryThread, anchor?: EventRef): LongMemory {
  const ids = [...new Set(eventIds)];
  if (!title.trim() || title.trim().length > 100) throw new Error("请给这件事取一个 100 字以内的名称。");
  if (!ids.length) throw new Error("请至少选择一件事件。");
  if (anchor && (ids.length < 2 || !ids.includes(anchor.id))) throw new Error("请再选一件相关的事件。");
  for (const id of ids) {
    // Preserve missing members of an older thread until the user deselects them.
    if (!before.has(id) && thread?.eventIds.includes(id) && !records.has(id)) continue;
    requireSameEvent(records, before.get(id));
  }
  if (state.threads.some(t => t.id !== thread?.id && t.eventIds.length === ids.length && t.eventIds.every(id => ids.includes(id)))) {
    throw new Error("这些事件已有相同的关联，请打开原来的脉络。");
  }
  const item = { id: thread?.id ?? crypto.randomUUID(), title: title.trim(), eventIds: ids };
  return { ...state, threads: thread ? state.threads.map(t => t.id === thread.id ? item : t) : [...state.threads, item] };
}

function action(parent: HTMLElement, label: string, run: () => void, cls = "mt-note-control") {
  const button = parent.createEl("button", { cls, text: label, attr: { type: "button" } });
  button.addEventListener("click", run);
  return button;
}

async function currentRecords(plugin: EventHost) {
  if (!plugin.isPrivacyUnlocked()) throw new Error("请先解锁心迹。");
  const snapshot = await plugin.historyIndex.load();
  if (!plugin.isPrivacyUnlocked()) throw new Error("请先解锁心迹。");
  return progressRecords(snapshot.eventRecords);
}

/** Readers and 轨迹 share both editors. Mutations are version checked and
 * only touch the user's local links and confirmations, never diary text. */
class EventDialog extends Modal {
  constructor(private view: EditorView, private state: LongMemory, private heading: string,
    private form: (modal: EventDialog) => (fresh: Map<string, EventRef>) => LongMemory) {
    super(view.plugin.app);
    this.modalEl.addClass("mt-native-dialog", "mt-memory-modal", "mt-progress-dialog");
  }
  open() {
    const host = this.view.plugin;
    if (host.isPrivacyUnlocked() && host.trackOperation(this)) super.open();
  }
  cancelFromPlugin() { this.close(); }
  onClose() { this.view.plugin.untrackOperation(this); this.contentEl.empty(); }
  onOpen() {
    this.setTitle(this.heading);
    const read = this.form(this);
    const error = this.contentEl.createDiv({ attr: { role: "alert" } });
    const footer = this.contentEl.createDiv({ cls: "mind-trace-actions" });
    const cancel = action(footer, "取消", () => this.close(), "mt-progress-cancel");
    const save = action(footer, "保存", () => {
      save.disabled = cancel.disabled = true;
      void currentRecords(this.view.plugin).then(async records => {
        if (!save.isConnected) return;
        const updated = read(records);
        await this.view.plugin.saveLongMemory(updated, this.state);
        if (!save.isConnected) return;
        this.close();
        this.view.render(true);
      }).catch((e: Error) => {
        if (error.isConnected) { error.setText(e.message); save.disabled = cancel.disabled = false; }
      });
    }, "mod-cta");
  }
}

function choices(parent: HTMLElement, options: EventRef[], checked: Set<string>, single: boolean, hasAnchor = false) {
  const search = parent.createEl("input", { attr: { type: "search", placeholder: "按日期或关键词筛选", "aria-label": "按日期或关键词筛选事件" } });
  const count = parent.createEl("small", { attr: { role: "status" } });
  const list = parent.createDiv({ cls: "mind-trace-memory-picker" });
  const name = "mt-progress-" + crypto.randomUUID();
  const selected = () => {
    if (!single) { count.setText((hasAnchor ? "另选 " : "已选 ") + checked.size + " 件"); return; }
    const chosen = options.find(item => checked.has(item.id));
    count.setText(chosen ? "已选 " + chosen.date + " · " + chosen.title : "仅确认状态");
  };
  const draw = () => {
    list.empty();
    const tokens = search.value.trim().toLocaleLowerCase().split(/\s+/u);
    const matches = options.filter(item => {
      const terms = [item.date, item.title, item.summary].join(" ").toLocaleLowerCase();
      return tokens.every(t => terms.includes(t));
    });
    const append = (id: string, label: string) => {
      const row = list.createEl("label");
      const input = row.createEl("input", { attr: { name, type: single ? "radio" : "checkbox" } });
      input.checked = checked.has(id) || (single && id === "" && !checked.size);
      row.createSpan({ text: label });
      input.addEventListener("change", () => {
        if (single) checked.clear();
        if (input.checked && id) checked.add(id);
        else checked.delete(id);
        selected();
      });
    };
    if (single) append("", "仅确认状态，不关联后续记录");
    if (!matches.length) list.createEl("p", { text: search.value.trim() ? "没有找到匹配的事件。" : "没有其他可关联的记录。" });
    let shown = 0;
    const more = () => {
      for (const item of matches.slice(shown, shown + 60)) append(item.id, item.date + " · " + item.title);
      shown += 60;
      if (matches.length > shown) {
        const button = action(list, "显示更多", () => { button.remove(); more(); }, "mt-progress-more");
      }
    };
    more();
    selected();
  };
  search.addEventListener("input", draw);
  draw();
  return selected;
}

export function editThread(view: EditorView, state: LongMemory, records: EventRef[], thread?: MemoryThread,
  selected: string[] = [], anchor?: EventRef) {
  const indexed = progressRecords(records);
  new EventDialog(view, state, thread ? "编辑事情脉络" : "关联记录", dialog => {
    const parent = dialog.contentEl;
    const checked = new Set(thread?.eventIds ?? selected);
    let title = thread?.title ?? anchor?.title.slice(0, 100) ?? "";
    if (anchor) parent.createEl("p", { text: anchor.date + " · " + anchor.title });
    new Setting(parent).setName("脉络名称").addText(input => input.setValue(title).onChange(value => { title = value; }));
    const options = Array.from(indexed.values()).filter(item => item.id !== anchor?.id);
    if (anchor) checked.delete(anchor.id);
    const missing = [...checked].filter(id => !indexed.has(id));
    const updateCount = choices(parent, options.sort((a, b) => Number(checked.has(b.id)) - Number(checked.has(a.id))), checked, false, Boolean(anchor));
    for (const id of missing) {
      const label = parent.createEl("label", { cls: "mt-progress-lost" });
      const keep = label.createEl("input", { attr: { type: "checkbox" } });
      keep.checked = true;
      keep.addEventListener("change", () => { if (keep.checked) checked.add(id); else checked.delete(id); updateCount(); });
      label.createSpan({ text: "来源暂时缺失，取消勾选可移出" });
    }
    return fresh => linkEvents(state, fresh, indexed, anchor ? [anchor.id, ...checked] : [...checked], title, thread, anchor);
  }).open();
}

export function followupEditor(view: EditorView, state: LongMemory, records: EventRef[], record: EventRef) {
  const indexed = progressRecords(records);
  const prior = state.followups.find(f => f.eventId === record.id);
  new EventDialog(view, state, "这件事后来怎么样了", dialog => {
    const parent = dialog.contentEl;
    parent.createEl("p", { text: record.date + " · " + record.title });
    let status = prior?.status ?? "ongoing";
    new Setting(parent).setName("现在的状态").addDropdown(select => select.addOptions(outcomeLabels).setValue(status)
      .onChange(value => { status = value as typeof status; }));
    parent.createEl("p", { text: "完成或放下后会暂停追问，选「仍在继续」可以恢复。原日记保持不变。" });
    const possible = Array.from(indexed.values()).filter(item => item.id !== record.id && item.date + item.time >= record.date + record.time);
    const checked = new Set<string>();
    if (prior?.outcomeId) {
      if (possible.some(item => item.id === prior.outcomeId)) checked.add(prior.outcomeId);
      else parent.createEl("p", { text: "之前关联的后续已无法核对，请重新选择或只确认状态。" });
    }
    choices(parent, possible, checked, true);
    return fresh => {
      requireSameEvent(fresh, record);
      const outcomeId = Array.from(checked)[0] ?? "";
      if (outcomeId) requireSameEvent(fresh, indexed.get(outcomeId));
      return recordFollowup(state, { eventId: record.id, outcomeId, status, date: localDateString(new Date()) }, [...fresh.values()]);
    };
  }).open();
}

/** One controller per rendered reader. A draft has no durable event ids yet.
 * Navigating the picker replaces the target without remounting the diary. */
export class JournalProgress extends Component {
  private current: { host: HTMLElement; source: EventRef } | null = null;
  private generation = 0;
  constructor(readonly plugin: EventHost, private filePath: string, private date: string,
    private time: string, private sessionIndex: number) { super(); }
  onload() { this.register(this.plugin.onMetricsChanged(() => this.render())); }
  onunload() { this.current = null; this.generation++; }
  show = (parent: HTMLElement, event: { id?: string; title: string; summary?: string }, eventIndex: number) => {
    const { filePath, date, time, sessionIndex } = this;
    const id = event.id?.trim() || `${filePath}#${sessionIndex}:${eventIndex}`;
    const host = parent.createEl("section", { cls: "mt-event-progress", attr: { "aria-label": "这件事的后续" } });
    this.current = { host, source: { id, filePath, date, time, sessionIndex, eventIndex, title: event.title, summary: event.summary ?? "" } };
    this.render();
  };
  render() {
    if (!this.current || !this.plugin.isPrivacyUnlocked()) return;
    const { host, source } = this.current;
    const token = ++this.generation;
    const live = () => token === this.generation && host.isConnected && this.plugin.isPrivacyUnlocked();
    const state = this.plugin.longMemory;
    const { confirmation, ids, confirmedIds, threads, next } = eventConnections(state, source.id);
    const hasProgress = Boolean(confirmation || threads.length || ids.size > 1);
    host.empty();
    const head = host.createDiv({ cls: "mt-progress-head" });
    if (hasProgress) {
      const title = head.createDiv({ cls: "mt-progress-title" });
      setIcon(title.createSpan({ cls: "mt-folio-icon", attr: { "aria-hidden": "true" } }), "git-branch");
      title.createEl("strong", { text: "这件事的后续" });
    }
    const controls = head.createDiv({ cls: "mt-progress-tools" });
    const withRecords = async (run: (records: Map<string, EventRef>, record: EventRef) => void | Promise<void>) => {
      try {
        const indexed = await currentRecords(this.plugin);
        if (!live()) return;
        if (state !== this.plugin.longMemory) { this.render(); return; }
        await run(indexed, requireSameEvent(indexed, source));
      } catch (e) {
        if (!live()) return;
        host.querySelector(".mt-progress-error")?.remove();
        host.createEl("p", { cls: "mt-progress-error", attr: { role: "alert" }, text: (e as Error).message });
      }
    };
    const edit = (thread?: MemoryThread) => void withRecords((records, record) =>
      editThread(this, state, [...records.values()], thread, [], thread ? undefined : record));
    action(controls, "关联记录", () => edit());
    action(controls, confirmation ? "更新进展" : "确认进展", () => void withRecords((records, record) =>
      followupEditor(this, state, [...records.values()], record)));
    const showConfirmation = () => {
      if (!confirmation) return;
      const row = host.createDiv({ cls: "mt-progress-confirmed" });
      row.createEl("strong", { text: outcomeLabels[confirmation.status] });
      row.createSpan({ text: confirmation.date + " 确认" });
      const undo = action(row, "撤销确认", () => {
        undo.disabled = true;
        void withRecords(async () => {
          await this.plugin.saveLongMemory({ ...state, followups: state.followups.filter(f => f.eventId !== source.id) }, state);
          if (live()) this.render();
        }).finally(() => { if (live()) undo.disabled = false; });
      });
    };
    if (!hasProgress) return;
    const drawTimeline = (members: string[], records: Map<string, EventRef>, title: string) => {
      const timeline = threadTimeline({ id: "", title, eventIds: members }, members.map(id => records.get(id)).filter(Boolean));
      const list = host.createEl("ol", { cls: "mt-progress-line", attr: { "aria-label": title + "，按日期排列" } });
      for (const item of timeline) {
        const row = list.createEl("li");
        const current = item.id === source.id;
        const link = current ? row.createDiv({ cls: "mt-progress-entry", attr: { "aria-current": "true" } })
          : action(row, "", () => void withRecords(fresh => {
            const event = requireSameEvent(fresh, item);
            void this.plugin.openSavedJournalFile(event.filePath, event.sessionIndex, event)
              .catch((e: Error) => showMindTraceNotice(e.message));
          }), "mt-note-control mt-progress-entry");
        link.createEl("time", { text: item.date, attr: { datetime: item.date } });
        link.createSpan({ text: item.title });
        const status = next.get(item.id);
        if (current) link.createEl("small", { text: "当前事件" });
        else if (status) link.createEl("small", { text: outcomeLabels[status.status] });
      }
      if (timeline.length < members.length) host.createEl("p", { text: "有些关联已无法定位，请重新核对来源。" });
    };
    void withRecords(records => {
      showConfirmation();
      if (confirmedIds.length > 1 && !threads.some(thread => confirmedIds.every(id => thread.eventIds.includes(id)))) {
        drawTimeline(confirmedIds, records, "前后记录");
      }
      for (const thread of threads) {
        const row = host.createDiv({ cls: "mt-progress-thread" });
        row.createEl("strong", { text: thread.title });
        action(row, "编辑关联", () => edit(thread));
        drawTimeline(thread.eventIds, records, thread.title);
      }
    });
  }
}
