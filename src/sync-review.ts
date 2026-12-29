import { markReviewStateDirty, normalizeReviewState, type ReviewState } from "./review-engine";

// A change to a Markdown file invalidates evidence. It doesn't produce a
// new analysis. Split those frequent, small updates from the evidence graph
// without trying to union the internals of two different analyses.
const lists = ["threads", "observations", "lightChanges", "reflectionCandidates"] as const;
type Marks = Pick<ReviewState, "updatedAt" | "revision" | "dirty" | "dirtySince" | "dirtySourcePaths">
  & { flagged: Record<string, string[]> };

export function reviewParts(review: ReviewState) {
  const { revision, updatedAt, dirty, dirtySince, dirtySourcePaths, ...snapshot } = review;
  const flags: Marks = { revision, updatedAt, dirty, dirtySince, dirtySourcePaths, flagged: {} };
  for (const k of lists) {
    flags.flagged[k] = snapshot[k].filter(item => item.dirty).map(item => item.id);
    Object.assign(snapshot, { [k]: snapshot[k].map(item => ({ ...item, dirty: false })) });
  }
  return { snapshot, flags };
}

function strings(value: unknown) {
  return Array.isArray(value) && value.every(x => typeof x === "string" && x.length > 0);
}

export function validReviewFlags(value: any): boolean {
  return !!value && Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    typeof value.dirty === "boolean" && typeof value.dirtySince === "string" &&
    typeof value.updatedAt === "string" && Number.isFinite(Date.parse(value.updatedAt)) &&
    strings(value.dirtySourcePaths) && lists.every(k => strings(value.flagged?.[k]));
}

export function validReviewSnapshot(value: any): boolean {
  return value?.schemaVersion === 2 && [...lists, "evidence", "comparisons", "experiments", "rejectedClaims",
    "narrativeCallbacks", "narrativeAttributions"].every(k => Array.isArray(value[k]));
}

export function joinReviewFlags(versions: Marks[]): Marks {
  if (versions.length === 1) return versions[0];
  // A concurrent edit must survive a refresh on another device.
  const union = (items: string[][]) => [...new Set(items.flat())].sort();
  return {
    revision: Math.max(...versions.map(v => v.revision)),
    updatedAt: versions.map(v => v.updatedAt).sort().at(-1),
    dirty: versions.some(v => v.dirty),
    dirtySince: versions.map(v => v.dirtySince).filter(Boolean).sort()[0] ?? "",
    dirtySourcePaths: union(versions.map(v => v.dirtySourcePaths)),
    flagged: Object.fromEntries(lists.map(k => [k, union(versions.map(v => v.flagged[k]))]))
  };
}

export function reviewFromParts(snapshot: ReturnType<typeof reviewParts>["snapshot"], flags: Marks) {
  const { flagged, ...metadata } = flags;
  const result = { ...snapshot, ...metadata };
  for (const k of lists) {
    const ids = new Set(flagged[k]);
    Object.assign(result, { [k]: result[k].map(item => ids.has(item.id) ? { ...item, dirty: true } : item) });
  }
  // A pending source can have different evidence ids in a newer analysis.
  // Recheck paths as well, while retaining the original revision and dates.
  const marked = result.dirtySourcePaths.length ?
    { ...markReviewStateDirty(result, result.dirtySourcePaths, new Date(flags.updatedAt)), ...metadata } : result;
  return normalizeReviewState(marked, new Date());
}
