import { stableReviewId } from "./review-engine";
import type { SeeingSource } from "./seeing-discoveries";

// A sentence in the user's original answer is not an extracted event. It
// never enters the report evidence list or the provider's event selector.
export function answerReference(entry: { date: string; filePath: string; sessionIndex?: number }, answer: string, quote: string): SeeingSource {
  const { date, filePath, sessionIndex = 0 } = entry;
  // When a neighbouring event is paused, readers only see the safe part.
  // The verifier still authenticates it against the complete original answer.
  answer = sourceAnswer(entry, answer);
  const eventId = stableReviewId("answer", JSON.stringify([filePath, date, sessionIndex, quote]));
  return { id: "evidence:" + eventId, eventId, date, filePath, text: quote, verifiedQuote: quote,
    fingerprint: stableReviewId("transcript", JSON.stringify([eventId, answer])) };
}

/** Two sentences can form a single citation, but never join encounters
 * across paragraphs, across separate answers or across removed text. */
export function adjacentQuote(answer: string, first: string, next: string) {
  if (!/[。！？!；;.]$/.test(first) || first.length + next.length > 200) return "";
  const start = answer.indexOf(first), end = answer.indexOf(next, start + first.length);
  if (start < 0 || end < 0 || end + next.length - start > 200 || !/^[ \t\u3000]*$/.test(answer.slice(start + first.length, end))) return "";
  return answer.slice(start, end + next.length);
}

export function isAnswerReference(ref) {
  return String(ref?.eventId || ref?.sourceId || "").startsWith("answer_") && String(ref?.fingerprint ?? "").startsWith("transcript_");
}

export function locateAnswer(doc, ref) {
  const quote = ref.verifiedQuote;
  if (!quote || typeof quote !== "string" || !quote.trim() || doc.date !== ref.date) return null;
  const matches = [];
  for (const [sessionIndex, session] of doc.sessions.entries()) {
    if (session.transcriptError) continue;
    for (const pair of session.transcriptAnswers) {
      if (!pair.answer.includes(quote)) continue;
      const check = answerReference({ filePath: ref.filePath, date: doc.date, sessionIndex }, pair.answer, quote);
      if (check.eventId === (ref.eventId || ref.sourceId) && check.fingerprint === ref.fingerprint) {
        matches.push({ sessionIndex, eventIndex: undefined, quote });
      }
    }
  }
  return matches.length === 1 ? matches[0] : null;
}


// Non-serializable, reader-local provenance for narrowly filtered excerpts.
const answerParents = new WeakMap<object, Map<string, string>>();
export function rememberAnswerParents(entry: object, parents: Map<string, string>) {
  answerParents.set(entry, parents);
}
export function sourceAnswer(entry: object, excerpt: string) {
  return answerParents.get(entry)?.get(excerpt) ?? excerpt;
}
