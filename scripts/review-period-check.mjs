import assert from "node:assert/strict";
import { loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";

const [native, actions, calendar, dates, comparison, statistics, evidence, storage, coordinator, format] = await Promise.all([
  "native-review", "review-actions", "weekly-calendar", "date-utils", "review-comparison", "trajectory-stats", "evidence",
  "weekly-report", "report-coordinator", "report-format"
].map(name => loadWeeklyTestModule("src/" + name + ".ts")));
const date = (y, m, d) => new Date(y, m - 1, d, 12);
const local = dates.localDateString;
const saturday = date(2026, 12, 26);
const json = value => JSON.parse(JSON.stringify(value));
const target = (scope, input, today) => actions.reviewTarget(native.reviewPeriod(scope, input, today), today);
assert.equal(target("weekly", "", saturday).start, "2026-12-14");
assert.equal(target("monthly", "", saturday).start, "2026-11-01");
for (const today of [date(2026, 12, 27), date(2026, 12, 28), date(2027, 1, 1), date(2024, 2, 29), date(2024, 3, 1)]) {
  for (const row of calendar.weeklyCalendarRows(today, today).filter(r => !r.future)) {
    assert.deepEqual(json(target("weekly", row.key, today)), json(row.period));
  }
}
const currentWeek = target("weekly", "2026-12-26", saturday);
assert.equal(currentWeek.end, "2026-12-26");
const completed = target("weekly", "2026-12-26", date(2026, 12, 28));
assert.equal(completed.status, "complete");
const month = target("monthly", "2026-12-20", saturday);
assert.equal(month.end, "2026-12-26");
assert.equal(dates.comparisonPeriod(month).end, "2026-11-26");
assert.equal(dates.comparisonPeriod(target("monthly", "2024-03-31", date(2024, 3, 31))).end, "2024-02-29");
assert.equal(dates.comparisonPeriod(target("monthly", "2026-02-26", saturday)).end, "2026-01-31");
const info = (period, days, state, configured = true, settings = {}) => actions.periodActionState(
  period, { source: { stats: { days }, weekStats: [{}] }, minimum: period.type === "weekly" ? 5 : 1, ...state }, configured, settings);
const file = new TestFile("week.md");
const other = new TestFile("old-copy.md");
const copies = [other, file].map(f => ({ file: f, ...completed }));
assert.equal(native.selectedIssue(copies, native.reviewPeriod("weekly", completed.start, date(2026, 12, 28)), { file }).file, file,
  "the summary and the read button must resolve to the same file even when copies exist");
const previous = { kind: "ready", file, savedThrough: "2026-12-24", recordedDays: 4 };
assert.equal(info(currentWeek, 5, { kind: "missing" }).write, "生成本周预览");
assert.equal(info(currentWeek, 5, previous).write, "更新预览");
assert.match(info(currentWeek, 5, { ...previous, kind: "stale" }).text, /多了 1 天/);
assert.equal(info(completed, 6, { ...previous, kind: "stale", preview: true }).write, "补成完整周记");
assert.equal(info(completed, 6, { ...previous, kind: "stale" }).write, "更新周记");
assert.equal(info(completed, 6, previous).write, "");
assert.equal(info(completed, 6, previous).open, "阅读周记");
assert.equal(info(currentWeek, 5, { kind: "unconfigured" }, false).setup, true);
assert.equal(info(currentWeek, 1, { kind: "insufficient" }).trial, true);
assert.equal(info(currentWeek, 1, { kind: "insufficient" }).write, "");
assert.equal(info(currentWeek, 0, { kind: "insufficient" }).trial, false);
assert.equal(info(month, 1, { kind: "missing" }).write, "生成本月预览");
assert.match(info(month, 1, { kind: "missing" }, true, { monthlyReportAutoGenerate: true, monthlyReportMinimumWeeks: 4 }).text, /还差 3 个/);
assert.equal(info(month, 2, previous).write, "更新预览");
assert.equal(info({ ...month, status: "complete" }, 3, { ...previous, kind: "stale", preview: true }).write, "补成完整月记");
assert.equal(calendar.weeklyCalendarLabel({ current: true }, { file, kind: "stale" }, null), "预览待更新");

const measured = comparison.comparisonRows([{ date: "a", mood: null, energy: 4, stress: 0 }, { date: "a", mood: 4, energy: 4, stress: 6 }],
  [{ date: "b", mood: 4.01, energy: null }], [], []);
assert.equal(measured[0].current, "1");
assert.equal(measured[1].current, "0", "a recorded day with no events is a real zero");
assert.equal(measured[2].current, "4.0");
assert.equal(measured[2].direction, "flat", "round to visible precision first");
assert.equal(measured[3].previous, "—");
assert.equal(measured[3].direction, "unknown");
assert.equal(measured[4].current, "—");
assert.ok(comparison.comparisonRows([{ date: "a" }], [], [], []).every(row => row.direction === "unknown" && row.previous === "—"));
const weeklyBounds = statistics.statsPeriod("7", saturday);
assert.deepEqual(json(weeklyBounds), { start: "2026-12-20", end: "2026-12-26" });
assert.deepEqual(json(statistics.statsPeriod("2024-02", saturday)), { start: "2024-02-01", end: "2024-02-29" });
const sample = { date: "2026-12-24", themes: ["散步", "散步"], facets: ["生活"] };
const event = { ...sample, type: "action", elements: [{ name: "阿青", kind: "person" }, { name: "阿青", kind: "person" }] };
const data = statistics.trajectoryBreakdown({
  entries: [sample, sample, { ...sample, date: "2026-12-19" }],
  eventRecords: [event, { ...event, date: "2026-12-27" }]
}, weeklyBounds, { groups: [] });
assert.deepEqual([data.days, data.events, data.themes[0].count, data.facets[0].count, data.entities[0].count, data.types[0].count], [1, 1, 1, 1, 1, 1]);

const now = new Date();
const quoted = (n, text, tag = "河边散步") => {
  const when = local(dates.addLocalDays(now, n));
  const session = { filePath: when + ".md", date: when, sessionIndex: 1, answerTexts: [text] };
  return [session, { ...session, id: when, themes: [tag], eventIndex: 2, traces: [{ kind: "thought", evidence: text }] }];
};
const first = quoted(-10, "我想在河边散步时带上相机。");
const last = quoted(-1, "今天在河边散步时我没带相机。");
const pairs = (a, b) => evidence.verifiedViewpointChanges({ entries: [a[0], b[0]], eventRecords: [a[1], b[1]] }, now);
assert.equal(pairs(first, last)[0]?.subject, "河边散步");
assert.equal(pairs(first, last)[0]?.before.eventIndex, 2);
assert.equal(pairs(first, quoted(-1, "今天还是下雨，早点回家。", "下雨")).length, 0);
const misc = quoted(-1, last[0].answerTexts[0], "读书");
assert.equal(pairs(quoted(-12, first[0].answerTexts[0], "读书"), misc).length, 0, "day-wide tags alone cannot be the subject");
assert.equal(pairs(first, quoted(-1, first[0].answerTexts[0].replace("。", "！"))).length, 0, "punctuation is not a new viewpoint");
const oldCopy = quoted(-23, first[0].answerTexts[0], "相机");
const newCopy = quoted(-5, last[0].answerTexts[0], "相机");
const repeated = [first, last, oldCopy, newCopy];
assert.equal(evidence.verifiedViewpointChanges({ entries: repeated.map(pair => pair[0]), eventRecords: repeated.map(pair => pair[1]) }, now).length, 1);
assert.equal(pairs(first, quoted(-9, last[0].answerTexts[0])).length, 0);
assert.equal(pairs(first, [{ ...last[0], answerTexts: [] }, last[1]]).length, 0, "no fabricated or unverifiable quotes");
assert.equal(pairs(first, quoted(-1, first[0].answerTexts[0])).length, 0);

let reads = 0;
let count = 4;
const repo = { resolveWriteTarget: () => ({ file: null }), collect: async period => {
  reads++;
  return { period, stats: { days: count }, sourceFiles: [file] };
} };
const service = new coordinator.ReportCoordinator({ settings: { weeklyReportMinimumDays: 5 }, weeklyReportRepository: repo, isProviderConfigured: () => true });
const both = await Promise.all([service.weeklyReportStatus(currentWeek), service.weeklyReportStatus(currentWeek)]);
assert.equal(both[0].kind, "insufficient");
assert.equal(reads, 1);
count++;
service.invalidateSourceCaches(["new-day.md"]);
assert.equal((await service.weeklyReportStatus(currentWeek)).kind, "missing");
assert.equal(reads, 2);
const sunday = { ...completed, status: "partial" };
assert.equal((await service.weeklyReportStatus(sunday)).source.period.status, "partial");
assert.equal((await service.weeklyReportStatus(completed)).source.period.status, "complete");
assert.equal(storage.weeklyReportFrontmatterStatus({ "period-start": sunday.start, "period-end": sunday.end, "period-status": "partial" }), "partial");
assert.equal(storage.weeklyReportFrontmatterStatus({ "period-start": sunday.start, "period-end": sunday.end }), "complete");
const stamped = format.regeneratedMarkdown("---\nreport-type: weekly\nperiod-status: partial\n---\n正文", "", "preview");
assert.ok(format.unchangedPreview(stamped.replaceAll("\n", "\r\n")));
assert.equal(format.unchangedPreview(stamped + "修改"), false);
assert.equal(format.unchangedPreview(stamped.replace("partial", "complete")), false);
process.stdout.write("Review navigation passed: local boundaries, one action per period, same-month coverage, sparse values, scoped statistics and verified pairs.\n");

// Navigation, year in review and comparison regressions use isolated local dates.
async function checkReviewScopes() {
  const [periods, year, saved] = await Promise.all(["review-periods", "review-year", "saved-journal"]
    .map(name => loadWeeklyTestModule("src/" + name + ".ts")));
  const stats = statistics;
  const topics = await loadWeeklyTestModule("src/topic-passage.ts");
  const example = [
    { date: "2026-12-24", themes: ["日常", "相机", "散步"], diary: "睡前去桥边散步。" },
    { date: "2026-12-22", themes: ["日常", "相机", "散步"], diary: "下班去河边散步。" }
  ];
  assert.equal(topics.pairedTopic(example)[0], "散步");
  assert.equal(topics.pairedTopic(example.map(day => ({ ...day, themes: ["日常"] }))), undefined);
  const local = date => new Date(date + "T12:00:00");
  const now = local("2026-12-26");
  const plain = data => JSON.parse(JSON.stringify(data));
  const selected = (scope, date, today = now) => periods.reviewPeriod(scope, date, today);
  const live = periods.reviewCursor("recent", "2026-12-26", "2026-12-26");
  const pinned = periods.reviewCursor("recent", "2026-12-19", "2026-12-26");
  assert.equal(selected("recent", live, local("2026-12-27")).end, "2026-12-27");
  assert.equal(selected("recent", pinned, local("2026-12-27")).end, "2026-12-19");
  assert.equal(selected("recent", live, local("2027-01-02")).start, "2026-12-27");
  const recent = selected("recent", "2026-12-12");
  for (const date of ["2026-12-13", "2026-12-16", "2026-12-19"]) {
    assert.equal(periods.recentBlockEnd(date, recent.end, "2026-12-26"), "2026-12-19");
  }
  assert.equal(periods.recentBlockEnd("2026-12-01", recent.end, "2026-12-26"), "2026-12-05");
  assert.equal(periods.recentBlockEnd("2026-03-09", "2026-03-07", "2026-03-28"), "2026-03-14");
  assert.equal(periods.recentBlockEnd("2026-11-07", "2026-10-31", "2026-11-25"), "2026-11-07");
  const dates = ["2025-12-31", "2026-12-13", "2026-12-13", "2026-12-19", "2026-12-26", "2026-12-27"];
  const blocks = periods.reviewArchive(dates, recent, now);
  assert.ok(blocks.every(row => row.period.scope === "recent"));
  assert.deepEqual(plain(blocks.slice(0, 2).map(row => [row.period.start, row.days])), [["2026-12-20", 1], ["2026-12-13", 2]]);
  const annual = selected("yearly", "");
  assert.deepEqual(plain(periods.reviewArchive(dates, annual, now).map(row => [row.period.label, row.days])), [["2026 年", 3], ["2025 年", 1]]);
  assert.equal(periods.relatedDate("2025-12-31", annual), "2025.12.31");
  assert.equal(periods.relatedDate("2026-12-01", recent), "12.01");
  assert.equal(comparison.scoreComparison([4, 4], [1], "上段").text, "上段仅 1 天有自评");
  assert.doesNotMatch(comparison.scoreComparison([4], [1, 1], "上月").text, /[+−]/);
  assert.match(comparison.scoreComparison([4, 4], [1, 1], "上段").text, /2 天均分 1.0 · \+ 3.0/);
  assert.equal(comparison.scoreComparison([4], [], "上段"), null);
  const month = selected("monthly", "2026-12-01");
  const current = actions.reviewTarget(month, now);
  const previous = actions.reviewTarget(selected("monthly", "2026-11-01"), now);
  const file = new TestFile("saved.md");
  const label = (p, override, original) => actions.periodActionState(p, {
    file, kind: "ready", recordedDays: 3, source: { stats: { days: 3 } }, ...override
  }, true, {}, original);
  assert.equal(label(previous, {}).label, "已生成");
  assert.equal(label(previous, { kind: "stale" }).label, "待更新");
  assert.equal(label(previous, { kind: "stale" }).write, "更新月记");
  assert.equal(label(previous, { preview: true }).label, "待补全");
  assert.equal(label(current, {}).label, "已有预览");
  assert.equal(label(current, { kind: "stale" }).label, "预览待更新");
  const moved = label(previous, { file: null, kind: "missing" }, { file });
  assert.equal(moved.label, "原件在别处");
  assert.equal(moved.write, "另存月记");
  assert.equal(label(current, { file: null, kind: "insufficient", source: { stats: { days: 0 } } }, { file }).write, "");
  const entries = ["2026-11-30", "2026-12-01", "2026-12-06", "2026-12-07", "2026-12-26", "2026-12-27"].map(date => ({date}));
  const weeks = periods.journalGroups(entries, month);
  assert.deepEqual(plain(weeks.map(group => [group.label, group.entries.length])), [["12.21 — 12.26", 1], ["12.07 — 12.13", 1], ["12.01 — 12.06", 2]]);
  assert.deepEqual(plain(periods.journalGroups(entries, annual).map(group => group.label)), ["12 月", "11 月"]);
  const leap = stats.statsPeriod("2024", local("2024-02-29"));
  assert.equal(leap.end, "2024-02-29");
  assert.equal(comparison.previousYearPeriod(leap).end, "2023-02-28");
  assert.equal(stats.statsPeriod("2024", now).end, "2024-12-31");
  const rows = ["2025-12-31", "2026-01-10", "2026-03-31", "2026-04-01", "2026-07-01", "2026-12-28"].map(date => ({
    date, journalTitle: "散步", themes: ["河边"], mood: 4, diary: "沿着河边散步，灯亮了。", keptLines: []
  }));
  rows[1].keptLines = [{ text: "不在原文中的划线" }];
  rows[2].keptLines = [{ text: "灯亮了。" }];
  const chapters = year.yearChapters(rows, selected("yearly", "", local("2026-05-18")));
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].story.text, "灯亮了。");
  assert.equal(chapters[0].story.day.date, "2026-03-31");
  assert.equal(chapters[0].count, 2);
  assert.equal(chapters[1].end, 5);
  assert.equal(year.yearChapters(rows, annual)[3].count, 0);
  const person = name => ({ kind: "person", name });
  const events = rows.map((row, i) => ({ id: String(i), date: row.date, elements: i === 1 ? [person("小川"), person("阿川")] : [person("阿川")] }));
  const memory = { groups: [{ kind: "entity", label: "小川", members: ["person:小川", "person:阿川"] }] };
  const snapshot = { entries: rows, eventRecords: events };
  const bounds = stats.statsPeriod("2026", now);
  const data = stats.trajectoryBreakdown(snapshot, bounds, memory);
  assert.equal(data.entities.length, 1);
  assert.equal(data.entities[0].count, 4);
  const view = { plugin: { isPrivacyUnlocked: () => true }, setMode(mode) { this.mode = mode; }, render() {} };
  stats.openTrajectoryFilter(view, bounds, "entityKey", data.entities[0].key);
  assert.equal(view.mode, "trajectory");
  assert.equal(view.trajectoryView, "events");
  assert.equal(view.trajectoryQuery.dateEnd, "2026-12-26");
  const memoryModule = await loadWeeklyTestModule("src/long-memory.ts");
  assert.equal(saved.filterTrajectoryEventRecords(memoryModule.canonicalMemoryRecords(events, memory), view.trajectoryQuery).length, 4);
  stats.openTrajectoryFilter(view, bounds, "themes", "河边");
  assert.equal(view.trajectoryView, "journal");
  assert.ok(view.historyQuery.themes.has("河边"));
  assert.equal(view.historyQuery.dateStart, "2026-01-01");
  stats.openTrajectoryFilter(view, bounds, "journals");
  assert.equal(view.trajectoryView, "journal");
  assert.equal(view.historyQuery.themes.size, 0);
  assert.equal(view.historyQuery.dateStart, bounds.start);
  assert.equal(view.historyQuery.dateEnd, bounds.end);
  process.stdout.write("Review scope checks passed: live windows, gap jumps, picker states, sparse scores, grouped originals, annual excerpts, merged people and scoped links.\n");
}
await checkReviewScopes();
