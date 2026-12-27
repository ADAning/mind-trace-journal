import assert from "node:assert/strict";
import { loadWeeklyTestModule, indexOriginalJournals } from "./weekly-test-runtime.mjs";

const read = name => loadWeeklyTestModule("src/" + name + ".ts");
const [
  { rediscoverHistorySessions },
  { projectMemory, queryMemory }, { sharedHistorySearch, sharedHistoryCandidates }, { historyRange, readingTone },
  { historyRequest }, { readingSnapshot, journalLines, writingMemories }, { feedbackRule, normalizeQuietRules, readingGroupId, readingPolicy },
  { relatedOriginal, entrySource }, { locateAnswer }, { seeingReading }, { default: Plugin }, { parseMemoryAnswer }
] = await Promise.all([
  "saved-journal", "shared-memory", "shared-memory-ui", "history-recall",
  "history-reading", "local-diary", "reading-feedback", "reading-returns", "answer-reference", "seeing-discoveries", "main", "long-memory"
].map(read));

async function indexNotes(rows, ratings) {
  return (await indexOriginalJournals(rows, ratings)).snapshot;
}

const notes = [
  ["2026-03-05", "晚饭后沿着河边跑步，跑完感觉很放松。"],
  ["2026-05-16", "今天去河边跑步，回来反倒更烦躁了。"],
  ["2026-09-07", "晚上沿着河边跑步，今天很放松。"],
  ["2026-09-08", "去河边跑步，途中看见一只小狗。"]
];
const questions = ["跑步", "河边跑步", "跑步以后我会放松吗？", "跑步以后我会烦躁吗？", "跑步之后我通常有什么感受？"];

const asOf = "2026-12-26";
const data = snapshot => ({ snapshot, items: projectMemory(snapshot, {}, {}, [], asOf) });
const ask = (source, text, date = asOf) => sharedHistorySearch(source, text, date);
const dates = rows => Array.from(rows, r => r.date).sort();
const snapshot = await indexNotes(notes);
const source = data(snapshot);
for (const q of questions) {
  const result = ask(source, q);
  assert.deepEqual(dates(result.candidates), notes.map(n => n[0]), q);
  assert.ok(result.candidates.every(r => r.original?.verifiedQuote === r.excerpt));
  assert.equal(result.scope.first, notes[0][0]);
  assert.equal(result.scope.last, notes.at(-1)[0]);
}
assert.deepEqual(dates(ask(source, "只看跑步后很放松的几次").candidates), [notes[0][0], notes[2][0]]);
assert.deepEqual(dates(ask(source, "只看跑步后更烦躁的几次").candidates), [notes[1][0]]);
assert.deepEqual(dates(ask(source, "只看跑步后很累的几次").candidates), []);
assert.equal(ask(source, "跑步", "2029-12-25").candidates.length, 4);
assert.equal(ask(source, "去年跑步", "2029-01-03").candidates.length, 0);
assert.equal(ask(source, "去年跑步", "2027-01-03").candidates.length, 4);
assert.equal(ask(source, "跑步", "2026-04-01").candidates.length, 1);
assert.equal(ask(source, "2026 年 5 月跑步").candidates.at(0).date, "2026-05-16");
assert.equal(ask(source, "2026-04-01 至 2026-09-07 跑步").candidates.length, 2);
assert.equal(ask(source, "2026年2月30日跑步").candidates.length, 0);
assert.equal(ask(source, "2027 年跑步").candidates.length, 0);
assert.equal(historyRange("上周", "2026-01-01").start, "2025-12-22");
assert.equal(historyRange("上个月睡眠", "2024-03-01").end, "2024-02-29");
assert.equal(historyRange("最近7天", "2026-01-03").start, "2025-12-28");
assert.equal(historyRange("十年前想过的事", asOf, 7).start, "2026-12-20");
assert.equal(queryMemory(source.items, snapshot, { purpose: "history", text: "跑步", asOf, historyDays: 10 }).items.length, 0);
assert.equal(readingTone("跑步没有让我放松。"), "harder");
assert.equal(readingTone("跑完很放松，但膝盖不舒服。"), "mixed");
assert.equal(readingTone("如果去跑步会放松吗？"), "mention");

const more = await indexNotes([
  ["2022-01-11", "今天晨跑，反倒更烦躁了。"],
  ["2026-03-10", "看见同事在操场跑步，他说很放松。"],
  ["2026-03-11", "小安去了河边跑步，回来很开心。"],
  ["2026-03-12", "我没去跑步，找了一本书。"],
  ["2026-03-13", "明天打算去跑步，也许会放松。"],
  ["2026-03-14", "我和小安一起去慢跑，回来有点疲惫。"],
  ["2026-03-15", "我昨晚睡不着，起来读了本书。"],
  ["2026-03-16", "我上午跑步后很放松。晚饭后又跑了两公里，这次很累。不要发送这一句。"],
  ["2026-03-17", "我去跑步。回来还是很烦躁。"],
  ["2026-03-18", "白桦设计做完了。"]
]);
const other = data(more);
assert.deepEqual(dates(ask(other, "跑步后我会放松吗？").candidates), ["2022-01-11", "2026-03-14", "2026-03-16", "2026-03-16", "2026-03-17"]);
assert.deepEqual(dates(ask(other, "2022 年跑步").candidates), ["2022-01-11"]);
assert.deepEqual(dates(ask(other, "我过去失眠的时候怎么处理的？").candidates), ["2026-03-15"]);
assert.equal(ask(other, "看见同事在操场跑步").candidates.some(r => r.date === "2026-03-10"), true);
assert.equal(ask(other, "我去跑步以后有什么感受？").candidates.find(r => r.date === "2026-03-17").excerpt, "我去跑步。回来还是很烦躁。");
Object.defineProperty(more, "recallGroups", { value: [{kind: "entity", label: "白桦", members: ["project:白桦设计", "project:纸船计划"]}] });
assert.deepEqual(dates(ask(other, "纸船计划").candidates), ["2026-03-18"]);
assert.equal(ask(other, "纸船计划跑步").candidates.length, 0);

const contexts = data(await indexNotes([
  ["2026-09-15", "我一直担心春山项目不能按时交付。"],
  ["2026-09-16", "今天春山项目的验收单签好了。"],
  ["2026-10-01", "云岭项目终于交付了。"],
  ["2026-10-03", "我不想麻烦别人，选择了自己扛。"],
  ["2026-10-04", "我终于开口请教经理，解决了难题。"],
  ["2026-10-05", "我跑步后没有放松，反而更烦躁。"],
  ["2026-10-06", "早上没睡好，下午跑步后很放松。"],
  ["2026-10-07", "去河边看见别人跑步，他很放松。"]
]));
for (const q of ["春山项目", "我以前是怎么处理春山项目的？", "之前提到过的春山项目后来怎么样了？"]) {
  assert.deepEqual(dates(ask(contexts, q).candidates), ["2026-09-15", "2026-09-16"]);
}
assert.deepEqual(dates(ask(contexts, "遇到困难我总会主动求助吗？").candidates), ["2026-10-03", "2026-10-04"]);
assert.deepEqual(dates(ask(contexts, "只看跑步后没放松的几次").candidates), ["2026-10-05"]);
assert.deepEqual(dates(ask(contexts, "只看跑步后很放松的几次").candidates), ["2026-10-06"]);
assert.deepEqual(dates(ask(contexts, "跑步后会放松吗？").candidates), ["2026-10-05", "2026-10-06"]);

const many = data(await indexNotes([
  ["2021-02-12", "我去慢跑，回来反倒更烦躁了。"],
  ...Array.from({ length: 22 }, (_, i) => ["2026-12-" + String(i + 1).padStart(2, "0"), "去跑步，回来感觉很放松。"])
]));
const full = ask(many, "跑步以后我会放松吗？");
const chosen = sharedHistoryCandidates(many, "跑步以后我会放松吗？", asOf);
assert.equal(full.candidates.length, 23);
assert.equal(chosen.length, 16);
assert.ok(chosen.some(c => c.date === "2021-02-12"));
assert.deepEqual(dates(chosen), dates(full.candidates.slice(0, 16)));
assert.equal(full.candidates.filter(c => c.tone === "harder").length, 1);

const narrow = ask(other, "2026-03-16 跑步").candidates;
assert.equal(new Set(narrow.map(r => r.id)).size, 2);
const request = historyRequest("跑步", [narrow[0]]);
const payload = JSON.parse(request.at(-1).content);
assert.deepEqual(Object.keys(payload.candidates[0]).sort(), ["date", "excerpt", "ref", "source"]);
assert.equal(payload.candidates.length, 1);
assert.equal(payload.candidates[0].excerpt, narrow[0].excerpt);
assert.doesNotMatch(JSON.stringify(request), /不要发送这一句|\.md|fingerprint|filePath/);
assert.ok(!JSON.stringify(request).includes(narrow[1].excerpt));
assert.throws(() => historyRequest("跑步", []));
assert.throws(() => historyRequest("跑步", full.candidates));
assert.equal(parseMemoryAnswer('{"points":[{"text":"这一晚的记录","refs":["E1"]}]}', [narrow[0]]).length, 1);


assert.throws(() => parseMemoryAnswer('{"points":[{"text":"不在来源里","refs":["E2"]}]}', [narrow[0]]), /引用/);
const doc = {date: narrow[0].date, sessions: [{transcriptAnswers: [{ answer: more.entries.find(e => e.date === narrow[0].date).answerTexts[0] }]}]};
assert.equal(locateAnswer(doc, narrow[0].original).quote, narrow[0].excerpt);
doc.sessions[0].transcriptAnswers[0].answer += "更正了这段。";
assert.equal(locateAnswer(doc, narrow[0].original), null);

// One distinctly anchored event may be paused without losing a separate memory.
// A partial view must never put the entire day back into the card through a title or field.
const past = "2024-12-26";
const oldText = "和同事讨论合作计划。她又提了原来的报价。雨停后看到了双彩虹。";
const row = { date:past, id: "day", filePath:"a.md", sessionIndex:0, time:"21:00", diary:oldText, answerTexts:[oldText],
  journalTitle:"合作与彩虹", themes:["讨论合作"], fields:[{ text:"报价" }], events:[] };
const event = (id, summary) => ({ id, date:past, filePath:"a.md", sessionIndex:0, eventIndex:0, status:"occurred", summary, title:summary });
const events = [event("work", "和同事讨论合作计划"), event("rainbow", "雨停后看到了双彩虹")];
const newer = { ...row, id: "new", date: asOf, filePath:"b.md", journalTitle:"晚间散步", fields:[], diary:"沿着湖边散步。", answerTexts:["沿着湖边散步。"], themes:[] };
const both = { entries: [row,newer], eventRecords: events };
const work = { eventId:"work", date:past, text:"和同事讨论合作计划" };
const pause = feedbackRule("pause", [work]);
const filtered = readingSnapshot(both, {readingFeedback:[pause]});
const safe = filtered.entries.find(r => r.date === past);
assert.ok(safe);
assert.equal(safe.diary, "雨停后看到了双彩虹。");
assert.equal(safe.journalTitle, "");
assert.doesNotMatch(JSON.stringify(safe), /合作|报价|同事/);
const relatedMemory = data(both).items;
const writing = writingMemories(both, relatedMemory, [pause]);
assert.ok(writing.some(m => m.id === "event:rainbow"));
assert.ok(writing.every(m => !m.text.includes("合作") && !m.text.includes("报价")));
assert.ok(relatedMemory.some(m => m.text.includes("合作")));
const corrected = {snapshot:both,items:relatedMemory.map(m => m.id === "event:work" ?
  { ...m, text:"讨论内容已更正。",revision:"revised" } : m)};
assert.equal(ask(corrected,"合作").candidates.length, 0);
const remaining = ask(corrected,"双彩虹").candidates;
assert.ok(remaining.some(r => r.original?.text.includes("双彩虹")));
assert.ok(remaining.every(r => !r.excerpt.includes("报价")));
assert.ok(ask(corrected,"已更正").candidates.some(r => r.revision));
assert.equal(row.diary, oldText);
assert.equal(row.answerTexts[0], oldText);
assert.equal(filtered.eventRecords.length, 1);
assert.equal(filtered.eventRecords[0].id, "rainbow");
const daily = rediscoverHistorySessions(filtered.entries, new Date(asOf + "T21:00:00"), {policy:filtered.policy});
assert.equal(daily[0].kind, "anniversary");
assert.equal(daily[0].excerpt, "雨停后看到了双彩虹。");
assert.ok(!JSON.stringify(pause).includes("合作"));
const rawWork = { date:past, eventId:journalLines(row)[0].id };
const rawPause = readingSnapshot(both, {readingFeedback:[feedbackRule("pause",[rawWork])]});
assert.ok(rawPause.blocked.has("work"));
assert.ok(filtered.policy.isPaused(rawWork.eventId));
assert.equal(readingSnapshot({entries:[row],eventRecords:[event("work", "不确定是哪一件")]}, {readingFeedback:[pause]}).entries.length, 0);
assert.equal(readingSnapshot(both, {}).entries[0].diary, oldText);
assert.equal(readingSnapshot(both, {}, [{id:"event:work",revision:"changed"}]).entries[0].diary, "雨停后看到了双彩虹。");
assert.equal(normalizeQuietRules([pause, pause, null, { ...pause, id:"wrong" }, { ...pause, refs:[] }]).length, 1);

const returnHistory = await indexNotes([[past,"沿着河边跑步，回来反而更烦躁了。"],[asOf,"去操场慢跑，很放松。"]]);
const older = returnHistory.entries.find(e => e.date === past);
const latest = returnHistory.entries.find(e => e.date === asOf);
const pair = [entrySource(older), entrySource(latest)];
const apart = feedbackRule("apart",pair);
assert.equal(feedbackRule("apart",[...pair].reverse()).id, apart.id);
assert.equal(relatedOriginal(latest,[older]).contrast,true);
assert.equal(relatedOriginal(latest,[older], {policy:readingPolicy([apart])}), null);
assert.equal(relatedOriginal(latest,[older], {canReturn:()=>false}), null);
assert.equal(relatedOriginal(latest,[older], {dismissed:[readingGroupId(pair)]}), null);
const clues = (ops={}) => seeingReading([], returnHistory, {today: asOf, ...ops}).clues;
assert.equal(clues()[0]?.connection, "contrast");
assert.equal(clues({readingFeedback:[apart]}).length, 0);
assert.equal(clues({dismissed:[readingGroupId(pair)]}).length, 0);
const hideOld = feedbackRule("pause", [pair[0]]);
assert.equal(clues({readingFeedback:[hideOld]}).length, 0);
assert.equal(readingSnapshot(returnHistory, {readingFeedback:[apart]}).entries.length, 2);
assert.equal(readingSnapshot(returnHistory, {readingFeedback:[hideOld]}).entries.length, 1);
assert.equal(ask(data(returnHistory), "跑步").candidates.length, 2, "voluntary search remains available");
assert.equal(relatedOriginal(latest,[{...older,answerTexts:["朋友在跑步，回来很烦躁。"]}]), null);
const stateOnly = await indexNotes([["2025-03-07","今天很疲惫，早早回了家。"],[asOf,"今天很疲惫。"]]);
const returns = rediscoverHistorySessions(stateOnly.entries, new Date(asOf+"T21:00:00"));
assert.ok(returns.some(c => c.kind === "state" && c.reason.includes("疲惫")));
assert.ok(stateOnly.entries.every(e => !Number.isFinite(e.mood) && !Number.isFinite(e.energy)));
const plugin = new Plugin();
plugin.app = {workspace:{getLeavesOfType:()=>[]}};
plugin.isPrivacyUnlocked = () => true;
plugin.refreshWeeklyEventViews = () => {};
plugin.emitMetricsChanged = () => {};
plugin.persist = async () => {};
await Promise.all([plugin.setReadingRule(pause,true), plugin.setReadingRule(apart,true)]);
assert.equal(plugin.readingFeedback.length, 2);
await plugin.setReadingRule(apart,false);
assert.equal(plugin.readingFeedback.length, 1);
plugin.persist = async () => { throw new Error("write failed"); };
await assert.rejects(plugin.setReadingRule(pause, false), /write failed/);
assert.equal(plugin.readingFeedback.length, 1);
plugin.isPrivacyUnlocked = () => false;
await assert.rejects(plugin.setReadingRule(pause, false), /解锁/);
process.stdout.write("History recall passed: full dates, original passages, varied results, consent, individual pauses, reversible links and unscored rediscovery.\n");
