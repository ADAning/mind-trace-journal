import { TFile } from "obsidian";
import { answerReference, isAnswerReference, locateAnswer } from "./answer-reference";
import { parseFrontmatter, readParsedJournal } from "./saved-journal";
import { referenceMatches } from "./week-editor";
export { discoveryFingerprint } from "./week-editor";

/** Resolve the original event again, even if journal sessions have been reordered since indexing. */
export async function locateJournalReference(app: any, ref: any) {
  try {
    const file = app.vault.getAbstractFileByPath(ref.filePath);
    if (!(file instanceof TFile)) return null;
    const version = file.stat.mtime;
    const doc = await readParsedJournal(app, file, parseFrontmatter(await app.vault.cachedRead(file)));
    if (doc.date !== ref.date || file.stat.mtime !== version) return null;
    if (isAnswerReference(ref)) {
      const position = locateAnswer(doc, ref);
      return position && { ...position, original: ref };
    }
    const matched = doc.sessions.flatMap((s, i) => s.events.map((e, j) => ({
      ...e, id: e.id || file.path + "#" + i + ":" + j, date: doc.date, time: s.time, filePath: file.path, sessionIndex: i, eventIndex: j
    }))).filter(e => e.id === ref.eventId);
    if (matched.length !== 1 || !referenceMatches(ref, matched[0])) return null;
    const { sessionIndex, eventIndex } = matched[0];
    const session = doc.sessions[sessionIndex];
    if (ref.verifiedQuote) {
      const matches = session.transcriptAnswers?.filter(pair =>
        typeof pair.answer === "string" && pair.answer.includes(ref.verifiedQuote));
      if (session.transcriptError || !matches?.length) return null;
      // A verified quote may have a real event ID. Keep it for validation,
      // but a date next to a quote should still open the writer's words.
      if (matches.length === 1) return {
        sessionIndex, eventIndex, original: answerReference(matched[0], matches[0].answer, ref.verifiedQuote)
      };
    }
    return { sessionIndex, eventIndex };
  } catch { return null; }
}

export async function verifyJournalReferences(app: any, refs: any[]): Promise<boolean> {
  if (!Array.isArray(refs) || !refs.length || refs.length > 32) return false;
  for (const ref of refs) if (!await locateJournalReference(app, ref)) return false;
  return true;
}

export async function verifyDiscovery(app: any, discovery: any): Promise<boolean> {
  if (!discovery?.evidenceRefs) return true; // Legacy reports have no snapshot fingerprints.
  const refs = discovery.evidenceRefs;
  if (!Array.isArray(refs) || new Set(refs.map(r => r?.date)).size < 2) return false;
  return verifyJournalReferences(app, refs);
}
