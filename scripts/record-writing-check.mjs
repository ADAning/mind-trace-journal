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
view.render = () => renders.push([view.busy, view.followUpStartedAt !== null]);
view.busy = false;
view.recallJournalMemory = async () => null;
let generate = 0;
view.generateEntry = () => { generate++; };
let decision = { continue: true, question: "河岸有什么变化？", usedCandidateId: "" };
view.plugin = {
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
assert.equal(view.followUpStartedAt, null);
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
    this.children.push(child);
    return child;
  }
  createDiv(options) { return this.createEl("div", options); }
  createSpan(options) { return this.createEl("span", options); }
  createSvg(tag, options) { return this.createEl(tag, options); }
  empty() { this.children = []; }
  setAttribute(key, value) { this[key] = value; }
  addClass(cls) { this.cls += " " + cls; }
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
sheet.followUpStartedAt = null;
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
