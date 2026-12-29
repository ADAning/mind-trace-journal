import assert from "node:assert/strict";
import { indexOriginalJournals, loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const { buildAlbum } = await loadWeeklyTestModule("src/landscape/album.ts");
const local = day => new Date(day + "T00:02:00");
const album = (rows, day = "2026-01-12") => structuredClone(buildAlbum(rows, local(day)));
const note = date => ({ date, filePath: date + ".md" });
const bounds = frames => frames.map(({ start, end, count, total }) => [start, end, count, total]);
const invalid = ["", null, "2023-02-29", "2025-11-31", "2026-1-02", "2026-01-13", "2026-01-12T16:12"].map(note);
assert.deepEqual(album(invalid), {
  current: { start: "2026-01-12", end: "2026-01-12", count: 0, total: 0, seed: 0, lights: [] },
  years: [], seasons: []
});

const rows = [
  "2023-12-01", "2024-02-29", "2024-03-01", "2024-05-31", "2024-06-01", "2024-08-31",
  "2024-09-01", "2024-11-30", "2025-02-28", "2025-12-31", "2026-01-01", "2026-01-12"
].map(note);
const book = album([...invalid, ...rows, ...rows].reverse());
assert.deepEqual(book, album(rows), "A new session, duplicate data source or file order cannot change the painting");
assert.deepEqual(bounds([book.current]), [["2023-12-01", "2026-01-12", 12, 12]]);
assert.deepEqual(bounds(book.years), [
  ["2026-01-01", "2026-01-12", 2, 12],
  ["2025-01-01", "2025-12-31", 2, 10],
  ["2024-01-01", "2024-12-31", 7, 8],
  ["2023-01-01", "2023-12-31", 1, 1]
]);
assert.deepEqual(bounds(book.seasons), [
  ["2025-12-01", "2026-01-12", 3, 12],
  ["2024-12-01", "2025-02-28", 1, 9],
  ["2024-09-01", "2024-11-30", 2, 8],
  ["2024-06-01", "2024-08-31", 2, 6],
  ["2024-03-01", "2024-05-31", 2, 4],
  ["2023-12-01", "2024-02-29", 2, 2]
]);
for (const frame of [...book.years, ...book.seasons]) {
  const past = album(rows.filter(row => row.date <= frame.end), frame.end).current;
  assert.equal(frame.seed, past.seed, frame.start + " must look as it did at the cutoff");
  assert.equal(frame.total, past.total);
}
assert.notEqual(album([rows[0]]).current.seed, album([rows[1]]).current.seed, "Dates personalize equal counts");
assert.equal(album(rows, "2029-11-01").current.seed, book.current.seed, "A break does not change growth");
assert.equal(album(rows, "2029-11-01").years.length, 4, "Do not invent years in a gap");

const line = { start: 4, text: " 旧书店 🌱" };
const date = "2025-12-31";
const kept = Object.freeze([
  line, line, { ...line, start: 14 }, null, { ...line, start: -1 }, { ...line, start: 1.1 },
  { ...line, start: Infinity }, { ...line, text: "  " }, { ...line, text: 1 },
  { ...line, text: "等我重新定位", pending: true }
]);
const indexed = Object.freeze(Object.defineProperty({ date, filePath: "甲.md", sessionIndex: 1 }, "keptLines", { value: kept }));
const entries = Object.freeze([
  indexed, { ...indexed, sessionIndex: 0, keptLines: [line] }, indexed,
  { ...indexed, filePath: "另一本.md", keptLines: [line] },
  { ...indexed, filePath: "", keptLines: [line] }, { ...indexed, sessionIndex: -1, keptLines: [line] },
  { ...note("2026-01-01"), keptLines: [{ start: 0, text: "新一年" }] },
  { ...note("2026-01-12"), pendingLines: [line] },
  { ...note("2026-01-13"), keptLines: [line] }
]);
const withLights = album(entries);
assert.deepEqual(withLights, album([...entries].reverse()));
assert.equal(withLights.current.total, 3);
assert.equal(withLights.current.seed, album(rows.slice(-3)).current.seed);
assert.deepEqual(withLights.current.lights.map(light => light.text), ["新一年", ...Array(4).fill(line.text)]);
assert.deepEqual(withLights.current.lights.at(-1), { date, filePath: "甲.md", sessionIndex: 1, start: 14, text: line.text });
assert.equal(withLights.years[0].lights.length, 1);
assert.equal(withLights.years[1].lights.length, 4);
assert.deepEqual(withLights.seasons[0].lights, withLights.current.lights);

// Real Markdown and history index. Pending highlights stay recoverable in
// the reader but must never become clickable lamps in a painting.
const { files, vault } = await indexOriginalJournals([[date, "在河边散步。"]]);
const { JournalRepository } = await loadWeeklyTestModule("src/storage.ts");
const { JournalHistoryIndex } = await loadWeeklyTestModule("src/saved-journal.ts");
const [file] = files.keys();
const app = { vault, metadataCache: { getFileCache: f => ({ frontmatter: f.frontmatter }) } };
vault.createFolder = async () => {};
vault.process = async (f, update) => { files.set(f, update(files.get(f))); f.stat.mtime++; };
const repo = new JournalRepository(app);
const index = new JournalHistoryIndex({ app, isPrivacyUnlocked: () => true });
const anchor = { start: 1, text: "河边" };
await repo.updateReading(file, files.get(file), { highlights: [anchor, { start: 0, text: "已经改过的句子" }] });
const snapshot = await index.load();
assert.equal(snapshot.entries[0].pendingLines.length, 1);
assert.equal(Object.keys(snapshot.entries[0]).includes("keptLines"), false);
assert.deepEqual(album(snapshot.entries).current.lights, [{ ...anchor, date, filePath: file.path, sessionIndex: 0 }]);
await repo.updateReading(file, files.get(file), { highlights: [] });
index.invalidate(file.path);
assert.deepEqual(album((await index.load()).entries).current.lights, []);
process.stdout.write("Landscape history, seasonal cutoffs, growth seeds and verified highlight lamps passed.\n");
