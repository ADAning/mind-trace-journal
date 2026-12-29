import assert from "node:assert/strict";
import { loadWeeklyTestModule, indexOriginalJournals } from "./weekly-test-runtime.mjs";
const { projectMemory, queryMemory, memoryContext, applyMemoryRevisions, normalizeSharedMemory, reviseMemory } = await loadWeeklyTestModule("src/shared-memory.ts");
const { followUpMaterials } = await loadWeeklyTestModule("src/follow-up-context.ts");
const { JournalView } = await loadWeeklyTestModule("src/journal-view.ts");
const { createDraft } = await loadWeeklyTestModule("src/defaults.ts");
const { feedbackRule } = await loadWeeklyTestModule("src/reading-feedback.ts");
const Plugin = (await loadWeeklyTestModule("src/main.ts")).default;
const asOf = "2026-04-02", yesterday = "2026-04-01", earlier = "2026-03-31";
const answers = ["上午和编辑讨论插图，晚上去见了阿禾。坐了一会儿。她说我误解了她，其实没那个意思。", "还在想那句话。"];
const query = { purpose: "follow-up", text: answers.join("\n"), recentDays: 7, historyDays: 365, beforeDate: asOf, asOf, limit: 12 };
const person = { kind: "person", name: "阿禾" };
const meet = (id, date, summary, traces = [], entity = person) => ({
  id, date, filePath: "private/" + date + ".md", sessionIndex: 0, eventIndex: 0, time: "20:00",
  title: "记录" + id, summary, type: "interaction", status: "occurred", elements: [entity], traces: traces.map(kind => ({ kind }))
});
const first = meet("before", earlier, "阿禾把画册合上了，我以为她不认同这幅画。", ["thought","emotion"]);
const prior = meet("reflection", yesterday, "我担心阿禾看不上这幅画，想起来有点难受。", ["thought","emotion"]);
const noise = Array.from({length: 9}, (_, i) => meet("side" + i, i < 3 ? yesterday : "2026-03-27",
  "阿禾和编辑讨论插图，晚上去见了印刷厂，今天看第" + i + "稿。"));
const older = Array.from({length: 10}, (_, i) => meet("old" + i, "2025-10-01", "阿禾和编辑讨论插图，晚上去看第" + i + "场展览。"));
const rows = [...noise, ...older, first, prior, meet("today", asOf, "阿禾和编辑讨论插图，同日内容不能进入"),
  meet("future", "2026-04-03", "阿禾和编辑讨论插图，未来内容不能进入")];
const snapshot = { entries: [], eventRecords: rows };
const items = projectMemory(snapshot, {}, {}, [], asOf);
const select = (changes = {}, source = items, data = snapshot) => queryMemory(source, data, { ...query, ...changes });
const found = select();
assert.equal(found.items.length, 12);
assert.equal(found.recent.length, 8);
assert.equal(found.baseline.length, 4);
assert.deepEqual(Array.from(found.items.slice(0, 2), m => m.id).sort(), ["event:before", "event:reflection"],
  "the interpretation and its origin must survive stronger literal matches on the same person");
assert.equal(new Set(found.items.map(m => m.id)).size, 12);
assert.equal(select({ recentDays: 1 }).recent.every(m => m.end === yesterday), true);
assert.ok(select({ recentDays: 1 }).recent.some(m => m.id === "event:reflection"));
assert.ok(select({ recentDays: 1, limit: 40 }).items.length <= 12);
assert.ok(select({ limit: 2 }).items.length <= 2);
assert.equal(select({ text: "今天觉得还是那个时候。" }).items.length, 0);
assert.equal(select({ text: "今天去看海。" }).items.length, 0);
assert.equal(select({ text: "" }).items.length, 0);
assert.ok(select({ text: "阿禾来送书了。" }).items.every(m => !m.reason.includes("前情")), "a name alone is not a continuation");
assert.ok(select({ text: "和阿禾看了展览。\n另一件事，终于收到回复。" }).items.every(m => !m.reason.includes("前情")),
  "unrelated answers cannot lend a person to a continuation cue");
const noOlder = select({ historyDays: 7 });
assert.equal(noOlder.items.length, 11, "unused slots can go to the other group, without padding");
assert.ok(noOlder.items.every(m => m.end >= "2026-03-26"));
const empty = select({ recentDays: 0 });
assert.equal(empty.items.length, 0);
assert.equal(empty.coverage.recentDays, 0);
const withPref = projectMemory(snapshot, {}, {}, [{ text: "少问细节", date: asOf }], asOf);
for (const controls of [{ preferencesOnly: true }, { recentDays: 0 }]) {
  const only = select(controls, withPref);
  assert.deepEqual(Array.from(only.items, m => m.kind), ["preference"]);
  assert.doesNotMatch(followUpMaterials(only).history, /阿禾|画册/);
}

const options = { history: [], now: new Date(asOf + "T22:00") };
const compressed = followUpMaterials(found, options);
assert.ok(compressed.history.length < memoryContext(found).length);
assert.doesNotMatch(compressed.history, /private\/|\.md|同日内容|未来内容|event:|fingerprint/);
assert.equal(compressed.history.split("画册合上了").length, 2, "event and its own supporting quote are sent only once");
assert.equal(compressed.candidates.length, 3);
const mention = compressed.candidates.find(c => c.sourceId === "event:reflection");
assert.equal(mention.filePath, prior.filePath);
assert.equal(followUpMaterials(found).candidates.length, 0);
assert.ok(!followUpMaterials(found, { ...options, history: [{ id: "event:reflection", status: "shown", date: yesterday }] })
  .candidates.some(c => c.sourceId === "event:reflection"));
const laterDisplay = { id: "event:reflection", status: "shown", feedback: "none", date: "2026-04-03" };
assert.ok(followUpMaterials(found, { ...options, history: [laterDisplay] })
  .candidates.some(c => c.sourceId === "event:reflection"), "later displays do not suppress a backfill");
assert.ok(!followUpMaterials(found, { ...options, history: [laterDisplay, { ...laterDisplay, date: yesterday }] })
  .candidates.some(c => c.sourceId === "event:reflection"), "earlier repeats still count after sync");
assert.ok(!followUpMaterials(found, { ...options, history: [{ ...laterDisplay, feedback: "rejected" }] })
  .candidates.some(c => c.sourceId === "event:reflection"), "a rejection is still respected");

const file = { id: "prior", date: yesterday, filePath: prior.filePath, sessionIndex: 0, themes: [],
  diary: "忙着出门。".repeat(260) + "阿禾合上画册。我一度担心她不喜欢封面。" };
Object.defineProperty(file, "answerTexts", { value: ["这句仅在原始回答里，留在本地。"] });
const thin = { ...prior, summary: "阿禾合上画册", traces: [] };
const local = { entries: [file], eventRecords: [thin] };
const fromDiary = projectMemory(local, {}, {}, [], asOf);
const contextOf = memories => followUpMaterials(select({}, memories, local), options).history;
const longText = contextOf(fromDiary);
assert.match(longText, /不喜欢封面/, "a short event cannot displace a reason late in the diary");
assert.doesNotMatch(longText, /仅在原始回答|(?:忙着出门。){3}/);
const correct = (status, text) => applyMemoryRevisions(fromDiary, reviseMemory(normalizeSharedMemory(null), fromDiary[0],
  { status, text }, 0, new Date(yesterday + "T23:00")), asOf);
assert.match(contextOf(correct("confirmed", "阿禾已经看完画册。")), /已经看完画册/);
assert.doesNotMatch(contextOf(correct("confirmed", "阿禾已经看完画册。")), /封面|合上画册/);
for (const status of ["paused", "rejected", "expired", "needs-review"]) {
  assert.doesNotMatch(contextOf(correct(status, "阿禾合上画册")), /封面|合上画册/);
}
const { snapshot: quick } = await indexOriginalJournals([[yesterday, "我已经提交春季画展报名表，等着审核。"]]);
const project = select({ text: "春季画展报名终于有结果了。" }, projectMemory(quick, {}, {}, [], asOf), quick);
assert.equal(project.items.length, 1);
assert.match(project.items[0].reason, /前情/);
assert.match(followUpMaterials(project).history, /等着审核/);
const short = { entries: [{ ...file, diary: "我以为阿和不认可我的稿子。" }], eventRecords: [] };
const passage = select({ text: "阿和解释了一下，说我误会了。" }, projectMemory(short, {}, {}, [], asOf), short);
assert.match(passage.items[0].reason, /前情/);
const groups = [{ kind: "entity", label: "画室老师", members: ["person:阿禾", "person:小禾"] }];
const aliased = select({ text: "小禾刚才解释了这件事。" }, projectMemory(snapshot, { groups }, {}, [], asOf),
  { ...snapshot, recallGroups: groups });
assert.ok(aliased.items.slice(0, 2).some(m => m.id === "event:reflection" && m.reason.includes("前情")));
const earlierOnly = select({ beforeDate: yesterday });
assert.ok(earlierOnly.items.every(m => m.end < yesterday));
assert.ok(!select({ beforeDate: "2026-04-03" }).items.some(m => m.end >= asOf));
const oldAnswer = meet("stale", "2025-01-01", "阿禾和编辑讨论插图，过期内容。");
const across = { ...first, id: "mixed", counterSources: [] };
const mixed = projectMemory({ eventRecords: [oldAnswer, across] }, {}, {}, [], asOf);
const inference = { ...mixed[1], id: "review:private/path.md", origin: "review", hypothesis: true, counterSources: mixed[0].sources };
assert.equal(select({}, [inference]).items.length, 0, "all sources, including counterexamples, stay inside the permitted window");
const explanation = { ...inference, text: "画册可能不用改", counterSources: [fromDiary[0].sources[0]] };
const note = followUpMaterials({ ...found, items: [explanation] }, options);
assert.equal(note.candidates.length, 0, "derived observations cannot be cited as a direct diary entry");
assert.match(note.history, /"hypothesis":true/);
assert.match(note.history, /counterEvidence/);
assert.match(note.history, /阿禾合上画册/);
assert.doesNotMatch(note.history, /private|path\.md/);
const many = found.items.map((m,i) => ({ ...m, text: "记录".repeat(850) + i, counterSources: explanation.counterSources }));
const capped = followUpMaterials({ ...found, items: many }, options);
assert.ok(capped.history.length <= 12000);
const encoded = capped.history.split("\n").filter(row => row.startsWith("{")).map(row => JSON.parse(row));
assert.ok(encoded.length > 0 && encoded.length < many.length);
assert.ok(encoded.every(row => row.counterEvidence.length === 1), "never discard a counterexample to fit a row");
assert.ok(capped.candidates.every(c => encoded.some(row => row.id === c.id)));
const correctedDay = applyMemoryRevisions(fromDiary, reviseMemory(normalizeSharedMemory(null), fromDiary[1],
  { status: "confirmed", text: "阿禾看完画册后把它还给了我。", note: "已核对当天原文" }, 0, new Date(yesterday + "T23:00")), asOf);
const amended = followUpMaterials(select({ text: "阿禾说了上次画册的事。" }, correctedDay, local)).history;
assert.match(amended, /已核对当天原文/);
assert.equal(amended.split("还给了我").length, 2);
assert.doesNotMatch(amended, /封面|合上画册/);
process.stdout.write("Follow-up recall passed: dated context, competing same-person events, short notes, compact quotes, controls and corrections.\n");

// Exercise the actual view, host and prompt builder without an API call or any saved files.
const host = new Plugin();
host.app = { vault: { getMarkdownFiles: () => [] }, metadataCache: { getFileCache: () => null } };
host.isPrivacyUnlocked = () => true;
host.historyIndex = { load: async () => snapshot };
host.settings.historyDays = 7;
const ref = e => ({ eventId: e.id, date: e.date });
host.readingFeedback = [feedbackRule("pause", [ref(prior)])];
assert.doesNotMatch(await host.sharedMemoryContext(query), /看不上这幅画/);
host.readingFeedback = [feedbackRule("apart", [ref(first), ref(prior)])];
const separated = await host.querySharedMemory(query);
assert.equal(separated.items.filter(m => ["event:before", "event:reflection"].includes(m.id)).length, 1);
host.readingFeedback = [];
const draft = createDraft(host.settings);
host.draft = draft;
draft.entryDate = asOf;
draft.answers = answers.map((answer, i) => ({ kind: "core", answer, question: draft.coreQuestions[i] }));
draft.step = draft.coreQuestions.length + 1;
const view = Object.create(JournalView.prototype);
view.plugin = host;
view.leaf = { view };
view.busy = false;
view.sessionCallbackCount = 0;
view.render = () => {};
let calls = 0, shown, sent;
host.setDraft = async v => { assert.equal(v, draft); };
host.recordCallbackShown = candidate => { shown = candidate; return true; };
host.createProvider = () => ({ generate: async (messages, purpose) => {
  calls++;
  assert.equal(purpose, "follow-up");
  sent = messages;
  return JSON.stringify({ continue: true, question: "听她解释后，你还想记下什么？", usedCandidateId: mention.id });
} });
await view.decideFollowUp(draft);
assert.equal(calls, 1);
assert.equal(shown.sourceId, "event:reflection");
assert.equal(view.lastShownCallback.candidate.filePath, prior.filePath);
assert.match(sent[0].content, /不再让用户从头复述/);
assert.equal(sent[1].content.split("看不上这幅画").length, 2, "candidate carries an id, not a second copy");
assert.doesNotMatch(sent[1].content, /private\/|\.md|event:reflection/);
assert.ok(sent[1].content.includes(mention.id + "（2026-04-01）"));
await view.decideFollowUp(draft);
assert.equal(calls, 2);
assert.match(sent[1].content, /不主动引用旧事/);
assert.match(sent[1].content, /画册合上了/);
host.settings.historyDays = 0;
host.historyIndex.load = () => { throw new Error("history disabled"); };
assert.equal((await view.recallJournalMemory(draft, "follow-up")).items.length, 0);
process.stdout.write("Follow-up integration passed: privacy, single provider request, visible source id and quiet context on later turns.\n");
