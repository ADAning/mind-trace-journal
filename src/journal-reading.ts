/** A saved heading belongs to the note. Older notes can suggest a title
 * from their own material without a model request or a migration. */
export function cleanJournalTitle(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().replace(/^#+\s*/, "") : "";
}

export function suggestedJournalTitle(entry: { diary: string; events?: { title: string }[]; themes?: string[] }) {
  const themes = (entry.themes ?? []).filter(Boolean);
  const events = (entry.events ?? []).map(event => cleanJournalTitle(event.title)).filter(t => t && t.length <= 26);
  const score = (title: string) => themes.reduce((value, theme) => value + Number(title.includes(theme)), 0);
  const best = events.sort((a, b) => score(b) - score(a))[0];
  if (best) return best;
  const first = entry.diary.split(/[。！？!?\n]/u)[0].trim();
  if (first.length >= 4 && first.length <= 24 && !/\d\s*\/\s*5/.test(first) && first.length < entry.diary.length - 1) return first;
  return themes.slice(0, 2).join("，") || "这一天";
}

// Only a complete, standalone copy of all three self-ratings is redundant.
// Preserve differing numbers, prose, explicit user answers and score-only entries.
export function readingCopy(session) {
  const scores = ["mood", "energy", "stress"].map(key => session.ratings?.[key]?.selfScore ?? session.ratings?.[key]);
  const pattern = /(^|[。！？!?\n])\s*((?:今天|今日)?(?:自评[：:]?)?\s*心情\s*([1-5])\s*\/\s*5[，,、]\s*精力\s*([1-5])\s*\/\s*5[，,、]\s*压力\s*([1-5])\s*\/\s*5)[。.]?(?=\s*(?:\n|$))/gu;
  return session.diary.replace(pattern, (whole, before, sentence, mood, energy, stress) => {
    if (![mood, energy, stress].every((n, i) => Number(n) === scores[i])) return whole;
    const literal = sentence.slice(sentence.indexOf("心情")).replace(/\s/g, "");
    if (session.transcriptAnswers?.some(item => item.answer.replace(/\s/g, "").includes(literal))) return whole;
    return before;
  }).trim() || session.diary;
}

// Display paragraphs omit blank lines and may omit a redundant rating. Walk
// them in order so a click on repeated text still lands in the right passage.
export function proofOffset(raw: string, paragraphs: string[], paragraph: number, offset: number) {
  let cursor = 0;
  for (let i = 0; i <= paragraph; i++) {
    const start = raw.indexOf(paragraphs[i], cursor);
    if (start < 0) return cursor;
    if (i === paragraph) return start + Math.min(offset, paragraphs[i].length);
    cursor = start + paragraphs[i].length;
  }
  return cursor;
}

/** Additional visual breaks only. Keep offsets for the saved event links,
 * skip quoted speech, and leave short or deliberately spaced paragraphs alone. */
export function readingBreaks(text: string, evidence: { start: number; end: number }[]) {
  const breaks: number[] = [];
  for (const match of text.matchAll(/[^\n]+/gu)) {
    const paragraph = match[0];
    const offset = match.index;
    if (paragraph.length < 150 || /^(?:>|[-*] |\d+\. )/u.test(paragraph)) continue;
    let depth = 0;
    const ends: number[] = [];
    for (let i = 0; i < paragraph.length; i++) {
      const ch = paragraph[i];
      if ("“「『（".includes(ch)) depth++;
      if ("”」』）".includes(ch)) depth = Math.max(0, depth - 1);
      if (depth || !(/[。！？!?]/u.test(ch) || (ch === "." && paragraph[i + 1] === " "))) continue;
      const point = offset + i + 1;
      if (!evidence.some(range => range.start < point && range.end > point)) ends.push(i + 1);
    }
    let from = 0;
    while (paragraph.length - from >= 150) {
      const goal = from + Math.min(108, (paragraph.length - from) / 2);
      const candidates = ends.filter(i => i - from >= 46 && paragraph.length - i >= 45);
      if (!candidates.length) break;
      const cost = (i: number) => Math.abs(i - goal) - (/^(?:后来|不过|可是|但是|其实|想到|回到|到了|早上|中午|下午|傍晚|晚上|第二天)/u.test(paragraph.slice(i)) ? 25 : 0);
      from = candidates.reduce((best, i) => cost(i) < cost(best) ? i : best);
      breaks.push(offset + from);
    }
  }
  return breaks;
}

export { readingHighlights, type Highlight } from "./reading-highlights";
export type ReadingChange = import("./paragraph-edit").ParagraphChange | { title: string } |
  { ratings: import("./metrics").SelfRatings } | {
  highlights: import("./reading-highlights").SavedHighlight[];
  undoLabel?: string;
};

/** Match the paragraph separators removed by renderAnnotatedDiary. */
export function highlightText(session): string {
  return readingCopy(session).replace(/\n{2,}/g, "");
}
