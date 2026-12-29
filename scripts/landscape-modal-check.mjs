import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

// Only the Obsidian helpers, native select behavior and export boundary. The
// painting itself is exercised by the landscape and lantern drawing checks.
const downloads = [];
class Element {
  constructor(tag = "div", { text = "", attr = {} } = {}, parent) {
    Object.assign(this, { tag, text, attr, parent, children: [], events: {}, value: attr.value });
    this.ownerDocument = { body: { classList: { contains: () => false } } };
  }
  createEl(tag, options) {
    const el = new Element(tag, options, this);
    this.children.push(el);
    return el;
  }
  createDiv(options) { return this.createEl("div", options); }
  createSpan(options) { return this.createEl("span", options); }
  addClass() {}
  toggleClass() {}
  get parentElement() { return this.parent; }
  closest() { return null; }
  contains(child) { return this.nodes.includes(child); }
  setCssProps() {}
  setAttribute(key, value) { this.attr[key] = value; }
  setText(text) { this.empty(); this.text = text; }
  empty() { this.children = []; this.text = ""; }
  remove() { this.parent.children = this.parent.children.filter(el => el !== this); }
  addEventListener(type, run) { this.events[type] = run; }
  get selectedIndex() { return this.children.findIndex(el => el.value === this.value); }
  getContext() { return null; }
  toDataURL(type) {
    assert.equal(this.tag, "canvas");
    assert.equal(type, "image/png");
    return "data:image/png;base64,cGl4ZWxz";
  }
  click() {
    if (this.tag === "a") downloads.push([this.download, this.href]);
    else if (!this.disabled) this.events.click();
  }
  get visible() { return !this.hidden && (!this.parent || this.parent.visible); }
  get nodes() { return [this, ...this.children.flatMap(el => el.nodes)]; }
}
class Modal {
  modalEl = new Element();
  contentEl = this.modalEl.createDiv();
  setTitle(title) { this.title = title; }
  open() { this.onOpen(); }
  close() { this.onClose(); }
}
const { LandscapeModal } = await loadWeeklyTestModule("src/landscape/modal.ts", { Modal });
const { buildAlbum } = await loadWeeklyTestModule("src/landscape/album.ts");
const rows = ["2024-06-20", "2024-12-30", "2025-01-14", "2025-03-04", "2025-04-20", "2025-06-02", "2025-06-07"]
  .map((date, i) => ({ date, filePath: "日记/" + date + ".md", sessionIndex: i, keptLines: [{ start: 2 * i, text: "私藏原句" + i }] }));
let unlocked = true;
const events = [];
const source = (entries = rows, status = "ready") => ({
  album: buildAlbum(entries, new Date(2025, 6, 2)), status, isUnlocked: () => unlocked,
  closed: () => events.push("closed"), retry: () => events.push("retry"), openLine: line => events.push(structuredClone(line))
});
let modal;
function openPainting() {
  unlocked = true;
  modal = new LandscapeModal({}, source());
  modal.onOpen();
}
const visible = tag => modal.contentEl.nodes.filter(el => el.visible && el.tag === tag);
const button = label => visible("button").find(el => el.attr["aria-label"] === label);
const lamps = () => visible("button").filter(el => /第 \d+ 盏河灯/.test(el.attr["aria-label"]));
const text = () => modal.contentEl.nodes.filter(el => el.visible).map(el => el.text).join(" ");
// Check hidden nodes, accessible labels and tooltips too.
const quotes = () => modal.contentEl.nodes.flatMap(el => [el.title, el.text, ...Object.values(el.attr)])
  .filter(value => /私藏原句/.test(value));
const choose = label => {
  const [picker] = visible("select");
  picker.value = picker.children.find(option => label.test(option.text)).value;
  picker.events.change();
};

openPainting();
assert.equal(lamps().length, 5);
assert.deepEqual(quotes(), []);
assert.equal(button("回到原文"), undefined);
lamps()[0].click();
assert.deepEqual(quotes(), ["私藏原句6"]);
lamps()[1].click();
assert.deepEqual(quotes(), ["私藏原句5"]);
assert.equal(lamps()[0].attr["aria-pressed"], "false");
assert.equal(lamps()[1].attr["aria-pressed"], "true");
button("保存画卷").click();
assert.equal(downloads.length, 1);
assert.match(downloads[0][0], /\.png$/);
assert.doesNotMatch(downloads[0][0], /私藏原句/);
assert.equal(downloads[0][1], "data:image/png;base64,cGl4ZWxz");
assert.equal(visible("a").length, 0);
lamps()[1].click();
assert.deepEqual(quotes(), []);
lamps()[2].click();
button("下一组河灯").click();
assert.equal(lamps().length, 2);
assert.deepEqual(quotes(), []);
assert.equal(button("下一组河灯").disabled, true);
lamps()[1].click();
assert.deepEqual(quotes(), ["私藏原句0"]);
button("上一组河灯").click();
assert.deepEqual(quotes(), []);

button("按季").click();
choose(/2024.*冬/);
assert.match(text(), /2024\.12\.01.*2025\.02\.28/);
assert.equal(lamps().length, 2);
lamps()[0].click();
assert.deepEqual(quotes(), ["私藏原句2"]);
button("上一期").click();
assert.deepEqual(quotes(), []);
assert.equal(lamps().length, 1);
button("下一期").click();
button("按年").click();
choose(/2024/);
assert.match(text(), /2024\.01\.01.*2024\.12\.31/);
lamps()[0].click();
assert.deepEqual(quotes(), ["私藏原句1"]);
button("预览").click();
button("365 天").click();
button("秋").click();
assert.equal(lamps().length, 0);
assert.deepEqual(quotes(), []);
assert.match(text(), /预览.*秋.*365 天/);
button("今天").click();
assert.match(text(), /夏.*累计记录 7 天/);
assert.equal(lamps().length, 5);

// An updated index can reorder the lights. Retain only an exact source.
lamps()[1].click();
modal.update(source(rows.slice(0, -1)));
assert.deepEqual(quotes(), ["私藏原句5"]);
modal.update(source(rows.slice(0, -2)));
assert.deepEqual(quotes(), []);
modal.update(source([], "loading"));
assert.equal(button("按年"), undefined);
assert.equal(lamps().length, 0);
modal.update(source(rows.map(({ date, filePath }) => ({ date, filePath })), "failed"));
button("重试").click();
assert.equal(events.pop(), "retry");
modal.update(source());
button("下一组河灯").click();
lamps()[0].click();
button("回到原文").click();
assert.deepEqual(events.splice(0), ["closed", {
  date: rows[1].date, filePath: rows[1].filePath, sessionIndex: 1, start: 2, text: "私藏原句1"
}]);
assert.deepEqual(quotes(), []);

// A lock can arrive between the last paint and the next user action,
// CSS change or background index result. Every path must drop the open quote.
for (const afterLock of [
  () => lamps()[1].click(), () => button("下一组河灯").click(), () => button("按年").click(),
  () => button("保存画卷").click(), () => button("回到原文").click(),
  () => modal.paint(), () => modal.update(source())
]) {
  openPainting();
  lamps()[0].click();
  assert.deepEqual(quotes(), ["私藏原句6"]);
  const [passage] = visible("blockquote");
  unlocked = false;
  afterLock();
  assert.deepEqual(events.splice(0), ["closed"], String(afterLock));
  assert.deepEqual(quotes(), []);
  assert.equal(passage.text, "", "A detached quote must also be cleared");
  assert.equal(downloads.length, 1);
}

// The home page may be rebuilt by a background report while the user reads.
// Exercise the real home-to-dialog handoff with a delayed index and no vault.
const { NativeHome } = await loadWeeklyTestModule("src/native-home.ts", {
  Modal, Component: class { registerEvent() {} }
});
const days = rows.map(({ date, filePath }) => ({ date, filePath, themes: [] }));
const pending = [];
const historyIndex = { snapshot: null, load: () => new Promise((resolve, reject) => pending.push({ resolve, reject })) };
const view = {
  app: { workspace: { on() {} }, vault: { getAbstractFileByPath: () => null } },
  plugin: { historyIndex, isPrivacyUnlocked: () => unlocked },
  openJournalFile: (...args) => events.push(structuredClone(args))
};
function mountHome(previous) {
  const host = new Element();
  const home = new NativeHome(view, host, days, previous?.takeLandscape());
  previous?.onunload();
  home.today = new Date(2025, 6, 2);
  home.hero();
  home.recentSection(host);
  home.onload();
  const art = host.nodes.find(el => el.title?.startsWith("放大画卷"));
  assert.match(art.attr["aria-label"], /累计记录 7 天/);
  if (!previous) art.click();
  else assert.equal(home.modal, modal);
  modal = home.modal;
  return home;
}
const settled = () => new Promise(resolve => setImmediate(resolve));
unlocked = true;
let home = mountHome();
assert.match(text(), /正在查找划线/);
pending.shift().reject(new Error("Index unavailable"));
await settled();
button("重试").click();
assert.match(text(), /正在查找划线/);
const stale = pending.shift();
historyIndex.snapshot = { entries: rows };
home = mountHome(home);
lamps()[0].click();
home = mountHome(home);
stale.resolve({ entries: [] });
await settled();
assert.deepEqual(quotes(), ["私藏原句6"]);
button("回到原文").click();
assert.deepEqual(events.splice(0), [[rows[6].filePath, 6, { kind: "highlight", start: 12, text: "私藏原句6" }]]);
assert.equal(home.modal, null);
home.onunload();

historyIndex.snapshot = null;
home = mountHome();
unlocked = false;
home.onunload();
pending.shift().resolve({ entries: rows });
await settled();
assert.equal(modal.contentEl.children.length, 0);
assert.equal(home.modal, null);
assert.deepEqual(events, []);
process.stdout.write("Landscape modal navigation, private lamps, export, retry and home refresh passed.\n");
