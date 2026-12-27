import { buildLibrary, type HistorySource, type JournalSource } from "./life-map/model";
import { canonicalMemoryRecords, type LongMemory } from "./long-memory";
import type { Highlight } from "./reading-highlights";

export type HighlightSource = JournalSource & {
  journalTitle: string; keptLines?: Highlight[]; pendingLines?: Highlight[];
};
export type HighlightSnapshot = Omit<HistorySource, "entries"> & { entries: HighlightSource[] };
export type HighlightDay = {
  entry: HighlightSource; people: string[]; lines: Highlight[]; pending: Highlight[];
};
export type HighlightFilter = { month: string; person: string; theme: string; text: string };
export const normalized = (value: string) => value.normalize("NFKC").toLowerCase();

// People and themes describe the source diary. Apply the same user-defined
// merges as the yearly review without changing diary text or the shared index.
export function highlightDays(snapshot: HighlightSnapshot, memory?: LongMemory): HighlightDay[] {
  const entries = snapshot.entries.filter(entry => entry.keptLines?.length || entry.pendingLines?.length);
  if (!entries.length) return [];
  const files = new Set(entries.map(e => e.filePath));
  const records = (snapshot.eventRecords ?? []).filter(e => files.has(e.filePath));
  const { subjects, rows } = buildLibrary({ entries, eventRecords: memory ? canonicalMemoryRecords(records, memory) : records });
  return rows.reverse().map(({ source, ids }) => {
    const entry = source as HighlightSource;
    const people = Array.from(ids, id => subjects.get(id)).filter(item => item.kind === "person").map(item => item.name);
    return { entry, people, lines: entry.keptLines ?? [], pending: entry.pendingLines ?? [] };
  });
}

function dateTest(input: string): (iso: string) => boolean {
  const query = input.replace(/\s+/g, "");
  const padded = (n: string) => n.padStart(2, "0");
  const date = /^(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})[号日]?$/.exec(query);
  if (date) {
    const suffix = "-" + padded(date[2]) + "-" + padded(date[3]);
    return iso => date[1] ? iso === date[1] + suffix : iso.endsWith(suffix);
  }
  const month = /^(\d{4})[年./-](\d{1,2})月?$/.exec(query);
  if (month) return iso => iso.startsWith(month[1] + "-" + padded(month[2]) + "-");
  const part = /^(\d{1,2})(月|日|号)$/.exec(query);
  if (part) return iso => (part[2] === "月" ? iso.slice(5, 7) : iso.slice(8)) === padded(part[1]);
  const year = /^(\d{4})年?$/.exec(query);
  if (year) return iso => iso.startsWith(year[1] + "-");
  return iso => !!query && iso.includes(query);
}

export function filteredHighlights(days: HighlightDay[], filter: HighlightFilter) {
  const text = normalized(filter.text).trim();
  const matchesDate = dateTest(text);
  const includes = (line: Highlight) => normalized(line.text).includes(text);
  return days.flatMap(day => {
    if (filter.month && !day.entry.date.startsWith(filter.month) ||
        filter.person && !day.people.includes(filter.person) ||
        filter.theme && !day.entry.themes.includes(filter.theme)) return [];
    const date = !!text && matchesDate(day.entry.date);
    const title = !!text && normalized(day.entry.journalTitle).includes(text);
    const direct = !text || date ? day.lines : day.lines.filter(includes);
    const related = title && !date ? day.lines.filter(line => !includes(line)) : [];
    const pending = !text || title || date ? day.pending : day.pending.filter(includes);
    const lines = title ? day.lines : direct;
    return lines.length || pending.length ? [{ ...day, lines, pending, date, title, direct, related }] : [];
  });
}
