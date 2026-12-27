import { readingOptions } from "./reading-feedback-ui";
import { isReflection, reflectionLabels } from "./reflection-types";
import { Notice, setIcon } from "obsidian";
import { localDateString, parseLocalDate } from "./date-utils";
import { seeingReading, type SeeingDiscovery, type SeeingSource } from "./seeing-discoveries";
import { openSeeingSource } from "./seeing-source";
import { readingSnapshot } from "./local-diary";
import { suggested } from "./reading-returns";
import { periodLife, reportText, storiesIn } from "./period-life";
import { overlaps } from "./period-story";
import { renderLife, verifiedLife } from "./period-life-ui";
import { verifyDiscovery } from "./week-material";

function datedLink(host: HTMLElement, plugin, source: SeeingSource, suffix = "") {
  const button = host.createEl("button", { cls: "mt-thread-date", attr: {
    type: "button", "aria-label": "回到 " + source.date + " 的" + (source.verifiedQuote ? "原话" : "日记")
  } });
  button.createEl("time", { text: source.date.replaceAll("-", ".") + suffix, attr: { datetime: source.date } });
  setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
  button.addEventListener("click", () => void openSeeingSource(plugin, source));
}

function hideAction(host: HTMLElement, plugin, id: string) {
  const button = host.createEl("button", { cls: "mt-thread-hide", text: "略过", attr: {
    type: "button", "aria-label": "不再显示这组记录", title: "不再显示这组记录，有新经历时还可以再遇见"
  } });
  const hide = async () => {
    if (button.disabled || !plugin.isPrivacyUnlocked()) return;
    button.disabled = true;
    try {
      await plugin.setConnectionHidden(id, true);
      if (!plugin.isPrivacyUnlocked()) return;
      const toast = createFragment();
      toast.createSpan({ text: "已略过这组记录　" });
      const undo = toast.createEl("button", { text: "撤销", attr: { type: "button" } });
      const notice = new Notice(toast, 7500);
      undo.addEventListener("click", () => {
        notice.hide();
        if (!plugin.unloading && plugin.isPrivacyUnlocked()) {
          void plugin.setConnectionHidden(id, false).catch(() => new Notice("未能恢复这组记录"));
        }
      });
    } catch {
      button.disabled = false;
      new Notice("暂时无法保存，请稍后再试");
    }
  };
  button.addEventListener("click", () => void hide());
}

export function renderConnection(parent: HTMLElement, clue: SeeingDiscovery, plugin, compact = false, canHide = true) {
  const first = clue.sources[0], last = clue.sources.at(-1);
  const days = Math.round((Date.parse(last.date) - Date.parse(first.date)) / 86400000);
  const question = clue.connection === "question";
  const evolution = clue.connection === "understanding";
  const contrast = clue.connection === "contrast";
  const reflection = isReflection(clue.connection) ? clue.connection : null;
  const timeline = evolution || !!reflection;
  const label = reflection ? reflectionLabels[reflection] : evolution ? "理解的变化" :
    question ? "当时的疑问和后来的经历" : contrast ? "写到同一件事时的不同感受" : "不同情境里的选择";
  const block = parent.createEl("section", { cls: "mt-thread-reading" + (compact ? " is-period" : ""),
    attr: { "aria-label": label } });
  if (timeline) block.addClass("is-understanding");
  if (reflection) block.addClass("mt-reflection");
  const head = block.createEl("header");
  const symbol = reflection === "expectation" ? "telescope" : reflection === "concern" ? "messages-square" :
    evolution ? "milestone" : question ? "history" : "git-compare-arrows";
  setIcon(head.createSpan({ attr: { "aria-hidden": "true" } }), symbol);
  const caption = reflection ? (parent.querySelector(".mt-seeing-topics") ? clue.sources.length + " 段原话" : label) :
    evolution ? "理解的变化" : question ? "后来呢" : contrast ? "不同的感受" : "放在一起读";
  head.createSpan({ text: caption });
  head.createEl("small", { text: "相隔 " + days + " 天" });
  if (canHide && plugin.setConnectionHidden) hideAction(head, plugin, clue.id);
  if (canHide) readingOptions(head, plugin, clue.sources, { id: clue.id, includeSkip: false });
  block.createEl("h2", { text: question ? clue.question : clue.title });
  if (question) datedLink(block, plugin, first, " 写下的疑问");
  const list = block.createEl("ol", { attr: { "aria-label": question ? "后来的经历" : "前后的经历" } });
  const line = (item: SeeingSource, index: number) => {
    const row = list.createEl("li");
    const meta = timeline ? row.createDiv({ cls: "mt-understanding-when" }) : row;
    if (timeline) meta.createSpan({ text: clue.steps?.[index] ?? "当时的想法" });
    datedLink(meta, plugin, item);
    const copy = row.createEl("p", { text: item.verifiedQuote && !reflection ? "“" + item.verifiedQuote + "”" : item.text });
    if (!item.verifiedQuote) copy.createEl("small", { text: "事件摘要" });
    return row;
  };
  const rows = question ? clue.sources.slice(1) : clue.sources;
  const items = rows.map(line);
  if (compact && !timeline && items.length > 2) {
    const middle = items.slice(1, -1);
    const toggle = block.createEl("button", { cls: "mt-thread-more", attr: { type: "button" } });
    const sync = (open: boolean) => {
      for (const row of middle) row.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setText(open ? "收起中间的记录" : "再读中间的 " + middle.length + " 段记录");
    };
    sync(false);
    toggle.addEventListener("click", () => sync(toggle.getAttribute("aria-expanded") !== "true"));
  }
  if (!compact || !question) block.createEl("p", { cls: "mt-thread-prompt", text: question ? clue.text : clue.question });
  return block;
}

// Enrich the live reader, never the saved Markdown or the report/model input.
// Missing privacy state, unavailable source or a changed view means no insert.
export async function mountPeriodConnection(view, parent: HTMLElement, start: string, end: string,
    options: { monthly: boolean; report?: any; visible?: string[] }) {
  const plugin = view.plugin;
  const alive = () => parent.isConnected && !plugin.unloading && plugin.isPrivacyUnlocked() && view.leaf.view === view;
  const now = localDateString(new Date());
  const today = end < now ? end : now;
  if (!parseLocalDate(start) || !parseLocalDate(today) || start > today || !alive()) return;
  const analyze = () => options.report?.preferencesSnapshot?.topicAnalysisDepth !== "off" &&
    plugin.settings.weeklyReportExperience?.topicAnalysisDepth !== "off";
  try {
    const [memory, snapshots] = await Promise.all([plugin.sharedMemorySnapshot(), plugin.observationRepository.list()]);
    const feedback = plugin.readingFeedback, dismissed = plugin.dismissedConnections;
    const current = () => alive() && memory.revision === plugin.sharedMemory.revision &&
      feedback === plugin.readingFeedback && dismissed === plugin.dismissedConnections;
    if (!current()) return;
    const clue = analyze() ? seeingReading([], memory.snapshot, {
      today, periodStart: start, privacyThrough: now, limit: 1, connectionsOnly: true,
      memories: memory.items, snapshots, reviewState: plugin.reviewState,
      longMemory: plugin.longMemory, dismissed: plugin.dismissedConnections, readingFeedback: plugin.readingFeedback, callbackHistory: plugin.callbackHistory
    }).clues[0] : null;
    const safe = readingSnapshot(memory.snapshot, plugin, memory.items, snapshots);
    const life = periodLife(safe.entries, {
      start, end: today, monthly: options.monthly, stories: analyze(), cover: options.visible,
      groups: plugin.longMemory?.groups, records: safe.eventRecords,
      allow: refs => suggested(refs, { policy: safe.policy, dismissed })
    }, options.report);
    const [copy, ready] = await Promise.all([verifiedLife(plugin, life),
      clue?.connection ? verifyDiscovery(plugin.app, { evidenceRefs: clue.sources }) : false]);
    if (!current()) return;
    if (!analyze()) { copy.stories = []; copy.supplements = []; }
    renderLife(parent, copy, plugin);
    const passages: { date: string; text: string }[] = [...storiesIn(copy).flatMap(s => s.steps), ...copy.kept, ...copy.ordinary];
    // Prefer the complete sequence when a shorter connection repeats its sources.
    const visible = [...reportText(options.report), ...passages.map(item => item.text)];
    if (ready && analyze() && !dismissed?.includes(clue.id) &&
      !clue.sources.some(source => visible.some(quote => overlaps(quote, source.text)))) {
      renderConnection(parent, clue, plugin, true);
      passages.push(...clue.sources);
    }
    return passages.filter(item => item.date >= start);
  } catch { /* Optional detail. Never render a partially checked connection. */ }
}
