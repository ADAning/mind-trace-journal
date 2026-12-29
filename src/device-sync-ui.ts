import { Modal, type Component } from "obsidian";
import type { SyncConflict, SyncStatus, SyncVersion } from "./device-sync";
import { EVENT_STATUS_LABELS, EVENT_TRACE_KIND_LABELS, EVENT_TYPE_LABELS } from "./conversation";
import { showMindTraceNotice } from "./runtime-preamble";
import { passageChanges } from "./journal-comparison";

const list = (value: unknown): any[] => Array.isArray(value) ? value : [];
const written = (value: unknown): value is string => typeof value === "string" && !!value.trim();

// A readable copy of the writing only. Never serialize a sync envelope,
// credential reference, model metadata, internal key or arbitrary object.
export function draftComparisonText(draft: any): string {
  const blocks: string[] = [];
  const add = (name: string, ...values: unknown[]) => {
    const text = values.filter(written);
    if (text.length) blocks.push([name, ...text].join("\n"));
  };
  const ratings = draft?.ratings;
  const scores = [["心情", ratings?.mood], ["精力", ratings?.energy], ["压力", ratings?.stress]]
    .filter(([, score]) => Number.isFinite(score)).map(([name, score]) => name + " " + score);
  if (typeof draft?.entryTime === "string" && /^\d{2}:\d{2}$/.test(draft.entryTime)) scores.unshift("记录时间 " + draft.entryTime);
  if (scores.length) blocks.push(scores.join(" · "));
  for (const row of list(draft?.answers)) {
    add(written(row?.question) ? row.question : row?.kind === "quick" ? "随手记" : "回答", row?.answer);
  }
  if (written(draft?.inputBuffer?.text)) {
    add("还没提交的回答", draft.pendingQuestion || draft.coreQuestions?.[draft.step - 1], draft.inputBuffer.text);
  }
  add("正在修改的回答", draft?.revisiting?.text);
  for (const row of list(draft?.skippedQuestions)) {
    if (!row?.recovered && written(row?.text)) add("未提交的补答", row.question, row.text);
  }
  const edition = (name: string, page: any) => {
    if (!page) return;
    const parts: unknown[] = [page.journalTitle, page.diary];
    const line = (...words: unknown[]) => words.filter(written).join(" · ");
    for (const facet of list(page.facets)) parts.push(line(facet?.category, facet?.summary));
    for (const [label, field] of [["今日回声", page.insights], ["小行动", page.microAction], ["留给自己的问题", page.selfQuestion], ["主题", page.themes]]) {
      const contents = (Array.isArray(field) ? field : [field]).filter(written);
      if (contents.length) parts.push(line(label, contents.join("\n")));
    }
    parts.push(page.themeInput);
    const events = (label: string, rows: any[]) => {
      if (rows.length) parts.push(label);
      for (const event of rows) {
        parts.push(line(event?.title, EVENT_TYPE_LABELS[event?.type], EVENT_STATUS_LABELS[event?.status]), event?.summary);
        for (const trace of list(event?.traces)) parts.push(line(EVENT_TRACE_KIND_LABELS[trace?.kind], trace?.text), trace?.evidence);
        for (const arg of list(event?.arguments)) parts.push(line(arg?.label, arg?.entity?.name));
        for (const link of list(event?.relations)) parts.push(line(link?.subject?.name, link?.label, link?.object?.name));
      }
    };
    events("这一天的事", list(page.events));
    events("正在修改的事件", list(page.pendingEvents?.events));
    add(name, ...parts);
  };
  edition("校样", draft?.generated);
  edition("手动修改稿", draft?.proof);
  const prior = draft?.previousProof;
  const other = prior?.newer ? "新版" : "上一版";
  edition(other + "校样", prior?.generated);
  edition(other + "手动修改稿", prior?.proof);
  return blocks.join("\n\n");
}

function button(host: HTMLElement, text: string, run: () => void, context?: string) {
  const el = host.createEl("button", { text, attr: { type: "button", ...(context ? { "aria-label": text + "，" + context } : {}) } });
  el.addEventListener("click", run);
  return el;
}

function stamp(value: string) {
  const time = new Date(value);
  return Number.isFinite(time.valueOf()) ? time.toLocaleString("zh-CN", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
  }) : "更新时间未知";
}

function subject(conflict: SyncConflict) {
  if (conflict.kind === "draft" && conflict.day) return conflict.day + " 的草稿";
  return conflict.label;
}

const switches = new Set(["setting:journalRuledLines", "setting:journalFirstLineIndent", "setting:aiTasksInBackground",
  "setting:weeklyReportAutoGenerate", "setting:monthlyReportAutoGenerate"]);
function description(conflict: SyncConflict, version: SyncVersion) {
  if (version.deleted) return conflict.kind === "draft" ? "这份草稿已清除" : "此项已移除";
  if (conflict.kind === "draft") return "这份草稿还没有文字";
  if (conflict.kind === "setting") {
    if (conflict.key === "setting:security" && typeof version.value?.enabled === "boolean") {
      return version.value.enabled ? "界面保护已开启" : "界面保护已关闭";
    }
    const value: unknown = version.value;
    if (conflict.key === "setting:historyDays" && typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 30) {
      return value ? `参考最近 ${value} 天的日记` : "不参考历史日记";
    }
    if (conflict.key === "setting:autoLockMinutes" && typeof value === "number") return value + " 分钟后锁定";
    if (conflict.key === "setting:adaptiveQuestionLimit" && typeof value === "number") return "最多追问 " + value + " 次";
    if (typeof value === "number" && Number.isInteger(value)) return String(value);
    if (switches.has(conflict.key) && typeof value === "boolean") return value ? "已开启" : "已关闭";
  }
  return "此设备保留了这项内容";
}

const changed = "其他设备更新了版本，请重新核对后再选。";

export class DeviceSyncDialog extends Modal {
  readonly deviceSyncDialog = true;
  private unsubscribe?: () => void;
  private closed = false;
  private busy = false;
  private status: HTMLElement;
  private hint: HTMLElement;
  private refresh: HTMLButtonElement;
  private later: HTMLButtonElement;
  private area: HTMLElement;
  private feedback: HTMLElement;
  private signatures?: Map<string, string>;
  constructor(private host: any) { super(host.app); }

  private live() { return !this.closed && !this.host.unloading && this.host.isPrivacyUnlocked(); }
  cancelFromPlugin() {
    // Remove draft text before any native dialog close animation.
    this.area?.empty();
    this.close();
  }
  onClose() {
    this.closed = true;
    this.unsubscribe?.();
    this.host.untrackOperation(this);
    this.area?.empty();
    this.contentEl.empty();
    this.signatures = undefined;
  }
  onOpen() {
    if (!this.live() || !this.host.trackOperation(this)) { this.close(); return; }
    this.modalEl.addClass("mt-native-dialog", "mt-sync-modal");
    this.setTitle("多设备同步");
    const top = this.contentEl.createDiv({ cls: "mt-sync-head" });
    this.status = top.createEl("strong");
    this.refresh = button(top, "重新检查", () => void this.run());
    this.hint = this.contentEl.createEl("p", { cls: "mt-sync-hint" });
    this.feedback = this.contentEl.createEl("p", { cls: "mt-sync-feedback", attr: { role: "status" } });
    this.area = this.contentEl.createDiv({ cls: "mt-sync-list" });
    this.later = button(this.contentEl.createDiv({ cls: "mt-sync-end" }), "关闭", () => this.close());
    this.unsubscribe = this.host.onDeviceSyncChange(() => {
      if (!this.live()) { this.cancelFromPlugin(); return; }
      if (!this.busy) this.render();
    });
    this.render();
    if (this.host.syncStatus().enabled) void this.run();
  }

  private render(message?: string, resolved = false) {
    if (!this.live()) return;
    const { enabled, devices, pending, problem, conflicts }: SyncStatus = this.host.syncStatus();
    const count = conflicts.length;
    this.status.setText(!enabled ? "当前未使用多设备同步" : [
      `已读取 ${devices} 台设备的记录`, count ? `${count} 处需要选择` : pending || problem ? "" : "暂无分歧"
    ].filter(Boolean).join(" · "));
    const notes = [problem];
    if (pending) notes.push("其他设备有更新。请先结束当前编辑，再点「重新检查」。");
    if (count) notes.push(conflicts.some(c => c.kind === "draft") ?
      "先复制想留下的文字，或点「稍后再选」保留全部版本。" : "点「稍后再选」可以保留全部版本。");
    this.hint.setText(notes.filter(Boolean).join("\n"));
    this.later.setText(count ? "稍后再选" : "关闭");
    const old = this.signatures;
    const different = !old || old.size !== count || conflicts.some(c => old.get(c.key) !== c.signature);
    if (different) {
      const expanded = Array.from(this.area.querySelectorAll("details")).map(item => item.open);
      const opened = [...(old?.keys() ?? [])].filter((_, index) => expanded[index]);
      this.signatures = new Map(conflicts.map(c => [c.key, c.signature]));
      this.area.empty();
      for (const conflict of conflicts) this.compare(conflict, count === 1 || opened.includes(conflict.key));
    }
    if (old && different && !resolved) {
      this.feedback.setText(changed);
      this.feedback.scrollIntoView({ block: "nearest" });
    } else if (message !== undefined) this.feedback.setText(message);
  }

  private current(conflict: SyncConflict, version: SyncVersion) {
    if (!this.live() || this.busy) return false;
    const state: SyncStatus = this.host.syncStatus();
    const latest = state.conflicts.find(c => c.key === conflict.key);
    if (latest?.signature === conflict.signature && latest.versions.some(v => v.id === version.id)) return true;
    this.render(changed);
    return false;
  }

  private async run(conflict?: SyncConflict, version?: SyncVersion) {
    if (!this.live() || this.busy || (conflict && !this.current(conflict, version))) return;
    this.busy = true;
    this.refresh.disabled = true;
    this.later.disabled = !!conflict;
    this.area.inert = true;
    this.feedback.setText(conflict ? "正在保存选择…" : "正在检查各设备的记录…");
    let ok = false;
    try {
      if (conflict) await this.host.resolveSyncConflict(conflict, version.id);
      else await this.host.checkDeviceSync();
      ok = true;
    } catch { /* The host exposes a sanitized explanation in syncStatus(). */ }
    if (!this.live()) return;
    this.busy = false;
    this.refresh.disabled = this.later.disabled = this.area.inert = false;
    const success = conflict ? "已保存选择。" : "";
    const failure = conflict ? "选择未保存，请重新检查后再试。" : "检查未完成，请稍后重试。";
    this.render(ok ? success : failure, ok && !!conflict);
    if (conflict || !ok) this.feedback.scrollIntoView({ block: "nearest" });
  }

  private compare(conflict: SyncConflict, open: boolean) {
    const group = this.area.createEl("details", { cls: "mt-sync-compare" });
    group.open = open;
    const summary = group.createEl("summary");
    summary.createEl("strong", { text: subject(conflict) });
    summary.createEl("small", { text: `${conflict.versions.length} 个版本` });
    const texts = conflict.versions.map(v =>
      conflict.kind === "draft" && !v.deleted ? draftComparisonText(v.value) : "");
    const changes = texts.length === 2 && texts.every(Boolean) ? passageChanges(texts[0], texts[1]) : [];
    const jump: ((index: number) => void)[] = [];
    if (changes.length) {
      let index = 0;
      const nav = group.createDiv({ cls: "mt-sync-differences" });
      const status = nav.createEl("small", { text: "文字有 " + changes.length + " 处不同", attr: { role: "status" } });
      const locate = button(nav, "定位差异", () => {
        jump.forEach(go => go(index));
        status.setText("第 " + (index + 1) + " 处 / 共 " + changes.length + " 处");
        index = (index + 1) % changes.length;
        if (changes.length > 1) locate.setText("下一处差异");
      });
    }
    const grid = group.createDiv({ cls: "mt-sync-grid" });
    const confirm = group.createDiv({ cls: "mt-sync-confirm" });
    conflict.versions.forEach((version, i) => {
      const name = (version.local ? "本机" : "其他设备") + " · 版本 " + (i + 1);
      const context = subject(conflict) + "，" + name;
      const edition = grid.createEl("article", { cls: "mt-sync-version", attr: { "aria-label": context } });
      edition.createEl("strong", { text: name });
      edition.createEl("small", { text: stamp(version.updatedAt) });
      const text = texts[i];
      if (text) {
        const body = edition.createDiv({ cls: "mt-sync-text", attr: { role: "region", tabindex: "0", "aria-label": name + " 的草稿内容" } });
        let start = 0;
        const marks = changes.map(change => {
          const [from, to] = i ? change.backup : change.current;
          if (start < from) body.createSpan({ text: text.slice(start, from) });
          const mark = body.createEl("mark", { text: text.slice(from, to) });
          if (to === from) mark.addClass("is-insertion");
          start = to;
          return mark;
        });
        if (start < text.length) body.createSpan({ text: text.slice(start) });
        jump.push(index => {
          body.scrollTop += marks[index].getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight / 3;
        });
      } else {
        edition.createEl("p", { text: description(conflict, version) });
      }
      const tools = edition.createDiv({ cls: "mt-sync-actions" });
      if (text) {
        const copy = button(tools, "复制文字", () => {
          if (!copy.isConnected || !this.current(conflict, version)) return;
          void this.copy(copy, text);
        }, context);
      }
      const pick = button(tools, version.deleted ? "保留删除状态" : "选这份", () => {
        if (!pick.isConnected || !this.current(conflict, version)) return;
        confirm.empty();
        confirm.createEl("strong", { text: version.deleted ? `确认删除「${subject(conflict)}」？` : `确认使用「${name}」？` });
        confirm.createEl("p", { text: "确认后会结束这处分歧，其他版本将不再可选。" });
        const actions = confirm.createDiv({ cls: "mt-sync-actions" });
        const cancel = button(actions, "返回比较", () => { confirm.empty(); pick.focus(); });
        const save = button(actions, version.deleted ? "确认删除" : "确认使用", () => {
          if (save.isConnected) void this.run(conflict, version);
        });
        save.addClass(version.deleted ? "mod-warning" : "mod-cta");
        cancel.focus();
      }, context);
    });
  }
  private async copy(control: HTMLButtonElement, text: string) {
    control.disabled = true;
    let ok = false;
    try { await control.ownerDocument.defaultView.navigator.clipboard.writeText(text); ok = true; }
    catch { /* The selected text can still be copied manually. */ }
    if (!this.live() || !control.isConnected) return;
    control.disabled = false;
    control.setText(ok ? "已复制" : "重试复制");
    this.feedback.setText(ok ? "文字已复制到剪贴板。" : "未能复制，请选中文字后手动复制。");
  }
}

export function openDeviceSync(plugin: any): void {
  if (plugin.unloading) return;
  if (!plugin.isPrivacyUnlocked()) { showMindTraceNotice("请先解锁心迹，再查看多设备同步。"); return; }
  new DeviceSyncDialog(plugin).open();
}

export function mountDraftSyncNote(shell: HTMLElement, plugin: any, owner: Component, day: string) {
  if (!plugin.onDeviceSyncChange || !plugin.draftSyncNotice) return;
  const note = shell.createDiv({ cls: "mt-draft-sync-note", attr: { role: "status" } });
  const update = () => {
    const text = plugin.draftSyncNotice(day);
    if (text !== note.textContent) note.setText(text);
    note.hidden = !text;
  };
  update();
  owner.register(plugin.onDeviceSyncChange(update));
}

export function mountSyncReminder(shell: HTMLElement, plugin: any, owner: Component) {
  if (!plugin.onDeviceSyncChange) return;
  const spot = shell.createDiv({ cls: "mt-sync-reminder" });
  const note = spot.createSpan({ attr: { role: "status" } });
  const open = button(spot, "查看同步", () => openDeviceSync(plugin));
  const update = () => {
    if (!plugin.isPrivacyUnlocked()) { spot.hidden = true; note.empty(); return; }
    const { conflicts, pending, problem }: SyncStatus = plugin.syncStatus();
    spot.hidden = !conflicts.length && !pending && !problem;
    note.setText(conflicts.length ? `不同设备上有 ${conflicts.length} 处改动需要选择。` :
      problem ? "多设备同步需要检查。" : pending ? "还有其他设备的更新待接收。" : "");
    open.setText(conflicts.length ? "比较版本" : "查看同步");
  };
  update();
  owner.register(plugin.onDeviceSyncChange(update));
}
