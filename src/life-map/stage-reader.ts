import { parseLocalDate } from "../date-utils";
import { renderLandscape } from "../landscape";
import { action, icon, print } from "./map-controls";
import { stageEvidence } from "./stage-evidence";
import { nameFor } from "./stage-names";
import { distance, type LifeJourney, type LifeStage } from "./stages";

export type StagePlugin = Pick<InstanceType<typeof import("../main").default>, "app" | "isPrivacyUnlocked" |
  "sharedMemorySnapshot" | "observationRepository" | "sharedMemory" | "longMemory" |
  "lifeStageNames" | "renameLifeStage" | "openJournalSession">;

const date = (iso: string) => Number(iso.slice(5,7)) + " 月 " + Number(iso.slice(8)) + " 日";
const year = (iso: string) => iso.slice(0,4) + " 年 ";
const dotDate = (iso: string) => iso.replaceAll("-", ".");
const range = (stage: LifeStage, full = true) => (full ? year(stage.start) : "") + date(stage.start)
  + (stage.start === stage.end ? "" : " — " + (stage.end.slice(0,4) !== stage.start.slice(0,4) ? year(stage.end) : "") + date(stage.end));
const labels = { first: "初次写到", return: "再次写到", more: "写得更多", less: "写得少了" };
const symbols = { person: "user-round", place: "map-pin", theme: "hash", project: "folder-open" };

function arrow(host: HTMLElement, label: string, symbol: string, run: () => void, disabled = false) {
  const button = action(host, "mt-stage-arrow", "", run, symbol);
  button.setAttribute("aria-label", label);
  button.title = label;
  button.disabled = disabled;
  return button;
}

export class StageReader {
  private page?: HTMLElement;
  private index: number;
  private topic = "";
  private pageStart: number;
  private readonly pageSize = 7;

  constructor(private root: HTMLElement, private plugin: StagePlugin, private journey: LifeJourney,
    private graph: (stage: LifeStage, id: string) => void, private find: (stage: LifeStage) => void) {
    this.index = journey.stages.length - 1;
    this.pageStart = Math.max(0, this.index + 1 - this.pageSize);
  }

  get active() { return this.page?.parentElement === this.root; }
  private get stages() { return this.journey.stages; }
  private get library() { return this.journey.library; }
  private get stage() { return this.stages[this.index]; }
  private get live() { return this.root.isConnected && this.plugin.isPrivacyUnlocked(); }
  private title(stage: LifeStage) { return nameFor(stage, this.plugin.lifeStageNames)?.title ?? stage.title; }

  show(id: string, until: string) {
    if (id || until) {
      const last = id ? this.journey.mentions.get(id)?.filter(d => d <= until).at(-1) : until;
      const match = this.stages.findIndex(stage => stage.start <= last && stage.end >= last);
      if (match >= 0) { this.select(match, id, true); return; }
    }
    this.render();
  }

  private select(index: number, topic = this.topic, opening = false) {
    if ((!this.active && !opening) || !this.stages[index] || !this.live) return;
    this.index = index;
    this.topic = topic;
    if (index < this.pageStart || index >= this.pageStart + this.pageSize) {
      this.pageStart = Math.min(Math.max(0, index - Math.floor(this.pageSize / 2)), Math.max(0, this.stages.length - this.pageSize));
    }
    this.render();
    const heading = this.page.querySelector<HTMLElement>("h2");
    heading?.focus({ preventScroll: true });
    if (this.page.getBoundingClientRect().top < this.root.closest(".mind-trace-view")?.getBoundingClientRect().top) {
      this.page.scrollIntoView({ block: "start" });
    }
  }

  private render() {
    if (!this.live) return;
    this.root.empty();
    this.page = this.root.createDiv({ cls: "mt-stage-page" });
    this.timeline(this.page.createEl("nav", { cls: "mt-stage-rail", attr: { "aria-label": "按生活阶段回看日记" } }));
    const main = this.page.createEl("article", { cls: "mt-stage-reading" });
    const nav = main.createDiv({ cls: "mt-stage-nav" });
    const jump = nav.createEl("label", { cls: "mt-stage-jump" });
    jump.createSpan({ text: "第 " + (this.index + 1) + " 段 · 共 " + this.stages.length + " 段" });
    icon(jump, "chevron-down");
    const picker = jump.createEl("select", { cls: "mt-stage-picker", attr: { "aria-label": "选择生活阶段" } });
    for (const [i, stage] of this.stages.entries()) {
      picker.createEl("option", { text: dotDate(stage.start) + " · " + this.title(stage), value: String(i) });
    }
    picker.value = String(this.index);
    picker.addEventListener("change", () => this.select(Number(picker.value)));
    nav.createSpan({ cls: "mt-stage-range", text: range(this.stage) + " · " + this.stage.dates.length + " 个记录日" });
    const arrows = nav.createDiv({ cls: "mt-stage-arrows" });
    arrow(arrows, "上一段", "chevron-left", () => this.select(this.index - 1), this.index === 0);
    arrow(arrows, "下一段", "chevron-right", () => this.select(this.index + 1), this.index === this.stages.length - 1);
    const hero = main.createDiv({ cls: "mt-stage-heading" });
    const body = hero.createDiv();
    this.heading(body);
    const art = this.topic && this.library.subjects.get(this.topic).art;
    const picture = hero.createDiv({ cls: "mt-stage-picture", attr: { "aria-hidden": "true" } });
    if (art) print(picture, art, 3);
    else {
      const canvas = picture.createEl("canvas");
      const midpoint = this.stage.dates[Math.floor(this.stage.dates.length / 2)];
      const days = this.library.dates.indexOf(this.stage.end) + 1;
      renderLandscape(canvas, days, this.root.doc.body.hasClass("theme-dark"), parseLocalDate(midpoint));
    }
    if (this.topic) this.topicDetail(main);
    else { this.topics(main); this.changes(main); }
    stageEvidence(main, this.stage, this.journey, this.topic, this.plugin);
    this.rules(main);
  }

  private timeline(nav: HTMLElement) {
    nav.empty();
    const head = nav.createDiv({ cls: "mt-stage-rail-head" });
    head.createEl("strong", { text: "生活阶段" });
    head.createEl("small", { text: "共 " + this.stages.length + " 段" });
    if (this.stages.length > this.pageSize) {
      const turns = head.createDiv({ cls: "mt-stage-arrows" });
      const step = (by: number) => {
        this.pageStart = Math.max(0, Math.min(this.stages.length - this.pageSize, this.pageStart + by));
        this.timeline(nav);
        nav.querySelector<HTMLButtonElement>("ol button")?.focus({ preventScroll: true });
      };
      arrow(turns, "更早的阶段", "chevron-up", () => step(-this.pageSize), this.pageStart === 0);
      arrow(turns, "更近的阶段", "chevron-down", () => step(this.pageSize), this.pageStart + this.pageSize === this.stages.length);
    }
    const sequence = nav.createEl("ol");
    let previousYear = "";
    for (let i = this.pageStart; i < Math.min(this.stages.length, this.pageStart + this.pageSize); i++) {
      const stage = this.stages[i];
      const item = sequence.createEl("li");
      const current = year(stage.start);
      if (current !== previousYear) item.createEl("small", { text: current, cls: "mt-stage-year" });
      previousYear = current;
      const row = action(item, "mt-stage-stop", "", () => this.select(i));
      if (i === this.index) row.setAttribute("aria-current", "step");
      row.createSpan({ cls: "mt-stage-pin", attr: { "aria-hidden": "true" } });
      const meta = row.createSpan({ cls: "mt-stage-stop-date" });
      meta.createSpan({ text: range(stage, false) });
      if (this.topic) {
        const count = stage.mentions.get(this.topic)?.length ?? 0;
        meta.createEl("small", { text: count ? count + " 天" : "未写到" });
        if (!count) row.addClass("is-quiet");
      }
      row.createEl("strong", { text: this.title(stage) });
      row.title = range(stage) + " · " + this.title(stage);
    }
    if (this.index < this.pageStart || this.index >= this.pageStart + this.pageSize) {
      action(nav, "mt-stage-link", "回到所选阶段", () => this.select(this.index), "locate");
    }
  }

  private heading(host: HTMLElement) {
    const stage = this.stage;
    const title = host.createDiv({ cls: "mt-stage-title" });
    const name = this.topic ? this.library.subjects.get(this.topic).name : this.title(stage);
    title.createEl("h2", { text: name, attr: { tabindex: "-1" } });
    if (!this.topic) arrow(title, "给这段时间起个名字", "pencil-line", () => this.rename(title));
    const sub = host.createDiv({ cls: "mt-stage-sub" });
    if (this.topic) {
      action(sub, "mt-stage-link", "回到「" + this.title(stage) + "」", () => this.select(this.index, ""), "arrow-left");
    } else {
      const prior = this.stages[this.index - 1];
      if (stage.reason === "gap") sub.createSpan({ text: "距上一段的最后一篇日记 " + distance(prior.end, stage.start) + " 天" });
      if (stage.reason === "calendar") sub.createSpan({ text: "按季节分段" });
      if (this.stages.length === 1 && stage.dates.length > 1) sub.createSpan({ text: "从第一篇日记到现在" });
      if (stage.topics.length) action(sub, "mt-stage-link", "看这段的关系图", () => this.graph(stage, ""), "network");
    }
  }

  private rename(title: HTMLElement) {
    const stage = this.stage;
    const previous = nameFor(stage, this.plugin.lifeStageNames)?.title ?? "";
    title.empty();
    const form = title.createEl("form", { cls: "mt-stage-rename" });
    const input = form.createEl("input", { type: "text", value: previous || stage.title,
      attr: { "aria-label": "阶段名称，最多 48 个字", placeholder: "给这段日子起个名字" } });
    const actions = form.createDiv({ cls: "mt-stage-sub" });
    const error = form.createEl("small", { attr: { role: "alert" } });
    const close = () => {
      this.render();
      this.page.querySelector<HTMLButtonElement>(".mt-stage-title button")?.focus({ preventScroll: true });
    };
    let saving = false;
    const write = async (text: string) => {
      if (!this.live || !form.isConnected || saving) return;
      if (text && !text.trim()) { error.textContent = "请写下阶段名"; return; }
      saving = true;
      for (const el of form.querySelectorAll<HTMLInputElement | HTMLButtonElement>("button,input")) el.disabled = true;
      try {
        await this.plugin.renameLifeStage(stage, previous, text);
        if (form.isConnected && this.live) close();
      } catch (problem) {
        if (!form.isConnected || !this.live) return;
        error.textContent = Array.from(text.trim()).length > 48 ? "阶段名请写在 48 个字以内" : "没有保存成功，请重试。";
        if (problem instanceof Error && problem.message.includes("已更新")) error.textContent = "名字已更新，请取消后重新打开。";
        saving = false;
        for (const el of form.querySelectorAll<HTMLInputElement | HTMLButtonElement>("button,input")) el.disabled = false;
        input.focus();
      }
    };
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      if (!input.value.trim()) { error.textContent = "请写下阶段名"; return; }
      void write(input.value);
    });
    form.addEventListener("keydown", ev => {
      if (ev.key === "Escape" && !ev.isComposing && !saving) { ev.stopPropagation(); close(); }
    });
    actions.createEl("button", { cls: "mt-stage-link", text: "保存", attr: { type: "submit" } });
    action(actions, "mt-stage-link", "取消", close);
    if (previous) action(actions, "mt-stage-link", "恢复自动标题", () => void write(""));
    input.select();
  }

  private topics(host: HTMLElement) {
    const stage = this.stage;
    if (!this.library.subjects.size) return;
    const section = host.createEl("section", { cls: "mt-stage-section" });
    const heading = section.createDiv({ cls: "mt-stage-section-head" });
    heading.createEl("h3", { text: stage.dates.length < 3 ? "日记里的线索" : "这一段写到的" });
    const search = action(heading, "mt-stage-link mt-stage-find", "查找线索", () => this.find(stage), "search");
    search.setAttribute("aria-haspopup", "dialog");
    search.title = "在所有阶段中查找人物、地点、项目和主题";
    if (!stage.topics.length) {
      section.createDiv({ cls: "mt-stage-support", text: "这一段还没有识别出线索，可以直接回读下面的日记。" });
      return;
    }
    const list = section.createDiv({ cls: "mt-stage-topics" });
    const kind = (id: string) => this.library.projects.has(id) ? "project" : this.library.subjects.get(id).kind;
    const lead = new Set(stage.topics.slice(0, 4));
    // Make room for a recurring person or place even in heavily tagged notes.
    for (const type of ["person", "project", "place"]) {
      const item = stage.topics.find(id => kind(id) === type && stage.mentions.get(id).length >= 2);
      if (item && lead.size < 7) lead.add(item);
    }
    for (const id of stage.topics.slice(0, 6)) if (lead.size < 6) lead.add(id);
    const ordered = [...lead, ...stage.topics.filter(id => !lead.has(id))];
    const draw = (limit: number) => {
      list.empty();
      for (const id of ordered.slice(0, limit)) {
        const subject = this.library.subjects.get(id);
        const item = action(list, "mt-stage-topic is-" + kind(id), "", () => this.select(this.index, id), symbols[kind(id)]);
        item.createSpan({ text: subject.name });
        item.createEl("small", { text: stage.mentions.get(id).length + " 天" });
        item.title = "沿时间回看「" + subject.name + "」";
      }
      if (limit < ordered.length) action(list, "mt-stage-link", "展开更多", () => draw(limit + 24), "chevron-down");
      if (limit > lead.size) action(list, "mt-stage-link", "收起", () => draw(lead.size), "chevron-up");
    };
    draw(lead.size);
  }

  private changes(host: HTMLElement) {
    const stage = this.stage;
    if (!stage.changes.length) return;
    const prior = this.stages[this.index - 1];
    const section = host.createEl("section", { cls: "mt-stage-section" });
    const heading = section.createDiv({ cls: "mt-stage-section-head" });
    heading.createEl("h3", { text: "记录里的变化" });
    if (prior && stage.changes.some(change => change.kind !== "return")) {
      action(heading, "mt-stage-link", "上一段 · " + this.title(prior), () => this.select(this.index - 1, ""));
    }
    const list = section.createDiv();
    const first = stage.changes.filter((change, i, items) => items.findIndex(c => c.kind === change.kind) === i);
    const ordered = [...first, ...stage.changes.filter(c => !first.includes(c))];
    const draw = (limit: number) => {
      list.empty();
      for (const change of ordered.slice(0, limit)) {
        const { id, kind, from, to, before, after } = change;
        const subject = this.library.subjects.get(id);
        const row = action(list, "mt-stage-change is-" + kind, "", () => this.select(this.index, id));
        const copy = row.createSpan({ cls: "mt-stage-difference" });
        copy.createEl("small", { text: labels[kind] });
        copy.createEl("strong", { text: subject.name });
        const detail = row.createSpan({ cls: "mt-stage-detail" });
        if (kind === "return") {
          detail.appendText(dotDate(before) + " → " + dotDate(after) + " · 相隔 " + distance(before, after) + " 天");
        } else if (kind === "first") {
          detail.appendText(date(after) + " 起，共写到 " + to + " 天");
        } else {
          detail.appendText("上一段 " + from + " / " + prior.dates.length + " 天 → 这段 " + to + " / " + stage.dates.length + " 天");
        }
        icon(row, "chevron-right");
        row.title = "沿时间回看「" + subject.name + "」";
      }
      if (limit < ordered.length) action(list, "mt-stage-link", "还有 " + (ordered.length - limit) + " 条", () => draw(limit + 12), "chevron-down");
      if (limit > 4) action(list, "mt-stage-link", "收起", () => draw(4), "chevron-up");
    };
    draw(4);
  }

  private topicDetail(host: HTMLElement) {
    const stage = this.stage, id = this.topic;
    const dates = this.journey.mentions.get(id);
    const count = stage.mentions.get(id)?.length ?? 0;
    const section = host.createEl("section", { cls: "mt-stage-section" });
    const head = section.createDiv({ cls: "mt-stage-section-head" });
    head.createEl("h3", { text: "沿时间回看" });
    if (count) action(head, "mt-stage-link", "看这段的关系图", () => this.graph(stage, id), "network");
    const summary = section.createDiv({ cls: "mt-stage-span" });
    const endpoint = (label: string, d: string) => {
      const records = this.library.rows.filter(row => row.source.date === d && row.ids.has(id));
      const { source } = label === "最近" ? records.at(-1) : records[0];
      const link = action(summary, "mt-stage-link", label + " " + dotDate(d), () => {
        if (this.live && this.active) void this.plugin.openJournalSession(source.filePath, source.sessionIndex);
      });
      link.title = "打开 " + d + " 的日记";
    };
    if (dates.length > 1) {
      endpoint("初次", dates[0]);
      endpoint("最近", dates.at(-1));
    } else endpoint("写于", dates[0]);
    summary.createSpan({ text: "共 " + dates.length + " 个记录日" });
    const chart = section.createDiv({ cls: "mt-stage-chart", attr: { role: "group", "aria-label": "各阶段写到的天数占比，点选切换阶段" } });
    for (const [index, item] of this.stages.entries()) {
      const days = item.mentions.get(id)?.length ?? 0;
      const link = action(chart, "mt-stage-column", "", () => this.select(index, id), "", index === this.index);
      const caption = range(item) + " · " + this.title(item) + " · " + days + " / " + item.dates.length + " 个记录日";
      link.title = caption;
      link.setAttribute("aria-label", caption);
      const bar = link.createSpan({ attr: { "aria-hidden": "true" } });
      bar.createEl("i").setCssProps({ "--mt-frequency": 100 * days / item.dates.length + "%" });
      link.createEl("small", { text: item.start.slice(2,7).replace("-", ".") });
      if (!days) link.addClass("is-quiet");
      if (index === this.index) chart.scrollLeft = link.offsetLeft - chart.clientWidth / 2 + link.offsetWidth / 2;
    }
    const explanation = section.createDiv({ cls: "mt-stage-support" });
    explanation.createSpan({ text: count
      ? "这段时间有 " + count + " 天写到过，占记录日的 " + Math.round(100 * count / stage.dates.length) + "%。"
      : "这段时间的日记里没有找到这条线索。" });
    if (!count) {
      const last = dates.filter(d => d < stage.start).at(-1);
      const next = dates.find(d => d > stage.end);
      const jump = (d: string) => this.select(this.stages.findIndex(item => item.dates.includes(d)), id);
      if (last) action(explanation, "mt-stage-link", "上次写到 · " + dotDate(last), () => jump(last), "arrow-left");
      if (next) action(explanation, "mt-stage-link", "下次写到 · " + dotDate(next), () => jump(next), "arrow-right");
    }
  }

  private rules(host: HTMLElement) {
    const footer = host.createDiv({ cls: "mt-stage-foot" });
    if (this.library.ignored) footer.createEl("p", { text: "有 " + this.library.ignored + " 个文件未能读取，未计入地图。" });
    const details = footer.createEl("details");
    const summary = details.createEl("summary");
    icon(summary, "circle-help");
    summary.appendText("这些阶段是怎么划分的？");
    details.createEl("p", { text: "心迹在本地整理日记中的人物、地点、项目和主题。缺少事件的随手记也会按原文里的词语查找线索，偶尔会认错。点开线索就能回到原文。" });
    details.createEl("p", { text: "每个记录日只算一次。前后各六周中反复写到的线索占比变化明显时，会另起一段。相邻两篇日记相隔 45 天及以上时单独分段，内容长期稳定时按季节分段。" });
    details.createEl("p", { text: "「再次写到」指两次相隔至少 45 天，中间至少有 3 天写了别的内容。多少只描述记录频率，无法据此判断实际经历或关系亲疏。新日记可能调整分段，你也可以自己给阶段起名。" });
  }
}
