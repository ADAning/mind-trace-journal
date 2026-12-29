import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundle = await build({
  entryPoints: [path.join(root, "src", "review-engine.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  target: "es2022"
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`;
// The URL is generated from the local esbuild output immediately above.
// eslint-disable-next-line no-unsanitized/method -- The URL is generated from the local bundle above.
const review = await import(moduleUrl);

const conversationBundle = await build({
  entryPoints: [path.join(root, "src", "conversation.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  target: "es2022"
});
const conversationModuleUrl = `data:text/javascript;base64,${Buffer.from(conversationBundle.outputFiles[0].contents).toString("base64")}`;
// The URL is generated from the local esbuild output immediately above.
// eslint-disable-next-line no-unsanitized/method -- The URL is generated from the local bundle above.
const conversation = await import(conversationModuleUrl);

const now = new Date("2026-08-17T12:00:00.000Z");
const period = { type: "weekly", start: "2026-08-10", end: "2026-08-16" };
const previousPeriod = { type: "weekly", start: "2026-08-03", end: "2026-08-09" };

function entry(date, stress = 3, filePath = `Daily/${date}.md`) {
  return { date, filePath, mood: 3, energy: 3, stress, themes: ["工作"] };
}

function event(date, index, title, options = {}) {
  return {
    id: options.id ?? `event-${date}-${index}`,
    filePath: `Daily/${date}.md`,
    sessionIndex: 0,
    eventIndex: index,
    date,
    time: "09:00",
    type: options.type ?? "action",
    status: options.status ?? "ongoing",
    title,
    summary: options.summary ?? title,
    arguments: options.arguments ?? [{ role: "target", label: "项目", entity: { kind: "project", name: "心迹插件" } }],
    traces: options.traces ?? [],
    elements: options.elements ?? []
  };
}

function source(overrides = {}) {
  return {
    period,
    comparisonPeriod: previousPeriod,
    entries: [entry("2026-08-10"), entry("2026-08-11")],
    comparisonEntries: [entry("2026-08-03"), entry("2026-08-04")],
    events: { records: [] },
    comparisonEvents: { records: [] },
    stats: { days: 2, sessions: 2, mood: 3, energy: 3, stress: 3, themes: [{ theme: "工作", days: 2 }] },
    previousStats: { days: 2, sessions: 2, mood: 3, energy: 3, stress: 3, themes: [{ theme: "工作", days: 2 }] },
    ...overrides
  };
}

function inputWithEvidence(evidenceCatalog, overrides = {}) {
  const comparison = {
    id: "comparison-test",
    periodType: "weekly",
    currentPeriod: period,
    previousPeriod,
    coverage: { currentDays: 2, previousDays: 2 },
    metrics: {
      mood: { current: 3, previous: 3, delta: 0, direction: "stable" },
      energy: { current: 3, previous: 3, delta: 0, direction: "stable" },
      stress: { current: 3, previous: 3, delta: 0, direction: "stable" },
      days: { current: 2, previous: 2, delta: 0, direction: "stable" },
      sessions: { current: 2, previous: 2, delta: 0, direction: "stable" }
    },
    candidates: [],
    generatedAt: now.toISOString()
  };
  return {
    baseRevision: 0,
    periodKey: `${period.start}--${period.end}`,
    periodType: "weekly",
    period: { start: period.start, end: period.end },
    comparison,
    evidenceCatalog,
    threadCandidates: [],
    activeThreads: [],
    confirmedClaims: [],
    rejectedClaims: [],
    ...overrides
  };
}

function test(name, callback) {
  callback();
  process.stdout.write(`✓ ${name}\n`);
}

test("三日同实体 ongoing Event 形成同一 Thread candidate", () => {
  const records = [
    event("2026-08-10", 0, "修复发布流程"),
    event("2026-08-11", 0, "继续修复发布流程"),
    event("2026-08-12", 0, "发布流程仍在修复")
  ];
  const current = source({ entries: records.map((item) => entry(item.date)), events: { records } });
  const evidence = review.buildReviewEvidence(current);
  const candidates = review.buildThreadCandidates(current, review.createReviewState(now), evidence);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].mentionEvidenceIds.length, 3);
});

test("共享人物“我”的工作与关系事件保持为两条 Thread", () => {
  const actor = { role: "actor", label: "行动者", entity: { kind: "person", name: "我" } };
  const work = (date, index, title) => event(date, index, title, { arguments: [actor, { role: "object", label: "工具", entity: { kind: "product", name: "推理工具" } }] });
  const relationship = (date, index, title) => event(date, index, title, { type: "interaction", arguments: [actor, { role: "counterparty", label: "对象", entity: { kind: "person", name: "小黄" } }] });
  const records = [
    work("2026-08-10", 0, "完善推理工具"),
    relationship("2026-08-10", 1, "和小黄讨论周末安排"),
    work("2026-08-11", 0, "继续完善推理工具"),
    relationship("2026-08-11", 1, "和小黄聊开并和好")
  ];
  const current = source({ entries: records.map((item) => entry(item.date)), events: { records } });
  const evidence = review.buildReviewEvidence(current);
  const candidates = review.buildThreadCandidates(current, review.createReviewState(now), evidence);
  assert.equal(candidates.length, 2);
  assert.deepEqual(candidates.map((item) => item.mentionEvidenceIds.length).sort(), [2, 2]);
  assert.ok(candidates.some((item) => item.entityKeys.includes("product:推理工具") && !item.entityKeys.includes("person:小黄")));
  assert.ok(candidates.some((item) => item.entityKeys.includes("person:小黄") && !item.entityKeys.includes("product:推理工具")));
});

test("旧版万能 Thread 被隔离并从原始事件重建候选", () => {
  const actor = { role: "actor", label: "行动者", entity: { kind: "person", name: "我" } };
  const records = [
    event("2026-08-10", 0, "完善推理工具", { arguments: [actor, { role: "object", label: "工具", entity: { kind: "product", name: "推理工具" } }] }),
    event("2026-08-11", 0, "继续完善推理工具", { arguments: [actor, { role: "object", label: "工具", entity: { kind: "product", name: "推理工具" } }] }),
    event("2026-08-10", 1, "和小黄讨论周末安排", { type: "interaction", arguments: [actor, { role: "counterparty", label: "对象", entity: { kind: "person", name: "小黄" } }] }),
    event("2026-08-11", 1, "和小黄聊开并和好", { type: "interaction", arguments: [actor, { role: "counterparty", label: "对象", entity: { kind: "person", name: "小黄" } }] })
  ];
  const oldEvidence = Array.from({ length: 24 }, (_, index) => ({
    id: `evidence:event:old-${index}`,
    date: `2026-08-${String(3 + index % 7).padStart(2, "0")}`,
    source: "event",
    recordId: `old-${index}`,
    eventId: `old-${index}`,
    filePath: `Daily/old-${index}.md`,
    sessionIndex: 0,
    eventIndex: index,
    excerpt: `旧事件 ${index}`
  }));
  const kinds = ["project", "product", "person", "place", "activity", "topic"];
  const state = {
    ...review.createReviewState(now),
    evidence: oldEvidence,
    threads: [{
      id: "thread-candidate-polluted",
      title: "重构周记 UI",
      type: "other",
      status: "active",
      firstSeen: "2026-08-03",
      lastSeen: "2026-08-09",
      mentionEvidenceIds: oldEvidence.map((item) => item.id),
      entityKeys: ["person:我", ...Array.from({ length: 24 }, (_, index) => `${kinds[index % kinds.length]}:旧实体${index}`)],
      keywords: ["重构", "周记"],
      summary: "错误吸收了多个生活领域",
      sourcePeriods: ["2026-08-03--2026-08-09"],
      dirty: false,
      invalidReason: "",
      updatedAt: now.toISOString()
    }]
  };
  const normalized = review.normalizeReviewState(state, now);
  assert.equal(normalized.threads[0].dirty, true);
  assert.match(normalized.threads[0].invalidReason, /聚类范围过宽/);
  const reopened = review.normalizeReviewState(normalized, new Date(now.getTime() + 86_400_000));
  assert.deepEqual(reopened, normalized, "重新打开插件不会刷新已隔离线索的时间戳或触发写回");
  const current = source({ entries: records.map((item) => entry(item.date)), events: { records } });
  const input = review.prepareReviewAnalysis(current, normalized, now);
  assert.equal(input.threadCandidates.length, 2);
  assert.ok(input.threadCandidates.every((item) => item.id !== "thread-candidate-polluted"));
  const merged = review.mergeReviewAnalysis(normalized, input, review.localReviewAnalysis(input), now);
  const quarantined = merged.threads.find((item) => item.id === "thread-candidate-polluted");
  assert.equal(quarantined?.dirty, true);
  assert.match(quarantined?.invalidReason ?? "", /聚类范围过宽/);
});

test("同一 Thread 跨两天展开时生成一张话题脉搏卡", () => {
  const records = [event("2026-08-10", 0, "修复发布流程"), event("2026-08-11", 0, "继续修复发布流程")];
  const input = review.prepareReviewAnalysis(source({ entries: records.map((item) => entry(item.date)), events: { records } }), review.createReviewState(now), now);
  const pulse = review.localReviewAnalysis(input).topicPulse;
  assert.ok(pulse);
  assert.equal(pulse.currentMentionDays, 2);
  assert.ok(pulse.keyPoints.length >= 1);
  assert.ok(pulse.suggestion.text.length > 0);
  assert.ok(pulse.evidenceIds.length >= 2);
});

test("只出现一天的 Thread 不生成话题脉搏卡", () => {
  const record = event("2026-08-10", 0, "修复发布流程");
  const input = review.prepareReviewAnalysis(source({ entries: [entry(record.date)], events: { records: [record] } }), review.createReviewState(now), now);
  assert.equal(review.localReviewAnalysis(input).topicPulse, null);
});

test("模型话题脉搏只能引用选中 Thread 的本期 Evidence", () => {
  const records = [event("2026-08-10", 0, "修复发布流程"), event("2026-08-11", 0, "继续修复发布流程")];
  const input = review.prepareReviewAnalysis(source({ entries: records.map((item) => entry(item.date)), events: { records } }), review.createReviewState(now), now);
  const localPulse = review.localReviewAnalysis(input).topicPulse;
  assert.ok(localPulse);
  const validated = review.validateReviewAnalysis({
    topicPulse: {
      threadCandidateId: localPulse.threadCandidateId,
      summary: "两次记录都围绕发布流程的修复展开。",
      keyPoints: [{ text: "先定位，再验证。", evidenceIds: [localPulse.evidenceIds[0], "evidence:unknown"] }],
      suggestion: { text: "下次记录验证结果。", evidenceIds: [localPulse.evidenceIds[1]] }
    }
  }, input).topicPulse;
  assert.ok(validated);
  assert.deepEqual(validated.keyPoints[0].evidenceIds, [localPulse.evidenceIds[0]]);
  assert.deepEqual(validated.suggestion.evidenceIds, [localPulse.evidenceIds[1]]);
});

test("只有情绪 trace、没有实体或相似标题的 Event 不合并", () => {
  const records = [
    event("2026-08-10", 0, "跑步", { type: "experience", traces: [{ kind: "emotion", text: "轻松" }], arguments: [] }),
    event("2026-08-11", 0, "读书", { type: "experience", traces: [{ kind: "emotion", text: "轻松" }], arguments: [] })
  ];
  const current = source({ entries: records.map((item) => entry(item.date)), events: { records } });
  const evidence = review.buildReviewEvidence(current);
  const candidates = review.buildThreadCandidates(current, review.createReviewState(now), evidence);
  assert.equal(candidates.length, 2);
  assert.ok(candidates.every((item) => item.mentionEvidenceIds.length === 1));
});

test("压力均值下降超过 0.4 产生 state_change candidate", () => {
  const current = source({
    entries: [entry("2026-08-10", 1), entry("2026-08-11", 1)],
    comparisonEntries: [entry("2026-08-03", 2), entry("2026-08-04", 2)]
  });
  const evidence = review.buildReviewEvidence(current);
  const comparison = review.compareReviewPeriods(current, evidence, now);
  const stress = comparison.candidates.find((item) => item.kind === "metric" && item.key === "stress");
  assert.ok(stress);
  assert.equal(stress.direction, "down");
  const input = review.prepareReviewAnalysis(current, review.createReviewState(now), now);
  assert.ok(review.localReviewAnalysis(input).lightChanges.some((item) => item.type === "state_change" && item.comparisonCandidateIds.includes(stress.id)));
});

test("coverage 任一侧为 0 时不产生 Change candidate", () => {
  const current = source({ entries: [], stats: { days: 0, sessions: 0 }, comparisonEntries: [entry("2026-08-03", 4)] });
  const evidence = review.buildReviewEvidence(current);
  const comparison = review.compareReviewPeriods(current, evidence, now);
  assert.equal(comparison.coverage.currentDays, 0);
  assert.equal(comparison.candidates.length, 0);
  assert.equal(comparison.metrics.stress.direction, "unknown");
});

test("未知 Evidence ID 的 Observation 被 validation 删除", () => {
  const input = review.prepareReviewAnalysis(source(), review.createReviewState(now), now);
  const result = review.validateReviewAnalysis({ observations: [{ type: "change", statement: "可核对的变化", evidenceIds: ["evidence:unknown"], counterEvidenceIds: [], confidence: "medium" }] }, input);
  assert.equal(result.observations.length, 0);
});

test("删除唯一 Evidence 后实体进入 invalid", () => {
  const evidence = { id: "evidence:record:Daily/2026-08-10.md:2026-08-10", date: "2026-08-10", source: "diary", recordId: "Daily/2026-08-10.md#2026-08-10", eventId: null, filePath: "Daily/2026-08-10.md", sessionIndex: 0, eventIndex: null, excerpt: "记录" };
  const state = review.normalizeReviewState({
    schemaVersion: review.REVIEW_STATE_SCHEMA_VERSION,
    revision: 0,
    updatedAt: now.toISOString(),
    dirty: false,
    dirtySince: "",
    dirtySourcePaths: ["Daily/2026-08-10.md"],
    evidence: [evidence],
    comparisons: [],
    threads: [],
    observations: [{ id: "observation-1", fingerprint: "fp", type: "change", statement: "变化", period, evidenceIds: [evidence.id], counterEvidenceIds: [], confidence: "medium", status: "active", feedback: null, sourcePeriods: [], dirty: false, invalidReason: "", updatedAt: now.toISOString() }],
    lightChanges: [],
    reflectionCandidates: [],
    rejectedClaims: []
  }, now);
  const merged = review.mergeReviewAnalysis(state, inputWithEvidence([]), { threadUpdates: [], observations: [], lightChanges: [], compareHighlights: [], reflectionCandidates: [] }, now);
  assert.equal(merged.observations[0].status, "invalid");
  assert.equal(merged.observations[0].dirty, true);
  assert.equal(merged.dirty, false);
  assert.deepEqual(merged.dirtySourcePaths, []);
  assert.equal(review.normalizeReviewState(merged, now).dirty, false);
});

test("rejected fingerprint 不进入下一次 active analysis", () => {
  const input = review.prepareReviewAnalysis(source(), review.createReviewState(now), now);
  const fingerprint = review.stableReviewId("observation", "change|被拒绝的观察");
  const rejectedInput = { ...input, rejectedClaims: [{ fingerprint, statement: "被拒绝的观察", rejectedAt: now.toISOString() }] };
  const result = review.validateReviewAnalysis({ observations: [{ type: "change", statement: "被拒绝的观察", evidenceIds: [input.evidenceCatalog[0].id], counterEvidenceIds: [], confidence: "medium" }] }, rejectedInput);
  assert.equal(result.observations.length, 0);
});

test("本地 fallback 不重新输出 rejected Light Change", () => {
  const current = source({
    entries: [entry("2026-08-10", 1), entry("2026-08-11", 1)],
    comparisonEntries: [entry("2026-08-03", 2), entry("2026-08-04", 2)]
  });
  const input = review.prepareReviewAnalysis(current, review.createReviewState(now), now);
  const generated = review.localReviewAnalysis(input).lightChanges[0];
  assert.ok(generated);
  const fingerprint = review.stableReviewId("change", `${generated.type}|${generated.statement.normalize("NFKC").toLocaleLowerCase()}`);
  const rejectedInput = { ...input, rejectedClaims: [{ fingerprint, statement: generated.statement, rejectedAt: now.toISOString() }] };
  assert.ok(review.localReviewAnalysis(rejectedInput).lightChanges.every((item) => item.statement !== generated.statement));
});

test("低置信 Thread 候选必须经模型确认后才能持久化", () => {
  const evidence = { id: "evidence:event:tentative", date: "2026-08-10", source: "event", recordId: "Daily/2026-08-10.md#2026-08-10", eventId: "tentative", filePath: "Daily/2026-08-10.md", sessionIndex: 0, eventIndex: 0, excerpt: "候选事项" };
  const candidate = { id: "thread-candidate-tentative", title: "候选事项", type: "other", status: "unknown", mentionEvidenceIds: [evidence.id], entityKeys: [], keywords: ["候选事项"], summary: "候选事项", score: 4, sourcePeriod: `${period.start}--${period.end}`, openWeight: 0 };
  const input = inputWithEvidence([evidence], { threadCandidates: [candidate] });
  const empty = { threadUpdates: [], observations: [], lightChanges: [], compareHighlights: [], reflectionCandidates: [] };
  assert.equal(review.mergeReviewAnalysis(review.createReviewState(now), input, empty, now).threads.length, 0);
  const confirmed = { ...empty, threadUpdates: [{ candidateId: candidate.id, title: candidate.title, type: candidate.type, status: "active", summary: candidate.summary, mentionEvidenceIds: candidate.mentionEvidenceIds }] };
  assert.equal(review.mergeReviewAnalysis(review.createReviewState(now), input, confirmed, now).threads.length, 1);
});

function candidateInput(status = "active", feedback = null) {
  const evidenceCatalog = [
    { id: "evidence:record:a:2026-07-20", date: "2026-07-20", source: "diary", recordId: "a#2026-07-20", eventId: null, filePath: "a", sessionIndex: 0, eventIndex: null, excerpt: "a" },
    { id: "evidence:record:b:2026-08-03", date: "2026-08-03", source: "diary", recordId: "b#2026-08-03", eventId: null, filePath: "b", sessionIndex: 0, eventIndex: null, excerpt: "b" },
    { id: "evidence:record:c:2026-08-17", date: "2026-08-17", source: "diary", recordId: "c#2026-08-17", eventId: null, filePath: "c", sessionIndex: 0, eventIndex: null, excerpt: "c" }
  ];
  const observation = { id: "observation-support", fingerprint: "support", type: "continuity", statement: "支持观察", period, evidenceIds: [evidenceCatalog[0].id], counterEvidenceIds: [], confidence: "medium", status, feedback, sourcePeriods: [], dirty: false, invalidReason: "", updatedAt: now.toISOString() };
  const input = inputWithEvidence(evidenceCatalog, {
    periodType: "monthly",
    period: { start: "2026-08-01", end: "2026-08-31" },
    periodKey: "2026-08-01--2026-08-31",
    comparison: { ...inputWithEvidence([]).comparison, previousPeriod: { start: "2026-07-01", end: "2026-07-31" } },
    activeThreads: [],
    evidenceCatalog,
    threadCandidates: [],
    confirmedClaims: [],
    rejectedClaims: []
  });
  return { input, observation, evidenceCatalog };
}

test("uncertain supporting Observation 不生成 Reflection Candidate", () => {
  const { input, observation, evidenceCatalog } = candidateInput("active", { value: "uncertain", updatedAt: now.toISOString() });
  const analysis = { threadUpdates: [], observations: [], lightChanges: [], compareHighlights: [], reflectionCandidates: [{ topic: "可能的长期线索", candidateType: "long_term_pattern", evidenceIds: evidenceCatalog.map((item) => item.id), supportingObservationIds: [observation.id], supportingThreadIds: [] }] };
  const merged = review.mergeReviewAnalysis({ ...review.createReviewState(now), observations: [observation], evidence: evidenceCatalog }, input, analysis, now);
  assert.equal(merged.reflectionCandidates.length, 0);
});

test("三日跨三周且跨两个 source period 的候选可以保留", () => {
  const { input, evidenceCatalog } = candidateInput();
  const analysis = { threadUpdates: [], observations: [], lightChanges: [], compareHighlights: [], reflectionCandidates: [{ topic: "跨期线索", candidateType: "long_term_pattern", evidenceIds: evidenceCatalog.map((item) => item.id), supportingObservationIds: [], supportingThreadIds: [] }] };
  const merged = review.mergeReviewAnalysis(review.createReviewState(now), input, analysis, now);
  assert.equal(merged.reflectionCandidates.length, 1);
  assert.equal(merged.reflectionCandidates[0].status, "candidate");
});

test("重新打开回顾保留首次变动时间，后续修改不会触发重载写回", () => {
  const first = review.markReviewStateDirty(review.createReviewState(now), ["Daily/first.md"], now);
  const later = new Date(now.getTime() + 123_456);
  const second = review.markReviewStateDirty(first, ["Daily/next.md"], later);
  assert.equal(second.dirtySince, now.toISOString());
  assert.equal(second.updatedAt, later.toISOString());
  const reopened = review.normalizeReviewState(JSON.parse(JSON.stringify(second)), new Date(later.getTime() + 86_400_000));
  assert.equal(JSON.stringify(reopened), JSON.stringify(second));
  assert.equal(review.normalizeReviewState({ ...second, dirtySince: "2026-08-17" }, later).dirtySince, "2026-08-17");
  for (const value of ["", null, "not a timestamp", "2026-02-30T10:00:00.000Z"]) {
    assert.equal(review.normalizeReviewState({ ...second, dirtySince: value }, later).dirtySince, second.updatedAt);
  }
  assert.equal(review.normalizeReviewState({ ...second, dirty: false, dirtySourcePaths: [] }, later).dirtySince, "");
});

test("生成期间 revision 变化时 commit 保留 dirty", () => {
  const clean = review.createReviewState(now);
  const input = review.prepareReviewAnalysis(source(), clean, now);
  const dirty = review.markReviewStateDirty(clean, ["Daily/2026-08-10.md"], now);
  const merged = review.mergeReviewAnalysis(dirty, input, { threadUpdates: [], observations: [], lightChanges: [], compareHighlights: [], reflectionCandidates: [] }, now);
  assert.equal(merged.dirty, true);
  assert.ok(merged.dirtySourcePaths.includes("Daily/2026-08-10.md"));
});

test("日记明日项允许为空和多项，兼容旧单条文本", () => {
  const entry = conversation.parseGeneratedEntry(JSON.stringify({
    diary: "今天记录了一件小事。",
    events: [],
    facets: [
      { category: "工作", summary: "完成了当天的工作记录。" },
      { category: "生活", summary: "记录了一件生活小事。" }
    ],
    insights: [],
    microAction: ["明天先花五分钟记下这件小事的后续。"],
    selfQuestion: ["这件小事里，什么最值得我继续留意？"],
    themes: ["记录"]
  }));
  assert.deepEqual(entry.microAction, ["明天先花五分钟记下这件小事的后续。"]);
  assert.deepEqual(entry.selfQuestion, ["这件小事里，什么最值得我继续留意？"]);
  const emptyEntry = { ...entry, microAction: [], selfQuestion: [] };
  assert.deepEqual(conversation.parseGeneratedEntry(JSON.stringify(emptyEntry)).microAction, []);
  const multiple = { ...entry, microAction: ["一", "二", "三"], selfQuestion: ["甲", "乙"] };
  assert.equal(conversation.parseGeneratedEntry(JSON.stringify(multiple)).microAction.length, 3);
  assert.throws(() => conversation.parseGeneratedEntry(JSON.stringify({ ...multiple, microAction: ["一", "二", "三", "四"] })), /microAction/);
  assert.throws(() => conversation.parseGeneratedEntry(JSON.stringify({ ...multiple, selfQuestion: ["甲", "乙", "丙"] })), /selfQuestion/);
});

test("日记明日项综合自定义核心问题的全部回答", () => {
  const messages = conversation.buildJournalMessages({
    entryDate: "2026-08-30",
    ratings: { mood: 3, energy: 3, stress: 3 },
    answers: [
      { question: "今天哪一刻最安静？", answer: "晚饭后收拾桌面时。", kind: "core" },
      { question: "有什么想继续观察？", answer: "我想看看早点休息会不会更轻松。", kind: "core" }
    ]
  }, "", "gentle", "", []);
  assert.match(messages[0].content, /核心问题的内容、数量和顺序都可能由用户自定义/);
  assert.match(messages[0].content, /综合本次全部问答/);
  assert.match(messages[1].content, /今天哪一刻最安静/);
  assert.match(messages[1].content, /有什么想继续观察/);
});

const narrativeEvidence = [
  { id: "evidence:event:past-1", date: "2026-08-01", source: "event", recordId: "past-1", eventId: "past-1", filePath: "Daily/2026-08-01.md", sessionIndex: 0, eventIndex: 0, excerpt: "过去第一次出现" },
  { id: "evidence:event:past-2", date: "2026-08-02", source: "event", recordId: "past-2", eventId: "past-2", filePath: "Daily/2026-08-02.md", sessionIndex: 0, eventIndex: 0, excerpt: "过去再次出现" },
  { id: "evidence:event:now-1", date: "2026-08-10", source: "event", recordId: "now-1", eventId: "now-1", filePath: "Daily/2026-08-10.md", sessionIndex: 0, eventIndex: 0, excerpt: "本周开始" },
  { id: "evidence:event:now-2", date: "2026-08-12", source: "event", recordId: "now-2", eventId: "now-2", filePath: "Daily/2026-08-12.md", sessionIndex: 0, eventIndex: 0, excerpt: "本周继续" }
];

function narrativeSource(overrides = {}) {
  return {
    period: { ...period, status: "complete" },
    stats: { days: 5, sessions: 5, mood: 3.4, energy: 3.2, stress: 2.8, themes: [{ theme: "工作", days: 3 }] },
    previousStats: { days: 4, sessions: 4, mood: 3.1, energy: 3, stress: 3.2, themes: [{ theme: "工作", days: 2 }] },
    entries: [entry("2026-08-10"), entry("2026-08-12")], weeklyMinimumDays: 5,
    reviewPreferences: { maxThemeChapters: 4, readingDensity: "balanced", topicAnalysisDepth: "concise", callbackRange: "adaptive", guidanceMode: "experiment", showAppendix: true },
    events: { records: [event("2026-08-10", 0, "本周开始", { id: "now-1", status: "ongoing" }), event("2026-08-12", 0, "本周继续", { id: "now-2", status: "planned" })] },
    comparisonEvents: { records: [event("2026-08-01", 0, "过去第一次出现", { id: "past-1" })] },
    reviewInput: { evidenceCatalog: narrativeEvidence, threadCandidates: [
      { id: "thread-main", mentionEvidenceIds: ["evidence:event:past-1", "evidence:event:now-1", "evidence:event:now-2"] },
      { id: "thread-fading", mentionEvidenceIds: ["evidence:event:past-1", "evidence:event:past-2"] }
    ] },
    ...overrides
  };
}

function narrativeRaw() {
  return JSON.stringify({
    headline: "这一周，线索有了下文", summary: "本周围绕一条持续线索展开，也保留了没有被强行归类的生活片段。",
    chapters: [{ threadId: "thread-main", role: "primary", title: "持续推进的主线", synopsis: "同一件事在本周两次出现，并与更早记录形成了明确后续。", eventSequence: [
      { date: "2026-08-10", text: "本周开始处理。", quote: "先试试看", evidenceIds: ["evidence:event:now-1"] },
      { date: "2026-08-12", text: "随后继续验证。", quote: "", evidenceIds: ["evidence:event:now-2"] }
    ], trajectory: {
      previous: { text: "更早已经出现。", evidenceIds: ["evidence:event:past-1"] },
      during: { text: "本周先开始、再继续。", evidenceIds: ["evidence:event:now-1", "evidence:event:now-2"] },
      current: { text: "周末停在继续验证。", evidenceIds: ["evidence:event:now-2"] }
    }, topicInsight: { observation: "这条主线从开始处理走到继续验证，注意力已经从是否启动转向如何判断结果。", question: "下一次记录能否出现明确的验证结果？", evidenceIds: ["evidence:event:now-1", "evidence:event:now-2"] }, meaningfulChange: { text: "本周从开始处理推进到继续验证。", evidenceIds: ["evidence:event:now-1", "evidence:event:now-2"] }, attribution: {
      judgment: "当前更支持：本周持续推进可能与把事情缩小到可验证环节有关。", confidence: "medium",
      evidence: [{ text: "先开始处理，随后进入继续验证。", evidenceIds: ["evidence:event:now-1", "evidence:event:now-2"] }],
      counterEvidence: [], alternatives: [], limitation: "目前只有一周内的两次记录，还不足以确认这是稳定规律。",
      validation: { title: "再做一次最小验证", action: "下周仍只选择一个最小环节验证。", signal: "是否再次更快进入可验证状态。", checkIn: "下周周记" }
    }, callback: { type: "continuation", confidence: "confirmed", text: "更早的事情在本周有了下文。", previousEvidenceIds: ["evidence:event:past-1"], currentEvidenceIds: ["evidence:event:now-2"] } }],
    timeHandoff: { fading: [{ threadId: "thread-fading", text: "此前话题本周未再出现。", evidenceIds: ["evidence:event:past-1", "evidence:event:past-2"] }], continuing: [{ threadId: "thread-main", text: "主线仍在发生。", evidenceIds: ["evidence:event:now-1", "evidence:event:now-2"] }], carryForward: [{ threadId: "thread-main", text: "继续观察验证结果。", evidenceIds: ["evidence:event:now-2"] }] },
    experimentLoop: { previous: null, guidance: { mode: "experiment", title: "缩小一次验证", why: "本周多次围绕验证展开。", action: "只验证一个最小环节。", signal: "是否更容易得到结果。", checkIn: "下周周记", items: [], evidenceIds: ["evidence:event:now-2"] } },
    sideNotes: [{ date: "2026-08-10", text: "一个独立片段。", quote: "", evidenceIds: ["evidence:event:now-1"] }]
  });
}

test("周记 v7 形成主题章节、历史 callback 与周末落点", () => {
  const report = conversation.parseWeeklyReport(narrativeRaw(), period, narrativeSource(), true);
  assert.equal(report.schemaVersion, 7);
  assert.equal(report.chapters.length, 1);
  assert.equal(report.chapters[0].topicInsight.evidenceDates.length, 2);
  assert.equal(report.chapters[0].callback.type, "continuation");
  assert.equal(report.chapters[0].trajectory.current.evidenceDates[0], "2026-08-12");
  assert.equal(report.timeHandoff.fading.length, 0, "单周未提及不能推断淡出");
  assert.equal(report.experimentLoop.guidance.mode, "experiment");
});

test("周记 v7 主题解读只接受同一 Thread 的跨日证据", () => {
  const raw = JSON.parse(narrativeRaw());
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(report.chapters[0].topicInsight.observation, "这条主线从开始处理走到继续验证，注意力已经从是否启动转向如何判断结果。");
  assert.deepEqual(report.chapters[0].topicInsight.evidenceDates, ["2026-08-10", "2026-08-12"]);

  raw.chapters[0].topicInsight.evidenceIds = ["evidence:event:now-1"];
  const singleDay = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(singleDay.chapters[0].topicInsight, null);
});

test("周记 v7 可关闭主题解读且不会影响章节生成", () => {
  const sourceValue = narrativeSource({ reviewPreferences: { maxThemeChapters: 4, readingDensity: "balanced", topicAnalysisDepth: "off", callbackRange: "adaptive", guidanceMode: "experiment", showAppendix: true } });
  const report = conversation.parseWeeklyReport(narrativeRaw(), period, sourceValue, true);
  assert.equal(report.chapters.length, 1);
  assert.equal(report.chapters[0].topicInsight, null);
});

test("周记保留有依据的处境猜测，不自动恢复归因或任务", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters[0].topicInsight.question = "是不是把范围缩小之后，开始处理这件事容易了一些？";
  const source = narrativeSource();
  source.reviewPreferences.guidanceMode = "none";
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, source, true);
  assert.equal(report.chapters[0].topicInsight.question, raw.chapters[0].topicInsight.question);
  assert.equal(report.chapters[0].attribution, null);
  assert.equal(report.experimentLoop.guidance, null);
  raw.chapters[0].topicInsight.evidenceIds = ["evidence:event:now-1"];
  assert.equal(conversation.parseWeeklyReport(JSON.stringify(raw), period, source, true).chapters[0].topicInsight, null);
});

test("周记 v7 丢弃带人格定性的主题解读", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters[0].topicInsight.observation = "这说明你就是一种固定人格。";
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(report.chapters[0].topicInsight, null);
});

test("周记 v7 提示词明确主题解读按需出现且不生成逐主题建议", () => {
  const sourceValue = { ...narrativeSource(), excerpts: "本周开始处理，随后继续验证。", reviewContext: "无", memoryContext: "无", narrativeMemoryContext: "" };
  const settings = { reflectionTone: "gentle", customInstructions: "", weeklyReportExperience: sourceValue.reviewPreferences };
  const messages = conversation.buildWeeklyReportMessages(sourceValue, settings);
  assert.match(messages[0].content, /否则为 null/);
  assert.match(messages[0].content, /不得写人格判断、心理诊断、确定因果或行动建议/);
  assert.match(messages[0].content, /不要求继续解释原因、设计验证或提出改进/);
});

test("周记保留事实变化，但不生成深入归因和验证", () => {
  const report = conversation.parseWeeklyReport(narrativeRaw(), period, narrativeSource(), true);
  assert.equal(report.chapters[0].meaningfulChange.text, "本周从开始处理推进到继续验证。");
  assert.equal(report.chapters[0].attribution, null);
  assert.notEqual(report.experimentLoop.guidance?.source, "attribution");
});

test("周记 v7 不把单日差异升级成周级显著变化或归因", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters[0].meaningfulChange.evidenceIds = ["evidence:event:now-1"];
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(report.chapters[0].meaningfulChange, null);
  assert.equal(report.chapters[0].attribution, null);
});

test("周记 v7 归因缺少本周支持证据时会被丢弃", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters[0].attribution.evidence = [{ text: "只有历史线索。", evidenceIds: ["evidence:event:past-1"] }];
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(report.chapters[0].meaningfulChange !== null, true);
  assert.equal(report.chapters[0].attribution, null);
});

test("周记 v7 不允许把因果解释混入变化事实", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters[0].meaningfulChange.text = "因为缩小了范围，所以本周推进更快。";
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(report.chapters[0].meaningfulChange, null);
  assert.equal(report.chapters[0].attribution, null);
});

test("周记 v7 会丢弃过度确定的因果归因", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters[0].attribution.judgment = "这证明了缩小范围就是推进变快的根本原因。";
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(report.chapters[0].meaningfulChange !== null, true);
  assert.equal(report.chapters[0].attribution, null);
});

test("周记即使收到高置信归因也不收录", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters[0].attribution.confidence = "high";
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(report.chapters[0].attribution, null);
});

test("周记 v7 在低覆盖或部分周记中不输出渐出视野", () => {
  const report = conversation.parseWeeklyReport(narrativeRaw(), period, narrativeSource({ period: { ...period, status: "partial" }, stats: { days: 2, sessions: 2 } }), true);
  assert.equal(report.timeHandoff.fading.length, 0);
});

test("只有一次发生的本周事件仍可成为唯一叙事章节候选", () => {
  const once = event("2026-08-10", 0, "一次值得记住的散步", { id: "one-off", status: "occurred", type: "experience", arguments: [] });
  const prepared = review.prepareReviewAnalysis(source({ events: { records: [once] }, comparisonEvents: { records: [] } }), review.createReviewState(now), now);
  assert.equal(prepared.threadCandidates.length, 1);
  assert.equal(prepared.threadCandidates[0].title, "一次值得记住的散步");
});

test("已有持续主线时仍保留一次性生活事件候选", () => {
  const records = [
    event("2026-08-10", 0, "持续推进心迹", { id: "repeat-a", status: "occurred" }),
    event("2026-08-12", 0, "持续推进心迹", { id: "repeat-b", status: "occurred" }),
    event("2026-08-11", 0, "一次值得记住的散步", { id: "one-off-with-thread", status: "occurred", type: "experience", arguments: [] })
  ];
  const prepared = review.prepareReviewAnalysis(source({ events: { records }, comparisonEvents: { records: [] } }), review.createReviewState(now), now);
  assert.ok(prepared.threadCandidates.some((item) => item.title === "持续推进心迹"));
  assert.ok(prepared.threadCandidates.some((item) => item.title === "一次值得记住的散步"));
});

test("周记 v7 不接受 Thread 之外的 Evidence 作为 callback 关系", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters[0].callback.previousEvidenceIds = ["evidence:event:past-2"];
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(report.chapters[0].callback, null);
});

test("周记 v7 按配置快照限制主题章节数量", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters = [raw.chapters[0], { ...raw.chapters[0], title: "第二条线索" }, { ...raw.chapters[0], title: "第三条线索" }];
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource({ reviewPreferences: { maxThemeChapters: 2, readingDensity: "balanced", topicAnalysisDepth: "concise", callbackRange: "adaptive", guidanceMode: "experiment", showAppendix: true } }), true);
  assert.equal(report.chapters.length, 2);
});

test("周记 v7 不再按事件覆盖配额强行填充侧记", () => {
  const extraEvidence = Array.from({ length: 16 }, (_, index) => ({
    id: `evidence:event:extra-${index}`,
    date: `2026-08-${String(10 + index % 7).padStart(2, "0")}`,
    source: "event",
    recordId: `extra-${index}`,
    eventId: `extra-${index}`,
    filePath: `Daily/extra-${index}.md`,
    sessionIndex: 0,
    eventIndex: index,
    excerpt: `独立生活片段 ${index + 1}`
  }));
  const extraRecords = extraEvidence.map((item, index) => event(item.date, index, `独立生活片段 ${index + 1}`, { id: item.eventId, status: "occurred", type: "experience", arguments: [] }));
  const sourceValue = narrativeSource({
    events: { records: [event("2026-08-10", 0, "本周开始", { id: "now-1", status: "ongoing" }), event("2026-08-12", 0, "本周继续", { id: "now-2", status: "planned" }), ...extraRecords] },
    reviewInput: {
      evidenceCatalog: [...narrativeEvidence, ...extraEvidence],
      threadCandidates: [
        { id: "thread-main", mentionEvidenceIds: ["evidence:event:past-1", "evidence:event:now-1", "evidence:event:now-2"] },
        { id: "thread-fading", mentionEvidenceIds: ["evidence:event:past-1", "evidence:event:past-2"] }
      ]
    }
  });
  const report = conversation.parseWeeklyReport(narrativeRaw(), period, sourceValue, true);
  assert.equal(report.coverage.availableEventCount, 18);
  assert.equal(report.coverage.narrativeEventCount, 2);
  assert.equal(report.coverage.autoSideNotes, 0);
  assert.equal(report.sideNotes.length, 1);
});

test("Review State 拒绝旧版，当前格式可登记和采纳周记小实验", () => {
  const legacy = { ...review.createReviewState(now), schemaVersion: 1 };
  delete legacy.narrativeCallbacks;
  delete legacy.experiments;
  assert.throws(() => review.normalizeReviewState(legacy, now), /格式无效/);
  let state = review.normalizeReviewState(review.createReviewState(now), now);
  const report = conversation.parseWeeklyReport(narrativeRaw(), period, narrativeSource(), true);
  state = review.registerWeeklyNarrative(state, report, period, now);
  const experimentId = report.experimentLoop.guidance.id;
  assert.equal(state.experiments.find((item) => item.id === experimentId)?.decision, "pending");
  state = review.narrativeFeedback(state, "experiment", experimentId, "adopted", now);
  assert.equal(state.experiments.find((item) => item.id === experimentId)?.decision, "adopted");
  assert.match(review.narrativeMemoryContext(state, { start: "2026-08-17", end: "2026-08-23" }), /最近采纳的小实验/);
});


test("周记归因可以被用户三态校准并进入后续叙事记忆", () => {
  let state = review.createReviewState(now);
  const report = conversation.parseWeeklyReport(narrativeRaw(), period, narrativeSource(), true);
  state = review.registerWeeklyNarrative(state, report, period, now);
  // Saved current-format reports may still contain an existing attribution; feedback remains editable.
  report.chapters[0].attribution = { id: "existing-attribution", judgment: "用户此前保存的判断", evidenceIds: ["evidence:event:now-1"], evidenceDates: ["2026-08-10"], confidence: "low" };
  state = review.registerWeeklyNarrative(state, report, period, now);
  const attributionId = report.chapters[0].attribution.id;
  assert.ok(attributionId);
  assert.equal(state.narrativeAttributions.find((item) => item.id === attributionId)?.feedback, null);
  state = review.narrativeFeedback(state, "attribution", attributionId, "rejected", now);
  assert.equal(state.narrativeAttributions.find((item) => item.id === attributionId)?.feedback?.value, "rejected");
  assert.match(review.narrativeMemoryContext(state, { start: "2026-08-17", end: "2026-08-23" }), /反馈:rejected/);
});

test("周记新稿省略重复过程，允许解释无实验且核验引文与日期", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.chapters[0].attribution.validation = null;
  raw.experimentLoop.guidance = null;
  raw.chapters[0].eventSequence[0].date = "2026-08-16";
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource(), true);
  assert.equal(report.chapters[0].trajectory.during, undefined);
  assert.equal(report.chapters[0].attribution, null);
  assert.equal(report.experimentLoop.guidance, null);
  assert.equal(report.chapters[0].eventSequence[0].quote, "");
  assert.equal(report.chapters[0].eventSequence[0].date, "2026-08-10");
  const sourceValue = narrativeSource();
  sourceValue.events.records[0].traces = [{ kind: "thought", evidence: "我想先试试看，明天再继续。" }];
  const unverified = conversation.parseWeeklyReport(narrativeRaw(), period, sourceValue, true);
  assert.equal(unverified.chapters[0].eventSequence[0].quote, "");
  sourceValue.answerTextsByDate = new Map([["2026-08-10", ["我想先试试看，明天再继续。"]]]);
  const verified = conversation.parseWeeklyReport(narrativeRaw(), period, sourceValue, true);
  assert.equal(verified.chapters[0].eventSequence[0].quote, "先试试看");
});

test("上期请假接到本期获批，不重复带到下周；沉默不判结束", () => {
  const sourceValue = narrativeSource();
  sourceValue.previousHandoff = [{ text: "下周请假", evidenceIds: ["evidence:event:past-1"] }, { text: "另一个计划", evidenceIds: ["evidence:event:past-2"] }];
  sourceValue.events.records[1].status = "resolved";
  sourceValue.events.records[1].title = "请假获批，假条签好";
  const raw = JSON.parse(narrativeRaw());
  raw.timeHandoff.resolved = [{ text: "上周计划请的假已获批", evidenceIds: ["evidence:event:past-1", "evidence:event:now-2"] }];
  raw.timeHandoff.closed = [{ text: "另一计划放弃了", evidenceIds: ["evidence:event:past-2"] }];
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, sourceValue, true);
  assert.equal(report.timeHandoff.resolved.length, 1);
  assert.equal(report.timeHandoff.carryForward.length, 0);
  assert.equal(report.timeHandoff.closed.length, 0);
  assert.equal(report.timeHandoff.unconfirmed.length, 1);
  assert.match(report.timeHandoff.unconfirmed[0].text, /另一个计划/);
  sourceValue.events.records[1].status = "planned";
  sourceValue.events.records[1].title = "计划完成请假，尚未获批";
  assert.equal(conversation.parseWeeklyReport(JSON.stringify(raw), period, sourceValue, true).timeHandoff.resolved.length, 0);
});

test("持续实验遗漏交接时由明确进行中证据补回", () => {
  const sourceValue = narrativeSource();
  sourceValue.events.records[1].status = "ongoing";
  const raw = JSON.parse(narrativeRaw());
  raw.timeHandoff = {};
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, sourceValue, true);
  assert.equal(report.timeHandoff.continuing.length, 1);
  assert.equal(report.timeHandoff.unconfirmed.length, 0);
});

test("周记短引用能还原原始证据，未知引用仍被拒绝", () => {
  const sourceValue = narrativeSource();
  let raw = narrativeRaw();
  sourceValue.reviewInput.evidenceCatalog.forEach((item, index) => { raw = raw.split(item.id).join(`E${String(index + 1).padStart(3, "0")}`); });
  sourceValue.reviewInput.threadCandidates.forEach((item, index) => { raw = raw.split(item.id).join(`T${String(index + 1).padStart(3, "0")}`); });
  const report = conversation.parseWeeklyReport(raw, period, sourceValue, true);
  assert.ok(report.chapters[0].eventSequence[0].evidenceIds.includes("evidence:event:now-1"));
  assert.equal(report.chapters[0].threadId, "thread-main");
  const invalid = JSON.parse(raw);
  invalid.timeHandoff.resolved = [{ text: "已完成", evidenceIds: ["E9999"] }];
  assert.throws(() => conversation.parseWeeklyReport(JSON.stringify(invalid), period, sourceValue, true), /不存在的 Evidence/);
});

process.stdout.write("Review engine checks passed (41 cases).\n");

test("日记按内容去重，同类不同事实合并，先去重再校验数量", () => {
  const facet = (category, summary) => ({ category, summary });
  const daily = {
    diary: "当天原文。", events: [],
    facets: [
      facet("工作", "上午改完方案。"), facet("工作", "上午改完方案。"),
      facet("进展", "上午 改完方案！"), facet("工　作：", "下午交了方案"),
      facet("运动", "跑了３公里"), facet("健康", "跑了3公里。"),
      facet("计划", "明天去跑步"), facet("变化", "明天不去跑步"),
      facet("里程", "跑了3.5公里"), facet("晚间", "晚上改完方案。")
    ],
    insights: ["今天很开心。", "今天很开心！", "今天很开心", "还有点累。"],
    microAction: ["写方案", "写方案。", "写 方案", "交方案"],
    selfQuestion: ["想试试吗？", "想试试吗?", "再想想吗？"],
    themes: ["工作", "工作", "工作", "工作", "工作", "生活"]
  };
  const entry = conversation.parseGeneratedEntry(JSON.stringify(daily));
  assert.deepEqual(entry.facets, [
    facet("工作", "上午改完方案。下午交了方案"), facet("运动", "跑了３公里"),
    ...daily.facets.slice(6)
  ]);
  assert.deepEqual(entry.insights, ["今天很开心。", "还有点累。"]);
  assert.deepEqual(entry.microAction, ["写方案", "交方案"]);
  assert.deepEqual(entry.selfQuestion, ["想试试吗？", "再想想吗？"]);
  assert.deepEqual(entry.themes, ["工作", "生活"]);
  assert.deepEqual(conversation.parseGeneratedEntry(entry), entry);
  const extended = facet("生活", "今天吃了饭。晚上散了步。");
  assert.deepEqual(conversation.parseGeneratedEntry({ ...daily, facets: [facet("散步", "晚上散了步"), extended] }).facets, [extended]);
  assert.throws(() => conversation.parseGeneratedEntry({ ...daily, facets: Array.from({ length: 9 }, (_, i) => facet("类" + i, "事" + i)) }), /最多 8/);
  assert.throws(() => conversation.parseGeneratedEntry({ ...daily, facets: [...daily.facets, facet("工作", "")] }), /summary/);
});

test("同日事件只合并重复记录，保留不同人物、状态和日期的经历", () => {
  const person = name => ({ role: "participant", entity: { kind: "person", name } });
  const walk = { type: "action", status: "occurred", title: "散步", summary: "一起散步。", arguments: [person("我"), person("小王")] };
  const duplicate = { ...walk, arguments: [...walk.arguments].reverse(), summary: "一起散步" };
  const events = [walk, duplicate, { ...walk, status: "planned" }, { ...walk, arguments: [person("我"), person("小李")] }];
  const daily = { diary: "散步", facets: [], events, insights: [], themes: ["运动"] };
  assert.equal(conversation.parseGeneratedEntry(daily).events.length, 3);
  assert.equal(conversation.parseGeneratedEntry({ ...daily, events: Array(21).fill(walk) }).events.length, 1);
  assert.equal(conversation.validateEvents([walk, duplicate]).length, 2, "已保存事件不改序号");
  const sessions = ["2026-09-01", "2026-09-02"].map(date => ({ date, time: "20:00", sessionIndex: 0, id: date + "#0", events: [walk, duplicate] }));
  assert.deepEqual(conversation.parseEventBackfill({ sessions }, sessions).map(result => result.events.length), [1, 1]);
});

test("日记允许零个或一个切片，保留多条行动与问题", () => {
  const daily = { diary: "晚饭后散步，记得风很凉。", events: [], facets: [], insights: [], microAction: ["回复朋友", "带书出门"], selfQuestion: ["还想记住哪一刻？", "想和谁聊聊？"], themes: ["生活"] };
  assert.equal(conversation.parseGeneratedEntry(JSON.stringify(daily)).facets.length, 0);
  daily.facets = [{ category: "生活", summary: "晚饭后散步，风很凉。" }];
  const result = conversation.parseGeneratedEntry(JSON.stringify(daily));
  assert.equal(result.facets.length, 1);
  assert.equal(result.microAction.length, 2);
  assert.equal(result.selfQuestion.length, 2);
});

test("周记默认自然收束，忽略模型新增建议但保留已有尝试的后续", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.experimentLoop.previous = { experimentId: "accepted-earlier", status: "observed", observation: "这周记下了尝试后的体验。", evidenceIds: ["evidence:event:now-1"] };
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, narrativeSource({ reviewPreferences: {} }), true);
  assert.equal(report.preferencesSnapshot.guidanceMode, "none");
  assert.equal(report.experimentLoop.guidance, null);
  assert.equal(report.chapters[0].attribution, null);
  assert.equal(report.experimentLoop.previous.experimentId, "accepted-earlier");
});

test("没有长期 Thread 的平静生活可独立成章，仍严格核验证据", () => {
  const raw = JSON.parse(narrativeRaw());
  raw.headline = "散步、闲聊和读书的一周";
  const chapter = raw.chapters[0];
  chapter.threadId = "";
  chapter.title = "晚饭后的散步";
  chapter.synopsis = "两天走到同一条河边，和朋友慢慢聊天。";
  chapter.attribution = null; chapter.meaningfulChange = null; chapter.callback = null;
  chapter.trajectory.previous = null;
  const sourceValue = narrativeSource({ reviewInput: { evidenceCatalog: narrativeEvidence, threadCandidates: [] }, reviewPreferences: {} });
  const report = conversation.parseWeeklyReport(JSON.stringify(raw), period, sourceValue, true);
  assert.equal(report.chapters.length, 1);
  assert.equal(report.chapters[0].threadId, "");
  assert.equal(report.chapters[0].title, chapter.title);
  raw.chapters[0].eventSequence[0].evidenceIds = ["nonexistent"];
  assert.throws(() => conversation.parseWeeklyReport(JSON.stringify(raw), period, sourceValue, true), /不存在的 Evidence/);
});
