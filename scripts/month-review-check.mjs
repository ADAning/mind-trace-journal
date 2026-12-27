import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";

const [convo, month, verify, storage, journals, reports, reader, generator, coordinator, review] = await Promise.all([
  "conversation", "month-review", "month-source", "storage", "saved-journal", "weekly-report",
  "saved-weekly-report-view", "generation", "report-coordinator", "review-engine"
].map(name => loadWeeklyTestModule("src/" + name + ".ts")));
const files = new Map();
const app = {
  metadataCache: { getFileCache: file => ({ frontmatter: file.frontmatter }) },
  vault: {
    getMarkdownFiles: () => [...files.values()],
    getAbstractFileByPath: path => files.get(path) ?? null,
    cachedRead: async file => file.body, read: async file => file.body,
    create: async (path, body) => {
      const file = new TestFile(path, journals.parseFrontmatter(body));
      file.body = body;
      files.set(path, file);
      return file;
    }
  }
};
const settings = { pathSchemaVersion: 2, rootFolder: "心迹测试", journalFolder: "日常", reportFolder: "报告", customInstructions: "" };
const writer = new storage.JournalRepository(app);
writer.ensureFolder = async () => {};
async function note(date, title, body, status = "occurred", name = "周末合奏") {
  const event = { id: "sample-" + date, title, summary: body, status, type: "experience",
    arguments: [{ role: "related", label: "活动", entity: { kind: "activity", name } }], relations: [],
    traces: [{ kind: "thought", layer: "self_report", certainty: "stated", text: body, evidence: body }] };
  await writer.save({ ratings: { mood: 3, energy: 3, stress: 3 }, answers: [{ question: "这是模型的提问", answer: body + " 仅在本人回答里" }] },
    { diary: body, events: [event], facets: [], insights: [], themes: [name] }, settings, new Date(date + "T20:15:00"));
}
await note("2026-07-12", "第一次看到排练邀请", "我先把合奏的时间记下了。", "planned");
await note("2026-08-22", "等练熟再去", "我原本想等整首都会了再去合奏。", "planned");
await note("2026-09-02", "约第一次合奏", "想问一下周六能不能去试试看。", "planned");
await note("2026-09-09", "去了半场", "还有两节没练会，还是先去了半场。");
await note("2026-09-11", "回家的路上", "豆花摊还亮着灯。", "occurred", "吃豆花");
await note("2026-09-18", "留在家练习", "下大雨就没去，在家拉了几段。");
await note("2026-09-24", "合奏结束", "最后一首大家一起拉完了。", "resolved");
await note("2026-10-01", "演出邀请", "这件事只能在下一月看到。");
const period = { type: "monthly", start: "2026-09-01", end: "2026-09-30", status: "complete" };
const repo = new reports.MonthlyReportRepository(app);
const source = await repo.collect(period);
const records = source.events.records;
assert.equal(source.stats.days, 5);
assert.equal(source.stats.activeWeeks, 0);
assert.equal(source.comparisonEvents.records.length, 1);
const ref = day => "E" + String(records.findIndex(e => e.date.endsWith("-" + day)) + 1).padStart(3, "0");
const route = ["02", "09", "18", "24"].map(ref);
const plain = convo.buildMonthlyReportMessages(source, settings);
assert.match(plain[1].content, /最后一首大家一起拉完了/);
assert.doesNotMatch(plain[1].content, /仅在本人回答里|这是模型的提问|这件事只能在下一月看到|我原本想等整首/);
assert.match(plain[1].content, /周末合奏 · /);
assert.equal(month.monthReview(source).priors.size, 0, "history is not broadened");
const july = await repo.collect({ ...period, start: "2026-07-01", end: "2026-07-31" });
const julyPrior = month.monthEvidence(july.events.records[0]);
const earlier = { ...source, sharedMemory: { reviewEvidence: [julyPrior], blockedEvidenceIds: [] } };
await verify.attachMonthHistory(app, earlier);
assert.equal(earlier.monthHistory.length, 1, "selected earlier evidence is not restricted to the previous month");
assert.equal(earlier.sharedMemory.documentVersions[0].path, julyPrior.filePath);
assert.match(month.monthReview(earlier).context, /2026-07-12/);
earlier.sharedMemory.items = [];
assert.equal(month.monthReview(earlier).priors.size, 0, "regeneration excludes sources only found via the report being replaced");
earlier.sharedMemory.reviewEvidence = [{...julyPrior, fingerprint: "stale"}];
await verify.attachMonthHistory(app, earlier);
assert.equal(earlier.monthHistory.length, 0);
const prior = month.monthEvidence(source.comparisonEvents.records[0]);
source.sharedMemory = { reviewEvidence: [prior], blockedEvidenceIds: [] };
source.reconstructionHints = [
  { hypothesis: "是否等整首练好才去？", eventRefs: route.slice(0, 2) },
  { hypothesis: "重复报告不能算新证据", eventRefs: [ref("09"), ref("02")] },
  { hypothesis: "事件不存在时不读取", eventRefs: ["E999"] }
];
const prompt = convo.buildMonthlyReportMessages(source, settings);
assert.match(prompt[1].content, /是否等整首练好/);
assert.match(prompt[1].content, /P001 · 2026-08-22/);
assert.doesNotMatch(prompt[1].content, /重复报告不能算新证据|事件不存在时不读取/);
assert.equal(month.monthReview({ ...source, sharedMemory: { reviewEvidence: [prior], blockedEvidenceIds: [prior.id] } }).priors.size, 0);
const arc = { label: "第一次带着琴去", observation: "两节还不会时先去了半场。下雨的周末在家练习，最后一首大家一起拉完了。", eventRefs: route, priorRef: "P001" };
const noticing = { text: "有两节没练好时去了合奏，雨天又回家独自练习。", eventRefs: [ref("09"), ref("18"), ref("09")],
  explanation: "也许能否到场跟那天的情况有关。", alternative: "也可能取决于乐曲的难度。", uncertainty: "各次排练的曲目还不清楚。" };
const raw = { summary: "第一次把没练熟的曲子带去了合奏。", arc: [arc],
  moments: [{ text: "回家路上", quote: "豆花摊还亮着灯", eventRefs: [ref("11")] }],
  noticings: [noticing, { ...noticing, eventRefs: [...noticing.eventRefs].reverse() }],
  openEnds: [{ text: "下次问问能否合奏", status: "planned", eventRefs: [ref("02")] }] };
const parse = (changes, custom = source) => convo.parseMonthlyReport(JSON.stringify({ ...raw, ...changes }), period, custom, true);
const report = parse({});
assert.equal(report.arc[0].prior.date, "2026-08-22");
assert.equal(report.arc[0].evidenceDates.length, 4);
assert.equal(report.moments[0].quote, raw.moments[0].quote);
assert.equal(report.noticings.length, 1);
assert.equal(report.noticings[0].evidenceRefs.length, 2);
assert.equal(report.openEnds.length, 0, "do not revive a completed plan");
assert.equal(parse({ arc: [{ ...arc, observation: "已经完成整场合奏", eventRefs: [ref("02")] }] }).arc.length, 0);
assert.equal(parse({ noticings: [noticing] }, { ...source, sharedMemory: { blockedEvidenceIds: [report.noticings[0].evidenceRefs[0].id] } }).noticings.length, 0);
assert.equal(parse({ arc: [arc, { ...arc, eventRefs: [...route].reverse() }] }).arc.length, 1);
assert.equal(parse({ arc: [{ ...arc, eventRefs: [ref("11")] }] }).arc[0].prior, undefined);
assert.equal(parse({ arc: [{ ...arc, priorRef: "P999" }] }).arc[0].prior, undefined);
assert.equal(parse({ moments: [{ ...raw.moments[0], quote: "这是模型的提问" }] }).moments[0].quote, "");
assert.equal(parse({}, { ...source, answerTextsByDate: new Map() }).moments[0].quote, "");
assert.equal(parse({ noticings: [{ ...noticing, eventRefs: [ref("09"), ref("11")] }] }).noticings.length, 0);
assert.throws(() => parse({ arc: [{ ...arc, eventRefs: ["E999"] }] }), /不存在/);
assert.throws(() => parse({}, { ...source, events: { records: records.map(e => e.date === "2026-09-24" ? { ...e, date: "2026-10-01" } : e) } }), /超出周期/);
const markdown = reports.monthlyReportMarkdown(source, report);
assert.ok(markdown.includes("[[" + prior.filePath.slice(0, -3) + "|2026-08-22]]"), "custom journal path in prior link");
if (process.env.MT_MONTH_FIXTURE) await writeFile(process.env.MT_MONTH_FIXTURE, JSON.stringify([
  ...[...files.values()].map(f => [f.path, f.body]), ["心迹测试/报告/月报/2026-09.md", markdown]
]));
const read = reader.parseSavedReport(markdown, journals.parseFrontmatter(markdown));
for (const fallback of ["[[2026-08-22]]", "2026-08-22"]) {
  const legacy = markdown.replace("[[" + prior.filePath.slice(0, -3) + "|2026-08-22]]", fallback);
  assert.equal(reader.parseSavedReport(legacy, journals.parseFrontmatter(legacy)).arc[0].prior.date, prior.date);
}
assert.equal(read.arc[0].prior?.date, prior.date);
assert.equal(read.arc[0].observation, arc.observation);
assert.equal(read.arc[0].eventRefs.length, 4);
assert.deepEqual([...read.arc[0].evidenceDates], ["2026-09-02", "2026-09-09", "2026-09-18", "2026-09-24"]);
assert.equal(read.noticings[0].evidenceRefs[0].id, report.noticings[0].evidenceRefs[0].id);
assert.equal(await verify.verifyMonthSource(app, read.arc[0]), true);
assert.equal(await verify.verifyMonthSource(app, read.noticings[0]), true);
const calls = [];
await generator.generateMonthlyReport({ generate: async (_messages, task) => { calls.push(task); return JSON.stringify(raw); } }, source, settings);
assert.deepEqual(calls, ["monthly-report"]);
calls.length = 0;
await generator.generateMonthlyReport({ generate: async (_messages, task) => { calls.push(task); return calls.length === 1 ? "{" : JSON.stringify(raw); } }, source, settings);
assert.deepEqual(calls, ["monthly-report", "repair"]);
const changed = files.get(read.arc[0].prior.currentRefs[0].filePath);
const previousBody = changed.body;
changed.stat.mtime++;
changed.body = changed.body.replaceAll("想问一下周六", "后来没有问周六");
assert.equal(await verify.verifyMonthSource(app, read.arc[0]), false, "the current end of a previous-month link also expires");
changed.stat.mtime++;
changed.body = previousBody;
assert.equal(await verify.verifyMonthSource(app, read.arc[0]), true);
const file = files.get(prior.filePath);
file.stat.mtime++;
file.body = file.body.replaceAll("我原本想等整首", "我并没有说要等整首");
assert.equal(await verify.verifyMonthSource(app, read.arc[0]), false);
// Last-day previews stay partial even with a full calendar date range.
const { regeneratedMarkdown, unchangedPreview } = await loadWeeklyTestModule("src/report-format.ts");
const previewText = regeneratedMarkdown(markdown.replace("period-status: complete", "period-status: partial"), "", "month-preview");
const monthFile = await app.vault.create("心迹测试/报告/月报/2026-09.md", previewText);
const autoHost = { app, settings: { ...settings, monthlyReportAutoGenerate: true, monthlyReportMinimumWeeks: 1 },
  reviewState: review.createReviewState(new Date("2026-10-01")), isProviderConfigured: () => true, monthlyReportRepository: repo,
  createProvider: () => ({ generate: () => JSON.stringify(raw) }), commitReportState: async () => {}, emitMetricsChanged() {} };
const auto = new coordinator.ReportCoordinator(autoHost);
app.vault.createFolder = async () => {};
app.vault.process = async (target, apply) => {
  target.body = apply(target.body);
  target.frontmatter = journals.parseFrontmatter(target.body);
  target.stat.mtime++;
};
assert.equal((await auto.monthlyReportStatus(period)).autoComplete, true);
monthFile.body += "编辑过的月记";
assert.equal((await auto.monthlyReportStatus(period)).autoComplete, false);
assert.equal((await auto.generateMonthlyReport(period, true, true)).kind, "stale");
monthFile.body = previewText;
assert.equal((await new coordinator.ReportCoordinator(autoHost).generateMonthlyReport(period, false, true)).kind, "ready");
assert.equal(monthFile.frontmatter["period-status"], "complete");
assert.equal(unchangedPreview(monthFile.body), false);
assert.ok([...files.values()].some(f => f.frontmatter["mind-trace-backup"] === true && f.body.includes(previewText)));
files.delete(monthFile.path);
let saved = false;
const host = { app, settings, reviewState: review.createReviewState(new Date("2026-10-01")), isProviderConfigured: () => true,
  monthlyReportRepository: repo, createProvider: () => ({ generate: () => { file.stat.mtime++; return JSON.stringify(raw); } }) };
repo.save = () => { saved = true; };
await assert.rejects(new coordinator.ReportCoordinator(host).generateMonthlyReport(period), /日记已更新/);
assert.equal(saved, false);
files.delete(read.noticings[0].evidenceRefs[1].filePath);
assert.equal(await verify.verifyMonthSource(app, read.noticings[0]), false);
process.stdout.write("Monthly report checks passed: diary-only route, weekly clues, scoped history, quotes, exceptions, references, stale sources, concurrency and repair.\n");
