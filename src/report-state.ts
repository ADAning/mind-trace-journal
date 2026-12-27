import { localDateString, parseLocalDate } from "./date-utils";

export function knownBy(value: unknown, cutoff: string) {
  if (typeof value !== "string" || !value) return false;
  if (!value.includes("T")) return !!parseLocalDate(value) && value <= cutoff;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && localDateString(date) <= cutoff;
}

/** No field-level history exists: exclude a later-mutated object instead of inventing its old value. */
export function reviewStateAsOf(state: any, cutoff: string) {
  const result = { ...state };
  for (const field of ["threads", "observations", "lightChanges", "reflectionCandidates", "narrativeCallbacks", "narrativeAttributions", "experiments"]) {
    result[field] = (state[field] ?? []).filter(item => knownBy(item.updatedAt, cutoff)
      && (!item.period?.end || item.period.end <= cutoff)
      && (!item.lastSeen || item.lastSeen <= cutoff)
      && (!item.feedback || knownBy(item.feedback.updatedAt, cutoff))
      && !item.dirty && !item.invalidReason);
  }
  result.evidence = (state.evidence ?? []).filter(item => item.date <= cutoff);
  result.comparisons = (state.comparisons ?? []).filter(item => item.currentPeriod?.end <= cutoff && knownBy(item.generatedAt ?? item.updatedAt, cutoff));
  result.rejectedClaims = (state.rejectedClaims ?? []).filter(item => knownBy(item.rejectedAt, cutoff));
  return result;
}

/** Preserve provenance through the legacy state normalizer. */
export function preserveReportProvenance(items: any[], raw: unknown) {
  const originals = new Map((Array.isArray(raw) ? raw : []).map(item => [item?.id, item]));
  return items.map(item => {
    const original: any = originals.get(item.id);
    return { ...item, ...(typeof original?.reportGeneration === "string" ? { reportGeneration: original.reportGeneration } : {}),
      ...(typeof original?.reportPath === "string" ? { reportPath: original.reportPath } : {}) };
  });
}
