import { setIcon } from "obsidian";
import { countDates, groupMarks, stateDimensions, stateMarks, statePeriod, type Dimension, type StateEntry, type StateMark } from "./natural-state";
import { openSeeingSource } from "./seeing-source";
import { eligibleEntries } from "./local-diary";
import { verifyJournalReferences } from "./week-material";

const keys = Object.keys(stateDimensions) as Dimension[];
function caption(host: HTMLElement, dimension: Dimension) {
  const { name, icon } = stateDimensions[dimension];
  const label = host.createSpan({ cls: "mt-feeling-key", attr: { "data-state": dimension } });
  setIcon(label.createSpan({ attr: { "aria-hidden": "true" } }), icon);
  label.createSpan({ text: name });
}
function link(host: HTMLElement, name: string, cls: string, run: () => void) {
  const b = host.createEl("button", { cls: "mt-feeling-link " + cls, attr: { type: "button" } });
  if (name) b.createSpan({ text: name });
  b.addEventListener("click", run);
  return b;
}
function dateLink(host: HTMLElement, item: StateMark, plugin, full = true) {
  const button = link(host, "", "mt-feeling-date", () => void openSeeingSource(plugin, item.source));
  button.createEl("time", { text: (full ? item.date : item.date.slice(5)).replaceAll("-", "."), attr: { datetime: item.date } });
  setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
  button.setAttribute("aria-label", "回到 " + item.date + " 的原话");
  return button;
}
function readings(host: HTMLElement, records: StateMark[], plugin, limit: number) {
  const list = host.createEl("ol", { cls: "mt-feeling-words" });
  const seen = new Set<string>();
  const quotes = records.filter(row => {
    const key = row.source.eventId;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  let n = 0;
  const more = link(host, "", "mt-feeling-more", () => void append());
  const append = async () => {
    more.hidden = true;
    const end = Math.min(quotes.length, n + limit);
    const page = quotes.slice(n, end);
    const verified = await Promise.all(page.map(mark => verifyJournalReferences(plugin.app, [mark.source])));
    if (plugin.unloading || !host.isConnected || !plugin.isPrivacyUnlocked()) return;
    const offset = n;
    for (; n < end; ++n) {
      if (!verified[n-offset]) continue;
      const item = quotes[n];
      const li = list.createEl("li");
      dateLink(li, item, plugin);
      li.createEl("p", { text: "“" + item.words + "”" });
    }
    more.hidden = n === quotes.length;
    more.setText("再读 " + Math.min(limit, quotes.length - n) + " 段");
    if (!list.childElementCount && more.hidden) host.createEl("small", { text: "原文有变化，请重新打开统计。" });
  };
  void append();
}

/** Use the same original answers in the proof and on the saved page.
 * No synthetic rating and no replacement of a manually marked score. */
export function renderDayFeelings(parent: HTMLElement, entry: StateEntry) {
  const marks = stateMarks(entry);
  if (!marks.length) return;
  const section = parent.createEl("section", { cls: "mt-day-feelings" });
  section.createDiv({ cls: "mt-margin-heading" }).createEl("strong", { text: "写下的感受" });
  for (const key of keys) {
    const selected = marks.filter(row => row.dimension === key);
    if (!selected.length) continue;
    const group = section.createEl("details", { cls: "mt-day-feeling" });
    const line = group.createEl("summary");
    caption(line, key);
    const labels = [...new Set(selected.map(m => (m.when ? m.when + " · " : "") + m.label))];
    const copy = line.createSpan({ cls: "mt-feeling-labels", text: labels.slice(0, 2).join("、") });
    if (labels.length > 2) copy.createEl("small", { text: " 等" });
    setIcon(line.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-down");
    for (const words of new Set(selected.map(mark => mark.words))) group.createEl("p", { text: "“" + words + "”" });
  }
  return section;
}

export function renderHomeFeelings(host: HTMLElement, marks: StateMark[], view) {
  if (!marks.length) return;
  const self = host.querySelector<HTMLElement>(".mt-home-pulse");
  const panel = host.createEl("section", { cls: "mt-home-pulse mt-home-feelings", attr: { "aria-label": "最近日记里写下的感受" } });
  const head = panel.createDiv({ cls: "mt-pulse-head" });
  head.createEl("h2", { text: "最近的状态" });
  head.createSpan({ text: "近 7 天的原话" });
  if (self) {
    const back = link(self.querySelector(".mt-pulse-head"), "日记原话", "mt-show-original-state", () => change(false));
    const switcher = link(head, "自评趋势", "mt-show-scores", () => change(true));
    const change = (scores: boolean) => {
      self.hidden = !scores;
      panel.hidden = scores;
      (scores ? back : switcher).focus({ preventScroll: true });
    };
    self.hidden = true;
  }
  const stats = link(head, "查看统计", "mt-open-feelings", () => {
    if (!view.plugin.isPrivacyUnlocked()) return;
    view.statsRange = "30";
    view.trajectoryView = "stats";
    view.setMode("trajectory");
  });
  setIcon(stats.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
  const columns = panel.createDiv({ cls: "mt-feeling-columns" });
  const latest = new Map<string, { item: StateMark; dimensions: Dimension[] }>();
  for (const key of keys) {
    const item = marks.find(row => row.dimension === key);
    if (!item) continue;
    const id = item.source.eventId;
    if (!latest.has(id)) latest.set(id, { item, dimensions: [] });
    latest.get(id).dimensions.push(key);
  }
  for (const { item, dimensions } of latest.values()) {
    const block = columns.createEl("article");
    const label = block.createDiv();
    for (const key of dimensions) caption(label, key);
    dateLink(label, item, view.plugin, false);
    const quote = link(block, "", "mt-feeling-latest", () => void openSeeingSource(view.plugin, item.source));
    quote.createSpan({ text: item.words });
    quote.setAttribute("aria-label", "回到 " + item.date + " 的原话，" + item.words);
  }
}

export function renderStateStats(view, panel: HTMLElement, period: {start:string;end:string}, range: string) {
  // A direct jump to 轨迹 can precede loading 照见. Resolve the same privacy
  // decisions as the home page before adding an excerpt to the page.
  const { plugin, historySnapshot } = view;
  if (!plugin.observationRepository || !plugin.sharedMemorySnapshot) return;
  const slot = panel.createDiv();
  slot.hidden = true;
  void Promise.all([plugin.sharedMemorySnapshot(), plugin.observationRepository.list()]).then(([memory, saved]) => {
    if (!slot.isConnected || plugin.unloading || !plugin.isPrivacyUnlocked() ||
      historySnapshot !== view.historySnapshot || memory.revision !== plugin.sharedMemory.revision) return;
    const entries = eligibleEntries(memory.snapshot, plugin, memory.items, saved);
    drawStats(view, slot, entries, period, range);
    if (slot.childElementCount) slot.hidden = false;
    else slot.remove();
  }).catch(() => slot.remove());
}

function drawStats(view, panel: HTMLElement, entries: StateEntry[], period: {start:string;end:string}, range: string) {
  const data = statePeriod(entries, period, range);
  if (!data.current.length) return;
  const surface = panel.createEl("section", { cls: "mt-state-shelf" });
  const header = surface.createEl("header");
  header.createEl("h3", { text: "写下的感受" });
  header.createEl("small", { text: countDates(data.current) + " 天提到感受 · 按记录日计数" });
  const spread = surface.createDiv({ cls: "mt-feeling-spread" });
  const controls = spread.createDiv({ cls: "mt-feeling-choices", attr: { role: "group", "aria-label": "按感受或经历回读" } });
  const preview = spread.createDiv({ cls: "mt-feeling-preview", attr: { "aria-live": "polite" } });
  const actions: HTMLButtonElement[] = [];
  const choose = (line: HTMLElement, title: string, records: StateMark[], previous?: StateMark[]) => {
    const button = link(line, title, "mt-feeling-choice", () => show());
    actions.push(button);
    button.createEl("small", { text: countDates(records) + " 天" });
    button.setAttribute("aria-pressed", "false");
    function show() {
      if (!view.plugin.isPrivacyUnlocked()) return;
      actions.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
      preview.empty();
      const h = preview.createDiv({ cls: "mt-feeling-caption" });
      h.createEl("strong", { text: title });
      if (previous && data.previous && data.priorDays) {
        const span = data.previous;
        const comparison = h.createEl("details", { cls: "mt-feeling-compare" });
        const summary = comparison.createEl("summary");
        summary.createSpan({ text: "本期 " + countDates(records) + " 天 · 上期 " + countDates(previous) + " 天" });
        setIcon(summary.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-down");
        comparison.createEl("small", { text: "本期记录了 " + data.days + " 天，上期记录了 " + data.priorDays + " 天。只计提到「" + title + "」的日期。上期为 " + span.start + " — " + span.end + "。" });
        if (previous.length) readings(comparison, previous, view.plugin, 3);
      } else if (!previous) {
        h.createEl("small", { text: groupMarks(records).map(item => item.label + " " + item.dates + " 天").join(" · ") });
      }
      readings(preview, records, view.plugin, 3);
    }
    if (actions.length === 1) show();
  };
  for (const key of keys) {
    const groups = groupMarks(data.current.filter(row => row.dimension === key));
    if (!groups.length) continue;
    const row = controls.createDiv({ cls: "mt-feeling-filter" });
    caption(row, key);
    const labels = row.createDiv();
    for (const group of groups) choose(labels, group.label, group.records,
      data.previousMarks.filter(r => r.dimension === key && r.label === group.label));
  }
  if (data.activities.length) {
    const related = controls.createDiv({ cls: "mt-feeling-context" });
    related.createEl("strong", { text: "常和感受一起写下的事" });
    const tags = related.createDiv();
    for (const item of data.activities.slice(0, 6)) choose(tags, item.name, item.records);
    related.createEl("small", { text: "仅表示一起提及，无法据此判断原因。" });
  }
}
