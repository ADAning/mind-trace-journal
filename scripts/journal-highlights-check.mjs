import assert from "node:assert/strict";
import { loadWeeklyTestModule, TestFile, TestFolder } from "./weekly-test-runtime.mjs";

const { JournalRepository } = await loadWeeklyTestModule("src/storage.ts");
const { JournalHistoryIndex, SavedJournalView, parseFrontmatter } = await loadWeeklyTestModule("src/saved-journal.ts");
const { JournalView } = await loadWeeklyTestModule("src/journal-view.ts");
const { JournalHighlights, highlightDays, filteredHighlights, focusReadingHighlight } = await loadWeeklyTestModule("src/journal-highlights.ts");
const files = new Map();
const app = {
  metadataCache: { getFileCache: file => ({ frontmatter: file.frontmatter }) },
  vault: {
    getMarkdownFiles: () => [...files.values()].filter(file => file instanceof TestFile),
    getAbstractFileByPath: path => files.get(path) ?? null,
    createFolder: async path => files.set(path, new TestFolder(path)),
    create: async (path, content) => {
      const file = new TestFile(path, parseFrontmatter(content));
      file.content = content;
      files.set(path, file);
      return file;
    },
    cachedRead: async file => file.content,
    read: async file => file.content,
    process: async (file, update) => { file.content = update(file.content); file.stat.mtime++; }
  }
};
const repository = new JournalRepository(app);
repository.ensureFolder = async () => {};
const draft = { ratings: { mood: 3, energy: 4, stress: 2 }, answers: [{ question: "今天怎样？", answer: "散步回家。" }] };
const settings = { pathSchemaVersion: 2, rootFolder: "Mind Trace", journalFolder: "日记" };
const note = { diary: "出门了。心情 3/5，精力 4/5，压力 2/5。\n\n在河边等了一会儿。\n\n转角有一家书店。", journalTitle: "阳光下的旧书店", themes: ["生活"], facets: [], events: [], insights: [] };
const file = await repository.save(draft, note, settings, new Date(2026, 8, 20, 20));
const other = await repository.save(draft, { ...note, diary: "骑行到学校。", journalTitle: "开学", themes: ["运动"] }, settings, new Date(2026, 7, 2, 20));
const line = { start: 4, text: "在河边等了一会儿。转角" };
const plugin = { app, isPrivacyUnlocked: () => true };
const index = plugin.historyIndex = new JournalHistoryIndex(plugin);
const keep = async (file, highlights) => {
  await repository.updateReading(file, file.content, { highlights });
  index.invalidate(file.path);
};
assert.equal(highlightDays(await index.load()).length, 0);
await keep(file, [{ start: 0, text: "出门" }, line, { start: 44, text: "不在日记中的文字" }]);
await keep(other, [{ start: 0, text: "骑行" }]);
const snapshot = await index.load();
assert.ok(!JSON.stringify(snapshot).includes('"keptLines"'));
snapshot.eventRecords = [
  { filePath: file.path, sessionIndex: 0, elements: [{ kind: "person", name: "我" }, { kind: "person", name: "小青" }] },
  { filePath: other.path, sessionIndex: 1, elements: [{ kind: "person", name: "小青" }] }
];
const days = highlightDays(snapshot);
assert.deepEqual(Array.from(days, day => day.entry.journalTitle), [note.journalTitle, "开学"]);
assert.deepEqual(Array.from(days[0].people), ["小青"]);
assert.equal(days[0].lines.length, 2);
assert.equal(days[0].lines[1].start, 4);
const filtered = filter => filteredHighlights(days, { month: "", text: "", theme: "", person: "", ...filter });
assert.equal(filtered({ month: "2026-08", theme: "运动" }).length, 1);
assert.equal(filtered({ month: "2026-08", person: "小青" }).length, 0);
assert.equal(filtered({ text: "阳光", person: "小青" })[0].lines.length, 2);
assert.equal(filtered({ text: "2026-09-20" })[0].entry.filePath, file.path);
assert.equal(filtered({ text: "河边" })[0].lines.length, 1);
const missing = filtered({ text: "不在日记" });
assert.equal(missing[0].lines.length, 0, "An unmatched line is never a jump target");
assert.equal(missing[0].pending[0].text, "不在日记中的文字", "An unmatched line stays searchable for repair");
assert.ok(!JSON.stringify(snapshot).includes('"pendingLines"'));


const { resolveHighlights, storedHighlights, selectionChange } = await loadWeeklyTestModule("src/reading-highlights.ts");
const { parseSavedJournal } = await loadWeeklyTestModule("src/saved-journal.ts");
const plain = value => JSON.parse(JSON.stringify(value));
for (const text of ["9月20号", "09-20", "9/20", "9.20", "2026 年 9 月 20 日", "２０２６／０９／２０", "2026-9", "2026年9月"]) {
  assert.deepEqual(Array.from(filtered({ text }), d => d.entry.date), ["2026-09-20"], text);
}
assert.equal(filtered({ text: "2026-1" }).length, 0, "January must not capture October, November or December");
assert.equal(filtered({ text: "2026年9月31日" }).length, 0);
const crossYear = highlightDays({ entries: ["2026-12-24", "2025-12-24", "2026-12-21"].map(date => ({
  ...days[0].entry, date, filePath: date + ".md", journalTitle: "在旧书店等雨停",
  keptLines: [{ start: 0, text: "书店开门了。" }, { start: 6, text: "雨停了。" }]
})) });
const lookup = text => filteredHighlights(crossYear, { text, person: "", theme: "", month: "" });
for (const text of ["12月24日", "12.24", "12/24", "12-24"]) assert.equal(lookup(text).length, 2);
assert.equal(lookup("2026-1").length, 0);
assert.equal(lookup("书店")[0].direct.length, 1);
assert.equal(lookup("书店")[0].related.length, 1);
assert.equal(lookup("等雨")[0].direct.length, 0);
assert.equal(lookup("等雨")[0].related.length, 2);
assert.equal(lookup("雨停了")[0].related.length, 0);
const aliased = { entries: snapshot.entries, eventRecords: [file, other].map((source, i) => ({
  filePath: source.path, sessionIndex: 0, elements: [{ kind: "person", name: i ? "阿青" : "小青" }]
})) };
const grouped = highlightDays(aliased, { groups: [{ kind: "entity", label: "小青", members: ["person:小青", "person:阿青"] }] });
assert.deepEqual(plain(grouped.map(day => day.people)), [["小青"], ["小青"]]);
assert.equal(aliased.eventRecords[1].elements[0].name, "阿青");
assert.equal(filteredHighlights(grouped, { month: "", text: "", person: "小青", theme: "" }).length, 2);

const phrase = "一直在路上。";
const two = [{ start: 0, text: phrase }, { start: phrase.length, text: phrase }];
const remaining = resolveHighlights(two, phrase);
assert.equal(remaining.kept.length, 1);
assert.equal(remaining.pending.length, 1);
assert.equal(resolveHighlights(remaining.pending, phrase).kept.length, 0, "Removing a live match must not silently activate its competing copy");
const old = "周三在河边。一直在路上。旁边是邮局。";
const annotated = storedHighlights([{ start: old.indexOf(phrase), text: phrase }], old);
const changed = "周二下雨了。一直在路上。后来我又想起" + old;
assert.equal(resolveHighlights(annotated, changed).kept[0].start, changed.lastIndexOf(phrase), "Nearby words distinguish duplicate phrases at the former offset");
assert.equal(resolveHighlights([{ start: 35, text: phrase }], phrase + phrase).pending.length, 1);
assert.equal(resolveHighlights([{ start: 0, text: "雨" }], "昨天下雨。").pending.length, 1);
assert.equal(resolveHighlights([{ start: 0, text: "123" }, { start: 1, text: "234" }], "1234").kept.length, 1);

const selected = { kept: [{ start: 4, text: "在河边等了一会儿。" }, { start: 13, text: "转角有一家书店。" }], pending: remaining.pending };
const crossing = selectionChange(selected, { start: 11, text: "儿。转角" });
assert.equal(crossing.touched.length, 2);
assert.deepEqual(plain(crossing.remove), plain(remaining.pending));
const resize = selectionChange(selected, { start: 6, text: "边等了一会儿。" });
assert.equal(resize.touched.length, 1);
assert.equal(resize.replace.length, 3);
assert.ok(resize.replace.some(item => item.start === 13));

const edited = await repository.save(draft, note, settings, new Date(2026, 8, 22, 20));
await keep(edited, selected.kept);
const original = edited.content;
const parse = () => parseSavedJournal(edited.content, parseFrontmatter(edited.content));
edited.content = edited.content.replace(/^在河边等了一会儿。$/m, "沿着河岸走。");
edited.stat.mtime++;
index.invalidate(edited.path);
const changedDay = highlightDays(await index.load()).find(day => day.entry.filePath === edited.path);
assert.equal(changedDay.lines[0].start, 10);
assert.equal(changedDay.pending[0].text, selected.kept[0].text);
const addition = selectionChange({ kept: changedDay.lines, pending: changedDay.pending }, { start: 0, text: "出门了。" });
await keep(edited, addition.replace);
assert.equal(parse().sessions[0].highlights.length, 3);
assert.equal(parse().sessions[0].highlights.filter(item => item.pending)[0].text, selected.kept[0].text);
assert.equal(parse().sessions[0].diary, note.diary.replace("在河边等了一会儿。", "沿着河岸走。"));
const savedBeforeConflict = edited.content;
await assert.rejects(repository.updateReading(edited, original, { highlights: [] }), /未覆盖/);
assert.equal(edited.content, savedBeforeConflict);
edited.content = original;
edited.stat.mtime++;
const document = parse();
const assessment = Object.fromEntries(["mood","energy","stress"].map(key => [key, { score: 3, reason: "测试" }]));
await repository.updateJournalSessions(edited, document, [{
  sessionIndex: 0, source: document.sessions[0], assessment,
  entry: { ...note, diary: "出门了。\n\n沿着河岸走。\n\n转角有一家书店。" }
}], edited.stat.mtime);
const regenerated = parse().sessions[0].highlights;
assert.equal(regenerated.find(item => item.pending).text, selected.kept[0].text);
assert.equal(regenerated.find(item => !item.pending).start, 10);
assert.ok([...files.values()].some(f => f.content?.includes(original)), "The pre-regeneration file is still available in history");
await keep(edited, regenerated.filter(item => item.pending));
const pendingOnly = highlightDays(await index.load()).find(day => day.entry.filePath === edited.path);
assert.equal(pendingOnly.lines.length, 0);
assert.equal(pendingOnly.pending.length, 1);
await keep(edited, []);

class Node {
  constructor(tag = "div", { cls = "", text = "", attr = {} } = {}) {
    Object.assign(this, { tag, cls, text, attr, children: [], isConnected: true, value: "", dataset: {} });
  }
  createEl(tag, options) { const child = new Node(tag, options); this.children.push(child); return child; }
  createSpan(options) { return this.createEl("span", options); }
  createDiv(options) { return this.createEl("div", options); }
  empty() { this.children = []; }
  prepend(node) { this.children = [node, ...this.children.filter(child => child !== node)]; }
  setText(text) { this.text = text; }
  addClass(cls) { this.cls += " " + cls; }
  removeClass(cls) { this.cls = this.cls.replace(cls, ""); }
  remove() { this.isConnected = false; }
  setAttribute(key, value) { this.attr[key] = value; }
  removeAttribute(key) { delete this.attr[key]; }
  addEventListener(key, handler) { this[key] = handler; }
  removeEventListener(key, handler) { if (this[key] === handler) delete this[key]; }
  all(selector) {
    return [...(this.cls.split(" ").includes(selector) || this.tag === selector ? [this] : []), ...this.children.flatMap(n => n.all(selector))];
  }
  querySelectorAll(selector) { return this.all(selector.slice(1)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  get textContent() { return this.text + this.children.map(n => n.textContent).join(""); }
  focus() { this.focused = true; }
  scrollIntoView(options) { this.scrolled = options; }
}

let target;
const view = Object.assign(Object.create(JournalView.prototype), {
  plugin, mode: "reports", reportTab: "highlights", journalHighlights: new JournalHighlights(), historySnapshot: snapshot,
  mountPageLandscape: host => host.createEl("canvas"),
  openJournalFile: (...args) => { target = args; }
});
const root = new Node();
view.renderReports(root);
assert.equal(root.all("mind-trace-report-tab").at(-1).text, "我的划线");
assert.equal(root.all("mt-highlight-quote").length, 3);
const search = root.all("input")[0];
search.value = "转角";
search.input();
assert.equal(root.all("mt-highlight-quote").length, 1);
root.all("mt-highlight-quote")[0].click();
assert.deepEqual(JSON.parse(JSON.stringify(target)), [file.path, 0, { kind: "highlight", ...line }]);
const originalFocus = target[2];
root.all("button").find(button => button.text === "清除筛选").click();
assert.equal(root.all("mt-highlight-quote").length, 3);

const archive = new Node();
const { renderYearChapters } = await loadWeeklyTestModule("src/review-year.ts");
const excerpt = "天色暗下来，慢慢走过了那座桥。".repeat(9);
renderYearChapters(view, archive, [{
  ...days[0].entry, diary: "序言。" + excerpt, keptLines: [{ start: 3, text: excerpt }]
}], { start: "2026-01-01", through: "2026-12-31" });
assert.ok(archive.all("mt-year-excerpt")[0].text.endsWith("…"));
archive.all("mt-year-story")[0].click();
assert.deepEqual(plain(target), [file.path, 0, { kind: "highlight", start: 3, text: excerpt }], "A shortened annual excerpt must jump to the full original");
search.value = "阳光";
search.input();
assert.equal(root.all("mt-highlight-quote").length, 0);
assert.equal(root.all("mt-highlight-related").length, 1);
const related = root.all("mt-highlight-related")[0];
related.open = true;
related.toggle();
related.open = false;
related.toggle();
related.open = true;
related.toggle();
assert.equal(root.all("mt-highlight-quote").length, 2, "Expanding related lines twice cannot duplicate them");
search.value = "不在日记";
search.input();
assert.equal(root.all("mt-highlight-quote").length, 0);
assert.equal(root.all("mt-highlight-pending")[0].hidden, false);
root.all("mt-pending-quote")[0].click();
assert.deepEqual(plain(target), [file.path, 0, { kind: "pending-highlight", index: 0, start: 44, text: "不在日记中的文字" }]);
root.all("button").find(button => button.text === "清除筛选").click();

const reader = new Node("div", { cls: "mind-trace-saved-diary", text: "出门了。" });
reader.ownerDocument = { defaultView: { matchMedia: () => ({ matches: true }) } };
const parts = ["在河边", "等了一会儿。", "转角"].map(text => {
  const part = reader.createSpan({ cls: "mt-kept-line", text });
  part.dataset.highlightStart = "4";
  return part;
});
const saved = Object.assign(Object.create(SavedJournalView.prototype), { plugin, pendingEventFocus: originalFocus, contentEl: reader });
saved.applyEventFocus();
assert.equal(saved.pendingEventFocus, null);
assert.ok(parts[0].focused && parts[0].scrolled.behavior === "auto");
assert.equal(reader.all("mt-kept-target").length, 3);
const second = reader.createSpan({ cls: "mt-kept-line", text: "车站。" });
second.dataset.highlightStart = String(4 + line.text.length);
saved.pendingEventFocus = { kind: "highlight", start: Number(second.dataset.highlightStart), text: "车站。" };
saved.applyEventFocus();
assert.equal(reader.all("mt-kept-target").length, 1, "Switching tabs without blur must release the previous mark");
assert.equal(reader.all("mt-kept-target")[0], second);
second.blur();
assert.equal(reader.all("mt-kept-target").length, 0);
assert.equal(focusReadingHighlight(reader, { start: 4, text: "在河边" }), false, "Never focus a shorter or stale quote");
reader.text = "外部修改。";
for (const part of parts) part.dataset.highlightStart = "5";
assert.equal(focusReadingHighlight(reader, line), true);
reader.createSpan({ text: line.text });
assert.equal(focusReadingHighlight(reader, line), false, "Never guess among repeated quotes");

const failedRead = new Node();
let reads = 0;
plugin.historyIndex = { load: async () => {
  if (++reads === 1) throw new Error("EIO: <b>file</b>");
  return snapshot;
} };
view.historySnapshot = null;
const firstRead = view.journalHighlights.mount(view, failedRead);
assert.equal(failedRead.all("mt-reading-status")[0].attr.role, "status");
await firstRead;
assert.equal(failedRead.all("mt-reading-status").length, 0);
assert.equal(failedRead.all("mt-empty-page").length, 0);
assert.equal(failedRead.all("mt-problem-message")[0].attr.role, "alert");
assert.equal(failedRead.all("mt-problem-details").length, 1);
assert.equal(failedRead.all("mt-problem-details")[0].all("p")[0].text, "EIO: <b>file</b>");
const retryLoad = failedRead.all("mt-feedback-action")[0];
plugin.isPrivacyUnlocked = () => false;
retryLoad.click();
await new Promise(resolve => setImmediate(resolve));
assert.equal(reads, 1);
plugin.isPrivacyUnlocked = () => true;
retryLoad.click();
retryLoad.click();
await new Promise(resolve => setImmediate(resolve));
assert.equal(reads, 2);
assert.equal(failedRead.all("mt-reading-problem").length, 0);
assert.ok(failedRead.all("mt-highlight-quote").length);
plugin.historyIndex = index;

const hidden = new Node();
view.historySnapshot = null;
const pending = view.journalHighlights.mount(view, hidden);
plugin.isPrivacyUnlocked = () => false;
await pending;
assert.equal(view.historySnapshot, null);
assert.equal(hidden.all("mt-highlight-quote").length, 0);
target = null;
root.all("mt-highlight-quote")[0].click();
assert.equal(target, null, "Stale selections cannot reopen a diary while locked");
plugin.isPrivacyUnlocked = () => true;
const long = new Node();
view.historySnapshot = { entries: [{ ...days[0].entry, keptLines: Array.from({ length: 26 }, (_, i) => ({ start: i, text: String(i) })) }] };
await view.journalHighlights.mount(view, long);
assert.equal(long.all("mt-highlight-quote").length, 24);
const more = long.all("button").find(button => button.text === "查看更多划线");
more.click();
assert.equal(long.all("mt-highlight-quote").length, 26);
assert.ok(more.hidden);
assert.ok(long.all("mt-highlight-quote")[24].focused);
await keep(file, []);
await keep(other, []);
view.historySnapshot = await index.load();
assert.equal(highlightDays(view.historySnapshot).length, 0);
const empty = new Node();
await view.journalHighlights.mount(view, empty);
assert.match(empty.textContent, /划线收藏/);
assert.equal(empty.all("mt-empty-page").length, 1);
assert.equal(empty.all("button").length, 1);
assert.equal(empty.all("button")[0].textContent, "打开最近一篇日记");
empty.all("button")[0].click();
assert.equal(target[0], edited.path);
const first = new Node();
let starts = 0, inspections = 0;
const { localDateString } = await loadWeeklyTestModule("src/date-utils.ts");
const today = localDateString(new Date());
plugin.draft = { entryDate: "2025-11-08" };
view.startWizard = day => { assert.equal(day, today); starts++; };
plugin.openJournalInspection = () => { inspections++; };
view.historySnapshot = { entries: [] };
await view.journalHighlights.mount(view, first);
assert.equal(first.all("button").length, 1);
assert.equal(first.all("button")[0].textContent, "记录今天");
assert.equal(first.all("mod-cta").length, 0);
first.all("button")[0].click();
plugin.isPrivacyUnlocked = () => false;
first.all("button")[0].click();
plugin.isPrivacyUnlocked = () => true;
first.all("mt-empty-actions")[0].remove();
first.all("button")[0].click();
assert.equal(starts, 1, "A stale or locked view cannot start a diary");
plugin.otherDrafts = { [today]: { entryDate: today } };
const resume = new Node();
await view.journalHighlights.mount(view, resume);
assert.equal(resume.all("button")[0].textContent, "继续今天的记录");
resume.all("button")[0].click();
assert.equal(starts, 2);
for (const partial of [{ ignoredFiles: 1 }, { eventStats: { invalid: 2 } }, {}]) {
  const missing = new Node();
  view.app = { loadLocalStorage: () => Object.keys(partial).length ? [] : ["2026-08-02"] };
  view.historySnapshot = { entries: [], ...partial };
  await view.journalHighlights.mount(view, missing);
  assert.equal(missing.all("button").length, 1);
  assert.equal(missing.all("button")[0].textContent, "核对文件和历史版本");
  missing.all("button")[0].click();
}
assert.equal(inspections, 3);
process.stdout.write("Journal highlights passed: local indexing, date and title matches, merged people, cross-paragraph focus, duplicate and pending anchors, range changes, regeneration, privacy and conflicts.\n");
