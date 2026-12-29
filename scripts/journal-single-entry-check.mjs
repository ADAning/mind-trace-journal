import assert from 'node:assert/strict';
import { loadWeeklyTestModule, TestFile, TestFolder } from './weekly-test-runtime.mjs';
const { JournalRepository } = await loadWeeklyTestModule('src/storage.ts');
const { parseSavedJournal, parseFrontmatter } = await loadWeeklyTestModule('src/saved-journal.ts');
const files = [];
const contents = new Map();
const folders = new Map();
let writes = 0;
const app = { metadataCache: { getFileCache: file => ({frontmatter: file.frontmatter}) }, vault: {
  getMarkdownFiles: () => files,
  getAbstractFileByPath: path => files.find(file => file.path === path) ?? folders.get(path) ?? null,
  read: async file => contents.get(file),
  createFolder: async path => { const folder = new TestFolder(path); folders.set(path, folder); return folder; },
  create: async (path, content) => { const file = new TestFile(path); files.push(file); contents.set(file, content); writes++; return file; },
  process: async (file, change) => { const value = change(contents.get(file)); contents.set(file,value); file.stat.mtime++; writes++; }
}};
const repository = new JournalRepository(app);
repository.ensureFolder = async () => {};
const settings = {pathSchemaVersion:2, rootFolder:'Mind Trace', journalFolder:'日记'};
const draft = {ratings:{mood:3,energy:3,stress:3},answers:[{question:'今天怎样？',answer:'散步后心情不错。'}]};
const entry = {diary:'今天散步了。', events:[], facets:[], insights:[], themes:['生活']};
const date = new Date(2026,8,20,20);
const file = await repository.save(draft,entry,settings,date);
const original = contents.get(file);
const historical = original.replace("### 今日切片", "### 今日切片\n\n- **行走**：沿河散步。\n- **生活**：沿河散步！\n- **行走**：晚饭后又走了两公里。");
const historicalSession = parseSavedJournal(historical, parseFrontmatter(historical)).sessions[0];
assert.equal(historicalSession.facets.length, 1);
assert.equal(historicalSession.facets[0].summary, "沿河散步。晚饭后又走了两公里。");
assert.equal(writes, 1, "reading an older journal must not rewrite it");
assert.throws(() => parseSavedJournal(original + '\n## 22:00\n### 日记\n第二次记录',parseFrontmatter(original)),/每天只能/);
assert.throws(() => parseSavedJournal(original,{...parseFrontmatter(original),mood:[3,4]}),/每天只能/);
const {metricsFromFrontmatter} = await loadWeeklyTestModule('src/metrics.ts');
assert.equal(metricsFromFrontmatter({...parseFrontmatter(original),mood:[3,4],energy:[3,4],stress:[3,4]}),null);

assert.equal(parseSavedJournal(original,parseFrontmatter(original)).sessions.length,1);
await assert.rejects(repository.save(draft,entry,settings,date),/已有日记/);
assert.equal(writes,1);
// A fresh repository must also detect renamed files before metadata indexing has caught up.
file.path = 'Mind Trace/日记/改过名字.md';
const fresh = new JournalRepository(app); fresh.ensureFolder = async () => {};
await assert.rejects(fresh.save(draft,entry,settings,date),/已有日记/);
assert.equal(contents.get(file),original);
const updated = await repository.supplementDiary(file,[{question:'后来呢？',answer:'晚上还读了书。\n## 21:00'}],file.stat.mtime);
const parsed = parseSavedJournal(updated,parseFrontmatter(updated));
assert.equal(parsed.sessions.length,1,'补充不能新增独立记录');
assert.match(parsed.sessions[0].diary,/今天散步了/);
assert.match(parsed.sessions[0].diary,/晚上还读了书/);
assert.equal(parsed.sessions[0].transcriptAnswers.length,2);
assert.equal(parsed.sessions[0].ratings.mood.selfScore,3);
await assert.rejects(repository.supplementDiary(file,[{question:'后来？',answer:'新内容'}],1),/发生了修改/);
assert.equal(contents.get(file),updated);
const replacement = {sessionIndex:0,source:parsed.sessions[0],entry:{...entry,diary:'重新整理后仍是一篇。'},assessment:{mood:{score:3,reason:'测试'},energy:{score:3,reason:'测试'},stress:{score:3,reason:'测试'}}};
await assert.rejects(repository.updateJournalSessions(file,parsed,[replacement,{...replacement,sessionIndex:1}],file.stat.mtime),/只能更新/);
await assert.rejects(repository.updateSessionEvents(file,1,[],file.stat.mtime),/只有一篇/);
assert.equal(contents.get(file),updated);
const regenerated = await repository.updateJournalSessions(file,parsed,[replacement],file.stat.mtime);
assert.equal(parseSavedJournal(regenerated,parseFrontmatter(regenerated)).sessions.length,1);
assert.match(regenerated,/重新整理后仍是一篇/);
{
  // The Obsidian list editor quotes numeric items. Reading and indexing must agree.
  const quoted = original.replace('mood: [3]\nenergy: [3]\nstress: [3]', 'mood:\n  - "2"\nenergy:\n  - "4"\nstress:\n  - "5"');
  const props = parseFrontmatter(quoted);
  const self = text => Object.values(parseSavedJournal(text, parseFrontmatter(text)).sessions[0].ratings).map(r => r.selfScore);
  assert.deepEqual(self(quoted), [2, 4, 5]);
  const indexed = metricsFromFrontmatter(props, file.path);
  assert.deepEqual([indexed.mood, indexed.energy, indexed.stress], [2, 4, 5]);
  assert.equal(props.mood[0], "2");
  for (const mood of [[""], [" 2"], ["2/5"], ["0"], ["6"], ["1.5"], [true], [null], [2.5], ["2", "1"], "2"]) {
    assert.equal(metricsFromFrontmatter({ ...props, mood }, file.path), null);
    assert.throws(() => parseSavedJournal(quoted, { ...props, mood }));
  }
  const { ratingAction } = await loadWeeklyTestModule('src/rating-editor.ts');
  const actionLabel = text => ratingAction({}, "2026-09-20", parseSavedJournal(text, parseFrontmatter(text)).sessions[0].ratings, () => {}).label;
  const empty = { mood: null, energy: null, stress: null };
  const scores = { mood: 2, energy: 4, stress: 5 };
  const cleared = await repository.updateReading(file, regenerated, { ratings: empty });
  assert.equal(actionLabel(cleared), "补自评");
  assert.deepEqual(self(cleared), [null, null, null]);
  assert.match(cleared, /\| 心情 \| — \| 3\/5 \| — \|/);
  const rated = await repository.updateReading(file, cleared, { ratings: scores });
  assert.equal(actionLabel(rated), "修改自评");
  assert.match(rated, /\| 心情 \| 2\/5 \| 3\/5 \| AI 高 1 分 \|/);
  const ai = parseSavedJournal(rated, parseFrontmatter(rated)).sessions[0].ratings.mood;
  assert.equal(ai.aiScore, 3);
  assert.equal(ai.reason, "测试");
  const spaced = rated.replace("### 状态对照\n\n", "### 状态对照\n  \n");
  contents.set(file, spaced);
  const changed = await repository.updateReading(file, spaced, { ratings: { ...scores, mood: 5 } });
  assert.match(changed, /\| 心情 \| 5\/5 \| 3\/5 \| AI 低 2 分 \|/);
  const custom = changed.replace("AI 低 2 分", "自定义的说明");
  contents.set(file, custom);
  await assert.rejects(repository.updateReading(file, custom, { ratings: scores }), /状态对照表/);
  assert.equal(contents.get(file), custom);
  const initial = quoted.replace('mood:\n  - "2"', 'mood: [] # 保留注释').replace('energy:\n  - "4"', 'energy: []')
    .replace('stress:\n  - "5"', 'stress: []\ncustom: "自定义"').replaceAll('\n', '\r\n');
  contents.set(file, initial);
  const partial = await repository.updateReading(file, initial, { ratings: { ...empty, energy: 4 } });
  assert.equal(partial, initial.replace('energy: []', 'energy: [4]'));
  assert.equal(actionLabel(partial), "补自评");
  const complete = await repository.updateReading(file, partial, { ratings: scores });
  assert.equal(complete, partial.replace('mood: []', 'mood: [2]').replace('stress: []', 'stress: [5]'));
  assert.ok([...contents.values()].some(text => text.includes(partial) && text.includes('mind-trace-backup: true')));
  const beforeNoop = writes;
  assert.equal(await repository.updateReading(file, complete, { ratings: scores }), complete);
  assert.equal(beforeNoop, writes);
  for (const energy of [0, 6, 1.1, "4", undefined]) {
    await assert.rejects(repository.updateReading(file, complete, { ratings: { ...scores, energy } }), /自评/);
  }
  await assert.rejects(repository.updateReading(file, partial, { ratings: empty }), /未覆盖/);
  assert.equal(contents.get(file), complete);
  contents.set(file, quoted);
  const rescored = await repository.updateReading(file, quoted, { ratings: { ...scores, mood: 5 } });
  assert.equal(rescored, quoted.replace('mood:\n  - "2"', 'mood: [5]'));
  assert.deepEqual(self(rescored), [5, 4, 5]);
  process.stdout.write("Self-ratings passed: quoted lists, partial and empty days, edits, AI history, backups, unchanged prose and conflicts.\n");
}
files.splice(0); contents.clear();
const monthly = new TestFile('Mind Trace/日记/月报.md',{'mind-trace':true,date:'2026-09-20','report-type':'monthly'});
files.push(monthly);contents.set(monthly,'---\nmind-trace: true\ndate: 2026-09-20\nreport-type: monthly\n---\n月报');
assert.equal(fresh.findDateFile('Mind Trace/日记','2026-09-20'),null);
await fresh.save(draft,entry,settings,date);
assert.equal(files.length,2,'月报不应阻止当天日记');
process.stdout.write('Single daily journal, duplicate-save, supplement, conflict and mixed-report checks passed.\n');

const followupEntry = { ...entry, microAction: ["确认请假", "带好证件\n放进包里", "给朋友回信"], selfQuestion: ["什么还想继续？", "今天的疑问是什么？"] };
const followupFile = await repository.save(draft, followupEntry, settings, new Date(2026, 8, 21, 20));
const followupContent = contents.get(followupFile);
const followupSession = parseSavedJournal(followupContent, parseFrontmatter(followupContent)).sessions[0];
assert.deepEqual(Array.from(followupSession.microAction), followupEntry.microAction);
assert.deepEqual(Array.from(followupSession.selfQuestion), followupEntry.selfQuestion);
const paragraphContent = followupContent.replace("- 确认请假\n- 带好证件\n  放进包里\n- 给朋友回信", "旧版一小步");
assert.throws(() => parseSavedJournal(paragraphContent, parseFrontmatter(paragraphContent)), /列表格式/);
assert.throws(() => parseSavedJournal(original, {...parseFrontmatter(original), "mind-trace-version": 3}), /不支持的日记格式/);

const { draftInputKey, draftInputText, storeDraftInput, DraftDataWriter } = await loadWeeklyTestModule('src/draft-autosave.ts');
const { recordAnswer } = await loadWeeklyTestModule('src/conversation.ts');
const { generateJournal } = await loadWeeklyTestModule("src/generation.ts");
const duplicateResponse = JSON.stringify({ ...entry, facets: [
  { category: "日常", summary: "一起散步" }, { category: "运动", summary: "一起散步。" },
  { category: "日常", summary: "又一起逛了书店" }
] });
for (const repair of [false, true]) {
  const calls = [];
  const provider = { generate: async (_messages, purpose) => {
    calls.push(purpose);
    return repair && purpose === "journal" ? "invalid" : duplicateResponse;
  } };
  const generated = await generateJournal(provider, draft, "", { reflectionTone: "gentle", customInstructions: "" });
  assert.deepEqual(calls, repair ? ["journal", "repair"] : ["journal"]);
  assert.equal(generated.facets.length, 1);
  assert.equal(generated.facets[0].summary, "一起散步。又一起逛了书店");
  const saved = await repository.save(draft, generated, settings, new Date(2026, 8, repair ? 23 : 22, 20));
  const markdown = contents.get(saved);
  assert.equal((markdown.match(/一起散步/g) ?? []).length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(parseSavedJournal(markdown, parseFrontmatter(markdown)).sessions[0].facets)), JSON.parse(JSON.stringify(generated.facets)));
}
const unfinished = {step:1,adaptiveCount:0,pendingQuestion:null,generated:null,answers:[]};
const question = '今天怎样？';
const key = draftInputKey(unfinished,question);
assert.equal(storeDraftInput(unfinished,key,question,'输入一半\n  保留空格'),true);
const reloaded = JSON.parse(JSON.stringify(unfinished));
assert.equal(draftInputText(reloaded,question),'输入一半\n  保留空格');
assert.equal(draftInputText(reloaded,'别的问题'),'', 'never restore into a different question');
recordAnswer(reloaded,question,'输入一半',true);
assert.equal(draftInputText(reloaded,question),'');
assert.equal(storeDraftInput(reloaded,key,question,'迟到的输入'),false,'old view cannot overwrite next step');
assert.equal(reloaded.answers.length,1);
assert.equal(storeDraftInput(unfinished,key,question,''),true);
assert.equal(draftInputText(unfinished,question),'','intentional clearing is saved');
let release;
const gate = new Promise(resolve=>{release=resolve;});
const saved=[];
const writer = new DraftDataWriter(async data=>{if(!saved.length)await gate; saved.push(data);});
const first=writer.save({draft:{text:'早期输入'}});
const mutable={draft:{text:'后来输入'}};
const second=writer.save(mutable);
mutable.draft.text='未入队的修改';
const clear=writer.save({draft:null});
release();await Promise.all([first,second,clear]);
assert.equal(saved.at(-1).draft,null,'pending autosave cannot resurrect a cleared draft');
assert.equal(saved.length,2,'coalesce intermediate keystrokes during a slow write');
let fail=true; const retry=new DraftDataWriter(async data=>{if(fail)throw new Error('disk failure');saved.push(data);});
await assert.rejects(retry.save({draft:'失败'}),/disk failure/);
fail=false;await retry.save({draft:'重试成功'});
assert.equal(saved.at(-1).draft,'重试成功');
process.stdout.write('Unsubmitted draft: reload, question isolation, clear, write ordering and retry checks passed.\n');

// Only the writer enforces light endings. Opening a saved note keeps all historical lists.
const { generateFollowUp } = await loadWeeklyTestModule("src/generation.ts");
const dailySettings = { reflectionTone: "gentle", customInstructions: "" };
const withAnswer = answer => ({ ...draft, answers: [{ kind: "core", question: "今天想记下什么？", answer }] });
const fixed = output => ({ generate: async () => JSON.stringify(output) });
const quiet = await generateJournal(fixed({ ...entry, insights: ["风很凉。", "天色暗了。"], microAction: ["坚持每天运动"], selfQuestion: ["散步有什么意义？"] }),
  withAnswer("今天散步了。"), "", dailySettings);
assert.equal(quiet.insights.length, 1);
assert.equal(quiet.microAction.length + quiet.selfQuestion.length, 0);
const plans = await generateJournal(fixed({ ...entry, microAction: ["还书", "取快递", "订票"], selfQuestion: ["什么时间适合练琴？"] }),
  withAnswer("明天还书、取快递。朋友说他明天订票。我想继续观察什么时间适合练琴？"), "", dailySettings);
assert.deepEqual(Array.from(plans.microAction), ["还书", "取快递"]);
assert.deepEqual(Array.from(plans.selfQuestion), ["什么时间适合练琴？"]);
const revised = await generateJournal(fixed({ ...entry, diary: "昨晚和朋友聊了很久。", microAction: ["报班"] }), withAnswer("我还没打算报班。"), "", dailySettings);
assert.equal(revised.microAction.length, 0);
for (const answer of ["明天还书？", "明天要去还书吗？", "明天不用还书。", "明天会不会去还书。"]) {
  const undecided = await generateJournal(fixed({ ...entry, microAction: ["还书"] }), withAnswer(answer), "", dailySettings);
  assert.equal(undecided.microAction.length, 0);
}
const ask = question => fixed({ question, continue: true, usedCandidateId: null });
assert.equal((await generateFollowUp(ask("动起来这件事，你准备怎么做？"), withAnswer("今天已经出去散步了。"))).continue, false);
assert.equal((await generateFollowUp(ask("你是放心了，还是更挂心？"), withAnswer("朋友也说不清原因。"))).continue, false);
assert.equal((await generateFollowUp(ask("你今天说的排练，和上周提到的是同一场吗？"), withAnswer("今天终于排练了。"))).continue, true);
assert.equal((await generateFollowUp({ generate() { throw Error("不应再问"); } }, withAnswer("就这些。"))).continue, false);
const correct = "昨天给朋友发了消息，今天才收到回复。";
const incorrect = correct.replace("昨天", "早上");
const dated = text => ({ ...entry, diary: text, events: [{ type: "experience", status: "occurred", title: "收到回复", summary: text,
  arguments: [{ role: "related", label: "活动", entity: { name: "通信", kind: "activity" } }], relations: [], traces: [] }] });
for (const bad of [dated(incorrect), { ...dated(incorrect), diary: correct }]) {
  const purposes = [];
  const fixedTime = await generateJournal({ generate: async (messages, purpose) => {
    purposes.push(purpose);
    return JSON.stringify(purpose === "repair" ? dated(correct) : bad);
  } }, withAnswer(correct), "", dailySettings);
  assert.deepEqual(purposes, ["journal", "repair"]);
  assert.equal(fixedTime.diary, correct);
  assert.equal(fixedTime.events[0].summary, correct);
}
await assert.rejects(generateJournal(fixed(dated(incorrect)), withAnswer(correct), "", dailySettings), /日期/);
process.stdout.write("Daily editing passed: stop, correction, date repair, explicit plans, open questions and quiet endings.\n");

// The saved reader may reflow a page, without editing its body, transcript or event evidence.
const { proofOffset, readingBreaks, readingCopy, readingHighlights, suggestedJournalTitle } = await loadWeeklyTestModule("src/journal-reading.ts");
const { DEFAULT_SETTINGS, normalizePluginSettings } = await loadWeeklyTestModule("src/defaults.ts");
assert.equal(DEFAULT_SETTINGS.journalRuledLines, true);
assert.equal(normalizePluginSettings({}).journalRuledLines, true);
assert.equal(normalizePluginSettings(normalizePluginSettings({ journalRuledLines: false })).journalRuledLines, false);
const day = { diary: "傍晚去了河边。今天心情 3/5，精力 3/5，压力 3/5。\n\n在桥头碰到了爸爸。", ratings: parsed.sessions[0].ratings };
assert.equal(readingCopy(day), "傍晚去了河边。\n\n在桥头碰到了爸爸。");
const proof = { diary: day.diary, ratings: { mood: 3, energy: 3, stress: 3 } };
assert.equal(readingCopy(proof), readingCopy(day));
assert.equal(readingCopy({ ...proof, ratings: { ...proof.ratings, stress: 5 } }), day.diary);
assert.equal(proofOffset(proof.diary, readingCopy(proof).split("\n\n"), 1, 2), proof.diary.indexOf("头碰"));
assert.equal(proof.diary, day.diary);
const twice = "🌙 看月亮。\n\n看月亮。";
assert.equal(proofOffset(twice, ["🌙 ", "看月亮。", "看月亮。"], 2, 1), twice.lastIndexOf("月亮"));
assert.equal(readingCopy({ ...day, transcriptAnswers: [{ answer: "心情 3/5，精力 3/5，压力 3/5。" }] }), day.diary);
const different = day.diary.replace("压力 3/5", "压力 2/5");
assert.equal(readingCopy({ ...day, diary: different }), different);
const quoted = "他当时说：“" + "小时候，渡船会在岸边等雾散。".repeat(8) + "”";
const longPage = "雪落在栏杆上。".repeat(10) + quoted + "后来我们坐车回家。".repeat(9);
const cuts = Array.from(readingBreaks(longPage, []));
assert.ok(cuts.length > 0);
assert.ok(cuts.every(i => i <= longPage.indexOf(quoted) || i >= longPage.indexOf(quoted) + quoted.length));
assert.equal(readingBreaks(longPage, [{ start: 0, end: longPage.length }]).length, 0);
assert.equal(suggestedJournalTitle({ ...day, events: [{ title: "下班" }, { title: "桥头碰到了爸爸" }], themes: ["爸爸"] }), "桥头碰到了爸爸");
const generatedPage = await generateJournal(fixed({ ...entry, journalTitle: "  河边的灯光  " }), draft, "", dailySettings);
assert.equal(generatedPage.journalTitle, "河边的灯光");
const pageFile = await repository.save(draft, generatedPage, settings, new Date(2026, 8, 24, 21));
const page = contents.get(pageFile);
const parsePage = str => parseSavedJournal(str, parseFrontmatter(str));
assert.equal(parsePage(page).journalTitle, generatedPage.journalTitle);
const title = "河边的灯光 [冬日] #1";
const renamed = await repository.updateReading(pageFile, page, { title });
assert.equal(parsePage(renamed).journalTitle, title);
assert.equal(renamed.slice(renamed.indexOf("## ")), page.slice(page.indexOf("## ")));
await assert.rejects(repository.updateReading(pageFile, page, { title: "过期修改" }), /未覆盖/);
assert.equal(contents.get(pageFile), renamed);
await assert.rejects(repository.updateReading(pageFile, renamed, { title: "   " }), /标题/);
const quote = { start: 0, text: "今天散步" };
const highlighted = await repository.updateReading(pageFile, renamed, { highlights: [quote] });
assert.equal(parsePage(highlighted).sessions[0].diary, generatedPage.diary);
assert.equal(parsePage(highlighted).sessions[0].transcriptMarkdown, parsePage(page).sessions[0].transcriptMarkdown);
assert.equal(readingHighlights(parsePage(highlighted).sessions[0].highlights, generatedPage.diary).length, 1);
assert.equal(readingHighlights([quote], "内容有变。").length, 0);
assert.equal(readingHighlights([quote], "傍晚。今天散步了。")[0].start, 3);
assert.equal(readingHighlights([quote], "昨天。今天散步，今天散步。").length, 0);
assert.equal(await repository.updateReading(pageFile, highlighted, { highlights: [] }), renamed);
const titledRegeneration = await repository.updateJournalSessions(pageFile,parsePage(renamed),[{ ...replacement, source:parsePage(renamed).sessions[0] }],pageFile.stat.mtime);
assert.equal(parsePage(titledRegeneration).journalTitle, title);
process.stdout.write("Saved journal reading passed: titles, reflow, ratings, highlights, regeneration and write conflicts.\n");

const { eventIndexLabels, eventPassages } = await loadWeeklyTestModule("src/journal-event-index.ts");
const { buildDiaryEvidence } = await loadWeeklyTestModule("src/journal-surface.ts");
const linked = (text, events) => eventPassages(text, events, buildDiaryEvidence(text, events).ranges);
const prose = "🌙 天已经黑了。\n\n爸爸说：“桥上还能看见落日！”我们就顺着河堤又走了一站。";
const walk = { title: "我们错过了回家的车，顺着河堤又走了一站" };
const walking = linked(prose, [walk, { title: "看见落日" }, { title: "顺着河堤" }]);
assert.equal(walking.length, 2);
assert.equal(walking[0].text, "爸爸说：“桥上还能看见落日！”");
assert.equal(walking[1].text, "我们就顺着河堤又走了一站。");
assert.deepEqual(Array.from(walking[1].events), [0, 2]);
for (const hit of walking) assert.ok(prose.replaceAll("\n", "").startsWith(hit.text, hit.start));
assert.equal(eventIndexLabels([walk], [walking[1].text])[0], "顺着河堤又走了一站");
assert.equal(walk.title, "我们错过了回家的车，顺着河堤又走了一站");
assert.equal(eventIndexLabels([{ title: "今天没能和爸爸在桥头见面。" }])[0], "没能和爸爸在桥头见面");
assert.equal(eventIndexLabels([{ title: "约好下班后一起吃饭，最后没去" }])[0], "约好下班后一起吃饭，最后没去");
assert.equal(eventIndexLabels([{ title: "如果天气好转，就照原来的计划出门" }])[0], "如果天气好转，就照原来的计划出门");
const similarTitles = [{ title: "在桥头等爸爸下班，后来一起去散步" }, { title: "在桥头等爸爸下班，后来一起去买菜" }];
assert.equal(new Set(eventIndexLabels(similarTitles, ["在桥头等爸爸下班。", "在桥头等爸爸下班。"])).size, 2);
assert.equal(linked("爸爸去买菜。", [{ title: "爸爸去上班", arguments: [{ entity: { name: "爸爸" } }] }]).length, 0);
assert.equal(linked("我到了桥头。又到了桥头。", [{ title: "到了桥头" }]).length, 0);
assert.equal(eventPassages("雪停了。我们沿着河岸散步。", [{ title: "沿河岸边慢慢散步", summary: "沿着河边走" }], [])[0].text, "我们沿着河岸散步。");
process.stdout.write("Journal event index passed: labels, sentence matching, shared passages and ambiguous evidence.\n");

// Read from either column without opening the ledger or changing its selection.
const { linkJournalEvents } = await loadWeeklyTestModule("src/journal-folio.ts");
function hoverTarget() {
  const classes = new Set();
  const listeners = {};
  return {
    classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } },
    has: name => classes.has(name),
    addEventListener: (name, fn) => { listeners[name] = fn; },
    send: (name, event = {}) => listeners[name](event),
    matches: () => true, closest() { return this; }
  };
}
const sideButtons = [hoverTarget(), hoverTarget(), hoverTarget()];
const partA = hoverTarget(), partB = hoverTarget(), partC = hoverTarget();
const oldMark = Object.assign(hoverTarget(), { dataset: { evidenceEventIndex: "2" } });
const bodyPane = Object.assign(hoverTarget(), { querySelectorAll: () => [oldMark] });
linkJournalEvents(sideButtons, [[partA, partB], [partA, partB], [partC]], bodyPane, null);
const activeRows = () => sideButtons.flatMap((b, i) => b.has("is-linked") ? [i] : []);
bodyPane.send("mouseover", { target: { closest: () => partA } });
assert.deepEqual(activeRows(), [0, 1]);
assert.ok([partA, partB].every(part => part.has("mt-event-traced") && !part.has("mt-event-lit")));
bodyPane.send("mouseout", { relatedTarget: partB });
assert.deepEqual(activeRows(), [0, 1]);
bodyPane.send("mouseout", { relatedTarget: partC });
assert.deepEqual(activeRows(), [2]);
assert.ok(!partA.has("mt-event-traced") && partC.has("mt-event-traced"));
bodyPane.send("mouseout", { relatedTarget: null });
assert.deepEqual(activeRows(), []);
bodyPane.send("mouseover", { target: partA, buttons: 1 });
assert.deepEqual(activeRows(), []);
sideButtons[1].send("focus");
assert.deepEqual(activeRows(), [1]);
assert.ok(partA.has("mt-event-lit") && partB.has("mt-event-lit"));
bodyPane.send("mouseover", { target: oldMark });
assert.deepEqual(activeRows(), [2]);
assert.equal(partA.has("mt-event-lit"), false);
bodyPane.send("mouseout", { relatedTarget: hoverTarget() });
assert.deepEqual(activeRows(), [1]);
sideButtons[1].send("blur");
assert.deepEqual(activeRows(), []);
sideButtons[2].send("mouseenter");
assert.ok(partC.has("mt-event-lit"));
sideButtons[2].send("mouseleave");
assert.ok(!partC.has("mt-event-lit"));
oldMark.send("focus");
assert.deepEqual(activeRows(), [2]);
oldMark.send("blur");
assert.deepEqual(activeRows(), []);
const proofButton = hoverTarget(), proofMark = hoverTarget();
linkJournalEvents([proofButton], [[]], null, { querySelectorAll: () => [proofMark] });
proofButton.send("mouseenter");
assert.ok(proofMark.has("is-evidence-focused"));
proofButton.send("mouseleave");
assert.ok(!proofMark.has("is-evidence-focused"));
process.stdout.write("Two-way journal links passed: shared sentences, pointer exit, drag, keyboard and proof.\n");

const { facetIcon, eventStatus } = await loadWeeklyTestModule("src/journal-notes.ts");
assert.equal(facetIcon("未解决"), "bookmark");
assert.equal(facetIcon("待确认的工作"), "bookmark");
assert.equal(facetIcon("心情"), "heart");
assert.equal(facetIcon("身体"), "leaf");
assert.equal(facetIcon("朋友"), "users");
assert.equal(facetIcon("自定义"), "feather");
assert.equal(eventStatus("occurred"), "");
assert.deepEqual(["planned", "ongoing", "uncertain", "blocked", "resolved"].map(eventStatus), ["计划中", "进行中", "待确认", "受阻", "已收尾"]);
process.stdout.write("Journal notes passed: pending categories, custom facets and non-default event states.\n");
