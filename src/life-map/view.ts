import { readingProblem, readingStatus } from "../page-feedback";
import { topicPassage } from "../topic-passage";
import { App, Component, SuggestModal } from "obsidian";
import { action, icon, print } from "./map-controls";
import { pictures } from "./art";
import { drawAtlas } from "./canvas";
import { diaryQuote, featuredNodes, frameAt, graphFor, growthStops, matchingRows, rangeOf } from "./model";
import { readingSnapshot } from "../local-diary";
import { normalizeName, stageLibrary, type StageLibrary } from "./stage-library";
import { lifeJourney, type LifeStage } from "./stages";
import { StageReader, type StagePlugin } from "./stage-reader";
import type { HistorySource, JournalSource, MapFrame, MapLibrary } from "./model";
import type { AtlasNode, AtlasKind } from "./types";

const types: Record<AtlasKind, string> = { person: "人物", place: "地点", theme: "主题" };
const dateText = (iso: string) => Number(iso.slice(5, 7)) + "月" + Number(iso.slice(8)) + "日";
const clipName = (name: string, length = 10) => Array.from(name).length > length ? Array.from(name).slice(0,length).join("") + "…" : name;
interface MapOwner {
  app: App;
  lifeMapAnchor?: string;
  plugin: StagePlugin;
  openJournalFile(path: string, sessionIndex: number): Promise<void>;
}

export class LifeMap extends Component {
  private library: StageLibrary;
  private scope: MapLibrary;
  private frames: MapFrame[] = [];
  private frame: MapFrame;
  private selected = "";
  private featured: AtlasNode[] = [];
  private hidden = new Set<AtlasKind>();
  private comparing = false;
  private allRelations = false;
  private tools?: HTMLElement;
  private reader: StageReader;
  private stageButton: HTMLButtonElement;
  private graphButton: HTMLButtonElement;
  private exploring = false;
  private timer: number | null = null;
  private picker: SuggestModal<AtlasNode> | null = null;
  private observer: ResizeObserver | null = null;
  private resizeFrame: number | null = null;
  private root: HTMLElement;
  private field: HTMLElement;
  private player: HTMLElement;
  private details: HTMLElement;
  private legend: HTMLElement;
  private list: HTMLElement;
  private narrow = false;
  private counts: HTMLElement;
  private seek: HTMLInputElement;
  private dateLabel: HTMLElement;
  private rules: HTMLElement;

  constructor(private host: HTMLElement, private owner: MapOwner, private snapshot: HistorySource) {
    super();
  }

  onload() {
    this.register(() => {
      this.stop();
      this.stopObserving();
      this.picker?.close();
      this.picker = null;
      this.tools?.remove();
      this.host.empty();
    });
    if (!this.owner.plugin.isPrivacyUnlocked()) return;
    this.root = this.host.createDiv({cls: "mind-trace-life-map"}).createDiv({cls:"gr"});
    void this.loadJourney();
  }

  private async loadJourney() {
    const { plugin } = this.owner;
    this.root.empty();
    readingStatus(this.root, "正在整理日记里的生活阶段…");
    try {
      const [memory, saved] = await Promise.all([plugin.sharedMemorySnapshot(), plugin.observationRepository.list()]);
      if (!this.alive) return;
      if (memory.revision !== plugin.sharedMemory.revision) return void this.loadJourney();
      const { entries, eventRecords } = readingSnapshot(this.snapshot, plugin, memory.items, saved);
      const library = stageLibrary({ ...this.snapshot, entries, eventRecords }, plugin.longMemory);
      this.library = library;
      this.root.empty();
      if (!library.dates.length) {
        this.root.createEl("p",{ cls:"lm-hint", text: this.snapshot.entries.length || library.ignored
          ? "暂时没有适合在地图中展示的日记。可以到「查找」里阅读原文。"
          : "写下第一篇心迹日记后，再来看看这张地图。" });
        return;
      }
      this.tools = (this.host.parentElement?.querySelector<HTMLElement>(".mt-trajectory-tools") ?? this.host)
        .createDiv({ cls: "mind-trace-map-tools" });
      const buttons = this.tools.createDiv({ cls: "gr gr-actions mt-stage-switch", attr: { role: "group", "aria-label": "人生地图视图" } });
      this.stageButton = action(buttons,"gr-act","生活阶段",() => this.showStages(),"route",true);
      this.graphButton = action(buttons,"gr-act","关系图",() => this.showGraph(),"network",false);
      this.graphButton.disabled = !library.subjects.size;
      if (this.graphButton.disabled) this.graphButton.title = "日记中有人物、地点或主题后就能看关系图";
      this.reader = new StageReader(this.root, plugin, lifeJourney(library), (span, id) => this.showGraph(span, id),
        stage => this.choose(stage));
      this.showStages("", this.owner.lifeMapAnchor);
      this.owner.lifeMapAnchor = undefined;
    } catch (error) {
      if (!this.alive) return;
      this.tools?.remove();
      this.root.empty();
      readingProblem(this.root, { title: "暂时无法整理人生地图", error,
        retry: () => { if (this.alive) return this.loadJourney(); }
      });
    }
  }

  private showStages(id = "", until = "") {
    if (!this.alive || this.reader.active && !id) return;
    this.stop();
    this.stopObserving();
    this.picker?.close();
    this.stageButton.setAttribute("aria-pressed","true");
    this.graphButton.setAttribute("aria-pressed","false");
    this.reader.show(id, until);
  }

  private showGraph(stage?: LifeStage, id = "") {
    if (!this.alive || !this.reader.active) return;
    this.stageButton.setAttribute("aria-pressed","false");
    this.graphButton.setAttribute("aria-pressed","true");
    this.comparing = false;
    this.exploring = !!stage;
    if (stage) {
      this.selected = id || stage.topics[0];
      this.setScope(rangeOf(this.library, stage.start, stage.end));
      this.graphButton.focus({ preventScroll: true });
      return;
    }
    this.setScope(this.library);
  }

  private setScope(scope: MapLibrary) {
    this.stop();
    this.scope = scope;
    this.frames = growthStops(scope.dates).map(date => frameAt(scope,date));
    this.frame = this.frames.at(-1);
    this.featured = featuredNodes(this.frame);
    if (!this.frame.nodes.has(this.selected)) this.selected = this.featured[0]?.id ?? "";
    this.hidden.clear();
    this.render();
  }

  private get alive() {
    return this.root.isConnected && this.owner.plugin.isPrivacyUnlocked();
  }

  private shortDate(date: string) {
    return this.scope.dates[0].slice(0,4) === this.scope.dates.at(-1).slice(0,4) ? dateText(date) : date.slice(2).replaceAll("-",".");
  }

  private render() {
    this.stop();
    this.stopObserving();
    this.root.empty();
    const actions = this.root.createDiv({cls:"gr-actions mt-map-actions"});
    if (this.frames.length > 1) {
      const compare = this.frames.length === 4 ? "四图对照" : "阶段对照";
      action(actions,"gr-act",this.comparing ? "单张地图" : compare,() => {
        this.comparing = !this.comparing;
        this.render();
      }, this.comparing ? "map" : "layout-grid", this.comparing);
    }
    const help = action(actions,"gr-act gr-rules","",() => {
      this.stop();
      this.rules.hidden = !this.rules.hidden;
      help.setAttribute("aria-expanded",String(!this.rules.hidden));
    }, "circle-help");
    help.setAttribute("aria-expanded","false");
    help.setAttribute("aria-label","生长规则");
    help.createSpan({text:"生长规则"});
    action(actions,"gr-act lm-explore",this.exploring ? "退出探索" : "自由探索",() => {
      this.comparing = false;
      this.exploring = !this.exploring;
      if (!this.exploring) this.setScope(this.library);
      else this.render();
    },this.exploring ? "x" : "sliders-horizontal");
    this.rules = this.root.createDiv({cls:"lm-rules"});
    this.rules.hidden = true;
    this.counts = this.rules.createSpan({cls:"gr-range"});
    this.paintRange();
    this.rules.createEl("p",{text:"每个点代表日记里的一个人物、地点或主题。写到它的天数越多，圆点越大。累计写到 2 天、4 天、7 天时各添一圈，同一天只计一次。"});
    this.rules.createEl("p",{text:"地图最多展示 18 条线索。点线索名称旁的箭头可以查找更多。虚线连接同篇出现的线索，默认展示主要联系，悬停、聚焦或点「全部关系」可以查看更多。点线可读原文。"});
    this.rules.createEl("p",{text:"选中线索后，有合适配图时，第 2 天出现小图，累计写到 4 天且相隔至少 30 天、7 天且相隔至少 120 天时，场景会更丰富。配图仅作示意，经历以原文为准。没有配图时可看各阶段累计天数。"});
    this.rules.createEl("p",{text:"回放按记录日取样，和「生活阶段」的划分方式不同。自由探索只统计选定日期内的记录，退出后恢复完整地图。所有计算都在本地完成。"});
    if (this.exploring && !this.comparing) this.controls();
    if (this.comparing) this.compare();
    else this.single();
    if (this.snapshot.ignoredFiles) this.root.createEl("p",{cls:"lm-hint",text:`有 ${this.snapshot.ignoredFiles} 个文件未能读取，未计入本次地图。`});
  }

  private paintRange() {
    const start = this.scope.dates[0];
    const frame = this.comparing ? this.frames.at(-1) : this.frame;
    const end = frame.until;
    this.counts.textContent = (start === end ? start : start + " — " + end) + " · " + frame.journals + " 篇日记";
  }

  private controls() {
    const region = this.root.createDiv({cls:"lm-controls"});
    const form = region.createDiv({cls:"lm-dates"});
    const dateBox = (title: string, value: string) => form.createEl("input",{type:"date",value,attr:{
      "aria-label":title, min:this.library.dates[0],max:this.library.dates.at(-1)
    }});
    const from = dateBox("开始日期",this.scope.dates[0]);
    form.createSpan({text:"至"});
    const to = dateBox("结束日期",this.scope.dates.at(-1));
    action(form,"gr-act","应用",() => {
      this.stop();
      const subset = rangeOf(this.library,from.value,to.value);
      if (!from.value || !to.value || from.value > to.value) error.textContent = "请检查日期范围。";
      else if (!subset.rows.length) error.textContent = "这段时间还没有日记。";
      else this.setScope(subset);
    });
    action(form,"gr-act","全部时间",()=>this.setScope(this.library));
    const error = region.createSpan({cls:"lm-error",attr:{role:"alert"}});
    const stepper = region.createDiv({cls:"lm-seek"});
    const step = (delta: number) => {
      const dates = this.scope.dates;
      const date = dates[dates.indexOf(this.frame.until)+delta];
      if (date) this.goDate(date);
    };
    action(stepper,"gr-act","",()=>step(-1),"chevron-left").setAttribute("aria-label","上一个记录日");
    this.seek = stepper.createEl("input",{type:"range",attr:{
      "aria-label":"按记录日回放",min:"0",max:String(this.scope.dates.length-1),step:"1"
    }});
    this.seek.addEventListener("input",()=>this.goDate(this.scope.dates[Number(this.seek.value)]));
    action(stepper,"gr-act","",()=>step(1),"chevron-right").setAttribute("aria-label","下一个记录日");
    this.dateLabel = stepper.createSpan();
  }

  private goDate(date: string, automatic = false) {
    if (!automatic) this.stop();
    this.frame = this.frames.find(f => f.until === date) ?? frameAt(this.scope,date);
    this.paint(true);
  }
  private stop() {
    if (this.timer !== null) this.host.win.clearTimeout(this.timer);
    this.timer = null;
    const btn = this.player?.querySelector<HTMLButtonElement>(".gr-play");
    if (btn?.getAttribute("aria-pressed") === "true") this.bar();
  }
  private play() {
    if (this.timer !== null) { this.stop(); return; }
    const advance = () => {
      if (!this.alive) { this.stop(); return; }
      const next = this.frames.find(f=>f.until>this.frame.until);
      if (!next) { this.stop(); return; }
      this.goDate(next.until,true);
      if (next === this.frames.at(-1)) this.stop();
      else this.timer = this.host.win.setTimeout(advance,2650);
    };
    this.timer = this.host.win.setTimeout(advance,2650);
    this.goDate(this.frame.until === this.frames.at(-1).until ? this.frames[0].until : this.frame.until,true);
  }

  private bar() {
    const active = this.player.doc.activeElement;
    const focus = this.player.contains(active);
    const focusIndex = Array.from(this.player.querySelectorAll(".gr-stops button")).indexOf(active);
    this.player.empty();
    const play = action(this.player,"gr-play",this.timer === null ? "播放生长" : "暂停",()=>this.play(),this.timer === null ? "play" : "pause",this.timer !== null);
    play.disabled = this.frames.length < 2;
    const rail = this.player.createDiv({cls:"gr-stops"});
    for (const f of this.frames) {
      const b = action(rail,f.until < this.frame.until ? "past" : "","",()=>this.goDate(f.until),"",f.until === this.frame.until);
      b.createEl("i");
      b.createSpan({text:this.shortDate(f.until)});
      b.createEl("small",{text:f.journals+" 篇"});
      b.title = f.until + " · " + f.journals + " 篇日记";
      b.setAttribute("aria-label", b.title);
    }
    if (focus) (rail.querySelectorAll("button")[focusIndex] ?? play).focus({preventScroll:true});
  }

  private stopObserving() {
    this.observer?.disconnect();
    this.observer = null;
    if (this.resizeFrame !== null) this.host.doc.defaultView.cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame = null;
  }

  private single() {
    const spread = this.root.createDiv({cls:"gr-spread"});
    const visual = spread.createDiv({cls:"gr-visual"});
    this.player = visual.createDiv({cls:"gr-player"});
    this.field = visual.createDiv({cls:"atlas-field"});
    this.legend = visual.createDiv({cls:"gr-key"});
    this.details = spread.createEl("aside",{cls:"gr-detail",attr:{"aria-label":"线索与记录"}});
    this.list = this.root.createDiv({cls:"lm-list"});
    this.narrow = this.field.clientWidth < 510;
    this.paint(false);
    const win = this.host.doc.defaultView;
    this.observer = new win.ResizeObserver(() => {
      if (this.resizeFrame !== null || !this.alive || this.comparing) return;
      // Drawing a new graph also changes its height. Never do that inside
      // ResizeObserver delivery, even when a split crosses the width threshold.
      this.resizeFrame = win.requestAnimationFrame(() => {
        this.resizeFrame = null;
        if (!this.alive || this.comparing || !this.field.clientWidth) return;
        const next = this.field.clientWidth < 510;
        if (next !== this.narrow) { this.narrow = next; this.paint(false); }
      });
    });
    this.observer.observe(this.field);
  }

  private draw(host: HTMLElement, frame: MapFrame, small: boolean, animate: boolean) {
    const graph = graphFor(frame,this.hidden,this.selected,this.featured);
    if (graph.nodes.size) {
      drawAtlas(host,graph,{
        selected:this.selected,small,narrow:!small && this.narrow,animate,
        allRelations:this.allRelations,
        onSelect:id=>this.select(id),onPair:(a,b)=>this.sources(a,b)
      });
    } else {
      host.empty();
      const empty = host.createSpan({cls:"at-blank"});
      empty.createSpan({text:"这时还没有匹配的线索"});
      if (this.hidden.size && !small) action(empty,"gr-act","显示全部",()=>{this.hidden.clear();this.paint(false);});
    }
    return graph;
  }

  private paint(animate: boolean) {
    this.paintRange();
    if (this.exploring) {
      this.seek.value = String(this.scope.dates.indexOf(this.frame.until));
      this.seek.setAttribute("aria-valuetext",this.frame.until);
      this.dateLabel.textContent = this.frame.until;
    }
    this.list.empty();
    this.bar();
    const graph = this.draw(this.field,this.frame,false,animate);
    const active = this.root.doc.activeElement;
    const keyFocus = Array.from(this.legend.querySelectorAll<Element>("button")).indexOf(active);
    const stepFocus = Array.from(this.details.querySelectorAll(".gr-stages button,.gr-strip button")).indexOf(active);
    this.legend.empty();
    const key = this.legend.createDiv({cls:"at-key"});
    for (const kind of Object.keys(types) as AtlasKind[]) {
      const btn = action(key,"at-kind at-"+kind,"",()=>{
        this.stop();
        if (this.hidden.has(kind)) this.hidden.delete(kind);
        else this.hidden.add(kind);
        if (this.hidden.has(this.scope.subjects.get(this.selected)?.kind)) {
          this.selected = [...this.frames.at(-1).nodes.values()].find(n=>!this.hidden.has(n.kind))?.id ?? "";
        }
        if (!this.selected) this.selected = this.featured[0]?.id ?? "";
        this.paint(false);
      },"",!this.hidden.has(kind));
      btn.createEl("i");
      btn.appendText(types[kind]);
      btn.title = (this.hidden.has(kind) ? "显示" : "隐藏") + types[kind];
      btn.disabled = this.hidden.size === 2 && !this.hidden.has(kind);
    }
    const line = key.createSpan();
    line.createEl("em");
    line.appendText("同篇出现");
    if (graph.edges.length) {
      const change = action(this.legend,"gr-act at-extra",this.allRelations ? "主要关系" : "全部关系",()=>{
        this.stop();
        this.allRelations = !this.allRelations;
        this.paint(false);
      },"git-branch",this.allRelations);
      change.title = this.allRelations ? "只看主要关系" : "显示图中所有同篇联系";
    }
    this.sidebar();
    this.legend.querySelectorAll("button")[keyFocus]?.focus({preventScroll:true});
    this.details.querySelectorAll<HTMLButtonElement>(".gr-stages button,.gr-strip button")[stepFocus]?.focus({preventScroll:true});
  }

  private select(id: string) {
    this.stop();
    this.selected = id;
    this.hidden.delete(this.scope.subjects.get(id).kind);
    if (this.comparing) this.render();
    else {
      this.paint(false);
      const bounds = this.details.getBoundingClientRect();
      if (bounds.top >= this.host.win.innerHeight - 80) this.details.scrollIntoView({block:"nearest"});
    }
  }

  private choose(stage?: LifeStage) {
    this.stop();
    const library = this.library;
    const frame = stage ? frameAt(library, library.dates.at(-1)) : this.frames.at(-1);
    const nodes = [...frame.nodes.values()].sort((a,b)=>b.count-a.count || a.name.localeCompare(b.name, "zh-CN"));
    const label = (node: AtlasNode) => library.projects.has(node.id) ? "项目" : types[node.kind];
    const search = new Map(nodes.map(node => [node.id, normalizeName([node.name, label(node), ...(library.cues.get(node.id) ?? [])].join(" "))]));
    const pick = (id: string) => {
      if (!this.alive || !!stage !== this.reader.active) return;
      if (stage) this.showStages(id, stage.mentions.has(id) ? stage.end : library.dates.at(-1));
      else this.select(id);
    };
    class Finder extends SuggestModal<AtlasNode> {
      getSuggestions(query: string) {
        const q = normalizeName(query);
        return nodes.filter(n => search.get(n.id).includes(q)).slice(0,80);
      }
      renderSuggestion(n: AtlasNode, el: HTMLElement) {
        el.createDiv({text:n.name});
        el.createEl("small",{text:label(n)+" · "+n.count+" 个记录日"});
      }
      onChooseSuggestion(n: AtlasNode) { pick(n.id); }
    }
    this.picker = new Finder(this.owner.app);
    this.picker.setPlaceholder(`搜索 ${nodes.length} 条线索，或输入人物、项目、地点、主题`);
    this.picker.open();
  }

  private choices(host: HTMLElement) {
    const bar = host.createDiv({cls:"gr-choices"});
    for (const n of this.featured) {
      const btn = action(bar,"",clipName(n.name),()=>this.select(n.id),"",this.selected === n.id);
      btn.title = n.name;
    }
    const more = !this.featured.some(n=>n.id === this.selected);
    const current = this.scope.subjects.get(this.selected);
    const other = action(bar,"gr-other"+(more ? " on" : ""),"",()=>this.choose());
    other.createSpan({text:more && current ? current.name : "其他"});
    icon(other,"chevron-down");
    other.setAttribute("aria-label","查找其他线索");
    other.title = "查找所有人物、地点和主题";
  }

  private stageCounts(sheet: HTMLElement, selected: string) {
    const counts = sheet.createDiv({cls:"gr-counts"});
    const head = counts.createDiv({cls:"gr-counts-heading"});
    head.createSpan({text:"累计写到的天数"});
    const current = this.frame.nodes.get(selected)?.count ?? 0;
    const prior = this.frames.filter(f => f.until < this.frame.until).at(-1);
    const gain = current - (prior?.nodes.get(selected)?.count ?? 0);
    head.createSpan({text:`本阶段新增 ${gain} 天`});
    const stages = counts.createDiv({cls:"gr-stages",attr:{role:"group","aria-label":"各阶段累计天数"}});
    const max = Math.max(1,this.frames.at(-1).nodes.get(selected)?.count ?? 0);
    for (const f of this.frames) {
      const value = f.nodes.get(selected)?.count ?? 0;
      const btn = action(stages,f.until > this.frame.until ? "gr-later" : "","",()=>this.goDate(f.until),"",f.until === this.frame.until);
      const column = btn.createSpan({cls:"gr-column"}).createEl("i");
      column.setCssProps({"--gr-height":(100 * value / max)+"%"});
      column.createSpan({text:String(value)});
      btn.createEl("small",{text:this.shortDate(f.until)});
      btn.title = `截至 ${f.until}，累计写到 ${value} 天`;
      btn.setAttribute("aria-label",btn.title);
    }
  }

  private stagePictures(sheet: HTMLElement, node: AtlasNode) {
    const desc = "插画意象 · " + pictures.name(node.art,node.level);
    const large = sheet.createDiv({cls:"gr-large",attr:{role:"img","aria-label":desc,title:desc}});
    print(large,node.art,node.level);
    const strip = sheet.createDiv({cls:"gr-strip",attr:{role:"group","aria-label":"插画随记录变化"}});
    for (const f of this.frames) {
      const n = f.nodes.get(node.id);
      const thumb = action(strip,"","",()=>this.goDate(f.until),"",f.until === this.frame.until);
      const art = thumb.createSpan();
      if (n) print(art,n.art,n.level);
      else art.setText("—");
      thumb.createEl("small",{text:this.shortDate(f.until)});
      thumb.createEl("small",{cls:"gr-days",text:(n?.count ?? 0)+" 天"});
      thumb.title = f.until + " · " + (n ? n.count+" 个记录日" : "尚未出现");
      thumb.setAttribute("aria-label",thumb.title);
    }
  }

  private sidebar() {
    this.details.empty();
    const selected = this.scope.subjects.get(this.selected);
    if (!selected) {
      this.details.createEl("p",{cls:"lm-hint",text:"这段时间还没有标注主题或事件的记录。"});
      return;
    }
    const node = this.frame.nodes.get(selected.id);
    const sheet = this.details.createEl("section",{cls:"gr-sheet"});
    const caption = sheet.createDiv({cls:"gr-caption"});
    const choose = action(caption.createEl("h2"),"gr-current","",()=>this.choose());
    choose.createSpan({text:selected.name});
    icon(choose,"chevron-down");
    choose.setAttribute("aria-label",selected.name+"，切换地图线索");
    choose.setAttribute("aria-haspopup","dialog");
    choose.title = "查找所有人物、地点和主题";
    const hits = matchingRows(this.frame,selected.id);
    if (node) {
      const all = action(caption,"gr-total",hits.length+" 篇 · 首次写于 "+this.shortDate(node.first),()=>this.sources(node.id));
      all.title = `${node.name} · ${node.count} 个记录日，查看全部相关日记`;
      icon(all,"chevron-right");
    } else caption.createSpan({cls:"gr-total",text:"这一阶段还没有记录"});
    if (node?.art) this.stagePictures(sheet,node);
    else this.stageCounts(sheet,selected.id);
    if (node) action(sheet, "link mt-map-return", "沿时间回看" + clipName(node.name), () => this.showStages(node.id, this.frame.until), "route");
    if (hits.length) {
      const excerpts = sheet.createDiv({cls:"gr-excerpts"});
      const first = hits.at(-1);
      const pair = first.source.date !== hits[0].source.date ? [first, hits[0]] : [hits[0]];
      for (const [index, hit] of pair.entries()) {
        const entry = action(excerpts,"gr-entry","",()=>this.open(hit.source));
        const source = entry.createSpan({cls:"gr-source"});
        icon(source,"book-open");
        const when = pair.length > 1 ? (index ? "最近 · " : "初次 · ") : "";
        const passage = topicPassage(hit.source, selected.name, 46);
        source.appendText(when + this.shortDate(hit.source.date) + (passage.matched || !passage.text ? "" : " · 日记节选"));
        source.createEl("i");
        icon(source,"arrow-up-right");
        entry.createSpan({cls:"gr-quote",text:passage.text || "打开当天的日记"});
        entry.title = "阅读 "+hit.source.date+" 的日记";
      }
    } else {
      const first = this.frames.at(-1).nodes.get(this.selected)?.first;
      if (first) action(sheet,"link","初次出现于 "+this.shortDate(first),()=>this.goDate(first),"arrow-right");
    }
  }

  private open(source: JournalSource) {
    this.stop();
    if (this.alive) void this.owner.openJournalFile(source.filePath,source.sessionIndex);
  }

  private sources(id: string, pair = "") {
    this.stop();
    this.list.empty();
    const hits = matchingRows(this.frame,id,pair);
    const name = this.scope.subjects.get(id).name;
    const caption = pair ? name + "和" + this.scope.subjects.get(pair).name + "同篇出现" : name;
    const heading = this.list.createDiv({cls:"lm-heading"});
    heading.createEl("h3",{text:caption+" · "+hits.length+" 篇日记"});
    const close = action(heading,"gr-act","",()=>{
      this.list.empty();
      this.field.scrollIntoView({block:"nearest"});
    },"x");
    close.setAttribute("aria-label","收起相关日记");
    const rows = this.list.createDiv({cls:"lm-rows"});
    let offset = 0;
    const next = () => {
      for (const hit of hits.slice(offset,offset+12)) {
        const b = action(rows,"lm-row","",()=>this.open(hit.source));
        b.createEl("time",{text:hit.source.date});
        b.createSpan({text:diaryQuote(hit,name,110)});
        icon(b,"arrow-up-right");
      }
      offset += 12;
      more.hidden = offset >= hits.length;
    };
    const more = action(this.list,"gr-act","继续查看",next);
    next();
    close.focus({preventScroll:true});
    this.list.scrollIntoView({block:"start"});
  }

  private compare() {
    const title = this.root.createDiv({cls:"gr-comp-title"});
    title.createEl("h2",{text:this.frames.length === 4 ? "这段日子的四张地图" : "记录里的变化"});
    this.choices(title);
    const grid = this.root.createDiv({cls:"gr-matrix"});
    for (const f of this.frames) {
      const button = action(grid,"gr-shot","",()=>{
        this.frame = f;
        this.comparing = false;
        this.render();
        this.root.scrollIntoView({block:"nearest"});
      });
      button.setAttribute("aria-label","打开截至 "+f.until+" 的地图");
      const caption = button.createSpan({cls:"gr-shot-caption"});
      caption.createEl("strong",{text:this.shortDate(f.until)});
      caption.createEl("small",{text:f.journals+" 篇日记"});
      const n = f.nodes.get(this.selected);
      const subject = this.scope.subjects.get(this.selected);
      if (subject) {
        const desc = subject.name+" · "+(n ? n.count+" 天" : "尚未出现");
        caption.createSpan({text:desc,title:desc});
      }
      icon(caption,"expand");
      this.draw(button.createSpan({cls:"atlas-field"}),f,true,false);
    }
  }
}
