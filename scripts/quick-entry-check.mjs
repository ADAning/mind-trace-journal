import assert from "node:assert/strict";
import { loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";

const { default: Plugin } = await loadWeeklyTestModule("src/main.ts");
const { JournalRepository } = await loadWeeklyTestModule("src/storage.ts");
const { quickAnswer, quickAnswers } = await loadWeeklyTestModule("src/quick-entry.ts");
const { metricsFromFrontmatter } = await loadWeeklyTestModule("src/metrics.ts");
const { parseSavedJournal, parseFrontmatter } = await loadWeeklyTestModule("src/saved-journal.ts");
const { localDateString, addLocalDays } = await loadWeeklyTestModule("src/date-utils.ts");
const { writingNavigation } = await loadWeeklyTestModule("src/journal-navigation.ts");
const { restoreDrafts } = await loadWeeklyTestModule("src/dated-drafts.ts");
const day = n => localDateString(addLocalDays(new Date(), n));
const plugin = new Plugin();
const writes = [];
const contents = new Map();
plugin.app = {
  workspace: { getLeavesOfType: () => [] },
  metadataCache: { getFileCache: file => ({frontmatter: file.frontmatter}) },
  vault: {
    getMarkdownFiles: () => Array.from(contents.keys()),
    createFolder: async () => {},
    getAbstractFileByPath: path => [...contents.keys()].find(file => file.path === path) ?? null,
    read: async file => contents.get(file),
    create: async (path, text) => { const file = new TestFile(path); contents.set(file, text); return file; },
    process: async (file, change) => { contents.set(file, change(contents.get(file))); file.stat.mtime++; }
  }
};
plugin.isPrivacyUnlocked = () => true;
plugin.repository = new JournalRepository(plugin.app);
plugin.repository.ensureFolder = async () => {};
plugin.saveData = async data => { writes.push(structuredClone(data)); };
plugin.createProvider = () => assert.fail("quick capture must never use a provider");
plugin.markReviewStateDirty = () => {};
plugin.historyIndex = { invalidate: () => {} };
const note = quickAnswer("  午后去河边散步。 ", new Date(2025, 2, 15, 14, 6));
assert.equal(note.time, "14:06");
assert.equal(note.answer, "午后去河边散步。");
assert.throws(() => quickAnswer(" "), /先写/);
await assert.rejects(plugin.saveQuickEntry({day:day(1)}, note), /今天/);
// A single line creates a readable journal without starting a draft or calling a model.
const shortDay = day(-4);
await plugin.saveQuickEntry({day:shortDay}, note);
assert.equal(plugin.draft, null);
assert.equal(writes.length, 0);
const first = [...contents.keys()][0];
const firstText = contents.get(first);
const metadata = parseFrontmatter(firstText);
const single = parseSavedJournal(firstText, metadata).sessions[0];
assert.equal(single.source, "original");
assert.equal(single.diary, note.answer);
assert.equal(single.transcriptAnswers[0].answer, note.answer);
assert.equal(single.time, note.time);
assert.equal(single.generation, null);
assert.equal(single.ratings.mood.selfScore, null);
assert.equal(single.events.length, 0);
assert.equal(single.eventState, "ready");
assert.equal(metricsFromFrontmatter(metadata, first.path).date, shortDay);
assert.equal(metricsFromFrontmatter(metadata, first.path).energy, null);
await assert.rejects(plugin.saveQuickEntry({day:shortDay}, note), /已变化/);
const pasted = quickAnswer("## 09:05\n### 今日切片\n**原来的问题**\n> [!info]- 原始问答\n粘贴的文字\\n不换行 &#x23;");
await plugin.saveQuickEntry({day:shortDay, path:first.path, mtime:first.stat.mtime}, pasted);
const full = contents.get(first);
const appended = parseSavedJournal(full, parseFrontmatter(full)).sessions[0];
assert.equal(appended.diary, note.answer + "\n\n" + pasted.answer);
assert.equal(appended.transcriptError, "");
assert.equal(appended.transcriptAnswers[1].answer, pasted.answer);
assert.equal([...contents.values()].filter(c => parseFrontmatter(c)["mind-trace"] === true).length, 1);
await plugin.selectDraftDate(day(-6));
assert.equal(plugin.draft.untouched, true);
await plugin.saveQuickEntry({day:day(-6)}, pasted);
assert.equal(plugin.draft, null, "an untouched calendar selection is not a second pending diary");
const pastedFile = [...contents.keys()].at(-1);
assert.equal(parseSavedJournal(contents.get(pastedFile), parseFrontmatter(contents.get(pastedFile))).sessions[0].diary, pasted.answer);
// Leaving it as a draft is still available. Never strand an in-progress guided entry.
await plugin.saveQuickEntry({day:day(0),mode:"draft"}, note);
await assert.rejects(plugin.saveQuickEntry({day:day(0),mode:"original"}, note), /草稿已变化/);
assert.equal(plugin.draft.step, 0);
assert.equal(writingNavigation(plugin.draft).previous, undefined);
plugin.draft.inputBuffer = { text: "写到一半" };
plugin.draft.step = 2;
plugin.draft.answers.push({ kind:"core", question:plugin.draft.coreQuestions[0], answer:"原回答" });
await plugin.saveQuickEntry({day:day(-1),mode:"draft"}, note);
await plugin.saveQuickEntry({day:day(0)}, quickAnswer("河边很安静。"));
assert.equal(plugin.draft.step, 2);
assert.equal(plugin.draft.inputBuffer.text, "写到一半");
assert.equal(writingNavigation(plugin.draft).previous.saved.answer, "原回答");
const loaded = restoreDrafts(writes.at(-1));
assert.equal(quickAnswers(loaded.draft).length, 2);
assert.equal(quickAnswers(loaded.otherDrafts[day(-1)]).length, 1);
plugin.draft.generated = { diary:"原校样" };
plugin.draft.proof = { diary:"手工修改的正文", pendingEvents:{events:[{title:"待核对"}]} };
await plugin.saveQuickEntry({day:day(0)}, note);
assert.equal(plugin.draft.proof.diary, "手工修改的正文\n\n午后去河边散步。");
assert.equal(plugin.draft.generated.diary, "原校样");
assert.equal(plugin.draft.proof.pendingEvents.events[0].title, "待核对");
const draft = plugin.draft;
await plugin.saveQuickEntry({day:day(-5)}, note);
assert.equal(plugin.draft, draft);
assert.equal(plugin.draft.inputBuffer.text, "写到一半");
const date = addLocalDays(new Date(), -2);
const file = await plugin.repository.save({ratings:draft.ratings, answers:[note]}, {
  diary:"原有日记。", journalTitle:"雨后", events:[], facets:[], insights:[], themes:["天气"]
}, plugin.settings, date);
const target = { day:day(-2), path:file.path, mtime:file.stat.mtime };
await assert.rejects(plugin.saveQuickEntry({day:day(-2)}, note), /已变化/);
await plugin.saveQuickEntry(target, quickAnswer("后来雨停了。"));
const text = contents.get(file);
const parsed = parseSavedJournal(text, parseFrontmatter(text));
assert.equal(parsed.sessions.length, 1);
assert.equal(parsed.sessions[0].diary, "原有日记。\n\n后来雨停了。");
const legacy = text.replace("**补充** <!-- mt-original -->", "**补充**");
assert.equal(parseSavedJournal(legacy, parseFrontmatter(legacy)).sessions[0].diary, parsed.sessions[0].diary);
assert.match(parsed.sessions[0].transcriptAnswers.at(-1).question, /^随手记 · /);
assert.equal(plugin.draft, draft);
await assert.rejects(plugin.saveQuickEntry(target, note), /已变化/);
assert.equal(contents.get(file), text);
file.path = "已归档/河边.md";
const direct = { day:day(-2), path:file.path, readerPath:file.path, mtime:file.stat.mtime };
await assert.rejects(plugin.saveQuickEntry({...direct,day:day(-3)}, note), /日期或位置/);
await plugin.saveQuickEntry(direct, quickAnswer("从阅读页追加"));
assert.match(contents.get(file), /从阅读页追加/);
const literalPaste = quickAnswer("[!note]\n" + pasted.answer);
await plugin.saveQuickEntry({ ...direct, mtime:file.stat.mtime }, literalPaste);
const several = parseSavedJournal(contents.get(file), parseFrontmatter(contents.get(file))).sessions[0];
assert.equal(several.diary, [parsed.sessions[0].diary, "从阅读页追加", literalPaste.answer].join("\n\n"));
assert.equal(several.transcriptError, "");
assert.equal(several.transcriptAnswers[0].answer, note.answer);
assert.equal(several.transcriptAnswers.at(-1).answer, literalPaste.answer);
assert.equal(plugin.draft, draft);
file.path = "已归档/已改名.md";
await assert.rejects(plugin.saveQuickEntry(direct, note), /日期或位置/);
plugin.saveData = async () => { throw new Error("disk full"); };
await assert.rejects(plugin.saveQuickEntry({day:day(0)}, note), /disk full/);
assert.equal(plugin.draft, draft);
plugin.isPrivacyUnlocked = () => false;
await assert.rejects(plugin.saveQuickEntry({day:day(0)}, note), /解锁/);
process.stdout.write("Quick entry passed: no provider, separate days, draft editing, transcript, lock and stale-file protection.\n");

async function checkNaturalState() {
  const { stateMarks, statePeriod, groupMarks, countDates } = await loadWeeklyTestModule("src/natural-state.ts");
  const { eligibleEntries } = await loadWeeklyTestModule("src/local-diary.ts");
  const row = (date, ...answerTexts) => ({ filePath: date + ".md", date, sessionIndex: 0, answerTexts });
  const signals = text => Array.from(stateMarks(row("2026-02-14",text)), r => [r.dimension,r.label,r.when,r.activity]);
  const launch = "今天项目终于上线了，大家一起出去庆祝，特别开心。回到家已经累得不想动了。";
  assert.deepEqual(signals(launch), [["mood","开心","","项目交付"],["energy","疲惫","回到家",""]]);
  assert.deepEqual(signals("早上去跑步很开心，晚上加班特别累。"),
    [["mood","开心","早上","跑步"],["energy","疲惫","晚上","加班"]]);
  assert.deepEqual(signals("她跑步回来很开心，我很累。"), [["energy","疲惫","",""]]);
  assert.deepEqual(signals("我不开心，但是我不太累。"), [["mood","不开心","",""],["energy","不太累","",""]]);
  assert.deepEqual(signals("她今天不开心，我也被她带得有点郁闷。"), [["mood","烦闷","",""]]);
  assert.deepEqual(signals("我今天没有压力。"), [["stress","没什么压力","",""]]);
  assert.deepEqual(signals("开完评审会，我松了一口气。"), [["stress","压力缓了些","","开会"]]);
  assert.deepEqual(signals("晚上压力很大。"), [["stress","压力大","晚上",""]]);
  for (const text of ["我不觉得很累。","我没有不开心。","上班到凌晨两点。","心情 4/5，压力 1/5。",
    "她说她很开心。","朋友说他特别累，我没说什么。","今天爸爸很开心。","今天我朋友很累。","我觉得她很累。",
    "如果能顺利毕业，我一定很开心。","同事说：“特别开心！”","同事说：我很累。","明天我应该会很累。","听说今天他压力很大。",
    "你是不是压力很大？","我昨天好累。","我买了一袋开心果。","跑了十公里。","今天压力大小怎样？"]) {
    assert.deepEqual(signals(text), [], text);
  }
  const sample = row("2026-03-02",launch);
  assert.equal(stateMarks({ ...row(sample.date,"今天陈小川很开心。"),events:[{elements:[{kind:"person",name:"陈小川"}]}] }).length,0);
  const held = Object.freeze({ ...sample, mood:1, energy:5, stress:4, diary:"压力很大。" });
  const marks = stateMarks(held);
  assert.equal(marks.length, 2);
  assert.ok(marks.every(mark => launch.includes(mark.words) && mark.source.verifiedQuote === mark.words));
  assert.equal(new Set(marks.map(mark => mark.source.eventId)).size, 2);
  assert.equal(stateMarks({ ...held,answerTexts:[] }).length,0);
  assert.equal(stateMarks({ ...held,eventState:"invalid" }).length,0);
  assert.equal(stateMarks(row(sample.date,launch,launch)).length,0);
  const entries = [
    row("2026-02-01","散步后很开心。"),row("2026-02-03","去公园散步，挺高兴。"),row("2026-02-04","很累。"),
    row("2026-02-28","开完会有点压力。"),sample,row("2026-03-01","在河边散步，特别开心。","去公园散步，还是很开心。"),
    row("2026-03-01","下班后去散步，特别开心也很累。"),row("2026-03-03","和同事散步，心里很平静。"),
    row("2026-03-04","这次开会压力很大。"),row("2026-03-05","回到家很累。")
  ];
  const bounds = { start:"2026-03-01", end:"2026-03-03" };
  const monthly = statePeriod(entries, bounds, "month");
  assert.equal(monthly.previous.start,"2026-02-01");
  assert.equal(monthly.previous.end,"2026-02-03");
  assert.equal(monthly.priorDays,2);
  assert.equal(monthly.days,3);
  assert.equal(countDates(monthly.previousMarks),2);
  assert.equal(monthly.current.some(mark => mark.dimension === "stress"),false);
  assert.equal(groupMarks(monthly.current).find(g => g.label === "开心").dates,2);
  assert.deepEqual(Array.from(monthly.activities, a => [a.name,a.days]),[["散步",2]]);
  assert.deepEqual(Array.from(monthly.activities[0].labels, a => a.dates),[1,1,1]);
  const seven = statePeriod(entries,{start:"2026-02-25",end:"2026-03-03"},"7");
  assert.equal(seven.previous.start,"2026-02-18");
  assert.equal(seven.previous.end,"2026-02-24");
  assert.equal(statePeriod(entries,{start:"",end:bounds.end},"all").previous,undefined);
  assert.equal(statePeriod(entries,{start:bounds.start,end:"2026-03-31"},"2026-03").previous.end,"2026-02-28");
  const src = {entries:[sample],eventRecords:[{id:"d3",filePath:sample.filePath}]};
  assert.equal(eligibleEntries(src,{},[{id:"event:d3",status:"rejected"}]).length,0);
  assert.equal(eligibleEntries(src,{longMemory:{followups:[{eventId:"d3",status:"paused",date:"2025-01-31"}]}}).length,0);
  const obs = {generatedAt:"2026-03-01",inquiry:{id:"q",status:"closed"},evidence:[{filePath:sample.filePath}]};
  assert.equal(eligibleEntries(src,{},[],[obs]).length,0);
  assert.equal(eligibleEntries(src,{},[],[obs,{generatedAt:"2026-03-04",inquiry:{id:"q",status:"open"}}]).length,1);
  process.stdout.write("Natural state passed: verbatim evidence, separate scores, speakers, mixed feelings, matched time windows, activities and privacy.\n");
}
await checkNaturalState();
