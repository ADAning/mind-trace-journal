import { readingStatus } from "./page-feedback";
import { setIcon } from "obsidian";
import { readingSnapshot } from "./local-diary";
import { lifeRow, verifiedLife } from "./period-life-ui";
import { suggested } from "./reading-returns";
import { renderYearChapters, type ReviewDay } from "./review-year";
import { short, type ReviewPeriod } from "./review-periods";
import { openSeeingSource } from "./seeing-source";
import { yearStages, type YearStage } from "./year-life";

function renderStage(view, parent: HTMLElement, stage: YearStage) {
  const section = parent.createEl("section", { cls: "mt-year-stage mt-life-passages" });
  const meta = section.createDiv({ cls: "mt-year-span" });
  const date = (day: string) => meta.createEl("time", { text: short(day), attr: { datetime: day } });
  date(stage.start);
  if (stage.end !== stage.start) { meta.createSpan({ text: "—" }); date(stage.end); }
  meta.createEl("small", { text: "写了 " + stage.days + " 天" });
  const map = meta.createEl("button", { text: "在地图中看", attr: { type: "button", "aria-label": "在人生地图中查看「" + stage.title + "」" } });
  setIcon(map.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
  map.addEventListener("click", () => {
    if (!parent.isConnected || !view.plugin.isPrivacyUnlocked()) return;
    view.lifeMapAnchor = stage.anchor;
    view.trajectoryView = "map";
    view.setMode("trajectory");
  });
  section.createEl("h2", { text: stage.title });
  if (stage.note) section.createEl("p", { cls: "mt-year-shift", text: stage.note });
  if (!stage.lines.length) return;
  const list = section.createEl("ol");
  for (const { item, label, previous } of stage.lines) {
    lifeRow(list, item, view.plugin, label);
    if (!previous) continue;
    const back = list.lastElementChild.createEl("button", { cls: "mt-year-return",
      text: "读上次的记录 · " + short(previous.date), attr: { type: "button" } });
    setIcon(back.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
    back.addEventListener("click", () => {
      const plugin = view.plugin;
      if (!parent.isConnected || !plugin.isPrivacyUnlocked()) return;
      if (previous.ref) void openSeeingSource(plugin, previous.ref);
      else void plugin.openJournalSession(previous.filePath, previous.sessionIndex,
        previous.highlight ? { kind: "highlight", ...previous.highlight } : undefined);
    });
  }
}

export async function mountYearReading(view, main: HTMLElement, rows: ReviewDay[], period: ReviewPeriod,
    byQuarter: boolean, onChange: (next: boolean) => void) {
  const host = main.createDiv({ cls: "mt-year-reading" });
  const { plugin, historySnapshot } = view;
  const alive = () => host.isConnected && !plugin.unloading && view.leaf.view === view && plugin.isPrivacyUnlocked();
  const analyze = () => plugin.settings.weeklyReportExperience?.topicAnalysisDepth !== "off";
  const fallback = () => {
    host.empty();
    renderYearChapters(view, host, rows, period);
  };
  if (!analyze() || rows.length < 6) { fallback(); return; }
  readingStatus(host, "正在翻读这一年的日记…", true);
  try {
    const [memory, saved] = await Promise.all([plugin.sharedMemorySnapshot(), plugin.observationRepository.list()]);
    if (!alive()) return;
    const feedback = plugin.readingFeedback, dismissed = plugin.dismissedConnections;
    const current = () => analyze() && historySnapshot === view.historySnapshot && memory.revision === plugin.sharedMemory.revision &&
      feedback === plugin.readingFeedback && dismissed === plugin.dismissedConnections;
    if (!current()) { fallback(); return; }
    const safe = readingSnapshot(historySnapshot, plugin, memory.items, saved);
    const stages = yearStages(safe, period, { memory: plugin.longMemory, names: plugin.lifeStageNames,
      allow: (a,b) => !a.ref || !b.ref || suggested([a.ref, b.ref], { policy: safe.policy, dismissed }) });
    const excerpts = stages.flatMap(s => s.lines.flatMap(line => line.previous ? [line.previous, line.item] : [line.item]));
    const verified = await verifiedLife(plugin, { stories: [], ordinary: [], kept: excerpts });
    if (!alive()) return;
    if (verified.kept.length !== excerpts.length) {
      // Do not recycle a stale line as the quarter's representative either.
      const changed = new Set(excerpts.filter(item => !verified.kept.includes(item)).map(item => item.filePath));
      rows = rows.filter(row => !changed.has(row.filePath));
      fallback();
      return;
    }
    if (!stages.length || !current()) { fallback(); return; }
    host.empty();
    const bar = host.createDiv({ cls: "mt-year-switch", attr: { role: "group", "aria-label": "年度回顾读法" } });
    const pane = host.createDiv({ cls: "mt-year-pane" });
    const show = (quarter: boolean) => {
      if (!alive()) return;
      if (!current()) { fallback(); return; }
      life.setAttribute("aria-pressed", String(!quarter));
      seasons.setAttribute("aria-pressed", String(quarter));
      pane.empty();
      if (quarter) renderYearChapters(view, pane, rows, period);
      else for (const part of stages) renderStage(view, pane, part);
    };
    const choose = (text: string, quarter: boolean) => {
      const button = bar.createEl("button", { text, attr: { type: "button" } });
      button.addEventListener("click", () => { onChange(quarter); show(quarter); });
      return button;
    };
    const life = choose("生活阶段", false);
    const seasons = choose("按季度", true);
    show(byQuarter);
  } catch { if (alive()) fallback(); }
}
