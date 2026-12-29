import assert from "node:assert/strict";
import { loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";
const { seeingDiscoveries } = await loadWeeklyTestModule("src/seeing-discoveries.ts");
const { captureInquiryOrigin, reportsForInquiry, applyMirrorCorrections } = await loadWeeklyTestModule("src/mirror-sources.ts");
const { monthEvidence } = await loadWeeklyTestModule("src/month-review.ts");
const { discoveryFingerprint } = await loadWeeklyTestModule("src/week-editor.ts");
const opts = { today: "2026-04-30" };
const event = (date, title, summary, status, name = "周末合奏", kind = "activity") => ({
  date, id: date + "-" + title, filePath: "日记/" + date + ".md", time: "17:00", title, summary, status,
  arguments: [{ role: "related", entity: { kind, name } }], traces: [], type: "experience"
});
const early = event("2026-03-25", "先练一练", "我打算等整首熟了再去。", "planned");
const again = event("2026-04-13", "朋友又问起", "还有两节不会。", "occurred");
const late = event("2026-04-24", "和大家一起拉琴", "还有两节没练熟，结果还是去了。", "resolved");
const future = event("2026-05-01", "新排练", "已经完成了第二场。", "resolved");
const refs = [early, late].map(monthEvidence);
const records = [future, late, early];
const history = { entries: [], eventRecords: records };
const callback = { id: "callback-key", text: "原来想等练熟，现在还有两节不会时已经去了。", confidence: "confirmed",
  evidenceRefs: refs, evidenceDates: refs.map(r => r.date), evidenceIds: refs.map(r => r.id) };
const descriptor = { type: "weekly", periodStart: "2026-04-20", periodEnd: "2026-04-26", periodStatus: "complete", filePath: "周记.md", modifiedAt: 91,
  generatedAt: "2026-04-27", report: { reportType: "weekly", periodEnd: "2026-04-26", memoryGeneration: "batch1", chapters: [{ title: "第一次去合奏", callback }] } };
const memory = { id: "document:周记.md:batch1:callback:0", text: callback.text, status: "active", kind: "observation",
  sources: refs.map(r => ({ id: "event:" + r.eventId })), knownAt: descriptor.generatedAt };
const run = (d = [descriptor], h = history, options = {}) => seeingDiscoveries(d, h, { ...opts, ...options });
const intact = JSON.stringify([descriptor, history, memory]);
const cards = run();
assert.equal(cards.length, 1);
assert.equal(cards[0].kind, "weekly");
assert.equal(cards[0].text, callback.text);
assert.equal(cards[0].sources[0].fingerprint, discoveryFingerprint(early));
assert.equal(cards[0].input.reportMtime, 91);
assert.equal(captureInquiryOrigin(cards[0].input, descriptor, history).sources.length, 2);
assert.equal(run([descriptor, { ...descriptor, filePath: "周记副本.md" }]).length, 1);
assert.equal(run(undefined, undefined, { reviewState: { narrativeCallbacks: [{ id: callback.id, feedback: { value: "rejected" } }] } }).length, 0);
assert.equal(run(undefined, undefined, { reviewState: { rejectedClaims: [{ statement: callback.text }] } }).length, 0);
assert.equal(run(undefined, undefined, { reviewState: { rejectedClaims: [{ statement: callback.text, rejectedAt: "2026-06-01" }] } })[0].text,
  callback.text, "later feedback cannot change the historical result");
for (const status of ["paused", "needs-review", "rejected", "expired"]) {
  assert.equal(run(undefined, undefined, { memories: [{ ...memory, status }] }).length, 0);
}
const correction = { ...memory, revision: "edit", status: "confirmed", text: "只是想见见朋友。", retrievalText: callback.text };
assert.equal(run(undefined, undefined, { memories: [correction] })[0].text, correction.text);
assert.ok(!run(undefined, undefined, { memories: [{ ...correction, knownAt: "2026-05-10" }], privacyThrough: "2026-05-15" })
  .some(card => card.text === correction.text), "a newer privacy cutoff cannot add a later interpretation");
assert.equal(run(undefined, undefined, { memories: [{ ...correction, sources: [memory.sources[0]] }] }).length, 0);
const personal = { maturity: { stage: "personal" }, inquiry: { question: cards[0].question }, evidence: refs.map(r => ({ sourceId: r.eventId })) };
assert.equal(run(undefined, undefined, { snapshots: [personal] }).length, 0);
assert.equal(run([], history, { snapshots: [{ snapshot: personal }] }).length, 0);
assert.equal(run(undefined, undefined, { snapshots: [{ inquiry: { status: "resting", origin: { sources: refs } } }] }).length, 0);
assert.equal(run(undefined, undefined, { snapshots: [{ analysis: { claims: [{ key: "one", statement: callback.text }] }, feedback: { one: { status: "rejected" } } }] }).length, 0);
assert.equal(run(undefined, { eventRecords: [late] }).length, 0);
assert.equal(run(undefined, { eventRecords: [{ ...early, summary: "打算先试试。" }, late] }).length, 0);
assert.equal(run(undefined, { eventRecords: [early, early, late] }).length, 0);
assert.equal(run([{ ...descriptor, periodStatus: "partial" }])[0].kind, "journal");
assert.equal(run([{ ...descriptor, generatedAt: "2026-05-01" }])[0].kind, "journal");
const newRefs = [again, late].map(monthEvidence);
const month = { type: "monthly", filePath: "月记.md", modifiedAt: 93, periodStatus: "complete", periodStart: "2026-04-01", periodEnd: "2026-04-30",
  report: { reportType: "monthly", periodEnd: "2026-04-30", noticings: [{ text: "月初还没练会，月底先去了。", evidenceRefs: newRefs, evidenceDates: newRefs.map(r => r.date) }] } };
const monthHistory = { eventRecords: [again, late, early] };
assert.equal(run([month], monthHistory)[0].kind, "monthly");
const oldKey = e => JSON.stringify([e.date, e.time, e.title, e.summary]);
const legacy = { ...month, report: { ...month.report, eventSnapshot: { records: [again, late] }, noticings: [{ text: "旧月记里的观察。", evidenceKeys: [again, late].map(oldKey), evidenceDates: [again.date, late.date] }] } };
const older = run([legacy], monthHistory)[0];
assert.equal(older.kind, "monthly");
assert.equal(captureInquiryOrigin(older.input, legacy, monthHistory).sources.length, 2);
const week = { ...descriptor, periodStart: "2026-04-13", periodEnd: "2026-04-26", report: { ...descriptor.report, chapters: [{ title: "排练", topicInsight: { observation: "先去试了试。", evidenceRefs: newRefs, evidenceDates: [again.date, late.date] } }] } };
assert.equal(run([week, month], monthHistory).length, 1);
assert.equal(run([week], monthHistory)[0].kind, "weekly");
const local = run([])[0];
assert.equal(local.kind, "journal");
assert.equal(local.input, null);
assert.deepEqual([...local.dates], [early.date, late.date]);
assert.ok(local.text.includes(early.summary) && local.text.includes(late.summary));
assert.equal(local.sources[1].fingerprint, discoveryFingerprint(late));
assert.ok(local.question.endsWith("？"));
const plan = event("2026-04-25", "准备试一试", "明晚想去夜骑。", "planned", "夜骑");
const moved = { ...event("2026-04-26", "去了河边", "下班后去河边夜骑。", "occurred", "夜骑"), type: "action", id: "z-action" };
const nextPlan = { ...plan, id: "a-new-plan", date: moved.date, summary: "下次换个路线。" };
const days = { eventRecords: [moved, nextPlan, plan] };
assert.deepEqual([...run([], days)[0].dates], [plan.date, moved.date]);
assert.equal(run([], { eventRecords: [plan, { ...moved, summary: "在河边散步。" }] }).length, 0);
assert.equal(run([], { eventRecords: [plan, { ...moved, status: "blocked" }] }).length, 0);
assert.equal(run([], { eventRecords: [plan, { ...moved, date: plan.date }] }).length, 0);
assert.equal(run(undefined, { eventRecords: [...records, ...days.eventRecords] }).length, 2);
const later = days.eventRecords.map(e => ({ ...e, date: e.date.replace("-04-", "-05-") }));
assert.equal(run(undefined, { eventRecords: [...records, ...later] }, { today: "2026-05-28" })[0].kind, "journal");
assert.equal(run([], history, { today: "2026-05-31" }).length, 0);
assert.equal(run([], history, { today: "2026-04-23" }).length, 0);
assert.equal(run([], history, { memories: [{ id: "event:" + early.id, status: "rejected" }] }).length, 0);
for (const [kind, name] of [["person", "朋友小张"], ["place", "图书馆"], ["activity", "工作"], ["project", "任务"]]) {
  const rows = [early, late].map(e => ({ ...e, arguments: [{ entity: { kind, name } }] }));
  assert.equal(run([], { eventRecords: rows }).length, 0);
}
const different = [early, late].map((e, index) => ({ ...e, arguments: [...e.arguments, {
  role: "object", entity: { kind: "object", name: index ? "宣传单" : "场地合同" }
}] }));
assert.equal(run([], { eventRecords: different }).length, 0, "different objectives are not a single outcome");
const original = "原本觉得一周内没法排完。";
const corrected = { ...early, traces: [{ kind: "thought", text: original, evidence: original }] };
assert.equal(run([], { eventRecords: [late, corrected] })[0].sources[0].text, early.summary);
assert.equal(run([], { eventRecords: [late, corrected], entries: [{ filePath: early.filePath, answerTexts: [original] }] })[0].sources[0].text, original);
const staleWeek = { ...descriptor, report: { ...descriptor.report, chapters: [{ title: "旧周记", callback: { ...callback,
  evidenceRefs: refs.map(r => ({ ...r, fingerprint: "stale" })) } }] } };
assert.equal(run([staleWeek, descriptor])[0].title, "第一次去合奏");
const rows = ["爬山路线", "世界地图", "社区花园", "古籍修复"].flatMap(name => [early, late].map(e =>
  ({ ...e, id: name + e.id, title: name + e.title, summary: name + e.summary, arguments: [], elements: [{ kind: "project", name }] })));
assert.equal(run([], { eventRecords: rows }).length, 3);
assert.equal(run([], { eventRecords: rows }, { limit: 1 }).length, 1);
assert.equal(run([], { eventRecords: [again, { ...late, status: "occurred", summary: "还是不会。" }] }).length, 0);
assert.equal(JSON.stringify([descriptor, history, memory]), intact);
process.stdout.write("Seeing discoveries passed: complete reports, older references, live fingerprints, corrections, private saves, paused topics, diary-only fallback and deduplication.\n");

// Only an explicit inquiry can expand the evidence pool to uncovered journals.
const conversation = await loadWeeklyTestModule("src/conversation.ts");
const generation = await loadWeeklyTestModule("src/generation.ts");
const inquiry = { focus: "question", question: local.question, includeRecent: true, selectedEvents: local.sources };
const pool = (d = [], h = history, q = inquiry) => reportsForInquiry(d, h, q, opts.today);
assert.equal(pool([], history, { focus: "changes" }).length, 0);
const origin = captureInquiryOrigin(cards[0].input, descriptor, history);
const anchored = pool([descriptor], monthHistory, { origin, includeRecent: true });
assert.equal(anchored.length, 1);
assert.equal(anchored[0].type, "weekly");
assert.ok(!anchored[0].report.eventSnapshot.records.some(e => e.date === again.date));
const boundary = event("2026-01-31", "试琴", "想学拉琴。", "planned");
const olderEvent = event("2026-01-30", "挑琴", "这段内容超出窗口。", "occurred");
const raw = pool([], { eventRecords: [...records, boundary, olderEvent] });
assert.equal(raw.length, 1);
assert.equal(raw[0].type, "journal");
assert.equal(raw[0].filePath, "");
assert.equal(raw[0].periodStart, boundary.date);
assert.equal(raw[0].periodEnd, opts.today);
assert.deepEqual([...raw[0].evidenceDates], [boundary.date, early.date, late.date]);
assert.equal(conversation.computeObservationMaturity(raw).independentPeriodCount, 0);
assert.equal(conversation.computeObservationMaturity(raw).eligibleReportCount, 0);
const mixed = pool([descriptor]);
assert.equal(mixed.length, 2);
assert.equal(mixed[0].report.eventSnapshot.records.length, 1);
assert.equal(mixed[0].report.eventSnapshot.records[0].id, late.id);
assert.equal(mixed[1].report.eventSnapshot.records.length, 1);
assert.equal(mixed[1].report.eventSnapshot.records[0].id, early.id);
assert.equal(conversation.computeObservationMaturity(mixed).independentPeriodCount, 1);
assert.ok(mixed.every(d => d.report.eventSnapshot.records.every(e => e.fromReading)));
const mixedCatalog = conversation.observationEvidenceCatalog(mixed, 60, inquiry);
assert.equal(mixedCatalog.find(e => e.sourceId === early.id).sourceReports.length, 0);
assert.deepEqual([...mixedCatalog.find(e => e.sourceId === late.id).sourceReports], [descriptor.filePath]);
assert.equal(pool([descriptor], { eventRecords: [late] }, { includeRecent: true }).length, 1);
assert.throws(() => pool([], { eventRecords: [early, late, early] }), /选中的日记/);
assert.throws(() => pool([], { eventRecords: [late] }), /选中的日记/);
assert.throws(() => pool([], { eventRecords: [late, { ...early, summary: "已被修改" }] }), /选中的日记/);
for (const ref of [{ ...refs[0], eventId: "invalid" }, { ...refs[0], filePath: late.filePath }, { ...refs[0], date: late.date },
  { ...refs[0], fingerprint: "invalid" }, monthEvidence(future), monthEvidence(olderEvent)]) {
  assert.throws(() => pool([], { eventRecords: [...records, olderEvent] }, { ...inquiry, selectedEvents: [ref] }), /选中的日记/);
}
assert.throws(() => applyMirrorCorrections(raw, { excludedIds: ["event:" + late.id] }), /修改、删除或不再适用/);
const noise = Array.from({ length: 78 }, (_, i) => event("2026-04-29", "去买球票" + i, "打算周末去买球票。", "planned"));
const noisyQuestion = { ...inquiry, question: "周末买球票有什么变化？" };
const noisy = pool([], { eventRecords: [...noise, ...records] }, noisyQuestion);
for (const limit of [1, 60]) {
  const chosen = conversation.observationEvidenceCatalog(noisy, limit, noisyQuestion);
  assert.equal(chosen.length, Math.max(2, limit));
  assert.equal(chosen.filter(e => e.fromReading).length, 2);
}
const identical = { ...early, id: "another-record", filePath: "副本.md" };
const same = pool([], { eventRecords: [identical, ...records] });
assert.equal(conversation.observationEvidenceCatalog(same, 60, inquiry).filter(e => e.fromReading).length, 2);

const traced = { ...corrected, traces: [{ evidence: "未核实的原话" }, ...corrected.traces] };
const tracedInquiry = { ...inquiry, selectedEvents: [traced, late].map(monthEvidence) };
const tracedHistory = { eventRecords: [traced, late, future], entries: [{ filePath: traced.filePath, answerTexts: ["私人全文" + original] }] };
const materials = pool([], tracedHistory, tracedInquiry);
const evidence = conversation.observationEvidenceCatalog(materials, 60, tracedInquiry);
assert.ok(evidence.every(e => e.sourceReports.length === 0 && e.fromReading));
assert.equal(evidence.find(e => e.sourceId === early.id).quote, original);
const [before, after] = [early, late].map(row => evidence.find(e => e.sourceId === row.id).id);
const statement = "还没练熟就去参加了。";
const model = { summary: "两次记录里，决定不同。", nextObservation: "那次排练有什么不一样？",
  claims: [{ dimension: "行为", layer: "fact", statement, supportEvidenceRefs: [before, after], counterEvidenceRefs: [] }],
  mirror: { comparisons: [{ statement, before: early.summary, now: late.summary, beforeRefs: [before], nowRefs: [after] }], suggestions: [] } };
const localOnly = /日记\/|\.md|fingerprint|filePath|selectedEvents|includeRecent|source-|私人全文|未核实的原话|已经完成了第二场/;
let calls = 0;
const analysis = await generation.generateObservation({ generate: async (messages, task) => {
  calls++;
  assert.equal(task, "observation");
  const sent = messages.map(m => m.content).join("\n");
  assert.match(sent, /近期日记/);
  assert.match(sent, /从日记选中/);
  assert.match(sent, /本次可引用证据日期 2 个/);
  assert.doesNotMatch(sent, /【周记|【月记/);
  assert.ok(sent.includes(before) && sent.includes(after) && sent.includes(original));
  assert.doesNotMatch(sent, localOnly);
  return JSON.stringify(model);
} }, materials, {}, undefined, tracedInquiry);
assert.equal(calls, 1);
assert.equal(analysis.mirror.comparisons.length, 1);
const falseModel = { ...model, claims: [{ ...model.claims[0], supportEvidenceRefs: ["EV-missing"] }] };
assert.throws(() => conversation.parseObservation(falseModel, materials, undefined, tracedInquiry), /证据/);
const general = { focus: "changes", includeRecent: true };
const prompts = conversation.buildObservationMessages(pool([month], monthHistory, general), {}, undefined, general);
assert.match(prompts[1].content, /月初还没练会/);
assert.doesNotMatch(prompts.map(m => m.content).join("\n"), localOnly);
assert.equal(JSON.stringify([descriptor, history, memory]), intact);
process.stdout.write("Seeing inquiry passed: journal opt-in, live selections, 90-day boundary, report overlap, verified quotes, metadata privacy and grounded comparisons.\n");

// Exercise the plugin's opt-in boundary with fake files and a fake provider, using local dates.
const main = await loadWeeklyTestModule("src/main.ts");
const { localDateString, addLocalDays } = await loadWeeklyTestModule("src/date-utils.ts");
const now = new Date();
const recentRecords = [early, late].map((row, index) =>
  event(localDateString(addLocalDays(now, index ? -2 : -12)), row.title, row.summary, row.status));
const recentHistory = { entries: [], eventRecords: recentRecords };
const recentQuestion = { ...inquiry, id: "diary-only", selectedEvents: recentRecords.map(monthEvidence) };
const recentCatalog = conversation.observationEvidenceCatalog(reportsForInquiry([], recentHistory, recentQuestion), 60, recentQuestion);
const [first, last] = recentRecords.map(r => recentCatalog.find(e => e.sourceId === r.id).id);
const answer = { ...model, claims: [{ ...model.claims[0], supportEvidenceRefs: [first, last] }],
  mirror: { comparisons: [{ ...model.mirror.comparisons[0], beforeRefs: [first], nowRefs: [last] }], suggestions: [] } };
const files = new Map(recentRecords.map(row => [row.filePath, new TestFile(row.filePath)]));
let requests = 0;
let saves = 0;
const host = {
  settings: {}, isPrivacyUnlocked: () => true, assertOperational() {}, emitMetricsChanged() {}, refreshJournalViews() {},
  historyIndex: { load: async () => recentHistory },
  app: { vault: { getAbstractFileByPath: path => files.get(path) } },
  querySharedMemory: async query => {
    assert.ok(recentRecords.every(e => query.requiredIds.includes("event:" + e.id)));
    return { constraints: [], excludedIds: [] };
  },
  observationRepository: { list: async () => [], save: async (_, snapshot) => { saves++; return { snapshot }; } },
  createProvider: () => ({ generate: async messages => {
    requests++;
    const sent = messages.map(m => m.content).join("\n");
    assert.doesNotMatch(sent, localOnly);
    assert.ok(sent.includes(first) && sent.includes(last));
    if (requests > 1) files.get(recentRecords[0].filePath).stat.mtime++;
    return JSON.stringify(answer);
  } })
};
const generate = q => main.default.prototype.generateSelfObservation.call(host, [], null, q);
await assert.rejects(generate({ ...recentQuestion, includeRecent: false }), /近期日记|周记/);
await assert.rejects(generate({ ...recentQuestion, selectedEvents: [refs[0]] }), /选中的日记/);
assert.equal(requests, 0);
const snapshot = await generate(recentQuestion);
assert.equal(requests, 1);
assert.equal(snapshot.maturity.independentPeriodCount, 0);
assert.equal(snapshot.sources.length, 0);
assert.equal(snapshot.journalSources.length, 2);
assert.equal(snapshot.evidence.length, 2);
assert.ok(snapshot.evidence.every(e => e.fromReading && e.sourceReports.length === 0));
assert.ok(!("selectedEvents" in snapshot.inquiry) && !("includeRecent" in snapshot.inquiry));
await assert.rejects(generate(recentQuestion), /生成期间日记发生修改/);
assert.equal(saves, 1);
process.stdout.write("Seeing plugin integration passed: no reports, no persisted transient source, no save after source edits.\n");

// Independent, synthetic cross-month fixtures.
async function checkSeeingContinuity() {
  const [local, mirror, conversation, month, sources] = await Promise.all(
    ["seeing-discoveries", "mirror-evidence", "conversation", "month-review", "mirror-sources"]
      .map(name => loadWeeklyTestModule("src/" + name + ".ts"))
  );
  const event = (date, title, summary, fields = {}) => ({
    id: date + title, date, filePath: date + ".md", time: "18:00", title, summary, type: "action", status: "occurred",
    traces: [], sessionIndex: 0, eventIndex: 0, arguments: [], elements: [], sourceReports: [], ...fields
  });
  const meetings = [
    event("2026-03-02", "部门开会", "开会前把不同意见删了。"),
    event("2026-03-21", "项目评审", "评审时我说了另一种方案。"),
    event("2026-04-03", "小组讨论", "这次还是没开口。")
  ];
  const inquiry = { id: "q1", focus: "question", question: "我在会议上更敢表达不同意见了吗？", status: "open", understanding: "" };
  const today = "2026-04-04";
  const run = (eventRecords, options = {}) => local.seeingReading([], { eventRecords, entries: [] }, { today, ...options });
  const dates = items => Array.from(items, e => e.date).sort();
  const original = JSON.stringify(meetings);
  assert.deepEqual(dates(run([...meetings].reverse()).clues[0].sources), dates(meetings));
  assert.deepEqual(dates(mirror.selectMirrorEvidence(meetings, inquiry, 3)), dates(meetings));
  assert.equal(run(meetings.slice(0, 1)).clues.length, 0);
  assert.equal(run([meetings[0], meetings[2]]).clues.length, 0);
  assert.equal(run(meetings.map(e => ({ ...e, date: today }))).clues.length, 0);
  assert.equal(run([...meetings, meetings[1]]).clues.length, 0, "ambiguous duplicate IDs are not evidence");
  assert.equal(run(meetings, { memories: [{ id: "event:" + meetings[1].id, status: "rejected" }] }).clues.length, 0);
  assert.equal(run(meetings, { memories: [{ id: "event:" + meetings[1].id, revision: "corrected",
    text: "没有参加评审", retrievalText: meetings[1].summary }] }).clues.length, 0);
  assert.equal(run(meetings.map((e,i) => i === 1 ? { ...e, status: "planned" } : e)).clues.length, 0);
  assert.equal(run(meetings, { today: "2026-07-05" }).clues.length, 0);
  assert.equal(JSON.stringify(meetings), original);
  const travel = [
    event("2026-02-12", "通勤", "下班挤地铁回去，很累。"),
    event("2026-03-21", "周三在家", "在家办公，不用挤地铁，下班还有精神散步。"),
    event("2026-04-03", "远程工作", "今天居家工作，下午六点还是累得想睡觉。")
  ];
  const past = { filePath: "old.md", generatedAt: "2026-03-04", inquiry: { ...inquiry, question: "晚上没精神，和通勤有关吗？" } };
  assert.deepEqual(dates(mirror.selectMirrorEvidence(travel, past.inquiry, 3)), dates(travel));
  const { feedbackRule } = await loadWeeklyTestModule("src/reading-feedback.ts");
  const refs = travel.map(e => ({date:e.date, eventId:e.id}));
  const swimQuestion = { ...past, inquiry: { ...inquiry, question: "我到底要不要学游泳？" } };
  const swimEvent = event("2026-03-20", "学游泳", "我第一次去学游泳了。");
  for (const summary of ["朋友已经学会了游泳。", "下周去学游泳。", "今天签了租约，明天才开始学游泳。"]) {
    assert.equal(run([{...swimEvent, summary}], {snapshots:[swimQuestion]}).followups.size,0,summary);
  }
  assert.equal(run([{...swimEvent,summary:"今天第一次去学游泳了，明天再练。"}], {snapshots:[swimQuestion]}).followups.size,1);
  const indirect = "朋友已经学会了游泳。";
  const attributed = local.seeingReading([],{
    eventRecords:[{...swimEvent,traces:[{evidence:indirect}]}],
    entries:[{date:swimEvent.date,filePath:swimEvent.filePath,sessionIndex:0,answerTexts:[indirect],events:[swimEvent]}]
  },{today,snapshots:[swimQuestion]});
  assert.equal(attributed.followups.size,0,"a third-party quote must not become a personal event");
  const anchored = { ...past, evidence: [{sourceId: travel[0].id}] };
  const apart = feedbackRule("apart", [refs[0],refs[2]]);
  const separated = run(travel, { snapshots:[anchored], readingFeedback:[apart] });
  assert.deepEqual(dates(separated.followups.get("q1").sources), [travel[1].date]);
  assert.equal(run([travel[2]], { snapshots:[anchored], readingFeedback:[apart] }).followups.size, 0);
  assert.equal(run([travel[2]], { snapshots:[{ ...past, inquiry: {...past.inquiry, origin: { sources:[refs[0]] }} }],
    readingFeedback:[apart] }).followups.size, 0);
  const mixed = run([...meetings, ...travel], { snapshots: [past] });
  assert.deepEqual(dates(mixed.followups.get("q1").sources), dates(travel.slice(1)));
  assert.equal(mixed.clues.length, 1, "a continuation should not also be offered as a new question");
  assert.deepEqual(dates(mixed.clues[0].sources), dates(meetings));
  assert.equal(run(travel, { snapshots: [{ ...past, generatedAt: today }] }).followups.size, 0);
  assert.equal(run([travel[1]], { snapshots: [past] }).followups.get("q1").sources.length, 1);
  assert.equal(run([{ ...travel[1], date: "2026-04-05" }], { snapshots: [past] }).followups.size, 0);
  assert.equal(run([travel[1]], { snapshots: [past], memories: [{ id: "event:" + travel[1].id, status: "needs-review" }] }).followups.size, 0);
  assert.equal(run(travel, { snapshots: [{ ...past, inquiry: { ...past.inquiry, focus: "changes" } }] }).followups.size, 0);
  const morning = { ...past, generatedAt: "2026-03-21T08:05:00" };
  assert.equal(run([{ ...travel[1], time: "08:01" }], { snapshots: [morning] }).followups.size, 0);
  assert.equal(run([travel[1]], { snapshots: [morning] }).followups.size, 1);
  const many = ["2026-03-24", "2026-03-26", "2026-03-28", "2026-03-30"].map(date => ({ ...travel[2], id: "a-" + date, date }));
  const newSources = run([...travel, ...many], { snapshots: [past] }).followups.get("q1").sources;
  assert.equal(newSources.length, 3);
  assert.equal(newSources[0].eventId, travel[1].id, "a different outcome should survive crowded days");
  const words = ["我想在河边散步时带上旧相机，记下桥边的光。", "这次河边散步时没带旧相机，慢慢看看桥边的光。"];
  const quotes = words.map((text, i) => event(i ? "2026-04-02" : "2026-03-02", "沿河走", text, {
    themes: ["河边散步"], traces: [{ kind: "thought", text, evidence: text }] }));
  const readings = local.seeingReading([], { eventRecords: quotes,
    entries: quotes.map(row => ({ filePath: row.filePath, answerTexts: [row.summary] })) }, { today });
  assert.equal(readings.comparisons.length, 1);
  assert.match(readings.comparisons[0].before.id, /^vp-/);
  assert.deepEqual(Array.from(readings.comparisons[0].clue.sources, s => s.verifiedQuote), words);
  assert.equal(run(quotes).comparisons.length, 0, "unverified answers do not become quotes");
  for (const status of ["resting", "closed"]) {
    const last = { ...past, generatedAt: "2026-03-07", filePath: "latest.md", inquiry: { ...past.inquiry, status } };
    for (const snapshots of [[last, past], [past, last]]) {
      const quiet = run(travel, { snapshots });
      assert.equal(quiet.followups.size, 0);
      assert.equal(quiet.clues.length, 0);
      assert.equal(run(travel, { snapshots: [...snapshots, { ...past, generatedAt: "2026-03-10" }] }).followups.size, 1);
    }
  }
  const piano = [
    event("2026-02-22", "周日", "这次没能参加。", { elements: [{ kind: "activity", name: "室内乐排练" }] }),
    event("2026-04-01", "补上", "参加了，排到最后一段。", { elements: [{ kind: "activity", name: "弦乐组" }] })
  ];
  assert.equal(run(piano).clues.length, 0);
  const aliases = { groups: [{ id: "pair", label: "四重奏排练", kind: "entity", members: ["activity:弦乐组", "activity:室内乐排练"] }] };
  const joined = run(piano, { longMemory: aliases }).clues[0];
  const byLabel = { ...inquiry, question: "四重奏排练进展如何？", includeRecent: true };
  const scoped = sources.reportsForInquiry([], { entries: [], eventRecords: [...piano, ...meetings] }, byLabel, today, aliases);
  const linked = conversation.observationEvidenceCatalog(scoped, 60, byLabel);
  assert.deepEqual(dates(linked), dates(piano));
  assert.ok(linked.every(e => !("contextOnly" in e) && !("userLinked" in e)));
  assert.equal(sources.reportsForInquiry([], { entries: [], eventRecords: piano }, { ...byLabel, includeRecent: false }, today, aliases).length, 0);
  assert.equal(joined.title, "四重奏排练");
  assert.equal(joined.sources[1].fingerprint, month.monthEvidence(piano[1]).fingerprint, "a user alias never alters a source fingerprint");
  const thread = { threads: [{ id: "hand", title: "一起排练", eventIds: piano.map(e => e.id) }] };
  assert.equal(run(piano, { longMemory: thread }).clues[0].title, "一起排练");
  const eventRefs = piano.map(r => ({ eventId: r.id, date: r.date }));
  const apartPractice = feedbackRule("apart", eventRefs);
  const { eventRelations } = await loadWeeklyTestModule("src/memory-relations.ts");
  const indexed = { eventRecords: piano, entries: [], relations: eventRelations(piano, thread, today) };
  const reuse = (extra = {}) => local.seeingReading([], indexed, { today, longMemory: thread, ...extra }).clues;
  assert.equal(reuse()[0].title, "一起排练");
  assert.equal(reuse({ readingFeedback: [feedbackRule("pause", [eventRefs[1]])] }).length, 0,
    "reusing the index does not reuse visibility decisions");
  assert.equal(reuse({ readingFeedback: [apartPractice] }).length, 0);
  assert.equal(reuse({ longMemory: aliases })[0].title, "四重奏排练");
  assert.equal(reuse({ today: "2026-03-15" }).length, 0);
  for (const memory of [thread, aliases]) {
    assert.equal(run(piano, { longMemory: memory, readingFeedback: [apartPractice] }).clues.length, 0,
      "a shared relation never overrides a split");
    assert.equal(run(piano, { longMemory: memory, today: "2026-03-15", privacyThrough: today }).clues.length, 0,
      "a later privacy check cannot expand the date range");
    const restored = { id: "event:" + piano[0].id, revision: "undo", status: "active", knownAt: today,
      text: piano[0].summary, retrievalText: piano[0].summary };
    assert.equal(run(piano, { longMemory: memory, memories: [restored] }).clues.length, 1);
    assert.equal(run(piano, { longMemory: memory, memories: [{ ...restored, text: "更正了原来的想法" }] }).clues.length, 0);
    assert.equal(run(piano, { longMemory: memory, callbackHistory: [{ id: restored.id, feedback: "rejected", date: today }] }).clues.length, 0);
  }
  const otherPeople = piano.map((r,i) => ({ ...r, elements: [{ kind: "person", name: i ? "青青" : "阿青" }] }));
  assert.equal(run(otherPeople, { longMemory: { groups: [{ id: "same", label: "阿青", kind: "entity", members: ["person:青青","person:阿青"] }] } }).clues.length, 0,
    "an alias for a person alone does not connect unrelated events");
  assert.equal(run(piano.map(e => ({ ...e, elements: piano[0].elements }))).clues[0].title, "室内乐排练");
  const previous = { ...past, inquiry: { ...inquiry, question: "下次怎么准备？" }, evidence: [{ sourceId: piano[0].id }], maturity: { stage: "personal" } };
  assert.equal(run(piano, { snapshots: [previous], longMemory: thread }).followups.get("q1").sources[0].eventId, piano[1].id);
  assert.equal(run(piano, { snapshots: [previous], longMemory: { ...thread, followups: [{ eventId: piano[1].id, status: "paused", date: today }] } }).followups.size, 0);
  for (const [kind, name] of [["person", "小林同学"], ["place", "文化广场"], ["activity", "工作"]]) {
    const note = event("2026-04-01", "周末", "今天提到了" + name, { elements: [{ kind, name }] });
    assert.equal(run([note], { snapshots: [{ ...past, inquiry: { ...inquiry, question: "我和" + name + "的关系" } }] }).followups.size, 0);
  }
  const records = rows => sources.reportsForInquiry([], { entries: [], eventRecords: rows }, { ...inquiry, includeRecent: true }, today);
  const parse = (rows, statement, indices, counter = [], feedback = {}) => {
    const reports = records(rows);
    const catalog = conversation.observationEvidenceCatalog(reports, 60, inquiry);
    const ref = index => catalog.find(e => e.sourceId === rows[index].id).id;
    return conversation.parseObservation({ summary: statement, nextObservation: statement, claims: [
      { statement, dimension: "行为", layer: "fact", supportEvidenceRefs: indices.map(ref), counterEvidenceRefs: counter.map(ref) }
    ], mirror: { suggestions: [{ action: "下次试试看", reason: "先写下来", signal: "是否想起", evidenceRefs: [ref(0)] }] } },
    reports, undefined, inquiry, feedback);
  };
  const { mirrorReadingEvidence, otherMirrorReadings } = await loadWeeklyTestModule("src/mirror.ts");
  const catalog = conversation.observationEvidenceCatalog(records(meetings), 60, inquiry).map(e => ({ ...e, fingerprint: "ok", filePath: "seen.md" }));
  const cited = [{ supportEvidenceRefs: catalog.filter(c => c.date !== meetings[1].date).map(c => c.id), counterEvidenceRefs: [] }];
  const kept = mirrorReadingEvidence(catalog, cited, inquiry);
  assert.equal(kept.length, 3);
  assert.deepEqual(dates(otherMirrorReadings({ analysis: { claims: cited }, evidence: kept })), [meetings[1].date]);
  assert.equal(mirrorReadingEvidence(catalog.map(e => ({ ...e, contextOnly: true })), [], inquiry).length, 0);
  const overreach = "你越来越敢表达不同意见了。";
  const one = parse([meetings[0]], overreach, [0]);
  assert.equal(one.claims.length, 0);
  assert.equal(one.mirror.suggestions.length, 0);
  assert.match(one.summary, /只有一天/);
  assert.doesNotMatch(JSON.stringify(one), /越来越敢/);
  assert.equal(parse([meetings[1]], "那次评审，你说了另一种方案。", [0]).claims.length, 1);
  assert.equal(parse(meetings, "你总是在会上保持沉默。", [0, 2]).claims.length, 0, "omitted contrary experience");
  const grounded = parse(meetings, "有两次没有开口，另一次提出了建议。", [0, 2], [1]);
  assert.equal(grounded.claims[0].counterEvidenceRefs.length, 1);
  const declined = parse(meetings, "你害怕每一次开口。", [0, 2], [1],
    { old: { status: "rejected", text: "你害怕每一次开口" } });
  assert.equal(declined.claims.length, 0);
  assert.doesNotMatch(JSON.stringify(declined), /害怕每一次开口/);
  process.stdout.write("Seeing continuity passed: mixed outcomes, local aliases, separate open questions, pauses, no duplicate prompts, one-day bounds and rejected statements.\n");
}
await checkSeeingContinuity();

async function checkReadingConnections() {
  const { seeingReading } = await loadWeeklyTestModule("src/seeing-discoveries.ts");
  const { originalJournal } = await loadWeeklyTestModule("src/original-journal.ts");
  const { JournalRepository } = await loadWeeklyTestModule("src/storage.ts");
  const { JournalHistoryIndex, parseFrontmatter } = await loadWeeklyTestModule("src/saved-journal.ts");
  const { verifyDiscovery } = await loadWeeklyTestModule("src/week-material.ts");
  const { savePersonalThought } = await loadWeeklyTestModule("src/seeing-local.ts");
  const { DEFAULT_SETTINGS } = await loadWeeklyTestModule("src/defaults.ts");
  const { openSeeingSource } = await loadWeeklyTestModule("src/seeing-source.ts");
  const { parseLocalDate } = await loadWeeklyTestModule("src/date-utils.ts");
  const { default: Plugin } = await loadWeeklyTestModule("src/main.ts");
  const notes = [
    ["2025-03-02", "文章改了好几次，觉得还不够好，始终没发出去。"],
    ["2026-04-15", "项目方案还没完全想清楚，先拿去和同事讨论了。"],
    ["2026-06-08", "视频剪到七成就发了，反馈比预期好很多。"]
  ];
  const old = [
    ["2025-11-20", "为什么我每天下班之后，都没有精力做自己喜欢的事情？"],
    ["2026-01-11", "周末在家休息了一整天，依然什么都不想做。"],
    ["2026-06-05", "工作很忙的一天，晚上却和朋友打了两个小时球。"],
    ["2026-06-09", "最近换了一个感兴趣的项目，下班后还愿意继续研究。"]
  ];
  const from = data => data.map(([date, text], i) => ({
    filePath: date + "-" + i + ".md", date, sessionIndex: 0, answerTexts: [text]
  }));
  const read = (entries, options = {}, eventRecords = []) => seeingReading([], { entries, eventRecords },
    { today: "2026-06-09", ...options });
  const clue = (rows, options = {}) => read(from(rows), options).clues[0];
  const dates = x => Array.from(x.sources, s => s.date);
  const thoughts = [
    ["2025-03-19", "我一直觉得，只有把所有任务都做完，才能休息。"],
    ["2025-12-10", "周末什么都没做，躺在沙发上看完了两本书。"],
    ["2026-02-14", "现在我觉得，休息也是生活的一部分。"],
    ["2026-05-25", "但有时候，工作没做完，我还是会因为休息而内疚。"],
    ["2026-06-03", "我还没想清楚，到底该怎么安排工作和休息？"]
  ];
  const trail = read(from(thoughts).reverse()).understandings[0];
  assert.equal(trail.title, "关于休息");
  assert.deepEqual(Array.from(trail.steps), ["较早的想法","那次经历","后来的理解","也有例外","仍有疑问"]);
  assert.deepEqual(dates(trail), thoughts.map(row => row[0]));
  assert.deepEqual(Array.from(trail.sources, s => s.verifiedQuote), thoughts.map(row => row[1]));
  assert.equal(read(from(thoughts), { dismissed: [trail.id] }).understandings.length, 0);
  assert.equal(read(from(thoughts), { periodStart: "2026-06-04" }).understandings.length, 0);
  assert.equal(read(from(thoughts), { today: "2026-02-13" }).understandings.length, 0);
  const oldTrail = read(from(thoughts.slice(0,3)));
  assert.equal(oldTrail.understandings.length, 1);
  assert.equal(oldTrail.clues.some(c => c.connection === "understanding"), false);
  const examples = [
    ["做得越多，价值越大。", "选择值得做的事更重要。", "工作的价值"],
    ["失败意味着能力不足。", "失败能够帮助我修正判断。", "失败"],
    ["尽量避免发生冲突。", "有些分歧值得表达。", "表达分歧"],
    ["我觉得求助是一种软弱。", "现在我觉得，求助不代表自己软弱。", "开口求助"],
    ["我觉得下班后没有精力是因为工作太累。", "我开始怀疑，自己真正缺少的是对晚上时间的期待。", "下班后的精力"],
    ["关于写作，我觉得每天必须写满一千字。", "关于写作，现在我更看重有没有真实感受。", "写作"],
    ["我一直认为独立游戏最重要的是画面。", "现在我才发现，独立游戏最重要的是可玩性。", "独立游戏"]
  ];
  const several = read(from(examples.slice(0,3).flatMap(([a,b],i)=>[["2026-02-0"+(i+1),a],["2026-06-0"+(i+1),b]])));
  assert.equal(several.understandings.length,3);
  assert.equal(several.clues.filter(c => c.connection==="understanding").length,1);
  for (const [early,late,label] of examples) {
    const pair = from([["2025-10-04",early],["2026-06-02",late]]);
    assert.equal(read(pair).understandings[0]?.title, "关于" + label);
    assert.equal(read([{ ...pair[0], date: "2026-05-28" },pair[1]]).understandings.length, 0);
    assert.equal(read([{ ...pair[0], eventState: "invalid" },pair[1]]).understandings.length, 0);
    assert.equal(read([{ ...pair[0], answerTexts: [early,early] },pair[1]]).understandings.length, 0);
    assert.equal(read([{ ...pair[0], answerTexts: [], diary: early },pair[1]]).understandings.length, 0);
    assert.equal(read(pair, { reviewState: { rejectedClaims: [{ statement: early }] } }).understandings.length, 0);
  }
  for (const early of ["我现在觉得休息也是生活的一部分。","小陈说，休息就是偷懒。","从来没有觉得休息就是偷懒。","如果没做完就不能休息。","我觉得失败就是没用。"]) {
    assert.equal(read(from([["2025-12-01",early],thoughts[2]])).understandings.length, 0, early);
  }
  assert.equal(read(from([["2025-11-04","我觉得休息很重要。"],["2026-06-03","我现在才发现，休息还是很重要的。"]])).understandings.length, 0);
  const savedQuestion = { generatedAt: "2026-05-28", filePath: "想法.md", maturity: {stage:"personal"},
    inquiry: { id:"my-thought",status:"open",question:trail.question }, evidence: trail.sources.slice(0,4) };
  const withThought = read(from(thoughts), {snapshots:[savedQuestion]});
  assert.equal(withThought.understandings.length, 0);
  assert.deepEqual(Array.from(withThought.followups.get("my-thought").sources, s => s.date), ["2026-06-03"]);
  assert.equal(read(from(thoughts), {snapshots:[{ ...savedQuestion, inquiry:{ ...savedQuestion.inquiry,status:"paused" } }]}).followups.size, 0);
  const compare = clue(notes);
  assert.equal(compare.connection, "choice");
  assert.deepEqual(dates(compare), notes.map(n => n[0]), "first example must cross the former local window");
  assert.deepEqual(Array.from(compare.sources, s => s.verifiedQuote), notes.map(n => n[1]));
  assert.equal(compare.input, null);
  assert.equal(clue(notes, { today:"2026-05-20", periodStart:"2026-05-01" }), undefined);
  assert.equal(clue(notes.slice(1)), undefined, "doing the same thing twice is not a contrast");
  assert.equal(clue(notes.map(row => ["2026-06-08", row[1]])), undefined);
  assert.equal(clue([notes[0],["2026-06-08","如果视频剪到七成就发了，会不会太着急？"]]), undefined);
  assert.equal(clue([notes[0],["2026-06-08","朋友说他视频剪到七成就发了。"]]), undefined);
  const opposite = clue([...notes, ["2026-06-09","今天的画觉得还不够好，还是没发出去。"]]);
  assert.equal(opposite.sources.at(-1).date, "2026-06-09");
  assert.ok(opposite.sources.some(s => s.text.includes("同事讨论")));
  assert.equal(clue([["2025-11-21","调试程序时我不好意思麻烦别人，自己硬扛了一天。"],
    ["2026-06-07","修水管的时候终于开口求助了。"]]).connection, "choice");
  assert.equal(clue([["2025-11-21","我怕做不好，迟迟没报名。"],
    ["2026-06-07","吉他还没练好，这次还是去参加了。"]]).connection, "choice");
  const stage = [["2025-11-24","部门分享的时候，我没敢上台。"],["2026-06-05","社团演出时，我终于上台唱了首歌。"]];
  assert.equal(clue(stage).connection, "choice");
  assert.match(clue(stage).title,/上台/);
  assert.equal(clue([stage[0],[stage[1][0],"小陈在年会上终于上台了。"]]),undefined);
  assert.equal(clue([stage[0],[stage[1][0],"明天打算第一次上台。"]]),undefined);
  assert.equal(clue([stage[0],[stage[1][0],"原本以为自己终于上台了，其实还是做梦。"]]),undefined);
  assert.equal(clue([stage[0],[stage[1][0],"我第一次走进学校。"]]),undefined);
  assert.equal(clue([["2025-11-24","我到底要不要换一份工作？"],["2026-06-05","今天递交了辞呈。"]]).connection, "question");
  const question = clue(old);
  assert.equal(question.connection, "question");
  assert.equal(question.question, old[0][1]);
  assert.deepEqual(dates(question), old.map(row => row[0]));
  assert.equal(clue(old,{dismissed:[question.id]}),undefined,"hiding a question also hides a reworded comparison of its sources");
  assert.equal(clue(old.slice(0,2)), undefined, "do not keep resurfacing with no recent development");
  assert.equal(clue(old,{periodStart:"2026-01-01",today:"2026-01-31"}).sources.at(-1).date, "2026-01-11");
  assert.equal(clue(old,{periodStart:"2026-04-01",today:"2026-04-30"}), undefined, "an empty month has no prompt");
  const swim = [["2025-12-09","我到底要不要去学游泳？"],["2026-06-09","第一次去游泳，学会了换气。"]];
  assert.equal(clue(swim).question, swim[0][1]);
  const months = [swim[0], ["2026-01-10", "游泳课开始了，终于敢把脸埋进水里。"], swim[1]];
  assert.deepEqual(dates(clue(months.slice().reverse())), months.map(([date]) => date),
    "an intervening experience outside the recent window belongs to the old question too");
  assert.equal(clue([[swim[0][0], "今天走了很远的路，".repeat(25) + swim[0][1]], swim[1]]).question, swim[0][1]);
  assert.equal(clue([[swim[0][0], "今天心情还好. " + swim[0][1]], swim[1]]).question, swim[0][1]);
  assert.equal(clue([swim[0], ["2025-12-15","第一次去游泳了。"]], { today:"2025-12-16" }), undefined);
  assert.equal(clue([swim[0], ["2025-12-16","第一次去游泳了。"]], { today:"2025-12-16" }).connection, "question");
  assert.equal(clue([[swim[0][0],"同事问我到底要不要去学游泳？"],swim[1]]),undefined);
  assert.equal(clue([swim[0],["2026-06-09","打算下周去游泳。"]]),undefined);
  assert.equal(clue([["2025-12-09","我是不是应该跟朋友谈谈工作？"],["2026-06-08","今天终于约了朋友一起吃饭。"]]),undefined);
  assert.equal(read(from(swim).map(e => ({...e,diary:e.answerTexts[0],answerTexts:[]}))).clues.length,0,"prompts and generated diaries are never user questions");
  const records = from(notes).map(({date,filePath,answerTexts}, i) => ({
    date, filePath, time:"18:20", sessionIndex:0, eventIndex:0, id:"ev"+i, title:"题材"+i,
    summary:answerTexts[0],status:"occurred",type:"action",traces:[],elements:[],arguments:[]
  }));
  assert.equal(read([],{},records).clues[0].sources.length,3);
  assert.ok(read([],{},records).clues[0].sources.every(s => !s.verifiedQuote));
  assert.equal(read(from(notes), { memories:[{id:"event:ev0",status:"rejected"}] }, records).clues.length,0);
  assert.equal(read(from(notes), {longMemory:{ followups:[{date:"2026-05-01",eventId:"ev0",status:"paused"}]}}, records).clues.length,0);
  assert.equal(read([],{},records.map((r,i)=>i?{...r,status:"planned"}:r)).clues.length,0);
  const snapshot = {filePath:"q.md", generatedAt:"2026-05-02", inquiry:{id:"asked", status:"open",focus:"question",question:question.question},
    maturity:{stage:"personal"}, evidence:question.sources.slice(0,2).map(s=>({...s,sourceId:s.eventId}))};
  const saved = read(from(old),{snapshots:[snapshot]});
  assert.equal(saved.clues.length,0);
  assert.deepEqual(dates(saved.followups.get("asked")),["2026-06-05","2026-06-09"]);
  for (const status of ["closed","resting"]) {
    const disabled=read(from(old),{snapshots:[{...snapshot,inquiry:{...snapshot.inquiry,status}}]});
    assert.equal(disabled.clues.length,0);
    assert.equal(disabled.followups.size,0);
  }

  const files = new Map();
  const app = { vault: {
    getMarkdownFiles:()=>Array.from(files.keys()),
    getAbstractFileByPath:path=>[...files.keys()].find(file=>file.path===path)??null,
    create: async (path, text)=>{const file=new TestFile(path,parseFrontmatter(text));files.set(file,text);return file;},
    read:async file=>files.get(file), cachedRead:async file=>files.get(file)
  }, metadataCache:{getFileCache:file=>({frontmatter:file.frontmatter})} };
  const repo=new JournalRepository(app);repo.ensureFolder=async()=>{};
  for (const [date,answer] of [...old,...notes]) {
    const answers=[{kind:"quick",question:"随手记 · 11:25",answer}];
    await repo.save({answers}, originalJournal(answers), DEFAULT_SETTINGS, parseLocalDate(date));
  }
  const plugin=new Plugin();
  plugin.app=app;plugin.isPrivacyUnlocked=()=>true;
  plugin.createProvider=()=>assert.fail("there must be no provider request");
  plugin.historyIndex=new JournalHistoryIndex(plugin);
  const full=await plugin.historyIndex.load();
  assert.equal(full.entries.length,7);
  assert.equal(full.eventRecords.length,0);
  assert.equal(Object.keys(full.entries[0]).includes("answerTexts"),false);
  const received=read(full.entries);
  assert.equal(received.clues.length,2);
  let stored;
  plugin.observationRepository={save:async (settings, data, file, check)=>{check();stored=data;return {snapshot:data};}};
  const card=received.clues[0];
  assert.equal(await verifyDiscovery(app,{evidenceRefs:card.sources}),true);
  await savePersonalThought(plugin,card.question,"",card);
  assert.equal(stored.evidence.length,4);
  const clicks=[];
  plugin.openJournalSession=(...args)=>clicks.push(args);
  await openSeeingSource(plugin,stored.evidence[0]);
  assert.equal(clicks[0][2].kind,"answer");
  for (const [date,answer] of thoughts) {
    const answers=[{kind:"quick",question:"随手记 · 16:15",answer}];
    await repo.save({answers},originalJournal(answers),DEFAULT_SETTINGS,parseLocalDate(date));
  }
  const extended = await new JournalHistoryIndex(plugin).load();
  const actual = read(extended.entries).understandings.find(c=>c.title==="关于休息");
  assert.equal(await verifyDiscovery(app,{evidenceRefs:actual.sources}),true);
  await savePersonalThought(plugin,actual.question,"有时早点停下来更好。",actual);
  assert.equal(stored.inquiry.understanding,"有时早点停下来更好。");
  assert.deepEqual(Array.from(stored.evidence,e=>e.verifiedQuote),thoughts.map(row=>row[1]));
  const changed = app.vault.getAbstractFileByPath(actual.sources[2].filePath);
  files.set(changed,files.get(changed).replaceAll("生活的一部分","我的选择"));
  changed.stat.mtime++;
  assert.equal(await verifyDiscovery(app,{evidenceRefs:actual.sources}),false);
  await assert.rejects(savePersonalThought(plugin,actual.question,"想法",actual),/变化/);
  process.stdout.write("Understanding history passed: chronology, exceptions, cutoff, edits, linked thoughts and direct article evidence.\n");
  const original=app.vault.getAbstractFileByPath(card.sources[0].filePath);
  files.set(original,files.get(original).replaceAll("喜欢","热爱"));original.stat.mtime++;
  assert.equal(await verifyDiscovery(app,{evidenceRefs:card.sources}),false);
  await assert.rejects(savePersonalThought(plugin,card.question,"",card),/变化/);
  let persisted;
  plugin.saveData=async data=>{persisted=data;};
  plugin.refreshWeeklyEventViews=()=>{};
  await plugin.setConnectionHidden(card.id,true);
  assert.deepEqual(Array.from(persisted.dismissedConnections),[card.id]);
  assert.equal(JSON.stringify(persisted).includes(old[0][1]), false);
  plugin.saveData=async()=>{throw Error("disk full");};
  await assert.rejects(plugin.setConnectionHidden(card.id,false), /disk full/);
  assert.deepEqual(Array.from(plugin.dismissedConnections),[card.id]);
  plugin.isPrivacyUnlocked=()=>false;
  await assert.rejects(plugin.setConnectionHidden(card.id,false), /解锁/);
  process.stdout.write("Local diary connections passed: cross-context choices, old questions, period cutoffs, live quotes, deduplication, consent, saved follow-ups and privacy.\n");
}
await checkReadingConnections();

// Personal follow-ups must pass the same factual boundary as a diary's 后来呢.
{
  const { indexOriginalJournals } = await import("./weekly-test-runtime.mjs");
  const { seeingReading } = await loadWeeklyTestModule("src/seeing-discoveries.ts");
  const prompt = "我到底要不要学游泳？", actual = "我已经学会了游泳。";
  const today = "2026-12-26";
  const read = async (answer, statuses = []) => {
    const { snapshot } = await indexOriginalJournals([["2026-12-01",prompt],["2026-12-21",answer]]);
    const entry = snapshot.entries.find(row=>row.date==="2026-12-21");
    snapshot.eventRecords = statuses.map((status,i) => ({id:"swim"+i,status,
      date:entry.date,filePath:entry.filePath,title:"游泳",summary:actual,sessionIndex:0,eventIndex:i}));
    return seeingReading([],snapshot,{today}).clues.filter(c=>c.connection==="question");
  };
  for (const answer of ["朋友已经学会了游泳。","下周就要开始学游泳了。","今天签了租约，明天才开始学游泳。"])
    assert.equal((await read(answer)).length, 0, answer);
  assert.equal((await read(actual)).length, 1);
  assert.equal((await read(actual, ["planned","occurred"])).length, 0);
  assert.equal((await read(actual, ["uncertain","occurred"])).length, 0);
  const extra = "第一次去游泳，学会了换气。";
  const two = await read(actual + extra, ["planned","occurred"]);
  assert.equal(two[0]?.sources.at(-1).text, extra, "keep independent facts within a single answer");
}

// P7 uses the same indexed original answers, quiet rules, and Markdown round trip as other readings.
{
  const { indexOriginalJournals } = await import("./weekly-test-runtime.mjs");
  const [{ seeingReading }, { feedbackRule, readingGroupId }, { verifyDiscovery }, { openSeeingSource },
    { savePersonalThought }, { ObservationRepository }, { default: Plugin }] = await Promise.all(
    ["seeing-discoveries", "reading-feedback", "week-material", "seeing-source", "seeing-local", "weekly-report", "main"]
      .map(name => loadWeeklyTestModule("src/" + name + ".ts")));
  const rows = [
    ["2026-03-10", "我一直觉得，如果把还没做好的东西给别人看，会显得自己能力很差。"],
    ["2026-05-11", "今天把还没做完的方案给同事看了，他反而帮我发现了一个重要问题。"],
    ["2026-08-12", "这次提前把初稿发出去了，后面省了不少返工。"],
    ["2026-10-13", "今天准备发出去的时候，还是犹豫了很久，最后又自己改了一遍。"]
  ];
  const unrelated = "傍晚到旧书店取了留好的画册。";
  const { snapshot, vault, files } = await indexOriginalJournals(rows.map(([date, text], i) => [date, text + (i === 1 ? unrelated : "")]));
  const today = "2026-10-20";
  const read = (options = {}, data = snapshot) => seeingReading([], data, { today, ...options }).reflections;
  const matches = read().filter(r => r.connection === "expectation");
  assert.equal(matches.length, 1, "the same expectation is offered once");
  const [card] = matches;
  assert.deepEqual(Array.from(card.sources, s => [s.date, s.verifiedQuote]), rows, "keep the later hesitation alongside the positive experiences");
  assert.equal(card.id, readingGroupId(card.sources));
  assert.ok(card.steps.length === rows.length && card.steps.every(step => step.trim()) && card.question.trim());
  assert.ok(card.sources.every(s => s.text === s.verifiedQuote && s.eventId.startsWith("answer_")));
  assert.ok(!JSON.stringify(card).includes(unrelated));
  assert.equal(read({}, { ...snapshot, entries: [...snapshot.entries].reverse() }).find(c => c.connection === "expectation")?.id, card.id);
  assert.ok(read({ today: "2026-09-01" }).every(c => c.sources.every(s => s.date <= "2026-09-01")));
  assert.equal(read({ connectionsOnly: true }).length, 0, "period views do not inherit the private reflection shelf");
  assert.equal(read({ periodStart: "2026-10-16" }).length, 0);
  const generatedOnly = snapshot.entries.map(entry => ({ ...entry, diary: entry.answerTexts[0], answerTexts: [] }));
  assert.equal(read({}, { entries: generatedOnly }).length, 0, "a rendered diary cannot supply original words");

  const plugin = new Plugin();
  plugin.app = { vault, metadataCache: { getFileCache: file => ({ frontmatter: file.frontmatter }) } };
  const { prepareReflections } = await loadWeeklyTestModule("src/reflection-shelf.ts");
  const shelf = async (asOf = today) => {
    const reading = seeingReading([], snapshot, { today: asOf });
    await prepareReflections(plugin.app, reading, asOf, () => true);
    return reading;
  };
  assert.equal((await shelf()).clues[0]?.id, card.id);
  const older = await shelf("2026-11-20");
  assert.equal(older.reflections[0]?.id, card.id);
  assert.ok(!older.clues.some(c => c.id === card.id), "older readings stay off the home page");
  plugin.observationRepository = new ObservationRepository(plugin.app);
  plugin.observationRepository.ensureFolder = async () => {};
  plugin.createProvider = () => assert.fail("local reflections must not request a model");
  plugin.refreshWeeklyEventViews = () => {};
  let unlocked = true, persisted;
  plugin.isPrivacyUnlocked = () => unlocked;
  plugin.saveData = async state => { persisted = state; };
  const [first, middle, , last] = card.sources;
  const has = (c, source) => c.sources.some(s => s.verifiedQuote === source.verifiedQuote);
  const apart = feedbackRule("apart", [first, last]);
  const pause = feedbackRule("pause", [middle]);
  const visible = () => read({ readingFeedback: plugin.readingFeedback, dismissed: plugin.dismissedConnections });
  await plugin.setConnectionHidden(card.id, true);
  assert.ok(!visible().some(c => c.id === card.id));
  await plugin.setConnectionHidden(card.id, false);
  await plugin.setReadingRule(apart, true);
  assert.ok(!visible().some(c => has(c, first) && has(c, last)));
  await plugin.setReadingRule(apart, false);
  await plugin.setReadingRule(pause, true);
  assert.ok(!visible().some(c => has(c, middle)));
  assert.ok(!JSON.stringify(persisted).includes(middle.verifiedQuote));
  await plugin.setReadingRule(pause, false);
  assert.ok(visible().some(c => c.id === card.id));
  const entry = snapshot.entries.find(e => e.date === middle.date);
  for (const answerTexts of [[middle.text, middle.text], [middle.text + middle.text], [middle.text, middle.text + unrelated]]) {
    const entries = snapshot.entries.map(e => e === entry ? { ...e, answerTexts } : e);
    assert.ok(!read({}, { ...snapshot, entries }).some(c => has(c, middle)), "a repeated quote must not link to an ambiguous occurrence");
  }
  const associated = { date: entry.date, filePath: entry.filePath, id: "earlier-event", summary: middle.text };
  const withAlias = { ...snapshot, eventRecords: [{ ...associated, status: "occurred" }] };
  const alias = { eventId: associated.id, date: associated.date };
  assert.equal(read({}, withAlias).find(c => c.connection === "expectation")?.id, card.id, "adding an event must not re-key an original quote");
  assert.ok(!read({ readingFeedback: [feedbackRule("pause", [alias])] }, withAlias).some(c => has(c, middle)));
  assert.ok(!read({ readingFeedback: [feedbackRule("apart", [first, alias])] }, withAlias).some(c => has(c, first) && has(c, middle)));
  for (const status of ["planned", "uncertain", "paused"]) {
    assert.ok(!read({}, { ...snapshot, eventRecords: [{ ...associated, status }] }).some(c => has(c, middle)), status);
  }
  for (const options of [
    { memories: [{ id: "diary:" + entry.id, status: "paused" }] },
    { callbackHistory: [{ id: middle.eventId, date: today, feedback: "rejected" }] },
    { reviewState: { rejectedClaims: [{ statement: middle.text }] } }
  ]) assert.ok(!read(options).some(c => has(c, middle)));

  const jumps = [], days = [];
  plugin.openJournalSession = (...args) => jumps.push(args);
  plugin.openJournalDate = date => days.push(date);
  const verify = () => verifyDiscovery(plugin.app, { evidenceRefs: card.sources });
  assert.equal(await verify(), true);
  const question = "什么时候我愿意请别人先看看？", thought = "也许和当时一起工作的人有关。";
  const save = () => savePersonalThought(plugin, question, thought, card);
  unlocked = false;
  await openSeeingSource(plugin, middle);
  assert.equal(jumps.length + days.length, 0);
  await assert.rejects(save(), /解锁/);
  await assert.rejects(plugin.setReadingRule(pause, true), /解锁/);
  unlocked = true;
  const cachedRead = vault.cachedRead;
  vault.cachedRead = file => { unlocked = false; return cachedRead(file); };
  await openSeeingSource(plugin, middle);
  assert.equal(jumps.length + days.length, 0, "locking during source resolution must also cancel navigation");
  unlocked = true;
  await assert.rejects(save(), /解锁/);
  vault.cachedRead = cachedRead;
  unlocked = true;
  const saved = await save();
  assert.ok(!files.get(vault.getAbstractFileByPath(saved.filePath)).includes(unrelated));
  const [{ snapshot: stored }] = await plugin.observationRepository.list();
  assert.equal(stored.inquiry.question, question);
  assert.equal(stored.inquiry.understanding, thought);
  assert.deepEqual(Array.from(stored.evidence, e => [e.date, e.verifiedQuote]), rows);
  const personal = { ...stored, generatedAt: today };
  assert.ok(!read({ snapshots: [personal] }).some(c => c.id === card.id), "an edited question still owns its saved evidence");
  const previous = { ...personal, generatedAt: "2026-08-17", evidence: stored.evidence.slice(0, 3) };
  const continued = options => seeingReading([], snapshot, { today, snapshots: [previous], ...options }).followups.get(stored.inquiry.id);
  assert.deepEqual(Array.from(continued()?.sources ?? [], s => s.date), [last.date], "new evidence belongs to the writer's renamed question");
  assert.ok(!continued({ readingFeedback: [apart] })?.sources.some(s => s.date === last.date));
  const { mirrorReadingEvidence } = await loadWeeklyTestModule("src/mirror.ts");
  const events = card.sources.slice(0, 3).map((source, i) => ({
    id: "prior-" + i, date: source.date, filePath: source.filePath, summary: source.text, status: "occurred"
  }));
  const catalog = events.map(e => ({ ...e, id: "evidence:" + e.id, sourceId: e.id }));
  for (const [focus, question] of [["changes", "我最近有哪些变化？"], ["question", "我最近睡得好吗？"]]) {
    const inquiry = { id: "other", status: "open", focus, question };
    const claims = focus === "changes" ? [{ key: "earlier", supportEvidenceRefs: catalog.map(e => e.id), counterEvidenceRefs: [] }] : [];
    const evidence = mirrorReadingEvidence(catalog, claims, inquiry);
    assert.equal(evidence.length, 3);
    const other = { id: "general", filePath: "general.md", generatedAt: previous.generatedAt, inquiry, evidence,
      maturity: { stage: "initial" }, analysis: { claims } };
    const result = seeingReading([], { ...snapshot, eventRecords: events }, { today, snapshots: [other] });
    assert.ok(!result.followups.has(inquiry.id), "an incidental AI citation does not mean the writer saved this reading");
    assert.ok(result.reflections.some(c => c.id === card.id), "a broad review must not displace a personal reflection");
  }
  for (const status of ["resting", "closed"]) {
    const quiet = { ...previous, inquiry: { ...previous.inquiry, status } };
    assert.equal(continued({ snapshots: [quiet] }), undefined);
    assert.ok(!read({ snapshots: [quiet] }).some(c => has(c, first)));
  }
  await openSeeingSource(plugin, stored.evidence[1]);
  assert.equal(jumps[0][0], middle.filePath);
  assert.equal(jumps[0][1], 0);
  assert.equal(jumps[0][2].kind, "answer");
  assert.equal(jumps[0][2].reference.verifiedQuote, middle.verifiedQuote);
  const stale = vault.getAbstractFileByPath(middle.filePath);
  files.set(stale, files.get(stale).replaceAll("帮我发现", "帮忙找出"));
  stale.stat.mtime++;
  assert.equal(await verify(), false);
  const invalid = await shelf();
  assert.ok(!invalid.reflections.length && !invalid.clues.some(c => c.id === card.id));
  await openSeeingSource(plugin, stored.evidence[1]);
  assert.equal(jumps.length, 1);
  assert.deepEqual(days, [middle.date], "a changed quote can only navigate by date");
  await assert.rejects(save(), /变化/);
  assert.equal((await plugin.observationRepository.list()).length, 1);

  // An older choice card used event IDs. The same passages can now be read via their original answers.
  const { snapshot: mixed, vault: mixedVault } = await indexOriginalJournals([
    ["2026-03-12", "临时让我帮忙，我还是答应了。"], ["2026-10-12", "临时让我帮忙，这次我拒绝了。"],
    ["2026-03-15", "我到底要不要换工作？"], ["2026-08-15", "我还是很纠结要不要换工作。"],
    ["2026-10-15", "换工作这件事，我终于发现我最在意的是能不能有自己的时间。"],
    ["2026-06-04", "我到底要不要学游泳？"], ["2026-10-19", "我已经学会了游泳。"]
  ]);
  mixed.eventRecords = mixed.entries.filter(e => e.date.endsWith("-12")).map((e, i) => ({
    id: "event-" + i, date: e.date, filePath: e.filePath, status: "occurred", summary: e.answerTexts[0]
  }));
  const together = options => seeingReading([], mixed, { today, ...options });
  const old = together({ connectionsOnly: true }).clues.find(c => c.connection === "choice");
  const newer = together().reflections.find(c => c.connection === "reaction");
  assert.ok(old && newer && old.id !== newer.id);
  assert.equal(together({ limit: 1 }).clues[0]?.connection, "question", "reflections must not crowd out a recent answer");
  const merged = together();
  await prepareReflections({ ...plugin.app, vault: mixedVault }, merged, today, () => true);
  assert.ok(!merged.clues.some(c => c.id === old.id), "the event and its quoted original get a single place in the reader");
  assert.ok(merged.clues.some(c => c.connection === "question"));
  const monthsLater = together({ today: "2026-12-27", dismissed: [old.id] });
  assert.ok(!monthsLater.reflections.some(c => c.id === newer.id), "a dismissed event pair stays quiet beyond the home window");
  const nextDay = { id: "later", filePath: "later.md", date: "2026-12-25", answerTexts: ["今天临时找我帮忙，我还是答应了。"] };
  const withLater = seeingReading([], { ...mixed, entries: [...mixed.entries, nextDay] }, { today: "2026-12-27", dismissed: [old.id] });
  assert.ok(withLater.reflections.some(c => c.connection === "reaction" && c.dates.includes(nextDay.date)),
    "an additional experience can bring back a skipped topic");
  for (const source of [old, newer]) {
    for (const options of [{ dismissed: [source.id] }, { readingFeedback: [feedbackRule("apart", source.sources)] },
      { readingFeedback: [feedbackRule("pause", [source.sources[0]])] }]) {
      const result = together(options);
      assert.ok(!result.reflections.some(c => c.id === newer.id), "respect an earlier decision on the same original passages");
      assert.ok(!result.clues.some(c => c.id === old.id));
      assert.ok(result.reflections.some(c => c.connection === "concern"), "unrelated reflections stay visible");
    }
  }
  // When all reflections belong to existing questions, only a pending follow-up needs checking.
  const { loadSeeingContext } = await loadWeeklyTestModule("src/seeing-context.ts");
  const year = new Date().getFullYear() - 1;
  const cached = await indexOriginalJournals(rows.map(([date, text]) => [year + date.slice(4), text]));
  const [thread] = read({ today: year + "-10-20" }, cached.snapshot);
  const pending = { ...personal, generatedAt: year + "-08-17", evidence: thread.sources.slice(0, 3).map(s => ({
    date: s.date, filePath: s.filePath, sourceId: s.eventId, fingerprint: s.fingerprint, verifiedQuote: s.verifiedQuote
  })) };
  const context = {
    app: { ...plugin.app, vault: cached.vault }, sharedMemory: { revision: 0 }, isPrivacyUnlocked: () => true,
    sharedMemorySnapshot: async () => ({ snapshot: cached.snapshot, items: [], revision: 0 }),
    observationRepository: { list: async () => [{ snapshot: pending }] }
  };
  const live = async () => (await loadSeeingContext(context, () => true)).reading.followups.get(pending.inquiry.id);
  assert.equal((await live())?.sources[0].verifiedQuote, last.verifiedQuote);
  const anchor = cached.vault.getAbstractFileByPath(thread.sources[1].filePath);
  const before = cached.files.get(anchor);
  cached.files.set(anchor, before.replaceAll("帮我发现", "帮忙找出"));
  anchor.stat.mtime++;
  assert.equal(await live(), undefined, "a new follow-up needs its original link to the saved question");
  cached.files.set(anchor, before);
  anchor.stat.mtime++;
  assert.equal((await live())?.sources[0].verifiedQuote, last.verifiedQuote);
  const edited = cached.vault.getAbstractFileByPath(thread.sources.at(-1).filePath);
  cached.files.set(edited, cached.files.get(edited).replaceAll("犹豫了很久", "改掉了这段话"));
  edited.stat.mtime++;
  assert.equal(await live(), undefined, "a stale index must not surface removed words as a new follow-up");
  process.stdout.write("Seeing reflections passed: mixed outcomes, private quotes, quiet rules, personal questions, source navigation and invalidation.\n");
}

// Exercise the other two readings with real saved Markdown, including a
// return to the original response and a doubt that persists after a rethink.
{
  const { indexOriginalJournals } = await import("./weekly-test-runtime.mjs");
  const { seeingReading } = await loadWeeklyTestModule("src/seeing-discoveries.ts");
  const { prepareReflections } = await loadWeeklyTestModule("src/reflection-shelf.ts");
  const { feedbackRule } = await loadWeeklyTestModule("src/reading-feedback.ts");
  const { journalLines, readingSnapshot } = await loadWeeklyTestModule("src/local-diary.ts");
  const today = "2026-12-27";
  const reaction = [
    ["2026-04-16", "同事临时让我帮忙加班，我答应了。"],
    ["2026-07-22", "同事又请我帮忙，我这次拒绝了。"],
    ["2026-12-15", "今天又临时找我帮忙，我还是接了下来。"]
  ];
  const dilemma = [
    ["2026-01-14", "我总在纠结要不要换工作，不知道离开这里是不是会好一点。"],
    ["2026-03-28", "这几个月还在想要不要换工作，舍不得的是现在的同事。"],
    ["2026-07-19", "我发现换工作这件事，自己最在意的是有时间陪家人。"],
    ["2026-12-22", "又想起换工作这件事，我还是没有想好。"]
  ];
  const { snapshot, vault } = await indexOriginalJournals([...reaction, ...dilemma]);
  const read = (data, options = {}) => seeingReading([], data, { today, ...options });
  const result = read(snapshot);
  await prepareReflections({ vault }, result, today, () => true);
  assert.deepEqual(Array.from(result.reflections, c => c.connection), ["concern", "reaction"]);
  const homeIds = result.clues.map(c => c.id);
  assert.equal(result.reflections.filter(c => homeIds.includes(c.id)).length, 1);
  assert.equal(result.clues[0]?.id, result.reflections[0].id);
  for (const [i, rows] of [dilemma, reaction].entries()) {
    const item = result.reflections[i];
    assert.deepEqual(Array.from(item.sources, s => [s.date, s.verifiedQuote]), rows);
    assert.equal(item.steps.length, rows.length);
    const apart = feedbackRule("apart", [item.sources[0], item.sources[1]]);
    assert.ok(!read(snapshot, { readingFeedback: [apart] }).reflections.some(c => c.id === item.id));
  }
  assert.equal(result.reflections[0].steps.at(-1), "仍有疑问");
  const oneMore = { id: "unresolved", filePath: "unresolved.md", date: "2026-12-26", answerTexts: ["最近我还是在纠结换工作这件事。"] };
  const continued = read({ ...snapshot, entries: [...snapshot.entries, oneMore] }).reflections.find(item => item.connection === "concern");
  assert.deepEqual(Array.from(continued.dates), [...dilemma.slice(0, 3).map(row => row[0]), oneMore.date],
    "a second late doubt should not crowd out the question that preceded the insight");
  const synthetic = (texts, offsets = ["01-01", "02-01", "03-01", "04-01"]) => ({
    entries: texts.map((text, n) => ({ date: "2026-" + offsets[n], id: "d" + n,
      filePath: n + ".md", answerTexts: [text], diary: text })), eventRecords: []
  });
  const found = (rows, dates) => read(synthetic(rows, dates)).reflections;
  for (const pair of [
    ["这次开会我没敢开口。", "今天开会，我提出了不同意见。"],
    ["遇到难题，我还是没有开口求助。", "今天卡住了，终于主动求助了。"],
    ["今天下班后没去运动。", "下班后去跑步了。"]
  ]) {
    assert.equal(found(pair)[0]?.connection, "reaction", pair[0]);
    assert.equal(found(pair, ["01-01", "01-01"]).length, 0, "one day is not two experiences");
  }
  const again = dilemma.slice(0, 3).map(row => row[1]);
  assert.equal(found(again, ["01-01", "01-05", "01-14"]).length, 0);
  assert.equal(found(again, ["01-01", "01-05", "01-15"])[0]?.connection, "concern");
  assert.equal(found(["我要不要练钢琴？", "这几周我还是在犹豫要不要练钢琴。",
    "现在我才发现，练钢琴这件事我更在意的是能不能一直喜欢它。"])[0]?.title, "练钢琴");
  for (const sample of [
    [again[0], again[2]], [again[0], again[0], again[2]],
    [again[0], "我一直在纠结要不要搬家。", again[2]],
    [...again.slice(0, 2), "我终于决定换工作了。"],
    [...again.slice(0, 2), "我终于发现换工作服是因为换季了。"],
    [...again.slice(0, 2), "妈妈说她终于发现自己不想换工作，最在意的是同事。"],
    [reaction[0][1], reaction[2][1]], [reaction[0][1], "今天朋友拒绝了一个临时请求。"],
    ["今天的会上我没敢开口。", "明天打算在会上提出不同意见。"],
    ["我以为拒绝临时请求会让同事生气。", "我今天拒绝了临时请求，朋友去比赛被拒绝了。"]
  ]) assert.equal(found(sample).length, 0, sample.join(" / "));

  const feared = "我担心如果把还没写好的方案发给同事，会显得自己不专业。";
  const act = "今天把还没写好的方案给同事看了。", reply = "他反而帮我发现了一个重要问题。";
  const snippet = act + " " + reply;
  const split = await indexOriginalJournals([["2026-09-03", feared], ["2026-10-09", snippet + "晚上去买菜。"]]);
  const display = read(split.snapshot);
  await prepareReflections({ vault: split.vault }, display, today, () => true);
  const [pair] = display.reflections;
  assert.equal(pair?.connection, "expectation");
  assert.equal(pair.sources[1].verifiedQuote, snippet, "a directly following reply keeps the exact original whitespace");
  const second = split.snapshot.entries.find(e => e.date === pair.sources[1].date);
  const parts = journalLines(second).slice(0, 2).map(line => ({ eventId: line.id, date: second.date }));
  for (const src of [...parts, pair.sources[1]]) {
    for (const rule of [feedbackRule("pause", [src]), feedbackRule("apart", [pair.sources[0], src])]) {
      assert.equal(read(split.snapshot, { readingFeedback: [rule] }).reflections.length, 0);
    }
  }
  const policy = readingSnapshot(split.snapshot, { readingFeedback: [feedbackRule("pause", [pair.sources[1]])] }).policy;
  assert.ok(parts.every(part => policy.isPaused(part.eventId)), "a paused combined quote cannot reappear as a single sentence");
  for (const outcome of [act, act + "妈妈给我提出了建议。", act + "\n" + reply, act + "又谈了一件别的事。" + reply,
    act + "他说朋友帮我找到了问题。", "明天打算把初稿发给同事，应该能省不少返工。"]) {
    assert.equal(found([feared, outcome]).length, 0, outcome);
  }
  assert.equal(found([feared, act, reply]).length, 0, "an isolated reply on another day cannot confirm an expectation");
  process.stdout.write("Seeing reactions, recurring questions and two-sentence feedback passed.\n");
}
