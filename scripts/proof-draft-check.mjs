import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const { readProof, watchProof, replaceProof } = await loadWeeklyTestModule("src/proof-draft.ts");
const roundTrip = value => JSON.parse(JSON.stringify(value));
const input = value => ({ value });
const title = input("当天标题");
const fields = {
  diary: input("原来的正文"),
  facets: [{ category: input("生活"), summary: input("散步") }],
  insights: [input("一句回声")], action: [input("早点出门")], selfQuestion: [input("今天怎样？")],
  events: [{ title: "散步" }], themes: { values: ["运动"], input: input("") },
  ratings: { mood: { getValue: () => 3 }, energy: { getValue: () => 4 }, stress: { getValue: () => 2 } }
};
const draft = {
  entryDate: "2026-12-25", answers: [{ answer: "散步" }], ratings: { mood: 3, energy: 4, stress: 2 },
  generated: { diary: fields.diary.value }, aiAssessment: { mood: { score: 2 } }, generation: { model: "original" }
};
const writes = [], statuses = [];
let pending, active = true, failure = false;
const update = watchProof(draft, () => readProof(title, fields, pending), () => active,
  async () => {
    if (failure) throw new Error("磁盘空间不足");
    writes.push(roundTrip(draft));
  }, message => statuses.push(message));
update();
assert.equal(writes.length, 0, "opening or hovering must not write");
title.value = "手改标题";
fields.diary.value = "第一行\n第二行\n\n";
fields.facets[0].summary.value = "";
fields.ratings.mood.getValue = () => 5;
fields.themes.input.value = "没按回车";
fields.action.splice(0, 1);
pending = { events: [{ title: "编辑中的事件" }], focusIndex: 0 };
update();
update();
assert.equal(writes.length, 1, "an input followed by change must not save twice");
assert.equal(draft.generated.diary, "原来的正文");
const reloaded = writes[0];
assert.equal(reloaded.proof.journalTitle, "手改标题");
assert.equal(reloaded.proof.diary, "第一行\n第二行\n\n");
assert.equal(reloaded.proof.facets[0].summary, "");
assert.equal(reloaded.proof.insights[0], "一句回声");
assert.equal(reloaded.proof.selfQuestion[0], "今天怎样？");
assert.deepEqual(reloaded.proof.microAction, []);
assert.equal(reloaded.proof.themeInput, "没按回车");
assert.equal(reloaded.proof.pendingEvents.events[0].title, "编辑中的事件");
assert.equal(reloaded.proof.events[0].title, "散步");
assert.equal(reloaded.ratings.mood, 5);
pending = undefined;
fields.events.splice(0, 1, { title: "已经确认的事件" });
update();
assert.equal(writes[1].proof.pendingEvents, undefined);
assert.equal(writes[1].proof.events[0].title, "已经确认的事件");
failure = true;
fields.insights[0].value = "修改后的回声";
update();
await new Promise(resolve => setImmediate(resolve));
assert.equal(statuses.at(-1), "暂存失败");
failure = false;
update(true);
await new Promise(resolve => setImmediate(resolve));
assert.equal(writes.at(-1).proof.insights[0], "修改后的回声");
assert.equal(statuses.at(-1), "校样已暂存");
active = false;
title.value = "已关闭页面中的旧输入";
update();
assert.equal(draft.proof.journalTitle, "手改标题");

const next = { generated: { diary: "新版" }, aiAssessment: { mood: { score: 4 } }, generation: { model: "next" } };
const before = roundTrip(draft);
await assert.rejects(replaceProof(draft, async () => { throw new Error("保存失败"); }, next));
assert.deepEqual(roundTrip(draft), before, "if regeneration cannot persist, retain every original field");
const persist = async () => {};
await replaceProof(draft, persist, next);
assert.equal(draft.proof, undefined);
assert.equal(draft.generated.diary, "新版");
active = true;
update();
assert.equal(draft.proof, undefined, "a prior view cannot overwrite the regenerated proof");
const versions = roundTrip(draft);
await replaceProof(versions, persist);
assert.equal(versions.proof.journalTitle, "手改标题");
assert.equal(versions.generation.model, "original");
assert.equal(versions.aiAssessment.mood.score, 2);
assert.equal(versions.previousProof.newer, true);
assert.equal(versions.previousProof.previousProof, undefined);
await replaceProof(versions, persist);
assert.equal(versions.generation.model, "next");
assert.equal(versions.previousProof.newer, false);
versions.answers.push({ answer: "补答" });
versions.recoveredAnswersPending = true;
await replaceProof(versions, persist);
assert.equal(versions.answers.length, 2);
assert.equal(versions.recoveredAnswersPending, true);
assert.equal(versions.entryDate, "2026-12-25");
await replaceProof(versions, persist, next);
assert.equal(versions.recoveredAnswersPending, undefined);
assert.equal(versions.previousProof.recoveredAnswersPending, true);
process.stdout.write("Proof drafts passed: raw fields, retry, stale edits, pending events, reversible regeneration and recovery.\n");
