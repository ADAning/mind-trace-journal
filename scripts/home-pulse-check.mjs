import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import postcss from "postcss";
import { indexOriginalJournals, loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const { renderHomeTrail, renderHomePulse } = await loadWeeklyTestModule("src/home-pulse.ts");
const { NativeHome } = await loadWeeklyTestModule("src/native-home.ts");
const { metricsFromFrontmatter } = await loadWeeklyTestModule("src/metrics.ts");
const { localDateString, addLocalDays } = await loadWeeklyTestModule("src/date-utils.ts");
const now = new Date(2026, 11, 26, 12); // Saturday, followed by a week spanning two years.
const date = offset => localDateString(addLocalDays(now, offset));

// Only the Obsidian node helpers used by the dashboard widgets, with no vault or browser.
class Element {
  constructor(tag = "div", { cls = "", attr = {}, text = "" } = {}) {
    Object.assign(this, { tag, cls, attr, text, children: [], events: {}, isConnected: true });
  }
  get ownerDocument() { return { createElementNS: (_, tag) => new Element(tag) }; }
  get classList() {
    return {
      add: (...names) => { this.cls = [this.cls, ...names].join(" "); },
      remove: (...names) => { this.cls = this.cls.split(" ").filter(name => !names.includes(name)).join(" "); }
    };
  }
  append(...nodes) { this.children.push(...nodes); }
  appendText(text) { this.text += text; }
  createEl(tag, options) {
    const element = new Element(tag, options);
    this.children.push(element);
    return element;
  }
  createDiv(options) { return this.createEl("div", options); }
  createSpan(options) { return this.createEl("span", options); }
  createSvg(tag, options) { return this.createEl(tag, options); }
  closest() { return null; }
  setCssProps(props) { this.css = { ...this.css, ...props }; }
  setText(value) { this.text = value; }
  setAttribute(key, value) { this.attr[key] = value; }
  addEventListener(type, fn) { this.events[type] = fn; }
  empty() { this.children = []; }
  get content() { return this.text + this.children.map(node => node.content).join(""); }
  all(name) {
    const matches = this.tag === name || this.cls.split(" ").includes(name);
    return [...(matches ? [this] : []), ...this.children.flatMap(node => node.all(name))];
  }
  first(name) { return this.all(name)[0]; }
}

const record = (offset, mood, energy, stress) => metricsFromFrontmatter({
  "mind-trace": true, date: date(offset), mood: [mood], energy: [energy], stress: [stress], themes: []
}, date(offset) + ".md");
const opened = [];
function render(entries, today = now) {
  const home = new Element();
  renderHomeTrail(home, entries, day => opened.push(day), undefined, today);
  renderHomePulse(home, entries, day => opened.push(day), today);
  return home;
}
const none = render([]);
assert.equal(none.all("mt-trail-day").length, 7);
assert.equal(none.all("is-missed").length, 5);
assert.equal(none.all("is-future").length, 1);
assert.match(none.content, /本周写了 0 天累计记录 0 天/);
assert.equal(none.all("button").length, 1);
assert.equal(none.first("button").attr["aria-current"], "date");
none.first("button").events.click();
assert.equal(opened.pop(), date(0));
assert.equal(none.first("mt-home-pulse"), undefined);

// Today moves along the week, even for someone who writes every single day.
const streak = Array.from({ length: 13 }, (_, i) => record(i - 13, 3, 4, 2));
const saturday = render(streak);
const days = saturday.all("mt-trail-day");
assert.deepEqual(days.map(cell => cell.first("mt-trail-weekday").text), Array.from("一二三四五六日"));
assert.deepEqual(days.map(cell => cell.first("time").attr.datetime), Array.from({ length: 7 }, (_, i) => date(i - 5)));
assert.deepEqual(days.map(cell => cell.first("time").text), ["21", "22", "23", "24", "25", "26", "27"]);
assert.match(saturday.content, /本周写了 5 天累计记录 13 天/);
assert.equal(days[5].attr["aria-current"], "date");
assert.equal(days[6].events.click, undefined);
days[0].events.click();
assert.equal(opened.pop(), "2026-12-21");
days[5].events.click();
assert.equal(opened.pop(), "2026-12-26");
const fullWeek = [...streak, record(0, 4, 4, 2), record(1, 4, 4, 2)];
const sunday = render(fullWeek, addLocalDays(now, 1));
assert.match(sunday.content, /本周写了 7 天累计记录 15 天/);
assert.equal(sunday.all("is-recorded")[6].attr["aria-current"], "date");
const monday = render(fullWeek, addLocalDays(now, 2));
assert.match(monday.content, /本周写了 0 天累计记录 15 天/);
assert.equal(monday.all("mt-trail-day")[0].attr["aria-current"], "date");
assert.equal(monday.all("is-future").length, 6);
assert.deepEqual(monday.first("mt-trail-week").all("time").map(cell => cell.attr.datetime), [
  "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"
]);
monday.first("mt-pulse-toggle").events.click();
assert.equal(monday.all("mt-pulse-bar").length, 14);
assert.equal(monday.all("mt-pulse-fill").length, 13);
assert.equal(monday.first("mt-pulse-plot").all("time").at(-1).attr.datetime, "2026-12-28");

// The primary action resumes a draft, while an already written day still opens its entry.
for (const [written, draft, label, icon] of [
  [false, false, "记录今天", "feather"], [true, false, "阅读今天的日记", "book-open"], [true, true, "继续记录", "feather"]
]) {
  const host = new Element();
  const view = { plugin: { openQuickEntry: () => opened.push("quick"), draft: draft ? { entryDate: date(0) } : { entryDate: date(-1) } }, startWizard: day => { assert.equal(day, date(0)); opened.push("wizard"); }, openJournalFile: path => opened.push(path) };
  const hero = new NativeHome(view, host, written ? [{ date: date(0), filePath: "today.md" }] : []);
  hero.today = now;
  hero.hero();
  const action = host.first("mt-home-write");
  host.first("mt-quick-start").events.click();
  assert.equal(opened.pop(), "quick");
  assert.equal(action.attr["aria-label"], label);
  assert.equal(action.first("mt-action-icon").icon, icon);
  action.events.click();
  assert.equal(opened.pop(), draft || !written ? "wizard" : "today.md");
  host.all("mt-trail-day")[5].events.click();
  assert.equal(opened.pop(), written ? "today.md" : "wizard");
}
const aiOnly = { date: date(0), ai: { mood: 1, energy: 5, stress: 1 }, mood: null, energy: undefined, stress: 10 };
const unrated = render([aiOnly]);
assert.match(unrated.content, /近两周还没有自评/);
assert.equal(unrated.first("mt-pulse-metric"), undefined);
assert.equal(unrated.all("is-recorded").length, 1);

const sparse = render([record(-7, 3, 3, 3)]);
assert.match(sparse.content, /近 7 天还没有自评/);
assert.equal(sparse.first("strong").text, "—");
assert.doesNotMatch(sparse.content, /[↑↓]|NaN|Infinity/);
const one = render([record(-1, 4, 3, 1)]);
assert.match(one.content, /有 1 次自评/);
assert.doesNotMatch(one.content, /[↑↓]/);
one.first("mt-pulse-toggle").events.click();
assert.equal(one.first("mt-pulse-plot").attr["data-metric"], "energy");
const partial = render([{ date: date(0), mood: 3, energy: null, stress: 0, ai: { energy: 4 } }]);
partial.first("mt-pulse-toggle").events.click();
assert.equal(partial.first("mt-pulse-plot").attr["data-metric"], "mood");
assert.deepEqual(partial.all("strong").map(item => item.text), ["3.0", "—", "—"]);

const rows = [record(-14, 5, 5, 5), record(-13, 2, 5, 4), record(-7, 2, 5, 2),
  { ...record(-6, 4, 2, 3), time: "18:00" }, { ...record(-6, 1, 1, 1), time: "08:00" },
  record(-2, 4, 2, 3), record(-1, 4, 2, 3), aiOnly, record(1, 5, 5, 5), { date: "2020-02-31" }];
const home = render(rows);
assert.match(home.content, /本周写了 3 天累计记录 7 天/);
assert.equal(home.first("is-missed").events.click, undefined);
assert.equal(home.first("is-future").events.click, undefined);
assert.match(home.content, /最近 3 次自评，心情都是 4 分，精力都是 2 分/);
const [mood, energy, stress] = home.all("mt-pulse-metric");
assert.match(mood.content, /4.0↑ 2.0/);
assert.match(energy.content, /2.0↓ 3.0/);
assert.match(stress.content, /3.0持平/);
assert.equal(mood.all("circle").length, 5);
assert.equal(mood.all("path").filter(node => !node.cls).length, 2, "missing scores interrupt a line");
const toggle = home.first("mt-pulse-toggle");
const plot = home.first("mt-pulse-plot");
assert.equal(toggle.attr["aria-controls"], plot.attr.id);
assert.equal(home.first("mt-pulse-name").children[0].icon, "heart");
assert.equal(home.first("mt-pulse-note").hidden, true);
assert.equal(plot.hidden, true);
energy.events.click();
assert.equal(toggle.attr["aria-expanded"], "true");
assert.equal(energy.attr["aria-pressed"], "true");
assert.equal(plot.hidden, false);
assert.equal(plot.all("mt-pulse-bar").length, 14);
assert.equal(plot.all("mt-pulse-fill").length, 5);
assert.equal(plot.all("button").length, 6);
assert.equal(plot.first("time").attr.datetime, date(-13));
plot.first("button").events.click();
assert.equal(opened.pop(), date(-13));
stress.events.click();
assert.equal(energy.attr["aria-pressed"], "false");
assert.equal(plot.attr["data-metric"], "stress");
assert.equal(plot.all("mt-pulse-bar").length, 14);
toggle.events.click();
assert.equal(toggle.attr["aria-expanded"], "false");
assert.equal(plot.hidden, true);
toggle.events.click();
assert.equal(stress.attr["aria-pressed"], "true");
assert.notEqual(plot.attr.id, one.first("mt-pulse-plot").attr.id);
assert.equal(home.first("mt-pulse-note").hidden, false);
stress.events.click();
assert.equal(plot.hidden, true);
const growth = new Element();
let openedGrowth = false;
renderHomeTrail(growth, rows, () => {}, () => { openedGrowth = true; }, now);
growth.first("mt-trail-count").events.click();
assert.equal(openedGrowth, true);

const css = postcss.parse(await readFile(new URL("../src/styles/home-pulse.css", import.meta.url), "utf8"));
css.walkRules(rule => rule.selectors.forEach(selector => assert.match(selector, /^\.mt-native-home\s/)));
process.stdout.write("Home pulse passed: local weeks and year rollover, action routing, deduplicated dates, self-only means, sparse and empty states, rolling trends and CSS scope.\n");

// The annual grid must also render in a collapsed pane without measuring it.
const { DashboardComponent } = await loadWeeklyTestModule("src/dashboard.ts");
const calendar = new Element();
const dashboard = new DashboardComponent();
dashboard.heatmapYear = 2011;
dashboard.renderYearHeatmap([], calendar);
function checkCalendar(days, weeks) {
  const grid = calendar.first("mind-trace-heatmap");
  const cells = grid.all("mind-trace-heat-cell");
  assert.equal(cells.length, days);
  assert.deepEqual(grid.css, { "--mind-trace-heat-weeks": String(weeks) });
  assert.equal(cells.at(-1).css["--mind-trace-heat-grid-column"], String(weeks + 1));
}
checkCalendar(365, 53);
// A leap year starting on Sunday needs a partial 54th week.
calendar.all("mind-trace-heatmap-nav-button")[1].events.click();
checkCalendar(366, 54);
calendar.first("mind-trace-heatmap-nav-button").events.click();
checkCalendar(365, 53);
dashboard.destroy();
process.stdout.write("Annual calendar passed: 53/54 week layouts and year navigation without a layout observer.\n");

// Use real Markdown reads for the optional AI overlay and recent events. A bad file
// must not shift a later score onto a different day or hide the other events.
const { JournalView } = await loadWeeklyTestModule("src/journal-view.ts");
const today = new Date();
const dates = Array.from({ length: 6 }, (_, i) => localDateString(addLocalDays(today, i - 5)));
const { files, vault } = await indexOriginalJournals(dates.map(day => [day, "去公园散步。"]));
const notes = [...files.keys()];
const entries = notes.map(file => ({ date: file.frontmatter.date, filePath: file.path }));
for (const [index, score] of [[0, 2], [5, 4]]) {
  const note = notes[index];
  files.set(note, files.get(note)
    .replace("_今天没有提取到明确事件。_", "#### 行动｜散步\n- 概要：去公园散步。\n- 状态｜occurred：已发生\n- 论元｜行动者｜人物：我")
    .replace("### 今日主题", `### 状态对照\n\n| 心情 | — | ${score}/5 | — |\n\n### 今日主题`));
}
files.set(notes[1], "");
files.set(notes[2], "# 没有记录时间");
entries[3].filePath = notes[0].path; // Cached document date disagrees with the current index.
const app = { vault, metadataCache: { getFileCache: file => ({ frontmatter: file.frontmatter }) } };
const insights = await JournalView.prototype.loadInsights.call({ app }, entries);
assert.deepEqual(Array.from(insights.series, row => row.date), dates);
assert.deepEqual(Array.from(insights.series, row => row.ai?.mood ?? null), [2, null, null, null, null, 4]);
assert.deepEqual(Array.from(insights.recentEvents, event => [event.date, event.filePath, event.sessionIndex, event.title]),
  [[dates[5], notes[5].path, 0, "散步"], [dates[0], notes[0].path, 0, "散步"]]);

const details = new DashboardComponent({
  onOpenEntry: (path, day) => opened.push([path, day]),
  onOpenEvent: event => opened.push(event),
  onRangeChange: range => opened.push(range)
});
const month = new Element(), trend = new Element(), events = new Element();
details.renderCalendar([entries[5]], month);
month.first("is-recorded").events.click();
assert.deepEqual(opened.pop(), [notes[5].path, dates[5]]);
details.renderTrend(trend, entries, 7);
assert.equal(trend.all("circle").length, 0);
details.renderEventsCard(events);
details.renderInsights(insights);
assert.equal(trend.all("circle").length, 2);
events.first("mind-trace-event-row").events.click();
assert.equal(opened.pop(), insights.recentEvents[0]);
trend.all("mind-trace-range-button")[1].events.click();
assert.equal(opened.pop(), 30);
details.destroy();
process.stdout.write("Dashboard passed: date-aligned AI scores, unreadable notes, recent events and navigation.\n");
