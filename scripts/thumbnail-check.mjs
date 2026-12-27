import assert from "node:assert/strict";
import { TestFile, loadWeeklyTestModule } from "./weekly-test-runtime.mjs";
const { renderJournalThumbnail } = await loadWeeklyTestModule("src/journal-thumbnail.ts");
const { journalPreviewText } = await loadWeeklyTestModule("src/native-home.ts");
const { neighboringDays } = await loadWeeklyTestModule("src/reader-bar.ts");
const writtenDays = ["2026-10-09", "2026-10-01", "2026-10-04", "2026-10-04"].map(date => ({ date }));
assert.deepEqual({ ...neighboringDays(writtenDays, "2026-10-04") }, { previous: "2026-10-01", next: "2026-10-09" });
assert.deepEqual({ ...neighboringDays(writtenDays, "2026-10-01") }, { previous: "", next: "2026-10-04" });
assert.deepEqual({ ...neighboringDays(writtenDays, "2026-10-09") }, { previous: "2026-10-04", next: "" });
assert.deepEqual({ ...neighboringDays([], "2026-10-01") }, { previous: "", next: "" });
// A daily page must never borrow future entries, connect gaps, or double count a day.
const { folioHistory } = await loadWeeklyTestModule("src/journal-folio.ts");
const past = folioHistory([...writtenDays, { date: "2026-09-08" }], "2026-10-04");
assert.equal(past.count, 3);
assert.deepEqual(Array.from(past.week, day => day?.date || ""), ["", "", "", "2026-10-01", "", "", "2026-10-04"]);
assert.equal(folioHistory(writtenDays, "2026-09-30").count, 0);
const { topicPassage } = await loadWeeklyTestModule("src/topic-passage.ts");
const diary = "上午改图纸。\n\n下班沿河走回家。吹起风来了。\n晚上吃面。";
const walk = { elements: [{ name: "散步" }], summary: "下班沿河走回家。" };
const passage = topicPassage({ diary, events: [walk] }, "散步");
assert.equal(passage.text, "下班沿河走回家。吹起风来了。");
assert.equal(passage.matched, true);
assert.equal(topicPassage({ diary }, "吃面").text, "晚上吃面。");
const unrelated = topicPassage({ diary, events: [{ ...walk, summary: "没写进日记的文字" }] }, "散步");
assert.equal(unrelated.matched, false);
assert.equal(unrelated.text, "上午改图纸。");
assert.equal(topicPassage({ diary: "![[图.png]]" }, "图片").text, "");
const ratings = "今天自评心情 4/5，精力 4/5，压力 2/5。";
assert.equal(journalPreviewText(ratings + "  下班去了江边。![[湖.webp]]"), "下班去了江边。");
assert.equal(journalPreviewText(ratings), ratings);
assert.equal(journalPreviewText("今天心情很好。"), "今天心情很好。");
const note = new TestFile("日记/山行.md");
const picture = name => Object.assign(new TestFile("相册/" + name), { extension: name.split(".").at(-1) });
const cover = picture("桃 花.JPG"), embedded = picture("湖.webp"), vector = picture("坏.svg");
const files = new Map([note, cover, embedded, vector].map(f => [f.path, f]));
const resources = new Map([[cover, "app://vault/photo.jpg"], [embedded, "app://vault/lake.webp"]]);
const entry = { filePath: note.path, date: "2026-10-03", diary: "山里徒步", themes: [], events: [] };
const lookups = [];
let metadata;
const app = {
  vault: {
    getAbstractFileByPath: path => files.get(path),
    getResourcePath: file => resources.get(file)
  },
  metadataCache: {
    getFileCache: file => { assert.equal(file, note); return metadata; },
    getFirstLinkpathDest: (link, from) => {
      lookups.push([link, from]);
      return link === "伪装.png" ? vector : files.get(link) ?? files.get("相册/" + link);
    }
  }
};
function render(row = entry, locked = false) {
  let result = null;
  const parent = {
    closest: () => locked,
    createEl: (tag, {cls,attr}) => {
      assert.equal(tag, "img");
      assert.equal(cls, "mt-journal-thumbnail");
      assert.equal(attr.alt, "");
      assert.equal(attr.referrerpolicy, "no-referrer");
      result = {
        isConnected: true, closest: () => false,
        remove() { this.removed = true; },
        addClass(cls) { this.loaded = cls === "is-loaded"; },
        addEventListener(type, fn, options) {
          assert.equal(options.once, true);
          this[type] = fn;
        }
      };
      return result;
    }
  };
  renderJournalThumbnail(parent, app, row);
  return result;
}
metadata = {frontmatter:{cover:"![[相册/桃 花.JPG|240]]",image:"湖.webp"}, embeds:[{link:"湖.webp"}]};
assert.equal(render(entry, true), null);
assert.equal(lookups.length,0);
const preview = render();
assert.equal(preview.src, resources.get(cover));
assert.deepEqual(lookups,[[cover.path, note.path]]);
preview.load();
assert.equal(preview.loaded, true);
preview.error();
assert.equal(preview.removed, true);
const detached = render();
detached.isConnected = false;
detached.load();
assert.equal(detached.loaded, undefined);
assert.equal(detached.src,resources.get(cover));
metadata.frontmatter = {image:["缺失.jpg","![照片](<相册/桃%20花.JPG>)"]};
assert.equal(render().src, resources.get(cover));
metadata.frontmatter = {cover: "https://bad.test/image.jpg", image: "[[湖.webp]]"};
assert.equal(render().src, resources.get(embedded));
lookups.length = 0;
metadata = {
  frontmatter: {cover:["javascript:bad.png","//bad.test/1.png","data:image/png;base64,1.png","%2F%2Fbad.test/image.jpg"], image: ["![[坏.svg]]", "file:///tmp/photo.jpg"]},
  embeds: ["https://bad.test/image.png","\\\\fileserver\\1.png","磁盘.pdf","旧的.md","坏.svg","伪装.png","湖.webp"].map(link => ({link}))
};
assert.equal(render().src,resources.get(embedded));
assert.deepEqual(lookups.map(([name]) => name), ["伪装.png","湖.webp"]);
resources.set(embedded,"https://bad.test/image.webp");
assert.equal(render(),null);
metadata = {frontmatter:{cover:"桃 花.JPG"}};
files.delete(cover.path);
assert.equal(render(),null);
metadata = null;
// A keyword or a calendar date must no longer fabricate a diary picture.
for (const text of ["晨跑","小提琴排练","爬山露营","工作加班","阅读","喝茶","下厨"]) {
  assert.equal(render({...entry, themes:[text], events:[{title:text}], diary:text}), null);
}
process.stdout.write("Journal previews passed: local photo precedence, privacy, missing/failed attachments and date-only fallback.\n");
