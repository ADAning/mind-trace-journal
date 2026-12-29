import { emptyReading, emptyResult, firstJournal, journalSearchLink } from "./empty-reading";
import { variedMatches } from "./history-recall";
import { answerReference } from "./answer-reference";
import { Modal, Setting, TFile } from "obsidian";
import { localDateString, parseLocalDate, periodWeekStart } from "./date-utils";
import { MemoryItem, MemoryStatus, MEMORY_KIND_LABELS, MEMORY_STATUS_LABELS, queryMemory, type MemoryQuery, type MemoryResult } from "./shared-memory";
import { periodQuery, writingQuery } from "./memory-queries";
import { writingMaterials } from "./follow-up-context";
import { callbackShownToday } from "./continuity";

function button(parent: HTMLElement, text: string, action: () => void) {
  const element = parent.createEl("button", { text, attr: { type: "button" } });
  element.addEventListener("click", action); return element;
}
function sources(parent: HTMLElement, view: any, memory: MemoryItem) {
  for (const [title, refs] of [["来源依据", memory.sources], ["反向证据", memory.counterSources]] as const) {
    if (!refs.length) continue;
    const section = parent.createEl("details", { cls: "mt-memory-sources" }); section.createEl("summary", { text: `${title} · ${refs.length} 条` });
    for (const ref of refs) {
      const row = section.createDiv({ cls: "mind-trace-memory-evidence" });
      button(row, `${ref.date} · 打开原记录`, () => {
        if (ref.id.startsWith("mirror-attempt:")) {
          const file = view.plugin.app.vault.getAbstractFileByPath(ref.filePath);
          if (file instanceof TFile) void view.plugin.openMindTraceFile(file);
        } else void view.openJournalFile(ref.filePath, ref.sessionIndex, ref.eventIndex === undefined ? undefined : { eventIndex: ref.eventIndex });
      });
      row.createEl("p", { text: ref.text });
    }
  }
}
class MemoryEditor extends Modal {
  constructor(private view: any, private memory: MemoryItem, private revision: number, private available: MemoryItem[], private refresh: () => void) { super(view.app); }
  open() { if (this.view.plugin.isPrivacyUnlocked() && this.view.plugin.trackOperation(this)) super.open(); }
  cancelFromPlugin() { this.close(); }
  onClose() { this.view.plugin.untrackOperation(this); this.contentEl.empty(); }
  onOpen() {
    const memory = this.memory; let text = memory.text; let status = memory.status; let note = "";
    this.setTitle("维护这条记忆");
    this.modalEl.addClass("mt-native-dialog", "mind-trace-memory-editor");
    this.contentEl.createEl("p", { text: "修正只影响之后的记忆读取，原日记与已生成报告保留原样。确认一条观察也不会把它变成原始事实。" });
    new Setting(this.contentEl).setClass("mind-trace-memory-field").setName("记忆内容").addTextArea(input => input.setValue(text).onChange(value => { text = value; }));
    new Setting(this.contentEl).setName("当前状态").addDropdown(input => input.addOptions(MEMORY_STATUS_LABELS).setValue(status).onChange(value => { status = value as MemoryStatus; }));
    new Setting(this.contentEl).setClass("mind-trace-memory-field").setName("修正说明").addTextArea(input => input.setPlaceholder("例如：当时是时间冲突，不是抗拒分享").onChange(value => { note = value; }));
    const supportIds = new Set(memory.sources.map(s => s.id));
    const counterIds = new Set(memory.counterSources.map(s => s.id));
    const evidenceOptions = [...new Map([...memory.sources, ...memory.counterSources, ...this.available.filter(m => m.origin === "journal").flatMap(m => m.sources)].map(s => [s.id, s])).values()];
    const picker = this.contentEl.createEl("details", { cls: "mind-trace-memory-card" });
    picker.createEl("summary", { text: "关联或拆分依据、添加反例" });
    picker.createEl("p", { text: "勾选支持与后续记录，或保留反向证据。取消勾选可拆开关联；这不会修改原日记。" });
    const filter = picker.createEl("input", { attr: { type: "search", "aria-label": "筛选关联依据", placeholder: "按日期或内容筛选" } });
    const options = picker.createDiv({ cls: "mind-trace-memory-picker" });
    const count = picker.createEl("p", { attr: { role: "status" } });
    const updateCount = () => count.setText(`已选 ${supportIds.size} 条支持记录、${counterIds.size} 条反例`);
    const drawOptions = () => {
      options.empty(); updateCount();
      const matches = evidenceOptions.filter(s => `${s.date} ${s.text}`.includes(filter.value));
      for (const ref of matches.slice(0, 60)) {
        const row = options.createDiv({ cls: "mind-trace-memory-evidence" });
        row.createEl("p", { text: `${ref.date} · ${ref.text.slice(0, 180)}` });
        const toggles = row.createDiv({ cls: "mt-memory-evidence-actions" });
        for (const [label, selected, other] of [["支持／后续", supportIds, counterIds], ["反向证据", counterIds, supportIds]] as const) {
          const field = toggles.createEl("label"); const checkbox = field.createEl("input", { attr: { type: "checkbox" } }); checkbox.checked = selected.has(ref.id);
          field.createSpan({ text: label });
          checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
              selected.add(ref.id);
              other.delete(ref.id);
              for (const input of toggles.querySelectorAll("input")) if (input !== checkbox) input.checked = false;
            } else selected.delete(ref.id);
            updateCount();
          });
        }
      }
      if (!matches.length) options.createEl("p", { text: "没有匹配的依据，试试换个日期或关键词。" });
      if (matches.length > 60) options.createEl("p", { text: "显示前 60 条，请输入关键词缩小范围。" });
    };
    filter.addEventListener("input", drawOptions); picker.addEventListener("toggle", () => { if (picker.open) drawOptions(); });
    sources(this.contentEl, this.view, memory);
    const error = this.contentEl.createEl("p", { attr: { role: "alert" } });
    const actions = this.contentEl.createDiv({ cls: "mind-trace-dialog-actions" });
    button(actions, "取消", () => this.close());
    const save = button(actions, "保存修正", () => {
      save.disabled = true;
      void this.view.plugin.reviseSharedMemory(memory, { text, status, note, supportIds: [...supportIds], counterIds: [...counterIds] }, this.revision).then(() => { this.close(); this.refresh(); }).catch((e: Error) => { error.textContent = e.message; save.disabled = false; });
    }); save.addClass("mod-cta");
  }
}
const purposes: Record<MemoryQuery["purpose"], string> = {
  "follow-up": "日记追问", journal: "整理日记", weekly: "周记回顾", monthly: "月记回顾", mirror: "照见", history: "历史查找"
};

function recallInspector(panel: HTMLElement, view: any, data: any, search: HTMLInputElement) {
  const host = view.plugin;
  const inspector = panel.createEl("details", { cls: "mind-trace-memory-card mt-memory-inspector" });
  inspector.createEl("summary", { text: "查看不同场景会想起什么" });
  const hint = inspector.createEl("p");
  const form = inspector.createEl("form", { cls: "mind-trace-memory-query" });
  const scene = form.createEl("select", { attr: { "aria-label": "召回场景" } });
  for (const [value, label] of Object.entries(purposes)) scene.createEl("option", { value, text: label });
  const today = localDateString(new Date());
  const date = form.createEl("input", { value: today, attr: { type: "date", "aria-label": "记录或回顾截止日期", max: today, required: "" } });
  form.createEl("button", { text: "查看召回依据", attr: { type: "submit" } });
  const recalled = inspector.createDiv({ attr: { "aria-live": "polite" } });
  let version = 0;
  const reset = () => {
    ++version;
    recalled.empty();
    const writing = scene.value === "follow-up" || scene.value === "journal";
    const period = scene.value === "weekly" || scene.value === "monthly";
    hint.setText((writing ? "把上方输入当作当天的回答，只看所选日期以前的记忆。" :
      period ? "按所选日期所在的自然周或月，查看截至这一天能找到的前情。上方搜索词只筛选下方列表。" :
        scene.value === "mirror" ? "用上方问题查找相关记忆。实际照见还会核对你选择的来源。" : "按上方内容查找截至所选日期的记录。") +
        "仅在本地预览，不调用模型。");
  };
  for (const control of [search, date, scene]) control.addEventListener(control === scene ? "change" : "input", reset);
  reset();
  const inspect = async () => {
    const token = ++version;
    recalled.empty();
    const current = () => version === token && recalled.isConnected && !host.unloading && host.isPrivacyUnlocked();
    if (!current()) return;
    const purpose = scene.value as MemoryQuery["purpose"];
    const text = search.value.trim(), asOf = date.value;
    if (!parseLocalDate(asOf) || asOf > localDateString(new Date())) throw new Error("请核对日期。");
    const writing = purpose === "follow-up" || purpose === "journal";
    let query: MemoryQuery;
    if (purpose === "weekly" || purpose === "monthly") {
      host.assertSharedMemoryCurrent(data);
      const start = purpose === "weekly" ? periodWeekStart(asOf) : asOf.slice(0, 8) + "01";
      query = periodQuery(purpose, start, asOf, data.snapshot.eventRecords ?? [], host.settings.weeklyReportExperience?.callbackRange);
    } else {
      if (!text) { recalled.setText("请先在上方搜索框写下一段回答或问题。"); search.focus(); return; }
      query = writing ? writingQuery(purpose, text, asOf, host.settings.historyDays) :
        { purpose, text, asOf, limit: purpose === "mirror" ? 24 : 16 };
    }
    recalled.setText("正在本地查找…");
    try {
      const result: MemoryResult = await host.querySharedMemory(query);
      if (!current()) return;
      host.assertSharedMemoryCurrent(result);
      recalled.empty();
      const callbacks = purpose === "follow-up" && !callbackShownToday(host.callbackHistory)
        ? { now: parseLocalDate(asOf), history: host.callbackHistory } : undefined;
      const materials = writing ? writingMaterials(result, callbacks) : null;
      const mentions = new Set(materials?.candidates.map(c => c.sourceId) ?? []);
      const rows = result.items.filter(m => !materials || materials.included.has(m.id));
      const head = query.preferencesOnly ? "已关闭日记历史，只使用已确认的偏好。" :
        `近期覆盖 ${result.coverage.recentDays} 个记录日，更早覆盖 ${result.coverage.baselineDays} 个记录日。`;
      recalled.createEl("p", { text: head + (result.coverage.ignoredFiles ? `另有 ${result.coverage.ignoredFiles} 篇记录未能读取。` : "") });
      for (const memory of rows) {
        const use = memory.use === "control" ? "偏好或修正" : mentions.has(memory.id) ? "可提及的候选" :
          writing ? "只作背景" : purpose === "history" ? "本地匹配" : "待核对的线索";
        const card = recalled.createDiv({ cls: "mind-trace-memory-evidence" });
        card.createEl("strong", { text: [memory.end, use, memory.reason].filter(Boolean).join(" · ") });
        card.createEl("p", { text: memory.match?.excerpt ?? memory.text });
        sources(card, view, memory);
      }
      if (!rows.length && !query.preferencesOnly) recalled.createEl("p", { text: "这次没有找到可用的记忆。" });
    } catch (error) {
      if (current()) recalled.setText(error instanceof Error ? error.message : "读取失败，请重试。");
    }
  };
  form.addEventListener("submit", event => {
    event.preventDefault();
    void inspect().catch((error: Error) => {
      if (recalled.isConnected && host.isPrivacyUnlocked()) recalled.setText(error.message);
    });
  });
}

/** Uses the existing memory workspace and native controls; no second view lifecycle. */
export async function renderSharedMemory(panel: HTMLElement, view: any, refresh: () => void) {
  const host = view.plugin;
  const data = await host.sharedMemorySnapshot();
  if (!panel.isConnected || !host.isPrivacyUnlocked()) return;
  panel.empty();
  if (!data.items.length) {
    const title = "日记里留下的记忆";
    if (data.snapshot.entries?.length) {
      const links = emptyReading(view, panel, title, "暂时没有可供追问和回顾使用的记忆。日记原文仍可以直接查找。");
      journalSearchLink(view, links);
    } else firstJournal(view, panel, data.snapshot, title, "这里会列出追问和回顾用到的记忆，可以回到原文核对或修正。");
    return;
  }
  panel.createEl("h3", { text: "共享记忆" });
  panel.createEl("p", { text: "日记、回顾和照见共用这些记忆。你可以查看依据、修正内容和状态。来源变化后，相关记忆会等待复核。" });
  const controls = panel.createDiv({ cls: "mind-trace-memory-query" });
  const search = controls.createEl("input", { attr: { type: "search", placeholder: "搜索人物、事情或变化", "aria-label": "搜索共享记忆" } });
  const kind = controls.createEl("select", { attr: { "aria-label": "记忆类型" } });
  kind.createEl("option", { value: "all", text: "全部类型" });
  for (const [key, label] of Object.entries(MEMORY_KIND_LABELS)) kind.createEl("option", { value: key, text: label });
  const status = controls.createEl("select", { attr: { "aria-label": "记忆状态" } });
  status.createEl("option", { value: "all", text: "全部状态" });
  for (const [key, label] of Object.entries(MEMORY_STATUS_LABELS)) status.createEl("option", { value: key, text: label });
  recallInspector(panel, view, data, search);
  const result = panel.createDiv({ cls: "mt-shared-results" });
  let shown = 40;
  const render = () => {
    result.empty();
    const matches = data.items.filter((m: MemoryItem) => (kind.value === "all" || m.kind === kind.value) && (status.value === "all" || m.status === status.value) && `${m.text} ${m.topics.join(" ")}`.toLocaleLowerCase().includes(search.value.toLocaleLowerCase())).sort((a: MemoryItem, b: MemoryItem) => Number(b.status === "needs-review") - Number(a.status === "needs-review") || b.end.localeCompare(a.end));
    if (matches.length || data.snapshot.ignoredFiles) result.createEl("p", { cls: "mt-memory-count", attr: { role: "status" }, text: `${matches.length} 条记忆${matches.length > shown ? ` · 显示前 ${shown} 条` : ""}${data.snapshot.ignoredFiles ? ` · ${data.snapshot.ignoredFiles} 篇来源记录无法解析。` : ""}` });
    for (const memory of matches.slice(0, shown) as MemoryItem[]) {
      const card = result.createEl("details", { cls: "mind-trace-memory-card" });
      const summary = card.createEl("summary", { cls: "mt-memory-line" });
      summary.createSpan({ cls: "mt-memory-kind", text: MEMORY_KIND_LABELS[memory.kind] });
      summary.createSpan({ cls: "mt-memory-preview", text: memory.text });
      summary.createEl("time", { cls: "mt-memory-date", text: memory.end, attr: { datetime: memory.end } });
      const state = summary.createSpan({ cls: "mt-memory-status", text: MEMORY_STATUS_LABELS[memory.status] });
      if (memory.status === "needs-review") state.addClass("is-pending");
      card.createEl("p", { text: `${memory.start} — ${memory.end} · 形成／生效于 ${memory.knownAt}${memory.hypothesis ? " · 解释或待验证观察" : " · 来源记录"}` });
      if (memory.reason && memory.reason !== memory.text) card.createEl("p", { cls: "mt-memory-reason", text: memory.reason });
      sources(card, view, memory);
      const actions = card.createDiv({ cls: "mt-memory-tools" });
      if (memory.documentPath) button(actions, "打开来源记录", () => {
        const file = view.plugin.app.vault.getAbstractFileByPath(memory.documentPath);
        if (file instanceof TFile) void view.plugin.openMindTraceFile(file);
      });
      button(actions, "修正内容和状态", () => new MemoryEditor(view, memory, data.revision, data.base, refresh).open());
      const revisions = host.sharedMemory.revisions.filter(r => r.memoryId === memory.id);
      if (revisions.length) {
        const history = card.createEl("details"); history.createEl("summary", { text: `维护历史 · ${revisions.length} 次` });
        for (const revision of [...revisions].reverse()) history.createEl("p", { text: `${revision.effectiveDate} · ${MEMORY_STATUS_LABELS[revision.status]}：${revision.text}${revision.note ? `（${revision.note}）` : ""}` });
        const original = data.base.find(m => m.id === memory.id);
        if (original) button(history, "撤销修正，恢复来源内容", () => {
          void host.reviseSharedMemory(memory, { text: original.text, status: original.status, relatedIds: original.relatedIds, supportIds: original.sources.map(s => s.id), counterIds: original.counterSources.map(s => s.id), note: "用户撤销修正，恢复当前来源内容" }, data.revision).then(refresh).catch((e: Error) => { history.createEl("p", { text: e.message, attr: { role: "alert" } }); });
        });
      }
    }
    if (matches.length > shown) button(result, "显示更多", () => { shown += 40; render(); });
    if (!matches.length) {
      emptyResult(result, "没有符合当前条件的记忆。", {
        text: "清除筛选", icon: "filter-x", run: () => {
          search.value = ""; kind.value = status.value = "all"; shown = 40; render(); search.focus();
        }
      });
    }
  };
  for (const control of [search, kind, status]) control.addEventListener(control === search ? "input" : "change", () => { shown = 40; render(); });
  render();
}

export function sharedHistorySearch(data: any, question: string, asOf: string, allLocalMatches = true) {
  const result = queryMemory(data.items, data.snapshot, { purpose: "history", text: question, asOf, limit: 16, allLocalMatches });
  const diaries = new Map<string, any>((data.snapshot.entries ?? []).map(e => ["diary:" + e.id, e]));
  // Preserve the identity of the memory in the inspector. The reader can
  // independently select different, even contradictory, quotes from one day.
  const passages = result.items.flatMap(m => [m.match, ...(m.match?.additional ?? [])].map((match, i) => ({ m, match, i })));
  const picked = new Set(variedMatches(passages, 16));
  const order = [...picked].sort((a, b) => b.m.end.localeCompare(a.m.end));
  if (allLocalMatches) order.push(...passages.filter(p => !picked.has(p)));
  const candidates = order.map(({ m, match, i }, index) => {
    const excerpt = match?.excerpt ?? m.text.slice(0, 1600);
    const entry = diaries.get(m.id);
    const originals = match?.original ? (entry?.answerTexts ?? []).filter((s: string) => s.includes(excerpt)) : [];
    const original = originals.length === 1 ? answerReference(entry, originals[0], excerpt) : undefined;
    const primary = m.sources.find(s => s.date === m.end) ?? m.sources[0];
    return { id: i ? m.id + ":quote:" + i : m.id, original, ref: "E" + (index + 1), date: m.end,
      documentPath: m.documentPath, filePath: m.documentPath ?? primary?.filePath ?? "",
      sessionIndex: primary?.sessionIndex ?? 0, eventIndex: primary?.eventIndex,
      title: excerpt.slice(0, 80), excerpt, tone: match?.tone, fingerprint: m.fingerprint, revision: m.revision,
      source: match?.original ? "日记原话" : match?.reason === "匹配标题或主题" ? "标题或主题" : m.revision ? "已修正" : m.id.startsWith("diary:") && m.kind === "experience" ? "日记正文"
        : MEMORY_KIND_LABELS[m.kind] + " · " + MEMORY_STATUS_LABELS[m.status] + (m.hypothesis ? "（假设）" : ""),
      reason: match?.reason ?? m.reason, evidence: m.sources, counterEvidence: m.counterSources };
  });
  return { candidates, scope: result.scope, coverage: result.coverage };
}

export function sharedHistoryCandidates(data: any, question: string, asOf: string) {
  return sharedHistorySearch(data, question, asOf, false).candidates;
}
