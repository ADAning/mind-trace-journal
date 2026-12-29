import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";
const defaults = await loadWeeklyTestModule("src/defaults.ts");
const flags = value => Array.from(defaults.configuredCoreQuestionSkippable(value));
assert.deepEqual(flags(defaults.normalizePluginSettings({})), [false, true, true]);
assert.deepEqual(flags(defaults.normalizePluginSettings({ coreQuestions: ["custom", "", "other"], coreQuestionSkippable: [true, false, false] })), [true, false]);
const settings = defaults.normalizePluginSettings({});
const draft = defaults.createDraft(settings);
settings.coreQuestionSkippable[1] = false;
assert.deepEqual(flags(draft), [false, true, true]);
assert.deepEqual(flags({ coreQuestions: ["custom"] }), [false]);
const viewModule = await loadWeeklyTestModule("src/journal-view.ts");
const View = viewModule.JournalView ?? Object.values(viewModule).find(value => typeof value === "function" && value.prototype.skipCoreQuestion);
assert.ok(View);
let saved = 0, followed = 0, generated = 0;
const view = Object.create(View.prototype);
view.busy = false;
view.leaf = { view };
view.render = () => {};
view.recallJournalMemory = async () => null;
view.plugin = {
  draft, isPrivacyUnlocked: () => true,
  setDraft: async () => { saved++; },
  createProvider: () => ({ generate: async () => {
    assert.equal(saved, 2, "persist both skips before asking for a follow-up");
    followed++;
    return JSON.stringify({ continue: true, question: "散步时看到了什么？", usedCandidateId: "" });
  } }),
  assertSharedMemoryCurrent: () => {}
};
view.generateEntry = () => { generated++; };
draft.step = 1;
await view.skipCoreQuestion(draft);
assert.equal(draft.step, 1);
draft.step = 2;
draft.answers.push({ kind: "core", question: draft.coreQuestions[0], answer: "今天散步了" });
draft.inputBuffer = { text: "" };
await view.skipCoreQuestion(draft);
assert.equal(draft.step, 3);
assert.equal(draft.answers.length, 1);
assert.equal(draft.inputBuffer, undefined);
await view.skipCoreQuestion(draft);
assert.equal(followed, 1);
assert.equal(draft.pendingQuestion, "散步时看到了什么？");
assert.equal(saved, 3, "the pending follow-up is saved separately");
const empty = defaults.createDraft(settings);
empty.step = 3;
await view.skipCoreQuestion(empty);
assert.equal(empty.step, 3);
draft.step = 3;
draft.pendingQuestion = null;
draft.adaptiveQuestionLimit = 0;
await view.skipCoreQuestion(draft);
assert.equal(generated, 1);
process.stdout.write("Core question skip checks passed\n");

const recovery = await loadWeeklyTestModule("src/journal-skipped-questions.ts");
const restored = JSON.parse(JSON.stringify(draft));
assert.ok(recovery.skippedJournalQuestions(restored).some(item => item.question === draft.coreQuestions[1]), "skipped original question survives draft reload");
restored.pendingQuestion = "当前追问";
restored.inputBuffer = { text: "当前还没有提交的文字" };
const originalStep = restored.step;
const originalCount = restored.adaptiveCount;
const id = recovery.skippedJournalQuestions(restored)[0].id;
await recovery.recoverSkippedAnswer(restored, id, "后来想起来了", async () => {});
assert.equal(restored.step, originalStep);
assert.equal(restored.adaptiveCount, originalCount);
assert.equal(restored.pendingQuestion, "当前追问");
assert.equal(restored.inputBuffer.text, "当前还没有提交的文字");
assert.equal(restored.answers.at(-1).answer, "后来想起来了");
assert.equal(await recovery.recoverSkippedAnswer(restored, id, "重复点击", async () => {}), false);
recovery.rememberSkippedQuestion(restored, "被跳过的追问原文", "adaptive", "adaptive:test");
restored.generated = { diary: "已有校样" };
await assert.rejects(recovery.recoverSkippedAnswer(restored, "adaptive:test", "补充", async () => { throw new Error("磁盘写入失败"); }), /磁盘写入失败/);
assert.ok(recovery.skippedJournalQuestions(restored).some(item => item.id === "adaptive:test"));
assert.equal(restored.generated.diary, "已有校样");
await recovery.recoverSkippedAnswer(restored, "adaptive:test", "补充", async () => {});
assert.equal(restored.recoveredAnswersPending, true);
assert.equal(restored.generated.diary, "已有校样", "recovering must not silently erase manual preview edits");
const oldDraft = defaults.createDraft();
oldDraft.step = 3;
oldDraft.answers = [{ kind: "core", question: oldDraft.coreQuestions[0], answer: "已经回答" }];
assert.equal(recovery.skippedJournalQuestions(oldDraft)[0].question, oldDraft.coreQuestions[1], "infer skipped core questions from old drafts");

const { generateFollowUp } = await loadWeeklyTestModule("src/generation.ts");
const previous = defaults.createDraft(settings);
previous.answers = [{ kind: "core", question: "今天怎样？", answer: "开会了" }];
recovery.rememberSkippedQuestion(previous, "会上谈了什么？", "adaptive", "adaptive:0");
for (const [question, expected] of [["今天 怎样?", false], ["会上谈了什么", false], ["会上决定了什么？", true]]) {
  const provider = { generate: async () => JSON.stringify({ question, continue: true, usedCandidateId: "old" }) };
  const result = await generateFollowUp(provider, previous);
  assert.equal(result.continue, expected);
  assert.equal(result.question, expected ? question : "");
  assert.equal(result.usedCandidateId, expected ? "old" : "");
}
