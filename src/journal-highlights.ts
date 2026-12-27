import { readingProblem, readingStatus } from "./page-feedback";
import { emptyLink, emptyReading, firstJournal } from "./empty-reading";
import { setIcon } from "obsidian";
import { type Highlight, readingHighlights } from "./journal-reading";
import { filteredHighlights, highlightDays, normalized, type HighlightDay, type HighlightFilter, type HighlightSnapshot } from "./highlight-search";
import { showMindTraceNotice } from "./runtime-preamble";

export { filteredHighlights, highlightDays };
const emptyFilter = (): HighlightFilter => ({ month: "", person: "", theme: "", text: "" });
const pageSize = 24;
type Match = ReturnType<typeof filteredHighlights>[number];
type Open = (day: HighlightDay, line: Highlight, pending?: boolean) => void;

// A reader can be hidden behind another Obsidian tab without firing blur.
const focusCleanup = new WeakMap<HTMLElement, () => void>();
export function clearReadingHighlightFocus(reader: HTMLElement) {
  focusCleanup.get(reader)?.();
}

// A selected sentence can cross event marks and paragraph nodes. Verify the
// current anchor and every fragment before focusing, even after external edits.
export function focusReadingHighlight(reader: HTMLElement, focus: Highlight) {
  clearReadingHighlightFocus(reader);
  const [anchor] = readingHighlights([focus], reader.textContent);
  if (!anchor) return false;
  const parts = Array.from(reader.querySelectorAll<HTMLElement>(".mt-kept-line"))
    .filter(node => node.dataset.highlightStart === String(anchor.start));
  if (!parts.length || parts.map(node => node.textContent).join("") !== anchor.text) return false;
  const first = parts[0];
  first.tabIndex = -1;
  first.focus({ preventScroll: true });
  for (const part of parts) part.addClass("mt-kept-target");
  const release = () => {
    for (const part of parts) part.removeClass("mt-kept-target");
    first.removeAttribute("tabindex");
    first.removeEventListener("blur", release);
    focusCleanup.delete(reader);
  };
  focusCleanup.set(reader, release);
  first.addEventListener("blur", release, { once: true });
  first.scrollIntoView({
    behavior: reader.ownerDocument.defaultView.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    block: "center"
  });
  return true;
}

function action(host: HTMLElement, label: string, run: () => void, cls = "") {
  const button = host.createEl("button", { cls: "mt-rev-link " + cls, text: label, attr: { type: "button" } });
  button.addEventListener("click", run);
  return button;
}

function markedText(host: HTMLElement, source: string, term: string) {
  const text = normalized(source);
  if (!term || !text.includes(term)) {
    host.setText(source);
    return;
  }
  // Full-width and compatibility forms may expand when normalized. Always
  // render and copy the original string, including punctuation and emoji.
  const indices: number[] = [];
  let offset = 0;
  for (const ch of source) {
    for (let i = 0; i < normalized(ch).length; i++) indices.push(offset);
    offset += ch.length;
  }
  indices.push(offset);
  if (indices.length !== text.length + 1) {
    host.setText(source);
    return;
  }
  let cursor = 0;
  for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + term.length)) {
    const from = indices[at];
    let next = at + term.length;
    while (next < text.length && indices[next] === indices[next - 1]) next++;
    const to = indices[next];
    if (from < cursor) continue;
    if (from > cursor) host.createSpan({ text: source.slice(cursor, from) });
    host.createEl("mark", { text: source.slice(from, to) });
    cursor = to;
  }
  if (cursor < source.length) host.createSpan({ text: source.slice(cursor) });
}

function quoteButton(host: HTMLElement, day: HighlightDay, line: Highlight, term: string, open: Open, alive: () => boolean, pending = false) {
  const row = host.createDiv({ cls: "mt-highlight-row" });
  const quote = action(row, "", () => open(day, line, pending), pending ? "mt-pending-quote" : "mt-highlight-quote");
  quote.setAttribute("aria-description", pending ? "回到日记重新定位" : "回到日记原文");
  markedText(quote.createSpan({ cls: "mt-highlight-text" }), line.text, term);
  const icon = quote.createSpan({ cls: "mt-highlight-open", attr: { "aria-hidden": "true" } });
  if (pending) icon.setText("重新定位");
  else setIcon(icon, "arrow-up-right");
  const copy = action(row, "", () => {
    if (!alive()) return;
    const clipboard = host.ownerDocument.defaultView.navigator.clipboard;
    if (!clipboard) { showMindTraceNotice("当前窗口无法使用剪贴板"); return; }
    void clipboard.writeText(line.text).then(() => {
      if (alive()) showMindTraceNotice("已复制划线", 1700);
    }).catch(() => showMindTraceNotice("无法复制这条划线"));
  }, "mt-highlight-copy");
  copy.setAttribute("aria-label", "复制这条划线");
  setIcon(copy, "copy");
  return quote;
}

function daySection(list: HTMLElement, day: Match, term: string) {
  const section = list.createEl("section", { cls: "mt-highlight-day" });
  const { date, journalTitle } = day.entry;
  section.createEl("time", { text: date.replace(/-/g, "."), attr: { datetime: date } });
  const body = section.createDiv({ cls: "mt-highlight-body" });
  const heading = body.createEl("h2");
  markedText(heading.createSpan(), journalTitle || "这一天", term);
  if (day.title || day.date) heading.createEl("small", { text: day.date ? "日期命中" : "标题命中" });
  return body;
}

function dateLabel(month: string) {
  const [year, number] = month.split("-");
  return year + " 年 " + Number(number) + " 月";
}

export class JournalHighlights {
  private filter = emptyFilter();
  private limit = pageSize;
  private showPending = false;
  private filtersOpen = false;

  async mount(view, panel: HTMLElement) {
    const article = panel.createEl("article", { cls: "mt-rev-article mt-highlights" });
    const alive = () => article.isConnected && view.plugin.isPrivacyUnlocked() && view.mode === "reports" && view.reportTab === "highlights";
    readingStatus(article, "正在查找划线…");
    try {
      const snapshot: HighlightSnapshot = view.historySnapshot ?? await view.plugin.historyIndex.load();
      if (!alive()) return;
      view.historySnapshot = snapshot;
      const days = highlightDays(snapshot, view.plugin.longMemory);
      article.empty();
      const cover = article.createEl("header", { cls: "mt-rev-cover" });
      const heading = days.length ? cover.createDiv({ cls: "mt-highlight-heading" }) : null;
      if (heading) heading.createEl("h1", { text: "我的划线" });
      else {
        this.filter = emptyFilter();
        this.limit = pageSize;
        this.showPending = false;
        this.filtersOpen = false;
        const latest = snapshot.entries.reduce((a, b) => !a || a.date < b.date ? b : a, null);
        const title = "想留下哪句话？";
        if (!latest) {
          firstJournal(view, cover, snapshot, title, "写过日记后，可以在正文里划下喜欢的句子，留在这里重读。");
          return;
        }
        const links = emptyReading(view, cover, title, "在日记正文里选中一句话，右键选择「划线收藏」，就能在这里重读。");
        emptyLink(links, { text: "打开最近一篇日记", icon: "book-open", run: () => {
          if (alive()) void view.openJournalFile(latest.filePath, latest.sessionIndex);
        } });
      }
      if (snapshot.ignoredFiles) cover.createDiv({ cls: "mt-rev-byline", text: "有 " + snapshot.ignoredFiles + " 篇日记暂时无法读取。" });
      if (!heading) return;
      this.render(heading, cover, article, days, alive, (day, line, pending) => {
        if (!alive()) return;
        const focus = pending
          ? { kind: "pending-highlight", index: day.entry.pendingLines.indexOf(line), start: line.start, text: line.text }
          : { kind: "highlight", start: line.start, text: line.text };
        void view.openJournalFile(day.entry.filePath, day.entry.sessionIndex, focus);
      });
    } catch (error) {
      if (!alive()) return;
      article.empty();
      readingProblem(article, { title: "暂时无法读取划线", error, retry: () => {
        if (!alive()) return;
        panel.empty();
        return this.mount(view, panel);
      } });
    }
  }

  private render(heading: HTMLElement, cover: HTMLElement, article: HTMLElement, days: HighlightDay[], alive: () => boolean, open: Open) {
    const pendingToggle = action(heading, "", () => {
      this.showPending = pendingList.hidden;
      togglePending(this.showPending);
    }, "mt-pending-toggle");
    const pendingList = cover.createDiv({ cls: "mt-highlight-pending" });
    function togglePending(expanded: boolean) {
      pendingList.hidden = !expanded;
      pendingToggle.setAttribute("aria-expanded", String(expanded));
    }
    const controls = cover.createDiv({ cls: "mt-rev-controls mt-highlight-filters" });
    const search = controls.createEl("input", { attr: { type: "search", placeholder: "搜索划线、标题或日期", "aria-label": "搜索划线、标题或日期" } });
    const fold = action(controls, "", () => {
      this.filtersOpen = !this.filtersOpen;
      refreshFold();
    }, "mt-highlight-fold");
    const refreshFold = () => {
      fold.setText(this.filtersOpen ? "收起筛选" : "筛选");
      fold.setAttribute("aria-expanded", String(this.filtersOpen));
      setIcon(fold.createSpan({ attr: { "aria-hidden": "true" } }), this.filtersOpen ? "chevron-up" : "chevron-down");
    };
    refreshFold();
    const options = controls.createDiv({ cls: "mt-highlight-options" });
    const fields = new Map<keyof HighlightFilter, HTMLInputElement | HTMLSelectElement>([["text", search]]);
    const expanded = new Set<string>();
    search.value = this.filter.text;
    const update = () => {
      this.limit = pageSize;
      expanded.clear();
      for (const [key, input] of fields) this.filter[key] = input.value;
      show();
    };
    search.addEventListener("input", update);
    const select = (key: keyof HighlightFilter, label: string, values: string[]) => {
      const choices = [...new Set(values.filter(Boolean))];
      if (!choices.includes(this.filter[key])) this.filter[key] = "";
      if (!choices.length) return;
      const wrap = options.createDiv({ cls: "mt-highlight-field" });
      const field = wrap.createEl("select", { attr: { "aria-label": "按日记" + label + "筛选" } });
      field.createEl("option", { text: "全部" + label, attr: { value: "" } });
      if (key !== "month") choices.sort((a, b) => a.localeCompare(b, "zh-CN"));
      for (const value of choices) field.createEl("option", { text: key === "month" ? dateLabel(value) : value, attr: { value } });
      field.value = this.filter[key];
      fields.set(key, field);
      field.addEventListener("change", update);
      setIcon(wrap.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-down");
    };
    select("month", "月份", days.map(day => day.entry.date.slice(0, 7)));
    select("person", "人物", days.flatMap(day => day.people));
    select("theme", "主题", days.flatMap(day => day.entry.themes));
    const applied = cover.createDiv({ cls: "mt-highlight-applied" });
    const meta = cover.createDiv({ cls: "mt-rev-byline" });
    const count = meta.createSpan({ attr: { role: "status" } });
    const reset = action(meta, "清除筛选", () => {
      for (const field of fields.values()) field.value = "";
      update();
      search.focus();
    });
    const list = article.createDiv({ cls: "mt-highlight-list" });
    const targets: HTMLElement[] = [];
    const more = action(article, "查看更多划线", () => {
      const previous = targets.length;
      this.limit += pageSize;
      show();
      targets[previous]?.focus();
    });
    const show = () => {
      const matches = filteredHighlights(days, this.filter);
      const filter = this.filter;
      const term = normalized(filter.text).trim();
      const labels = [filter.month && dateLabel(filter.month), filter.person && "人物「" + filter.person + "」", filter.theme && "主题「" + filter.theme + "」"].filter(Boolean);
      applied.hidden = !labels.length;
      applied.setText(labels.length ? "来源日记　" + labels.join(" · ") : "");
      reset.hidden = !Object.values(filter).some(Boolean);
      const pending = matches.reduce((sum, day) => sum + day.pending.length, 0);
      const found = matches.filter(day => day.lines.length);
      const total = found.reduce((sum, day) => sum + day.lines.length, 0);
      const related = found.reduce((sum, day) => sum + day.related.length, 0);
      pendingToggle.hidden = !pending;
      pendingToggle.setText(pending + " 条待定位");
      pendingList.empty();
      togglePending(!!pending && (this.showPending || !total));
      if (pending) {
        pendingList.createEl("p", { text: "原文已变化，或有多处相似的句子。已保留原句，可以回到那一天重新定位或移除。" });
        for (const day of matches) {
          if (!day.pending.length) continue;
          const body = daySection(pendingList, day, term);
          for (const line of day.pending) quoteButton(body, day, line, term, open, alive, true);
        }
      } else if (!days.some(day => day.pending.length)) this.showPending = false;

      list.empty();
      targets.length = 0;
      more.hidden = true;
      for (const day of found) {
        const remaining = this.limit - targets.length;
        // Prefer complete days. A very heavily annotated day still paginates.
        if (!remaining || (day.direct.length <= pageSize && day.direct.length > remaining)) {
          more.hidden = false;
          break;
        }
        const body = daySection(list, day, term);
        for (const line of day.direct.slice(0, remaining)) targets.push(quoteButton(body, day, line, term, open, alive));
        if (day.direct.length > remaining) {
          more.hidden = false;
          break;
        }
        if (day.related.length) {
          const key = day.entry.filePath;
          const details = body.createEl("details", { cls: "mt-highlight-related" });
          const label = day.direct.length ? "同篇另有 " : "这篇日记有 ";
          const summary = details.createEl("summary", { text: label + day.related.length + " 条划线" });
          if (!day.direct.length) targets.push(summary);
          let populated = false;
          const populate = () => {
            if (populated || !alive()) return;
            for (const line of day.related) quoteButton(details, day, line, term, open, alive);
            populated = true;
          };
          details.open = expanded.has(key);
          if (details.open) populate();
          details.addEventListener("toggle", () => {
            if (!details.isConnected) return;
            if (details.open) {
              expanded.add(key);
              populate();
            }
            else expanded.delete(key);
          });
        }
      }
      let status = total + " 条划线，来自 " + found.length + " 篇日记";
      if (!total) status = pending ? "只有待定位的划线" : "没有符合条件的划线";
      else if (related) status = total > related
        ? "原句命中 " + (total - related) + " 条 · 同篇另有 " + related + " 条"
        : "标题命中 " + found.length + " 篇 · " + total + " 条划线";
      else if (!more.hidden) status += " · 已显示 " + targets.length + " 条";
      count.setText(status);
    };
    show();
  }
}
