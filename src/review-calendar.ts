import { setIcon } from "obsidian";
import { localDateString, parseLocalDate } from "./date-utils";
import { weeklyCalendarLabel, weeklyCalendarRows } from "./weekly-calendar";
import { periodActionState, reviewTarget } from "./review-actions";
import { reviewPeriod, selectedIssue, type ReviewPeriod, type ReviewIssue } from "./review-periods";

const short = (date: string) => date.slice(5).replace("-", ".");
const span = (start: string, end: string) => start.slice(0, 4) + " · " + short(start) + " — " + short(end);
const dateKey = (date: Date) => localDateString(date).slice(0, 7);

function button(host: HTMLElement, label: string, run: () => void, icon = "") {
  const el = host.createEl("button", { cls: "mt-rev-link", attr: { type: "button", "aria-label": label } });
  if (icon) { setIcon(el, icon); el.title = label; }
  else el.setText(label);
  el.addEventListener("click", run);
  return el;
}

/** Browsing the picker never changes the active report. A row selects the whole period. */
export function mountReviewPicker(view: any, host: HTMLElement, entries: { date: string }[], files: ReviewIssue[], period: ReviewPeriod, select: (date: string) => void) {
  const weekly = period.scope === "weekly";
  const now = new Date();
  const today = localDateString(now);
  const days = new Set(entries.map(e => e.date));
  const picker = host.createEl("section", { cls: "mt-period-picker", attr: { "aria-label": weekly ? "选择自然周" : "选择月份" } });
  let cursor = parseLocalDate(period.through);
  let updateRows: (() => void)[] = [];
  const active = () => host.isConnected && view.plugin.isPrivacyUnlocked() && view.mode === "reports";
  const render = (focus = "") => {
    picker.empty();
    updateRows = [];
    const head = picker.createDiv({ cls: "mt-picker-head" });
    const title = weekly ? `${cursor.getFullYear()} 年 ${cursor.getMonth() + 1} 月` : `${cursor.getFullYear()} 年`;
    head.createEl("strong", { text: title, attr: { "aria-live": "polite" } });
    const nav = head.createDiv();
    const turn = (amount: number) => {
      const next = amount > 0;
      const text = (next ? "下" : "上") + (weekly ? "月" : "年");
      const b = button(nav, text, () => {
        cursor = new Date(cursor.getFullYear() + (weekly ? 0 : amount), cursor.getMonth() + (weekly ? amount : 0), 1);
        render(text);
      }, next ? "chevron-right" : "chevron-left");
      b.disabled = next ? (weekly ? dateKey(cursor) >= dateKey(now) : cursor.getFullYear() >= now.getFullYear()) : cursor.getFullYear() <= 1970 && (!weekly || !cursor.getMonth());
      return b;
    };
    const prev = turn(-1);
    const next = turn(1);
    const current = button(nav, weekly ? "本周" : "本月", () => select(today));
    if (focus) [prev, next].find(b => b.getAttribute("aria-label") === focus && !b.disabled)?.focus({ preventScroll: true });
    if (focus && !nav.contains(nav.ownerDocument.activeElement)) current.focus({ preventScroll: true });
    if (!weekly) {
      const grid = picker.createDiv({ cls: "mt-month-picker" });
      for (let month = 1; month <= 12; month++) {
        const start = cursor.getFullYear() + "-" + String(month).padStart(2, "0") + "-01";
        const key = start.slice(0, 7);
        const count = [...days].filter(day => day.startsWith(key)).length;
        const b = button(grid, month + " 月", () => { if (active()) select(start); });
        b.disabled = start > today;
        b.setAttribute("aria-pressed", String(start === period.start));
        const small = b.createEl("small");
        const paint = (text: string) => {
          small.setText(text);
          b.setAttribute("aria-label", key + "，" + text);
        };
        if (b.disabled) { paint("尚未开始"); continue; }
        const range = reviewPeriod("monthly", start, now);
        const target = reviewTarget(range, now);
        const plugin = view.plugin;
        const original = selectedIssue(files, range, null);
        let request = 0;
        const refresh = () => {
          const sequence = ++request;
          if (plugin.reportCoordinator.reportRunning(target)) { paint("生成中"); return; }
          // Collecting a month reads its journals. Empty slots and unsaved months
          // only need the indexed day count, never a year's worth of source text.
          if (!original && start !== period.start && !plugin.monthlyReportRepository.find?.(plugin.settings, target)) {
            paint(count ? count + " 天" : "无记录");
            return;
          }
          if (!small.textContent || small.textContent === "生成中") paint("核对中");
          const live = () => active() && b.isConnected && request === sequence;
          void plugin.monthlyReportStatus(target).then(state => {
            if (!live()) return;
            const issue = selectedIssue(files, range, state);
            const info = periodActionState(target, state, plugin.isProviderConfigured(), plugin.settings, issue);
            paint(info.label);
            b.title = issue?.file.path ?? "";
          }, () => { if (live()) paint("检查失败"); });
        };
        updateRows.push(refresh);
        refresh();
      }
      return;
    }
    const heading = picker.createDiv({ cls: "mt-week-heading", attr: { "aria-hidden": "true" } });
    for (const word of ["一", "二", "三", "四", "五", "六", "日", "周记"]) heading.createSpan({ text: word });
    for (const row of weeklyCalendarRows(cursor, now)) {
      const el = picker.createEl("button", { cls: "mt-week-choice", attr: { type: "button", "aria-pressed": String(row.key === period.start) } });
      el.disabled = row.future;
      el.addEventListener("click", () => { if (active()) select(row.key); });
      const dots = row.days.map(day => {
        const cell = el.createSpan({ text: String(day.label) });
        if (day.outside) cell.addClass("is-outside");
        if (day.today) cell.setAttribute("aria-current", "date");
        if (days.has(day.date)) cell.addClass("has-entry");
        return cell;
      });
      const state = el.createEl("small");
      const paint = (status: any) => {
        const text = weeklyCalendarLabel(row, status, view.plugin.reportCoordinator.weeklyTask(row.key));
        const actual = status?.source?.recordedDates ?? status?.source?.entries?.map(entry => entry.date);
        if (Array.isArray(actual)) {
          const recorded = new Set(actual);
          dots.forEach((dot, i) => dot.toggleClass("has-entry", recorded.has(row.days[i].date)));
        }
        const count = status?.source?.stats?.days ?? row.days.filter(day => days.has(day.date)).length;
        state.setText(text);
        el.setAttribute("aria-label", `${row.key} 至 ${row.end}，记录 ${count} 天，${text}`);
        el.title = `${span(row.key, row.end)} · 记录 ${count} 天`;
      };
      paint(null);
      if (row.future) continue;
      let request = 0;
      const refresh = () => {
        const sequence = ++request;
        const apply = (status: any) => { if (active() && el.isConnected && sequence === request) paint(status); };
        void view.plugin.weeklyReportStatus(row.period).then(apply, () => apply({ kind: "error" }));
      };
      updateRows.push(refresh);
      refresh();
    }
    picker.createEl("small", { cls: "mt-picker-note", text: "圆点表示当天有记录，选中一行查看整周。" });
  };
  render();
  const archive = host.createEl("section", { cls: "mt-saved-issues" });
  archive.createEl("strong", { text: weekly ? "全部周记" : "全部月记" });
  const list = archive.createDiv();
  const duplicateCount = new Map<string, number>();
  for (const file of files) duplicateCount.set(file.start, (duplicateCount.get(file.start) ?? 0) + 1);
  for (const issue of files) {
    if (!parseLocalDate(issue.start) || issue.start > today) continue;
    const title = weekly ? span(issue.start, issue.end) : issue.start.slice(0, 7).replace("-", " 年 ") + " 月";
    const label = issue.status === "partial" ? "预览" : "全文";
    const duplicate = duplicateCount.get(issue.start) > 1;
    const copy = title + (duplicate ? " · " + issue.file.basename : "");
    const item = button(list, copy, () => { if (active()) void view.openWeeklyReportFile(issue.file.path); });
    item.title = issue.file.path;
    item.setAttribute("aria-label", "阅读" + copy + " " + label);
    item.createEl("small", { text: label });
  }
  if (!list.childElementCount) list.createEl("p", { text: weekly ? "保存的周记和预览会列在这里。" : "保存的月记和预览会列在这里。" });
  return () => { if (active() && !host.hidden) updateRows.forEach(refresh => refresh()); };
}
