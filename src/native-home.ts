import { inspectionLink } from "./journal-inspection-ui";
import { App, Component, Modal, TFile, setIcon } from "obsidian";
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";
import { readParsedJournal } from "./saved-journal";
import { renderJournalThumbnail } from "./journal-thumbnail";
import { renderLandscape, landscapeStage, landscapeSeason, landscapeMilestones } from "./landscape";
import { renderHomeTrail, renderHomePulse } from "./home-pulse";
import { draftAt } from "./dated-drafts";

type DayEntry = { date: string; filePath: string; themes: string[]; mood?: number; energy?: number; stress?: number };
type HomeView = {
  app: App;
  plugin: { isPrivacyUnlocked(): boolean; draft: unknown; openQuickEntry(): void };
  startWizard(date?: string): Promise<void>;
  openJournalFile(path: string): Promise<void>;
  openWeeklyReportFile(path: string): Promise<void>;
  showJournalHistory(focusSearch: boolean): void;
  setMode(mode: string): void;
  trajectoryView: string;
  reportTab: string;
  nativeReview: { resetRecent(): void };
  render(preserveContext: boolean): void;
};

/** Keep boilerplate score rows out of snippets when prose follows them. */
export function journalPreviewText(diary: unknown) {
  const source = String(diary ?? "").replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  const prose = source.replace(/^(?:今天|今日)?自评[：:]?\s*心情\s*[1-5]\s*\/\s*5[，,、]\s*精力\s*[1-5]\s*\/\s*5[，,、]\s*压力\s*[1-5]\s*\/\s*5[。.]?\s*/, "");
  return prose || source;
}

export function homeDays(entries: DayEntry[], now = new Date()) {
  const through = localDateString(now);
  const days = new Map<string, DayEntry>();
  for (const entry of entries) {
    if (entry.date <= through && parseLocalDate(entry.date)) days.set(entry.date, entry);
  }
  return Array.from(days.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function homeAction(host: HTMLElement, label: string, icon: string, run: () => void, cls = "mt-home-link", iconOnly = false) {
  const button = host.createEl("button", { cls, attr: { type: "button", "aria-label": label } });
  if (iconOnly) button.title = label;
  if (!iconOnly) button.createSpan({ text: label });
  if (icon) setIcon(button.createSpan({ cls: "mt-action-icon", attr: { "aria-hidden": "true" } }), icon);
  button.addEventListener("click", run);
  return button;
}

export function homeBrand(mark: HTMLElement) {
  const svg = mark.createSvg("svg", { attr: { viewBox: "0 0 42 36", fill: "none", "aria-hidden": "true" } });
  svg.createSvg("path", { attr: {
    d: "M2 25C7 24 13 5 18 8c5 3-6 20-1 20S30 7 38 7C30 10 34 20 25 26C21 30 11 31 7 31",
    stroke: "currentColor", "stroke-width": "2.6", "stroke-linecap": "round"
  } });
  svg.createSvg("circle", { attr: { cx: "24", cy: "5.8", r: "3.2", fill: "var(--text-accent)" } });
}

const isDark = (el: HTMLElement) => el.ownerDocument.body.classList.contains("theme-dark");

class LandscapeModal extends Modal {
  private canvas: HTMLCanvasElement;
  constructor(app: App, private count: number, private today: Date, private closed: () => void) {
    super(app);
    this.preview = landscapeStage(count).days;
    this.season = today;
  }
  private preview: number;
  private season: Date;
  private description: HTMLElement;
  private status: HTMLElement;
  private reset: HTMLButtonElement;

  onOpen() {
    this.modalEl.addClass("mt-landscape-modal");
    this.canvas = this.contentEl.createEl("canvas", { attr: { role: "img" } });
    const track = this.contentEl.createDiv({ cls: "mt-landscape-stages", attr: { role: "group", "aria-label": "预览生长阶段" } });
    for (const milestone of landscapeMilestones) {
      const button = homeAction(track, `${milestone} 天`, "", () => {
        this.preview = milestone;
        this.refresh();
      }, "mt-stage");
      button.dataset.days = String(milestone);
      button.title = landscapeStage(milestone).title;
    }
    const legend = this.contentEl.createDiv({ cls: "mt-landscape-legend", attr: { "aria-live": "polite" } });
    this.status = legend.createEl("strong");
    this.description = legend.createEl("p");
    const controls = this.contentEl.createDiv({ cls: "mt-landscape-actions" });
    const seasons = controls.createDiv({ cls: "mt-landscape-seasons", attr: { role: "group", "aria-label": "预览四季" } });
    for (const month of [3, 6, 9, 12]) {
      const date = new Date(this.today.getFullYear(), month - 1, 1);
      homeAction(seasons, landscapeSeason(date), "", () => {
        this.season = date;
        this.refresh();
      }, "mt-season");
    }
    this.reset = homeAction(controls, "回到今天", "", () => {
      this.season = this.today;
      this.preview = landscapeStage(this.count).days;
      this.refresh();
    }, "mt-landscape-reset");
    homeAction(controls, "保存画卷", "download", () => {
      const link = this.contentEl.createEl("a");
      link.download = `心迹-${landscapeStage(this.preview).title}-${landscapeSeason(this.season)}.png`;
      link.href = this.canvas.toDataURL("image/png");
      link.click();
      link.remove();
    }, "mt-landscape-save");
    this.refresh();
  }

  refresh() {
    if (!this.canvas || !this.description) return;
    const stage = landscapeStage(this.preview);
    const season = landscapeSeason(this.season);
    const current = this.preview === landscapeStage(this.count).days && season === landscapeSeason(this.today);
    this.setTitle(stage.title);
    this.description.setText(stage.description);
    this.status.setText(`${season} · ${current ? "累计记录 " + this.count + " 天" : "预览第 " + stage.days + " 天的画卷"}`);
    this.reset.disabled = current;
    for (const button of this.contentEl.querySelectorAll<HTMLButtonElement>(".mt-stage")) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.days) === stage.days));
    }
    for (const button of this.contentEl.querySelectorAll(".mt-season")) {
      button.setAttribute("aria-pressed", String(button.textContent === season));
    }
    this.canvas.setAttribute("aria-label", stage.description);
    renderLandscape(this.canvas, this.preview, isDark(this.contentEl), this.season);
  }
  onClose() { this.contentEl.empty(); this.closed(); }
}

/** One lifetime per unlocked home page, including any enlarged painting. */
export class NativeHome extends Component {
  private modal: LandscapeModal | null = null;
  private active = false;
  private today = new Date();
  private canvas: HTMLCanvasElement;
  private recent: HTMLElement;
  constructor(private view: HomeView, private host: HTMLElement, private days: DayEntry[]) { super(); }

  hero() {
    const { view, days, today } = this;
    const todayKey = localDateString(today);
    const dayMap = new Map(days.map(entry => [entry.date, entry.filePath]));
    const onDay = (date: string) => {
      const path = dayMap.get(date);
      if (path) void view.openJournalFile(path);
      else if (date <= todayKey) void view.startWizard(date);
    };
    const hero = this.host.createDiv({ cls: "mt-home-hero" });
    const title = landscapeStage(days.length).title;
    const show = homeAction(hero, `放大画卷 · ${title} · 累计记录 ${days.length} 天`, "", () => {
      if (!view.plugin.isPrivacyUnlocked() || this.modal) return;
      this.modal = new LandscapeModal(view.app, days.length, today, () => { this.modal = null; });
      this.modal.open();
    }, "mt-home-art", true);
    this.canvas = show.createEl("canvas", { attr: { "aria-hidden": "true" } });
    const copy = hero.createDiv({ cls: "mt-home-copy" });
    const date = copy.createEl("time", { cls: "mt-home-today", attr: { datetime: todayKey } });
    date.createSpan({ text: `${today.getFullYear()} 年 ${today.getMonth()+1} 月 ${today.getDate()} 日` });
    date.createSpan({ text: "星期" + "日一二三四五六"[today.getDay()] });
    const written = dayMap.has(todayKey);
    copy.createEl("h1", { text: written ? "今天，已留在这里。" : "今天，想留下什么？" });
    const todayDraft = draftAt(view.plugin, todayKey);
    const label = todayDraft ? "继续记录" : written ? "阅读今天的日记" : "记录今天";
    const actions = copy.createDiv({ cls: "mt-home-actions" });
    const action = homeAction(actions, label, written && !todayDraft ? "book-open" : "feather", () => {
      if (todayDraft) void view.startWizard(todayKey);
      else onDay(todayKey);
    }, "mt-home-write mind-trace-home-cta mind-trace-home-primary-action");
    setIcon(action.createSpan({ cls: "mt-home-write-arrow", attr: { "aria-hidden": "true" } }), "arrow-right");
    homeAction(actions, "随手记", "pen-line", () => view.plugin.openQuickEntry(), "mt-home-link mt-quick-start");
    renderHomeTrail(copy, days, onDay, () => show.click(), today);
    if (days.some(d => d.date >= localDateString(addLocalDays(today, -13)) &&
      [d.mood, d.energy, d.stress].some(Number.isFinite))) renderHomePulse(this.host, days, onDay, today);
  }

  recentSection(columns: HTMLElement, missing = "") {
    const list = columns.createEl("section", { cls: "mt-home-recent" });
    const heading = list.createDiv({ cls: "mt-home-heading" });
    heading.createEl("h2", { text: "最近的日记" });
    if (this.days.length) homeAction(heading, "查看全部", "chevron-right", () => this.view.showJournalHistory(false));
    else if (missing) {
      list.createEl("p", { cls: "mt-home-first", text: missing });
      inspectionLink(list.createDiv({ cls: "mt-empty-actions" }), this.view.plugin, "核对文件和历史版本");
    } else list.createEl("p", { cls: "mt-home-first", text: "写下第一篇日记，河岸就会亮起一盏灯。" });
    this.recent = list.createDiv({ cls: "mt-home-list" });
  }

  shortcuts() {
    const links = this.host.createDiv({ cls: "mt-home-shortcuts" });
    const jump = (label: string, icon: string, hint: string, run: () => void) => {
      const link = links.createEl("button", { cls: "mt-home-jump", attr: { type: "button" } });
      setIcon(link.createSpan({ cls: "mt-action-icon" }), icon);
      const copy = link.createSpan();
      copy.createEl("strong", { text: label });
      copy.createEl("small", { text: hint });
      setIcon(link.createSpan({ cls: "mt-action-icon" }), "arrow-right");
      link.addEventListener("click", run);
    };
    const start = localDateString(addLocalDays(this.today, -6));
    const end = localDateString(this.today);
    const count = this.days.filter(day => day.date >= start).length;
    jump("人生地图", "route", this.days.length ? `从 ${this.days.length} 天的日记里找回人、地点与主题` : "从第一篇日记开始积累线索", () => {
      this.view.trajectoryView = "map";
      this.view.setMode("trajectory");
    });
    const dates = `${start.slice(5).replace("-", ".")} — ${end.slice(5).replace("-", ".")}`;
    jump("近七天回顾", "book-open", count ? dates + " · " + count + " 天有记录" : dates, () => {
      this.view.nativeReview.resetRecent();
      this.view.reportTab = "recent";
      this.view.setMode("reports");
    });
  }

  reviews(reports: any[]) {
    const items = ["weekly", "monthly"].map(type => reports.find(r => r.type === type)).filter(Boolean);
    if (!items.length) return;
    const section = this.host.createEl("section", { cls: "mt-home-reviews" });
    const heading = section.createDiv({ cls: "mt-home-heading" });
    heading.createEl("h2", { text: "往期回顾" });
    homeAction(heading, "去回顾", "chevron-right", () => this.view.setMode("reports"));
    const grid = section.createDiv({ cls: "mt-home-issues" });
    for (const item of items) {
      const weekly = item.type === "weekly";
      const button = grid.createEl("button", { cls: "mt-home-issue", attr: { type: "button" } });
      setIcon(button.createSpan({ cls: "mt-home-issue-icon" }), weekly ? "book-open" : "calendar-days");
      const text = button.createSpan();
      text.createEl("small", { text: weekly ? `周记\u3000${item.periodStart} – ${item.periodEnd.slice(5)}` : `月记\u3000${item.periodStart.slice(0,7)}` });
      text.createEl("strong", { text: item.report.headline || item.report.title || item.report.summary || (weekly ? "阅读这一周" : "阅读这个月") });
      setIcon(button.createSpan({ cls: "mt-action-icon" }), "arrow-right");
      button.addEventListener("click", () => void this.view.openWeeklyReportFile(item.filePath));
    }
  }

  onload() {
    this.active = true;
    const win = this.host.ownerDocument.defaultView;
    const redraw = () => {
      if (!this.active || !this.view.plugin.isPrivacyUnlocked()) return;
      renderLandscape(this.canvas, this.days.length, isDark(this.host), this.today);
      this.modal?.refresh();
    };
    this.registerEvent(this.view.app.workspace.on("css-change", redraw));
    if (win) {
      const frame = win.requestAnimationFrame(redraw);
      const midnight = new Date(this.today);
      midnight.setHours(24,0,1,0);
      const timer = win.setTimeout(() => {
        if (this.active && this.view.plugin.isPrivacyUnlocked()) this.view.render(true);
      }, Math.max(1000, midnight.getTime() - Date.now()));
      this.register(() => { win.cancelAnimationFrame(frame); win.clearTimeout(timer); });
    } else redraw();
    for (const entry of this.days.slice(-3).reverse()) {
      const row = this.recent.createEl("button", { cls: "mt-home-entry", attr: { type: "button" } });
      row.addEventListener("click", () => void this.view.openJournalFile(entry.filePath));
      void this.fillEntry(row, entry);
    }
  }

  private async fillEntry(row: HTMLButtonElement, entry: DayEntry) {
    const { app } = this.view;
    const file = app.vault.getAbstractFileByPath(entry.filePath);
    let session = null;
    let journalTitle = "";
    if (file instanceof TFile) {
      try {
        const data = await readParsedJournal(app, file, app.metadataCache.getFileCache(file)?.frontmatter ?? {});
        session = data.sessions.at(-1);
        journalTitle = data.journalTitle;
      } catch { /* An invalid body can still be opened from its indexed date. */ }
    }
    if (!this.active || !this.view.plugin.isPrivacyUnlocked() || !this.host.contains(row)) return;
    const day = parseLocalDate(entry.date);
    const body = journalPreviewText(session?.diary);
    const title = journalTitle || entry.themes.slice(0, 2).join(" · ") || `${day.getMonth()+1} 月 ${day.getDate()} 日的日记`;
    const date = row.createEl("time", { cls: "mt-entry-date", attr: { datetime: entry.date, "aria-label": entry.date } });
    const inMonth = entry.date.slice(0,7) === localDateString(this.today).slice(0,7);
    date.createEl("strong", { text: inMonth ? entry.date.slice(8) : entry.date.slice(5).replace("-", ".") });
    date.createEl("small", { text: `周${"日一二三四五六"[day.getDay()]}` });
    renderJournalThumbnail(row, app, entry);
    const text = row.createSpan({ cls: "mt-entry-text" });
    const meta = text.createSpan({ cls: "mt-entry-meta" });
    meta.createEl("strong", { text: title });
    meta.createEl("time", { text: entry.date.slice(5).replace("-", "."), attr: { datetime: entry.date, "aria-hidden": "true" } });
    text.createSpan({ cls: "mt-entry-excerpt", text: body.slice(0, 104) || "打开日记查看原文" });
  }

  onunload() {
    this.active = false;
    this.modal?.close();
  }
}
