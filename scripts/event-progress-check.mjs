import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const { eventConnections, progressRecords, linkEvents, JournalProgress } = await loadWeeklyTestModule("src/event-progress.ts");
const { normalizeLongMemory, recordFollowup, callbackMemoryRecords } = await loadWeeklyTestModule("src/long-memory.ts");
const state = normalizeLongMemory(null);
const events = ["计划去书店", "核对营业时间", "在旧站旁买到书", "散步到旧站"].map((title, i) => ({
  title, summary: title, id: "abcd"[i], date: "2021-12-2" + i, time: "19:00", filePath: i + ".md", sessionIndex: 0, eventIndex: 0
}));
const index = progressRecords(events);
assert.equal(index.size, 4);
assert.equal(progressRecords([...events, { ...events[0], filePath: "copy.md" }]).has("a"), false);
assert.equal(progressRecords(events, events[0].date).size, 1);
const linked = linkEvents(state, index, index, ["b", "a"], "逛书店", undefined, events[0]);
assert.equal(linked.threads.length, 1);
assert.equal(eventConnections(linked, "a").ids.has("b"), true);
assert.equal(eventConnections(linked, "b").ids.has("a"), true);
assert.equal(eventConnections(linked, "d").ids.has("a"), false);
assert.equal(state.threads.length, 0);
assert.throws(() => linkEvents(state, index, index, ["a"], "只选了自己", undefined, events[0]), /再选一件/);
assert.throws(() => linkEvents(linked, index, index, ["a", "b"], "重复"), /已有相同/);
assert.throws(() => linkEvents(state, progressRecords(events.slice(1)), index, ["b", "a"], "移动过"), /变动/);
assert.throws(() => linkEvents(state, progressRecords([{ ...events[0], title: "别的事" }, events[1]]), index, ["a", "b"], "改过"), /变动/);
const corrected = linkEvents(linked, index, index, ["c", "a"], "换一件", linked.threads[0]);
assert.equal(eventConnections(corrected, "b").ids.size, 1);
assert.equal(eventConnections(corrected, "c").ids.has("a"), true);
assert.equal(corrected.threads[0].id, linked.threads[0].id);

const confirm = (s, eventId, outcomeId, status = "resolved") =>
  recordFollowup(s, { eventId, outcomeId, status, date: "2021-12-26" }, events);
const first = confirm(state, "a", "b", "ongoing");
const second = confirm(first, "b", "c");
const chain = confirm(second, "d", "");
assert.equal(eventConnections(chain, "a").ids.has("c"), true);
assert.equal(eventConnections(chain, "c").ids.has("a"), true);
assert.equal(eventConnections(chain, "b").ids.has("d"), false);
const sameOutcome = confirm(second, "a", "c");
assert.equal(eventConnections(sameOutcome, "a").ids.has("b"), false, "same outcome does not connect unrelated plans");
assert.throws(() => confirm(state, "c", "a"), /后续证据/);
assert.equal(callbackMemoryRecords(events, confirm(state, "a", "", "paused")).some(r => r.id === "a"), false);
assert.equal(callbackMemoryRecords(events, first).some(r => r.id === "a"), true);

class Node {
  constructor(tag, { text = "", cls = "", attr = {}, value = "" } = {}) {
    Object.assign(this, { tag, text, cls, attr, isConnected: true, children: [], listeners: {}, value });
  }
  createEl(tag, opts) { const n = new Node(tag, opts); this.children.push(n); return n; }
  createDiv(opts) { return this.createEl("div", opts); }
  createSpan(opts) { return this.createEl("span", opts); }
  get firstElementChild() { return this.children[0]; }
  get lastElementChild() { return this.children.at(-1); }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(""); }
  setAttribute(key, value) { this.attr[key] = value; }
  removeAttribute(key) { delete this.attr[key]; }
  addClass(cls) { this.cls += " " + cls; }
  removeClass(cls) { this.cls = this.cls.split(" ").filter(name => name !== cls).join(" "); }
  setText(text) { this.text = text; }
  addEventListener(name, handler) { this.listeners[name] = handler; }
  all() { return [this, ...this.children.flatMap(n => n.all())]; }
  empty() { this.children.forEach(n => { n.isConnected = false; }); this.children = []; this.text = ""; }
  focus() { this.focused = true; }
  querySelector(cls) { return this.all().find(n => n.cls.split(" ").includes(cls.slice(1))); }
}
const tick = () => new Promise(resolve => setImmediate(resolve));

// Exercise the same combined notes/progress view as the saved diary. The
// proof uses the same event renderer without access to saved progress.
{
  const { mountJournalNotes, eventReadingSummary } = await loadWeeklyTestModule("src/journal-notes.ts");
  const thought = { kind: "thought", layer: "self_report", certainty: "stated",
    text: "我担心书店已经关门了", evidence: "就怕等我到了人家早关门了。" };
  const fact = "收工后，我绕去了书店。";
  const day = [
    { ...events[0], summary: fact + thought.text + "。", traces: [thought],
      arguments: [{ label: "同行", entity: { name: "小林" } }] },
    { id: "e", title: "给书店打电话", status: "planned", summary: "号码写在明信片背面。",
      traces: [{ ...thought, text: "我想先问问营业时间", evidence: "" }] }
  ];
  const original = structuredClone(day);
  let loaded = 0;
  const local = {
    longMemory: state, isPrivacyUnlocked: () => true,
    historyIndex: { load: async () => { loaded++; return { eventRecords: [original[0], events[1]] }; } }
  };
  const progress = new JournalProgress(local, day[0].filePath, day[0].date, day[0].time, 0);
  const surface = new Node("article");
  const copy = surface.createDiv({ cls: "mind-trace-saved-diary" });
  const passage = copy.createSpan({ text: day[0].summary });
  copy.querySelectorAll = selector => selector === '[data-mt-events~="0"]' ? [passage] : [];
  passage.scrollIntoView = options => { passage.scrolled = options; };
  surface.ownerDocument = { defaultView: { matchMedia: () => ({ matches: true }), setTimeout: fn => fn() } };
  const notes = mountJournalNotes(surface, { facets: [], events: day, onEventProgress: progress.show });
  const detail = notes.querySelector(".mt-note-detail");
  const visible = node => node.hidden ? [] : [node, ...node.children
    .filter(n => node.tag !== "details" || node.open || n.tag === "summary").flatMap(visible)];
  const text = node => visible(node).map(n => n.text).join("");
  const control = (node, name) => {
    const el = visible(node).find(n => n.tag === "button" && (n.attr["aria-label"] || n.textContent) === name);
    assert.ok(el, "missing button: " + name);
    assert.equal(el.attr.type, "button");
    assert.ok(!el.disabled);
    assert.equal(typeof el.listeners.click, "function");
    return el;
  };
  assert.equal(detail.querySelector(".mt-note-summary").textContent, fact);
  assert.equal(text(detail).split(thought.text).length, 2, "show the thought once, under its own label");
  assert.match(text(detail), /想法/);
  const trace = detail.querySelector(".mt-note-trace");
  const related = detail.querySelector(".mt-note-related");
  const footer = detail.querySelector(".mt-event-progress");
  assert.ok(trace && related && footer && detail.all().indexOf(trace) < detail.all().indexOf(related) &&
    detail.all().indexOf(related) < detail.all().indexOf(footer));
  assert.equal(related.tag, "details");
  assert.equal(related.firstElementChild.tag, "summary");
  assert.match(related.textContent, /同行小林/);
  assert.equal(loaded, 0);
  assert.doesNotMatch(text(detail), /这件事的后续/);
  control(detail, "关联记录");
  control(detail, "确认进展");
  const reveal = control(trace, "原话");
  const quote = trace.all().find(n => n.tag === "blockquote");
  assert.ok(quote.id);
  assert.equal(reveal.attr["aria-controls"], quote.id);
  assert.equal(reveal.attr["aria-expanded"], "false");
  assert.ok(!text(detail).includes(thought.evidence));
  for (const open of [true, false, true, false]) {
    reveal.listeners.click();
    assert.equal(reveal.attr["aria-expanded"], String(open));
    assert.equal(control(trace, open ? "收起" : "原话"), reveal);
    assert.equal(text(detail).includes(thought.text), !open, "the original replaces the summary in place");
    assert.equal(text(detail).includes(thought.evidence), open);
    assert.equal(text(trace).includes("主观自述 · 明确表达"), open);
    assert.equal(detail.querySelector(".mt-note-summary").textContent, fact);
  }
  control(notes, "对应正文").listeners.click();
  assert.equal(passage.scrolled.block, "center");
  reveal.listeners.click();
  control(notes, "下一件").listeners.click();
  assert.match(text(detail), /给书店打电话.*计划中.*号码写在明信片背面。.*我想先问问营业时间/);
  assert.doesNotMatch(text(detail), /原话|人物与关联|小林/);
  assert.match(text(detail), /主观自述 · 明确表达/);
  assert.ok(notes.querySelector(".mt-note-locate").disabled);
  control(detail, "确认进展").listeners.click();
  await tick();
  assert.match(detail.querySelector(".mt-progress-error").textContent, /无法唯一定位/, "require a current source before editing");
  local.longMemory = first;
  control(notes, "上一件").listeners.click();
  await tick();
  assert.equal(control(detail, "原话").attr["aria-expanded"], "false", "return to the summary after navigation");
  assert.equal(detail.querySelector(".mt-progress-error"), undefined);
  assert.match(text(detail), /这件事的后续.*仍在继续.*核对营业时间/);
  control(detail, "更新进展");
  control(detail, "撤销确认");
  assert.deepEqual(day, original, "display deduplication must not change the source used for verifying progress");
  progress.onunload();

  const longer = { ...thought, text: "我怕到晚了，白跑一趟", evidence: "我怕到晚了，书店早关门了，白跑一趟。" };
  const identical = { ...thought, text: "我想明早再来。", evidence: "  我想明早再来。 " };
  const question = { ...thought, text: "我能赶上", evidence: "我能赶上？", certainty: "uncertain" };
  const proof = mountJournalNotes(new Node("div"), { facets: [], events: [
    { ...day[0], summary: thought.text, traces: [thought, longer, identical, question] }
  ] });
  const proofDetail = proof.querySelector(".mt-note-detail");
  assert.equal(proofDetail.querySelector(".mt-note-summary"), undefined);
  const [firstTrace, secondTrace, sameTrace, questionTrace] = proofDetail.all().filter(n => n.cls === "mt-note-trace");
  assert.ok(text(firstTrace).includes(thought.text));
  assert.equal(sameTrace.textContent.split(identical.text).length, 2, "render matching words only once");
  assert.equal(sameTrace.all().some(n => n.tag === "button"), false);
  assert.ok(visible(sameTrace).some(n => n.tag === "blockquote" && n.textContent.includes(identical.text)));
  assert.match(text(sameTrace), /主观自述 · 明确表达/);
  control(questionTrace, "原话").listeners.click();
  assert.match(text(questionTrace), /我能赶上？.*带有不确定/, "don't discard a question mark when comparing a quote");
  const secondToggle = control(secondTrace, "原话");
  assert.notEqual(secondToggle.attr["aria-controls"], control(firstTrace, "原话").attr["aria-controls"]);
  for (const open of [true, false]) {
    secondToggle.listeners.click();
    assert.equal(text(secondTrace).split("我怕到晚了").length, 2, "shared wording must never appear twice");
    assert.ok(text(secondTrace).includes(open ? longer.evidence : longer.text));
    assert.ok(text(firstTrace).includes(thought.text), "each trace toggles independently");
    assert.ok(text(questionTrace).includes(question.evidence));
  }
  assert.equal(proofDetail.querySelector(".mt-event-progress"), undefined);
  assert.equal(eventReadingSummary(fact + thought.text + "。我有点失望。", [thought, { text: "我有点失望。" }]), fact);
  assert.equal(eventReadingSummary(fact, []), fact);
  for (const summary of [fact + "她说" + thought.text + "。", fact + thought.text + "？",
    fact + "我担心书店已经关门了，但还是去了。", "她说：“" + thought.text + "。”"]) {
    assert.equal(eventReadingSummary(summary, [thought]), summary, "keep attribution, questions and partial matches");
  }
}
process.stdout.write("Event details passed: reading order, attribution, original words, navigation and progress controls.\n");

const jumps = [];
let writes = 0, reads = 0, unlocked = true, records = events;
const plugin = {
  longMemory: state, isPrivacyUnlocked: () => unlocked,
  historyIndex: { async load() { reads++; return { eventRecords: records }; } },
  async openSavedJournalFile(path, session, record) { jumps.push([path, session, record.id]); },
  async saveLongMemory(next, expected) {
    assert.equal(expected, this.longMemory);
    this.longMemory = normalizeLongMemory(next); writes++;
  }
};
const component = event => new JournalProgress(plugin, event.filePath, event.date, event.time, 0);
const reader = component(events[0]);
const host = new Node("div");
reader.show(host, events[0], 0);
assert.equal(reads, 0, "plain diary opening must not build the vault index");
plugin.longMemory = chain;
reader.render(); await tick();
assert.deepEqual(host.all().filter(n => n.tag === "time").map(n => n.text), events.slice(0, 3).map(r => r.date));
const buttons = host.all().filter(n => n.tag === "button" && n.cls.includes("mt-progress-entry"));
assert.equal(buttons.length, 2);
buttons[1].listeners.click(); await tick();
assert.deepEqual(jumps, [["2.md", 0, "c"]]);
records = events.slice(0, 2);
buttons[1].listeners.click(); await tick();
assert.equal(jumps.length, 1, "a removed target cannot open a different event");
assert.ok(host.querySelector(".mt-progress-error"));
host.all().find(n => n.text === "撤销确认").listeners.click(); await tick();
assert.equal(writes, 1);
assert.equal(plugin.longMemory.followups.some(item => item.eventId === "a"), false);
assert.equal(plugin.longMemory.followups.length, 2);
records = events;
const other = component(events[2]), destination = new Node("div");
plugin.longMemory = chain;
other.show(destination, events[2], 0);
unlocked = false; await tick();
assert.equal(destination.querySelector(".mt-progress-line"), undefined, "locking cancels late results");
unlocked = true;
other.render(); other.onunload(); await tick();
assert.equal(destination.querySelector(".mt-progress-line"), undefined, "closing cancels late results");
records = [...events, { ...events[0], filePath: "duplicate.md" }];
reader.render(); await tick();
assert.ok(host.querySelector(".mt-progress-error"));
assert.equal(host.querySelector(".mt-progress-confirmed"), undefined, "ambiguous sources cannot display or revoke another confirmation");
records = events;
const otherLink = linkEvents(linked, index, index, ["c", "a"], "另一个话题");
plugin.longMemory = otherLink;
reader.render(); await tick();
assert.deepEqual(host.all().filter(n => n.tag === "ol").map(n => n.attr["aria-label"]), ["逛书店，按日期排列", "另一个话题，按日期排列"]);

const { renderMemoryWorkspace } = await loadWeeklyTestModule("src/memory-workspace.ts");
const trajectory = new Node("div");
const history = events.map((r, i) => ({ ...r, type: i === 3 ? "intention" : "action" }));
plugin.longMemory = confirm(linked, "a", "b");
plugin.sharedMemorySnapshot = async () => ({ snapshot: { eventRecords: history } });
let opened = null;
renderMemoryWorkspace(trajectory, { plugin, openJournalFile(...args) { opened = args; } }, "threads");
await tick();
const historyList = trajectory.querySelector(".mt-thread-history");
assert.equal(historyList.children.length, 2);
historyList.children[0].querySelector(".mt-memory-source").listeners.click();
assert.equal(opened[0], "0.md");
assert.equal(opened[2].eventIndex, 0);
const filterBar = trajectory.querySelector(".mt-thread-filters");
const list = trajectory.querySelector(".mt-thread-loops");
const [search, status] = filterBar.children;
assert.equal(list.children.length, 2);
status.value = "resolved"; status.listeners.change();
assert.equal(list.children.length, 1);
assert.ok(list.children[0].querySelector(".mt-memory-source").text.includes("计划去书店"));
status.value = "pending"; status.listeners.change();
assert.equal(list.children.length, 1);
assert.ok(list.children[0].querySelector(".mt-memory-source").text.includes("散步到旧站"));
search.value = "12-20"; search.listeners.input();
const noMatches = list.querySelector(".mt-empty-result");
assert.equal(noMatches.children[0].tag, "p");
assert.equal(noMatches.children[0].attr.role, "status");
assert.equal(noMatches.children[0].text, "没有符合条件的事项。");
noMatches.querySelector(".mt-empty-link").listeners.click();
assert.equal(search.value, "");
assert.equal(status.value, "");
assert.ok(search.focused);
assert.equal(list.children.length, 2);
const emptyWorkspace = async (mode, entries, eventRecords = []) => {
  const panel = new Node("section");
  const emptyPlugin = { ...plugin, longMemory: state, sharedMemorySnapshot: async () => ({ snapshot: { entries, eventRecords }, items: [] }) };
  renderMemoryWorkspace(panel, { plugin: emptyPlugin }, mode);
  await tick();
  assert.ok(panel.querySelector(".mt-empty-page"));
  assert.equal(panel.querySelector(".mod-cta"), undefined);
  return panel.all().filter(n => n.tag === "button").map(n => n.children.at(-1).text);
};
for (const mode of ["organize", "threads", "ask", "memory"]) {
  assert.deepEqual(await emptyWorkspace(mode, []), ["记录今天"]);
}
const notes = [{ themes: ["散步"] }];
assert.deepEqual(await emptyWorkspace("organize", notes), ["查找日记"]);
assert.deepEqual(await emptyWorkspace("organize", [...notes, { themes: ["步行"] }]), ["归并主题"]);
assert.deepEqual(await emptyWorkspace("threads", notes), ["查找日记"]);
assert.deepEqual(await emptyWorkspace("threads", notes, [history[0]]), ["关联记录"]);
assert.equal(writes, 1, "navigating and filtering cannot create any associations");

const { default: Plugin } = await loadWeeklyTestModule("src/main.ts");
const inspectorHost = new Plugin();
inspectorHost.isPrivacyUnlocked = () => true;
inspectorHost.app = { vault: { getMarkdownFiles: () => [] } };
inspectorHost.historyIndex = { load: async () => ({ entries: [], eventRecords: events }) };
inspectorHost.createProvider = () => assert.fail("inspecting recall must stay local");
const preview = new Node("section");
renderMemoryWorkspace(preview, { plugin: inspectorHost }, "memory");
await tick();
const inspector = preview.querySelector(".mt-memory-inspector");
const form = inspector.all().find(n => n.tag === "form");
const [scene, date] = form.children;
const term = preview.all().find(n => n.attr.type === "search");
const output = inspector.all().find(n => n.attr["aria-live"] === "polite");
const choices = scene.children.map(n => n.value);
assert.deepEqual(choices, ["follow-up", "journal", "weekly", "monthly", "mirror", "history"]);
term.value = "书店";
date.value = "2021-12-22";
const ask = async purpose => {
  scene.value = purpose;
  scene.listeners.change();
  assert.equal(output.children.length, 0, "switching a scenario clears the previous explanation");
  form.listeners.submit({ preventDefault() {} });
  await tick();
  return output.all().map(n => n.text).join(" ");
};
for (const purpose of choices) {
  const text = await ask(purpose);
  assert.match(text, /覆盖/);
  if (["follow-up", "journal"].includes(purpose)) {
    assert.match(text, /计划去书店/);
    assert.doesNotMatch(text, /在旧站旁买到书/, "backfilled entries cannot preview events on the draft date");
  }
}
inspectorHost.settings.historyDays = 0;
assert.match(await ask("journal"), /已关闭日记历史/);
let finish;
inspectorHost.querySharedMemory = () => new Promise(resolve => { finish = resolve; });
await ask("history");
scene.listeners.change();
finish({ items: [{ text: "不应出现的内容" }] });
await tick();
assert.equal(output.children.length, 0, "late results must not appear after changing scene");

const persistent = new Plugin();
persistent.isPrivacyUnlocked = () => true;
persistent.emitMetricsChanged = () => {};
persistent.persist = async () => {};
const initial = persistent.longMemory;
await persistent.saveLongMemory(linked, initial);
await assert.rejects(persistent.saveLongMemory(otherLink, initial), /另一个窗口/);
const saved = persistent.longMemory;
persistent.persist = async () => { throw new Error("写入失败"); };
await assert.rejects(persistent.saveLongMemory(otherLink, saved), /写入失败/);
assert.equal(persistent.longMemory, saved, "failed writes must restore the prior state");
process.stdout.write("Event progress passed: curated links, reverse navigation, status, undo, source changes and privacy.\n");
