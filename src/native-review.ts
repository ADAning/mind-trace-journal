import { readingProblem, readingStatus } from "./page-feedback";
import { firstJournal } from "./empty-reading";
import { mountYearReading } from "./year-life-ui";
import { renderYearTopics, type ReviewDay as Day } from "./review-year";
import { renderMonthComparison, scoreComparison } from "./review-comparison";
import { mountPeriodActions, reviewTarget } from "./review-actions";
import { mountReviewPicker } from "./review-calendar";
import { mountPeriodConnection } from "./connection-reading-ui";
import { journalSentences } from "./connection-language";
import { renderReportMaintenance } from "./report-maintenance";
import { pairedTopic, recurringTopics, topicPassage } from "./topic-passage";
import { setIcon } from "obsidian";
import { comparisonPeriod, localDateString, parseLocalDate } from "./date-utils";
import { findMindTraceScroller } from "./providers";
import { parseFrontmatter } from "./saved-journal";
import { parseSavedReport } from "./saved-weekly-report-view";

import { journalGroups, recentBlockEnd, relatedDate, reviewArchive, reviewCursor, reviewPeriod, selectedIssue, shift, short, type ReviewIssue, type ReviewPeriod, type Scope } from "./review-periods";
export { reviewPeriod, selectedIssue, type ReviewIssue, type ReviewPeriod } from "./review-periods";

const openings: Record<Scope, [string, string]> = {
  recent: ["这几天，过得怎么样？", "从今天写起，最近七天的日记会按日期放在这里。"],
  weekly: ["这一周，想记住什么？", "写下几天的经历，再回来翻翻这一周反复提到的事。"],
  monthly: ["一个月里的点滴", "写过日记后，可以在这里回看这个月，也能和上个月对照。"],
  yearly: ["慢慢写成这一年", "从一篇日记开始，日后可以按月份重读这一年。"]
};
const units = { recent: "七天", weekly: "周", monthly: "月", yearly: "年" };
const scores = { mood: "心情", energy: "精力", stress: "压力" };
const weekDay = (date: string) => "日一二三四五六"[parseLocalDate(date).getDay()];
const snippet = (value: string, length: number) => {
  const clean = (value || "").replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  return clean.length > length ? clean.slice(0, length).trimEnd() + "…" : clean;
};
const dayTitle = (day: Day) => day.journalTitle || short(day.date) + "的日记";

function link(parent: HTMLElement, text: string, run: () => void, icon = "", iconOnly = false) {
  const el = parent.createEl("button", { cls: "mt-rev-link", attr: { type: "button", "aria-label": text } });
  if (!iconOnly) el.createSpan({ text });
  else el.title = text;
  if (icon) setIcon(el.createSpan({ attr: { "aria-hidden": "true" } }), icon);
  el.addEventListener("click", run);
  return el;
}

/** A local reading lens. Period changes never write a report or ask the provider to generate one. */
export class NativeReview {
  private cursors: Partial<Record<Scope, string>> = {};
  private metric: keyof typeof scores = "mood";
  private byQuarter = false;
  private chronological: Partial<Record<Scope, boolean>> = {};
  private shelfOpen = false;
  private shelfScope?: Scope;
  private focus = "";
  refreshActivity: (() => void) | null = null;
  private releaseClock: (() => void) | null = null;

  unmount() {
    this.releaseClock?.();
    this.releaseClock = null;
    this.refreshActivity = null;
  }

  resetRecent() {
    delete this.cursors.recent;
    this.shelfOpen = false;
    this.focus = "";
  }

  current(scope: Scope) { return reviewPeriod(scope, this.cursors[scope]); }

  private jump(view, scope: Scope, date: string, focus = "period") {
    this.cursors[scope] = reviewCursor(scope, date, localDateString(new Date()));
    view.reportTab = scope;
    this.shelfOpen = false;
    this.focus = focus;
    view.render();
  }

  mount(view, bar: HTMLElement, panel: HTMLElement, files: ReviewIssue[]) {
    const period = this.current(view.reportTab);
    if (period.scope !== this.shelfScope) this.shelfOpen = false;
    this.shelfScope = period.scope;
    const shelf = panel.createEl("section", { cls: "mt-rev-archive", attr: { "aria-label": "往期回顾" } });
    const maintenance = panel.createDiv({ cls: "mt-maintenance-host" });
    maintenance.hidden = true;
    const controls = bar.createDiv({ cls: "mt-review-switches" });
    let days: Day[] | null = null;
    let updatePicker: (() => void) | null = null;
    const populate = () => {
      if (!days || !this.shelfOpen || shelf.childElementCount) return;
      if (period.scope === "weekly" || period.scope === "monthly") {
        shelf.addClass("has-period-picker");
        updatePicker = mountReviewPicker(view, shelf, days, files, period, date => this.jump(view, period.scope, date));
      } else this.archive(view, shelf, days, period);
    };
    const show = (which: "archive" | "maintenance" | "none") => {
      this.shelfOpen = which === "archive";
      shelf.hidden = !this.shelfOpen;
      toggle.setAttribute("aria-expanded", String(this.shelfOpen));
      maintenance.hidden = which !== "maintenance";
      more.setAttribute("aria-expanded", String(!maintenance.hidden));
      if (!maintenance.hidden && !maintenance.childElementCount) renderReportMaintenance(maintenance, view);
      if (this.shelfOpen) {
        if (shelf.childElementCount) updatePicker?.();
        else populate();
      }
    };
    const toggle = link(controls, period.scope === "yearly" ? "年份" : "往期", () => show(this.shelfOpen ? "none" : "archive"), "archive");
    toggle.addClass("mt-rev-toggle");
    const more = link(controls, "更多回顾工具", () => show(maintenance.hidden ? "maintenance" : "none"), "ellipsis", true);
    more.title = "回顾同步、重新生成与历史版本";
    show(this.shelfOpen ? "archive" : "none");
    for (const area of [shelf, maintenance, controls]) area.addEventListener("keydown", event => {
      if (event.key !== "Escape" || (shelf.hidden && maintenance.hidden)) return;
      event.preventDefault();
      const target = shelf.hidden ? more : toggle;
      show("none");
      target.focus();
    });
    const article = panel.createEl("article", { cls: "mt-rev-article" });
    let updateActions: (() => Promise<void>) | null = null;
    this.refreshActivity = () => { void updateActions?.(); updatePicker?.(); };
    const alive = () => article.isConnected && view.plugin.isPrivacyUnlocked() && view.mode === "reports";
    const win = panel.ownerDocument.defaultView;
    if (win) {
      const today = localDateString(new Date());
      const midnight = new Date();
      midnight.setHours(24, 0, 1, 0);
      const rollover = () => {
        if (alive() && !panel.ownerDocument.hidden && localDateString(new Date()) !== today) view.render(true);
      };
      const timer = win.setTimeout(rollover, Math.max(1000, midnight.getTime() - Date.now()));
      panel.ownerDocument.addEventListener("visibilitychange", rollover);
      this.releaseClock = () => {
        win.clearTimeout(timer);
        panel.ownerDocument.removeEventListener("visibilitychange", rollover);
      };
    }
    const load = async () => {
      article.empty();
      readingStatus(article, "正在整理这段时间的记录…");
      try {
        const reportScope = period.scope === "weekly" || period.scope === "monthly";
        const [snapshot, state] = await Promise.all([
          view.historySnapshot ?? view.plugin.historyIndex.load(),
          reportScope ? view.plugin[period.scope === "weekly" ? "weeklyReportStatus" : "monthlyReportStatus"](reviewTarget(period)).catch(() => null) : null
        ]);
        if (!alive()) return;
        view.historySnapshot = snapshot;
        const today = localDateString(new Date());
        const entries: Day[] = snapshot.entries.filter((e: Day) => e.date <= today && parseLocalDate(e.date)).slice().reverse();
        const issue = selectedIssue(files, period, state);
        let report = null;
        if (issue) {
          try {
            const version = issue.file.stat.mtime;
            const text = await view.app.vault.cachedRead(issue.file);
            if (!alive()) return;
            if (issue.file.stat.mtime === version) {
              const parsed = parseSavedReport(text, parseFrontmatter(text, "心迹报告"));
              if (parsed.periodStart === period.start && parsed.reportType === period.scope) report = parsed;
            }
          } catch { /* Leave the original accessible, even if parsing failed. */ }
        }
        if (!alive()) return;
        shelf.empty();
        days = entries;
        populate();
        article.empty();
        this.read(view, article, period, entries, report, issue, files.length > 0);
        if (reportScope) {
          updateActions = mountPeriodActions(view, article.querySelector<HTMLElement>(".mt-rev-cover"), period, issue, state);
        }
        if (this.focus) {
          findMindTraceScroller(view.contentEl).scrollTop = 0;
          const target = article.querySelector<HTMLElement>(`[data-period-focus="${this.focus}"]:not(:disabled)`) ??
            article.querySelector<HTMLElement>('[data-period-focus="period"]');
          this.focus = "";
          target?.focus({ preventScroll: true });
        }
      } catch (error) {
        if (!alive()) return;
        article.empty();
        readingProblem(article, { title: "暂时无法读取这段时间的日记", error,
          retry: () => { if (alive()) return load(); }
        });
      }
    };
    void load();
  }

  private archive(view, host: HTMLElement, entries: Day[], current: ReviewPeriod) {
    const year = current.scope === "yearly";
    host.addClass("has-review-periods");
    const label = year ? "选择年份" : "每七天回看";
    const section = host.createEl("section", { cls: "mt-review-periods", attr: { "aria-label": label } });
    section.createEl("strong", { text: label });
    const list = section.createDiv({ cls: year ? "is-years" : "is-recent" });
    for (const row of reviewArchive(entries.map(day => day.date), current)) {
      const selected = row.period.start === current.start;
      const title = row.period.label;
      const button = link(list, title, () => this.jump(view, current.scope, row.date));
      const count = row.days ? row.days + " 天" : "暂无记录";
      button.createEl("small", { text: count });
      button.setAttribute("aria-label", title + "，" + count);
      button.setAttribute("aria-pressed", String(selected));
    }
  }

  private read(view, article: HTMLElement, p: ReviewPeriod, entries: Day[], report, issue: ReviewIssue, hasReports: boolean) {
    const rows = entries.filter(e => e.date >= p.start && e.date <= p.through);
    const today = localDateString(new Date());
    article.dataset.scope = p.scope;
    const cover = article.createEl("header", { cls: "mt-rev-cover" });
    if (!view.historySnapshot.entries.length && !hasReports && !issue) {
      firstJournal(view, cover, view.historySnapshot, ...openings[p.scope]);
      return;
    }
    const nav = cover.createDiv({ cls: "mt-rev-nav" });
    const turn = (forward: boolean) => {
      const date = p.scope === "recent" ? shift(p.end, forward ? 7 : -7) : forward ? shift(p.end, 1) : shift(p.start, -1);
      const dir = forward ? "next" : "previous";
      const button = link(nav, (forward ? "后" : "前") + (p.scope === "recent" ? "" : "一") + units[p.scope], () => this.jump(view, p.scope, date > today ? today : date, dir), forward ? "chevron-right" : "chevron-left", true);
      button.dataset.periodFocus = dir;
      button.disabled = forward ? p.through >= today : p.start <= "1970-01-01";
    };
    turn(false);
    nav.createSpan({ text: p.label, attr: { tabindex: "-1", "data-period-focus": "period" } });
    turn(true);
    if (p.through !== today) link(nav, p.scope === "recent" ? "回到最近七天" : p.scope === "yearly" ? "回到今年" : "回到本" + units[p.scope], () => this.jump(view, p.scope, today));
    else if (p.scope === "monthly" || p.scope === "yearly") nav.createEl("small", { text: "截至 " + short(p.through) });
    const first = rows[0];
    const annual = p.scope === "yearly";
    const firstTopic = report || annual ? null : p.scope === "weekly" ? recurringTopics(rows, true)[0] : pairedTopic(rows);
    const pairByDate = (p.scope === "recent" || p.scope === "monthly") && rows.length > 1 && !report;
    const title = report?.headline || (report ? Number(p.start.slice(5, 7)) + " 月的回顾" :
      !first ? "这段时间没有留下日记" : annual ? "这一年，写下了 " + rows.length + " 篇日记" :
      firstTopic ? `${firstTopic[1].size} 天写到「${firstTopic[0]}」` : pairByDate ? (p.scope === "recent" ? "这七天的日记" : Number(p.start.slice(5, 7)) + " 月的日记") : dayTitle(first));
    cover.createEl("h1", { text: title });
    const lead = firstTopic ? rows.find(day => day.themes.includes(firstTopic[0])) : first;
    // If a subject recurs, put the actual first and last passages together.
    // The full journal and its date remain reachable from each excerpt.
    const related = firstTopic ? rows.filter(day => day.themes.includes(firstTopic[0])) : pairByDate ? rows : [];
    const ends = related.length > 1 ? [related.at(-1), related[0]] : [];
    const intro = report?.summary || (!ends.length && lead && !annual ? snippet(lead.diary, 92) : "");
    if (ends.length) {
      const passages = new Set<string>();
      const pair = cover.createDiv({ cls: "mt-rev-pair", attr: { "aria-label": "这段时间最早和最近写到的两天" } });
      for (const day of ends) {
        const entry = pair.createEl("button", { attr: { type: "button", "aria-label": "阅读 " + day.date + " 的日记" } });
        const prefix = p.start.slice(0, 4) === p.through.slice(0, 4) ? "" : day.date.slice(0, 4) + " 年 ";
        const date = entry.createEl("time", { text: prefix + short(day.date) + "  周" + weekDay(day.date), attr: { datetime: day.date } });
        setIcon(date.createSpan(), "arrow-up-right");
        const passage = topicPassage(day, firstTopic?.[0] ?? "");
        const duplicate = passages.has(passage.text);
        if (firstTopic && !passage.matched && passage.text && !duplicate) date.createSpan({ text: "日记节选" });
        entry.createSpan({ text: duplicate || !passage.text ? dayTitle(day) : passage.text });
        passages.add(passage.text);
        entry.addEventListener("click", () => void view.openJournalFile(day.filePath));
      }
    }
    if (intro) cover.createEl("p", { text: intro });
    const meta = cover.createDiv({ cls: "mt-rev-byline" });

    if (issue && !report) meta.createSpan({ text: "暂时无法读取摘要" });
    if (!issue && lead && !annual && !ends.length) {
      link(meta, short(lead.date) + "的日记", () => void view.openJournalFile(lead.filePath), "book-open");
    }
    if (!rows.length && !report) {
      const earlier = entries.find(e => e.date < p.start), later = entries.filter(e => e.date > p.end).at(-1);
      const jumpTo = (day: Day) => {
        const date = p.scope === "recent" ? recentBlockEnd(day.date, p.end, today) : day.date;
        const label = reviewPeriod(p.scope, date).label;
        link(meta, "查看 " + label, () => this.jump(view, p.scope, date), day.date < p.start ? "arrow-up-left" : "arrow-up-right");
      };
      if (earlier) jumpTo(earlier);
      if (later) jumpTo(later);
      if (!earlier && !later && !issue) link(meta, "记录今天", () => void view.startWizard(localDateString(new Date())), "pencil");
      return;
    }
    if (!meta.childElementCount) meta.remove();
    const spread = article.createDiv({ cls: "mt-rev-spread" });
    const main = spread.createDiv({ cls: "mt-rev-main" });
    const chapters = report?.chapters || report?.arc || [];
    for (const chapter of chapters) {
      const section = main.createEl("section", { cls: "mt-rev-chapter" });
      section.createEl("h2", { text: chapter.title || chapter.label });
      section.createEl("p", { text: chapter.synopsis || chapter.observation });
      const dates = new Set<string>(chapter.evidenceDates || chapter.eventSequence?.map(event => event.date));
      const refs = section.createDiv({ cls: "mt-rev-byline" });
      for (const date of dates) {
        const source = rows.find(row => row.date === date);
        if (source) link(refs, short(date), () => void view.openJournalFile(source.filePath));
      }
    }
    if (annual) void mountYearReading(view, main, rows, p, this.byQuarter, next => { this.byQuarter = next; });
    let excerpts: ReturnType<typeof mountPeriodConnection>;
    if (rows.length && (p.scope === "monthly" || p.scope === "weekly")) {
      const slot = main.createDiv({ cls: "mt-thread-slot" });
      const visible = Array.from(cover.querySelectorAll(".mt-rev-pair button > span, p"), el => el.textContent);
      excerpts = mountPeriodConnection(view, slot, p.start, p.through, { monthly: p.scope === "monthly", report, visible });
      if (!report) void excerpts.then(items => {
        if (!cover.isConnected || !items?.length) return;
        // Keep the cover's date links. A passage that now has a dated place
        // of its own need not be read twice before reaching the diary list.
        for (const element of cover.querySelectorAll<HTMLElement>(".mt-rev-pair button > span, p")) {
          const date = element.parentElement.querySelector("time")?.dateTime || lead?.date;
          const day = rows.find(day => day.date === date);
          if (!day) continue;
          const shared = items.filter(item => item.date === date && item.text.length >= 5)
            .map(item => item.text.replace(/\s+/gu, " "));
          if (!shared.some(text => element.textContent.includes(text))) continue;
          // Never splice a highlight out of the middle of a sentence.
          const alternative = [...journalSentences(element.textContent)].find(line =>
            line.length >= 5 && !shared.some(text => line.includes(text) || text.includes(line)));
          if (!alternative && element.tagName === "P") element.remove();
          else {
            const title = dayTitle(day);
            const fallback = /月\s*\d+\s*日(?:随记|的日记)$/.test(title)
              ? (day === ends[0] ? "读这一篇" : "读最近一篇") : title;
            element.setText(alternative || fallback);
          }
        }
      });
    }
    if (p.scope === "monthly") {
      renderMonthComparison(main, view.historySnapshot, reviewTarget(p));
      link(main, "查看这个月的主题与事件统计", () => {
        view.statsRange = p.start.slice(0, 7) === today.slice(0, 7) ? "month" : p.start.slice(0, 7);
        view.trajectoryView = "stats";
        view.setMode("trajectory");
      }, "arrow-right");
    }
    if (rows.length && (annual || p.scope === "monthly")) this.groupedLedger(view, spread, rows, p);
    else if (rows.length) {
      const featured = new Set((ends.length ? ends : [lead]).filter(Boolean).map(day => day.filePath));
      this.ledger(view, main, rows, chapters.length > 0, p.scope, featured, excerpts);
    }
    const aside = spread.createEl("aside", { cls: "mt-rev-aside", attr: { "aria-label": "记录与相关片段" } });
    if (rows.length && (annual || rows.some(row => Object.keys(scores).some(key => Number.isFinite(row[key]))))) {
      this.chart(view, aside, rows, p, entries);
    }
    if (annual) renderYearTopics(view, aside, p);
    const links = new Set(rows.flatMap(r => r.themes));
    const previous = entries.filter(row => row.date < p.start && row.themes.some(t => links.has(t))).slice(0, 3);
    if (previous.length) {
      const earlier = aside.createEl("section", { cls: "mt-rev-earlier" });
      earlier.createEl("h2", { text: "再往前翻" });
      for (const day of previous) {
        const button = link(earlier, dayTitle(day), () => void view.openJournalFile(day.filePath));
        button.prepend(button.createEl("time", { text: relatedDate(day.date, p), attr: { datetime: day.date } }));
      }
    }
    const relatedPages = aside.createDiv({ cls: "mt-rev-byline" });
    link(relatedPages, "人生地图", () => { view.trajectoryView = "map"; view.setMode("trajectory"); }, "arrow-right");
    link(relatedPages, "去照见看看", () => view.openSeeing(), "arrow-right");
  }

  private sortControl(heading: HTMLElement, scope: Scope, draw: () => void) {
    const order = () => this.chronological[scope] ? "从早到晚" : "从近到远";
    const sort = link(heading, order(), () => {
      this.chronological[scope] = !this.chronological[scope];
      sort.querySelector("span")?.setText(order());
      sort.setAttribute("aria-label", order());
      draw();
    }, "arrow-up-down");
  }

  private entriesList(view, list: HTMLElement, rows: Day[], scope: Scope, featured?: Set<string>) {
    const days = this.chronological[scope] ? [...rows].reverse() : rows;
    const month = rows[0].date.slice(0, 7) !== rows.at(-1).date.slice(0, 7);
    for (const day of days) {
      const row = list.createEl("button", { cls: "mt-rev-entry", attr: { type: "button", "aria-label": day.date + " · " + dayTitle(day) } });
      const date = row.createEl("time", { attr: { datetime: day.date } });
      date.createEl("strong", { text: day.date.slice(8) });
      date.createEl("small", { text: month ? Number(day.date.slice(5, 7)) + " 月" : "周" + weekDay(day.date) });
      const lines = row.createSpan();
      lines.createEl("strong", { text: dayTitle(day) });
      if (scope !== "recent" || !featured?.has(day.filePath)) lines.createSpan({ text: snippet(day.diary, 88) });
      setIcon(row.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-right");
      row.addEventListener("click", () => void view.openJournalFile(day.filePath));
    }
  }

  private ledger(view, main: HTMLElement, rows: Day[], folded: boolean, scope: Scope = "recent", featured?: Set<string>,
      excerpts?: ReturnType<typeof mountPeriodConnection>) {
    const host = folded ? main.createEl("details", { cls: "mt-rev-originals" }) : main;
    if (folded) host.createEl("summary", { text: "翻阅这段时间的 " + rows.length + " 篇日记" });
    const heading = host.createDiv({ cls: "mt-rev-ledger" });
    if (!folded) {
      const title = heading.createEl("h2", { text: "写下来的日子" });
      if (scope === "recent") title.createEl("small", { text: rows.length + " 篇" });
    }
    const list = host.createDiv({ cls: "mt-rev-list" });
    const draw = () => {
      list.empty();
      this.entriesList(view, list, rows, scope, featured);
    };
    if (rows.length > 1) this.sortControl(heading, scope, draw);
    if (folded) host.addEventListener("toggle", () => {
      if (host.hasAttribute("open") && !list.childElementCount) draw();
    });
    else {
      draw();
      if (scope === "weekly") void excerpts?.then(items => {
        if (!items?.length || !host.isConnected || host.matches(":focus-within")) return;
        const originals = host.createEl("details", { cls: "mt-rev-originals" });
        originals.createEl("summary", { text: "翻阅这段时间的 " + rows.length + " 篇日记" });
        heading.querySelector("h2")?.remove();
        originals.append(heading, list);
      });
    }
  }

  private groupedLedger(view, spread: HTMLElement, rows: Day[], period: ReviewPeriod) {
    const host = spread.createEl("section", { cls: "mt-review-groups" });
    const heading = host.createDiv({ cls: "mt-rev-ledger" });
    const annual = period.scope === "yearly";
    const title = heading.createEl("h2", { text: annual ? "按月翻阅日记" : "按周翻阅日记" });
    title.createEl("small", { text: rows.length + " 篇" });
    const body = host.createDiv();
    const groups = journalGroups(rows, period);
    const opened = new Set<string>();
    const draw = () => {
      body.empty();
      const ordered = this.chronological[period.scope] ? [...groups].reverse() : groups;
      for (const group of ordered) {
        const details = body.createEl("details", { cls: "mt-review-group" });
        const summary = details.createEl("summary");
        setIcon(summary.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-right");
        summary.createEl("strong", { text: group.label });
        const top = recurringTopics(group.entries).slice(0, 2).map(([theme]) => theme);
        summary.createSpan({ text: top.join(" · ") || dayTitle(group.entries[0]) });
        summary.createEl("small", { text: group.entries.length + " 篇" });
        const content = details.createDiv();
        details.addEventListener("toggle", () => {
          if (!details.isConnected) return;
          if (!details.open) { opened.delete(group.key); content.empty(); return; }
          if (content.childElementCount) return;
          opened.add(group.key);
          link(content, annual ? "查看月记" : "查看整周", () => this.jump(view, annual ? "monthly" : "weekly", annual ? group.key + "-01" : group.key), "arrow-up-right");
          this.entriesList(view, content.createDiv({ cls: "mt-rev-list" }), group.entries, period.scope);
        });
        details.open = opened.has(group.key);
      }
    };
    if (rows.length > 1) this.sortControl(heading, period.scope, draw);
    draw();
  }

  private chart(view, parent: HTMLElement, rows: Day[], period: ReviewPeriod, entries: Day[]) {
    const chart = parent.createEl("section", { cls: "mt-rev-chart" });
    const annual = period.scope === "yearly";
    const buttons = new Map<keyof typeof scores, HTMLButtonElement>();
    if (annual) chart.createEl("h2", { text: "每月记录天数" });
    else {
      const controls = chart.createDiv({ cls: "mt-rev-controls", attr: { role: "group", "aria-label": "选择状态" } });
      for (const key of Object.keys(scores) as (keyof typeof scores)[]) {
        if (!rows.some(row => Number.isFinite(row[key]))) continue;
        buttons.set(key, link(controls, scores[key], () => { this.metric = key; draw(); }));
      }
      if (!buttons.has(this.metric)) this.metric = buttons.keys().next().value;
    }
    const stats = chart.createDiv({ cls: "mt-rev-score", attr: { "aria-live": "polite" } });
    const plot = chart.createDiv({ cls: "mt-rev-plot" });
    const axis = period.scope === "monthly" ? chart.createSvg("svg", { cls: "mt-review-axis", attr: { "aria-hidden": "true" } }) : null;
    const caption = annual ? "点选有记录的月份，查看月记" : "满分 5 分，空白处未记录";
    const readout = chart.createEl("small", { cls: "mt-review-readout", text: caption });
    const draw = () => {
      chart.dataset.metric = annual ? "year" : this.metric;
      buttons.forEach((button, key) => button.setAttribute("aria-pressed", String(this.metric === key)));
      plot.empty();
      axis?.empty();
      readout.setText(caption);
      const points = [];
      if (annual) {
        for (let i = 1; i <= 12; i++) {
          const month = period.start.slice(0, 5) + String(i).padStart(2, "0");
          if (month > period.through.slice(0, 7)) break;
          const n = new Set(rows.filter(r => r.date.startsWith(month)).map(r => r.date)).size;
          points.push({ n, tick: String(i), title: `${i} 月，${n} 天日记`, open: n ? () => this.jump(view, "monthly", month + "-01") : null });
        }
      } else {
        for (let date = period.start; date <= period.through; date = shift(date, 1)) {
          const day = rows.find(e => e.date === date);
          const score = Number(day?.[this.metric]);
          const n = score >= 1 && score <= 5 ? score : 0;
          const tick = period.scope === "monthly" ? (points.length % 5 ? "" : String(points.length + 1)) : weekDay(date);
          points.push({ n, tick, title: short(date) + (n ? `，${scores[this.metric]} ${n} 分` : day ? "，未评分" : "，没有日记"), open: day ? () => void view.openJournalFile(day.filePath) : null });
        }
      }
      const actual = points.map(point => point.n).filter(n => n > 0);
      stats.empty();
      if (annual) {
        stats.createEl("strong", { text: String(actual.length) });
        stats.createSpan({ text: "个月有记录" });
      } else if (actual.length) {
        const mean = (values: number[]) => values.reduce((sum, x) => sum + x, 0) / values.length;
        const month = period.scope === "monthly" ? comparisonPeriod(reviewTarget(period)) : null;
        const start = month?.start ?? shift(period.start, -points.length);
        const end = month?.end ?? shift(period.start, -1);
        const earlier = entries.filter(row => row.date >= start && row.date <= end)
          .map(row => row[this.metric]).filter(score => score >= 1 && score <= 5);
        stats.createEl("strong", { text: mean(actual).toFixed(1) });
        stats.createSpan({ text: actual.length === 1 ? "1 天自评" : `${actual.length} 天均分` });
        const label = month ? period.through === localDateString(new Date()) ? "上月同期" : "上月" : "上段";
        const comparison = scoreComparison(actual, earlier, label);
        if (comparison) {
          const prior = stats.createEl("small", { text: comparison.text });
          prior.title = start + " 至 " + end + "，" + earlier.length + " 天有自评，平均 " + comparison.previous + " 分";
        }
      } else stats.createSpan({ text: "还没有" + scores[this.metric] + "自评" });
      const peak = annual ? Math.max(1, ...points.map(p => p.n)) : 5;
      for (const [index, { n, tick, title, open }] of points.entries()) {
        const column = open ? link(plot, title, open, "", true) : plot.createSpan({ attr: { title } });
        column.removeAttribute("title");
        if (!open) column.setAttribute("aria-label", title);
        const describe = () => readout.setText(title);
        column.addEventListener("pointerenter", describe);
        column.addEventListener("pointerleave", () => readout.setText(plot.querySelector(":focus")?.getAttribute("aria-label") || caption));
        column.addEventListener("focus", describe);
        column.addEventListener("blur", () => readout.setText(caption));
        const bar = column.createSvg("svg", { attr: { viewBox: "0 0 10 100", preserveAspectRatio: "none", "aria-hidden": "true" } });
        const height = Math.round(100 * n / peak);
        bar.createSvg("rect", { attr: { width: 10, height, y: 100 - height, rx: 1, fill: "currentColor" } });
        if (!axis) column.createEl("small", { text: tick });
        else if (tick) {
          // A two-digit day is wider than a single bar. Share one axis so the
          // edge labels stay inside the chart without clipping the click targets.
          const edge = points.length - index === 1;
          const anchor = index === 0 ? "start" : edge ? "end" : "middle";
          const position = index === 0 ? 0 : edge ? 100 : 100 * (index + 0.5) / points.length;
          axis.createSvg("text", { attr: { x: position + "%", y: "1.2em", "text-anchor": anchor } }).textContent = tick;
        }
      }
    };
    draw();
  }
}
