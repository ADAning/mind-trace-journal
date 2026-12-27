import { Component, setIcon, type App } from "obsidian";
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";
import { renderLandscape } from "./landscape";
import { renderDayFeelings } from "./state-reading-ui";

type Metric = "mood" | "energy" | "stress";
type Day = { date: string } & Partial<Record<Metric, number>>;
const metrics: [Metric, string, string][] = [
  ["mood", "心情", "heart"], ["energy", "精力", "sun"], ["stress", "压力", "leaf"]
];

/** A small impression from the same landscape as Home. A past page gets its
 * own season and only the records that existed by the end of that day. */
export class PageLandscape extends Component {
  constructor(private app: App, private host: HTMLElement, private date: Date, private days: number) { super(); }
  onload() {
    const canvas = this.host.createEl("canvas", { cls: "mt-page-landscape", attr: { "aria-hidden": "true" } });
    const draw = () => {
      if (canvas.isConnected) renderLandscape(canvas, this.days, canvas.ownerDocument.body.classList.contains("theme-dark"), this.date);
    };
    this.registerEvent(this.app.workspace.on("css-change", draw));
    const win = canvas.ownerDocument.defaultView;
    if (win) {
      const frame = win.requestAnimationFrame(draw);
      this.register(() => win.cancelAnimationFrame(frame));
    }
  }
}

export function folioHistory(entries: Day[], day: string) {
  const end = parseLocalDate(day);
  const byDate = new Map<string, Day>();
  for (const entry of entries) if (entry.date <= day) byDate.set(entry.date, entry);
  const week = end ? Array.from({ length: 7 }, (_, i) => byDate.get(localDateString(addLocalDays(end, i - 6)))) : [];
  return { end, week, count: byDate.size };
}

function icon(el: HTMLElement, name: string) {
  setIcon(el.createSpan({ cls: "mt-folio-icon", attr: { "aria-hidden": "true" } }), name);
}

function openGroup(group: HTMLDetailsElement, target?: HTMLElement) {
  group.open = true;
  const focus = target ?? group.querySelector("summary");
  focus?.focus({ preventScroll: true });
  group.scrollIntoView({ block: group.offsetHeight > group.ownerDocument.documentElement.clientHeight * .6 ? "start" : "nearest" });
}

function marginHeading(parent: HTMLElement, title: string, group?: HTMLDetailsElement, label = "展开") {
  const heading = parent.createDiv({ cls: "mt-margin-heading" });
  heading.createEl("strong", { text: title });
  if (!group) return heading;
  const button = heading.createEl("button", { cls: "mt-margin-link", attr: { type: "button", "aria-label": label + title } });
  const inline = group.classList.contains("mt-rating-adjust");
  const text = button.createSpan({ text: label });
  icon(button, "chevron-down");
  const sync = () => {
    text.setText(group.open ? (inline ? "完成" : "收起") : label);
    button.setAttribute("aria-expanded", String(group.open));
    button.setAttribute("aria-label", text.textContent + title);
  };
  button.addEventListener("click", () => {
    if (inline) group.open = !group.open;
    else if (group.open) group.open = false;
    else openGroup(group);
    sync();
  });
  group.addEventListener("toggle", sync);
  sync();
  return heading;
}

/** Line gaps are missing days, including in sparse and imported diaries. */
export function drawScoreLine(host: HTMLElement, values: (number | undefined)[]) {
  const width = 112;
  const svg = host.createSvg("svg", { cls: "mt-day-spark", attr: {
    viewBox: "0 0 112 32", preserveAspectRatio: "none", "aria-hidden": "true"
  } });
  let previous = "";
  values.forEach((score, index) => {
    const x = 5 + index * (width - 10) / Math.max(1, values.length - 1);
    if (!(score >= 1 && score <= 5)) {
      svg.createSvg("circle", { attr: { cx: x, cy: 16, r: 1.5, fill: "var(--text-faint)", opacity: .5 } });
      previous = "";
      return;
    }
    const y = 16 - (score - 3) * 5.5;
    if (previous) svg.createSvg("path", { attr: { d: "M" + previous + "L" + x + " " + y, stroke: "currentColor", "stroke-width": 1.7, fill: "none" } });
    const end = index === values.length - 1;
    if (end) svg.createSvg("circle", { attr: { cx: x, cy: y, r: 5, fill: "currentColor", opacity: .17 } });
    svg.createSvg("circle", { attr: { cx: x, cy: y, r: end ? 3.2 : 2, fill: "currentColor" } });
    previous = x + " " + y;
  });
}

function stateBlock(parent: HTMLElement, state: HTMLDetailsElement, ratings, week: Day[], editable: boolean, hasWords: boolean) {
  const block = parent.createEl("section", { cls: "mt-day-scores" });
  const title = marginHeading(block, hasWords ? "我的自评" : "我的状态", state, editable ? "调整" : "查看对照");
  title.createSpan({ cls: "mt-score-range", text: "近 7 天", attr: { title: "截至这篇日记的近七天，自评缺失处留空" } });
  if (editable) block.append(state);
  const labels = new Map<Metric, (score: number) => void>();
  for (const [key, label, symbol] of metrics) {
    if (!Number.isFinite(ratings[key]?.selfScore ?? ratings[key])) continue;
    const row = block.createDiv({ cls: "mt-day-score is-" + key });
    icon(row, symbol);
    row.createSpan({ text: label });
    const value = row.createEl("strong");
    const chart = row.createSpan({ cls: "mt-score-chart" });
    const update = (score: number) => {
      const points = week.map(item => item?.[key]);
      points[6] = score;
      value.setText(score >= 1 && score <= 5 ? String(score) : "—");
      value.createEl("small", { text: " / 5" });
      chart.empty();
      const caption = label + "，截至记录日的七天，" + points.map(n => n >= 1 && n <= 5 ? n + " 分" : "未记录").join("、");
      chart.setAttribute("role", "img");
      chart.setAttribute("aria-label", caption);
      chart.title = caption;
      drawScoreLine(chart, points);
    };
    labels.set(key, update);
    update(ratings[key]?.selfScore ?? ratings[key]);
  }
  return labels;
}

/** The pane, not the app window, decides how much space is available.
 * Keep one live list so its current selection and text links survive resizing. */
function arrangeEventIndex(root: HTMLElement, rail: HTMLElement, scope: Component) {
  const catalog = root.querySelector<HTMLElement>(".mt-day-events");
  const picker = root.querySelector<HTMLElement>(".mt-notes-picker");
  if (!catalog || !picker) return;
  const win = root.ownerDocument.defaultView;
  let frame = 0;
  const target = () => root.clientWidth > 785 ? rail : picker;
  const arrange = () => {
    frame = 0;
    const host = target();
    if (catalog.parentElement !== host) host.prepend(catalog);
  };
  arrange();
  // Moving the list can change the observed height. Do the move outside
  // the resize delivery and ignore height-only notifications.
  const observer = new win.ResizeObserver(() => {
    if (!frame && catalog.parentElement !== target()) frame = win.requestAnimationFrame(arrange);
  });
  observer.observe(root);
  scope.register(() => {
    observer.disconnect();
    if (frame) win.cancelAnimationFrame(frame);
  });
}

/** A sentence can span several marks and can describe more than one event.
 * Keep pointer feedback separate from keyboard focus and detail selection. */
export function linkJournalEvents(buttons: HTMLButtonElement[], passages: Element[][], reader: Element | null, surface: Element) {
  type Link = { indices: number[]; parts: Element[]; fromText: boolean };
  let hovered: Link | null = null;
  let focused: Link | null = null;
  let active: Link | null = null;
  const show = (link: Link, on: boolean) => {
    for (const index of link.indices) {
      buttons[index].classList.toggle("is-linked", on);
      if (!reader) {
        // The editable proof rebuilds its mirror on every input.
        surface?.querySelectorAll(`mark[data-evidence-event-index="${index}"]`).forEach(mark => mark.classList.toggle("is-evidence-focused", on));
      }
    }
    const cls = link.fromText ? "mt-event-traced" : "mt-event-lit";
    link.parts.forEach(el => el.classList.toggle(cls, on));
  };
  const sync = () => {
    const next = hovered ?? focused;
    if (active === next) return;
    if (active) show(active, false);
    active = next;
    if (active) show(active, true);
  };
  const bindFocus = (el: HTMLElement, link: Link) => {
    el.addEventListener("focus", () => {
      if (el.matches(":focus-visible")) hovered = null;
      else if (link.fromText) return;
      focused = link;
      sync();
    });
    el.addEventListener("blur", () => { if (focused === link) focused = null; sync(); });
  };
  const textLinks = new Map<Element, Link>();
  buttons.forEach((button, index) => {
    const parts = passages[index];
    const link = { indices: [index], parts, fromText: false };
    button.addEventListener("mouseenter", () => { hovered = link; sync(); });
    button.addEventListener("mouseleave", () => { if (hovered === link) hovered = null; sync(); });
    bindFocus(button, link);
    if (!parts.length) return;
    const existing = textLinks.get(parts[0]);
    if (existing) existing.indices.push(index);
    else {
      const sentence = { indices: [index], parts, fromText: true };
      parts.forEach(part => textLinks.set(part, sentence));
    }
  });
  if (!reader) return;
  for (const mark of reader.querySelectorAll<HTMLElement>("mark[data-evidence-event-index]")) {
    const index = Number(mark.dataset.evidenceEventIndex);
    if (!buttons[index]) continue;
    const link = { indices: [index], parts: [mark], fromText: true };
    textLinks.set(mark, link);
    bindFocus(mark, link);
  }
  // Delegate through nested links, personal highlights and line endings.
  const at = (target: EventTarget | null) => {
    const el = (target as Element)?.closest?.("[data-mt-events],mark[data-evidence-event-index]");
    return textLinks.get(el) ?? null;
  };
  reader.addEventListener("mouseover", (event: MouseEvent) => {
    hovered = event.buttons ? null : at(event.target);
    sync();
  });
  reader.addEventListener("mouseout", (event: MouseEvent) => {
    hovered = event.buttons ? null : at(event.relatedTarget);
    sync();
  });
}

function foldFor(surface: HTMLElement, selector: string, label: string) {
  const part = surface.querySelector<HTMLElement>(selector);
  if (!part) return;
  const existing = part.closest<HTMLDetailsElement>("details.mind-trace-daily-notes");
  if (existing) return existing;
  const details = surface.createEl("details", { cls: "mind-trace-daily-notes" });
  details.createEl("summary", { text: label });
  part.before(details);
  details.append(part);
  return details;
}

function headerDate(main: HTMLElement, date: Date, count: number) {
  const dateRow = main.querySelector<HTMLElement>(".mind-trace-saved-date-row");
  const title = dateRow?.querySelector("h1");
  if (!title) return;
  title.setAttribute("aria-label", title.textContent);
  title.empty();
  title.createSpan({ cls: "mt-day-number", text: String(date.getDate()).padStart(2, "0") });
  const info = title.createSpan({ cls: "mt-day-calendar" });
  info.createSpan({ text: `${date.getFullYear()} 年 ${date.getMonth() + 1} 月` });
  const line = info.createSpan();
  const week = dateRow.querySelector(".mind-trace-saved-weekday");
  const time = dateRow.querySelector(".mind-trace-saved-session-time");
  if (week) line.append(week);
  if (time) line.append(time);
  if (count) dateRow.createSpan({ cls: "mt-day-ordinal", text: "第 " + count + " 篇" });
}

interface FolioOptions {
  answerTexts?: string[];
  app: App;
  entries: Day[];
  date: string;
  mode: "read" | "write" | "proof";
  ruled?: boolean;
  indent?: boolean;
  ratings: Record<string, unknown>;
  syncRatings?: Map<string, (score: number) => void>;
}

/** Reparent the live controls, including the existing event ledger and draft
 * inputs. The Markdown serializer and the printable document never use this. */
export function composeFolio(root: HTMLElement, options: FolioOptions) {
  const { mode, date, entries } = options;
  const { end, week, count } = folioHistory(entries, date);
  const reading = mode === "read";
  if (!end) return;
  const main = reading ? root.querySelector<HTMLElement>(".mind-trace-saved-shell") : root.createDiv();
  if (!main) return;
  if (!reading) {
    for (const child of Array.from(root.children)) if (child !== main) main.append(child);
  }
  root.addClass("mt-journal-folio");
  root.classList.toggle("mt-ruled", mode !== "write" && options.ruled !== false);
  root.classList.toggle("mt-indented", mode !== "write" && options.indent !== false);
  const layout = root.createDiv({ cls: "mt-folio-layout" });
  layout.append(main);
  main.addClass("mt-folio-main");
  const side = layout.createEl("aside", { cls: "mt-folio-margin", attr: { "aria-label": reading ? "当天的状态与事件" : "记录旁注" } });
  const scene = side.createDiv({ cls: "mt-folio-scene" });
  const dayNumber = count + (mode !== "write" && !week[6] ? 1 : 0);
  const art = new PageLandscape(options.app, scene, end, dayNumber);
  if (mode !== "write") headerDate(main, end, reading ? dayNumber : 0);
  if (mode === "write") {
    const form = main.querySelector<HTMLElement>(".mt-record-scales");
    if (form) {
      const section = side.createEl("section", { cls: "mt-writing-state", attr: { "aria-label": "标记此刻的状态" } });
      marginHeading(section, "标记此刻的状态");
      section.append(form);
    }
    const progress = main.querySelector<HTMLElement>(".mt-record-progress");
    const top = main.querySelector(".mt-record-top");
    if (progress && top) top.append(progress);
  } else {
    const surface = main.querySelector<HTMLElement>(".mind-trace-journal-surface");
    if (surface) {
      const feelings = options.answerTexts?.length && renderDayFeelings(side, { date, filePath: "", answerTexts: options.answerTexts });
      const scores = foldFor(surface, reading ? ".mind-trace-rating-comparison:not([hidden])" : ".mt-proof-scales", "调整自评");
      if (scores) {
        scores.addClass(reading ? "mt-folio-detail" : "mt-rating-adjust");
        const updates = stateBlock(side, scores, options.ratings, week, !reading, !!feelings);
        for (const [key, update] of updates) options.syncRatings?.set(key, update);
      }
      const rail = side.createDiv({ cls: "mt-notes-rail" });
      arrangeEventIndex(root, rail, art);
      const themes = surface.querySelector<HTMLElement>(".mind-trace-themes-section");
      if (themes?.querySelector(reading ? ".mind-trace-theme-pill" : ".mind-trace-theme-editor")) {
        const tags = rail.createDiv({ cls: "mt-day-themes" });
        tags.append(themes.querySelector(".mind-trace-theme-editor"));
        themes.remove();
        const summary = scores?.querySelector("summary");
        if (reading && summary) summary.setText("当天的状态");
        if (!scores) surface.querySelector(".mt-only-themes")?.remove();
      }
    }
  }
  const progress = main.querySelector(".mind-trace-week-progress-line");
  if (progress) side.append(progress);
  return art;
}

type ReportPoint = Partial<Record<Metric, number | null>>;
type ReportStats = {
  reportType?: string;
  metrics?: { key: string; label: string; current: string; delta: string }[];
  dailyTrend?: ReportPoint[];
  weekStats?: ReportPoint[];
};

/** Reports are snapshots. Never mix the current vault index into an old report. */
export function appendPeriodScores(root: HTMLElement, report: ReportStats) {
  const monthly = report.reportType === "monthly";
  const intro = root.querySelector<HTMLElement>(".mind-trace-weekly-story-header, .mind-trace-report-hero");
  const items = report.metrics?.filter(metric => metrics.some(([key]) => key === metric.key) && Number.isFinite(Number.parseFloat(metric.current)));
  if (!intro || !items?.length || !items.some(item => Number.isFinite(Number.parseFloat(item.current)))) return;
  const overview = intro.querySelector(".mind-trace-weekly-overview-state");
  const detail = root.querySelector(".mind-trace-weekly-story-state-body, .mind-trace-narrative-metrics")?.closest("details");
  const row = intro.createDiv({ cls: "mt-period-scores", attr: { role: "group", "aria-label": monthly ? "本月自评均值" : "本周自评均值" } });
  if (overview) overview.remove();
  for (const metric of items) {
    const key = metric.key as Metric;
    const data = (monthly ? report.weekStats : report.dailyTrend) ?? [];
    const points = data.map(item => item[key] ?? undefined);
    const compared = monthly ? "上月" : "上周";
    const note = !metric.delta || metric.delta === "—" ? "均分" :
      Number(metric.delta) === 0 ? "与" + compared + "持平" : "较" + compared + " " + metric.delta;
    const caption = metric.label + "平均 " + metric.current + " 分" + (note === "均分" ? "" : "，" + note);
    const values = points.map(n => n >= 1 && n <= 5 ? n + " 分" : "未记录");
    const tip = caption + (points.length ? "，" + (monthly ? "各周" : "每日") + values.join("、") : "");
    const item = detail ? row.createEl("button", { attr: { type: "button", "aria-label": "查看状态详情，" + tip } }) : row.createDiv();
    item.title = tip;
    item.addClass("is-" + key);
    const label = item.createSpan();
    label.createSpan({ text: metric.label });
    label.createEl("small", { text: note });
    const score = item.createSpan();
    score.createEl("strong", { text: metric.current });
    const mean = Number.parseFloat(metric.current);
    if (points.filter(n => n >= 1 && n <= 5).length > 1) drawScoreLine(score, points);
    else if (mean >= 1 && mean <= 5) {
      const gauge = score.createSpan({ cls: "mt-mean-meter", attr: { "aria-hidden": "true" } });
      gauge.createEl("i").setCssProps({ "--mt-fraction": (20 * mean) + "%" });
    }
    if (detail) item.addEventListener("click", () => {
      detail.open = true;
      detail.querySelector("summary")?.focus({ preventScroll: true });
      detail.scrollIntoView({ block: "start" });
    });
  }
}
