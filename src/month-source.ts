import { App, TFile } from "obsidian";
import { parseFrontmatter, readParsedJournal } from "./saved-journal";
import { referenceMatches } from "./week-editor";
import { verifyDiscovery } from "./week-material";
import { priorText } from "./month-review";

async function readEvents(app: App, path: string) {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return null;
  const mtime = file.stat.mtime;
  const journal = await readParsedJournal(app, file, parseFrontmatter(await app.vault.cachedRead(file)));
  if (file.stat.mtime !== mtime || file.path !== path || app.vault.getAbstractFileByPath(path) !== file) return null;
  const records = journal.sessions.flatMap((session, i) => session.events.map((event, j) => ({
    ...event, date: journal.date, time: session.time, id: event.id || path + "#" + i + ":" + j,
    filePath: path, sessionIndex: i, eventIndex: j
  })));
  return { records, mtime };
}

// A selected event may precede the comparison period. Verify it once per file before use.
async function readSelectedHistory(app: App, source: any) {
  const memory = source.sharedMemory;
  const history = [];
  const inComparison = new Set((source.comparisonEvents?.records ?? []).map(r => r.id));
  const blocked = new Set(memory.blockedEvidenceIds ?? []);
  const paths = new Map<string, any[]>();
  for (const ref of memory.reviewEvidence ?? []) {
    if (!ref.eventId || !ref.filePath || !ref.fingerprint || ref.date >= source.period.start || inComparison.has(ref.eventId) || blocked.has(ref.id)) continue;
    if (!paths.has(ref.filePath)) paths.set(ref.filePath, []);
    paths.get(ref.filePath).push(ref);
  }
  const versions = new Map((memory.documentVersions ?? []).map(v => [v.path, v]));
  for (const [path, refs] of paths) {
    const file = await readEvents(app, path).catch(() => null);
    if (!file) continue;
    for (const ref of refs) {
      const matches = file.records.filter(e => e.id === ref.eventId);
      if (matches.length !== 1 || !referenceMatches(ref, matches[0])) continue;
      history.push(matches[0]);
      versions.set(path, { path, mtime: file.mtime });
    }
  }
  memory.documentVersions = [...versions.values()];
  return history;
}

export async function attachMonthHistory(app: App, source: any) {
  source.monthHistory = await readSelectedHistory(app, source);
}

export async function attachWeekHistory(app: App, source: any) {
  source.weekHistory = await readSelectedHistory(app, source);
  const records = new Map([...(source.comparisonEvents?.records ?? []), ...source.weekHistory].map(r => [r.id, r]));
  const memory = source.sharedMemory;
  const stale = new Set<string>();
  memory.reviewEvidence = memory.reviewEvidence.filter(ref => {
    if (!ref.eventId || ref.date >= source.period.start || referenceMatches(ref, records.get(ref.eventId))) return true;
    stale.add("event:" + ref.eventId);
    return false;
  });
  if (!stale.size) return false;
  memory.items = memory.items.filter(item => ![...(item.sources ?? []), ...(item.counterSources ?? [])].some(ref => stale.has(ref.id)));
  return true;
}

/** Historical summaries are presentation only. Never promote a stale or ambiguous source into the mirror. */
export async function verifyMonthSource(app: App, item: any): Promise<boolean> {
  if (!item?.prior) return Array.isArray(item?.evidenceRefs) && verifyDiscovery(app, item);
  const ref = item.prior;
  if (!Array.isArray(ref.currentRefs) || !ref.currentRefs.length || ref.currentRefs.some(r => !item.evidenceDates?.includes(r?.date))) return false;
  if (!await verifyDiscovery(app, { evidenceRefs: [ref, ...ref.currentRefs] })) return false;
  const file = await readEvents(app, ref.filePath).catch(() => null);
  const matches = file?.records.filter(e => e.id === ref.eventId) ?? [];
  return matches.length === 1 && referenceMatches(ref, matches[0]) && priorText(matches[0]) === ref.text;
}
