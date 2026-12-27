import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";
const { JournalRepository } = await loadWeeklyTestModule("src/storage.ts");
const { parseFrontmatter } = await loadWeeklyTestModule("src/saved-journal.ts");
const { WeeklyReportRepository } = await loadWeeklyTestModule("src/weekly-report.ts");
const { ReportCoordinator } = await loadWeeklyTestModule("src/report-coordinator.ts");
const { trialWeek, regeneratedMarkdown, reportRegenerationTarget, prepareReportRegeneration } = await loadWeeklyTestModule("src/report-regeneration.ts");
const { parseSavedReport } = await loadWeeklyTestModule("src/saved-weekly-report-view.ts");
const { createReviewState } = await loadWeeklyTestModule("src/review-engine.ts");
const { parseWeeklyReport } = await loadWeeklyTestModule("src/conversation.ts");
const { verifyDiscovery } = await loadWeeklyTestModule("src/week-material.ts");
const { attachWeekHistory } = await loadWeeklyTestModule("src/month-source.ts");
const { projectDocumentMemory } = await loadWeeklyTestModule("src/document-memory.ts");
const { projectMemory } = await loadWeeklyTestModule("src/shared-memory.ts");
const files = new Map();
let writes = 0;
const add = (path, body) => {
  const file = new TestFile(path, parseFrontmatter(body));
  file.body = body;
  files.set(path, file);
  return file;
};
const app = { metadataCache: { getFileCache: f => ({ frontmatter: f.frontmatter }) }, vault: {
  getAbstractFileByPath: path => files.get(path) ?? null, getMarkdownFiles: () => [...files.values()],
  create: async (path, body) => { writes++; return add(path, body); },
  read: async f => f.body, cachedRead: async f => f.body,
  process: () => { throw Error("unexpected write"); }
}};
const settings = { pathSchemaVersion: 2, rootFolder: "Mind Trace", reportFolder: "报告", journalFolder: "日记", weeklyReportMinimumDays: 5,
  weeklyReportExperience: { readingDensity: "compact", callbackRange: "previous-week" } };
const diary = new JournalRepository(app);
diary.ensureFolder = async () => {};
const examples = [
  [7, "练完整首再去", "我打算练完整首再去乐团排练。", "planned"],
  [8, "选好课程", "选好课程了，还在等名额。", "ongoing"],
  [9, "准备换路", "下次打算换条路去乐团。", "planned"],
  [10, "过桥", "走过了木桥。"],
  [11, "早晨出门", "今天出门很早。"],
  [12, "绕远路", "换了条路，试过反而更慢。"],
  [13, "换回原路", "换回原路。朋友说车票涨价，我想到该省钱了。"],
  [14, "第一次去乐团排练", "曲子还没练完，我去参加了乐团排练。"],
  [14, "晚餐", "回家吃了一碗番茄面。"]
];
for (const day of new Set(examples.map(row => row[0]))) {
  const events = examples.filter(row => row[0] === day).map(([, title, summary, status]) => ({
    type: "experience", id: "event-fiction-" + examples.findIndex(row => row[1] === title), title, summary, status: status ?? "occurred",
    traces: [{ kind: "thought", layer: "self_report", certainty: "stated", text: summary, evidence: summary }],
    arguments: [{ role: "related", label: "活动", entity: { kind: "activity", name: title } }], relations: []
  }));
  const body = events.map(e => e.summary).join(" ");
  await diary.save({ ratings: { mood: 3, energy: 4, stress: 2 }, answers: [{ question: "问题里的假设不外发", answer: body + "只在问答的末尾。" }] },
    { diary: body, events, insights: [], facets: [], themes: ["生活"] }, settings, new Date(2026, 8, day - 1, 20));
}
const repo = new WeeklyReportRepository(app);
const period = { type: "weekly", start: "2026-09-07", end: "2026-09-13", status: "complete" };
const controller = new AbortController();
const host = { app, settings, weeklyReportRepository: repo, assertOperational() {}, isPrivacyUnlocked: () => true,
  isProviderConfigured: () => true, reviewState: createReviewState(new Date(2026, 8, 20)) };
host.reportCoordinator = new ReportCoordinator(host);
const source = await repo.collect(period);
assert.equal(source.eventCoveredSessions, 7);
await host.reportCoordinator.prepareWeeklySource(source);
const refs = source.reviewInput.evidenceCatalog.filter(e => e.source === "event");
const event = i => {
  const record = [...source.events.records, ...source.comparisonEvents.records].find(e => e.title === examples[i][1]);
  return { date: record.date, text: record.summary, evidenceIds: [refs.find(e => e.eventId === record.id).id] };
};
const response = {
  headline: "第一次走进排练室", summary: "试了几条去乐团的路，最后还是从熟悉的桥上走过去。周日终于和大家合奏了。",
  chapters: [
    { title: "还是走老路", synopsis: "这周换了一次路线，又走了回来。", eventSequence: [2,3,4,5,6].map(event).reverse() },
    { title: "一首没有练完的曲子", synopsis: "琴谱还有几页没练，人已经坐进了排练室。",
      eventSequence: [{ ...event(7), quote: "还没练完" }],
      callback: { confidence: "confirmed", type: "outcome", bridge: "乐团排练", text: "上周想等练完整首再参加。这次曲子还有几页，合奏已经开始了。", previousEvidenceIds: event(0).evidenceIds, currentEvidenceIds: event(7).evidenceIds } },
    { title: "报名的进度", synopsis: "课程已经选好。", eventSequence: [{ ...event(1), text: "已经报名成功" }] }
  ],
  sideNotes: [{ ...event(8), quote: "问题里的假设" }],
  timeHandoff: { carryForward: [{ ...event(1), text: "明天选择课程" }] }
};
const parse = (raw = response, options = source) => parseWeeklyReport(JSON.stringify(raw), period, options, true);
const story = parse();
assert.equal(story.chapters[0].eventSequence.length, 4);
assert.equal(story.chapters[0].eventSequence[0].date, event(2).date);
assert.ok(story.chapters[0].eventSequence.some(e => e.text.includes("反而更慢")));
assert.match(story.chapters[0].eventSequence.at(-1).text, /朋友说车票涨价，我想到/);
assert.equal(story.chapters[1].eventSequence[0].quote, "还没练完");
assert.equal(story.sideNotes[0].quote, "");
assert.match(story.chapters[2].eventSequence[0].text, /等名额/);
assert.equal(story.timeHandoff.carryForward.length, 0);
const discovery = story.chapters[1].callback;
assert.ok(await verifyDiscovery(app, discovery));
assert.equal(discovery.evidenceRefs.length, 2);
const historical = () => ({ period, sharedMemory: { reviewEvidence: [discovery.evidenceRefs[0]],
  items: [{ sources: [{ id: "event:" + discovery.evidenceRefs[0].eventId }] }] } });
const earlier = historical();
assert.equal(await attachWeekHistory(app, earlier), false);
assert.equal(earlier.weekHistory.length, 1);
assert.equal(earlier.sharedMemory.documentVersions[0].path, discovery.evidenceRefs[0].filePath);
assert.equal(parse(response, { ...source, comparisonEvents: null, weekHistory: earlier.weekHistory }).chapters[1].callback.text, discovery.text);
assert.equal(parse(response, { ...source, comparisonEvents: null, answerTextsByDate: undefined }).chapters[1].callback, null);
assert.equal(parse(response, { ...source, answerTextsByDate: new Map() }).chapters[1].eventSequence[0].quote, "");
assert.equal(parse(response, { ...source, reviewPreferences: { topicAnalysisDepth: "off" } }).chapters[1].callback, null);
const unsupported = structuredClone(response);
unsupported.chapters[1].callback.bridge = "图书馆";
assert.equal(parse(unsupported).chapters[1].callback, null);
assert.equal(parse(response, { ...source, sharedMemory: { blockedEvidenceIds: event(0).evidenceIds } }).chapters[1].callback, null);
const stale = structuredClone(response);
stale.chapters[1].callback.previousEvidenceIds.push("missing-id");
assert.equal(parse(stale).chapters[1].callback, null);
const relation = structuredClone(response);
relation.chapters[1].threadId = "same-person";
const personOnly = records => ({ records: records.map(e => ({ ...e, arguments: [{ entity: { kind: "person", name: "王老师" } }] })) });
const people = { ...source, events: personOnly(source.events.records), comparisonEvents: personOnly(source.comparisonEvents.records),
  reviewInput: { ...source.reviewInput, threadCandidates: [{ id: relation.chapters[1].threadId, mentionEvidenceIds: discovery.evidenceIds }] } };
relation.chapters[1].callback.bridge = "王老师";
assert.equal(parse(relation, people).chapters[1].callback, null);
relation.chapters[1].callback.bridge = "乐团排练";
assert.ok(parse(relation, people).chapters[1].callback);
const old = { ...source, reviewInput: { ...source.reviewInput, evidenceCatalog: source.reviewInput.evidenceCatalog.map(e => e.id === event(0).evidenceIds[0] ? { ...e, date: "2026-06-01" } : e) } };
assert.equal(parse(response, old).chapters[1].callback, null);
const snapshot = { entries: [...source.entries, ...source.comparisonEntries], eventRecords: [...source.events.records, ...source.comparisonEvents.records] };
const memory = data => projectDocumentMemory([{ path: "week.md", generatedAt: period.end, report: story }], data, projectMemory(data, {}, {}, [], period.end), period.end);
assert.equal(memory(snapshot)[0].status, "active");
const declined = projectDocumentMemory([{ path: "week.md", generatedAt: period.end, report: story }], snapshot,
  projectMemory(snapshot, {}, {}, [], period.end), period.end, [{ id: discovery.id, feedback: { value: "rejected" } }]);
assert.equal(declined[0].status, "rejected");
assert.equal(memory({ ...snapshot, eventRecords: source.events.records })[0].status, "needs-review");
const changed = structuredClone(snapshot);
changed.eventRecords.at(-1).traces[0].text = "内容已变化";
assert.equal(memory(changed)[0].status, "needs-review");

const startWrites = writes;
let repair = false;
host.createProvider = () => ({ generate: async (messages, mode) => {
  assert.doesNotMatch(messages[1].content, /问题里的假设不外发|只在问答的末尾/);
  assert.match(messages[1].content, /本人原话/);
  return repair && mode !== "repair" ? "bad" : JSON.stringify(response);
} });
const trial = await trialWeek(host, period.end, controller.signal);
assert.equal(trial.requests, 1);
assert.equal(trial.original, "");
const partial = await trialWeek({ ...host, weeklyReportRepository: { find: () => null,
  collect: async () => ({ ...await repo.collect(period), eventMissingSessions: [{ eventState: "missing" }] }) } }, period.end, controller.signal);
assert.equal(partial.missing, 1);
assert.equal(partial.backfills, 0);
assert.equal(partial.requests, 1);
assert.equal(writes, startWrites);
const path = "Mind Trace/报告/周报/" + period.start + "--" + period.end + ".md";
const saved = add(path, regeneratedMarkdown(trial.rendered, "留在周记里的批注", "one"));
assert.equal(reportRegenerationTarget(path, saved.body).outdated, false);
assert.equal(reportRegenerationTarget(path, saved.body.replace("weekly-story-1", "2026-11-16")).outdated, true);
const result = parseSavedReport(saved.body, saved.frontmatter);
assert.ok(await verifyDiscovery(app, result.chapters[1].callback));
repair = true;
const next = await trialWeek(host, period.end, controller.signal);
assert.equal(next.repairs, 1);
assert.equal(next.original, saved.body);
const draft = await prepareReportRegeneration(host, path, controller.signal);
assert.equal(draft.report.chapters[1].callback.text, discovery.text);
assert.match(draft.notes, /批注/);
assert.equal(writes, startWrites);
if (process.env.MT_WEEK_FIXTURE) await writeFile(process.env.MT_WEEK_FIXTURE, JSON.stringify([...files.values()].map(f => [f.path, f.body])));
controller.abort();
await assert.rejects(trialWeek(host, period.start, controller.signal), /取消/);
await assert.rejects(trialWeek({ ...host, isPrivacyUnlocked: () => false }, period.start, new AbortController().signal), /解锁/);
// A Sunday preview and a completed week have the same dates. The explicit state wins.
// Exercise the full local save path with the existing fixture provider and an in-memory Vault.
const format = await loadWeeklyTestModule("src/report-format.ts");
const versions = await loadWeeklyTestModule("src/file-versions.ts");
const { ReportDelivery } = await loadWeeklyTestModule("src/report-delivery.ts");
const sundayPreview = { ...period, status: "partial" };
const previewText = regeneratedMarkdown(trial.rendered.replace("period-status: complete", "period-status: partial"), "周日的补记", "two");
const setSaved = text => {
  saved.body = text;
  saved.frontmatter = parseFrontmatter(text);
  saved.stat.mtime++;
};
setSaved(previewText);
assert.ok(format.unchangedPreview(saved.body));
assert.equal(format.unchangedPreview(saved.body.replace("周日的补记", "周一的修改")), false);
const pipeline = new ReportCoordinator(host);
assert.equal((await pipeline.weeklyReportStatus(sundayPreview)).source.period.status, "partial");
const pending = await pipeline.weeklyReportStatus(period);
assert.equal(pending.source.period.status, "complete");
assert.equal(pending.kind, "stale");
assert.equal(pending.preview, true);
assert.equal(pending.autoComplete, true);
setSaved(previewText + "手动加的一行");
assert.equal((await pipeline.weeklyReportStatus(period)).autoComplete, false);
assert.equal((await pipeline.generateWeeklyReport(period, true, true)).kind, "stale");
assert.equal(writes, startWrites);
setSaved(previewText.replace(/^preview-revision: .*\n/m, ""));
assert.equal((await pipeline.weeklyReportStatus(period)).autoComplete, false);
setSaved(previewText);
let commits = 0;
repair = false;
app.vault.createFolder = async () => {};
app.vault.process = async (file, apply) => { assert.equal(file, saved); setSaved(apply(file.body)); };
const fresh = new ReportCoordinator({ ...host, commitReportState: async () => { commits++; }, emitMetricsChanged() {} });
const delivery = new ReportDelivery({
  ...host, reportCoordinator: fresh, settings: { ...settings, weeklyReportAutoGenerate: true },
  weeklyReportStatus: input => fresh.weeklyReportStatus(input), generateWeeklyReport: (...args) => fresh.generateWeeklyReport(...args),
  monthlyReportStatus: async input => ({ kind: "insufficient", period: input })
}, () => new Date(2026, 8, 14, 10));
await delivery.check();
assert.equal(delivery.states.weekly.kind, "ready", delivery.states.weekly.message);
assert.equal(saved.frontmatter["period-status"], "complete");
assert.equal(format.personalReportNotes(saved.body).includes("周日的补记"), true);
assert.equal(format.unchangedPreview(saved.body), false);
assert.equal(commits, 1);
const backup = [...files.values()].find(f => f.frontmatter["mind-trace-backup"]);
assert.equal(versions.parseVersionMarkdown(backup.body).content, previewText);
delivery.invalidate();
await delivery.check();
assert.equal(commits, 1, "completed reports must not be overwritten on another visit");
const past = files.get(discovery.evidenceRefs[0].filePath);
past.body = past.body.replaceAll("练完整首", "练完半首");
past.stat.mtime++;
const staleHistory = historical();
assert.equal(await attachWeekHistory(app, staleHistory), true);
assert.equal(staleHistory.weekHistory.length + staleHistory.sharedMemory.items.length + staleHistory.sharedMemory.reviewEvidence.length, 0);
assert.equal(await verifyDiscovery(app, discovery), false);
files.delete(past.path);
assert.equal(await verifyDiscovery(app, discovery), false);
process.stdout.write("Week story: verified speech, turning points, source changes, opt-out, trial and regeneration passed.\n");
