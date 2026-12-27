import assert from "node:assert/strict";
import { loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";

const { JournalRepository } = await loadWeeklyTestModule("src/storage.ts");
const { createHistoryQuery, JournalHistoryIndex, parseFrontmatter, parseSavedJournal, queryHistorySessions } =
  await loadWeeklyTestModule("src/saved-journal.ts");
const { NativeHome } = await loadWeeklyTestModule("src/native-home.ts");
const { NativeReview } = await loadWeeklyTestModule("src/native-review.ts");
const { JournalView } = await loadWeeklyTestModule("src/journal-view.ts");
const { installReaderBar } = await loadWeeklyTestModule("src/reader-bar.ts");

const files = new Map();
let reads = 0;
const app = {
  metadataCache: { getFileCache: file => ({ frontmatter: file.frontmatter }) },
  vault: {
    getMarkdownFiles: () => Array.from(files.values()),
    getAbstractFileByPath: path => files.get(path) ?? null,
    cachedRead: async file => { reads++; return file.content; },
    read: async file => file.content,
    create: async (path, content) => {
      const file = new TestFile(path, parseFrontmatter(content));
      file.content = content;
      files.set(path, file);
      return file;
    }
  }
};
const repository = new JournalRepository(app);
repository.ensureFolder = async () => {};
const settings = { pathSchemaVersion: 2, rootFolder: "Mind Trace", journalFolder: "日记" };
const draft = { ratings: { mood: 3, energy: 4, stress: 2 }, answers: [{ question: "今天怎么样？", answer: "骑车去公园。" }] };
const entry = { diary: "今天骑车去公园了。", events: [], facets: [], insights: [], themes: ["生活"] };
const title = "湖畔的蓝色风筝 [#1]";
const file = await repository.save(draft, { ...entry, journalTitle: title }, settings, new Date(2026, 8, 20, 20));
const older = await repository.save(draft, { ...entry, diary: "河岸的灯亮了。沿着堤坝走回家。" }, settings, new Date(2026, 8, 18, 20));
const parsed = note => parseSavedJournal(note.content, note.frontmatter);
const plugin = { app, isPrivacyUnlocked: () => true };
const index = plugin.historyIndex = new JournalHistoryIndex(plugin);
const search = async text => queryHistorySessions((await index.load()).entries, { ...createHistoryQuery(), text }, new Date(2026, 8, 22));
assert.equal(parsed(file).journalTitle, title);
const [hit] = await search("蓝色风筝");
assert.equal(hit.entry.journalTitle, title);
assert.equal(hit.matchLabel, "日记标题");
assert.equal(hit.excerpt, entry.diary);
assert.equal((await search('"蓝色风筝" 骑车')).length, 1);
assert.equal((await search("公园 -蓝色")).length, 1);
assert.equal((await search("风筝 OR 河岸")).length, 2);
assert.equal((await search("河岸"))[0].entry.journalTitle, parsed(older).journalTitle);

class Node {
  constructor(tag = "div", { cls = "", text = "", attr = {} } = {}) {
    Object.assign(this, { tag, cls, text, attr, children: [], isConnected: true });
  }
  createEl(tag, options) { const child = new Node(tag, options); this.children.push(child); return child; }
  createSpan(options) { return this.createEl("span", options); }
  createDiv(options) { return this.createEl("div", options); }
  empty() { this.children = []; }
  appendText(text) { this.createEl("text", { text }); }
  addClass(cls) { this.cls += " " + cls; }
  setAttribute(key, value) { this.attr[key] = value; }
  addEventListener(type, handler) { this[type] = handler; }
  contains(child) { return this.children.includes(child); }
  closest() { return null; }
  prepend() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  all(selector) {
    return [...(this.cls.split(" ").includes(selector) || this.tag === selector ? [this] : []), ...this.children.flatMap(n => n.all(selector))];
  }
  get content() { return this.text + this.children.map(n => n.content).join(""); }
}
const view = Object.assign(Object.create(JournalView.prototype), { app, plugin, historySnapshot: null });
const result = new Node();
view.renderHistoryResult(result, hit);
assert.equal(result.all("mt-history-title")[0].content, title);
assert.equal(result.all("mark")[0].content, "蓝色风筝");
const archive = new Node();
const before = reads;
await view.renderHomeList(archive);
assert.equal(reads, before, "The monthly list must reuse the history snapshot");
assert.deepEqual(archive.all("mt-history-title").map(n => n.content), [title, parsed(older).journalTitle]);
const homeHost = new Node();
const home = new NativeHome(view, homeHost, []);
home.active = true;
async function homeTitle(row) {
  const button = homeHost.createEl("button");
  await home.fillEntry(button, row);
  return button.all("mt-entry-meta")[0].all("strong")[0].content;
}
assert.equal(await homeTitle(hit.entry), title);
const ledger = new Node();
new NativeReview().ledger(view, ledger, [hit.entry], false);
assert.equal(ledger.all("mt-rev-entry")[0].all("strong")[1].content, title);
const reader = new Node();
installReaderBar(reader, plugin, null, {
  kind: "日记", date: "2026-09-18", journalTitle: parsed(older).journalTitle, readTitle: async path => parsed(files.get(path)).journalTitle
});
await new Promise(resolve => setImmediate(resolve));
assert.ok(reader.all("mt-reader-step")[1].attr["aria-label"].endsWith(title));

file.content = file.content.replace(/^# .+$/m, "# 新的标题");
file.stat.mtime++;
index.invalidate(file.path);
assert.equal((await search("风筝")).length, 0);
const [renamed] = await search("新的标题");
assert.equal(await homeTitle(renamed.entry), parsed(file).journalTitle);
assert.equal(renamed.entry.journalTitle, "新的标题");
process.stdout.write("Journal titles passed: saved and legacy headings, local search, result excerpts, home, archive, neighbor labels and updates.\n");
