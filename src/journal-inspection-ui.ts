import { problemDetails, problemSummary } from "./page-feedback";
import { Modal, Notice, TFile, setIcon } from "obsidian";
import { passageChanges } from "./journal-comparison";
import { rememberDays } from "./journal-days";
import { inspectJournals, previewRestore, restoreCheckedJournal, type Audit, type CheckedFile, type JournalGroup, type VersionRef } from "./journal-integrity";
import { invalidateParsedJournal, parseFrontmatter, parseSavedJournal } from "./saved-journal";
import { clearMetricsIndex } from "./metrics";

export type InspectionOptions = { day?: string; versionPath?: string; choose?: (file:TFile) => void };
const names = { missing:"暂未找到", invalid:"格式异常", conflict:"同日多份", history:"仅有备份", ok:"历史版本" };
const fmt = (saved: string, fallback: number) => new Date(Date.parse(saved) || fallback)
  .toLocaleString("zh-CN",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});
const problem = (group: JournalGroup) => group.kind !== "ok" && group.kind !== "history";
const message = (e: unknown) => e instanceof Error ? e.message : "暂时无法核对，请重新检查。";
const button = (parent: HTMLElement,text: string,run: () => void | Promise<void>,primary = false) => {
  const control = parent.createEl("button", { cls:primary ? "mod-cta" : "mt-care-link",text,attr:{type:"button"} });
  control.addEventListener("click", () => { void run(); });
  return control;
};
export function inspectionLink(parent: HTMLElement, host, text = "检查记录完整性") {
  const link = button(parent,text,()=>host.openJournalInspection());
  const icon = link.createSpan({attr:{"aria-hidden":"true"}});
  setIcon(icon,"file-check-2");
  link.prepend(icon);
  return link;
}

function compareText(parent: HTMLElement, left: string | null, right: string, raw = false) {
  const changes = left === null ? [] : passageChanges(left,right);
  const bar = changes.length ? parent.createDiv({cls:"mt-care-changes"}) : null;
  const pair = parent.createDiv({cls:"mt-care-pair"});
  const column = (key: "current" | "backup", heading: string, text: string) => {
    const block = pair.createEl("section");
    block.createEl("strong",{text:heading});
    const body = block.createEl("p");
    body.setAttribute("tabindex","0");
    body.setAttribute("aria-label",heading);
    let start = 0;
    const marks = changes.map(change => {
      const [from, to] = change[key];
      body.appendText(text.slice(start,from));
      const mark = body.createEl("mark", {text:text.slice(from,to)});
      if (to===from) mark.addClass("is-insertion");
      start = to;
      return mark;
    });
    body.appendText(text.slice(start));
    return (index:number) => {
      const mark = marks[index];
      const offset = mark.getBoundingClientRect().top - body.getBoundingClientRect().top;
      body.scrollTop += offset - body.clientHeight / 3;
    };
  };
  const current = column("current",raw ? "当前文件" : "当前日记",left ?? "原文件不在原位置。");
  const backup = column("backup",raw ? "备份文件" : "历史版本",right);
  if (!bar) return;
  let index = 0;
  const jump = () => { current(index); backup(index); };
  if (changes.length === 1) button(bar,"定位改动",jump);
  else {
    const status = bar.createEl("small",{text:"第 1 处 / 共 "+changes.length+" 处",attr:{role:"status"}});
    button(bar,"下一处改动",()=>{
      index = (index+1) % changes.length;
      status.setText("第 "+(index+1)+" 处 / 共 "+changes.length+" 处");
      jump();
    });
  }
  parent.ownerDocument.defaultView.requestAnimationFrame(()=>{ if (pair.isConnected) jump(); });
}

// Compare body text first. The exact Markdown stays available so a change to
// an answer, a rating, a title or a highlight is visible before any restore.
function comparison(parent: HTMLElement, left: string | null, right: string) {
  let oldText = left, newText = right;
  const body = (raw: string) => {
    const doc = parseSavedJournal(raw,parseFrontmatter(raw));
    return [doc.journalTitle,doc.sessions[0].diary].join("\n\n");
  };
  try { oldText = left === null ? null : body(left); newText = body(right); }
  catch {
    parent.createEl("small",{text:"当前日记格式异常，以下对照完整 Markdown。"});
    compareText(parent,left,right,true);
    return;
  }
  compareText(parent,oldText,newText);
  const source = parent.createEl("details", {cls:"mt-care-raw"});
  source.createEl("summary",{text:oldText === newText && left !== right ? "标题与正文相同，查看其他内容的差异" : "对照完整 Markdown"});
  source.addEventListener("toggle",()=>{
    if (!source.open || source.childElementCount > 1) return;
    compareText(source,left,right,true);
  });
}

export class JournalInspection extends Modal {
  private token = 0;
  private closed = false;
  private busy = false;
  private viewingHistory = false;
  private status: HTMLElement;
  private area: HTMLElement;
  private refresh: HTMLButtonElement;
  private audit: Audit;
  constructor(private host, private options: InspectionOptions = {}) { super(host.app); }
  cancelFromPlugin() { this.close(); }
  onClose() {
    this.token++;
    this.closed = true;
    this.host.untrackOperation(this);
    this.contentEl.empty();
    this.audit = null;
  }
  private active = (id: number) => !this.closed && !this.host.unloading && this.host.isPrivacyUnlocked() && this.token === id;
  private check = (id: number) => {
    this.host.assertOperational();
    if (!this.active(id)) throw new Error("检查已经结束。");
  };
  onOpen() {
    if (!this.host.isPrivacyUnlocked() || !this.host.trackOperation(this)) { this.close(); return; }
    this.modalEl.addClass("mt-native-dialog","mt-care-modal");
    this.setTitle(this.options.choose ? "选择要补写的日记" : "记录完整性");
    const top = this.contentEl.createDiv({cls:"mt-care-head"});
    this.status = top.createEl("p",{attr:{role:"status"}});
    this.refresh = button(top,"重新检查",()=>void this.scan());
    this.area = this.contentEl.createDiv({cls:"mt-care-body"});
    void this.scan();
  }
  private async scan() {
    if (this.busy) return;
    const id = ++this.token;
    this.area.empty();
    this.refresh.disabled = true;
    this.status.setText("正在本地核对日记和历史版本…");
    try {
      const report = await inspectJournals(this.app,this.host.settings,()=>this.check(id));
      this.check(id);
      this.audit = report;
      this.status.setText("已核对 " + report.files + " 份文件 · " + report.days + " 天可读");
      const version = this.options.versionPath;
      const group = report.groups.find(g => version ? g.versions.some(v=>v.path===version) : g.day === this.options.day);
      const ref = version && group?.versions.find(v=>v.path === version);
      if (ref) void this.compare(group,ref);
      else if (group) this.detail(group);
      else {
        if (!this.options.choose) this.list();
        if (version || this.options.day) this.status.setText("没有找到对应的日记或版本，请核对文件是否已移动。");
      }
    } catch (e) {
      if (!this.active(id)) return;
      const fallback = "暂时无法核对日记和历史版本。";
      const text = problemSummary(e, fallback);
      this.status.setText(text);
      if (text === fallback) problemDetails(this.area, e);
    }
    finally { if (!this.closed) this.refresh.disabled = this.busy; }
  }
  private list() {
    this.token++;
    this.area.empty();
    const { groups, remembered, skipped } = this.audit;
    const issues = groups.filter(problem);
    const backups = groups.filter(g=>g.versions.length);
    const labels = this.area.createDiv({cls:"mt-care-tabs",attr:{role:"group","aria-label":"检查结果"}});
    const rows = this.area.createDiv({cls:"mt-care-list"});
    const show = (history: boolean) => {
      this.viewingHistory = history;
      problems.setAttribute("aria-pressed",String(!history));
      versions.setAttribute("aria-pressed",String(history));
      rows.empty();
      const data = history ? backups : issues;
      if (!data.length) {
        const empty = rows.createDiv({cls:"mt-care-empty"});
        setIcon(empty.createSpan({attr:{"aria-hidden":"true"}}), history ? "history" : "check-check");
        empty.createEl("strong",{text:history ? "还没有日记备份" : "暂未发现异常"});
        empty.createEl("p",{text:history ? "修改日记之前，心迹会保留修改前的版本。" : "已检查日记格式、同日重复和本机曾经见过的记录日。"});
      }
      let end = 0;
      const more = () => {
        for (const g of data.slice(end,end+30)) {
          const row = button(rows,"",()=>this.detail(g));
          row.addClass("mt-care-row",history ? "is-history" : "is-"+g.kind);
          const label = row.createSpan({cls:"mt-care-when",text:g.day || "日期待核对"});
          label.createEl("small",{text:history ? g.versions.length+" 个版本" : names[g.kind]});
          const title = g.files[0]?.title || g.files[0]?.path || g.versions[0]?.target || "本机曾经有这一天的记录";
          const detail = row.createSpan({cls:"mt-care-caption",text:title});
          detail.createEl("small",{text:history ? fmt(g.versions[0].saved,g.versions[0].mtime) :
            g.kind === "conflict" ? g.files.length+" 份日记，选择后逐篇查看" :
            g.files[0]?.issue || (g.versions.length ? "有 " + g.versions.length + " 个版本可核对" : "请确认文件是否已下载")});
          setIcon(row.createSpan({attr:{"aria-hidden":"true"}}),"chevron-right");
        }
        end+=30;
        if (end<data.length) {
          const next=button(rows,"再看一些",()=>{ next.remove(); more(); });
        }
      };
      more();
    };
    const problems = button(labels,"需要核对 · "+issues.length,()=>show(false));
    const versions = button(labels,"历史版本 · "+backups.length+" 天",()=>show(true));
    show(this.viewingHistory);
    this.area.createEl("p",{cls:"mt-care-note",text:remembered
      ? "只在这台设备记住出现过日记的日期。没有写日记的日子不会被算作缺失。"
      : "本机无法保存日期，跨次检查可能无法识别缺失的日记。"});
    if (skipped) this.area.createEl("p",{cls:"mt-care-warning",text:skipped+" 个备份无法核对，请在历史版本目录中查看。"});
  }
  private page(label: string, back: ()=>void) {
    this.token++;
    this.area.empty();
    this.area.createEl("h3",{text:label});
    const go = button(this.area,this.options.choose ? "取消选择" : "返回",()=>{
      if (this.busy) return;
      if (this.options.choose) this.close(); else back();
    });
    go.addClass("mt-care-back");
    go.focus({preventScroll:true});
    this.contentEl.scrollTop=0;
  }
  private detail(group: JournalGroup) {
    this.page((group.day || "日期待核对")+" · "+names[group.kind],()=>{
      this.options.day = undefined;
      this.options.versionPath = undefined;
      this.list();
    });
    const id=this.token;
    if (group.kind === "conflict") this.area.createEl("p",{cls:"mt-care-note",text:"找到同一天的多份文件。请核对路径和内容，心迹不会合并或删除文件。"});
    if (!group.files.length) {
      this.area.createEl("p",{text:group.kind==="missing" ? "这台设备曾经读到这一天的日记。请先确认 iCloud 已完成下载，或检查文件是否移到了其他位置。" : "这里只找到了历史备份。请确认原文件是否已经改名或移走。"});
      if (group.kind==="missing") button(this.area,"已确认删除，不再提示这一天",()=>{
        if (!this.active(id)) return;
        if (rememberDays(this.app,[group.day],true)) {
          this.options.day=undefined;
          this.host.refreshJournalViews();
          void this.scan();
        }
        else this.status.setText("本机日期记录暂时无法更新。");
      });
    }
    const files = this.area.createDiv({cls:"mt-care-files"});
    for (const row of group.files) this.fileRow(files,row,id);
    if (this.options.choose) return;
    if (group.versions.length) {
      this.area.createEl("h4",{text:"历史版本 · "+group.versions.length});
      for (const ref of group.versions) {
        const line = this.area.createDiv({cls:"mt-care-version"});
        const text = line.createDiv({text:fmt(ref.saved,ref.mtime)});
        text.createEl("small",{text:ref.target});
        button(line,"对照",()=>void this.compare(group,ref));
      }
    } else if (problem(group)) this.area.createEl("p",{cls:"mt-care-note",text:"没有找到这一天的心迹备份，可以再检查 Obsidian 文件恢复或同步记录。"});
  }
  private fileRow(parent: HTMLElement,row: CheckedFile,id:number) {
    const part=parent.createEl("section");
    part.createEl("strong",{text:row.title || row.file.name});
    part.createEl("small",{text:row.path});
    part.createEl("small",{text:fmt("",row.mtime)});
    if (row.issue) part.createEl("p",{cls:"mt-care-warning",text:row.issue});
    const body=part.createEl("p",{text:row.excerpt});
    const links=part.createDiv({cls:"mt-care-actions"});
    const check = () => {
      if (!this.active(id) || this.app.vault.getAbstractFileByPath(row.path)!==row.file || row.file.stat.mtime!==row.mtime) {
        this.status.setText("文件有变化，请重新检查。");
        return false;
      }
      return true;
    };
    if (row.readable) {
      if (this.options.choose) button(links,"补到这篇",()=>{
        if (!check()) return;
        this.options.choose(row.file);
        this.close();
      },true);
      else button(links,"打开这篇",()=>{
        if (!check()) return;
        this.close();
        void this.host.openSavedJournalFile(row.path);
      });
      if (row.excerpt.length >= 130) {
        const read=button(links,"展开正文",async()=>{
          if (!check()) return;
          try {
            const raw=await this.app.vault.read(row.file);
            if (!check()) return;
            body.setText(parseSavedJournal(raw,parseFrontmatter(raw)).sessions[0].diary);
            read.remove();
          } catch { if (this.active(id)) this.status.setText("无法展开，请重新检查。"); }
        });
      }
    }
    if (!this.options.choose) button(links,"查看 Markdown",()=>{
      if (!check()) return;
      this.close();
      void this.host.openProtectedMarkdownSource(this.app.workspace.getLeaf(true),row.file);
    });
  }
  private async compare(group: JournalGroup,ref: VersionRef) {
    this.page("对照历史版本",()=>this.detail(group));
    const id=this.token;
    this.area.createEl("small",{text:ref.target + " · " + fmt(ref.saved,ref.mtime)});
    const notice=this.area.createEl("p",{text:"正在读取两份内容…",attr:{role:"status"}});
    try {
      const preview=await previewRestore(this.host,ref,group.day,()=>this.check(id));
      this.check(id);
      comparison(this.area,preview.current,preview.version.content);
      if (group.kind==="conflict") { notice.setText("同一天还有其他文件，请先核对。这里仅供对照。"); return; }
      if (!preview.file && group.files.length) {
        notice.setText("这一天已有其他路径的日记，可能改过文件名。请先核对文件位置。");
        return;
      }
      if (preview.current===preview.version.content) { notice.setText("当前文件与备份完全相同。"); return; }
      const missing=preview.current===null;
      notice.setText(missing ? "将按原路径新建日记，已有文件不会被覆盖。" : "恢复整份日记前，当前内容也会保存为历史版本。");
      const actions=this.area.createDiv({cls:"mt-care-actions"});
      const cancel=button(actions,"返回核对",()=>this.detail(group));
      let confirm=false;
      const commit=button(actions,missing ? "找回这篇日记" : "恢复这个版本",async()=>{
        if (!this.active(id) || this.busy) return;
        if (!confirm) {
          confirm=true;
          commit.setText(missing ? "确认找回" : "确认恢复整篇");
          return;
        }
        this.busy=true;
        commit.disabled=cancel.disabled=this.refresh.disabled=true;
        try {
          const file=await restoreCheckedJournal(this.host,preview,()=>this.check(id));
          invalidateParsedJournal(file.path);
          this.host.historyIndex.invalidate(file.path);
          clearMetricsIndex(this.app);
          this.host.reportCoordinator.clearSourceCaches();
          this.host.emitMetricsChanged([file.path]);
          if (!this.active(id)) return;
          rememberDays(this.app,[preview.version.day]);
          this.close();
          new Notice("已恢复 "+preview.version.day+" 的日记");
          await this.host.openSavedJournalFile(file.path);
        } catch(e) {
          if (this.active(id)) { notice.setText(message(e)); cancel.disabled=false; }
        } finally { this.busy=false; this.refresh.disabled=false; }
      },true);
    } catch(e) {
      if (!this.active(id)) return;
      notice.setText(message(e));
      this.area.createEl("small",{text:"备份文件 · " + ref.path});
      const open = button(this.area,"查看备份 Markdown",async()=>{
        if (!this.active(id) || this.app.vault.getAbstractFileByPath(ref.path)!==ref.file) return;
        try {
          const raw = await this.app.vault.read(ref.file);
          this.check(id);
          this.area.createEl("pre",{cls:"mt-care-source",text:raw});
          open.remove();
        } catch { if (this.active(id)) notice.setText("备份暂时无法读取，请先确认文件已下载。"); }
      });
    }
  }
}
