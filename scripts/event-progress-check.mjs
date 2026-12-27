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
  constructor(tag, { text = "", cls = "", attr = {} } = {}) {
    Object.assign(this, { tag, text, cls, attr, isConnected: true, children: [], listeners: {}, value: "" });
  }
  createEl(tag, opts) { const n = new Node(tag, opts); this.children.push(n); return n; }
  createDiv(opts) { return this.createEl("div", opts); }
  createSpan(opts) { return this.createEl("span", opts); }
  addClass(cls) { this.cls += " " + cls; }
  addEventListener(name, handler) { this.listeners[name] = handler; }
  all() { return [this, ...this.children.flatMap(n => n.all())]; }
  empty() { this.children.forEach(n => { n.isConnected = false; }); this.children = []; }
  focus() { this.focused = true; }
  querySelector(cls) { return this.all().find(n => n.cls.split(" ").includes(cls.slice(1))); }
}
const tick = () => new Promise(resolve => setImmediate(resolve));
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
