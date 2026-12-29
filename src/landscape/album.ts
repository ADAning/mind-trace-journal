import { localDateString, localDayOrdinal, parseLocalDate } from "../date-utils";
import type { Highlight } from "../reading-highlights";

export type AlbumEntry = {
  date: string;
  filePath: string;
  sessionIndex?: number;
  keptLines?: (Highlight & { pending?: boolean })[];
};

export type AlbumLight = Omit<AlbumEntry, "keptLines"> & Highlight;
export type AlbumFrame = {
  start: string;
  end: string;
  count: number;
  total: number;
  seed: number;
  lights: AlbumLight[];
};

// Keep separate selections of identical words at different offsets or in
// different sessions. File enumeration order must not determine lamp order.
function compareLights(a: AlbumLight, b: AlbumLight) {
  if (a.filePath !== b.filePath) return a.filePath < b.filePath ? -1 : 1;
  return (a.sessionIndex ?? -1) - (b.sessionIndex ?? -1) || a.start - b.start ||
    (a.text === b.text ? 0 : a.text < b.text ? -1 : 1);
}

function collectDays(entries: readonly AlbumEntry[], through: string) {
  const days = new Map<string, AlbumLight[]>();
  for (const entry of entries) {
    const { date, filePath, sessionIndex } = entry;
    if (!parseLocalDate(date) || date > through) continue;
    if (!days.has(date)) days.set(date, []);
    // The local index attaches verified selections as a non-enumerable field.
    // Frontmatter-only rows contribute a day but no selections.
    if (!Array.isArray(entry.keptLines) || typeof filePath !== "string" || !filePath.trim()) continue;
    if (sessionIndex !== undefined && (!Number.isSafeInteger(sessionIndex) || sessionIndex < 0)) continue;
    const lights = days.get(date);
    for (const line of entry.keptLines) {
      if (line?.pending || !Number.isSafeInteger(line?.start) || line.start < 0 ||
          typeof line.text !== "string" || !line.text.trim()) continue;
      lights.push({ date, filePath, sessionIndex, start: line.start, text: line.text });
    }
  }
  return days;
}

/** Derive each painting from the dates recorded by its cutoff. A later entry
 * cannot change the seed or growth stage of an earlier year or season. */
export function buildAlbum(entries: readonly AlbumEntry[], today: Date) {
  const through = localDateString(today);
  const days = collectDays(entries, through);
  const dates = [...days.keys()].sort();
  let seed = 0;
  const timeline = dates.map((date, i) => {
    const day = parseLocalDate(date);
    seed = Math.imul(seed ^ localDayOrdinal(day), 0x01000193) >>> 0;
    return { date, day, seed, total: i + 1 };
  });
  const current: AlbumFrame = {
    start: dates[0] ?? through, end: through, count: dates.length, total: dates.length, seed, lights: []
  };
  const years: AlbumFrame[] = [];
  const seasons: AlbumFrame[] = [];
  // Walking backwards gives each period its closing total on the first visit
  // and puts the most recent day's highlights first without rescanning notes.
  for (const point of timeline.reverse()) {
    const { date, day, seed, total } = point;
    const year = day.getFullYear();
    const period = (frames: AlbumFrame[], month: number, length: number) => {
      let frame = frames.at(-1);
      if (!frame || date < frame.start) {
        const start = localDateString(new Date(year, month, 1));
        const last = new Date(year, month + length, 0);
        const end = last > today ? through : localDateString(last);
        frame = { start, end, count: 0, total, seed, lights: [] };
        frames.push(frame);
      }
      frame.count++;
      return frame;
    };
    const annual = period(years, 0, 12);
    // Month -1 puts both January and February in the preceding December.
    const season = period(seasons, Math.floor((day.getMonth() + 1) / 3) * 3 - 1, 3);
    const lights = days.get(date).sort(compareLights);
    for (let i = 0; i < lights.length; i++) {
      if (i && compareLights(lights[i - 1], lights[i]) === 0) continue;
      current.lights.push(lights[i]);
      annual.lights.push(lights[i]);
      season.lights.push(lights[i]);
    }
  }
  return { current, years, seasons };
}
