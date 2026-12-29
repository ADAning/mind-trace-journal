import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const { writingParagraphs, currentParagraph, scorePath, ratingStateWord } = await loadWeeklyTestModule("src/record-writing.ts");
const text = "\n  🌙 河岸。\r\n \t\n　　第二段，仍是同一段。\n\n小船。\n";
const parts = writingParagraphs(text);
assert.deepEqual(Array.from(parts, p => p.excerpt), ["🌙 河岸。", "第二段，仍是同一段。", "小船。"]);
assert.deepEqual(Array.from(parts, p => p.start), ["🌙", "第", "小"].map(c => text.indexOf(c)));
assert.equal(writingParagraphs("\n\t　\r\n").length, 0);
assert.equal(currentParagraph([], 0), -1);
assert.equal(currentParagraph(parts, 0), -1);
assert.equal(currentParagraph(parts, text.indexOf("第") - 1), 0);
assert.equal(currentParagraph(parts, text.indexOf("第")), 1);
assert.equal(currentParagraph(parts, text.length), 2);
const long = "字".repeat(4096) + "\n" + "🌻".repeat(90);
const ends = writingParagraphs(long);
assert.equal(ends.length, 2);
assert.equal(ends[1].start, 4097);
assert.equal(ends[1].excerpt, "🌻".repeat(48));
for (const key of ["mood", "energy", "stress"]) {
  const scores = [1, 2, 3, 4, 5];
  const paths = scores.map(level => scorePath(key, level));
  assert.equal(new Set(paths).size, 5);
  assert.equal(new Set(scores.map(level => ratingStateWord(key, level))).size, 5);
  for (const path of paths) assert.doesNotMatch(path, /NaN|undefined/);
  assert.throws(() => ratingStateWord(key, 0));
}

// Exercise both the decision and the busy lifecycle without a vault or provider.
const { JournalView } = await loadWeeklyTestModule("src/journal-view.ts");
const { createDraft } = await loadWeeklyTestModule("src/defaults.ts");
const draft = createDraft();
draft.answers = [{ kind: "core", question: draft.coreQuestions[0], answer: "去了河边。" }];
draft.step = draft.coreQuestions.length + 1;
const view = Object.create(JournalView.prototype);
view.leaf = { view };
const renders = [];
view.render = () => renders.push([view.busy, !!view.followUp]);
view.busy = false;
view.recallJournalMemory = async () => null;
let generate = 0;
view.generateEntry = () => { generate++; };
let decision = { continue: true, question: "河岸有什么变化？", usedCandidateId: "" };
view.plugin = {
  draft, isPrivacyUnlocked: () => true,
  createProvider: () => ({ generate: async () => JSON.stringify(decision) }),
  assertSharedMemoryCurrent: () => {},
  setDraft: async value => { assert.equal(value, draft); }
};
await view.decideFollowUp(draft);
assert.equal(draft.pendingQuestion, decision.question);
assert.equal(generate, 0);
assert.deepEqual(renders, [[true,true],[false,false]]);
draft.pendingQuestion = null;
decision = { continue: false, question: "", usedCandidateId: "" };
await view.decideFollowUp(draft);
assert.equal(generate, 1);
assert.equal(view.followUp, null);
await view.runBusy("保存", async () => {});
assert.deepEqual(renders.slice(-2), [[true,false],[false,false]]);

// Exercise the actual 上一题 / 下一题 handlers, including the editor they target.
class WritingElement extends EventTarget {
  constructor(tag, options = {}) {
    super();
    this.tag = tag;
    this.cls = options.cls ?? "";
    this.text = options.text ?? "";
    this.children = [];
    this.isConnected = true;
  }
  createEl(tag, options) {
    const child = new WritingElement(tag, options);
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  remove() {
    this.isConnected = false;
    this.parentElement.children = this.parentElement.children.filter(child => child !== this);
  }
  createDiv(options) { return this.createEl("div", options); }
  createSpan(options) { return this.createEl("span", options); }
  createSvg(tag, options) { return this.createEl(tag, options); }
  empty() { this.children = []; }
  setAttribute(key, value) { this[key] = value; }
  addClass(cls) { this.cls += " " + cls; }
  closest() { return null; }
  querySelector(selector) { return this.elements.find(item => item.cls.split(" ").includes(selector.slice(1))); }
  setText(text) { this.text = text; }
  setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
  focus() { this.focused = true; }
  appendChild(node) { this.children = this.children.filter(item => item !== node).concat(node); }
  get textContent() { return this.text + this.children.map(item => item.textContent).join(""); }
  set textContent(text) { this.text = text; this.children = []; }
  get elements() { return this.children.flatMap(item => [item, ...item.elements]); }
  querySelectorAll(tags) { return this.elements.filter(node => tags.split(", ").includes(node.tag)); }
  click() { if (!this.disabled) this.dispatchEvent(new Event("click")); }
}
const sheet = Object.create(JournalView.prototype);
Object.defineProperty(sheet, "ownerWindow", { value: { Event, requestAnimationFrame: () => {} } });
sheet.scope = { register: () => ({}), unregister: () => {} };
sheet.writingScope = { register: () => {} };
sheet.renderRatings = () => {};
sheet.lastShownCallback = null;
let root;
sheet.render = () => {
  root = new WritingElement("div");
  sheet.renderQuestion(root, sheet.plugin.draft);
};
const writing = createDraft();
writing.step = 2;
writing.answers.push({ kind: "core", question: writing.coreQuestions[0], answer: long });
sheet.plugin = {
  draft: writing, isPrivacyUnlocked: () => true,
  saveDraftSilently: async () => {},
  setDraft: async () => sheet.render()
};
const button = label => root.querySelectorAll("button").find(item => !item.hidden && item.textContent === label);
const editor = () => root.querySelectorAll("textarea")[0];
const type = text => { editor().value = text; editor().dispatchEvent(new Event("input")); };
const progress = () => root.elements.find(item => item.cls === "mt-record-progress").textContent;
sheet.render();
const half = "没写完的第二题\n  保留空格";
// A late failure from an earlier keystroke must not override a successful
// save, and a retry must keep the same editor and draft.
let failOldSave;
sheet.plugin.saveDraftSilently = () => new Promise((_, reject) => { failOldSave = reject; });
type("早一点的输入");
sheet.plugin.saveDraftSilently = async () => {};
type(half);
failOldSave(new Error("older write"));
await new Promise(resolve => setImmediate(resolve));
assert.equal(button("重试保存"), undefined);
const originalEditor = editor();
sheet.plugin.saveDraftSilently = async () => { throw new Error("EIO: draft"); };
type(half + "。");
await new Promise(resolve => setImmediate(resolve));
assert.match(root.textContent, /草稿尚未保存/);
assert.doesNotMatch(root.textContent, /EIO/);
let retryCount = 0;
sheet.plugin.saveDraftSilently = async value => { assert.equal(value, writing); retryCount++; };
sheet.plugin.isPrivacyUnlocked = () => false;
button("重试保存").click();
assert.equal(retryCount, 0);
sheet.plugin.isPrivacyUnlocked = () => true;
button("重试保存").click();
await new Promise(resolve => setImmediate(resolve));
assert.equal(retryCount, 1);
assert.equal(button("重试保存"), undefined);
assert.equal(editor(), originalEditor);
assert.equal(editor().value, half + "。");
assert.match(root.textContent, /草稿已自动保存/);
sheet.plugin.saveDraftSilently = async () => {};
type(half);
button("上一题").click();
assert.equal(progress(), "1 / 3");
assert.equal(root.elements.find(item => item.cls === "mt-record-heading").text, writing.coreQuestions[0]);
assert.equal(root.querySelectorAll("textarea").length, 1);
assert.equal(editor().value, long);
assert.equal(button("上一题"), undefined);
type("试着修改");
button("撤销修改").click();
assert.equal(editor().value, long);
type("改过的第一题");
sheet.plugin.draft = JSON.parse(JSON.stringify(writing));
sheet.render();
assert.equal(editor().value, "改过的第一题");
button("下一题").click();
assert.equal(progress(), "2 / 3");
assert.equal(editor().value, half);
assert.equal(sheet.plugin.draft.answers.length, 1);
assert.equal(sheet.plugin.draft.answers[0].answer, "改过的第一题");
assert.equal(sheet.plugin.draft.step, 2);

const { writingNavigation, moveWritingQuestion } = await loadWeeklyTestModule("src/journal-navigation.ts");
const conversation = sheet.plugin.draft;
conversation.step = 4;
conversation.adaptiveCount = 1;
conversation.pendingQuestion = "还有哪些细节？";
conversation.answers.push(
  { kind: "core", question: conversation.coreQuestions[2], answer: "第三题" },
  { kind: "adaptive", question: "当时呢？", answer: "第一条追问" }
);
conversation.inputBuffer = { key: JSON.stringify([4, 1, conversation.pendingQuestion]), text: "正在写的追问" };
const move = (direction, persist = async () => {}) => {
  const nav = writingNavigation(conversation);
  return moveWritingQuestion(conversation, nav.current, nav[direction], persist);
};
await move("previous");
assert.equal(writingNavigation(conversation).current.saved.answer, "第一条追问");
conversation.revisiting.text = "修订追问";
await assert.rejects(move("previous", async () => { throw new Error("写入失败"); }), /写入失败/);
assert.equal(conversation.revisiting.text, "修订追问");
assert.equal(conversation.answers.at(-1).answer, "第一条追问");
await move("previous");
assert.equal(writingNavigation(conversation).current.step, 3);
await move("previous");
assert.equal(writingNavigation(conversation).current.skipped.id, "core:1");
conversation.revisiting.text = "补上第二题";
await move("next");
assert.equal(writingNavigation(conversation).previous.saved.answer, "补上第二题");
await move("next");
assert.equal(writingNavigation(conversation).current.saved.answer, "修订追问");
await move("next");
assert.equal(conversation.revisiting, undefined);
assert.equal(conversation.step, 4);
assert.equal(conversation.adaptiveCount, 1);
assert.equal(conversation.pendingQuestion, "还有哪些细节？");
assert.equal(conversation.inputBuffer.text, "正在写的追问");
assert.equal(conversation.answers.length, 4);
process.stdout.write("Record navigation passed: main editor, undo, reload, skipped questions, follow-ups and failed writes.\n");

// A real submission notifies draft listeners before the provider responds.
// The current pane must keep its editor mounted throughout that interval.
const pending = createDraft();
pending.step = pending.coreQuestions.length + 1;
pending.pendingQuestion = "桥边是什么样的？";
pending.adaptiveQuestionLimit = 3;
sheet.plugin.draft = pending;
sheet.mode = "record";
sheet.leaf = { view: sheet };
sheet.contentEl = { querySelector: () => root };
sheet.busy = false;
sheet.followUp = null;
sheet.recallJournalMemory = async () => null;
let respond, requests = 0, saves = 0;
sheet.plugin.createProvider = () => ({ generate: () => new Promise(resolve => { requests++; respond = resolve; }) });
sheet.plugin.assertSharedMemoryCurrent = () => {};
sheet.plugin.setDraft = async () => {
  saves++;
  if (!sheet.busy) sheet.render();
};
sheet.render();
const mounted = root;
const paper = editor();
// mountWritingTools moves progress out of the footer into the date row.
const actions = root.querySelector(".mt-record-actions");
const counter = actions.querySelector(".mt-record-progress");
actions.children = actions.children.filter(child => child !== counter);
root.appendChild(counter);
let timerCleared = false, disconnected = false, scroll, resize;
let footerTop = 370;
const pane = {}, footer = { getBoundingClientRect: () => ({ left: 0, right: 510, top: footerTop }) };
root.closest = selector => selector === ".mind-trace-view" ? pane : null;
actions.closest = selector => selector === ".mt-record-footer" ? footer : null;
paper.getBoundingClientRect = () => ({ left: 10, right: 500, bottom: 425 });
const props = {};
paper.style = { getPropertyValue: name => props[name] };
paper.setCssProps = values => Object.assign(props, values);
root.ownerDocument = { defaultView: {
  setInterval: () => 1, clearInterval: () => { timerCleared = true; },
  ResizeObserver: class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect() { disconnected = true; }
  }
} };
sheet.writingScope.registerDomEvent = (el, event, update) => {
  assert.equal(el, pane);
  assert.equal(event, "scroll");
  scroll = update;
};
const cleanups = [];
sheet.writingScope.register = dispose => cleanups.push(dispose);
const paragraphs = "傍晚在河边散步。\n".repeat(24) + "回家的路上买了花。";
type(paragraphs);
const continueButton = button("继续");
continueButton.click();
continueButton.click();
await new Promise(resolve => setImmediate(resolve));
assert.equal(requests, 1);
assert.equal(saves, 1, "the answer is persisted before waiting for the provider");
assert.equal(root, mounted, "no intermediate choice screen");
assert.equal(editor(), paper);
assert.equal(props["--mt-wait-overlap"], "55px");
footerTop = 439;
scroll();
assert.equal(props["--mt-wait-overlap"], "0px");
footerTop = 400;
resize();
assert.equal(props["--mt-wait-overlap"], "25px");
assert.equal(paper.readOnly, true);
assert.equal(paper.value, paragraphs);
assert.equal(progress(), "追问 1 / 3");
assert.equal(root.querySelector(".mt-record-heading").text, "桥边是什么样的？");
assert.ok(root.querySelector(".mt-record-actions").querySelector(".mt-wait-boat"));
assert.equal(button("继续"), undefined);
assert.ok(button("跳过并整理") && !button("跳过并整理").disabled);
respond(JSON.stringify({ continue: true, question: "买了什么花？", usedCandidateId: "" }));
await new Promise(resolve => setImmediate(resolve));
assert.equal(saves, 2);
assert.equal(sheet.busy, false);
assert.equal(root.querySelector(".mt-writing-wait"), undefined);
assert.equal(progress(), "追问 2 / 3");
assert.equal(editor().value, "");
assert.equal(pending.answers.length, 1);
assert.equal(pending.answers[0].answer, paragraphs);
cleanups.forEach(dispose => dispose());
assert.ok(timerCleared && disconnected);
process.stdout.write("Follow-up pause passed: stable sheet, complete answer, single submission and timer cleanup.\n");

const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const generations = [];
sheet.generateEntry = value => generations.push(value);
const start = value => {
  sheet.plugin.draft = value;
  sheet.render();
};
const first = createDraft();
first.ratings.energy = 4;
start(first);
assert.equal(button("直接整理"), undefined);
type("   ");
assert.equal(button("直接整理"), undefined);
type("下班后走到桥边。");
const finish = button("直接整理");
finish.click();
finish.click();
await tick();
assert.deepEqual(generations, [first]);
assert.equal(first.answers.length, 1);
assert.equal(first.answers[0].answer, "下班后走到桥边。");
assert.equal(first.ratings.energy, 4);
assert.equal(first.inputBuffer, undefined);
assert.equal(first.step, 4);
assert.deepEqual(Array.from(first.skippedQuestions, item => item.id), ["core:1", "core:2"]);
assert.equal(requests, 1, "finishing early must not request a follow-up");
const required = createDraft();
required.coreQuestionSkippable = [false, true, false];
start(required);
type("还不能跳过最后的必答题");
assert.equal(button("直接整理"), undefined);
required.step = 3;
required.answers = [...first.answers];
start(required);
assert.equal(button("直接整理"), undefined);
type("最后一题也写完了。");
assert.ok(button("直接整理"));
sheet.plugin.isProviderConfigured = () => false;
start(required);
assert.equal(button("直接整理"), undefined, "local-only mode still uses original save");
sheet.plugin.isProviderConfigured = () => true;
const optional = createDraft();
optional.step = 2;
optional.answers = [...first.answers];
start(optional);
button("直接整理").click();
await tick();
assert.equal(generations.at(-1), optional);
assert.equal(optional.answers.length, 1);
assert.equal(optional.skippedQuestions.length, 2);
const adaptive = () => ({ ...createDraft(), step: 4, answers: [...first.answers], pendingQuestion: "后来去了哪里？" });
const unanswered = adaptive();
start(unanswered);
button("跳过并整理").click();
await tick();
assert.equal(generations.at(-1), unanswered);
assert.equal(unanswered.pendingQuestion, null);
assert.equal(unanswered.skippedQuestions.at(-1).question, "后来去了哪里？");
const answered = adaptive();
start(answered);
type("回家了。");
button("直接整理").click();
await tick();
assert.equal(generations.at(-1), answered);
assert.equal(answered.answers.at(-1).answer, "回家了。");
assert.equal(answered.adaptiveCount, 1);
assert.equal(answered.pendingQuestion, null);
assert.equal(requests, 1);
const last = adaptive();
last.adaptiveQuestionLimit = 1;
start(last);
assert.ok(button("跳过并整理"));
type("最后一条回答。");
assert.equal(button("直接整理"), undefined, "the last question only needs one generation action");
assert.equal(button("继续"), undefined);
button("整理成日记").click();
await tick();
assert.equal(generations.at(-1), last);
assert.equal(last.answers.at(-1).answer, "最后一条回答。");
const noFollowUp = createDraft();
noFollowUp.answers = [...first.answers];
noFollowUp.step = 3;
noFollowUp.adaptiveQuestionLimit = 0;
start(noFollowUp);
button("跳过并整理").click();
await tick();
assert.equal(generations.at(-1), noFollowUp);
assert.equal(requests, 1);
process.stdout.write("Early finish passed: required prompts, optional skips, current text, ratings and local mode.\n");

// A provider may ignore abort. Exercise real click handlers and proof generation
// before settling its old response, including a double click and a late failure.
const operations = new Set();
sheet.plugin.trackOperation = operation => operations.add(operation);
sheet.plugin.untrackOperation = operation => operations.delete(operation);
sheet.plugin.settings = { reflectionTone: "gentle", customInstructions: "" };
const proof = { diary: "我在桥边看了一会儿晚霞。", themes: ["散步"], facets: [], events: [], insights: [], microAction: [], selfQuestion: [] };
for (const late of ["question", "end", "error"]) {
  const writing = adaptive();
  const slow = deferred();
  const calls = [];
  let followUpSignal, generated;
  sheet.plugin.createProvider = signal => ({ generate: (messages, purpose) => {
    calls.push(purpose);
    if (purpose === "follow-up") { followUpSignal = signal; return slow.promise; }
    assert.equal(purpose, "journal");
    assert.match(messages[1].content, /桥边的晚霞/);
    return JSON.stringify(proof);
  } });
  sheet.generateEntry = value => {
    sheet.busy = true;
    sheet.render();
    generated = sheet.generateEntryContent(value);
  };
  start(writing);
  root.ownerDocument = mounted.ownerDocument;
  type("我看到了桥边的晚霞。");
  button("继续").click();
  await tick();
  assert.deepEqual(calls, ["follow-up"]);
  const skipWaiting = button("跳过并整理");
  skipWaiting.click();
  skipWaiting.click();
  await tick();
  assert.ok(followUpSignal.aborted);
  assert.deepEqual(calls, ["follow-up", "journal"]);
  assert.match(root.textContent, /正在整理日记/);
  assert.doesNotMatch(root.textContent, /还想再聊|再问我一个问题|整理成日记/);
  await generated;
  assert.equal(writing.generated.diary, proof.diary);
  assert.equal(operations.size, 0);
  const saved = saves;
  if (late === "error") slow.reject(new Error("late error"));
  else slow.resolve(JSON.stringify({ continue: late === "question", question: "迟到的问题？" }));
  await tick();
  assert.equal(saves, saved);
  assert.equal(writing.pendingQuestion, null);
  assert.equal(writing.answers.length, 2);
  assert.equal(sheet.busy, true, "an old follow-up cannot clear the journal task");
  assert.deepEqual(calls, ["follow-up", "journal"]);
  sheet.busy = false;
}
process.stdout.write("Skip while waiting passed: a single proof, no late questions, writes or duplicate requests.\n");

// The skip control is available before local persistence, during history
// lookup and until a newly received question has finished saving.
const submitForFollowUp = () => {
  const value = adaptive();
  start(value);
  root.ownerDocument = mounted.ownerDocument;
  type("先把这句保存下来。");
  button("继续").click();
  return value;
};
sheet.generateEntry = value => generations.push(value);
let providerCalls = 0;
sheet.plugin.createProvider = () => ({ generate: async () => {
  providerCalls++;
  return JSON.stringify({ continue: true, question: "明天有什么打算？" });
} });
for (const outcome of ["saved", "failed", "locked"]) {
  const write = deferred();
  const before = generations.length;
  sheet.plugin.setDraft = () => write.promise;
  const value = submitForFollowUp();
  button("跳过并整理").click();
  assert.ok(button("正在整理…").disabled);
  assert.doesNotMatch(root.textContent, /正在准备追问/);
  assert.equal(generations.length, before, "wait for the local write");
  if (outcome === "locked") sheet.followUp.cancelFromPlugin();
  if (outcome === "failed") write.reject(new Error("保存失败"));
  else write.resolve();
  await tick();
  assert.equal(generations.length, before + Number(outcome === "saved"));
  assert.equal(value.answers.at(-1).answer, "先把这句保存下来。");
  assert.equal(sheet.busy, false);
  assert.equal(operations.size, 0);
}
const historyWait = deferred();
sheet.recallJournalMemory = () => historyWait.promise;
sheet.plugin.setDraft = async () => {};
const duringLookup = submitForFollowUp();
await tick();
button("跳过并整理").click();
await tick();
assert.equal(generations.at(-1), duringLookup);
historyWait.resolve(null);
await tick();
assert.equal(providerCalls, 0, "no follow-up request after skipping a slow lookup");
sheet.recallJournalMemory = async () => null;
const questionWrite = deferred();
const pendingWrites = [];
sheet.plugin.setDraft = async value => {
  pendingWrites.push(value.pendingQuestion);
  if (value.pendingQuestion) await questionWrite.promise;
};
const duringWrite = submitForFollowUp();
await tick();
assert.equal(providerCalls, 1);
button("跳过并整理").click();
questionWrite.resolve();
await tick();
assert.deepEqual(pendingWrites, [null, "明天有什么打算？", null]);
assert.equal(duringWrite.pendingQuestion, null);
assert.equal(generations.at(-1), duringWrite);
assert.equal(operations.size, 0);
process.stdout.write("Skip boundaries passed: pending and failed saves, privacy cancellation, lookup and question persistence.\n");

// Exercise the saved reader's modal with the actual writing scales and no vault.
{
  const operations = new Set();
  const host = {
    isPrivacyUnlocked: () => true,
    trackOperation: op => operations.add(op),
    untrackOperation: op => operations.delete(op)
  };
  const flush = () => new Promise(resolve => setImmediate(resolve));
  class RatingElement extends WritingElement {
    dataset = {};
    classList = { toggle: () => {} };
    ownerDocument = { defaultView: { requestAnimationFrame: fn => fn(), Event } };
    createEl(tag, options) {
      const child = new RatingElement(tag, options);
      Object.assign(child, options?.attr, { parentElement: this });
      this.children.push(child);
      return child;
    }
    querySelector(selector) {
      if (selector === ".mt-record-scale:not([data-level]) input") {
        return this.elements.find(el => el.cls.includes("mt-record-scale ") && !el.dataset.level)?.querySelectorAll("input")[0];
      }
      if (selector === "input:checked") return this.querySelectorAll("input").find(el => el.checked);
      return super.querySelector(selector);
    }
  }
  class Modal {
    scope = { register: () => {} };
    modalEl = { addClass() {}, toggleClass() {} };
    titleEl = Object.assign(new RatingElement("div"), { prepend() {} });
    contentEl = new RatingElement("div");
    setTitle(title) { this.titleEl.setText(title); }
    open() { root = this.contentEl; this.onOpen(); }
    close() { this.onClose(); }
  }
  const { ratingAction } = await loadWeeklyTestModule("src/rating-editor.ts", { Modal });
  const selected = key => root.querySelectorAll("input").filter(el => el.name === "mt-rating-" + key);
  const choose = (key, score) => {
    const group = selected(key);
    for (const el of group) el.checked = el.value === String(score);
    group[score - 1].dispatchEvent(new Event("change"));
  };
  const submitted = [];
  const ratings = { mood: { selfScore: null, aiScore: 4 }, energy: { selfScore: null }, stress: { selfScore: null } };
  const save = async value => { submitted.push({ ...value }); };
  const blank = ratingAction(host, "2025-04-11", ratings, save);
  assert.equal(blank.label, "补自评");
  blank.open();
  assert.equal(root.querySelectorAll("input").length, 15);
  assert.equal(root.querySelector("input:checked"), undefined, "AI estimates must not prefill self-ratings");
  assert.ok(button("保存自评").disabled);
  choose("mood", 4);
  button("取消").click();
  assert.equal(submitted.length, 0);
  assert.equal(operations.size, 0);
  blank.open();
  choose("mood", 4);
  button("保存自评").click();
  button("保存自评").click();
  await flush();
  assert.deepEqual(submitted, [{ mood: 4, energy: null, stress: null }]);
  assert.equal(operations.size, 0);

  const partial = { ...ratings, mood: { selfScore: 4 }, stress: { selfScore: 1 } };
  const conflict = deferred();
  ratingAction(host, "2025-04-11", partial, () => conflict.promise).open();
  assert.ok(selected("mood")[3].checked && selected("stress")[0].checked);
  assert.ok(selected("energy")[0].focused);
  choose("energy", 5);
  button("保存自评").click();
  conflict.reject(new Error("日记已更新"));
  await flush();
  assert.ok(root.querySelector(".mt-rating-error").textContent);
  assert.ok(selected("energy")[4].checked && !button("保存自评").disabled);
  assert.equal(partial.energy.selfScore, null);
  button("取消").click();
  assert.equal(operations.size, 0);
  process.stdout.write("Saved rating editor passed: blank and partial scores, cancellation, single save and conflict recovery.\n");
}
