/** Offsets are UTF-16 positions in the reader's textContent (no paragraph breaks).
 * Older notes contain just start and text. Context stays in the local note. */
export type Highlight = { start: number; text: string };
export type SavedHighlight = Highlight & { before?: string; after?: string; pending?: true };
export type HighlightState = { kept: Highlight[]; pending: SavedHighlight[] };

const flank = 16;
const end = (line: Highlight) => line.start + line.text.length;
export const overlaps = (a: Highlight, b: Highlight) => a.start < end(b) && b.start < end(a);
export const sameHighlight = (a: Highlight, b: Highlight) => a?.start === b?.start && a?.text === b?.text;

function context(line: Highlight, text: string): SavedHighlight {
  return {
    start: line.start, text: line.text,
    before: text.slice(Math.max(0, line.start - flank), line.start),
    after: text.slice(end(line), end(line) + flank)
  };
}

// Nearby characters can distinguish two copies of the same sentence after an
// edit. Never pick the first match just because it appears first in the note.
function locate(item: SavedHighlight, text: string) {
  const quote = item.text;
  const before = typeof item.before === "string" ? item.before.slice(-flank) : "";
  const after = typeof item.after === "string" ? item.after.slice(0, flank) : "";
  let best = -1, score = -1, count = 0, tied = false;
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    count++;
    let left = 0, right = 0;
    while (left < before.length && before[before.length - left - 1] === text[at - left - 1]) left++;
    while (right < after.length && after[right] === text[at + quote.length + right]) right++;
    const points = (left + right) * 2 + Number(at === item.start);
    if (points > score) {
      best = at;
      score = points;
      tied = false;
    } else if (points === score) tied = true;
  }
  if (best < 0 || tied) return null;
  if (best !== item.start && score < 6 && (count !== 1 || quote.length < 4)) return null;
  return { start: best, text: quote, score };
}

export function resolveHighlights(value: unknown, text: string): HighlightState {
  const kept: Highlight[] = [], pending: SavedHighlight[] = [];
  if (!Array.isArray(value)) return { kept, pending };
  const candidates: { original: Highlight; match: ReturnType<typeof locate> }[] = [];
  const defer = (line: Highlight) => pending.push({ start: line.start, text: line.text, pending: true });
  for (const item of value) {
    if (!Number.isSafeInteger(item?.start) || item.start < 0 || typeof item.text !== "string" || !item.text.trim()) continue;
    // Once saved as unresolved, keep it until the user picks a new passage.
    const match = item.pending === true ? null : locate(item, text);
    if (match) candidates.push({ original: item, match });
    else defer(item);
  }
  // Reserve the strongest matches first. Competing originals remain available
  // for manual repair instead of producing nested marks or duplicate jumps.
  candidates.sort((a, b) => b.match.score - a.match.score);
  for (const { original, match } of candidates) {
    if (kept.some(line => overlaps(line, match))) defer(original);
    else kept.push({ start: match.start, text: match.text });
  }
  return { kept: kept.sort((a, b) => a.start - b.start), pending };
}

export function readingHighlights(value: unknown, text: string): Highlight[] {
  return resolveHighlights(value, text).kept;
}

/** Only call when writing an explicit change, never when indexing or opening a note. */
export function storedHighlights(value: unknown, text: string): SavedHighlight[] {
  const { kept, pending } = resolveHighlights(value, text);
  return [...kept.map(line => context(line, text)), ...pending];
}

export function selectionChange(state: HighlightState, selection: Highlight) {
  const touched = state.kept.filter(line => overlaps(line, selection));
  const untouched = state.kept.filter(line => !overlaps(line, selection));
  return {
    touched,
    replace: [...untouched, selection, ...state.pending],
    remove: [...untouched, ...state.pending]
  };
}
