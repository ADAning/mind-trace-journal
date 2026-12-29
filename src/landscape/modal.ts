import { type App, Modal, setIcon } from "obsidian";
import { parseLocalDate } from "../date-utils";
import { landscapeDetail, landscapeMilestones, landscapeSeason, landscapeStage, renderLandscape } from "./index";
import { drawMemoryLanterns, lanternSpots } from "./lanterns";
import type { AlbumFrame, AlbumLight, buildAlbum } from "./album";

export type LandscapeSource = {
  album: ReturnType<typeof buildAlbum>;
  status: "loading" | "failed" | "ready";
  isUnlocked(): boolean;
  openLine(line: AlbumLight): void;
  retry(): void;
  closed(): void;
};

type Mode = "current" | "years" | "seasons" | "preview";
const modes: Record<Mode, string> = { current: "今天", years: "按年", seasons: "按季", preview: "预览" };
const pageSize = lanternSpots.length;
const shortDate = (value: string) => value.replace(/-/g, ".");
const periodName = (frame: AlbumFrame, seasonal: boolean) =>
  frame.start.slice(0, 4) + " 年" + (seasonal ? " · " + landscapeSeason(parseLocalDate(frame.start)) : "");

/** Only the picture goes onto the canvas. A quote exists in the dialog only
 * while its paper lamp is selected, and is never part of a downloaded PNG. */
export class LandscapeModal extends Modal {
  private opened = false;
  private mode: Mode = "current";
  private period = "";
  private previewDays: number;
  private previewDate: Date;
  private offset = 0;
  private selected = -1;
  private modes = new Map<Mode, HTMLButtonElement>();
  private periods: HTMLElement;
  private picker: HTMLSelectElement;
  private older: HTMLButtonElement;
  private newer: HTMLButtonElement;
  private canvas: HTMLCanvasElement;
  private lamps: HTMLButtonElement[] = [];
  private caption: HTMLElement;
  private detail: HTMLElement;
  private preview: HTMLElement;
  private stages = new Map<number, HTMLButtonElement>();
  private seasons = new Map<string, HTMLButtonElement>();
  private river: HTMLElement;
  private message: HTMLElement;
  private paging: HTMLElement;
  private range: HTMLElement;
  private previous: HTMLButtonElement;
  private next: HTMLButtonElement;
  private quote: HTMLElement;
  private origin: HTMLButtonElement;
  private retry: HTMLButtonElement;

  constructor(app: App, private source: LandscapeSource) {
    super(app);
    this.previewDays = landscapeStage(this.frame.total).days;
    this.previewDate = parseLocalDate(this.frame.end);
  }

  private available() {
    if (!this.opened) return false;
    if (this.source.isUnlocked()) return true;
    this.close();
    return false;
  }

  private action(host: HTMLElement, label: string, run: () => void, cls: string, icon?: string) {
    const button = host.createEl("button", { cls, attr: { type: "button", "aria-label": label } });
    if (icon) {
      setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), icon);
      button.title = label;
    } else button.setText(label);
    button.addEventListener("click", () => { if (this.available()) run(); });
    return button;
  }

  private get frames() {
    return this.mode === "years" || this.mode === "seasons" ? this.source.album[this.mode] : [];
  }

  private get frame() {
    const frames = this.frames;
    return frames.find(f => f.start === this.period) ?? frames[0] ?? this.source.album.current;
  }

  private get lights() {
    return this.mode === "preview" ? [] : this.frame.lights;
  }

  private get scene() {
    const frame = this.frame;
    const preview = this.mode === "preview";
    const days = preview ? this.previewDays : frame.total;
    const date = preview ? this.previewDate : parseLocalDate(frame.end);
    return { days, date, stage: landscapeStage(days), season: landscapeSeason(date), seed: preview ? undefined : frame.seed };
  }

  onOpen() {
    this.opened = true;
    if (!this.available()) return;
    this.contentEl.addClass("mt-album-content");
    this.modalEl.addClass("mt-landscape-modal");
    const toolbar = this.contentEl.createDiv({ cls: "mt-album-toolbar" });
    const choices = toolbar.createDiv({ cls: "mt-album-modes", attr: { role: "group", "aria-label": "查看画卷" } });
    for (const mode of Object.keys(modes) as Mode[]) {
      const button = this.action(choices, modes[mode], () => this.changeMode(mode), "mt-album-mode");
      this.modes.set(mode, button);
    }
    this.periods = toolbar.createDiv({ cls: "mt-album-periods" });
    this.older = this.action(this.periods, "上一期", () => this.step(1), "mt-album-arrow", "chevron-left");
    this.picker = this.periods.createEl("select", { cls: "dropdown" });
    this.picker.addEventListener("change", () => { if (this.available()) this.goTo(this.picker.value); });
    this.newer = this.action(this.periods, "下一期", () => this.step(-1), "mt-album-arrow", "chevron-right");
    const save = this.action(toolbar, "保存画卷", () => this.save(), "mt-landscape-save", "download");
    save.createSpan({ text: "保存画卷" });
    save.title = "保存为 PNG，只包含画面";

    const painting = this.contentEl.createDiv({ cls: "mt-album-painting" });
    this.canvas = painting.createEl("canvas", { attr: { role: "img" } });
    this.lamps = lanternSpots.map(({ x, y }, index) => {
      const lamp = this.action(painting, "", () => this.selectLight(index), "mt-album-lamp");
      lamp.setCssProps({ "--mt-lamp-x": x + "%", "--mt-lamp-y": y + "%" });
      return lamp;
    });
    const legend = this.contentEl.createDiv({ cls: "mt-album-legend", attr: { "aria-live": "polite" } });
    this.caption = legend.createEl("strong");
    this.detail = legend.createSpan();
    this.makePreview();
    this.makeRiver();
    this.refresh();
  }

  private makePreview() {
    this.preview = this.contentEl.createDiv({ cls: "mt-album-preview" });
    const stages = this.preview.createDiv({ cls: "mt-landscape-stages", attr: { role: "group", "aria-label": "预览生长阶段" } });
    for (const days of landscapeMilestones) {
      const button = this.action(stages, days + " 天", () => {
        this.previewDays = days;
        this.refresh();
      }, "mt-stage");
      button.title = landscapeStage(days).title;
      this.stages.set(days, button);
    }
    const seasons = this.preview.createDiv({ cls: "mt-landscape-seasons", attr: { role: "group", "aria-label": "预览四季" } });
    for (const month of [3, 6, 9, 12]) {
      const date = new Date(this.previewDate.getFullYear(), month - 1, 1);
      const label = landscapeSeason(date);
      this.seasons.set(label, this.action(seasons, label, () => {
        this.previewDate = date;
        this.refresh();
      }, "mt-season"));
    }
  }

  private makeRiver() {
    this.river = this.contentEl.createDiv({ cls: "mt-album-river" });
    const row = this.river.createDiv({ cls: "mt-album-row" });
    this.message = row.createSpan({ attr: { role: "status" } });
    this.retry = this.action(row, "重试", () => this.source.retry(), "mt-album-retry");
    this.paging = row.createDiv({ cls: "mt-album-pages" });
    this.previous = this.action(this.paging, "上一组河灯", () => this.page(-1), "mt-album-arrow", "chevron-left");
    this.range = this.paging.createSpan({ attr: { "aria-live": "polite" } });
    this.next = this.action(this.paging, "下一组河灯", () => this.page(1), "mt-album-arrow", "chevron-right");
    const passage = this.river.createDiv({ cls: "mt-album-passage", attr: { "aria-live": "polite" } });
    this.quote = passage.createEl("blockquote", { attr: { dir: "auto" } });
    this.origin = this.action(passage, "回到原文", () => {
      const line = this.lights[this.selected];
      if (!line) return;
      this.close();
      this.source.openLine(line);
    }, "mt-album-origin");
    setIcon(this.origin.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
  }

  // A background index refresh can replace the home view without closing this
  // dialog. A new line at the same position must never inherit a selection.
  update(source: LandscapeSource) {
    const old = this.lights[this.selected];
    this.source = source;
    if (!this.available()) return;
    if ((this.mode === "years" || this.mode === "seasons") && !this.frames.length) this.mode = "current";
    const lights = this.lights;
    this.selected = old ? lights.findIndex(line => line.filePath === old.filePath && line.date === old.date &&
      line.sessionIndex === old.sessionIndex && line.start === old.start && line.text === old.text) : -1;
    if (this.selected >= 0) this.offset = Math.floor(this.selected / pageSize) * pageSize;
    else if (old || this.offset >= lights.length) this.offset = 0;
    this.refresh();
  }

  private changeMode(mode: Mode) {
    if (this.mode === mode) return;
    const previous = this.frame;
    const fromHistory = this.frames.length > 0;
    this.mode = mode;
    const target = fromHistory && this.frames.find(f => f.start <= previous.end && f.end >= previous.start);
    this.goTo(target ? target.start : "");
  }

  private step(direction: number) {
    const target = this.frames[this.picker.selectedIndex + direction];
    if (target) this.goTo(target.start);
  }

  private goTo(period: string) {
    this.period = period;
    this.offset = 0;
    this.selected = -1;
    this.refresh();
  }

  private page(direction: number) {
    const offset = this.offset + direction * pageSize;
    if (offset < 0 || offset >= this.lights.length) return;
    this.offset = offset;
    this.selected = -1;
    this.refreshLights();
    this.paint();
  }

  private selectLight(index: number) {
    if (!this.lights[this.offset + index]) return;
    this.selected = this.selected === this.offset + index ? -1 : this.offset + index;
    this.refreshLights();
  }

  private refresh() {
    if (!this.available()) return;
    const { days, date, stage, season, seed } = this.scene;
    const frame = this.frame;
    const preview = this.mode === "preview";
    this.setTitle(stage.title);
    for (const [mode, button] of this.modes) {
      button.setAttribute("aria-pressed", String(mode === this.mode));
      button.hidden = !this.source.album.current.total && (mode === "years" || mode === "seasons");
    }
    this.periods.hidden = !this.frames.length;
    if (this.frames.length) {
      this.period = frame.start;
      this.picker.empty();
      this.picker.setAttribute("aria-label", this.mode === "years" ? "选择年份" : "选择季节");
      for (const item of this.frames) {
        this.picker.createEl("option", { text: periodName(item, this.mode === "seasons"), attr: { value: item.start } });
      }
      this.picker.value = frame.start;
      this.older.disabled = this.picker.selectedIndex === this.frames.length - 1;
      this.newer.disabled = this.picker.selectedIndex === 0;
    }
    this.preview.hidden = !preview;
    this.river.hidden = preview || !frame.total;
    for (const [count, button] of this.stages) button.setAttribute("aria-pressed", String(count === days));
    for (const [name, button] of this.seasons) button.setAttribute("aria-pressed", String(name === season));
    const span = shortDate(frame.start) + " – " + shortDate(frame.end);
    const labels = this.mode === "current" ? [season + " · 累计记录 " + days + " 天"]
      : preview ? ["预览 · " + season + " · " + days + " 天"]
      : [span, "记录 " + frame.count + " 天 · 累计 " + frame.total + " 天"];
    this.caption.empty();
    for (const label of labels) this.caption.createSpan({ text: label });
    const detail = landscapeDetail(days, date, seed);
    this.detail.setText(stage.days === days ? stage.description + detail : detail);
    this.canvas.setAttribute("aria-label", [...labels, stage.description, detail].filter(Boolean).join(" "));
    this.refreshLights();
    this.paint();
  }

  private refreshLights() {
    const lights = this.lights;
    const selected = lights[this.selected];
    this.lamps.forEach((button, i) => {
      const index = this.offset + i;
      const light = lights[index];
      button.hidden = !light;
      button.title = light ? "第 " + (index + 1) + " 盏河灯 · " + light.date + " 的划线" : "";
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-pressed", String(this.selected === index));
    });
    this.river.setAttribute("data-lights", String(lights.length > 0));
    this.paging.hidden = lights.length <= pageSize;
    this.previous.disabled = !this.offset;
    this.next.disabled = this.offset + pageSize >= lights.length;
    const last = Math.min(this.offset + pageSize, lights.length);
    this.range.setText(lights.length ? (this.offset + 1) + "–" + last + " / " + lights.length : "");
    this.range.setAttribute("aria-label", "显示第 " + (this.offset + 1) + " 至 " + last + " 盏，共 " + lights.length + " 盏河灯");
    this.quote.hidden = this.origin.hidden = !selected;
    this.quote.setText(selected?.text ?? "");
    this.quote.scrollTop = 0;
    this.retry.hidden = this.source.status !== "failed";
    const status = this.source.status;
    const empty = this.mode === "current" ? "在日记里选中一句话，右键「划线收藏」，江上就会多一盏河灯。" : "这段日子没有可以回读的划线。";
    this.message.setText(status === "loading" ? "正在查找划线…" : status === "failed" ? "暂时无法读取划线。" :
      selected ? shortDate(selected.date) + " · 第 " + (this.selected + 1) + " 盏河灯" :
      lights.length ? "点一盏河灯，重读当时划下的话。" : empty);
  }

  paint() {
    if (!this.available() || !this.canvas) return;
    const { days, date, seed } = this.scene;
    const dark = this.contentEl.ownerDocument.body.classList.contains("theme-dark");
    renderLandscape(this.canvas, days, dark, date, seed);
    const group = this.lights.slice(this.offset, this.offset + pageSize);
    drawMemoryLanterns(this.canvas, group.length, dark, group);
  }

  private save() {
    const { stage, season } = this.scene;
    const suffix = this.mode === "preview" ? "预览" : this.frame.end;
    const link = this.contentEl.createEl("a");
    try {
      link.download = ["心迹", stage.title, season, suffix].join("-") + ".png";
      link.href = this.canvas.toDataURL("image/png");
      link.click();
    } finally {
      link.remove();
    }
  }

  onClose() {
    if (!this.opened) return;
    this.opened = false;
    this.quote?.empty();
    this.contentEl.empty();
    this.source.closed();
  }
}
