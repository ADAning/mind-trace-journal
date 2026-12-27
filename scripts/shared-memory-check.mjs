import assert from 'node:assert/strict';
import { loadWeeklyTestModule } from './weekly-test-runtime.mjs';
const m = await loadWeeklyTestModule('src/shared-memory.ts');
const review = await loadWeeklyTestModule('src/review-engine.ts');
const date = '2026-10-27';
const events = [
  { id: 'old', date: '2026-08-01', filePath: 'old.md', sessionIndex: 0, eventIndex: 0, title: '准备技术分享', summary: '暂时不想分享，成果还不成熟', status: 'planned', type: 'intention', elements: [{ kind: 'project', name: '技术分享' }] },
  { id: 'recent', date: '2026-10-20', filePath: 'recent.md', sessionIndex: 0, eventIndex: 0, title: '技术分享', summary: '主动报名分享成果', status: 'occurred', type: 'action', elements: [{ kind: 'project', name: '技术分享' }] },
  { id: 'future', date: '2026-11-01', filePath: 'future.md', sessionIndex: 0, eventIndex: 0, title: '分享完成', summary: '完成了技术分享', status: 'resolved', elements: [] }
];
const snapshot = { eventRecords: events, entries: events.map(e => ({ id: e.id, date: e.date, filePath: e.filePath, sessionIndex: 0, diary: e.summary, mood: 3, energy: 3, stress: 3, themes: ['技术分享'], microAction: e.id === 'recent' ? ['准备演示材料'] : [], selfQuestion: e.id === 'recent' ? ['我为什么现在愿意分享了？'] : [] })), ignoredFiles: 0 };
const legacy = { groups: [], followups: [] };
const state = review.createReviewState(new Date(2026, 9, 27));
const base = m.projectMemory(snapshot, legacy, state, [], date);
assert.ok(!base.some(i => i.sources.some(s => s.date > date)), 'future evidence is excluded');
assert.ok(base.some(i => i.kind === 'commitment' && i.text === '准备演示材料'));
assert.ok(base.some(i => i.kind === 'question' && i.text.includes('为什么')));
const query = { purpose: 'history', text: '技术分享', asOf: date, recentDays: 28, historyDays: 365, limit: 8 };
const found = m.queryMemory(base, snapshot, query);
assert.ok(found.recent.some(i => i.id === 'event:recent'));
assert.ok(found.baseline.some(i => i.id === 'event:old'), 'older relevant memory has its own budget');
assert.equal(found.coverage.recentDays, 1);
assert.equal(found.coverage.baselineDays, 1);
assert.equal(m.queryMemory(base, snapshot, { ...query, text: '完全无关的量子卫星' }).items.length, 0);
assert.throws(() => m.queryMemory(base, snapshot, { ...query, asOf: 'bad' }), /日期/);
const empty = m.normalizeSharedMemory(null);
const old = base.find(i => i.id === 'event:old');
const changed = m.reviseMemory(empty, old, { text: '已完成这次分享', status: 'resolved', note: '由我确认' }, 0, new Date(2026, 9, 27, 12));
assert.equal(m.applyMemoryRevisions(base, changed, date).find(i => i.id === old.id).status, 'resolved');
assert.equal(m.applyMemoryRevisions(base, changed, '2026-10-26').find(i => i.id === old.id).status, 'active', 'later edits cannot leak into earlier queries');
assert.throws(() => m.reviseMemory(changed, old, { text: 'another edit', status: 'active' }, 0), /另一个窗口/);
const editedSnapshot = structuredClone(snapshot); editedSnapshot.eventRecords[0].summary = '改了原日记';
const edited = m.projectMemory(editedSnapshot, legacy, state, [], date);
const stale = m.applyMemoryRevisions(edited, changed, date).find(i => i.id === old.id);
assert.equal(stale.status, 'needs-review');
assert.ok(!m.queryMemory(m.applyMemoryRevisions(edited, changed, date), snapshot, query).items.some(i => i.id === old.id));
const missing = m.applyMemoryRevisions(base.filter(i => i.id !== old.id), changed, date).find(i => i.id === old.id);
assert.equal(missing.status, 'needs-review', 'orphan revisions remain inspectable, never active');
assert.equal(changed.revisions.length, 1);
assert.equal(m.normalizeSharedMemory(JSON.parse(JSON.stringify(changed))).revisions.length, 1);
const restored = m.reviseMemory(changed, old, { text: old.text, status: old.status }, 1, new Date(2026, 9, 27, 13));
assert.equal(m.applyMemoryRevisions(base, restored, date).find(i => i.id === old.id).text, old.text);
assert.equal(restored.revisions.length, 2, 'undo is a revision, not deletion');
const completed = m.projectMemory(snapshot, { ...legacy, followups: [{ eventId: 'old', outcomeId: 'recent', status: 'resolved', date: '2026-10-21' }] }, state, [], date);
assert.equal(completed.find(i => i.id === old.id).status, 'resolved');
const ended = { ...snapshot, eventRecords: events.map(e => e.id === 'recent' ? { ...e, type: 'decision', status: 'resolved' } : e) };
const withResult = m.projectMemory(ended, { ...legacy, followups: [{ eventId: 'old', outcomeId: 'recent', status: 'resolved', date: '2026-10-21' }] }, state, [], date);
const resultQuery = m.queryMemory(withResult, ended, query);
assert.equal(withResult.find(i => i.id === 'event:recent').kind, 'experience');
assert.ok(resultQuery.blockedEvidenceIds.includes('evidence:event:old'), 'do not repeat an old commitment');
assert.ok(!resultQuery.blockedEvidenceIds.includes('evidence:event:recent'), 'retain the decision that ended it');
assert.equal(m.projectMemory(snapshot, { ...legacy, followups: [{ eventId: 'old', outcomeId: 'future', status: 'resolved', date: '2026-10-21' }] }, state, [], date).find(i => i.id === old.id).status, 'active');
state.evidence = review.buildReviewEvidence({ period: { type: 'weekly', start: '2026-08-01', end: date }, entries: snapshot.entries, events: { records: events } });
state.observations = [{ id: 'claim', statement: '可能更愿意技术分享', period: { start: '2026-08-01', end: '2026-10-20' }, evidenceIds: ['evidence:event:old', 'evidence:event:recent'], counterEvidenceIds: [], updatedAt: '2026-10-21T01:00:00Z', feedback: null, status: 'active', dirty: false }];
assert.equal(m.projectMemory(snapshot, legacy, state, [], date).find(i => i.id === 'review:claim').hypothesis, true);
assert.equal(m.projectMemory(editedSnapshot, legacy, state, [], date).find(i => i.id === 'review:claim').status, 'needs-review');
assert.ok(!m.projectMemory(snapshot, legacy, state, [], '2026-10-20').some(i => i.id === 'review:claim'), 'later-generated hypotheses excluded');
state.observations[0].counterEvidenceIds = ['missing'];
assert.equal(m.projectMemory(snapshot, legacy, state, [], date).find(i => i.id === 'review:claim').status, 'needs-review', 'missing counter evidence invalidates conclusion too');
assert.match(m.memoryContext(found), /提及次数不代表实际行为次数/);
process.stdout.write('Shared memory: source projection, cross-period retrieval, questions/actions, temporal edits, closure, rollback history, stale/missing evidence, hypotheses and coverage passed.\n');

// Dependencies are editable, versioned, and invalidated if either side of a comparison disappears.
const hypothesis = m.projectMemory(snapshot, legacy, { ...state, observations: [{ ...state.observations[0], counterEvidenceIds: [] }] }, [], date).find(i => i.id === 'review:claim');
const linkedRevision = m.reviseMemory(empty, hypothesis, { text: hypothesis.text, status: 'active', supportIds: ['event:recent'], counterIds: ['event:old'] }, 0, new Date(2026,9,27,12), base);
const linkedBase = [...base, hypothesis];
const linkedItem = m.applyMemoryRevisions(linkedBase, linkedRevision, date).find(i => i.id === hypothesis.id);
assert.equal(linkedItem.counterSources[0].id, 'event:old');
assert.equal(linkedItem.sources.length, 1);
assert.equal(m.applyMemoryRevisions([...edited, hypothesis], linkedRevision, date).find(i => i.id === hypothesis.id).status, 'needs-review');
assert.throws(() => m.reviseMemory(empty, hypothesis, { text: hypothesis.text, status: 'active', supportIds: ['event:recent'], counterIds: ['event:recent'] }, 0, new Date(2026,9,27), base), /同时/);
const splitRevision = m.reviseMemory(linkedRevision, hypothesis, { text: hypothesis.text, status: 'active', supportIds: ['event:recent'], counterIds: [] }, 1, new Date(2026,9,27,13), base);
assert.equal(m.applyMemoryRevisions(linkedBase, splitRevision, date).find(i => i.id === hypothesis.id).counterSources.length, 0);
assert.equal(m.normalizeSharedMemory({ version: 1, revisions: [{ ...linkedRevision.revisions[0], original: { id: hypothesis.id, fingerprint: 'bad', sources: [] } }] }).revisions.length, 0, 'malformed persisted revisions cannot crash projection');
const corrected = m.applyMemoryRevisions(linkedBase, changed, date);
assert.equal(corrected.find(i => i.id === hypothesis.id).status, 'needs-review', 'correction propagates to derived observations');
assert.equal(m.applyMemoryRevisions(linkedBase, restored, date).find(i => i.id === hypothesis.id).status, 'active', 'undo restores dependency eligibility');
assert.ok(found.reviewEvidence.some(e => e.id === 'evidence:event:old'));
process.stdout.write('Shared memory maintenance: support/counter links, split, dependency propagation, malformed persistence and canonical evidence passed.\n');

// Exercise the real host methods: shared reader, lock checks, serialized editing, disk failure rollback.
const Plugin = (await loadWeeklyTestModule('src/main.ts')).default;
const host = new Plugin();
host.app = { vault: { getMarkdownFiles: () => [] }, metadataCache: { getFileCache: () => null } };
host.assertOperational = () => {};
host.isPrivacyUnlocked = () => true;
host.historyIndex = { load: async () => snapshot };
host.longMemory = legacy;
host.preferences = [];
host.reviewState = state;
host.sharedMemory = m.normalizeSharedMemory(null);
host.persist = async () => {};
const hostData = await host.sharedMemorySnapshot(date);
assert.ok(hostData.items.length);
host.isPrivacyUnlocked = () => false;
await assert.rejects(host.sharedMemorySnapshot(date), /解锁/);
host.isPrivacyUnlocked = () => true;
host.sharedMemorySnapshot = async () => ({ base, items: base, snapshot, revision: host.sharedMemory.revision });
host.persist = async () => { throw new Error('disk unavailable'); };
await assert.rejects(host.reviseSharedMemory(old, { text: '更正', status: 'confirmed' }, 0), /disk unavailable/);
assert.equal(host.sharedMemory.revision, 0, 'failed disk write rolls back memory state');
host.persist = async () => {};
const concurrent = await Promise.allSettled([
  host.reviseSharedMemory(old, { text: '完成分享', status: 'resolved' }, 0),
  host.reviseSharedMemory(old, { text: '另一个编辑', status: 'active' }, 0)
]);
assert.equal(concurrent.filter(r => r.status === 'fulfilled').length, 1);
assert.equal(host.sharedMemory.revision, 1);
const linkedHost = new Plugin(); linkedHost.assertOperational = () => {}; linkedHost.isPrivacyUnlocked = () => true;
let locked = false;
linkedHost.historyIndex = { load: async () => { locked = true; return snapshot; } };
linkedHost.isPrivacyUnlocked = () => !locked;
await assert.rejects(linkedHost.sharedMemorySnapshot(date), /解锁/, 'lock during index loading prevents access');
process.stdout.write('Shared memory host: privacy during reads, failed-save rollback and concurrent edits passed.\n');

// Behavioral comparisons use recorded-day denominators and remain hypotheses.
const behaviorEvents = [1,2].map(n => ({ ...events[1], id: 'before-'+n, date: '2026-08-0'+n }));
behaviorEvents.push(...[20,21,22].map(n => ({ ...events[1], id: 'now-'+n, date: '2026-10-'+n })));
const behaviorSnapshot = { eventRecords: behaviorEvents, entries: [...Array.from({length:10}, (_,i) => ({date:'2026-08-'+String(i+1).padStart(2,'0')})), ...[20,21,22].map(n => ({date:'2026-10-'+n}))] };
// Give every day a unique source identity just as the actual index does.
behaviorSnapshot.entries = behaviorSnapshot.entries.map(e => ({...e,id:e.date,filePath:e.date+'.md',diary:'测试日记',sessionIndex:0,themes:[]}));
const comparisons = m.projectMemory(behaviorSnapshot, legacy, review.createReviewState(new Date()), [], date);
const behavior = comparisons.find(i => i.id.startsWith('comparison:behavior:'));
assert.ok(behavior?.hypothesis);
assert.match(behavior.text,/较早 10 个记录日中有 2 天/);
assert.match(behavior.text,/不能据此认定实际行为频率变化/);
const retained = m.reviseMemory(empty, behavior, { text: behavior.text, status: 'confirmed' }, 0, new Date(2026,9,27), comparisons);
const aged = m.projectMemory(behaviorSnapshot, legacy, state, [], '2027-02-01');
assert.equal(m.applyMemoryRevisions(aged, retained, '2027-02-01').find(i => i.id === behavior.id).status, 'confirmed', 'confirmed comparisons survive the rolling generation window');
process.stdout.write('Behavior memory: distinct-day coverage, tentative frequency comparison and retained reviewed history passed.\n');

const preferences = [{text:'不要每天给建议', date:'2026-10-27'}];
const prefBase = m.projectMemory(snapshot, legacy, state, preferences, date);
const prefOnly = m.queryMemory(prefBase, snapshot, { ...query, purpose:'journal', preferencesOnly:true });
assert.ok(prefOnly.items.length && prefOnly.items.every(i=>i.kind==='preference'));
assert.equal(prefOnly.reviewEvidence.length,0);
assert.equal(prefOnly.coverage.recentDays,0);
const todayExcluded = m.queryMemory(prefBase, snapshot, { ...query, purpose:'journal', beforeDate:'2026-10-20' });
assert.ok(todayExcluded.items.every(i=>i.sources.every(s=>s.date<'2026-10-20')));
host.assertSharedMemoryCurrent({revision:host.sharedMemory.revision});
assert.throws(()=>host.assertSharedMemoryCurrent({revision:0}),/生成期间记忆已更新/);
process.stdout.write('Consumer controls: disabled diary history keeps preferences, same-day records excluded and stale generation rejected.\n');

// New report observations and adopted mirror attempts share the same maintenance pipeline.
const documents = await loadWeeklyTestModule('src/document-memory.ts');
const reportEvents = events.slice(0, 2).map((e, i) => ({ ...e, date: i ? '2026-10-20' : '2026-10-01' }));
const reportSnapshot = { ...snapshot, eventRecords: reportEvents, entries: snapshot.entries.slice(0, 2).map((e, i) => ({ ...e, date: reportEvents[i].date })) };
const reportBase = m.projectMemory(reportSnapshot, legacy, state, [], '2026-11-04');
const eventKey = e => JSON.stringify([e.date, e.time ?? '', e.title, e.summary]);
const reportDocs = [
  { path: 'monthly.md', generatedAt: '2026-11-01T08:00:00Z', report: { noticings: [{ text: '记录中表达分享的意愿有变化。', explanation: '可能与成果成熟有关。', alternative: '也可能与听众不同有关。', uncertainty: '需要更多情境记录。', evidenceKeys: reportEvents.map(eventKey) }] } },
  { path: 'weekly.md', generatedAt: '2026-10-22T08:00:00Z', report: { eventSnapshot: { records: reportEvents }, chapters: [{ topicInsight: { observation: '这次主动报名。', question: '是否与准备有关？', evidenceIds: ['evidence:event:recent'] } }] } },
  { path: 'mirror.md', generatedAt: '2026-10-23T08:00:00Z', mirror: { inquiry: { id: 'question-a', attempts: [{ id: 'attempt-a', action: '准备技术分享', signal: '表达是否顺畅', startedAt: '2026-10-23T09:00:00Z', reviewedAt: '2026-11-02T09:00:00Z', status: 'reviewed', outcome: '试了一次，表达更顺畅。' }] }, analysis: { mirror: { suggestions: [{ action: '未采纳建议' }] } } } }
];
const projected = documents.projectDocumentMemory(reportDocs, reportSnapshot, reportBase, '2026-11-04');
assert.equal(projected.filter(i => i.kind === 'observation').length, 2);
assert.ok(projected.filter(i => i.kind === 'observation').every(i => i.status === 'active' && i.hypothesis));
assert.match(projected.find(i => i.id.includes('monthly')).text, /其他解释与例外/);
assert.equal(projected.find(i => i.kind === 'experiment').status, 'resolved');
assert.match(projected.find(i => i.kind === 'experiment').text, /试了一次/);
assert.ok(!projected.some(i => i.text.includes('未采纳建议')));
const historicalProjection = documents.projectDocumentMemory(reportDocs, reportSnapshot, reportBase, '2026-10-25');
assert.ok(!historicalProjection.some(i => i.id.includes('monthly')), 'later interpretation is not retroactive knowledge');
assert.equal(historicalProjection.find(i => i.kind === 'experiment').status, 'active');
assert.doesNotMatch(historicalProjection.find(i => i.kind === 'experiment').text, /试了一次/);
const changedSnapshot = { ...reportSnapshot, eventRecords: reportEvents.map(e => ({ ...e, summary: '已经更正' })) };
const changedProjection = documents.projectDocumentMemory(reportDocs, changedSnapshot, reportBase, '2026-11-04');
assert.ok(changedProjection.filter(i => i.kind === 'observation').every(i => i.status === 'needs-review'));
const month = projected.find(i => i.id.includes('monthly'));
const revisedMonth = m.reviseMemory(m.normalizeSharedMemory(null), month, { text: '不能说明意愿发生变化。', status: 'rejected' }, 0, new Date('2026-11-04T08:00:00Z'), [...reportBase, ...projected]);
const revisedBase = m.applyMemoryRevisions([...reportBase, ...projected], revisedMonth, '2026-11-04');
const connected = m.queryMemory(revisedBase, reportSnapshot, { ...query, asOf: '2026-11-04', requiredIds: ['evidence:event:recent'] });
assert.ok(connected.constraints.some(i => i.id === month.id && i.status === 'rejected'));
const protectedItems = Array.from({ length: 30 }, (_, i) => ({ ...old, id: `required-${i}`, text: '已结束', status: 'resolved', revision: `revision-${i}`, relatedIds: [], sources: [{ ...old.sources[0], id: `required-${i}` }] }));
const protectedResult = m.queryMemory(protectedItems, snapshot, { ...query, text: '完全无关', requiredIds: protectedItems.map(i => i.id), limit: 4 });
assert.equal(protectedResult.constraints.length, 30, 'linked corrections do not compete for the 20 optional constraint slots');
const periodRecall = m.queryMemory(reportBase, reportSnapshot, { ...query, purpose: 'monthly', asOf: '2026-10-31', currentPeriodStart: '2026-10-01' });
assert.ok(!periodRecall.items.some(i => i.origin === 'journal' && i.kind === 'experience'));
assert.ok(found.items.filter(i => i.kind === 'experience').every(i => !i.id.startsWith('diary:')), 'event and containing diary are not duplicate candidates');
const attemptMemory = projected.find(i => i.kind === 'experiment');
const revisedAttempt = m.reviseMemory(m.normalizeSharedMemory(null), attemptMemory, { text: '决定先暂停这个尝试。', status: 'paused' }, 0, new Date('2026-11-04T08:00:00Z'), [...reportBase, ...projected]);
assert.equal(m.applyMemoryRevisions([...reportBase, ...projected], revisedAttempt, '2026-11-04').find(i => i.id === attemptMemory.id).status, 'paused');
process.stdout.write('Document memory: observations, alternatives, adopted results, historical cutoff, source invalidation, required corrections and deduplication passed.\n');
const sanitized = documents.applyReportMemoryConstraints([{ filePath: 'monthly.md', report: reportDocs[0].report }], connected);
assert.equal(sanitized[0].report.noticings.length, 0, 'a rejected explanation is removed from raw report context too');
assert.ok(!connected.blockedEvidenceIds.includes('evidence:event:recent'), 'rejecting interpretation must not reject its underlying event');
const revisedWithSource = m.reviseMemory(m.normalizeSharedMemory(null), attemptMemory, { text: '暂时停止', status: 'paused', supportIds: attemptMemory.sources.map(s => s.id), counterIds: [] }, 0, new Date('2026-11-04T08:00:00Z'), [...reportBase, ...projected]);
assert.equal(m.applyMemoryRevisions([...reportBase, ...projected], revisedWithSource, '2026-11-04').find(i => i.id === attemptMemory.id).status, 'paused');
assert.ok(projected.find(i => i.id.includes('monthly')).relatedIds.includes('document:weekly.md:week:0'), 'shared evidence links observations without claiming they are independent confirmations');
