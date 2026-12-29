import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const [
  { default: Plugin }, { JournalView }, { createDraft }, { feedbackRule }, { reviseMemory },
  { followUpMaterials }, { ReportCoordinator }, { sharedHistorySearch }, { historyRequest },
  { applyMirrorCorrections }, { applyReportMemoryConstraints }, { monthReview }
] = await Promise.all(["main", "journal-view", "defaults", "reading-feedback", "shared-memory",
  "follow-up-context", "report-coordinator", "shared-memory-ui", "history-reading", "mirror-sources", "document-memory", "month-review"]
  .map(name => loadWeeklyTestModule("src/" + name + ".ts")));

// One day per file, with the answer deliberately richer than the diary.
// Only the manual reader can search the answer that wasn't in the summary.
function event(id, date, title, summary, elements = [], traces = []) {
  return { id, date, title, summary, elements, time: "20:00", filePath: "private/" + date + ".md",
    sessionIndex: 0, eventIndex: 0, type: "interaction", status: "occurred",
    traces: traces.map(kind => ({ kind })) };
}
function pluginFor(records) {
  const plugin = new Plugin();
  const entries = records.map(e => {
    const entry = { id: "day-" + e.id, filePath: e.filePath, date: e.date, time: e.time, sessionIndex: 0,
      diary: e.summary, themes: [], fields: [], events: [e] };
    Object.defineProperty(entry, "answerTexts", { value: [e.summary + "未摘录的藏书票原话。"] });
    return entry;
  });
  const snapshot = { entries, eventRecords: records, ignoredFiles: 0 };
  plugin.app = { vault: { getMarkdownFiles: () => [], getAbstractFileByPath: () => null },
    metadataCache: { getFileCache: () => null } };
  plugin.historyIndex = { version: 1, snapshot, load: async () => snapshot };
  plugin.isPrivacyUnlocked = () => true;
  plugin.createProvider = () => assert.fail("local recall must not request a provider");
  return plugin;
}
const ref = e => ({ eventId: e.id, date: e.date });
const ids = result => Array.from(result.items, m => m.id);
const today = "2026-05-15", yesterday = "2026-05-14";
const people = [{ kind: "person", name: "阿桐" }];
const prior = event("cover", yesterday, "封面", "阿桐看过封面没说话，我担心她不认可我的插画。", people, ["thought", "emotion"]);
const early = event("proposal", "2026-05-13", "提案", "阿桐合上画册时，我以为她不理解我的想法。", people, ["thought"]);
const other = event("snack", "2026-05-12", "小吃", "阿桐寄来一盒薄荷糖。", people);
const present = event("same", today, "同日", "阿桐解释了误会，同日密文。", people);
const future = event("future", "2026-05-16", "次日", "阿桐解释了误会，未来密文。", people);
const host = pluginFor([other, early, prior, present, future]);
const draft = createDraft(host.settings);
const answer = "阿桐解释了之前那次误会，我们聊开了。";
draft.answers = [{ kind: "core", question: draft.coreQuestions[0], answer }];
draft.entryDate = today;
draft.step = draft.coreQuestions.length + 1;
host.draft = draft;
host.setDraft = async value => { assert.equal(value, draft); };
const view = Object.create(JournalView.prototype);
Object.assign(view, { plugin: host, leaf: { view }, busy: false, render: () => {}, sessionCallbackCount: 0 });
const purposes = ["follow-up", "journal"];
const written = () => Promise.all(purposes.map(purpose => view.recallJournalMemory(draft, purpose)));
const contexts = () => Promise.all(purposes.map(purpose => host.sharedMemoryContext({
  purpose, text: answer, asOf: today, beforeDate: today, recentDays: 7, historyDays: 365, limit: 12
})));
const [followUp, journal] = await written();
assert.deepEqual(ids(followUp), ids(journal), "writing and asking must see the same lead-in");
assert.deepEqual(ids(journal).slice(0, 2).sort(), ["event:cover", "event:proposal"]);
assert.ok(journal.items.every(m => m.sources.every(s => s.date < today)));
assert.ok(journal.items.every(m => m.use !== "mention"));
const callbacks = { history: [], now: new Date(today + "T21:00:00") };
const { candidates } = followUpMaterials(followUp, callbacks);
assert.ok(candidates.some(c => c.sourceId === "event:cover"));
assert.ok(!candidates.some(c => c.sourceId === "event:snack"), "a shared person does not license a callback");
const byName = await host.querySharedMemory({ ...followUp.query, text: "下午碰见了阿桐。" });
assert.equal(followUpMaterials(byName, callbacks).candidates.length, 0);
const second = event("other-person", "2026-05-13", "交谈", "我以为阿禾不理解我的话。", [{ kind: "person", name: "阿禾" }], ["thought"]);
const twoPeople = pluginFor([prior, second]);
const mentions = async text => {
  const found = await twoPeople.querySharedMemory({ ...followUp.query, text });
  return Array.from(followUpMaterials(found, callbacks).candidates, candidate => candidate.sourceId);
};
assert.deepEqual(await mentions("河边遇见阿禾。阿桐说我误会她了。"), ["event:cover"]);
assert.deepEqual(await mentions("阿桐来散步。\n阿禾解释了一下。"), ["event:other-person"]);
assert.deepEqual(await mentions("阿禾和阿桐一起解释了一下。"), [], "do not guess whose earlier issue was resolved");

// Run the actual prompts and response parsers. No network, repair or memory-only request.
const calls = [];
host.createProvider = () => ({ generate: async (messages, purpose) => {
  calls.push(purpose);
  const body = messages[1].content;
  assert.match(body, /不认可我的插画/);
  assert.doesNotMatch(body, /同日密文|未来密文|藏书票|private\/|\.md|event:cover/);
  if (purpose === "follow-up") return JSON.stringify({ continue: true, question: "聊开后，你有什么感受？", usedCandidateId: null });
  assert.equal(purpose, "journal");
  return JSON.stringify({ diary: answer, events: [], facets: [], themes: ["交流"], insights: [] });
} });
await view.decideFollowUp(draft);
assert.equal(draft.pendingQuestion, "聊开后，你有什么感受？");
await view.generateEntryContent(draft);
assert.equal(draft.generated.diary, answer);
assert.deepEqual(calls, ["follow-up", "journal"]);

const mirror = async () => {
  const memory = await host.querySharedMemory({ purpose: "mirror", asOf: today, text: "阿桐",
    requiredIds: ["event:cover", "event:snack"] });
  const descriptors = [{ filePath: "report.md", report: { eventSnapshot: { records: [prior, other] } } }];
  return JSON.stringify(applyMirrorCorrections(applyReportMemoryConstraints(descriptors, memory), memory));
};
const quietMirror = async () => {
  const snapshot = await mirror();
  assert.doesNotMatch(snapshot, /不认可我的插画/, "the original report must not bypass a pause or correction");
  assert.match(snapshot, /薄荷糖/, "a separate event with the same person remains readable");
};
host.readingFeedback = [feedbackRule("apart", [ref(early), ref(prior)])];
for (const result of await written()) {
  assert.equal(ids(result).filter(id => ["event:cover", "event:proposal"].includes(id)).length, 1);
}
host.readingFeedback = [feedbackRule("pause", [ref(prior)])];
for (const context of await contexts()) assert.doesNotMatch(context, /不认可我的插画/);
await quietMirror();
const local = sharedHistorySearch(await host.sharedMemorySnapshot(today), "阿桐", today);
const selected = local.candidates.find(c => c.excerpt.includes("不认可我的插画"));
assert.ok(selected, "pause does not erase a passage from deliberate local history search");
const payload = historyRequest("找阿桐", [selected])[1].content;
assert.match(payload, /不认可我的插画/);
assert.doesNotMatch(payload, /薄荷糖|合上画册|private\/|event:cover/);
host.readingFeedback = [];
const original = (await host.sharedMemorySnapshot(today)).items.find(m => m.id === "event:cover");
const unedited = host.sharedMemory;
for (const status of ["confirmed", "resolved"]) {
  host.sharedMemory = reviseMemory(unedited, original, {
    text: "阿桐确认过装帧尺寸。", status
  }, 0, new Date(yesterday + "T21:00:00"));
  const review = { purpose: "weekly", text: "阿桐", asOf: today, currentPeriodStart: today };
  for (const context of [...await contexts(), await host.sharedMemoryContext(review)]) {
    assert.match(context, /确认过装帧尺寸/);
    assert.doesNotMatch(context, /不认可我的插画/, "a correction must also replace the containing diary and quote");
  }
  const checked = await host.querySharedMemory(review);
  assert.ok(checked.reviewEvidence.every(r => !r.excerpt.includes("不认可我的插画") || checked.blockedEvidenceIds.includes(r.id)),
    "a replaced source must not return through historical report evidence");
  await quietMirror();
}
assert.match(prior.summary, /不认可我的插画/, "projections must leave the original event untouched");
const stale = (await written())[0];
host.historyIndex.version++;
assert.throws(() => host.assertSharedMemoryCurrent(stale), /日记/, "do not accept a response grounded in an invalidated index");
host.preferences = [{ date: yesterday, text: "问题短一点" }];
host.settings.historyDays = 0;
host.historyIndex.load = () => assert.fail("disabled history must not be read");
for (const result of await written()) {
  assert.deepEqual(Array.from(result.items, m => m.kind), ["preference"]);
  assert.equal(result.coverage.recentDays + result.coverage.baselineDays, 0);
}
assert.deepEqual(calls, ["follow-up", "journal"]);

// The names and language of a task can change completely across periods.
// Follow the curated edge once. A second thread and a future result stay out.
const first = event("initial", "2026-04-27", "提交申请", "提交了北岸工坊的申请。");
const decoy = event("rent", "2026-05-10", "提交申请", "交了公租房材料。");
const anchor = event("arrival", "2026-05-12", "拆封", "收到镀金证书。");
const distant = event("unrelated", "2026-04-07", "乘车", "搭夜班火车去河谷。");
const after = event("later", "2026-06-02", "落款", "牌匾挂上去了。");
const reports = pluginFor([first, decoy, anchor, distant, after]);
const coordinator = new ReportCoordinator(reports);
const threads = [
  { id: "t1", title: "报名进度", eventIds: [first.id, anchor.id, after.id] },
  { id: "t2", title: "旅行往事", eventIds: [first.id, distant.id] }
];
for (const monthly of [false, true]) {
  const purpose = monthly ? "monthly" : "weekly";
  const start = monthly ? "2026-05-01" : "2026-05-11", end = monthly ? "2026-05-31" : "2026-05-17";
  const query = { purpose, asOf: end, currentPeriodStart: start, recentDays: monthly ? 31 : 7,
    historyDays: 365, anchorIds: [anchor.id], text: anchor.title };
  reports.longMemory = { ...reports.longMemory, threads: [] };
  assert.equal((await reports.querySharedMemory(query)).items.length, 0);
  reports.longMemory = { ...reports.longMemory, threads };
  const recalled = await reports.querySharedMemory(query);
  assert.deepEqual(ids(recalled), ["event:initial"]);
  assert.ok(recalled.reviewEvidence.some(r => r.eventId === first.id));
  const source = { period: { type: purpose, start, end }, events: { records: monthly ? [decoy, anchor] : [anchor] },
    comparisonEvents: { records: [first] }, entries: [] };
  const context = await coordinator.buildReportMemory(source, monthly);
  assert.match(context, /北岸工坊/, "the report coordinator must supply its current event anchors");
  assert.doesNotMatch(context, /河谷|挂上去了|镀金证书/);
  if (monthly) {
    const { priors } = monthReview(source);
    assert.equal(priors.size, 1);
    const prior = priors.get("P001");
    assert.equal(prior.prior.eventId, first.id);
    assert.deepEqual(Array.from(prior.targets), ["E002"], "the explicit anchor outranks an unrelated matching title");
  }
  assert.equal((await reports.querySharedMemory({ ...query, historyDays: 7 })).items.length, 0);
  reports.readingFeedback = [feedbackRule("apart", [ref(first), ref(anchor)])];
  assert.equal((await reports.querySharedMemory(query)).items.length, 0, "a split outranks a prior thread");
  reports.readingFeedback = [];
}
process.stdout.write("Unified recall passed: shared journal context, quiet use, corrected evidence, manual selection, cross-period anchors and single-request generation.\n");
