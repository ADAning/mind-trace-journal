import { TFile } from "obsidian";
import { locateJournalReference } from "./week-material";
import { addLocalDays, localDateString, parseLocalDate } from "./date-utils";
import { isAnswerReference } from "./answer-reference";
import type { SeeingDiscovery, SeeingSource, seeingReading } from "./seeing-discoveries";

type Reading = ReturnType<typeof seeingReading>;

// A transcript can also have an event or a second name on an older reading.
// Compare the actual pair as well as the display id when merging the shelves.
function repeats(a: SeeingDiscovery, b: SeeingDiscovery) {
  if (a.id === b.id) return true;
  // Some older citations ended after the action, before the reply.
  const pairs = b.sources.filter(y => a.sources.some(x => x.eventId === y.eventId ||
    x.filePath === y.filePath && x.date === y.date && x.verifiedQuote && y.verifiedQuote?.startsWith(x.verifiedQuote)));
  return pairs.length >= 2;
}

/** Never show a partial argument after the writer has removed its
 * counterexample. Recheck the original files, including changes during I/O,
 * before displaying a quote on home or in 照见. */
export async function prepareReflections(app, reading: Reading, today: string, current: () => boolean) {
  const pending = [...reading.followups.values()].filter(item => item.anchors?.length || item.sources.some(isAnswerReference));
  const all = reading.reflections;
  if (!all.length && !pending.length) return;
  const readings = [...all.flatMap(c => c.sources), ...pending.flatMap(item => [...item.anchors ?? [], ...item.sources])];
  const key = (source: SeeingSource) => JSON.stringify([source.eventId, source.filePath, source.fingerprint, source.verifiedQuote]);
  const checks = new Map<string, () => boolean>();
  for (const source of readings) {
    if (!current()) return;
    const id = key(source);
    if (checks.has(id)) continue;
    const file = app.vault.getAbstractFileByPath(source.filePath);
    if (!(file instanceof TFile)) continue;
    const version = file.stat.mtime;
    if (await locateJournalReference(app, source)) {
      checks.set(id, () => app.vault.getAbstractFileByPath(source.filePath) === file && file.stat.mtime === version);
    }
  }
  if (!current()) return;
  const valid = (source: SeeingSource) => checks.get(key(source))?.() === true;
  for (const item of pending) {
    if (!item.sources.every(valid) || item.anchors?.some(s => !valid(s))) reading.followups.delete(item.id);
  }
  reading.reflections = all.filter(c => c.sources.every(valid));
  const different = (item: SeeingDiscovery) => !all.some(r => repeats(item, r));
  reading.clues = reading.clues.filter(different);
  reading.understandings = reading.understandings.filter(different);
  reading.comparisons = reading.comparisons.filter(pair => !pair.clue || different(pair.clue));

  // Keep older readings in 照见. The home page should have a recent reason
  // to bring one up and leave room for the other kinds of discoveries.
  const since = localDateString(addLocalDays(parseLocalDate(today), -27));
  const fresh = reading.reflections.find(c => c.dates.at(-1) >= since);
  if (fresh) reading.clues = [fresh, ...reading.clues].slice(0, 3);
}
