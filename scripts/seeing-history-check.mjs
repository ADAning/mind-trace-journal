import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const history = await loadWeeklyTestModule("src/seeing-history.ts");
const ui = await loadWeeklyTestModule("src/inquiry-ui.ts");
const { renderSeeingRecord } = await loadWeeklyTestModule("src/seeing-record.ts");
const first = history.questionForSeeing(null, "排练时为什么急着走？", "", "question");
const other = history.questionForSeeing(null, first.question, "", "question");
assert.notEqual(first.id, other.id);
const later = history.questionForSeeing({ ...first, status: "resting", understanding: "只是想赶车。" }, "哪几次排练想早点走？", "", "question");
assert.equal(later.id, first.id);
assert.equal(later.understanding, "只是想赶车。");
const entry = (path, inquiry, generatedAt, mtime = 1) => ({
  file: { path, stat: { mtime } }, snapshot: { id: "snapshot-" + path, filePath: path, inquiry, generatedAt }, error: ""
});
const old = entry("old.md", first, "2026-01-03T12:30:00Z", 9999999999999);
const latest = entry("latest.md", later, "2026-01-06T19:00:00Z");
const another = entry("other.md", other, "2026-01-04T12:00:00Z");
const broad = entry("broad.md", history.questionForSeeing(null, history.SEEING_CHANGES, "", "changes"), "2026-01-05T12:00:00Z");
const noId = entry("legacy.md", { ...first, id: "" }, "2026-01-01T12:00:00Z");
const broken = { file: { path: "invalid.md" }, snapshot: null, error: "invalid" };
const items = [old, another, noId, latest, broad, broken];
// Partial I/O is not an empty shelf. A lost index must not hide the saved
// versions, and a stale read must never restore protected text.
const { loadSeeingContext } = await loadWeeklyTestModule("src/seeing-context.ts");
const partialHost = {
  app: { vault: { getMarkdownFiles: () => [] } },
  observationRepository: { list: async () => items },
  sharedMemorySnapshot: async () => { throw new Error("EIO: local index"); }
};
const partialRead = await loadSeeingContext(partialHost, () => true);
assert.equal(partialRead.observations, items);
assert.equal(partialRead.historyAvailable, true);
assert.deepEqual([...partialRead.unavailable], ["diary"]);
assert.equal(partialRead.warning, "EIO: local index");
assert.equal(await loadSeeingContext(partialHost, () => false), null);
partialHost.observationRepository.list = async () => { throw new Error("EIO: files"); };
partialHost.sharedMemorySnapshot = async () => ({ snapshot: { eventRecords: [] } });
const missingShelf = await loadSeeingContext(partialHost, () => true);
assert.deepEqual([...missingShelf.unavailable], ["questions"]);
assert.equal(missingShelf.historyAvailable, false);
assert.equal(missingShelf.reading, null);
const groups = history.groupSeeingHistory(items);
assert.equal(groups.length, 5);
assert.equal(groups[0].latest, latest);
assert.equal(groups[0].status, "resting");
assert.equal(groups[0].statusLabel, "暂时放下");
assert.equal(groups[0].versions[1], old, "历史修订不会变成新版本");
assert.equal(groups[1].label, "最近的变化");
assert.equal(groups[2].latest, another, "同文不同问题保留各自历史");
assert.equal(groups[3].latest, noId);
assert.ok(groups[4].unreadable);
assert.equal(items[0], old);
assert.equal(history.groupSeeingHistory([]).length, 0);

let unlocked = true;
const plugin = { isPrivacyUnlocked: () => unlocked };
const pending = history.rememberSeeingDraft(plugin, old.snapshot, first, { ...first, understanding: "只写了一半" }, "", false);
assert.equal(history.readSeeingDraft(plugin, old.snapshot).edited.understanding, "只写了一半");
assert.equal(history.readSeeingDraft(plugin, latest.snapshot).draft, null, "不同版本的草稿隔离");
assert.equal(history.readSeeingDraft({}, old.snapshot).draft, null, "草稿不会跨插件实例或库");
const adopted = { ...old.snapshot, inquiry: { ...first, attempts: [{ id: "a", action: "提早查末班车" }] } };
const merged = history.readSeeingDraft(plugin, adopted);
assert.equal(merged.edited.attempts[0].action, "提早查末班车");
assert.equal(merged.edited.understanding, "只写了一半");
assert.equal(merged.conflict, false);
const external = { ...old.snapshot, inquiry: { ...first, understanding: "另一个窗口刚写下的想法" } };
assert.equal(history.readSeeingDraft(plugin, external).conflict, true, "同一字段并发修改必须核对");
history.rememberSeeingDraft(plugin, old.snapshot, first, { ...first, understanding: "新的修改" }, "", false);
history.forgetSeeingDraft(plugin, pending);
assert.equal(history.readSeeingDraft(plugin, old.snapshot).edited.understanding, "新的修改", "旧保存回调不能清掉更新的草稿");
history.clearSeeingDrafts(plugin, old.file.path);
assert.equal(history.readSeeingDraft(plugin, old.snapshot).draft, null);
history.rememberSeeingDraft(plugin, old.snapshot, first, { ...first, status: "closed" }, "", true);
unlocked = false;
assert.equal(history.readSeeingDraft(plugin, old.snapshot).draft, null);
unlocked = true;
assert.equal(history.readSeeingDraft(plugin, old.snapshot).draft, null, "解锁后不能恢复旧的未保存输入");

// Exercise the public DOM-facing controls without a vault or model.
class Element {
  constructor(tag, options = {}) {
    this.tag = tag;
    this.cls = options.cls ?? "";
    this.text = options.text ?? "";
    this.handlers = {};
    this.children = [];
    this.value = options.value ?? "";
    this.attr = options.attr ?? {};
    this.dataset = {};
    this.isConnected = true;
  }
  createEl(tag, opts) { const node = new Element(tag, opts); node.parent = this; this.children.push(node); return node; }
  before(node) { this.parent.children.splice(this.parent.children.indexOf(node), 1); this.parent.children.splice(this.parent.children.indexOf(this), 0, node); }
  createDiv(opts) { return this.createEl("div", opts); }
  createSpan(opts) { return this.createEl("span", opts); }
  empty() { this.children = []; }
  addClass(cls) { this.cls = cls; }
  setText(text) { this.text = text; this.children = []; }
  setAttribute(name, value) { this.attr[name] = value; }
  closest(tag) { return this.tag === tag ? this : this.parent?.closest(tag); }
  scrollIntoView() {}
  focus() { this.focused = true; }
  addEventListener(type, fn) { (this.handlers[type] ??= []).push(fn); }
  descendants() { return this.children.flatMap(node => [node, ...node.descendants()]); }
  querySelectorAll(tags) { return this.descendants().filter(node => tags.split(", ").includes(node.tag)); }
  querySelector(selector) { return this.descendants().find(node => node.tag + "." + node.cls === selector); }
  async fire(type) { for (const fn of this.handlers[type] ?? []) fn({ preventDefault() {} }); await new Promise(resolve => setImmediate(resolve)); }
}
const button = (root, text) => root.querySelectorAll("button").find(node => node.text === text || node.children.some(label => label.text === text));
let writes = 0;
let opened = 0;
let active = old.snapshot;
plugin.observationRepository = { updateCurrentInquiry: async (path, next, expected) => {
  assert.equal(path, old.file.path);
  assert.equal(expected.id, first.id);
  writes++;
  return { ...old.snapshot, inquiry: next };
} };
const render = () => {
  const host = new Element("section");
  ui.renderInquiry(host, active, plugin, saved => { active = saved; }, saved => {
    assert.equal(saved.inquiry.understanding, "我只是想见朋友。");
    assert.equal(saved.inquiry.attempts.length, 0);
    opened++;
  });
  return host;
};
// The file reader and the in-app reader can be open in separate leaves.
const owner = render(), stale = render();
const fieldOf = element => element.querySelector("textarea.mind-trace-seeing-thought");
fieldOf(owner).value = "另一侧正在写的想法";
await owner.querySelectorAll("form")[0].fire("input");
const staleExtras = stale.querySelectorAll("details")[1];
staleExtras.open = true;
await staleExtras.fire("toggle");
assert.equal(fieldOf(render()).value, fieldOf(owner).value, "opening another pane must not erase the editor");
fieldOf(stale).value = "旧窗口的输入";
await stale.querySelectorAll("form")[0].fire("input");
await stale.querySelectorAll("form")[0].fire("submit");
assert.equal(fieldOf(render()).value, fieldOf(owner).value);
assert.equal(writes, 0);
assert.ok(button(stale, "放弃这里的输入，重新读取"));
await button(owner, "放弃修改").fire("click");
await button(owner, "确认放弃").fire("click");
assert.equal(fieldOf(render()).value, first.understanding);
const page = render();
ui.focusSeeingThought(page);
const text = page.querySelector("textarea.mind-trace-seeing-thought");
assert.ok(text.focused);
assert.equal(page.querySelectorAll("details")[0].open, true, "从观察跳到我的想法时展开编辑器");
assert.equal(page.querySelectorAll("details")[1].open, false, "不同时展开其他选项");
text.value = "我只是想见朋友。";
await page.querySelectorAll("form")[0].fire("input");
const redraw = render();
assert.equal(redraw.querySelector("textarea.mind-trace-seeing-thought").value, text.value);
assert.equal(writes, 0, "编辑与界面重绘不会写入文件");
assert.equal(opened, 0);
await button(redraw, "保存后用 AI 回看").fire("click");
assert.equal(writes, 1);
assert.equal(opened, 1);
const clean = render();
assert.ok(button(clean, "保存修改").disabled);
assert.equal(button(clean, "保存修改").parent.hidden, true, "无修改时不展示第二组保存/回看操作");
const face = new Element("section");
let visiting = 0;
const stored = history.groupSeeingHistory([{ ...old, snapshot: active }])[0];
const visit = (root, group, path, verified) => renderSeeingRecord(root, {
  plugin, group, path, verified, version: target => { visiting = target; },
  update: updated => { active = updated; }, write: () => { visiting = "write"; },
  review: data => { assert.equal(data.inquiry.understanding, text.value); opened++; }
});
visit(face, stored, old.file.path, true);
assert.equal(face.querySelectorAll("select").length, 1, "只有一个问题状态入口");
await button(face, "用 AI 回看").fire("click");
await button(face, "接着写").fire("click");
assert.equal(visiting, "write");
assert.equal(writes, 1, "没有编辑时不额外写回");
assert.equal(opened, 2);
const oldFace = new Element("section");
visit(oldFace, groups[0], old.file.path, true);
assert.equal(oldFace.querySelectorAll("select, textarea").length, 0);
assert.equal(button(oldFace, "接着写"), undefined);
assert.equal(button(oldFace, "用 AI 回看"), undefined);
await button(oldFace, "回到最新").fire("click");
assert.equal(visiting, latest.file.path);
const unverified = new Element("section");
visit(unverified, stored, old.file.path, false);
assert.equal(unverified.querySelectorAll("select, textarea").length, 0);
assert.equal(button(unverified, "接着写"), undefined);
assert.ok(unverified.descendants().some(item => item.text === text.value), "暂时读不到其他版本时保留当前原文");
const currentState = face.querySelectorAll("select")[0];
const localThought = face.querySelector("textarea.mind-trace-seeing-thought");
localThought.value = "另一个想法";
await face.querySelectorAll("form")[0].fire("input");
assert.equal(currentState.disabled, true, "有修改时禁止单独切换问题状态");
assert.equal(button(face, "接着写").parent.parent.hidden, true);
const discard = button(face, "放弃修改");
await discard.fire("click");
assert.equal(discard.text, "确认放弃");
await discard.fire("click");
assert.equal(active.inquiry.understanding, text.value);
let notifications = 0;
plugin.emitMetricsChanged = () => notifications++;
const stateHost = new Element("div");
visit(stateHost, stored, old.file.path, true);
const select = stateHost.querySelectorAll("select")[0];
select.value = "resting";
await select.fire("change");
assert.equal(active.inquiry.status, "resting");
assert.equal(writes, 2);
assert.equal(notifications, 1);
const readings = new Map([[first.id, { id: first.id, path: old.file.path, sources: [{ fingerprint: "test" }] }]]);
assert.ok(history.activeSeeingFollowup(plugin, stored, readings));
history.skipSeeingFollowup(plugin, readings.get(first.id));
assert.equal(history.activeSeeingFollowup(plugin, stored, readings), null);
readings.get(first.id).sources.push({ fingerprint: "changed" });
assert.ok(history.activeSeeingFollowup(plugin, stored, readings), "略过只影响当时的那组来源");

let modalResult;
const modal = new ui.InquiryQuestionModal({}, active.inquiry, inquiry => { modalResult = inquiry; }, plugin);
modal.modalEl = new Element("div");
modal.contentEl = new Element("div");
modal.setTitle = title => { modal.title = title; };
modal.close = () => modal.onClose();
modal.onOpen();
assert.equal(modal.modalEl.cls, "mt-native-dialog");
assert.equal(modalResult, undefined);
assert.match(modal.title, /照见/);
modal.contentEl.querySelectorAll("textarea")[0].value = "那次离开时在想什么？";
await button(modal.contentEl, "开始回看").fire("click");
assert.equal(modalResult.id, first.id);
assert.equal(modalResult.understanding, text.value);
assert.equal(modalResult.question, "那次离开时在想什么？");
process.stdout.write("Seeing checks passed: version groups, question identity, draft recovery, privacy, conflicts, direct response and explicit continuation.\n");

// Scope is opt-in per request. The two selected journal dates stay pinned only while included.
const selectedEvents = ["2026-01-21", "2026-01-08"].map((date, index) => ({
  date, filePath: date + ".md", eventId: "e" + index, fingerprint: "f" + index, text: "本地片段不应混入参数"
}));
function scopeDialog(previous, scope, focus = "question") {
  const submissions = [];
  const popup = new ui.InquiryQuestionModal({}, previous, value => { submissions.push(value); }, plugin, "", focus, false, scope);
  popup.modalEl = new Element("div");
  const root = popup.contentEl = new Element("div");
  popup.setTitle = () => {};
  popup.close = () => popup.onClose();
  popup.onOpen();
  if (!previous && focus === "question") root.querySelectorAll("textarea")[0].value = "最近有哪些不同？";
  const allText = root.descendants().map(el => el.text).join("\n");
  assert.match(allText, /结构化事件摘要和短原话，不发送日记全文/);
  const toggle = root.querySelectorAll("input")[0];
  const dates = root.querySelector("small.mind-trace-seeing-selected");
  const start = button(root, "开始回看");
  assert.equal(submissions.length, 0);
  return { root, start, toggle, allText, dates, submissions };
}
assert.equal(modalResult.includeRecent, false);
const ordinary = scopeDialog(null, {});
assert.equal(ordinary.toggle.checked, false);
assert.match(ordinary.allText, /也看看最近 90 天的日记/);
await ordinary.start.fire("click");
assert.equal(ordinary.submissions[0].includeRecent, false);
assert.ok(!("selectedEvents" in ordinary.submissions[0]));
const only = scopeDialog(null, { noReports: true }, "changes");
assert.match(only.allText, /只能从近 90 天的日记/);
assert.ok(only.start.disabled);
await only.start.fire("click");
assert.equal(only.submissions.length, 0);
only.toggle.checked = true;
await only.toggle.fire("change");
assert.equal(only.start.disabled, false);
await only.start.fire("click");
assert.equal(only.submissions[0].includeRecent, true);
assert.equal(only.submissions[0].focus, "changes");
assert.equal(scopeDialog(only.submissions[0], {}).toggle.checked, false, "上次的同意不能替代本次选择");
const literal = { ...selectedEvents[0], eventId: "answer_00000001", fingerprint: "transcript_00000002" };
const raw = scopeDialog(first, { noReports: true, selectedEvents: [literal] });
assert.equal(raw.toggle.checked, false);
assert.match(raw.allText, /原话片段仅在本地/);
raw.toggle.checked = true;
await raw.toggle.fire("change");
await raw.start.fire("click");
assert.ok(!("selectedEvents" in raw.submissions[0]));
const mixedScope = scopeDialog(first, { selectedEvents: [...selectedEvents, literal] });
await mixedScope.start.fire("click");
assert.deepEqual(Array.from(mixedScope.submissions[0].selectedEvents, e => e.eventId), ["e0","e1"]);
const pinned = scopeDialog(first, { noReports: true, selectedEvents });
assert.equal(pinned.toggle.checked, true);
assert.equal(pinned.start.disabled, false);
assert.match(pinned.dates.text, /2026-01-08 · 2026-01-21/);
pinned.toggle.checked = false;
await pinned.toggle.fire("change");
assert.equal(pinned.start.disabled, true);
assert.equal(pinned.dates.hidden, true);
pinned.toggle.checked = true;
await pinned.toggle.fire("change");
await pinned.start.fire("click");
assert.equal(pinned.submissions[0].includeRecent, true);
assert.equal(pinned.submissions[0].selectedEvents.length, 2);
assert.equal(pinned.submissions[0].selectedEvents[0].eventId, "e0");
assert.ok(!("text" in pinned.submissions[0].selectedEvents[0]));
const unpinned = scopeDialog(null, { selectedEvents });
unpinned.toggle.checked = false;
await unpinned.toggle.fire("change");
await unpinned.start.fire("click");
assert.equal(unpinned.submissions[0].includeRecent, false);
assert.ok(!("selectedEvents" in unpinned.submissions[0]));
const fromReport = scopeDialog({ ...first, origin: { reportPath: "report.md", reportMtime: 1, periodEnd: "2026-01-31",
  evidenceDates: selectedEvents.map(e => e.date), sources: selectedEvents.map(e => ({ ...e, id: "evidence:" + e.eventId })) } }, { noReports: true, selectedEvents });
assert.equal(fromReport.toggle, undefined);
assert.doesNotMatch(fromReport.allText, /最近 90 天/);
await fromReport.start.fire("click");
assert.equal(fromReport.submissions[0].includeRecent, false);
assert.ok(!("selectedEvents" in fromReport.submissions[0]));
assert.ok(fromReport.submissions[0].origin);
process.stdout.write("Seeing scope checks passed: explicit consent, pinned dates, journal-only gating, cancellation of pins and report cutoffs.\n");

// Navigate through the public page controls, including redraws and a historical search result.
const { SeeingPage } = await loadWeeklyTestModule("src/seeing-page.ts");
const seeing = new SeeingPage();
let panel;
const view = {
  plugin: { isPrivacyUnlocked: () => true, isProviderConfigured: () => false },
  mode: "observation", observationFiles: [old, latest, another], observationReports: [],
  observationSelectedPath: "", render() {
    panel = new Element("main");
    seeing.render(this, panel);
  }
};
seeing.selection = "mine";
view.render();
const filter = panel.querySelectorAll("input")[0];
filter.value = "排练";
await filter.fire("input");
await button(panel, "新问题").fire("click");
assert.equal(button(panel, "保存到照见").disabled, true);
const idea = panel.querySelectorAll("textarea")[1];
idea.value = "之后再想想。";
await idea.fire("input");
assert.equal(button(panel, "保存到照见").disabled, false);
await button(panel, "先放一放").fire("click");
assert.equal(seeing.selection, "mine");
assert.equal(panel.querySelectorAll("input")[0].value, "排练");
await button(panel, "继续草稿").fire("click");
assert.equal(panel.querySelectorAll("textarea")[1].value, idea.value);
await button(panel, "取消").fire("click");
const revised = panel.querySelectorAll("textarea")[1];
revised.value = "刚刚补上了一句。";
await revised.fire("input");
assert.ok(!button(panel, "确认舍弃"), "补写后需重新确认舍弃");
await button(panel, "取消").fire("click");
await button(panel, "确认舍弃").fire("click");
assert.equal(seeing.selection, "mine");
assert.equal(seeing.writing, null);
seeing.selectPath(old.file.path);
view.observationSelectedPath = old.file.path;
view.render();
await button(panel, "新问题").fire("click");
await button(panel, "取消").fire("click");
assert.equal(seeing.selection, "saved");
assert.equal(view.observationSelectedPath, old.file.path);
assert.ok(button(panel, "回到最新"), "取消应回到选中的历史版本");
view.observationFiles = [another];
view.render();
assert.equal(seeing.selection, "mine", "记录被移除时不跳到无关问题");

// Neither empty page should use list-row sizing or render a duplicate add button.
view.observationFiles = [];
view.render();
for (const [tab, invite] of [["我的问题", "写下第一个问题"], ["从日记里发现", "写下我的想法"]]) {
  await button(panel, tab).fire("click");
  const entry = button(panel, invite);
  assert.ok(entry?.closest("header")?.cls.includes("mt-seeing-intro"));
  assert.ok(!entry.cls.includes("mod-cta"));
  assert.ok(!button(panel, "新问题"));
  assert.equal(panel.querySelectorAll("nav, input").length, 0);
  await entry.fire("click");
  const question = panel.querySelectorAll("textarea")[0];
  question.value = "最近喜欢散步，为什么？";
  await question.fire("input");
  await button(panel, "先放一放").fire("click");
  assert.equal(seeing.selection, tab === "我的问题" ? "mine" : "discover");
  assert.ok(!button(panel, invite));
  assert.equal(panel.querySelectorAll("button").filter(node => node.children.some(c => c.text === "继续草稿")).length, 1);
  await button(panel, "继续草稿").fire("click");
  const resumed = panel.querySelectorAll("textarea")[0];
  assert.equal(resumed.value, question.value);
  resumed.value = "";
  await resumed.fire("input");
  await button(panel, "先放一放").fire("click");
  assert.ok(button(panel, invite));
  assert.equal(seeing.writing, null);
}
assert.ok(button(panel, "前往回顾"));
view.observationFiles = [another];
await button(panel, "我的问题").fire("click");
assert.ok(button(panel, "新问题"));
assert.ok(!button(panel, "写下第一个问题"));
assert.equal(panel.querySelectorAll("input")[0].value, "排练");
process.stdout.write("Seeing navigation passed: draft placement, search, discard confirmation and version-specific return.\n");
