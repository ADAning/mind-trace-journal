import assert from "node:assert/strict";
import { loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";

const conversation = await loadWeeklyTestModule("src/conversation.ts");
const life = await loadWeeklyTestModule("src/life-review.ts");
const sources = await loadWeeklyTestModule("src/mirror-sources.ts");
const { discoveryFingerprint } = await loadWeeklyTestModule("src/week-editor.ts");
const { inquiryFromDiscovery } = await loadWeeklyTestModule("src/period-reading.ts");
const main = await loadWeeklyTestModule("src/main.ts");
const make = (date, title, summary, status = "occurred") => ({
  id: date + title, date, filePath: "Private/" + date + ".md", time: "19:45", sessionIndex: 0, type: "experience", title, summary, status, traces: []
});
const old = make("2025-11-02", "合奏排练", "想等整首都熟了才参加。");
const now = make("2026-01-24", "合奏排练", "还没练熟，我也去了。");
const exception = make("2026-01-15", "合奏排练", "那一次却没有去，有别的安排。");
const card = make("2026-01-25", "补办借书证", "到图书馆换了借书证。");
const future = make("2026-01-26", "合奏排练", "截止后才知道的结果。");
const unlinked = make(old.date, "独处", "同日其他记录不得顺带带入。");
const noise = Array.from({ length: 82 }, (_, i) => make("2026-01-23", "在等车票" + i, "打算周末买票。", "blocked"));
const crowd = Array.from({ length: 68 }, (_, i) => make("2026-01-22", "合奏排练" + i, "顺利完成排练。"));
const descriptor = (records, filePath = "period.md") => ({
  type: "monthly", periodStatus: "complete", periodStart: "2026-01-01", periodEnd: "2026-01-25", filePath, modifiedAt: 1,
  report: { reportType: "monthly", periodEnd: "2026-01-25", summary: "报告里的旧猜测", eventSnapshot: { records } }
});
const topic = life.normalizeInquiry({ id: "q1", question: "我最近去合奏排练的想法有变化吗？", focus: "question" });
const cardQuestion = { ...topic, question: "我为什么补办借书证？" };
const unrelated = { ...topic, question: "我什么时候潜水？" };
const records = [old, ...noise, exception, card, now, ...crowd];
const selected = conversation.observationEvidenceCatalog([descriptor(records)], 4, topic);
assert.equal(selected.length, 4);
assert.ok(selected.some(e => e.date === old.date));
assert.ok(selected.some(e => e.date === now.date));
assert.ok(selected.some(e => e.date === exception.date), "密集近况不能冲掉反例");
assert.ok(selected.every(e => e.title.includes("排练")));
const cards = conversation.observationEvidenceCatalog([descriptor(records), descriptor([card], "overlap.md")], 60, cardQuestion);
assert.equal(cards.length, 1, "相同事件不因周月重叠重复计数");
assert.equal(cards[0].title, card.title);
assert.equal(cards[0].sourceReports.length, 2);
const unrelatedPool = conversation.observationEvidenceCatalog([descriptor(records)], 60, unrelated);
assert.ok(unrelatedPool.every(e => e.contextOnly));
const unsupported = { claims: [{ dimension: "行为", layer: "fact", statement: "去过潜水。", supportEvidenceRefs: [unrelatedPool[0].id] }], summary: "去过潜水", nextObservation: "无" };
assert.throws(() => conversation.parseObservation(unsupported, [descriptor(records)], undefined, unrelated), /证据引用/);
const rawRefs = [old, now].map(event => ({ id: "evidence:event:" + event.id, eventId: event.id, filePath: event.filePath, date: event.date, fingerprint: discoveryFingerprint(event) }));
const input = inquiryFromDiscovery({ text: "排练前想等到整首熟练，后来却提前去了。", evidenceDates: [old.date, now.date], evidenceRefs: rawRefs }, descriptor([]).report, "period.md", "合奏排练");
const history = { eventRecords: [...records, unlinked, future], entries: [] };
const current = descriptor(records.filter(e => e.date >= "2026-01-01"));
const origin = sources.captureInquiryOrigin(input, current, history);
const seeded = life.normalizeInquiry({ ...topic, question: input.question, origin, understanding: "我当时只是想见见朋友。" });
const reread = life.readInquiry(life.inquiryMarkdown(seeded));
assert.equal(reread.origin.sources[0].eventId, old.id);
assert.equal(reread.understanding, seeded.understanding);
assert.ok(life.inquiryMarkdown(seeded).includes("[[" + old.date + "]]"));
const bounded = sources.reportsForInquiry([current, { ...descriptor([future]), periodEnd: future.date }], history, seeded);
assert.equal(bounded.length, 1);
assert.ok(!bounded[0].report.eventSnapshot.records.some(e => e.id === future.id || e.id === unlinked.id));
assert.equal(conversation.observationEvidenceCatalog(bounded, 2, seeded).filter(e => e.fromReading).length, 2);
assert.throws(() => sources.captureInquiryOrigin(input, current, { eventRecords: [now, unlinked] }), /原来的记录/);
assert.throws(() => sources.captureInquiryOrigin(input, current, { eventRecords: [now, { ...old, status: "blocked" }] }), /原来的记录/);
assert.throws(() => sources.captureInquiryOrigin(input, { ...current, periodStatus: "partial" }, history), /原来的记录/);
assert.throws(() => sources.reportsForInquiry([{ ...current, modifiedAt: 2 }], history, seeded), /原来的记录/);
assert.throws(() => sources.applyMirrorCorrections(bounded, { excludedIds: ["event:" + old.id] }), /原来的记录/);
const memory = { query: { asOf: current.periodEnd }, coverage: {}, items: [{ id: "diary:x", text: "整篇日记不应作为上下文发送" }], constraints: [{ id: "diary:x", text: "日记全文" }], warnings: [] };
assert.doesNotMatch(sources.mirrorMemoryContext(memory), /整篇日记|日记全文/);
const quoteTest = make("2026-01-17", "散步", "出门散步。");
quoteTest.traces = [{ evidence: "是否为了逃避" }, { evidence: "散步时想去看鸟" }];
const verified = sources.reportsForInquiry([current], { eventRecords: [quoteTest], entries: [{ filePath: quoteTest.filePath, sessionIndex: 0, answerTexts: ["散步时想去看鸟。"] }] }, cardQuestion);
assert.equal(verified[0].report.eventSnapshot.records[0].traces.length, 1);
assert.equal(verified[0].report.eventSnapshot.records[0].traces[0].evidence, "散步时想去看鸟");

// A single fixed response exercises question → selection → generation → validation → saved evidence identity.
const evidence = conversation.observationEvidenceCatalog(bounded, 60, seeded);
const [before, after] = [old, now].map(event => evidence.find(e => e.date === event.date).id);
const model = { summary: "两次排练给出了不同回答。", nextObservation: "当时是什么吸引你去的？",
  claims: [{ dimension: "行为", layer: "fact", statement: "还未练熟也去了。", supportEvidenceRefs: [before, after],
    counterEvidenceRefs: [evidence.find(e => e.date === exception.date).id] }],
  mirror: { comparisons: [{ statement: "还未练熟也去了。", before: old.summary, now: now.summary, beforeRefs: [before], nowRefs: [after] }], suggestions: [] } };
let calls = 0;
let snapshot;
const files = new Map([...history.eventRecords.map(e => e.filePath), current.filePath].map(path => [path, new TestFile(path)]));
const host = { app: { vault: { getAbstractFileByPath: path => files.get(path) } }, settings: {},
  isPrivacyUnlocked: () => true, assertOperational() {}, emitMetricsChanged() {}, refreshJournalViews() {},
  historyIndex: { load: async () => history },
  querySharedMemory: async query => { assert.equal(query.asOf, "2026-01-25"); return memory; },
  observationRepository: { list: async () => [], save: async (_settings, value) => { snapshot = value; return { snapshot }; } },
  createProvider: () => ({ generate: async messages => {
    calls++;
    const sent = messages.map(m => m.content).join("\n");
    assert.ok(sent.includes(before) && sent.includes(after) && sent.includes("从回顾选中"));
    assert.doesNotMatch(sent, /截止后才知道|同日其他记录|整篇日记|日记全文|在等车票|补办借书证|报告里的旧猜测|Private\//);
    return JSON.stringify(model);
  } })
};
await main.default.prototype.generateSelfObservation.call(host, [current], null, seeded);
assert.equal(calls, 1);
assert.equal(snapshot.evidence.length, 3);
assert.equal(snapshot.analysis.mirror.comparisons.length, 1);
assert.equal(snapshot.inquiry.understanding, seeded.understanding);
assert.equal(snapshot.journalSources.some(source => source.filePath === old.filePath), true);
assert.equal(snapshot.journalSources.some(source => source.filePath === future.filePath), false);
await assert.rejects(main.default.prototype.generateSelfObservation.call({ ...host, isPrivacyUnlocked: () => false }, [current], null, seeded), /解锁/);
files.get(current.filePath).stat.mtime++;
await assert.rejects(main.default.prototype.generateSelfObservation.call(host, [current], null, seeded), /报告已变化/);
assert.equal(calls, 1);
process.stdout.write("Mirror inquiry checks passed: question selection, temporal contrast, source continuity, privacy, cutoff, correction and single-request persistence.\n");

// Exercise the reader's actual modal boundary using a saved monthly Markdown note.
// Capture only the modal draft. No submit, model request, workspace change or write is permitted.
const ui = await loadWeeklyTestModule("src/inquiry-ui.ts");
const storage = await loadWeeklyTestModule("src/weekly-report.ts");
const reader = await loadWeeklyTestModule("src/saved-weekly-report-view.ts");
const saved = await loadWeeklyTestModule("src/saved-journal.ts");
const period = { type: "monthly", status: "complete", start: "2026-01-01", end: "2026-01-31" };
const monthlyRecords = [exception, now].map((event, index) => ({
  ...event, id: "event-" + index, arguments: [{ role: "related", label: "活动", entity: { kind: "activity", name: "合奏排练" } }], relations: [], elements: []
}));
const noticings = life.monthlyNoticings([{ text: "有一次没去，后来参加了。", eventRefs: ["E001", "E002"] }], monthlyRecords, period);
const stats = { days: 2, sessions: 2, activeWeeks: 2, mood: 3, energy: 3, stress: 3 };
const shell = { period, comparisonPeriod: { start: "2025-12-01", end: "2025-12-31" }, stats, previousStats: stats, weekStats: [], events: { records: monthlyRecords, nodes: [] }, entries: [] };
const note = storage.monthlyReportMarkdown(shell, { schemaVersion: 6, contentDesign: 2, summary: "排练的两天。", arc: [], moments: [], continuities: [], shifts: [], callbacks: [], openEnds: [], noticings });
const monthlyReport = reader.parseSavedReport(note, saved.parseFrontmatter(note));
const reportFile = new TestFile("monthly.md");
const launch = inquiryFromDiscovery(monthlyReport.noticings[0], monthlyReport, reportFile.path, "合奏排练");
let modal;
ui.InquiryQuestionModal.prototype.open = function() { modal = { previous: this.previous }; };
const modalHost = { isPrivacyUnlocked: () => true, isProviderConfigured: () => true, assertOperational() {},
  app: { vault: { getAbstractFileByPath: () => reportFile, cachedRead: async () => note } },
  historyIndex: { load: async () => ({ eventRecords: monthlyRecords }) } };
await ui.openReportInquiry(modalHost, launch);
assert.equal(modal.previous.question, launch.question);
assert.deepEqual(Array.from(modal.previous.origin.evidenceDates), [exception.date, now.date]);
const thoughtFromReview = { question: "我想再看看这两次有什么不同？", thought: "那天是朋友先约我的。", onSubmit: () => assert.fail("打开时不应提交") };
const originalOrigin = modal.previous.origin;
modal = null;
await ui.openReportInquiry(modalHost, launch, thoughtFromReview);
assert.equal(modal.previous.question, thoughtFromReview.question);
assert.equal(modal.previous.understanding, thoughtFromReview.thought);
assert.deepEqual(modal.previous.origin, originalOrigin, "写下个人想法后仍沿用原报告的范围");
modal = null;
await ui.openReportInquiry({ ...modalHost, historyIndex: { load: async () => ({ eventRecords: [monthlyRecords[0]] }) } }, launch);
assert.equal(modal, null, "原来源失效时不带入镜子");
process.stdout.write("Mirror dialog checks passed: saved month to editable question, both verified sources, and stale-origin refusal.\n");
