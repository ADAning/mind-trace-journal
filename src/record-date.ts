import { setIcon } from "obsidian";
import { addLocalDays, entryDateWithTime, localDateString, parseLocalDate } from "./date-utils";
import { weeklyCalendarRows } from "./weekly-calendar";

type DateOptions = {
  day: string;
  time: string;
  label: string;
  disabled: boolean;
  entries: () => Set<string>;
  drafts: () => Set<string>;
} & (
  { apply: (day: string, move: boolean, time?: string) => Promise<unknown>; onPick?: never } |
  { onPick: (day: string) => void; apply?: never }
);

const dateName = (day: string, withWeekday = true) => {
  const date = parseLocalDate(day);
  const label = `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  return withWeekday ? `${label} · 周${"日一二三四五六"[date.getDay()]}` : label;
};
export const quickDateLabel = (day: string) => {
  const today = localDateString(new Date());
  return day === today ? "今天 · " + dateName(day, false) : day.slice(0, 4) + " 年 " + dateName(day);
};
const two = (value: number) => String(value).padStart(2, "0");

// A selection is provisional until the reader confirms it. Month navigation,
// closing the sheet and inspecting a saved day never write to the draft.
export function mountRecordDate(header: HTMLElement, options: DateOptions) {
  const { time, label } = options;
  let day = options.day;
  const trigger = header.createEl("button", { cls: "mt-record-date", attr: { type: "button",
    "aria-expanded": "false", "aria-label": (options.onPick ? "更改随手记日期" : "更改日记日期与时间") + "，当前为 " + label + " " + time } });
  trigger.disabled = options.disabled;
  setIcon(trigger.createSpan({ attr: { "aria-hidden": "true" } }), "calendar-days");
  const stamp = trigger.createEl("time", { text: `${label} · ${time}`, attr: { datetime: `${day}T${time}` } });
  setIcon(trigger.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-down");
  let panel: HTMLElement | undefined;
  let working = false;
  const close = (focus = true) => {
    if (!panel) return;
    panel.remove();
    panel = undefined;
    trigger.setAttribute("aria-expanded", "false");
    if (focus) trigger.focus({ preventScroll: true });
  };
  const escape = (event: KeyboardEvent) => {
    if (!panel || event.key !== "Escape" || event.isComposing) return;
    event.stopPropagation();
    event.preventDefault();
    if (!working) close();
  };
  trigger.addEventListener("keydown", escape);
  trigger.addEventListener("click", () => {
    if (panel) { close(); return; }
    trigger.setAttribute("aria-expanded", "true");
    panel = header.parentElement.createEl("section", {
      cls: "mt-record-calendar", attr: { "aria-label": options.onPick ? "随手记日期" : "日记日期与时间" }
    });
    header.after(panel);
    panel.addEventListener("keydown", escape);
    const sheet = panel;
    const entries = options.entries();
    const drafts = options.drafts();
    const now = new Date();
    const today = localDateString(now);
    let selected = day;
    let move = false;
    const { button, pick } = mountCalendar(sheet, day, entries, drafts, now);
    if (options.onPick) {
      pick((key, commit) => {
        if (!commit) return;
        day = key;
        stamp.dateTime = day + "T" + time;
        stamp.setText(quickDateLabel(key) + " · " + time);
        trigger.setAttribute("aria-label", "更改随手记日期，当前为 " + stamp.textContent);
        close();
        options.onPick(key);
      });
      return;
    }
    const editor = sheet.createDiv({ cls: "mt-date-editor" });
    const title = editor.createDiv({ cls: "mt-date-selection", attr: { "aria-live": "polite" } });
    const clock = editor.createDiv({ cls: "mt-date-clock", attr: { role: "group", "aria-label": "日记归属时间" } });
    setIcon(clock.createSpan({ attr: { "aria-hidden": "true" } }), "clock");
    const field = (name: string, limit: number) => {
      const el = clock.createEl("input", { attr: { type: "text", "aria-label": name, inputmode: "numeric", maxlength: "2", autocomplete: "off" } });
      el.addEventListener("focus", () => el.select());
      el.addEventListener("input", () => {
        error.setText("");
        if (el === hour && /^\d\d$/.test(el.value) && +el.value < limit) minute.focus();
      });
      el.addEventListener("blur", () => { if (/^\d$/.test(el.value)) el.value = "0" + el.value; });
      el.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); void apply(); }
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        el.value = two(((Number(el.value) || 0) + (event.key === "ArrowUp" ? 1 : -1) + limit) % limit);
        el.select();
        error.setText("");
      });
      return el;
    };
    const hour = field("小时", 24);
    clock.createSpan({ text: ":", attr: { "aria-hidden": "true" } });
    const minute = field("分钟", 60);
    [hour.value, minute.value] = time.split(":");
    const hint = editor.createDiv({ cls: "mt-date-hint" });
    const relocate = button(editor, "移动当前草稿", () => { move = !move; describe(); }, "mt-draft-move");
    relocate.setAttribute("role", "switch");
    const error = editor.createDiv({ cls: "mt-date-error", attr: { role: "alert" } });
    const actions = editor.createDiv({ cls: "mt-date-actions" });
    button(actions, "取消", close);
    const submit = button(actions, "", () => void apply(), "mt-date-apply");
    const describe = () => {
      const same = selected === day;
      const saved = !same && entries.has(selected);
      const resume = !same && drafts.has(selected);
      const canMove = !same && !saved && !resume && drafts.has(day);
      if (!canMove) move = false;
      title.setText(dateName(selected));
      clock.hidden = saved || resume;
      relocate.hidden = !canMove;
      relocate.setAttribute("aria-checked", String(move));
      hint.setText(saved ? "这一天已有日记，可以直接打开。" : resume ? "这一天有未写完的草稿。" :
        same ? "可以修改时间，或选一天补记。" : move ? "移动后，原日期不再保留这份草稿。" :
        canMove ? "切换日期后，当前草稿会保留。" : selected === today ? "回到今天，开始记录。" : "补记时，问题里的“今天”指这一天。");
      submit.setText(saved ? "打开日记" : resume ? "继续草稿" : same ? "完成" : move ? "确认移动" : "切换日期");
      error.setText("");
    };
    const apply = async () => {
      if (working) return;
      const value = hour.value.padStart(2, "0") + ":" + minute.value.padStart(2, "0");
      if (!clock.hidden) {
        try {
          if (!hour.value || !minute.value) throw new Error("请填写小时和分钟");
          if (+hour.value > 23 || +minute.value > 59) throw new Error("小时应在 0～23 之间，分钟应在 0～59 之间。");
          entryDateWithTime(selected, value);
        } catch (reason) {
          error.setText(reason instanceof Error ? reason.message : "请核对时间");
          (!hour.value || !/^\d{1,2}$/.test(hour.value) || +hour.value > 23 ? hour : minute).focus();
          return;
        }
      }
      if (selected === day && value === time) { close(); return; }
      working = true;
      sheet.inert = trigger.disabled = true;
      try {
        await options.apply(selected, move, clock.hidden ? undefined : value);
      } finally {
        working = false;
        sheet.inert = trigger.disabled = false;
      }
    };
    pick(key => {
      if (selected !== key) move = false;
      selected = key;
      describe();
    });
    describe();
  });
  return { trigger, close };
}

// Moving with the arrow keys only previews a date. Quick notes apply a click
// or Enter immediately. The writing sheet still asks before moving a draft.
function mountCalendar(sheet: HTMLElement, day: string, entries: Set<string>, drafts: Set<string>, now: Date) {
  const today = localDateString(now);
  let selected = day;
  let onPick: (day: string, commit: boolean) => void;
  let cursor = parseLocalDate(day);
  let months = false;
  const calendar = sheet.createDiv({ cls: "mt-date-picker" });
  const bar = calendar.createDiv({ cls: "mt-date-bar" });
  const button = (parent: HTMLElement, text: string, run: () => void, cls = "") => {
    const el = parent.createEl("button", { cls, text, attr: { type: "button" } });
    el.addEventListener("click", () => { if (!sheet.inert) run(); });
    return el;
  };
  const period = button(bar, "", () => { months = !months; paint(); }, "mt-date-period");
  const jump = button(bar, "今天", () => choose(today, true), "mt-date-today");
  const arrow = (direction: number) => {
    const el = button(bar, "", () => {
      cursor = new Date(cursor.getFullYear() + (months ? direction : 0), cursor.getMonth() + (months ? 0 : direction), 1);
      paint();
    });
    setIcon(el, direction === 1 ? "chevron-right" : "chevron-left");
    return el;
  };
  const previous = arrow(-1);
  const next = arrow(1);
  const grid = calendar.createDiv({ cls: "mt-date-grid", attr: { role: "group", "aria-label": "切换记录日期" } });
  const choose = (key: string, commit: boolean) => {
    if (key > today) return;
    selected = key;
    cursor = parseLocalDate(key);
    months = false;
    onPick(key, commit);
    if (!sheet.isConnected) return;
    paint();
    grid.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  };
  const paint = () => {
    grid.empty();
    grid.toggleClass("is-months", months);
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    period.setText(months ? year + " 年" : year + " 年 " + (month + 1) + " 月");
    period.setAttribute("aria-label", period.textContent + (months ? "，返回日历" : "，选择月份"));
    setIcon(period.createSpan({ attr: { "aria-hidden": "true" } }), months ? "chevron-up" : "chevron-down");
    previous.setAttribute("aria-label", months ? "上一年" : "上个月");
    next.setAttribute("aria-label", months ? "下一年" : "下个月");
    previous.disabled = year <= 1000 && (months || month === 0);
    next.disabled = year >= now.getFullYear() && (months || month >= now.getMonth());
    jump.disabled = !months && selected === today && next.disabled;
    if (months) {
      for (let i = 0; i < 12; i++) {
        const target = new Date(year, i, 1);
        const cell = button(grid, i + 1 + " 月", () => { cursor = target; months = false; paint(); period.focus(); });
        cell.disabled = target > now;
        cell.setAttribute("aria-pressed", String(selected.startsWith(localDateString(target).slice(0, 7))));
      }
      return;
    }
    for (const text of "一二三四五六日") grid.createSpan({ text, attr: { "aria-hidden": "true" } });
    const cells = weeklyCalendarRows(cursor, now).flatMap(row => row.days);
    const anchor = cells.some(d => d.date === selected && !d.outside) ? selected : cells.find(d => !d.outside).date;
    for (const { date, label: number, outside, today: current } of cells) {
      if (!parseLocalDate(date)) { grid.createSpan(); continue; }
      const cell = button(grid, String(number), () => choose(date, true));
      const status = entries.has(date) ? "已有日记" : drafts.has(date) ? "有草稿" : "";
      cell.disabled = date > today;
      cell.tabIndex = date === anchor ? 0 : -1;
      cell.toggleClass("is-outside", outside);
      cell.toggleClass("has-entry", !!status);
      cell.setAttribute("aria-label", date + " " + dateName(date) + (status ? "，" + status : ""));
      cell.setAttribute("aria-pressed", String(date === selected));
      if (current) cell.setAttribute("aria-current", "date");
      cell.addEventListener("keydown", event => {
        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
        if (!delta || sheet.inert) return;
        event.preventDefault();
        const target = addLocalDays(parseLocalDate(date), delta);
        if (target.getFullYear() >= 1000) choose(localDateString(target), false);
      });
    }
  };
  return { button, pick: (listener: typeof onPick) => { onPick = listener; paint(); } };
}
