import { preserveReportProvenance, reviewStateAsOf } from "./report-state";
/**
 * Pure Review domain model and local analysis.
 *
 * This module intentionally knows nothing about Obsidian, Vaults, or the host
 * plugin.  A report source is a small serialisable object assembled by the
 * repository; all dates and ids are validated before they reach this module.
 */

export const REVIEW_STATE_SCHEMA_VERSION = 2;

export type ReviewPeriodType = "weekly" | "monthly";
export type ReviewEntityStatus = "active" | "confirmed" | "rejected" | "expired" | "invalid";
export type ReviewFeedbackValue = "confirmed" | "uncertain" | "rejected";
export type ReviewConfidence = "low" | "medium" | "high";
export type ThreadType = "problem" | "project" | "relationship" | "decision" | "interest" | "concern" | "ongoing_event" | "other";
export type ThreadStatus = "active" | "dormant" | "resolved" | "abandoned" | "unknown";
export type ObservationType = "continuity" | "change" | "recurrence" | "contrast" | "follow_up" | "unresolved";
export type LightChangeType = "state_change" | "frequency_change" | "topic_change" | "behavior_change" | "attention_shift" | "thread_progress" | "attitude_shift" | "routine_change" | "relationship_change" | "other";
export type TopicPulseTrend = "new" | "rising" | "steady" | "cooling" | "returning";
export type ReflectionCandidateType = "behavior_change" | "belief_change" | "priority_change" | "relationship_change" | "long_term_pattern" | "other";

export interface ReviewEvidence {
  fingerprint?: string;
  id: string;
  date: string;
  source: "diary" | "event";
  recordId: string;
  eventId: string | null;
  filePath: string;
  sessionIndex: number;
  eventIndex: number | null;
  excerpt: string;
}

export interface ReviewThread {
  id: string;
  title: string;
  type: ThreadType;
  status: ThreadStatus;
  firstSeen: string;
  lastSeen: string;
  mentionEvidenceIds: string[];
  entityKeys: string[];
  keywords: string[];
  summary: string;
  sourcePeriods: string[];
  dirty: boolean;
  invalidReason: string;
  updatedAt: string;
}

export interface ReviewFeedback {
  value: ReviewFeedbackValue;
  updatedAt: string;
}

export interface ReviewObservation {
  id: string;
  fingerprint: string;
  type: ObservationType;
  statement: string;
  period: { start: string; end: string };
  evidenceIds: string[];
  counterEvidenceIds: string[];
  confidence: ReviewConfidence;
  status: ReviewEntityStatus;
  feedback: ReviewFeedback | null;
  sourcePeriods: string[];
  dirty: boolean;
  invalidReason: string;
  updatedAt: string;
}

export interface LightChange {
  id: string;
  fingerprint: string;
  type: LightChangeType;
  statement: string;
  comparisonCandidateIds: string[];
  period: { start: string; end: string };
  evidenceIds: string[];
  counterEvidenceIds: string[];
  confidence: ReviewConfidence;
  status: ReviewEntityStatus;
  feedback: ReviewFeedback | null;
  sourcePeriods: string[];
  dirty: boolean;
  invalidReason: string;
  updatedAt: string;
}

export interface ComparisonValue {
  current: number | null;
  previous: number | null;
  delta: number | null;
  direction: "up" | "down" | "stable" | "unknown";
}

export interface ComparisonCandidate {
  id: string;
  kind: "metric" | "topic" | "event_type" | "entity" | "thread";
  key: string;
  label: string;
  current: number;
  previous: number;
  delta: number;
  direction: "up" | "down" | "stable";
  evidenceIds: string[];
  counterEvidenceIds: string[];
}

export interface PeriodComparison {
  id: string;
  periodType: ReviewPeriodType;
  currentPeriod: { start: string; end: string };
  previousPeriod: { start: string; end: string };
  coverage: { currentDays: number; previousDays: number };
  metrics: {
    mood: ComparisonValue;
    energy: ComparisonValue;
    stress: ComparisonValue;
    days: ComparisonValue;
    sessions: ComparisonValue;
  };
  candidates: ComparisonCandidate[];
  generatedAt: string;
}

export interface ReflectionCandidate {
  id: string;
  topic: string;
  candidateType: ReflectionCandidateType;
  period: { start: string; end: string };
  supportingObservationIds: string[];
  supportingThreadIds: string[];
  evidenceIds: string[];
  confidence: "medium";
  status: "candidate";
  dirty: boolean;
  invalidReason: string;
  updatedAt: string;
}

export interface RejectedClaimMemory {
  fingerprint: string;
  statement: string;
  rejectedAt: string;
}

export interface NarrativeCallbackMemory {
  id: string;
  threadId: string;
  type: "continuation" | "return" | "outcome";
  text: string;
  previousEvidenceIds: string[];
  currentEvidenceIds: string[];
  feedback: ReviewFeedback | null;
  period: { start: string; end: string };
  updatedAt: string;
}

export interface NarrativeAttributionMemory {
  id: string;
  threadId: string;
  changeText: string;
  judgment: string;
  confidence: ReviewConfidence;
  evidenceIds: string[];
  counterEvidenceIds: string[];
  feedback: ReviewFeedback | null;
  period: { start: string; end: string };
  updatedAt: string;
}

export interface ReviewExperiment {
  id: string;
  period: { start: string; end: string };
  mode: "experiment" | "suggestions" | "question";
  title: string;
  action: string;
  signal: string;
  checkIn: string;
  evidenceIds: string[];
  decision: "pending" | "adopted" | "rejected";
  updatedAt: string;
}

export interface ReviewState {
  schemaVersion: 2;
  revision: number;
  updatedAt: string;
  dirty: boolean;
  dirtySince: string;
  dirtySourcePaths: string[];
  evidence: ReviewEvidence[];
  comparisons: PeriodComparison[];
  threads: ReviewThread[];
  observations: ReviewObservation[];
  lightChanges: LightChange[];
  reflectionCandidates: ReflectionCandidate[];
  rejectedClaims: RejectedClaimMemory[];
  narrativeCallbacks: NarrativeCallbackMemory[];
  narrativeAttributions: NarrativeAttributionMemory[];
  experiments: ReviewExperiment[];
}

export interface ReportSource {
  period: { type: ReviewPeriodType; start: string; end: string; status?: string };
  comparisonPeriod?: { type?: ReviewPeriodType; start: string; end: string; status?: string };
  entries?: Array<Record<string, unknown>>;
  comparisonEntries?: Array<Record<string, unknown>>;
  events?: { records?: Array<Record<string, unknown>> } | Record<string, unknown>;
  comparisonEvents?: { records?: Array<Record<string, unknown>> } | Record<string, unknown>;
  sourceFiles?: Array<Record<string, unknown>>;
  currentSourceFiles?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface ThreadCandidate {
  id: string;
  title: string;
  type: ThreadType;
  status: ThreadStatus;
  mentionEvidenceIds: string[];
  entityKeys: string[];
  keywords: string[];
  summary: string;
  score: number;
  sourcePeriod: string;
  openWeight: number;
}

export interface ReviewAnalysisInput {
  baseRevision: number;
  periodKey: string;
  periodType: ReviewPeriodType;
  period: { start: string; end: string };
  comparison: PeriodComparison;
  evidenceCatalog: ReviewEvidence[];
  threadCandidates: ThreadCandidate[];
  activeThreads: ReviewThread[];
  confirmedClaims: Array<{ fingerprint: string; statement: string }>;
  rejectedClaims: RejectedClaimMemory[];
}

export interface ValidatedThreadUpdate {
  candidateId: string;
  title: string;
  type: ThreadType;
  status: ThreadStatus;
  summary: string;
  mentionEvidenceIds: string[];
}

export interface ValidatedObservation {
  type: ObservationType;
  statement: string;
  evidenceIds: string[];
  counterEvidenceIds: string[];
  confidence: ReviewConfidence;
}

export interface ValidatedLightChange {
  type: LightChangeType;
  statement: string;
  comparisonCandidateIds: string[];
  evidenceIds: string[];
  counterEvidenceIds: string[];
  confidence: ReviewConfidence;
}

export interface ValidatedReflectionCandidate {
  topic: string;
  candidateType: ReflectionCandidateType;
  evidenceIds: string[];
  supportingObservationIds: string[];
  supportingThreadIds: string[];
}

export interface TopicPulseCard {
  id: string;
  threadCandidateId: string;
  title: string;
  type: ThreadType;
  status: ThreadStatus;
  trend: TopicPulseTrend;
  currentMentionDays: number;
  previousMentionDays: number;
  summary: string;
  keyPoints: Array<{ text: string; evidenceIds: string[] }>;
  suggestion: { text: string; evidenceIds: string[] };
  evidenceIds: string[];
}

export interface ValidatedReviewAnalysis {
  threadUpdates: ValidatedThreadUpdate[];
  observations: ValidatedObservation[];
  lightChanges: ValidatedLightChange[];
  compareHighlights: Array<{ text: string; comparisonCandidateIds: string[] }>;
  reflectionCandidates: ValidatedReflectionCandidate[];
  topicPulse: TopicPulseCard | null;
}

const THREAD_TYPES: ThreadType[] = ["problem", "project", "relationship", "decision", "interest", "concern", "ongoing_event", "other"];
const THREAD_STATUSES: ThreadStatus[] = ["active", "dormant", "resolved", "abandoned", "unknown"];
const OBSERVATION_TYPES: ObservationType[] = ["continuity", "change", "recurrence", "contrast", "follow_up", "unresolved"];
const CHANGE_TYPES: LightChangeType[] = ["state_change", "frequency_change", "topic_change", "behavior_change", "attention_shift", "thread_progress", "attitude_shift", "routine_change", "relationship_change", "other"];
const CANDIDATE_TYPES: ReflectionCandidateType[] = ["behavior_change", "belief_change", "priority_change", "relationship_change", "long_term_pattern", "other"];
const ENTITY_STATUSES: ReviewEntityStatus[] = ["active", "confirmed", "rejected", "expired", "invalid"];
const FEEDBACK_VALUES: ReviewFeedbackValue[] = ["confirmed", "uncertain", "rejected"];
const CONFIDENCES: ReviewConfidence[] = ["low", "medium", "high"];
const PERIOD_TYPES: ReviewPeriodType[] = ["weekly", "monthly"];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown, maximum = 0): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return maximum > 0 ? text.slice(0, maximum) : text;
}

function dateValue(value: unknown): string {
  return typeof value === "string" && DATE_PATTERN.test(value) ? value : "";
}

// markReviewStateDirty records the *first* change as an ISO instant. The
// latest edit can be much later. Losing the first timestamp on reload also
// causes loadPluginData to rewrite the entire synced file just for opening it.
function dirtySinceValue(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const date = dateValue(value);
  if (date) return date;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? value : fallback;
}

function periodValue(value: unknown, fallback: { start: string; end: string } = { start: "", end: "" }): { start: string; end: string } {
  if (!isRecord(value)) return { ...fallback };
  const start = dateValue(value.start);
  const end = dateValue(value.end);
  return start.length > 0 && end.length > 0 && start <= end ? { start, end } : { ...fallback };
}

function uniqueStrings(values: unknown, maximum = 0): string[] {
  if (!Array.isArray(values)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const text = stringValue(value, maximum);
    if (text.length === 0 || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
  }
  return result;
}

function hashText(value: string): string {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function stableReviewId(prefix: string, value: string): string {
  return `${prefix}_${hashText(value)}`;
}

function isoNow(now: Date): string {
  return now.toISOString();
}

function normalizeFeedback(value: unknown, now: Date): ReviewFeedback | null {
  if (!isRecord(value) || !FEEDBACK_VALUES.includes(value.value)) return null;
  const updatedAt = typeof value.updatedAt === "string" && value.updatedAt.length > 0 ? value.updatedAt : isoNow(now);
  return { value: value.value, updatedAt };
}

function normalizeEvidence(value: unknown): ReviewEvidence | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id, 240);
  const date = dateValue(value.date);
  const source = value.source === "diary" || value.source === "event" ? value.source : null;
  const recordId = stringValue(value.recordId, 320);
  if (id.length === 0 || date.length === 0 || source === null || recordId.length === 0) return null;
  const eventId = value.eventId === null ? null : stringValue(value.eventId, 240) || null;
  const filePath = stringValue(value.filePath, 500);
  const sessionIndex = Number.isInteger(value.sessionIndex) && value.sessionIndex >= 0 ? value.sessionIndex : 0;
  const eventIndex = value.eventIndex === null || value.eventIndex === void 0 ? null : Number.isInteger(value.eventIndex) && value.eventIndex >= 0 ? value.eventIndex : null;
  const excerpt = stringValue(value.excerpt, 240);
  return { id, date, source, recordId, eventId, filePath, sessionIndex, eventIndex, excerpt };
}

function normalizeComparison(value: unknown, now: Date, evidenceIds: Set<string>): PeriodComparison | null {
  if (!isRecord(value)) return null;
  const periodType = PERIOD_TYPES.includes(value.periodType) ? value.periodType : null;
  const currentPeriod = periodValue(value.currentPeriod);
  const previousPeriod = periodValue(value.previousPeriod);
  if (periodType === null || currentPeriod.start.length === 0 || previousPeriod.start.length === 0) return null;
  const rawMetrics = isRecord(value.metrics) ? value.metrics : {};
  const metric = (key: string): ComparisonValue => {
    const raw = isRecord(rawMetrics[key]) ? rawMetrics[key] : {};
    const current = typeof raw.current === "number" && Number.isFinite(raw.current) ? raw.current : null;
    const previous = typeof raw.previous === "number" && Number.isFinite(raw.previous) ? raw.previous : null;
    const delta = typeof raw.delta === "number" && Number.isFinite(raw.delta) ? raw.delta : current !== null && previous !== null ? current - previous : null;
    const direction = ["up", "down", "stable", "unknown"].includes(raw.direction) ? raw.direction : delta === null ? "unknown" : delta > 0 ? "up" : delta < 0 ? "down" : "stable";
    return { current, previous, delta, direction };
  };
  const candidates: ComparisonCandidate[] = [];
  if (Array.isArray(value.candidates)) {
    for (const raw of value.candidates) {
      if (!isRecord(raw) || !["metric", "topic", "event_type", "entity", "thread"].includes(raw.kind)) continue;
      const current = Number(raw.current);
      const previous = Number(raw.previous);
      const delta = Number(raw.delta);
      const direction = ["up", "down", "stable"].includes(raw.direction) ? raw.direction : delta > 0 ? "up" : delta < 0 ? "down" : "stable";
      if (![current, previous, delta].every(Number.isFinite)) continue;
      const rawEvidenceIds = uniqueStrings(raw.evidenceIds, 240);
      candidates.push({
        id: stringValue(raw.id, 240) || stableReviewId("comparison", `${raw.kind}|${raw.key}`),
        kind: raw.kind,
        key: stringValue(raw.key, 120),
        label: stringValue(raw.label, 120),
        current,
        previous,
        delta,
        direction,
        evidenceIds: rawEvidenceIds.filter((id) => evidenceIds.has(id)),
        counterEvidenceIds: uniqueStrings(raw.counterEvidenceIds, 240).filter((id) => evidenceIds.has(id) && !rawEvidenceIds.includes(id))
      });
    }
  }
  const coverage = isRecord(value.coverage) ? value.coverage : {};
  return {
    id: stringValue(value.id, 240) || stableReviewId("comparison", `${currentPeriod.start}|${previousPeriod.start}`),
    periodType,
    currentPeriod,
    previousPeriod,
    coverage: {
      currentDays: Number.isFinite(Number(coverage.currentDays)) ? Math.max(0, Number(coverage.currentDays)) : 0,
      previousDays: Number.isFinite(Number(coverage.previousDays)) ? Math.max(0, Number(coverage.previousDays)) : 0
    },
    metrics: { mood: metric("mood"), energy: metric("energy"), stress: metric("stress"), days: metric("days"), sessions: metric("sessions") },
    candidates: candidates.slice(0, 20),
    generatedAt: typeof value.generatedAt === "string" && value.generatedAt.length > 0 ? value.generatedAt : isoNow(now)
  };
}

function normalizeThread(value: unknown, evidenceIds: Set<string>, now: Date): ReviewThread | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id, 240);
  const title = stringValue(value.title, 120);
  const type = THREAD_TYPES.includes(value.type) ? value.type : null;
  const status = THREAD_STATUSES.includes(value.status) ? value.status : null;
  const firstSeen = dateValue(value.firstSeen);
  const lastSeen = dateValue(value.lastSeen);
  if (id.length === 0 || title.length === 0 || type === null || status === null || firstSeen.length === 0 || lastSeen.length === 0) return null;
  const mentionEvidenceIds = uniqueStrings(value.mentionEvidenceIds, 240);
  const validMentions = mentionEvidenceIds.filter((item) => evidenceIds.has(item));
  const invalidReason = validMentions.length !== mentionEvidenceIds.length ? "Thread 引用了不存在的 Evidence" : stringValue(value.invalidReason, 240);
  return {
    id,
    title,
    type,
    status,
    firstSeen,
    lastSeen,
    mentionEvidenceIds: validMentions,
    entityKeys: uniqueStrings(value.entityKeys, 160),
    keywords: uniqueStrings(value.keywords, 80),
    summary: stringValue(value.summary, 320),
    sourcePeriods: uniqueStrings(value.sourcePeriods, 40),
    dirty: value.dirty === true || invalidReason.length > 0,
    invalidReason,
    updatedAt: typeof value.updatedAt === "string" && value.updatedAt.length > 0 ? value.updatedAt : isoNow(now)
  };
}

function normalizeEntity(value: unknown, evidenceIds: Set<string>, now: Date, kind: "observation" | "light-change", comparisonCandidateIds: Set<string>): ReviewObservation | LightChange | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id, 240);
  const fingerprint = stringValue(value.fingerprint, 240);
  const type = kind === "observation" ? OBSERVATION_TYPES.includes(value.type) ? value.type : null : CHANGE_TYPES.includes(value.type) ? value.type : null;
  const statement = stringValue(value.statement, 600);
  const period = periodValue(value.period);
  if (id.length === 0 || type === null || statement.length === 0 || period.start.length === 0) return null;
  const evidence = uniqueStrings(value.evidenceIds, 240);
  const counter = uniqueStrings(value.counterEvidenceIds, 240).filter((item) => !evidence.includes(item));
  const validEvidence = evidence.filter((item) => evidenceIds.has(item));
  const validCounter = counter.filter((item) => evidenceIds.has(item));
  const missing = validEvidence.length !== evidence.length || validCounter.length !== counter.length;
  const rawComparisonCandidateIds = uniqueStrings(value.comparisonCandidateIds, 240);
  const validComparisonCandidateIds = rawComparisonCandidateIds.filter((item) => comparisonCandidateIds.has(item));
  const missingComparisonCandidate = kind === "light-change" && (rawComparisonCandidateIds.length === 0 || validComparisonCandidateIds.length !== rawComparisonCandidateIds.length);
  const invalidReason = missing ? "分析引用了不存在的 Evidence" : missingComparisonCandidate ? "Light Change 引用了不存在的 Comparison Candidate" : stringValue(value.invalidReason, 240);
  const status = ENTITY_STATUSES.includes(value.status) ? value.status : "active";
  const common = {
    id,
    fingerprint: fingerprint || stableReviewId(kind === "observation" ? "observation" : "change", `${type}|${statement.normalize("NFKC").toLocaleLowerCase()}`),
    statement,
    period,
    evidenceIds: validEvidence,
    counterEvidenceIds: validCounter,
    confidence: CONFIDENCES.includes(value.confidence) ? value.confidence : "low",
    status: missing || validEvidence.length === 0 || missingComparisonCandidate ? "invalid" : status,
    feedback: normalizeFeedback(value.feedback, now),
    sourcePeriods: uniqueStrings(value.sourcePeriods, 40),
    dirty: value.dirty === true || missing || missingComparisonCandidate,
    invalidReason,
    updatedAt: typeof value.updatedAt === "string" && value.updatedAt.length > 0 ? value.updatedAt : isoNow(now)
  };
  if (kind === "observation") return { ...common, type };
  return {
    ...common,
    type,
    comparisonCandidateIds: validComparisonCandidateIds
  };
}

function normalizeReflectionCandidate(value: unknown, evidenceIds: Set<string>, now: Date): ReflectionCandidate | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id, 240);
  const topic = stringValue(value.topic, 160);
  const candidateType = CANDIDATE_TYPES.includes(value.candidateType) ? value.candidateType : null;
  const period = periodValue(value.period);
  const evidence = uniqueStrings(value.evidenceIds, 240).filter((item) => evidenceIds.has(item));
  if (id.length === 0 || topic.length === 0 || candidateType === null || period.start.length === 0 || evidence.length === 0) return null;
  const missing = evidence.length !== uniqueStrings(value.evidenceIds, 240).length;
  return {
    id,
    topic,
    candidateType,
    period,
    supportingObservationIds: uniqueStrings(value.supportingObservationIds, 240),
    supportingThreadIds: uniqueStrings(value.supportingThreadIds, 240),
    evidenceIds: evidence,
    confidence: "medium",
    status: "candidate",
    dirty: value.dirty === true || missing,
    invalidReason: missing ? "候选引用了不存在的 Evidence" : stringValue(value.invalidReason, 240),
    updatedAt: typeof value.updatedAt === "string" && value.updatedAt.length > 0 ? value.updatedAt : isoNow(now)
  };
}

export function createReviewState(now: Date): ReviewState {
  const timestamp = isoNow(now);
  return {
    schemaVersion: REVIEW_STATE_SCHEMA_VERSION,
    revision: 0,
    updatedAt: timestamp,
    dirty: false,
    dirtySince: "",
    dirtySourcePaths: [],
    evidence: [],
    comparisons: [],
    threads: [],
    observations: [],
    lightChanges: [],
    reflectionCandidates: [],
    rejectedClaims: [],
    narrativeCallbacks: [],
    narrativeAttributions: [],
    experiments: []
  };
}

export function normalizeReviewState(value: unknown, now: Date): ReviewState {
  if (value === null || value === void 0) return createReviewState(now);
  if (!isRecord(value) || Number(value.schemaVersion) !== REVIEW_STATE_SCHEMA_VERSION) throw new Error("Review State 格式无效");
  const rawEvidence = Array.isArray(value.evidence) ? value.evidence : [];
  const evidence: ReviewEvidence[] = [];
  const evidenceById = new Map<string, ReviewEvidence>();
  for (const raw of rawEvidence) {
    const item = normalizeEvidence(raw);
    if (item === null) continue;
    const previous = evidenceById.get(item.id);
    if (previous !== void 0 && JSON.stringify(previous) !== JSON.stringify(item)) throw new Error("Review State 的 Evidence ID 内容冲突");
    if (previous === void 0) {
      evidenceById.set(item.id, item);
      evidence.push(item);
    }
  }
  const evidenceIds = new Set(evidence.map((item) => item.id));
  const comparisons = (Array.isArray(value.comparisons) ? value.comparisons : []).map((item) => normalizeComparison(item, now, evidenceIds)).filter((item): item is PeriodComparison => item !== null).slice(0, 18);
  const comparisonCandidateIds = new Set(comparisons.flatMap((item) => item.candidates.map((candidate) => candidate.id)));
  const threads = (Array.isArray(value.threads) ? value.threads : [])
    .map(item => normalizeThread(item, evidenceIds, now))
    .filter((item): item is ReviewThread => item !== null)
    .map((thread): ReviewThread => {
      // Loading an already quarantined thread is not an edit. Changing its
      // timestamp would force a write to the vault on every plugin reload.
      if (thread.dirty && thread.invalidReason === OVERBROAD_THREAD_REASON) return thread;
      if (!reviewThreadNeedsRebuild(thread)) return thread;
      return { ...thread, dirty: true, invalidReason: OVERBROAD_THREAD_REASON, updatedAt: isoNow(now) };
    });
  const observations = (Array.isArray(value.observations) ? value.observations : []).map((item) => normalizeEntity(item, evidenceIds, now, "observation", new Set())).filter((item): item is ReviewObservation => item !== null);
  const lightChanges = (Array.isArray(value.lightChanges) ? value.lightChanges : []).map((item) => normalizeEntity(item, evidenceIds, now, "light-change", comparisonCandidateIds)).filter((item): item is LightChange => item !== null);
  const reflectionCandidates = (Array.isArray(value.reflectionCandidates) ? value.reflectionCandidates : []).map((item) => normalizeReflectionCandidate(item, evidenceIds, now)).filter((item): item is ReflectionCandidate => item !== null);
  const rejectedClaims: RejectedClaimMemory[] = [];
  for (const item of Array.isArray(value.rejectedClaims) ? value.rejectedClaims : []) {
    if (!isRecord(item)) continue;
    const fingerprint = stringValue(item.fingerprint, 240);
    const statement = stringValue(item.statement, 600);
    if (fingerprint.length === 0 || statement.length === 0) continue;
    rejectedClaims.push({ fingerprint, statement, rejectedAt: typeof item.rejectedAt === "string" && item.rejectedAt.length > 0 ? item.rejectedAt : isoNow(now) });
  }
  const narrativeCallbacks: NarrativeCallbackMemory[] = [];
  for (const item of Array.isArray(value.narrativeCallbacks) ? value.narrativeCallbacks : []) {
    if (!isRecord(item)) continue;
    const id = stringValue(item.id, 240);
    const threadId = stringValue(item.threadId, 240);
    const type = ["continuation", "return", "outcome"].includes(item.type) ? item.type : null;
    const text = stringValue(item.text, 600);
    const period = periodValue(item.period);
    if (id.length === 0 || type === null || text.length === 0 || period.start.length === 0) continue;
    narrativeCallbacks.push({ id, threadId, type, text, previousEvidenceIds: uniqueStrings(item.previousEvidenceIds, 240).filter((id2) => evidenceIds.has(id2)), currentEvidenceIds: uniqueStrings(item.currentEvidenceIds, 240).filter((id2) => evidenceIds.has(id2)), feedback: normalizeFeedback(item.feedback, now), period, updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : isoNow(now) });
  }
  const narrativeAttributions: NarrativeAttributionMemory[] = [];
  for (const item of Array.isArray(value.narrativeAttributions) ? value.narrativeAttributions : []) {
    if (!isRecord(item)) continue;
    const id = stringValue(item.id, 240);
    const threadId = stringValue(item.threadId, 240);
    const changeText = stringValue(item.changeText, 600);
    const judgment = stringValue(item.judgment, 600);
    const confidence = ["low", "medium", "high"].includes(item.confidence) ? item.confidence as ReviewConfidence : "low";
    const period = periodValue(item.period);
    if (id.length === 0 || threadId.length === 0 || judgment.length === 0 || period.start.length === 0) continue;
    narrativeAttributions.push({
      id, threadId, changeText, judgment, confidence,
      evidenceIds: uniqueStrings(item.evidenceIds, 240).filter((id2) => evidenceIds.has(id2)),
      counterEvidenceIds: uniqueStrings(item.counterEvidenceIds, 240).filter((id2) => evidenceIds.has(id2)),
      feedback: normalizeFeedback(item.feedback, now), period,
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : isoNow(now)
    });
  }
  const experiments: ReviewExperiment[] = [];
  for (const item of Array.isArray(value.experiments) ? value.experiments : []) {
    if (!isRecord(item)) continue;
    const id = stringValue(item.id, 240);
    const period = periodValue(item.period);
    const mode = ["experiment", "suggestions", "question"].includes(item.mode) ? item.mode : null;
    if (id.length === 0 || period.start.length === 0 || mode === null) continue;
    experiments.push({ id, period, mode, title: stringValue(item.title, 160), action: stringValue(item.action, 600), signal: stringValue(item.signal, 320), checkIn: stringValue(item.checkIn, 120), evidenceIds: uniqueStrings(item.evidenceIds, 240).filter((id2) => evidenceIds.has(id2)), decision: ["pending", "adopted", "rejected"].includes(item.decision) ? item.decision : "pending", updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : isoNow(now) });
  }
  const updatedAt = typeof value.updatedAt === "string" && value.updatedAt.length > 0 ? value.updatedAt : isoNow(now);
  const dirtySourcePaths = uniqueStrings(value.dirtySourcePaths, 500);
  const dirty = value.dirty === true || dirtySourcePaths.length > 0;
  const referencedIds = new Set([...threads.flatMap((item) => item.mentionEvidenceIds), ...observations.flatMap((item) => [...item.evidenceIds, ...item.counterEvidenceIds]), ...lightChanges.flatMap((item) => [...item.evidenceIds, ...item.counterEvidenceIds]), ...reflectionCandidates.flatMap((item) => item.evidenceIds), ...narrativeCallbacks.flatMap((item) => [...item.previousEvidenceIds, ...item.currentEvidenceIds]), ...narrativeAttributions.flatMap((item) => [...item.evidenceIds, ...item.counterEvidenceIds]), ...experiments.flatMap((item) => item.evidenceIds)]);
  const cutoff = new Date(now.getTime());
  cutoff.setFullYear(cutoff.getFullYear() - 1);
  const cutoffDate = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;
  const retainedEvidence = evidence.filter((item) => referencedIds.has(item.id) || item.date >= cutoffDate).sort(evidenceSort).slice(-2400);
  return {
    schemaVersion: REVIEW_STATE_SCHEMA_VERSION,
    revision: Number.isInteger(value.revision) && value.revision >= 0 ? value.revision : 0,
    updatedAt,
    dirty,
    dirtySince: dirty ? dirtySinceValue(value.dirtySince, updatedAt) : "",
    dirtySourcePaths,
    evidence: retainedEvidence,
    comparisons,
    threads,
    observations: preserveReportProvenance(observations, value.observations),
    lightChanges: preserveReportProvenance(lightChanges, value.lightChanges),
    reflectionCandidates,
    rejectedClaims: rejectedClaims.sort((left, right) => left.rejectedAt.localeCompare(right.rejectedAt)).slice(-100),
    narrativeCallbacks: preserveReportProvenance(narrativeCallbacks.slice(-200), value.narrativeCallbacks),
    narrativeAttributions: preserveReportProvenance(narrativeAttributions.slice(-200), value.narrativeAttributions),
    experiments: experiments.slice(-100)
  };
}

function evidenceSort(left: ReviewEvidence, right: ReviewEvidence): number {
  return left.date.localeCompare(right.date) || left.filePath.localeCompare(right.filePath) || left.sessionIndex - right.sessionIndex || (left.eventIndex ?? -1) - (right.eventIndex ?? -1) || left.id.localeCompare(right.id);
}

function eventRecords(source: ReportSource, comparison = false): Array<Record<string, any>> {
  const raw = comparison ? source.comparisonEvents : source.events;
  if (!isRecord(raw)) return [];
  return Array.isArray(raw.records) ? raw.records.filter(isRecord) : [];
}

function entryRecords(source: ReportSource, comparison = false): Array<Record<string, any>> {
  const raw = comparison ? source.comparisonEntries : source.entries;
  return Array.isArray(raw) ? raw.filter(isRecord) : [];
}

function evidenceIdForEvent(record: Record<string, any>): string {
  const eventId = stringValue(record.id, 240);
  if (eventId.length > 0 && !eventId.includes("#")) return `evidence:event:${eventId}`;
  const key = `${stringValue(record.filePath, 500)}|${Number.isInteger(record.sessionIndex) ? record.sessionIndex : 0}|${Number.isInteger(record.eventIndex) ? record.eventIndex : 0}`;
  return `evidence:event:${hashText(key)}`;
}

function recordFilePath(entry: Record<string, any>): string {
  return stringValue(entry.filePath, 500);
}

function recordIdForEntry(entry: Record<string, any>): string {
  const path = recordFilePath(entry);
  const date = dateValue(entry.date);
  return `${path}#${date}`;
}

function eventExcerpt(record: Record<string, any>): string {
  const trace = Array.isArray(record.traces) ? record.traces.find((item: any) => stringValue(item?.evidence, 240).length > 0) : null;
  const source = [stringValue(record.title, 120), stringValue(record.summary, 180), stringValue(trace?.evidence, 120)].filter(Boolean).join("：");
  return source.slice(0, 240);
}

export function buildReviewEvidence(source: ReportSource): ReviewEvidence[] {
  const values: ReviewEvidence[] = [];
  const seen = new Map<string, string>();
  const add = (item: ReviewEvidence) => {
    const previous = seen.get(item.id);
    if (previous !== void 0 && previous !== JSON.stringify(item)) throw new Error("Review Evidence ID 内容冲突，已停止本次分析");
    if (previous === void 0) {
      seen.set(item.id, JSON.stringify(item));
      values.push(item);
    }
  };
  for (const entry of [...entryRecords(source), ...entryRecords(source, true)]) {
    const date = dateValue(entry.date);
    if (date.length === 0) continue;
    const filePath = recordFilePath(entry);
    add({ id: `evidence:record:${filePath}:${date}`, date, source: "diary", recordId: recordIdForEntry(entry), eventId: null, filePath, sessionIndex: Number.isInteger(entry.sessionIndex) ? entry.sessionIndex : 0, eventIndex: null, excerpt: `心情 ${entry.mood ?? "—"}/5，精力 ${entry.energy ?? "—"}/5，压力 ${entry.stress ?? "—"}/5；主题 ${(Array.isArray(entry.themes) ? entry.themes : []).map((item: any) => stringValue(item, 40)).filter(Boolean).join("、")}`.slice(0, 240) });
  }
  for (const record of [...eventRecords(source), ...eventRecords(source, true)]) {
    const date = dateValue(record.date);
    if (date.length === 0) continue;
    add({ id: evidenceIdForEvent(record), date, source: "event", recordId: `${recordFilePath(record)}#${date}`, eventId: stringValue(record.id, 240) || null, filePath: recordFilePath(record), sessionIndex: Number.isInteger(record.sessionIndex) ? record.sessionIndex : 0, eventIndex: Number.isInteger(record.eventIndex) ? record.eventIndex : null, excerpt: eventExcerpt(record) });
  }
  return values.sort(evidenceSort);
}

function normalizedText(value: unknown): string {
  return stringValue(value).normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

const STOP_WORDS = new Set(["这个", "那个", "事情", "问题", "进行", "开始", "继续", "感觉", "今天", "最近", "然后", "还有", "一下", "自己", "目前", "因为", "所以", "已经", "以及", "但是"]);

function keywords(value: unknown): string[] {
  const text = normalizedText(value);
  if (text.length === 0) return [];
  const ascii = text.match(/[a-z0-9][a-z0-9_-]{1,}/g) ?? [];
  const chinese = text.match(/[\u3400-\u9fff]{2,}/g) ?? [];
  const values = [...ascii, ...chinese.flatMap((item) => item.length > 8 ? item.match(/[\u3400-\u9fff]{2,4}/g) ?? [item] : [item])];
  return [...new Set(values.filter((item) => item.length >= 2 && !STOP_WORDS.has(item)))].slice(0, 30);
}

function entityKeys(record: Record<string, any>): string[] {
  const values: string[] = [];
  for (const argument of Array.isArray(record.arguments) ? record.arguments : []) {
    const entity = isRecord(argument?.entity) ? argument.entity : {};
    const kind = stringValue(entity.kind, 40) || stringValue(entity.type, 40) || "topic";
    const name = normalizedText(entity.name);
    if (name.length > 0) values.push(`${kind}:${name}`);
  }
  for (const element of Array.isArray(record.elements) ? record.elements : []) {
    const kind = stringValue(element?.kind, 40) || "topic";
    const name = normalizedText(element?.name);
    if (name.length > 0) values.push(`${kind}:${name}`);
  }
  return [...new Set(values)];
}

const LOW_INFORMATION_ENTITY_NAMES = new Set(["我", "我们", "自己", "本人", "用户", "user"]);
const OVERBROAD_THREAD_REASON = "Thread 聚类范围过宽，已隔离并等待从原始事件重建";

function discriminativeEntityKeys(values: string[]): string[] {
  return values.filter((key) => {
    const separator = key.indexOf(":");
    const name = separator === -1 ? key : key.slice(separator + 1);
    return name.length > 0 && !LOW_INFORMATION_ENTITY_NAMES.has(name);
  });
}

function reviewThreadNeedsRebuild(thread: ReviewThread): boolean {
  if (thread.type !== "other" || !thread.entityKeys.some((key) => !discriminativeEntityKeys([key]).length)) return false;
  const informative = discriminativeEntityKeys(thread.entityKeys);
  const kinds = new Set(informative.map((key) => key.slice(0, Math.max(0, key.indexOf(":")))));
  const periods = Math.max(1, new Set(thread.sourcePeriods.filter(Boolean)).size);
  return thread.mentionEvidenceIds.length >= 24 && informative.length >= 24 && kinds.size >= 6 && thread.mentionEvidenceIds.length / periods >= 20;
}

function sourcePeriodKey(source: ReportSource, comparison = false): string {
  const period = comparison ? source.comparisonPeriod : source.period;
  return period?.start && period?.end ? `${period.start}--${period.end}` : "";
}

function eventCandidate(record: Record<string, any>, evidence: ReviewEvidence[], sourcePeriod: string): ThreadCandidate {
  const evidenceId = evidence.find((item) => item.source === "event" && item.eventId === (stringValue(record.id, 240) || null) && item.date === record.date)?.id ?? evidenceIdForEvent(record);
  const type = stringValue(record.type, 40);
  const status = stringValue(record.status, 40);
  const openWeight = ["ongoing", "planned", "blocked", "uncertain"].includes(status) || ["intention", "open_loop"].includes(type) ? 1 : 0;
  const candidateType: ThreadType = type === "project" ? "project" : type === "relationship" || type === "interaction" ? "relationship" : type === "decision" ? "decision" : type === "problem" || type === "obstacle" ? "problem" : type === "interest" ? "interest" : type === "open_loop" || type === "intention" ? "concern" : "other";
  const title = stringValue(record.title, 120) || "未命名持续事项";
  return {
    id: stableReviewId("thread-candidate", `${candidateType}|${entityKeys(record).sort().join(",")}|${normalizedText(title)}|${keywords(title).join(",")}`),
    title,
    type: candidateType,
    status: status === "resolved" ? "resolved" : status === "abandoned" ? "abandoned" : openWeight > 0 ? "active" : "unknown",
    mentionEvidenceIds: [evidenceId],
    entityKeys: entityKeys(record),
    keywords: keywords(`${record.title} ${record.summary}`),
    summary: stringValue(record.summary, 320),
    score: 0,
    sourcePeriod,
    openWeight
  };
}

function jaccard(left: string[], right: string[]): number {
  const a = new Set(left);
  const b = new Set(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) if (b.has(item)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

function candidateScore(left: ThreadCandidate, right: ThreadCandidate, evidenceById: Map<string, ReviewEvidence>): number {
  if (left.mentionEvidenceIds.some((id) => right.mentionEvidenceIds.includes(id))) return 100;
  let score = 0;
  const rightEntities = new Set(discriminativeEntityKeys(right.entityKeys));
  for (const key of discriminativeEntityKeys(left.entityKeys)) {
    if (rightEntities.has(key)) score += /^(?:place|organization):/.test(key) ? 1 : 5;
  }
  if (jaccard(keywords(left.title), keywords(right.title)) >= 0.5) score += 3;
  if (jaccard(keywords(left.summary), keywords(right.summary)) >= 0.4) score += 2;
  const leftDate = evidenceById.get(left.mentionEvidenceIds[0] ?? "")?.date;
  const rightDate = evidenceById.get(right.mentionEvidenceIds[0] ?? "")?.date;
  if (left.type === right.type && leftDate !== void 0 && rightDate !== void 0 && Math.abs(dayDistance(leftDate, rightDate)) <= 21) score += 1;
  return score;
}

export function buildThreadCandidates(source: ReportSource, state: ReviewState, evidence: ReviewEvidence[]): ThreadCandidate[] {
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  const eventCandidates = [true, false].flatMap(previous => eventRecords(source, previous)
    .map(record => eventCandidate(record, evidence, sourcePeriodKey(source, previous))))
    .filter(candidate => candidate.mentionEvidenceIds.some(id => evidenceById.has(id)));
  const grouped: ThreadCandidate[] = [];
  const modelOnly: ThreadCandidate[] = [];
  const active = state.threads.filter((thread) => thread.status !== "resolved" && thread.status !== "abandoned" && !thread.dirty && thread.invalidReason.length === 0 && thread.mentionEvidenceIds.length > 0 && !reviewThreadNeedsRebuild(thread)).map((thread) => ({
    id: thread.id,
    title: thread.title,
    type: thread.type,
    status: thread.status,
    mentionEvidenceIds: thread.mentionEvidenceIds,
    entityKeys: thread.entityKeys,
    keywords: thread.keywords,
    summary: thread.summary,
    score: 0,
    sourcePeriod: thread.sourcePeriods[thread.sourcePeriods.length - 1] ?? "",
    openWeight: thread.status === "active" ? 1 : 0
  }));
  for (const candidate of eventCandidates) {
    const activeBest = active.map((item) => ({ item, score: candidateScore(candidate, item, evidenceById) })).sort((left, right) => right.score - left.score)[0];
    if (activeBest !== void 0 && activeBest.score >= 5) {
      const existing = grouped.find((item) => item.id === activeBest.item.id);
      if (existing !== void 0) {
        existing.mentionEvidenceIds = [...new Set([...existing.mentionEvidenceIds, ...candidate.mentionEvidenceIds])];
        existing.entityKeys = [...new Set([...existing.entityKeys, ...candidate.entityKeys])];
        existing.keywords = [...new Set([...existing.keywords, ...candidate.keywords])];
        existing.summary = candidate.summary || existing.summary;
        existing.score = Math.max(existing.score, activeBest.score);
      } else {
        grouped.push({ ...candidate, id: activeBest.item.id, score: activeBest.score, mentionEvidenceIds: [...new Set([...activeBest.item.mentionEvidenceIds, ...candidate.mentionEvidenceIds])], entityKeys: [...new Set([...activeBest.item.entityKeys, ...candidate.entityKeys])], keywords: [...new Set([...activeBest.item.keywords, ...candidate.keywords])] });
      }
      continue;
    }
    const groupedBest = grouped.map((item) => ({ item, score: candidateScore(candidate, item, evidenceById) })).sort((left, right) => right.score - left.score)[0];
    if (groupedBest !== void 0 && groupedBest.score >= 5) {
      groupedBest.item.mentionEvidenceIds = [...new Set([...groupedBest.item.mentionEvidenceIds, ...candidate.mentionEvidenceIds])];
      groupedBest.item.entityKeys = [...new Set([...groupedBest.item.entityKeys, ...candidate.entityKeys])];
      groupedBest.item.keywords = [...new Set([...groupedBest.item.keywords, ...candidate.keywords])];
      groupedBest.item.score = Math.max(groupedBest.item.score, groupedBest.score);
      continue;
    }
    const modelBest = activeBest?.score >= 3 ? activeBest : groupedBest;
    if (modelBest !== void 0 && modelBest.score >= 3) {
      if (candidate.openWeight > 0 || eventCandidates.filter((item) => item.id === candidate.id).length >= 2) {
        grouped.push({ ...candidate, score: modelBest.score });
      } else {
        modelOnly.push({ ...candidate, score: modelBest.score });
      }
      continue;
    }
    const duplicate = grouped.find((item) => item.id === candidate.id);
    if (duplicate !== void 0) {
      duplicate.mentionEvidenceIds = [...new Set([...duplicate.mentionEvidenceIds, ...candidate.mentionEvidenceIds])];
      duplicate.score = Math.max(duplicate.score, candidate.score);
      continue;
    }
    if (candidate.openWeight > 0 || eventCandidates.filter((item) => item.id === candidate.id).length >= 2) grouped.push(candidate);
  }
  const distinctModelCandidates = modelOnly.filter((candidate, index, values) => values.findIndex((item) => item.id === candidate.id) === index);
  const comparisonStart = source.comparisonPeriod?.start ?? source.period.start;
  const fadingCandidates = active.filter((candidate) => !grouped.some((item) => item.id === candidate.id) && !distinctModelCandidates.some((item) => item.id === candidate.id)).filter((candidate) => {
    const dates = candidate.mentionEvidenceIds.map((id) => evidenceById.get(id)?.date).filter((date): date is string => typeof date === "string" && date >= comparisonStart && date < source.period.start);
    return new Set(dates).size >= 2;
  }).map((candidate) => ({ ...candidate, score: Math.max(candidate.score, 5) }));
  const selected = [...grouped, ...distinctModelCandidates, ...fadingCandidates];
  const selectedIds = new Set(selected.map((candidate) => candidate.id));
  const selectedEvidenceIds = new Set(selected.flatMap((candidate) => candidate.mentionEvidenceIds));
  const currentStandalone = eventCandidates.filter((candidate) => candidate.mentionEvidenceIds.some((id) => {
    const date = evidenceById.get(id)?.date;
    return date !== void 0 && date >= source.period.start && date <= source.period.end;
  })).filter((candidate, index, values) => !selectedIds.has(candidate.id) && !candidate.mentionEvidenceIds.every((id) => selectedEvidenceIds.has(id)) && values.findIndex((item) => item.id === candidate.id) === index);
  return [...selected, ...currentStandalone].slice(0, 80);
}

function dayDistance(left: string, right: string): number {
  const a = localDate(left);
  const b = localDate(right);
  return a === null || b === null ? Number.MAX_SAFE_INTEGER : Math.round((a.getTime() - b.getTime()) / 864e5);
}

function localDate(value: string): Date | null {
  if (!DATE_PATTERN.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` === value ? date : null;
}

function entryStats(entries: Array<Record<string, any>>, fallbackStats: Record<string, any> | null): { days: number; sessions: number; mood: number | null; energy: number | null; stress: number | null } {
  const dates = new Set(entries.map((item) => dateValue(item.date)).filter(Boolean));
  const values = (key: string) => entries.map(item => item[key]).filter(Number.isFinite);
  const sessionValues = values("sessions");
  const average = (key: string) => {
    const list = values(key);
    return list.length > 0 ? list.reduce((sum, value) => sum + value, 0) / list.length : null;
  };
  if (fallbackStats !== null && entries.length === 0) return { days: Number(fallbackStats.days) || 0, sessions: Number(fallbackStats.sessions) || 0, mood: typeof fallbackStats.mood === "number" ? fallbackStats.mood : null, energy: typeof fallbackStats.energy === "number" ? fallbackStats.energy : null, stress: typeof fallbackStats.stress === "number" ? fallbackStats.stress : null };
  return { days: dates.size, sessions: sessionValues.length > 0 ? sessionValues.reduce((sum, value) => sum + value, 0) : entries.length, mood: average("mood"), energy: average("energy"), stress: average("stress") };
}

function direction(delta: number | null, threshold: number): "up" | "down" | "stable" | "unknown" {
  if (delta === null || !Number.isFinite(delta)) return "unknown";
  if (Math.abs(delta) < threshold) return "stable";
  return delta > 0 ? "up" : "down";
}

function comparisonMetric(current: number | null, previous: number | null, threshold: number, coverage: { currentDays: number; previousDays: number }): ComparisonValue {
  if (coverage.currentDays === 0 || coverage.previousDays === 0 || current === null || previous === null) return { current, previous, delta: current !== null && previous !== null ? current - previous : null, direction: "unknown" };
  const delta = current - previous;
  return { current, previous, delta, direction: direction(delta, threshold) };
}

function frequencyByDate(records: Array<Record<string, any>>, evidence: ReviewEvidence[], field: "topic" | "event_type" | "entity"): Map<string, { count: number; evidenceIds: string[] }> {
  const result = new Map<string, { dates: Set<string>; evidenceIds: Set<string> }>();
  const events = new Map(evidence.filter(e => e.source === "event").map(e => [e.id, e.id]));
  const diaries = new Map(evidence.filter(e => e.source === "diary").map(e => [e.recordId, e.id]));
  const order = new Map(evidence.map((e, i) => [e.id, i]));
  for (const record of records) {
    const date = dateValue(record.date);
    if (date.length === 0) continue;
    const event = events.get(evidenceIdForEvent(record));
    const diary = !Number.isInteger(record.eventIndex) && diaries.get(recordIdForEntry(record));
    const values = field === "event_type" ? [stringValue(record.type, 40)] : field === "topic" ? [...(Array.isArray(record.themes) ? record.themes : []), ...keywords(record.title)] : entityKeys(record);
    for (const raw of values) {
      const key = normalizedText(raw);
      if (key.length === 0) continue;
      const current = result.get(key) ?? { dates: new Set<string>(), evidenceIds: new Set<string>() };
      current.dates.add(date);
      if (event) current.evidenceIds.add(event);
      if (diary) current.evidenceIds.add(diary);
      result.set(key, current);
    }
  }
  return new Map([...result.entries()].map(([key, value]) => [key, { count: value.dates.size, evidenceIds: [...value.evidenceIds].sort((a, b) => order.get(a) - order.get(b)) }]));
}

export function compareReviewPeriods(source: ReportSource, evidence: ReviewEvidence[], now: Date, threadCandidates: ThreadCandidate[] = []): PeriodComparison {
  const period = source.period;
  const previousPeriod = source.comparisonPeriod ?? { type: period.type, start: "", end: "" };
  const currentEntries = entryRecords(source);
  const previousEntries = entryRecords(source, true);
  const currentStats = entryStats(currentEntries, isRecord(source.stats) ? source.stats : null);
  const previousStats = entryStats(previousEntries, isRecord(source.previousStats) ? source.previousStats : null);
  const coverage = { currentDays: currentStats.days, previousDays: previousStats.days };
  const metrics = {
    mood: comparisonMetric(currentStats.mood, previousStats.mood, 0.4, coverage),
    energy: comparisonMetric(currentStats.energy, previousStats.energy, 0.4, coverage),
    stress: comparisonMetric(currentStats.stress, previousStats.stress, 0.4, coverage),
    days: comparisonMetric(currentStats.days, previousStats.days, 1, coverage),
    sessions: comparisonMetric(currentStats.sessions, previousStats.sessions, 1, coverage)
  };
  const candidates: ComparisonCandidate[] = [];
  const addMetric = (key: keyof typeof metrics, label: string) => {
    const value = metrics[key];
    if (value.current === null || value.previous === null || value.delta === null || value.direction === "unknown" || value.direction === "stable") return;
    const currentDiaryEvidence = evidence.filter((item) => item.source === "diary" && item.date >= period.start && item.date <= period.end);
    const ids = currentDiaryEvidence.map((item) => item.id);
    const counter = value.delta < 0 ? currentDiaryEvidence.filter((item) => Number((entryRecords(source).find((entry) => recordIdForEntry(entry) === item.recordId) ?? {})[key]) >= value.previous + 0.5).map((item) => item.id) : currentDiaryEvidence.filter((item) => Number((entryRecords(source).find((entry) => recordIdForEntry(entry) === item.recordId) ?? {})[key]) <= value.previous - 0.5).map((item) => item.id);
    candidates.push({ id: stableReviewId("comparison-candidate", `metric|${key}|${period.start}|${previousPeriod.start}`), kind: "metric", key, label, current: value.current, previous: value.previous, delta: value.delta, direction: value.direction, evidenceIds: [...new Set(ids)], counterEvidenceIds: [...new Set(counter)] });
  };
  addMetric("mood", "心情");
  addMetric("energy", "精力");
  addMetric("stress", "压力");
  addMetric("days", "记录日");
  const currentRecords = [...currentEntries, ...eventRecords(source)];
  const previousRecords = [...previousEntries, ...eventRecords(source, true)];
  const addFrequency = (kind: ComparisonCandidate["kind"], key: string, label: string, current: number, previous: number, ids: string[]) => {
    const delta = current - previous;
    const relative = previous === 0 ? current > 0 ? 1 : 0 : Math.abs(delta) / previous;
    if (Math.abs(delta) < 2 && relative < 0.5) return;
    if (coverage.currentDays === 0 || coverage.previousDays === 0) return;
    candidates.push({ id: stableReviewId("comparison-candidate", `${kind}|${key}|${period.start}|${previousPeriod.start}`), kind, key, label, current, previous, delta, direction: delta > 0 ? "up" : delta < 0 ? "down" : "stable", evidenceIds: ids, counterEvidenceIds: [] });
  };
  for (const field of ["topic", "event_type", "entity"] as const) {
    const current = frequencyByDate(currentRecords, evidence.filter(e => e.date >= period.start && e.date <= period.end), field);
    const previous = frequencyByDate(previousRecords, evidence.filter(e => e.date >= previousPeriod.start && e.date <= previousPeriod.end), field);
    const keys = new Set([...current.keys(), ...previous.keys()]);
    for (const key of keys) {
      const currentValue = current.get(key)?.count ?? 0;
      const previousValue = previous.get(key)?.count ?? 0;
      const ids = (currentValue < previousValue ? previous : current).get(key)?.evidenceIds ?? [];
      addFrequency(field === "event_type" ? "event_type" : field, key, key, currentValue, previousValue, ids);
    }
  }
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  for (const thread of threadCandidates) {
    const currentIds = thread.mentionEvidenceIds.filter((id) => {
      const date = evidenceById.get(id)?.date;
      return date !== void 0 && date >= period.start && date <= period.end;
    });
    const previousIds = thread.mentionEvidenceIds.filter((id) => {
      const date = evidenceById.get(id)?.date;
      return date !== void 0 && date >= previousPeriod.start && date <= previousPeriod.end;
    });
    addFrequency("thread", thread.id, thread.title, new Set(currentIds.map((id) => evidenceById.get(id)?.date)).size, new Set(previousIds.map((id) => evidenceById.get(id)?.date)).size, currentIds.length < previousIds.length ? previousIds : currentIds);
  }
  const sorted = candidates.sort((left, right) => Math.abs(right.delta) - Math.abs(left.delta) || right.evidenceIds.length - left.evidenceIds.length || left.key.localeCompare(right.key)).slice(0, 20);
  return { id: stableReviewId("comparison", `${period.start}|${period.end}|${previousPeriod.start}|${previousPeriod.end}`), periodType: period.type, currentPeriod: { start: period.start, end: period.end }, previousPeriod: { start: previousPeriod.start, end: previousPeriod.end }, coverage, metrics, candidates: sorted, generatedAt: isoNow(now) };
}

export function prepareReviewAnalysis(source: ReportSource, state: ReviewState, now: Date): ReviewAnalysisInput {
  state = reviewStateAsOf(state, source.period.end);
  const excluded = new Set(Array.isArray(source.memoryExcludedIds) ? source.memoryExcludedIds : []);
  for (const field of ["observations", "lightChanges", "narrativeCallbacks", "narrativeAttributions"]) {
    state[field] = state[field].filter(item => !excluded.has(`review:${item.id}`));
  }
  const sourceEvidence = buildReviewEvidence(source);
  let historicalEvidence: ReviewEvidence[] = [];
  if (source.period.type === "weekly") {
    const range = isRecord(source.reviewPreferences) ? source.reviewPreferences.callbackRange : "adaptive";
    const start = localDate(source.period.start);
    if (start !== null && range !== "previous-week") {
      const cutoff = new Date(start.getTime());
      cutoff.setDate(cutoff.getDate() - (range === "four-weeks" ? 28 : 365));
      const cutoffDate = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;
      const activeEvidence = new Set(state.threads.filter((thread) => thread.status === "active" || thread.status === "dormant").flatMap((thread) => thread.mentionEvidenceIds));
      historicalEvidence = state.evidence.filter((item) => item.date < source.period.start && item.date >= cutoffDate && (range === "four-weeks" || item.date >= (source.comparisonPeriod?.start ?? source.period.start) || activeEvidence.has(item.id)));
    }
  }
  // A live journal lookup supersedes cached observations, even when a report was never generated.
  if (source.period.type === "weekly" && source.sharedMemory) {
    const start = localDate(source.period.start);
    const range = isRecord(source.reviewPreferences) ? source.reviewPreferences.callbackRange : "adaptive";
    start.setDate(start.getDate() - (range === "previous-week" ? 7 : range === "four-weeks" ? 28 : 365));
    historicalEvidence = (Array.isArray(source.memoryEvidence) ? source.memoryEvidence : [])
      .filter(item => item.fingerprint && item.date < source.period.start && localDate(item.date) >= start);
  }
  const blocked = new Set<string>(Array.isArray((source.sharedMemory as any)?.blockedEvidenceIds) ? (source.sharedMemory as any).blockedEvidenceIds : []);
  const evidenceCatalog = [...new Map([...historicalEvidence, ...sourceEvidence].filter(item => item.date <= source.period.end && !blocked.has(item.id)).map((item) => [item.id, item])).values()].sort(evidenceSort);
  const threadCandidates = buildThreadCandidates(source, state, evidenceCatalog);
  const comparison = compareReviewPeriods(source, evidenceCatalog, now, threadCandidates);
  const periodKey = `${source.period.start}--${source.period.end}`;
  const relevantPeriods = new Set([periodKey, `${source.comparisonPeriod?.start ?? ""}--${source.comparisonPeriod?.end ?? ""}`]);
  const activeThreads = state.threads.filter((thread) => (thread.status === "active" || thread.status === "dormant") && !thread.dirty && thread.invalidReason.length === 0 && thread.mentionEvidenceIds.length > 0).filter((thread) => thread.sourcePeriods.length === 0 || thread.sourcePeriods.some((item) => relevantPeriods.has(item)) || thread.lastSeen >= (source.comparisonPeriod?.start ?? source.period.start));
  const confirmedClaims = [...state.observations, ...state.lightChanges].filter((item) => item.feedback?.value === "confirmed" && item.status === "confirmed").slice(-30).map((item) => ({ fingerprint: item.fingerprint, statement: item.statement }));
  return { baseRevision: state.revision, periodKey, periodType: source.period.type, period: { start: source.period.start, end: source.period.end }, comparison, evidenceCatalog, threadCandidates, activeThreads, confirmedClaims, rejectedClaims: state.rejectedClaims.slice(-30) };
}

const FORBIDDEN_REVIEW_CLAIM = /人格|性格|MBTI|依恋|診斷|诊断|心理疾病|精神疾病|抑郁症|焦虑症|躁郁|双相|自闭症|已经形成长期|价值观发生|你就是|你是一个/;

function topicPulseBase(input: ReviewAnalysisInput, candidate: ThreadCandidate): TopicPulseCard | null {
  if (candidate.status === "resolved" || candidate.status === "abandoned") return null;
  const evidenceById = new Map(input.evidenceCatalog.map((item) => [item.id, item]));
  const currentEvidence = candidate.mentionEvidenceIds.map((id) => evidenceById.get(id)).filter((item): item is ReviewEvidence => item !== void 0 && item.date >= input.period.start && item.date <= input.period.end);
  const currentDates = [...new Set(currentEvidence.map((item) => item.date))];
  if (currentDates.length < 2) return null;
  const previousPeriod = input.comparison.previousPeriod;
  const previousEvidence = candidate.mentionEvidenceIds.map((id) => evidenceById.get(id)).filter((item): item is ReviewEvidence => item !== void 0 && item.date >= previousPeriod.start && item.date <= previousPeriod.end);
  const previousDates = [...new Set(previousEvidence.map((item) => item.date))];
  const prior = input.activeThreads.find((item) => item.id === candidate.id);
  const trend: TopicPulseTrend = prior?.status === "dormant" ? "returning" : previousDates.length === 0 ? "new" : currentDates.length > previousDates.length ? "rising" : currentDates.length < previousDates.length ? "cooling" : "steady";
  const evidenceByDate = new Map<string, ReviewEvidence>();
  for (const item of currentEvidence) evidenceByDate.set(item.date, item);
  const keyPoints = [...evidenceByDate.values()].slice(-3).map((item) => ({ text: item.excerpt, evidenceIds: [item.id] }));
  const evidenceIds = [...new Set(currentEvidence.map((item) => item.id))].slice(-20);
  return {
    id: stableReviewId("topic-pulse", `${candidate.id}|${input.periodKey}`),
    threadCandidateId: candidate.id,
    title: candidate.title,
    type: candidate.type,
    status: candidate.status,
    trend,
    currentMentionDays: currentDates.length,
    previousMentionDays: previousDates.length,
    summary: candidate.summary || `${candidate.title}在本周期跨 ${currentDates.length} 天持续出现。`,
    keyPoints,
    suggestion: { text: `下周可以留意「${candidate.title}」再次出现时，具体发生了什么变化，并记下一条可核对的进展。`, evidenceIds },
    evidenceIds
  };
}

function localTopicPulse(input: ReviewAnalysisInput): TopicPulseCard | null {
  const eligible = input.threadCandidates.map((candidate) => topicPulseBase(input, candidate)).filter((item): item is TopicPulseCard => item !== null);
  return eligible.sort((left, right) => right.currentMentionDays - left.currentMentionDays || right.previousMentionDays - left.previousMentionDays || left.title.localeCompare(right.title))[0] ?? null;
}

function validatedTopicPulse(raw: unknown, input: ReviewAnalysisInput): TopicPulseCard | null {
  if (!isRecord(raw)) return null;
  const candidate = input.threadCandidates.find((item) => item.id === raw.threadCandidateId);
  if (candidate === void 0) return null;
  const base = topicPulseBase(input, candidate);
  if (base === null) return null;
  const allowedEvidenceIds = new Set(base.evidenceIds);
  const keyPoints = (Array.isArray(raw.keyPoints) ? raw.keyPoints : []).flatMap((item) => {
    if (!isRecord(item)) return [];
    const pointText = stringValue(item.text, 240);
    const evidenceIds = uniqueStrings(item.evidenceIds, 240).filter((id) => allowedEvidenceIds.has(id));
    if (pointText.length === 0 || evidenceIds.length === 0 || FORBIDDEN_REVIEW_CLAIM.test(pointText)) return [];
    return [{ text: pointText, evidenceIds }];
  }).slice(0, 3);
  const suggestionValue = isRecord(raw.suggestion) ? raw.suggestion : {};
  const suggestionText = stringValue(suggestionValue.text, 240);
  const suggestionEvidenceIds = uniqueStrings(suggestionValue.evidenceIds, 240).filter((id) => allowedEvidenceIds.has(id));
  const summary = stringValue(raw.summary, 320);
  return {
    ...base,
    summary: summary.length > 0 && !FORBIDDEN_REVIEW_CLAIM.test(summary) ? summary : base.summary,
    keyPoints: keyPoints.length > 0 ? keyPoints : base.keyPoints,
    suggestion: suggestionText.length > 0 && suggestionEvidenceIds.length > 0 && !FORBIDDEN_REVIEW_CLAIM.test(suggestionText) ? { text: suggestionText, evidenceIds: suggestionEvidenceIds } : base.suggestion
  };
}

export function validateReviewAnalysis(raw: unknown, input: ReviewAnalysisInput): ValidatedReviewAnalysis {
  const value = isRecord(raw) ? raw : {};
  const evidenceIds = new Set(input.evidenceCatalog.map((item) => item.id));
  const candidateIds = new Set(input.threadCandidates.map((item) => item.id));
  const comparisonIds = new Set(input.comparison.candidates.map((item) => item.id));
  const rejected = new Set(input.rejectedClaims.map((item) => item.fingerprint));
  const text = (item: any) => stringValue(item?.statement, 600);
  const references = (values: unknown) => uniqueStrings(values, 240).filter((item) => evidenceIds.has(item));
  const threadUpdates: ValidatedThreadUpdate[] = [];
  for (const item of Array.isArray(value.threadUpdates) ? value.threadUpdates : []) {
    if (!isRecord(item) || !candidateIds.has(item.candidateId)) continue;
    const mentionEvidenceIds = references(item.mentionEvidenceIds);
    if (mentionEvidenceIds.length === 0) continue;
    const title = stringValue(item.title, 120);
    const summary = stringValue(item.summary, 320);
    if (title.length === 0 || summary.length === 0 || FORBIDDEN_REVIEW_CLAIM.test(`${title} ${summary}`)) continue;
    threadUpdates.push({ candidateId: item.candidateId, title, type: THREAD_TYPES.includes(item.type) ? item.type : "other", status: THREAD_STATUSES.includes(item.status) ? item.status : "unknown", summary, mentionEvidenceIds });
  }
  const observations: ValidatedObservation[] = [];
  for (const item of Array.isArray(value.observations) ? value.observations : []) {
    if (!isRecord(item)) continue;
    const statement = text(item);
    const evidence = references(item.evidenceIds);
    const counterEvidenceIds = references(item.counterEvidenceIds).filter((id) => !evidence.includes(id));
    const fingerprint = stableReviewId("observation", `${item.type}|${normalizedText(statement)}`);
    if (!OBSERVATION_TYPES.includes(item.type) || statement.length === 0 || evidence.length === 0 || FORBIDDEN_REVIEW_CLAIM.test(statement) || rejected.has(fingerprint)) continue;
    observations.push({ type: item.type, statement, evidenceIds: evidence, counterEvidenceIds, confidence: CONFIDENCES.includes(item.confidence) ? item.confidence : "low" });
  }
  const lightChanges: ValidatedLightChange[] = [];
  for (const item of Array.isArray(value.lightChanges) ? value.lightChanges : []) {
    if (!isRecord(item)) continue;
    const statement = text(item);
    const evidence = references(item.evidenceIds);
    const counterEvidenceIds = references(item.counterEvidenceIds).filter((id) => !evidence.includes(id));
    const comparisonCandidateIds = uniqueStrings(item.comparisonCandidateIds, 240).filter((id) => comparisonIds.has(id));
    const fingerprint = stableReviewId("change", `${item.type}|${normalizedText(statement)}`);
    if (!CHANGE_TYPES.includes(item.type) || statement.length === 0 || evidence.length === 0 || comparisonCandidateIds.length === 0 || FORBIDDEN_REVIEW_CLAIM.test(statement) || rejected.has(fingerprint)) continue;
    lightChanges.push({ type: item.type, statement, comparisonCandidateIds, evidenceIds: evidence, counterEvidenceIds, confidence: CONFIDENCES.includes(item.confidence) ? item.confidence : "low" });
  }
  const compareHighlights: Array<{ text: string; comparisonCandidateIds: string[] }> = [];
  for (const item of Array.isArray(value.compareHighlights) ? value.compareHighlights : []) {
    const itemText = typeof item === "string" ? item.trim().slice(0, 320) : stringValue(item?.text, 320);
    const ids = typeof item === "string" ? [] : uniqueStrings(item?.comparisonCandidateIds, 240).filter((id) => comparisonIds.has(id));
    if (itemText.length > 0 && ids.length > 0 && !FORBIDDEN_REVIEW_CLAIM.test(itemText)) compareHighlights.push({ text: itemText, comparisonCandidateIds: ids });
  }
  const reflectionCandidates: ValidatedReflectionCandidate[] = [];
  for (const item of Array.isArray(value.reflectionCandidates) ? value.reflectionCandidates : []) {
    if (!isRecord(item)) continue;
    const topic = stringValue(item.topic, 160);
    const evidence = references(item.evidenceIds);
    const observationsIds = uniqueStrings(item.supportingObservationIds, 240);
    const threadsIds = uniqueStrings(item.supportingThreadIds, 240).filter((id) => input.activeThreads.some((thread) => thread.id === id));
    if (topic.length === 0 || evidence.length === 0 || !CANDIDATE_TYPES.includes(item.candidateType) || FORBIDDEN_REVIEW_CLAIM.test(topic)) continue;
    reflectionCandidates.push({ topic, candidateType: item.candidateType, evidenceIds: evidence, supportingObservationIds: observationsIds, supportingThreadIds: threadsIds });
  }
  return { threadUpdates: threadUpdates.slice(0, 80), observations: observations.slice(0, input.periodType === "monthly" ? 4 : 3), lightChanges: lightChanges.slice(0, input.periodType === "monthly" ? 5 : 3), compareHighlights: compareHighlights.slice(0, 2), reflectionCandidates: reflectionCandidates.slice(0, 10), topicPulse: validatedTopicPulse(value.topicPulse, input) };
}

export function localReviewAnalysis(input: ReviewAnalysisInput): ValidatedReviewAnalysis {
  const threadUpdates: ValidatedThreadUpdate[] = input.threadCandidates.filter((item) => item.score >= 5 || item.mentionEvidenceIds.length >= 2).slice(0, 30).map((item) => ({ candidateId: item.id, title: item.title, type: item.type, status: item.status, summary: item.summary || item.title, mentionEvidenceIds: item.mentionEvidenceIds }));
  const observations: ValidatedObservation[] = [];
  const lightChanges: ValidatedLightChange[] = [];
  const metricLabels = { mood: "心情", energy: "精力", stress: "压力", days: "记录日", sessions: "记录篇数" };
  for (const candidate of input.comparison.candidates) {
    if (candidate.evidenceIds.length === 0) continue;
    if (candidate.kind === "metric") {
      const unit = candidate.key === "days" ? "天" : candidate.key === "sessions" ? "篇" : "分";
      lightChanges.push({ type: "state_change", statement: `${metricLabels[candidate.key] ?? candidate.label}较上一周期${candidate.delta < 0 ? "下降" : "上升"} ${Math.abs(candidate.delta).toFixed(1)}${unit}。`, comparisonCandidateIds: [candidate.id], evidenceIds: candidate.evidenceIds, counterEvidenceIds: candidate.counterEvidenceIds, confidence: "medium" });
      observations.push({ type: "change", statement: `${metricLabels[candidate.key] ?? candidate.label}在当前周期与上一周期之间出现可核对的差异。`, evidenceIds: candidate.evidenceIds, counterEvidenceIds: candidate.counterEvidenceIds, confidence: "low" });
    } else {
      const type: LightChangeType = candidate.kind === "topic" ? "topic_change" : candidate.kind === "event_type" ? "behavior_change" : candidate.kind === "thread" ? "thread_progress" : "frequency_change";
      lightChanges.push({ type, statement: `${candidate.label}在当前周期出现${candidate.direction === "up" ? "得更频繁" : "得更少"}的记录。`, comparisonCandidateIds: [candidate.id], evidenceIds: candidate.evidenceIds, counterEvidenceIds: candidate.counterEvidenceIds, confidence: "low" });
    }
    if (lightChanges.length >= 5) break;
  }
  const compareHighlights = input.comparison.candidates.slice(0, 2).map((item) => ({ text: `${item.label}：${item.direction === "up" ? "上升" : "下降"}。`, comparisonCandidateIds: [item.id] }));
  const rejected = new Set(input.rejectedClaims.map((item) => item.fingerprint));
  const acceptedObservations = observations.filter((item) => !rejected.has(entityFingerprint("observation", item.type, item.statement)));
  const acceptedChanges = lightChanges.filter((item) => !rejected.has(entityFingerprint("change", item.type, item.statement)));
  return { threadUpdates, observations: acceptedObservations.slice(0, 4), lightChanges: acceptedChanges.slice(0, input.periodType === "monthly" ? 5 : 3), compareHighlights, reflectionCandidates: [], topicPulse: localTopicPulse(input) };
}

function updateThreadFromCandidate(previous: ReviewThread | null, candidate: ThreadCandidate, update: ValidatedThreadUpdate | null, input: ReviewAnalysisInput, now: Date): ReviewThread {
  const mentionEvidenceIds = [...new Set([...(previous?.mentionEvidenceIds ?? []), ...candidate.mentionEvidenceIds, ...(update?.mentionEvidenceIds ?? [])])];
  const dates = input.evidenceCatalog.filter((item) => mentionEvidenceIds.includes(item.id)).map((item) => item.date).sort();
  const status = update?.status === "resolved" || update?.status === "abandoned" ? update.status : candidate.status === "resolved" || candidate.status === "abandoned" ? candidate.status : update?.status === "active" || update?.status === "dormant" ? update.status : previous?.status === "active" || previous?.status === "dormant" || candidate.openWeight > 0 || candidate.mentionEvidenceIds.length >= 2 ? "active" : "unknown";
  return {
    id: previous?.id ?? candidate.id,
    title: update?.title || previous?.title || candidate.title,
    type: update?.type ?? previous?.type ?? candidate.type,
    status,
    firstSeen: dates[0] ?? previous?.firstSeen ?? input.period.start,
    lastSeen: dates[dates.length - 1] ?? previous?.lastSeen ?? input.period.end,
    mentionEvidenceIds,
    entityKeys: [...new Set([...(previous?.entityKeys ?? []), ...candidate.entityKeys])],
    keywords: [...new Set([...(previous?.keywords ?? []), ...candidate.keywords])],
    summary: update?.summary || candidate.summary || previous?.summary || "",
    sourcePeriods: [...new Set([...(previous?.sourcePeriods ?? []), candidate.sourcePeriod].filter(Boolean))],
    dirty: false,
    invalidReason: "",
    updatedAt: isoNow(now)
  };
}

function entityFingerprint(kind: "observation" | "change", type: string, statement: string): string {
  return stableReviewId(kind === "observation" ? "observation" : "change", `${type}|${normalizedText(statement)}`);
}

function validCandidateEvidence(ids: string[], input: ReviewAnalysisInput): string[] {
  const allowed = new Set(input.evidenceCatalog.map((item) => item.id));
  return [...new Set(ids.filter((id) => allowed.has(id)))];
}

function evidenceDates(ids: string[], input: ReviewAnalysisInput): string[] {
  return [...new Set(input.evidenceCatalog.filter((item) => ids.includes(item.id)).map((item) => item.date))].sort();
}

function weekKey(date: string): string {
  const value = localDate(date);
  if (value === null) return "";
  const monday = new Date(value.getFullYear(), value.getMonth(), value.getDate() - ((value.getDay() + 6) % 7));
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
}

function candidateEligible(candidate: ValidatedReflectionCandidate, observations: ReviewObservation[], input: ReviewAnalysisInput): boolean {
  const dates = evidenceDates(candidate.evidenceIds, input);
  if (new Set(dates).size < 3) return false;
  if (dayDistance(dates[dates.length - 1], dates[0]) < 14 || new Set(dates.map(weekKey)).size < 3) return false;
  const previousPeriodKey = `${input.comparison.previousPeriod.start}--${input.comparison.previousPeriod.end}`;
  const periods = new Set(dates.map((date) => {
    if (date >= input.period.start && date <= input.period.end) return input.periodKey;
    if (date >= input.comparison.previousPeriod.start && date <= input.comparison.previousPeriod.end) return previousPeriodKey;
    return "";
  }).filter((item) => item.length > 0));
  const supporting = observations.filter((item) => candidate.supportingObservationIds.includes(item.id));
  if (supporting.some((item) => item.feedback?.value === "rejected" || item.feedback?.value === "uncertain" || item.status === "rejected")) return false;
  return periods.size >= 2 || supporting.filter((item) => item.feedback?.value === "confirmed").length >= 2;
}

function deriveReflectionCandidates(input: ReviewAnalysisInput, analysis: ValidatedReviewAnalysis, observations: ReviewObservation[], threads: ReviewThread[], now: Date): ReflectionCandidate[] {
  const values: ReflectionCandidate[] = [];
  for (const item of analysis.reflectionCandidates) {
    if (!candidateEligible(item, observations, input)) continue;
    const fingerprint = stableReviewId("reflection", `${item.candidateType}|${normalizedText(item.topic)}`);
    values.push({ id: fingerprint, topic: item.topic, candidateType: item.candidateType, period: { start: input.comparison.previousPeriod.start || input.period.start, end: input.period.end }, supportingObservationIds: item.supportingObservationIds, supportingThreadIds: item.supportingThreadIds, evidenceIds: item.evidenceIds, confidence: "medium", status: "candidate", dirty: false, invalidReason: "", updatedAt: isoNow(now) });
  }
  return values;
}

export function mergeReviewAnalysis(state: ReviewState, input: ReviewAnalysisInput, analysis: ValidatedReviewAnalysis, now: Date): ReviewState {
  const next = normalizeReviewState(state, now);
  const periodKey = input.periodKey;
  const threads = [...next.threads];
  for (const candidate of input.threadCandidates) {
    const update = analysis.threadUpdates.find((item) => item.candidateId === candidate.id) ?? null;
    const previous = threads.find((item) => item.id === candidate.id) ?? null;
    if (previous === null && update === null && candidate.score < 5 && candidate.mentionEvidenceIds.length < 2 && candidate.openWeight === 0) continue;
    const value = updateThreadFromCandidate(previous, candidate, update, input, now);
    const index = threads.findIndex((item) => item.id === value.id);
    if (index === -1) threads.push(value); else threads[index] = value;
  }
  const dormantThreads = threads.map((thread): ReviewThread => thread.status === "active" && dayDistance(input.period.start, thread.lastSeen) > 30 ? { ...thread, status: "dormant" } : thread);
  const observations = [...next.observations];
  for (const item of analysis.observations) {
    const fingerprint = entityFingerprint("observation", item.type, item.statement);
    const previous = observations.find((value) => value.fingerprint === fingerprint) ?? null;
    if (previous?.feedback?.value === "rejected" || next.rejectedClaims.some((claim) => claim.fingerprint === fingerprint)) continue;
    const evidence = validCandidateEvidence(item.evidenceIds, input);
    const counter = validCandidateEvidence(item.counterEvidenceIds, input).filter((id) => !evidence.includes(id));
    if (evidence.length === 0) continue;
    const value: ReviewObservation = { id: previous?.id ?? stableReviewId("observation", fingerprint), fingerprint, type: item.type, statement: item.statement, period: { start: input.period.start, end: input.period.end }, evidenceIds: evidence, counterEvidenceIds: counter, confidence: item.confidence, status: previous?.feedback?.value === "confirmed" ? "confirmed" : previous?.feedback?.value === "uncertain" ? "active" : "active", feedback: previous?.feedback ?? null, sourcePeriods: [...new Set([...(previous?.sourcePeriods ?? []), periodKey])], dirty: false, invalidReason: "", updatedAt: isoNow(now) };
    const index = observations.findIndex((candidate) => candidate.fingerprint === fingerprint);
    if (index === -1) observations.push(value); else observations[index] = value;
  }
  const changes = [...next.lightChanges];
  for (const item of analysis.lightChanges) {
    const fingerprint = entityFingerprint("change", item.type, item.statement);
    const previous = changes.find((value) => value.fingerprint === fingerprint) ?? null;
    if (previous?.feedback?.value === "rejected" || next.rejectedClaims.some((claim) => claim.fingerprint === fingerprint)) continue;
    const evidence = validCandidateEvidence(item.evidenceIds, input);
    const counter = validCandidateEvidence(item.counterEvidenceIds, input).filter((id) => !evidence.includes(id));
    const candidateIds = item.comparisonCandidateIds.filter((id) => input.comparison.candidates.some((candidate) => candidate.id === id));
    if (evidence.length === 0 || candidateIds.length === 0) continue;
    const value: LightChange = { id: previous?.id ?? stableReviewId("light-change", fingerprint), fingerprint, type: item.type, statement: item.statement, comparisonCandidateIds: candidateIds, period: { start: input.period.start, end: input.period.end }, evidenceIds: evidence, counterEvidenceIds: counter, confidence: item.confidence, status: previous?.feedback?.value === "confirmed" ? "confirmed" : previous?.feedback?.value === "uncertain" ? "active" : "active", feedback: previous?.feedback ?? null, sourcePeriods: [...new Set([...(previous?.sourcePeriods ?? []), periodKey])], dirty: false, invalidReason: "", updatedAt: isoNow(now) };
    const index = changes.findIndex((candidate) => candidate.fingerprint === fingerprint);
    if (index === -1) changes.push(value); else changes[index] = value;
  }
  const changedPaths = new Set(next.dirtySourcePaths);
  const effectiveEvidence = [...next.evidence.filter((item) => !changedPaths.has(item.filePath)), ...input.evidenceCatalog];
  const invalidated = refreshReviewEntities(dormantThreads, observations, changes, effectiveEvidence);
  const effectiveEvidenceIds = new Set(effectiveEvidence.map((item) => item.id));
  const invalidatedReflectionCandidates = next.reflectionCandidates.map((item) => {
    const missing = item.evidenceIds.filter((id) => !effectiveEvidenceIds.has(id));
    return missing.length === 0 ? item : { ...item, dirty: true, invalidReason: `Evidence 已失效：${missing.join(", ")}` };
  });
  const reflectionCandidates = deriveReflectionCandidates(input, analysis, invalidated.observations, invalidated.threads, now);
  const rejectedClaims = next.rejectedClaims.filter((claim) => !observations.some((item) => item.fingerprint === claim.fingerprint && item.feedback?.value !== "rejected") && !changes.some((item) => item.fingerprint === claim.fingerprint && item.feedback?.value !== "rejected"));
  const retainedEvidenceIds = new Set([...invalidated.threads.flatMap((item) => item.mentionEvidenceIds), ...invalidated.observations.flatMap((item) => [...item.evidenceIds, ...item.counterEvidenceIds]), ...invalidated.lightChanges.flatMap((item) => [...item.evidenceIds, ...item.counterEvidenceIds]), ...reflectionCandidates.flatMap((item) => item.evidenceIds)]);
  const cutoff = new Date(now.getTime());
  cutoff.setFullYear(cutoff.getFullYear() - 1);
  const cutoffDate = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;
  const evidence = [...new Map([...next.evidence, ...input.evidenceCatalog].map((item) => [item.id, item])).values()].filter((item) => retainedEvidenceIds.has(item.id) || item.date >= cutoffDate).sort(evidenceSort).slice(-2400);
  const changedDuringAnalysis = next.revision !== input.baseRevision;
  return { ...next, revision: Math.max(next.revision, input.baseRevision) + 1, updatedAt: isoNow(now), dirty: changedDuringAnalysis, dirtySince: changedDuringAnalysis ? next.dirtySince || isoNow(now) : "", dirtySourcePaths: changedDuringAnalysis ? next.dirtySourcePaths : [], evidence, comparisons: [input.comparison, ...next.comparisons.filter((item) => item.id !== input.comparison.id)].slice(0, 18), threads: invalidated.threads, observations: invalidated.observations.slice(-200), lightChanges: invalidated.lightChanges.slice(-200), reflectionCandidates: [...reflectionCandidates, ...invalidatedReflectionCandidates.filter((item) => !reflectionCandidates.some((candidate) => candidate.id === item.id))].slice(-100), rejectedClaims: rejectedClaims.slice(-100) };
}

function refreshReviewEntities(threads: ReviewThread[], observations: ReviewObservation[], lightChanges: LightChange[], evidence: ReviewEvidence[]) {
  const ids = new Set(evidence.map((item) => item.id));
  const refresh = <T extends { evidenceIds?: string[]; mentionEvidenceIds?: string[]; status: ReviewEntityStatus | ThreadStatus; dirty: boolean; invalidReason: string }>(item: T): T => {
    const references = item.evidenceIds ?? item.mentionEvidenceIds ?? [];
    const missing = references.filter((id) => !ids.has(id));
    if (missing.length === 0) return item;
    return { ...item, status: "evidenceIds" in item ? "invalid" : item.status, dirty: true, invalidReason: `Evidence 已失效：${missing.join(", ")}` };
  };
  return { threads: threads.map(refresh), observations: observations.map(refresh), lightChanges: lightChanges.map(refresh) };
}

export function markReviewStateDirty(state: ReviewState, changedPaths: string[], now: Date): ReviewState {
  const paths = [...new Set(changedPaths.filter((path) => typeof path === "string" && path.length > 0))];
  const changed = new Set(paths);
  const mark = <T extends { dirty: boolean; invalidReason: string; evidenceIds?: string[]; mentionEvidenceIds?: string[] }>(item: T): T => {
    const references = item.evidenceIds ?? item.mentionEvidenceIds ?? [];
    const affected = state.evidence.some((evidence) => references.includes(evidence.id) && changed.has(evidence.filePath));
    return affected ? { ...item, dirty: true } : item;
  };
  const updatedAt = isoNow(now);
  return { ...state, revision: state.revision + 1, updatedAt, dirty: true, dirtySince: state.dirtySince || updatedAt, dirtySourcePaths: [...new Set([...state.dirtySourcePaths, ...paths])], threads: state.threads.map(mark), observations: state.observations.map(mark), lightChanges: state.lightChanges.map(mark), reflectionCandidates: state.reflectionCandidates.map((item) => ({ ...item, dirty: item.dirty || item.evidenceIds.some((id) => state.evidence.find((evidence) => evidence.id === id && changed.has(evidence.filePath)) !== void 0) })) };
}

export function applyReviewFeedback(state: ReviewState, kind: "observation" | "light-change", id: string, value: ReviewFeedbackValue, now: Date): ReviewState {
  if (!FEEDBACK_VALUES.includes(value)) throw new Error("Review 反馈值无效");
  const collection = kind === "observation" ? state.observations : state.lightChanges;
  const target = collection.find((item) => item.id === id);
  if (target === void 0 || target.status === "invalid") throw new Error("该观察已失效，请重新生成报告");
  const feedback: ReviewFeedback = { value, updatedAt: isoNow(now) };
  const status: ReviewEntityStatus = value === "confirmed" ? "confirmed" : value === "rejected" ? "rejected" : "active";
  const rejectedClaims = state.rejectedClaims.filter((item) => item.fingerprint !== target.fingerprint);
  if (value === "rejected") rejectedClaims.push({ fingerprint: target.fingerprint, statement: target.statement, rejectedAt: isoNow(now) });
  if (kind === "observation") return { ...state, revision: state.revision + 1, updatedAt: isoNow(now), observations: state.observations.map((item) => item.id === id ? { ...item, status, feedback } : item), rejectedClaims: rejectedClaims.slice(-100) };
  return { ...state, revision: state.revision + 1, updatedAt: isoNow(now), lightChanges: state.lightChanges.map((item) => item.id === id ? { ...item, status, feedback } : item), rejectedClaims: rejectedClaims.slice(-100) };
}

export function reviewPromptContext(input: ReviewAnalysisInput): string {
  const comparison = input.comparison;
  const metric = (key: keyof PeriodComparison["metrics"]) => {
    const value = comparison.metrics[key];
    return `${key}: ${value.current === null ? "无" : value.current.toFixed(1)} vs ${value.previous === null ? "无" : value.previous.toFixed(1)} (${value.direction})`;
  };
  const candidates = comparison.candidates.slice(0, 20).map((item) => `${item.id}|${item.kind}|${item.label}|${item.current} vs ${item.previous}|证据:${item.evidenceIds.join(",")}`).join("\n");
  const threads = input.threadCandidates.slice(0, 50).map((item) => `${item.id}|${item.type}|${item.title}|证据:${item.mentionEvidenceIds.join(",")}`).join("\n");
  const confirmed = input.confirmedClaims.map((item) => `${item.fingerprint}|${item.statement}`).join("\n");
  const rejected = input.rejectedClaims.map((item) => `${item.fingerprint}|${item.statement}`).join("\n");
  const evidenceById = new Map(input.evidenceCatalog.map((item) => [item.id, item]));
  const selectedEvidence = new Map<string, ReviewEvidence>();
  for (const candidate of input.threadCandidates.slice(0, 50)) {
    const mentions = candidate.mentionEvidenceIds.map((id) => evidenceById.get(id)).filter((item): item is ReviewEvidence => item !== void 0).sort(evidenceSort);
    for (const item of [...mentions.slice(0, 2), ...mentions.slice(-4)]) selectedEvidence.set(item.id, item);
  }
  for (const item of input.evidenceCatalog.slice(-60)) selectedEvidence.set(item.id, item);
  return [
    `Review 输入周期：${input.period.start} 至 ${input.period.end}`,
    `覆盖：当前 ${comparison.coverage.currentDays} 天；上一周期 ${comparison.coverage.previousDays} 天`,
    metric("mood"), metric("energy"), metric("stress"), metric("days"), metric("sessions"),
    `比较候选（只能引用给定 ID）：\n${candidates || "无"}`,
    `Thread 候选（只能引用给定 candidateId）：\n${threads || "无"}`,
    `当前 Evidence 目录（只能引用给定 evidenceIds）：\n${[...selectedEvidence.values()].sort(evidenceSort).slice(-160).map((item) => `${item.id}|${item.date}|${item.source}|${item.excerpt}`).join("\n") || "无"}`,
    `已确认观察（仅作权重，不是新的事实）：\n${confirmed || "无"}`,
    `已拒绝结论（不得复用为事实）：\n${rejected || "无"}`
  ].join("\n\n");
}

export function narrativeMemoryContext(state: ReviewState, period: { start: string; end: string }): string {
  state = reviewStateAsOf(state, period.end);
  const callbacks = state.narrativeCallbacks.filter((item) => item.feedback?.value !== "rejected").slice(-12).map((item) => `${item.id}|${item.type}|${item.text}|过去:${item.previousEvidenceIds.join(",")}|后来:${item.currentEvidenceIds.join(",")}|反馈:${item.feedback?.value ?? "未校准"}`);
  const attributions = state.narrativeAttributions.slice(-20).map((item) => `${item.id}|thread:${item.threadId}|变化:${item.changeText}|归因:${item.judgment}|强度:${item.confidence}|反馈:${item.feedback?.value ?? "未校准"}`);
  const experiment = [...state.experiments].reverse().find((item) => item.period.end < period.start && item.decision === "adopted");
  return [
    `已保留的 Callback 关系：\n${callbacks.join("\n") || "无"}`,
    `用户校准过的归因假设：\n${attributions.join("\n") || "无"}`,
    `最近采纳的小实验：\n${experiment === void 0 ? "无" : `${experiment.id}|${experiment.title}|行动:${experiment.action}|观察:${experiment.signal}|回看:${experiment.checkIn}`}`
  ].join("\n\n");
}

export function registerWeeklyNarrative(state: ReviewState, report: any, period: { start: string; end: string }, now: Date): ReviewState {
  const next = normalizeReviewState(state, now);
  const callbacks = [...next.narrativeCallbacks];
  for (const chapter of Array.isArray(report?.chapters) ? report.chapters : []) {
    const item = chapter?.callback;
    if (!isRecord(item) || stringValue(item.id).length === 0) continue;
    const value: NarrativeCallbackMemory = { id: stringValue(item.id, 240), threadId: stringValue(chapter.threadId, 240), type: ["continuation", "return", "outcome"].includes(item.type) ? item.type : "continuation", text: stringValue(item.text, 600), previousEvidenceIds: uniqueStrings(item.previousEvidenceIds, 240), currentEvidenceIds: uniqueStrings(item.currentEvidenceIds, 240), feedback: callbacks.find((entry) => entry.id === item.id)?.feedback ?? null, period: { start: period.start, end: period.end }, updatedAt: isoNow(now) };
    const index = callbacks.findIndex((entry) => entry.id === value.id);
    if (index === -1) callbacks.push(value); else callbacks[index] = value;
  }
  const attributions = [...next.narrativeAttributions];
  for (const chapter of Array.isArray(report?.chapters) ? report.chapters : []) {
    const item = chapter?.attribution;
    if (!isRecord(item) || stringValue(item.id).length === 0) continue;
    const previous = attributions.find((entry) => entry.id === item.id);
    const value: NarrativeAttributionMemory = {
      id: stringValue(item.id, 240),
      threadId: stringValue(chapter.threadId, 240),
      changeText: stringValue(chapter?.meaningfulChange?.text, 600),
      judgment: stringValue(item.judgment, 600),
      confidence: ["low", "medium", "high"].includes(item.confidence) ? item.confidence as ReviewConfidence : "low",
      evidenceIds: uniqueStrings(item.evidenceIds, 240),
      counterEvidenceIds: uniqueStrings((Array.isArray(item.counterEvidence) ? item.counterEvidence : []).flatMap((entry) => isRecord(entry) ? uniqueStrings(entry.evidenceIds, 240) : []), 240),
      feedback: previous?.feedback ?? null,
      period: { start: period.start, end: period.end },
      updatedAt: isoNow(now)
    };
    const index = attributions.findIndex((entry) => entry.id === value.id);
    if (index === -1) attributions.push(value); else attributions[index] = value;
  }
  const experiments = [...next.experiments];
  const guidance = report?.experimentLoop?.guidance;
  if (isRecord(guidance) && stringValue(guidance.id).length > 0) {
    const previous = experiments.find((item) => item.id === guidance.id);
    const value: ReviewExperiment = { id: stringValue(guidance.id, 240), period: { start: period.start, end: period.end }, mode: ["experiment", "suggestions", "question"].includes(guidance.mode) ? guidance.mode : "experiment", title: stringValue(guidance.title, 160), action: stringValue(guidance.action, 600), signal: stringValue(guidance.signal, 320), checkIn: stringValue(guidance.checkIn, 120), evidenceIds: uniqueStrings(guidance.evidenceIds, 240), decision: previous?.decision ?? "pending", updatedAt: isoNow(now) };
    const index = experiments.findIndex((item) => item.id === value.id);
    if (index === -1) experiments.push(value); else experiments[index] = value;
  }
  return { ...next, revision: next.revision + 1, updatedAt: isoNow(now), narrativeCallbacks: callbacks.slice(-200), narrativeAttributions: attributions.slice(-200), experiments: experiments.slice(-100) };
}

export function narrativeFeedback(state: ReviewState, kind: "callback" | "attribution" | "experiment", id: string, value: string, now: Date): ReviewState {
  const next = normalizeReviewState(state, now);
  if (kind === "callback") {
    if (!FEEDBACK_VALUES.includes(value as ReviewFeedbackValue)) throw new Error("Callback 反馈值无效");
    if (!next.narrativeCallbacks.some((item) => item.id === id)) throw new Error("这条 Callback 已失效，请重新生成周记");
    return { ...next, revision: next.revision + 1, updatedAt: isoNow(now), narrativeCallbacks: next.narrativeCallbacks.map((item) => item.id === id ? { ...item, feedback: { value: value as ReviewFeedbackValue, updatedAt: isoNow(now) } } : item) };
  }
  if (kind === "attribution") {
    if (!FEEDBACK_VALUES.includes(value as ReviewFeedbackValue)) throw new Error("归因反馈值无效");
    if (!next.narrativeAttributions.some((item) => item.id === id)) throw new Error("这条归因已失效，请重新生成周记");
    return { ...next, revision: next.revision + 1, updatedAt: isoNow(now), narrativeAttributions: next.narrativeAttributions.map((item) => item.id === id ? { ...item, feedback: { value: value as ReviewFeedbackValue, updatedAt: isoNow(now) } } : item) };
  }
  if (!["adopted", "rejected"].includes(value)) throw new Error("小实验反馈值无效");
  if (!next.experiments.some((item) => item.id === id)) throw new Error("这个小实验已失效，请重新生成周记");
  return { ...next, revision: next.revision + 1, updatedAt: isoNow(now), experiments: next.experiments.map((item) => item.id === id ? { ...item, decision: value as "adopted" | "rejected", updatedAt: isoNow(now) } : item) };
}

export function reviewFeedbackContext(state: ReviewState): { confirmedClaims: Array<{ fingerprint: string; statement: string }>; rejectedClaims: RejectedClaimMemory[] } {
  return {
    confirmedClaims: [...state.observations, ...state.lightChanges].filter((item) => item.feedback?.value === "confirmed" && item.status === "confirmed").slice(-30).map((item) => ({ fingerprint: item.fingerprint, statement: item.statement })),
    rejectedClaims: state.rejectedClaims.slice(-30)
  };
}

/** Both report entry points commit analysis and weekly narrative in one state write. */
export function mergeReportState(state: any, input: any, analysis: any, report: any, path: string, generation: string, now: Date) {
  let next = mergeReviewAnalysis(state, input, analysis, now);
  if (input.periodType === "weekly") next = registerWeeklyNarrative(next, report, input.period, now);
  const active: Record<string, Set<string>> = {
    observations: new Set((analysis.observations ?? []).map(item => item.statement)),
    lightChanges: new Set((analysis.lightChanges ?? []).map(item => item.statement)),
    narrativeCallbacks: new Set((report.chapters ?? []).flatMap(chapter => chapter.callback?.id ? [chapter.callback.id] : [])),
    narrativeAttributions: new Set((report.chapters ?? []).flatMap(chapter => chapter.attribution?.id ? [chapter.attribution.id] : []))
  };
  for (const [field, keys] of Object.entries(active)) {
    next[field] = next[field].map(item => item.period?.start === input.period.start && item.period?.end === input.period.end
      && item.updatedAt === now.toISOString() && keys.has(item.statement ?? item.id)
      ? { ...item, reportGeneration: generation, reportPath: path } : item);
  }
  return next;
}
