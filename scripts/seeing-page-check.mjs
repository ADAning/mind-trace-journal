import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";

const [appModule, storage, journal, reports, discover, local, dates, convo, sources, historyTools] = await Promise.all(
  ["main", "storage", "saved-journal", "weekly-report", "seeing-discoveries", "seeing-local", "date-utils", "conversation", "mirror-sources", "seeing-history"]
    .map(name => loadWeeklyTestModule("src/" + name + ".ts")));
const { SeeingPage } = await loadWeeklyTestModule("src/seeing-page.ts");
for (const change of ["none", "thought", "question", "replaced", "unrelated"]) {
  const page = new SeeingPage();
  const draft = page.writing = { question: "上次怎么想的？", thought: "记得很累" };
  page.trackSubmission(draft)("inquiry");
  if (change === "thought" || change === "question") draft[change] += "补写的内容";
  if (change === "replaced") page.writing = { ...draft };
  const latest = page.writing;
  page.generated({ filePath: "one.md", inquiry: { id: change === "unrelated" ? "other" : "inquiry" } });
  assert.equal(page.writing, change === "none" ? null : latest, change);
}
const files = new Map();
const app = { metadataCache: { getFileCache: f => ({ frontmatter: f.frontmatter }) }, vault: {
  getMarkdownFiles: () => [...files.values()], getAbstractFileByPath: path => files.get(path) ?? null,
  read: async f => f.body, cachedRead: async f => f.body,
  create: async (path, body) => {
    assert.ok(!files.has(path));
    const file = new TestFile(path, journal.parseFrontmatter(body));
    file.body = body; files.set(path, file); return file;
  },
  process: async (file, change) => { file.body = change(file.body); file.stat.mtime++; }
} };
const settings = { pathSchemaVersion: 2, rootFolder: "照见体验", journalFolder: "日常", observationFolder: "过去的想法", reportFolder: "回顾" };
const writer = new storage.JournalRepository(app);
const reader = new reports.WeeklyReportRepository(app);
const repo = new reports.ObservationRepository(app);
writer.ensureFolder = repo.ensureFolder = async () => {};
const day = offset => dates.localDateString(dates.addLocalDays(new Date(), offset));
const topic = "给朋友寄明信片";
for (const [offset, title, summary, status] of [
  [-15, "等写好再寄", "原本打算等画好整套明信片再一起寄。", "planned"],
  [-3, "寄出了第一张", "今天路过邮局，先寄出了画好的第一张。", "resolved"]
]) {
  const event = { id: "note-fiction" + offset, title, summary, status, type: "experience", traces: [], relations: [],
    arguments: [{ role: "related", label: "活动", entity: { kind: "activity", name: topic } }] };
  await writer.save({ ratings: { mood: 3, stress: 3, energy: 4 }, answers: [{ question: "提问不发送", answer: summary + "没进入事件的日记私语" }] },
    { diary: summary, events: [event], insights: [], facets: [], themes: [topic] }, settings, new Date(day(offset) + "T19:30:00"));
}
const period = { type: "weekly", start: day(-20), end: day(0), status: "complete" };
const material = await reader.collect(period, false);
const history = { entries: material.entries, eventRecords: material.events.records };
const [clue] = discover.seeingDiscoveries([], history);
assert.equal(clue?.kind, "journal");
let calls = 0;
const host = { app, settings, observationRepository: repo, historyIndex: { load: async () => history }, isPrivacyUnlocked: () => true,
  assertOperational() {}, emitMetricsChanged() {}, refreshJournalViews() {}, createProvider() { throw Error("没有选择模型"); } };
const question = "我对寄明信片这件事的想法变了吗？";
const thought = "我想早点让她看到那座桥。";
const personal = await local.savePersonalThought(host, question, thought, clue);
assert.equal(personal.maturity.stage, "personal");
assert.equal(personal.generation, null);
assert.equal(personal.inquiry.understanding, thought);
assert.equal(personal.evidence.length, 2);
assert.ok(personal.filePath.startsWith("照见体验/过去的想法/"));
assert.equal(discover.seeingDiscoveries([], history, { snapshots: [personal] }).length, 0);
assert.equal(personal.analysis.claims.length, 0);
assert.equal(files.size, 3);
const first = files.get(personal.filePath).body;
assert.match(first, /# 照见/);
assert.doesNotMatch(first, /没进入事件的日记私语/);
const run = (q, h = host) => appModule.default.prototype.generateSelfObservation.call(h, [], null, q, personal);
await assert.rejects(run(personal.inquiry), /完整周记|完整的周记/);
const request = { ...personal.inquiry, includeRecent: true, selectedEvents: clue.sources };
const catalog = convo.observationEvidenceCatalog(sources.reportsForInquiry([], history, request), 60, request);
assert.equal(catalog.length, 2);
const [before, after] = [...catalog].sort((a,b) => a.date.localeCompare(b.date)).map(e => e.id);
const statement = "一开始想等整套画完，后来先寄出了一张。";
const fixture = { summary: statement, nextObservation: "这次为什么想先寄一张？",
  claims: [{ dimension: "行为", layer: "fact", statement, supportEvidenceRefs: [before, after], counterEvidenceRefs: [] }],
  mirror: { comparisons: [{ statement, before: "想等画好一整套。", now: "先寄了一张。", beforeRefs: [before], nowRefs: [after] }], suggestions: [] } };
host.createProvider = () => ({ generate: async messages => {
  calls++;
  const text = messages.map(m => m.content).join("\n");
  assert.ok(text.includes(thought) && text.includes(before) && text.includes(after));
  assert.doesNotMatch(text, /没进入事件的日记私语|提问不发送|照见体验|fingerprint|selectedEvents|note-fiction/);
  return JSON.stringify(fixture);
} });
const second = await run(request);
assert.equal(calls, 1);
assert.equal(second.sources.length, 0);
assert.equal(second.journalSources.length, 2);
assert.equal(second.inquiry.id, personal.inquiry.id);
assert.equal(second.inquiry.understanding, thought);
assert.ok(!("includeRecent" in second.inquiry) && !("selectedEvents" in second.inquiry));
assert.equal(files.get(personal.filePath).body, first);
const groups = historyTools.groupSeeingHistory(await repo.list());
assert.equal(groups.length, 1);
assert.equal(groups[0].versions.length, 2);
assert.equal(groups[0].latest.file.path, second.filePath);
if (process.env.MT_SEEING_FIXTURE) await writeFile(process.env.MT_SEEING_FIXTURE, JSON.stringify([...files.values()].map(f => [f.path, f.body])));
await assert.rejects(local.savePersonalThought(host, "", "   "), /留|写/);
await assert.rejects(local.savePersonalThought({ ...host, isPrivacyUnlocked: () => false }, question, thought), /解锁/);
const changedFile = files.get(clue.sources[0].filePath);
const { locateJournalReference } = await loadWeeklyTestModule("src/week-material.ts");
const originalQuote = clue.sources[0].text;
const quoted = { ...clue.sources[0], verifiedQuote: originalQuote };
const position = await locateJournalReference(app, quoted);
assert.equal(position?.eventIndex, 0);
assert.equal(position.original?.verifiedQuote, originalQuote);
assert.equal((await locateJournalReference(app, position.original))?.quote, originalQuote);
assert.equal(await locateJournalReference(app, { ...quoted, verifiedQuote: "已从回答删去的内容" }), null);
repo.ensureFolder = async () => { changedFile.stat.mtime++; };
await assert.rejects(local.savePersonalThought(host, question, thought, clue), /变化/);
assert.equal(files.size, 4);
assert.equal(calls, 1);
process.stdout.write("Seeing page passed: journal pair, local writing, verified opt-in, private prompts, grouped history, reload and lock.\n");

repo.ensureFolder = async () => {};
const reopening = new reports.ObservationRepository(app);
const [oneList, otherList] = await Promise.all([reopening.list(), reopening.list()]);
assert.equal(oneList.length, 2);
assert.equal(otherList.length, 2, "two views opening together must see complete history");
const file = files.get(second.filePath);
const key = second.analysis.claims[0].key;
const note = "手动另记，原文不能丢。";
file.body += "\n" + note + "\n";
const correction = "我想早点寄出去，和准备得够不够无关。";
const beforeFeedback = file.stat.mtime;
const calibrated = await repo.updateFeedback(second.filePath, key, { status: "rejected", correction }, beforeFeedback);
assert.equal(calibrated.feedback[key].correction, correction);
assert.ok(file.body.endsWith(note + "\n"));
await assert.rejects(repo.updateFeedback(second.filePath, key, { status: "confirmed" }, beforeFeedback), /其他位置/);
const open = { ...calibrated.inquiry, priorities: "让朋友早点看到", attempts: [{ id: "abc", action: "给朋友写信",
  status: "trying", signal: "寄出时间", startedAt: day(-3), reviewedAt: "", outcome: "" }] };
const edited = await repo.updateCurrentInquiry(second.filePath, open, calibrated.inquiry);
const continuation = { snapshot: edited, modifiedAt: file.stat.mtime, sources: [clue.sources[1]] };
const more = "想起收到她回信的那一天，能来回写比画得完美更好。";
const source = files.get(clue.sources[1].filePath);
const intact = file.body;
const startCount = files.size;
await assert.rejects(local.saveSeeingFollowup(host, { ...continuation, modifiedAt: file.stat.mtime - 1 }, more), /已在别处更新/);
await assert.rejects(local.saveSeeingFollowup(host, { ...continuation, sources: [{ ...clue.sources[1], fingerprint: "stale" }] }, more), /已变化/);
await assert.rejects(local.saveSeeingFollowup(host, continuation, " "), /写下/);
await assert.rejects(local.saveSeeingFollowup(host, { ...continuation, snapshot: { ...edited, inquiry: { ...edited.inquiry, status: "closed" } } }, more), /继续理解/);
let unlocked = true;
repo.ensureFolder = async () => { unlocked = false; };
await assert.rejects(local.saveSeeingFollowup({ ...host, isPrivacyUnlocked: () => unlocked }, continuation, more), /解锁/);
repo.ensureFolder = async () => { source.stat.mtime++; };
await assert.rejects(local.saveSeeingFollowup(host, continuation, more), /已变化/);
assert.equal(files.size, startCount);
repo.ensureFolder = async () => {};
const [saved, duplicate] = await Promise.allSettled([local.saveSeeingFollowup(host, continuation, more), local.saveSeeingFollowup(host, continuation, more)]);
assert.equal(saved.status, "fulfilled", saved.reason?.message);
assert.equal(duplicate.status, "rejected");
const third = saved.value;
assert.equal(files.size, startCount + 1);
assert.equal(third.maturity.stage, "personal");
assert.equal(third.inquiry.understanding, more);
assert.equal(third.inquiry.id, second.inquiry.id);
assert.equal(third.inquiry.attempts[0].action, "给朋友写信");
assert.equal(third.inquiry.priorities, open.priorities);
assert.equal(third.evidence.length, 1);
assert.equal(third.evidence[0].sourceId, clue.sources[1].eventId);
assert.equal(file.body, intact, "the previous answer and corrections remain intact");
assert.equal(files.get(personal.filePath).body, first);
assert.equal(calls, 1, "local followup did not use a provider");
await assert.rejects(local.saveSeeingFollowup(host, continuation, more), /已在别处更新/);
const latestGroup = historyTools.groupSeeingHistory(await repo.list())[0];
assert.equal(latestGroup.versions.length, 3);
assert.equal(latestGroup.latest.file.path, third.filePath);
await assert.rejects(repo.updateCurrentInquiry(second.filePath, { ...open, status: "closed" }, open), /新的回看/);
assert.equal(file.body, intact, "a stale leaf cannot alter the older question after a new visit");
const fourth = await local.saveSeeingFollowup(host, { snapshot: third, modifiedAt: latestGroup.latest.modifiedAt, sources: clue.sources }, "只留下一句补充。", false);
assert.equal(fourth.evidence.length, 0);
assert.equal(fourth.journalSources.length, 0);
assert.equal(calls, 1);
host.createProvider = () => ({ generate: async messages => {
  calls++;
  const content = messages.map(m => m.content).join("\n");
  assert.ok(content.includes(correction) && content.includes("只留下一句补充。"));
  assert.doesNotMatch(content, /没进入事件的日记私语|提问不发送|照见体验|fingerprint|selectedEvents|note-fiction|手动另记/);
  return JSON.stringify(fixture);
} });
const last = await appModule.default.prototype.generateSelfObservation.call(host, [], null,
  { ...fourth.inquiry, includeRecent: true, selectedEvents: clue.sources }, fourth);
assert.equal(calls, 2);
assert.equal(last.analysis.claims.length, 0, "do not repeat the same rejected judgment after an offline visit");
assert.doesNotMatch(last.analysis.summary, /一开始想等整套画完/);
assert.equal(last.evidence.length, 2);
assert.ok(last.evidence.every(e => e.filePath && e.fingerprint));
assert.equal(last.inquiry.id, fourth.inquiry.id);
assert.equal(historyTools.groupSeeingHistory(await repo.list())[0].versions.length, 5);
assert.equal(file.body, intact);
process.stdout.write("Seeing history round trip passed: two readers, targeted calibration, version conflict, local continuation, current evidence and corrections across versions.\n");
