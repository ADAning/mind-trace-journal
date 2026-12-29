import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const { DeviceSyncDialog, openDeviceSync, mountSyncReminder } = await loadWeeklyTestModule("src/device-sync-ui.ts");
const tick = () => new Promise(resolve => setImmediate(resolve));
let clipboard;
class Node {
  constructor(tag, { cls = "", text = "", attr = {} } = {}, parent = null) {
    Object.assign(this, { tag, cls, text, attr, parent, children: [], listeners: {} });
  }
  get ownerDocument() { return { defaultView: { navigator: { clipboard: { writeText(text) { clipboard = text; } } } } }; }
  get isConnected() { return !this.parent || (this.parent.isConnected && this.parent.children.includes(this)); }
  createEl(tag, opts) { const el = new Node(tag, opts, this); this.children.push(el); return el; }
  createDiv(opts) { return this.createEl("div", opts); }
  createSpan(opts) { return this.createEl("span", opts); }
  addClass(...classes) { this.cls += " " + classes.join(" "); }
  addEventListener(type, run) { this.listeners[type] = run; }
  empty() { this.children = []; this.text = ""; }
  setText(value) { this.empty(); this.text = value; }
  focus() { this.focused = true; }
  scrollIntoView() { this.scrolled = true; }
  all(visible = false) {
    if (visible && this.hidden) return [];
    return [this, ...this.children.filter(el => !visible || this.tag !== "details" || this.open || el.tag === "summary")
      .flatMap(el => el.all(visible))];
  }
  querySelectorAll(tag) { return this.all().filter(el => el.tag === tag); }
  visible() { return this.all(true).map(el => el.text).join("\n"); }
  control(name, i = 0) {
    const el = this.all(true).filter(n => n.tag === "button" && n.text === name)[i];
    assert.ok(el && !el.disabled && el.attr.type === "button", "missing control " + name);
    return el;
  }
  click(name, i) { this.control(name, i).listeners.click(); }
}

const secret = "sentinel-not-for-display";
const day = "2024-04-04";
const local = { id: secret, local: true, updatedAt: "2024-04-04T10:00:00.000Z", deleted: false, value: {
  answers: [{ question: "早上", answer: "去书店\n找地图。" }, { question: "下午", answer: "去河边" }],
  inputBuffer: { text: "还没写完", key: secret }, revisiting: { text: "正在改回答" },
  skippedQuestions: [{ question: "想起什么", text: "补答一半" }], generated: { diary: "原校样" },
  proof: { diary: "手改校样", generation: secret }, previousProof: { generated: { diary: "更早的校样" } }
} };
const other = { ...local, id: "other", local: false, value: { answers: [{ answer: "海边散步" }] } };
const draft = { key: "draft:" + day, kind: "draft", day, signature: "a", versions: [local, other] };
const setting = { key: "setting:historyDays", kind: "setting", label: "参考近期日记", signature: "b",
  versions: [{ ...local, value: 10 }, { ...other, value: 22 }] };
const opaque = { ...setting, key: "setting:providers", label: "连接设置", signature: secret,
  versions: [{ ...local, value: { secretId: secret } }, { ...other, value: secret }] };
const state = { enabled: true, devices: 2, pending: false, problem: "", conflicts: [draft, setting, opaque] };
const listeners = new Set(), decisions = [];
let active, unlocked = true, fail = true;
const host = {
  syncStatus: () => state,
  isPrivacyUnlocked: () => unlocked,
  trackOperation(dialog) { active = dialog; return true; },
  untrackOperation(dialog) { assert.equal(dialog, active); active = undefined; },
  onDeviceSyncChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  async checkDeviceSync() {},
  async resolveSyncConflict(conflict, id) {
    if (fail) throw new Error(secret);
    decisions.push([conflict.signature, id]);
    state.conflicts = state.conflicts.filter(c => c.key !== conflict.key);
    for (const fn of listeners) fn();
  }
};
DeviceSyncDialog.prototype.open = function() {
  this.contentEl = new Node("main"); this.modalEl = new Node("dialog");
  this.setTitle = title => { this.title = title; };
  this.close = () => this.onClose();
  this.onOpen();
};
const shell = new Node("section");
let unload;
mountSyncReminder(shell, host, { register(fn) { unload = fn; } });
assert.doesNotMatch(shell.visible(), /去书店|海边|sentinel/);
shell.click("比较版本");
await tick();
const page = active.contentEl;
assert.doesNotMatch(page.visible(), /去书店|海边/);
for (const row of page.querySelectorAll("details")) row.open = true;
assert.ok(page.querySelectorAll("mark").length >= 2);
assert.match(page.visible(), /定位差异/);
assert.match(page.visible(), /去书店\n找地图。.*去河边.*还没写完.*正在改回答.*补答一半.*原校样.*手改校样.*更早的校样.*海边散步/s);
assert.match(page.visible(), /参考最近 10 天.*参考最近 22 天/s);
assert.ok(!page.visible().includes(secret));
page.click("复制文字"); await tick();
assert.match(clipboard, /去书店\n找地图。.*还没写完.*手改校样/s);
assert.ok(!clipboard.includes(secret));
page.click("选这份", 1); page.click("返回比较");
assert.deepEqual(decisions, []);
page.click("选这份", 1); page.click("确认使用"); await tick();
assert.match(page.visible(), /未保存/);
assert.ok(!page.visible().includes(secret));
fail = false;
const old = page.control("确认使用");
state.conflicts[0] = { ...draft, signature: "new", versions: [local, { ...other, deleted: true }] };
old.listeners.click();
assert.match(page.visible(), /重新核对/);
assert.doesNotMatch(page.visible(), /海边散步/);
old.listeners.click();
assert.deepEqual(decisions, []);
page.click("保留删除状态"); page.click("确认删除"); await tick();
assert.deepEqual(decisions, [["new", "other"]]);
assert.doesNotMatch(page.visible(), /去书店/);
page.click("选这份");
const previous = page.control("确认使用");
state.conflicts[0] = { ...setting, signature: "updated", versions: [{ ...local, value: 11 }, { ...other, value: 22 }] };
for (const fn of listeners) fn();
previous.listeners.click();
assert.equal(decisions.length, 1, "an incoming update must detach the old confirmation");
assert.match(page.visible(), /重新核对.*参考最近 11 天/s);
page.click("选这份", 1);
const save = page.control("确认使用");
save.listeners.click(); save.listeners.click(); await tick();
assert.deepEqual(decisions, [["new", "other"], ["updated", "other"]], "a double click must only resolve once");
page.click("稍后再选");
assert.equal(listeners.size, 1);
state.conflicts = [];
state.pending = true;
for (const fn of listeners) fn();
assert.match(shell.visible(), /更新待接收/);
state.pending = false;
for (const fn of listeners) fn();
assert.equal(shell.visible().trim(), "");
unload();
assert.equal(listeners.size, 0);

state.conflicts = [draft];
openDeviceSync(host); await tick();
const modal = active.contentEl;
modal.click("选这份");
const pending = modal.control("确认使用");
let complete;
host.checkDeviceSync = () => new Promise(resolve => { complete = resolve; });
modal.click("重新检查");
unlocked = false;
active.cancelFromPlugin();
complete(); await tick();
pending.listeners.click();
assert.equal(modal.all().length, 1);
assert.equal(listeners.size, 0);
assert.equal(decisions.length, 2);
process.stdout.write("Device sync UI passed: draft comparison, safe previews, clipboard, stale choices, confirmation, locking and cleanup.\n");
