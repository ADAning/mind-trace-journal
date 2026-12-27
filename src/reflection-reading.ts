import { adjacentQuote, answerReference } from "./answer-reference";
import { readingGroupId, type ReadingRef } from "./reading-feedback";
import { factClause } from "./later-language";
import { replyToAction } from "./reflection-action-language";
import { actionReflections } from "./reflection-actions";
import { concernReflections } from "./reflection-concerns";
import type { Reflection, ReflectionLine } from "./reflection-types";
import type { SeeingSource } from "./seeing-discoveries";

const key = (s: string) => s.normalize("NFKC").replace(/[\s\p{P}]+/gu, "").toLowerCase();

/** A reading may have both a transcript address and an event address. Keep
 * the transcript as the citation and use either address to honor feedback.
 * Only fingerprint a complete answer when a rule selected its sentence. */
export class ReflectionReader {
  private lines: ReflectionLine[] = [];
  private aliases = new Map<string, string[]>();

  private last?: { entry: object; answer: string; line: ReflectionLine };

  collect(entry: Parameters<typeof answerReference>[0], answer: string, text: string, excluded: string[], related: string[]) {
    const citation = (quote: string, aliases: () => string[]) => {
      let ref: SeeingSource;
      return () => {
        if (!ref) {
          ref = answerReference(entry, answer, quote);
          this.aliases.set(ref.eventId, aliases());
        }
        return ref;
      };
    };
    const line: ReflectionLine = { date: entry.date, text, fact: factClause(text), excluded, source: citation(text, () => related) };
    const prev = this.last?.line;
    if (prev && this.last.entry === entry && this.last.answer === answer) {
      const effect = replyToAction(prev.text, text);
      const quote = effect && adjacentQuote(answer, prev.text, text);
      if (effect && quote) {
        const source = citation(quote, () => [...this.ids(prev.source()), ...this.ids(line.source())]);
        prev.reply = { effect, source };
      }
    }
    this.lines.push(line);
    this.last = { entry, answer, line };
  }

  ids(source: SeeingSource) {
    return [source.eventId, ...this.aliases.get(source.eventId) ?? []];
  }

  // Older cards could cite the unique extracted event for a sentence.
  // Recreate only full groups, never subsets. A new date can still surface.
  wasDismissed(sources: SeeingSource[], dismissed?: string[]) {
    if (!dismissed?.length || sources.every(s => !this.aliases.get(s.eventId)?.length)) return false;
    let variants: ReadingRef[][] = [[]];
    for (const source of sources) {
      const ids = this.ids(source);
      const events = ids.filter(id => !id.startsWith("answer_"));
      // Ambiguous matches never got an event address in the older reader.
      const keys = events.length <= 1 ? ids : ids.filter(id => id.startsWith("answer_"));
      variants = variants.flatMap(group => keys.map(eventId => [...group, { eventId, date: source.date }]));
    }
    return variants.some(group => dismissed.includes(readingGroupId(group)));
  }

  read() {
    if (this.lines.length < 2) return [];
    const valid = (item: Reflection) => {
      const { sources: rows } = item;
      return rows.length >= 2 && rows.length <= 4 && item.steps.length === rows.length &&
        rows.every((row, i) => row.verifiedQuote && row.verifiedQuote === row.text && (!i || rows[i - 1].date < row.date)) &&
        new Set(rows.map(row => key(row.text))).size === rows.length;
    };
    return [...actionReflections(this.lines), ...concernReflections(this.lines)].filter(valid)
      .sort((a,b) => b.sources.at(-1).date.localeCompare(a.sources.at(-1).date) ||
        b.sources.length - a.sources.length || a.title.localeCompare(b.title, "zh-CN"));
  }
}
