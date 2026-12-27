import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { loadWeeklyTestModule, TestFile, TestFolder } from "./weekly-test-runtime.mjs";
const life = await loadWeeklyTestModule("src/life-review.ts");
const storage = await loadWeeklyTestModule("src/weekly-report.ts");
const reader = await loadWeeklyTestModule("src/saved-weekly-report-view.ts");
const journal = await loadWeeklyTestModule("src/saved-journal.ts");
const conversation = await loadWeeklyTestModule("src/conversation.ts");
const period = { type: "monthly", start: "2026-09-01", end: "2026-09-30", status: "complete" };
const records = ["2026-09-18", "2026-09-02"].map((date, index) => ({ date, time: "20:00", eventIndex: index, type: "life", status: "occurred", title: "散步", summary: "走路后松快了一些", traces: [], arguments: [], relations: [], elements: [] }));
for (const record of records) { record.type = "experience"; record.arguments = [{ role: "related", label: "活动", entity: { kind: "activity", name: "散步" } }]; }
const raw = [{ text: "月初和月中散步后都写到松快一些。", uncertainty: "无法确定与工作量的关系。", eventRefs: ["E001", "E002"], evidenceDates: ["1900-01-01"] }];
const items = life.monthlyNoticings(raw, records, period);
assert.deepEqual(Array.from(items[0].evidenceDates), ["2026-09-02", "2026-09-18"]);
assert.equal(life.monthlyNoticings([{ ...raw[0], eventRefs: ["E001"] }], records, period).length, 0);
assert.throws(() => life.monthlyNoticings([{ ...raw[0], eventRefs: ["E999"] }], records, period), /不存在/);
assert.equal(life.monthlyNoticings([{ ...raw[0], text: "这证明你总是如此" }], records, period).length, 0);
const stats = { days: 2, sessions: 2, activeWeeks: 2, mood: 3, energy: 3, stress: 3 };
const source = { period, comparisonPeriod: { start: "2026-08-01", end: "2026-08-31" }, stats, previousStats: stats, weekStats: [], events: { records, nodes: [] }, entries: [] };
const report = { schemaVersion: 6, summary: "这个月散过几次步。", arc: [], moments: [], continuities: [], shifts: [], callbacks: [], openEnds: [], noticings: items };
const markdown = storage.monthlyReportMarkdown(source, report);
const parsed = reader.parseSavedReport(markdown, journal.parseFrontmatter(markdown));
assert.equal(parsed.noticings.length, 1, "事件保存排序改变后引用仍准确");
assert.equal(parsed.noticings[0].text, raw[0].text);
const without = storage.monthlyReportMarkdown(source, { ...report, noticings: [] });
assert.doesNotMatch(without, /这个月渐渐看见的事/);
assert.equal(reader.parseSavedReport(without, journal.parseFrontmatter(without)).noticings.length, 0);

const inquiry = life.normalizeInquiry({ id: "q1", question: "为什么晚上疲惫？", understanding: "尚不确定。\n## 这是我的原话\n<!-- 保留 -->", attempts: [] });
const snapshot = { version: 3, id: "o1", generatedAt: "2026-10-21T08:00:00Z", inquiry, maturity: { stage: "initial" }, sources: [], evidence: [], feedback: {}, analysis: { summary: "暂时缺少相关依据。", claims: [], nextObservation: "可以先放下。", mirror: { version: 1, priorities: "", comparisons: [], suggestions: [] } } };
const files = new Map(); const contents = new Map();
const app = { vault: {
  getAbstractFileByPath: path => files.get(path) ?? null,
  createFolder: async path => { files.set(path, new TestFolder(path)); },
  create: async (path, content) => { const file = new TestFile(path); files.set(path, file); contents.set(path, content); return file; },
  cachedRead: async file => contents.get(file.path),
  process: async (file, callback) => { const next = callback(contents.get(file.path)); contents.set(file.path, next); file.stat.mtime++; }
} };
const repository = new storage.ObservationRepository(app);
const saved = await repository.save({ pathSchemaVersion: 2, rootFolder: "Mind Trace", observationFolder: "观照" }, snapshot);
assert.equal(saved.snapshot.inquiry.understanding, inquiry.understanding);
let next = life.normalizeInquiry({ ...inquiry, status: "resting", attempts: [{ id: "a1", action: "先休息十分钟", startedAt: snapshot.generatedAt, outcome: "", reviewedAt: "", status: "trying" }] });
contents.set(saved.file.path, contents.get(saved.file.path).replace("暂时缺少相关依据。", "我手工编辑了概览。"));
const updated = await repository.updateInquiry(saved.file.path, next, inquiry);
assert.equal(updated.analysis.summary, "我手工编辑了概览。", "保存问题不覆盖其他手工修改");
assert.equal(updated.inquiry.status, "resting");
await assert.rejects(repository.updateInquiry(saved.file.path, next, inquiry), /其他位置修改/);
const reviewed = life.normalizeInquiry({ ...next, attempts: [{ ...next.attempts[0], status: "reviewed", outcome: "没有明显区别，下次再看。", reviewedAt: "2026-10-23T08:00:00Z" }] });
const reread = await repository.updateInquiry(saved.file.path, reviewed, next);
assert.equal(reread.inquiry.attempts[0].outcome, "没有明显区别，下次再看。");
assert.equal(storage.parseObservationMarkdown(contents.get(saved.file.path)).inquiry.attempts[0].status, "reviewed");
assert.equal(life.replaceInquiry(contents.get(saved.file.path), reviewed).match(/## 我想理解的问题/g).length, 1);
const beforeManual = contents.get(saved.file.path);
contents.set(saved.file.path, beforeManual.replace("> 尚不确定。", "> 我手工补充了理解。"));
assert.match(storage.parseObservationMarkdown(contents.get(saved.file.path)).inquiry.understanding, /我手工补充了理解/);
await assert.rejects(repository.updateInquiry(saved.file.path, reviewed, reviewed), /其他位置修改/);
contents.set(saved.file.path, beforeManual);

// Personal notes share the v3 storage format but render without generated analysis.
{
  const { SavedObservationView } = await loadWeeklyTestModule("src/providers.ts");
  const personal = await repository.save({ pathSchemaVersion: 2, rootFolder: "Mind Trace", observationFolder: "镜子" }, {
    ...snapshot, id: "personal-qa", maturity: { stage: "personal" },
    inquiry: { ...inquiry, understanding: "我想先看看那两天做了什么。" },
    evidence: [{ id: "second", date: "2026-09-18", summary: "再次去散步" }, { id: "first", date: "2026-09-02", summary: "第一次去散步" }]
  });
  const copy = [], buttons = new Map();
  const byClass = new Map();
  const element = ({ text, cls, attr = {} } = {}) => {
    if (text) copy.push(text);
    const node = {
      attr, children: [], empty() { this.children = []; },
      addClass(name) { byClass.set(name, this); }, removeClass(name) { byClass.delete(name); },
      setAttribute(key, value) { this.attr[key] = value; },
      append(child) { this.children.push(child); },
      prepend(child) { this.children.unshift(child); },
      createDiv: element, createSpan: element,
      createEl(tag, options) { const child = element(options); child.tag = tag; this.append(child); return child; },
      querySelector(selector) { return this.children.find(child => child.tag === selector); },
      querySelectorAll() { return []; },
      addEventListener(event, handler) { if (event === "click") buttons.set(text || attr["aria-label"], handler); }
    };
    if (cls) byClass.set(cls, node);
    return node;
  };
  let path, day;
  const view = new SavedObservationView({}, {
    isPrivacyGateEnabled: () => false,
    openSeeing: value => { path = value; },
    openJournalDate: value => { day = value; }
  });
  view.contentEl = element();
  view.file = personal.file;
  view.setViewData(contents.get(personal.file.path));
  assert.match(copy.join("\n"), /照见 · 个人记录[\s\S]*我想先看看那两天做了什么。[\s\S]*第一次去散步[\s\S]*再次去散步/);
  assert.doesNotMatch(copy.join("\n"), /份来源报告|暂时缺少相关依据|接下来值得观察|无法解析/);
  const more = byClass.get("mt-reader-action-list");
  assert.equal(more.hidden, true, "删除操作默认收起");
  assert.equal(byClass.get("mt-reader-toggle").attr["aria-expanded"], "false");
  buttons.get("更多照见操作")();
  assert.equal(more.hidden, false);
  assert.equal(byClass.get("mt-reader-toggle").attr["aria-expanded"], "true");
  buttons.get("在照见中打开")();
  buttons.get("2026-09-02 · 第一次去散步")();
  assert.equal(path, personal.file.path);
  assert.equal(day, "2026-09-02");
}

const descriptors = [{ type: "monthly", filePath: "month.md", periodStart: period.start, periodEnd: period.end, report: { eventSnapshot: { records }, summary: "月记" } }];
const maturity = conversation.computeObservationMaturity(descriptors);
const empty = conversation.parseObservation(JSON.stringify(snapshot.analysis), descriptors, maturity, inquiry);
assert.equal(empty.claims.length, 0, "问题没有相关证据时可以诚实留空");
assert.throws(() => conversation.parseObservation(JSON.stringify({ ...snapshot.analysis, claims: [{ statement: "伪造", supportEvidenceRefs: ["missing"] }] }), descriptors, maturity, inquiry));
const messages = conversation.buildObservationMessages(descriptors, {}, maturity, reviewed);
assert.ok(messages[0].content.includes(reviewed.question));
assert.ok(messages[0].content.includes(reviewed.attempts[0].outcome));
const main = await loadWeeklyTestModule("src/main.ts");
const currentRecords = records.map((record, index) => ({ ...record, filePath: `Daily/${index}.md`, summary: "当前日记中的散步经历" }));
for (const record of currentRecords) files.set(record.filePath, new TestFile(record.filePath));
let sent = ""; let written;
const host = { app, settings: {}, historyIndex: { load: async () => ({ eventRecords: currentRecords }) },
  observationRepository: { list: async () => [], save: async (_settings, value) => { written = value; return { snapshot: value }; } },
  createProvider: () => ({ generate: async messages => { sent = messages.map(item => item.content).join("\n"); return JSON.stringify(snapshot.analysis); } }),
  emitMetricsChanged() {}, refreshJournalViews() {} };
await main.default.prototype.generateSelfObservation.call(host, descriptors, null, reviewed);
assert.match(sent, /当前日记中的散步经历/);
assert.doesNotMatch(sent, /走路后松快了一些/, "旧报告中的事件摘要不能冒充当前日记事实");
assert.equal(written.inquiry.attempts[0].outcome, reviewed.attempts[0].outcome);
assert.equal(written.journalSources.length, 2);
await assert.rejects(main.default.prototype.generateSelfObservation.call(host, descriptors), /先选择/);
host.createProvider = () => ({ generate: async () => { files.get(currentRecords[0].filePath).stat.mtime++; return JSON.stringify(snapshot.analysis); } });
await assert.rejects(main.default.prototype.generateSelfObservation.call(host, descriptors, null, reviewed), /日记发生修改/);
const follow = conversation.buildFollowUpMessages({ ratings: { mood: 3, energy: 2, stress: 3 }, entryDate: "2026-10-21", answers: [{ question: "今天怎样？", answer: "昨晚睡得很少，开会时烦躁。", kind: "core" }] });
assert.match(follow[0].content, /不是必填栏目/);
assert.match(follow[0].content, /不逐项盘问/);
assert.match(follow[0].content, /用户明确表示不想继续/);
if (process.env.MINDTRACE_QA_FIXTURES) {
  await writeFile(process.env.MINDTRACE_QA_FIXTURES, JSON.stringify({ monthly: markdown, emptyMonthly: without, observation: contents.get(saved.file.path), inquiry: reviewed }));
}
process.stdout.write("Life review checks passed: monthly cross-week evidence, round-trip and empty state; inquiry persistence, conflict protection, attempts and results, honest insufficient evidence.\n");

// New period design: content and evidence survive saving without rewriting old reports.
const monthRaw = { summary: "这个月几次散步，月底仍想继续。", arc: [{ label: "散步慢慢成为晚间的一部分", observation: "月初第一次记下散步后的松快，月中又提起相似的体验。仍不足以确认已经形成习惯。", eventRefs: ["E001", "E002"], evidenceDates: ["2099-01-01"] }], moments: [], openEnds: [{ text: "下个月必须坚持散步", status: "planned", eventRefs: ["E001"] }], noticings: raw };
const newMonth = conversation.parseMonthlyReport(JSON.stringify(monthRaw), period, source, true);
assert.equal(newMonth.contentDesign, 2);
assert.equal(newMonth.openEnds.length, 0, "不能把普通经历自动变成任务");
assert.deepEqual(Array.from(newMonth.arc[0].evidenceDates), ["2026-09-02", "2026-09-18"]);
const newMonthText = storage.monthlyReportMarkdown(source, newMonth);
assert.match(newMonthText, /## 几件事，走到了这里/);
assert.match(newMonthText, /## 现在回头看/);
assert.doesNotMatch(newMonthText, /## 持续存在|## 这个月发生的转向|## 有了后续|## 进入下个月|## 本月 Light Changes/);
const monthRead = reader.parseSavedReport(newMonthText, journal.parseFrontmatter(newMonthText));
assert.equal(monthRead.contentDesign, 2);
assert.equal(monthRead.arc[0].label, monthRaw.arc[0].label);
assert.equal(monthRead.noticings.length, 1);
assert.equal(reader.parseSavedReport(markdown, journal.parseFrontmatter(markdown)).contentDesign, 1, "旧月记保持原设计读取");
assert.throws(() => conversation.parseMonthlyReport(JSON.stringify({ ...monthRaw, arc: [{ ...monthRaw.arc[0], eventRefs: ["E999"] }] }), period, source, true), /不存在/);
const weeklyPeriod = { type: "weekly", start: "2026-09-14", end: "2026-09-20", status: "complete" };
const evidence = Array.from({ length: 12 }, (_, i) => ({ id: `fact-${i}`, date: `2026-09-${14 + i % 7}`, excerpt: `生活片段${i}`, source: "event", filePath: `day-${i}.md`, eventId: `event-${i}` }));
const weekSource = { ...source, period: weeklyPeriod, reviewPreferences: {}, entries: [],
  events: { records: evidence.map(e => ({ ...records[0], date: e.date, id: e.eventId, filePath: e.filePath, summary: e.excerpt })), nodes: [] }, reviewInput: { evidenceCatalog: evidence, threadCandidates: [] } };
const weekRaw = { headline: "有忙碌，也有散步的一周", summary: "忙完后，留下了几段散步的记录。", chapters: [0, 1, 2, 3].map(i => ({ threadId: "", title: `生活章节${i}`, synopsis: `具体经历${i}`, eventSequence: evidence.slice(i * 2, i * 2 + 2).map(e => ({ text: e.excerpt, date: e.date, evidenceIds: [e.id] })), trajectory: {}, topicInsight: { observation: `两天都记录了具体经历${i}，暂时不知道是否会持续。`, question: "", evidenceIds: evidence.slice(i * 2, i * 2 + 2).map(e => e.id) } })), sideNotes: evidence.slice(6).map(e => ({ text: e.excerpt, date: e.date, evidenceIds: [e.id] })), timeHandoff: {}, experimentLoop: {} };
const newWeek = conversation.parseWeeklyReport(JSON.stringify(weekRaw), weeklyPeriod, weekSource, true);
assert.equal(newWeek.contentDesign, 2);
assert.equal(newWeek.chapters.filter(c => c.topicInsight).length, 2, "整篇至多两处发现");
assert.equal(newWeek.sideNotes.length, 3);
const newWeekText = storage.weeklyReportMarkdown(weekSource, newWeek);
const weekRead = reader.parseSavedReport(newWeekText, journal.parseFrontmatter(newWeekText));
assert.equal(weekRead.contentDesign, 2);
assert.equal(weekRead.chapters[0].topicInsight.observation, newWeek.chapters[0].topicInsight.observation);
assert.ok(newWeekText.indexOf("## 本周侧记") < newWeekText.indexOf("<details>"));
assert.doesNotMatch(newWeekText, /### 时间变化轨|### 这一周发生的变化/);
const oldWeekText = storage.weeklyReportMarkdown(weekSource, { ...newWeek, contentDesign: undefined });
assert.equal(reader.parseSavedReport(oldWeekText, journal.parseFrontmatter(oldWeekText)).chapters.length, 4);
assert.equal(newWeek.experimentLoop.guidance, null);
const sparse = conversation.parseMonthlyReport(JSON.stringify({ summary: "这个月只留下了一天的记录。", arc: [], moments: [], openEnds: [], noticings: [] }), period, source, true);
assert.equal(reader.parseSavedReport(storage.monthlyReportMarkdown(source, sparse), journal.parseFrontmatter(storage.monthlyReportMarkdown(source, sparse))).arc.length, 0);
if (process.env.MINDTRACE_QA_FIXTURES) await writeFile(process.env.MINDTRACE_QA_FIXTURES, JSON.stringify({ monthly: newMonthText, weekly: newWeekText, oldMonthly: markdown, oldWeekly: oldWeekText, sparseMonthly: storage.monthlyReportMarkdown(source, sparse) }));
process.stdout.write("Period design checks passed: new/old weekly and monthly round trips, bounded insights, side notes, derived dates, unknown references, pending evidence and sparse months.\n");

const oneRefMonth = conversation.parseMonthlyReport(JSON.stringify({ ...monthRaw, arc: [{ ...monthRaw.arc[0], eventRefs: ["E001"] }] }), period, source, true);
const oneRefText = storage.monthlyReportMarkdown(source, oneRefMonth);
const oneRefRead = reader.parseSavedReport(oneRefText, journal.parseFrontmatter(oneRefText));
assert.equal(oneRefRead.eventSnapshot.records[Number(oneRefRead.arc[0].eventRefs[0].slice(1)) - 1].date, "2026-09-18", "保存时排序不能让事件引用错位");

const mirrorModule = await loadWeeklyTestModule("src/mirror.ts");
const mirrorInquiry = life.normalizeInquiry({ id: "mirror-qa", question: "我最近对表达自己的想法有什么变化？", focus: "changes", priorities: "表达真实想法，同时尊重他人", attempts: [] });
const mirrorCatalog = conversation.observationEvidenceCatalog(descriptors);
const beforeRef = mirrorCatalog.find(item => item.date === "2026-09-02").id;
const nowRef = mirrorCatalog.find(item => item.date === "2026-09-18").id;
const mirrorRaw = { summary: "两次记录提供了前后对照，可以进一步理解自己的选择。", claims: [{ key: "qa-change", dimension: "价值取舍", layer: "hypothesis", statement: "你可能开始为自己的感受留出更多空间。", before: "尚未核实的过去", now: "尚未核实的现在", supportEvidenceRefs: [beforeRef, nowRef], counterEvidenceRefs: [], alternative: "也可能是工作节奏暂时改变。", missingInformation: "其他情境下是否也如此。", verificationQuestion: "这样理解符合你的体验吗？" }], nextObservation: "可以留意自己在不同场合怎样作选择。", mirror: { comparisons: [{ statement: "你可能开始为自己的感受留出更多空间。", before: "月初开始留意自己的感受。", now: "月中又记录了一次松快的体验。", beforeRefs: [beforeRef], nowRefs: [nowRef], meaning: "可能更愿意照顾自己的感受。", context: "工作节奏也可能不同。", growth: "如果这是你在意的方向，可以视为一次小进展。" }], suggestions: [{ action: "下次交流前，先写下一句自己真正想表达的话。", reason: "帮助辨认自己的选择。", signal: "表达后是否更清楚自己的想法，也留意不舒服的部分。", reflectionQuestion: "这是我自己的愿望，还是外部期待？", evidenceRefs: [nowRef] }] } };
const mirrorAnalysis = conversation.parseObservation(mirrorRaw, descriptors, maturity, mirrorInquiry);
assert.equal(mirrorAnalysis.mirror.comparisons.length, 1);
assert.equal(mirrorAnalysis.claims[0].before, mirrorRaw.mirror.comparisons[0].before);
assert.equal(mirrorAnalysis.mirror.suggestions.length, 1);
assert.equal(mirrorAnalysis.claims[0].dimension, "价值取舍");
const reversed = structuredClone(mirrorRaw.mirror); reversed.comparisons[0].beforeRefs = [nowRef]; reversed.comparisons[0].nowRefs = [beforeRef];
assert.equal(mirrorModule.normalizeMirror(reversed, mirrorAnalysis.claims, mirrorCatalog, mirrorInquiry).comparisons.length, 0);
const invalidSuggestion = structuredClone(mirrorRaw.mirror); invalidSuggestion.suggestions[0].evidenceRefs = ["missing"];
assert.equal(mirrorModule.normalizeMirror(invalidSuggestion, mirrorAnalysis.claims, mirrorCatalog, mirrorInquiry).suggestions.length, 0);
assert.equal(mirrorModule.normalizeMirror(mirrorRaw.mirror, mirrorAnalysis.claims, mirrorCatalog, { ...mirrorInquiry, priorities: "" }).comparisons[0].growth, "");
assert.equal(mirrorModule.normalizeMirror(mirrorRaw.mirror, mirrorAnalysis.claims, mirrorCatalog, { ...mirrorInquiry, dismissedSuggestions: [mirrorRaw.mirror.suggestions[0].action] }).suggestions.length, 0);
const mirrorSnapshot = { ...snapshot, id: "mirror-qa", inquiry: mirrorInquiry, analysis: mirrorAnalysis, evidence: mirrorCatalog, journalSources: [] };
const savedMirror = await repository.save({ pathSchemaVersion: 2, rootFolder: "Mind Trace", observationFolder: "观照" }, mirrorSnapshot);
const freshMirrorMarkdown = contents.get(savedMirror.file.path);
assert.match(freshMirrorMarkdown, /^# 照见$/m);
assert.match(freshMirrorMarkdown, /^## 照见的变化与建议$/m);
for (const oldTitle of ["镜子", "反思"]) {
  const legacy = freshMirrorMarkdown.replace(/^# 照见$/m, "# " + oldTitle)
    .replace(/^## 照见的变化与建议$/m, "## 镜子里的变化与建议")
    .replace("这次没有安排尝试。", "没有安排尝试。理解本身也可以是这份镜子记录的收获。");
  assert.deepEqual(storage.parseObservationMarkdown(legacy), storage.parseObservationMarkdown(freshMirrorMarkdown));
}
assert.equal(savedMirror.snapshot.analysis.mirror.comparisons.length, 1);
assert.equal(savedMirror.snapshot.analysis.mirror.suggestions.length, 1);
const attempt = { id: "chosen", action: mirrorRaw.mirror.suggestions[0].action, startedAt: "2026-10-29T15:00:00Z", outcome: "", reviewedAt: "", status: "trying", sourceSuggestionId: "mirror-qa:mirror-1", signal: mirrorRaw.mirror.suggestions[0].signal };
const adoptedMirror = await repository.updateInquiry(savedMirror.file.path, life.normalizeInquiry({ ...mirrorInquiry, attempts: [attempt] }), mirrorInquiry);
assert.equal(adoptedMirror.inquiry.attempts[0].signal, attempt.signal);
assert.equal(adoptedMirror.analysis.mirror.suggestions.length, 1, "历史建议在采纳后保留");
const correctedMirror = await repository.updateFeedback(savedMirror.file.path, "qa-change", { status: "rejected", correction: "并非如此" });
assert.equal(correctedMirror.analysis.mirror.comparisons.length, 1);
assert.equal(correctedMirror.feedback["qa-change"].status, "rejected");
assert.equal(correctedMirror.inquiry.attempts[0].sourceSuggestionId, attempt.sourceSuggestionId);
await assert.rejects(repository.updateInquiry(savedMirror.file.path, mirrorInquiry, mirrorInquiry), /其他位置修改/);
const mirrorPrompts = conversation.buildObservationMessages(descriptors, {}, maturity, mirrorInquiry);
assert.match(mirrorPrompts[0].content, /照见助手/);
assert.match(mirrorPrompts[0].content, /成长以用户明确在意的方向衡量/);
assert.match(mirrorPrompts[0].content, /suggestions/);
if (process.env.MIRROR_QA_FIXTURES) await writeFile(process.env.MIRROR_QA_FIXTURES, JSON.stringify({ fresh: freshMirrorMarkdown, empty: contents.get(saved.file.path), raw: mirrorRaw, inquiry: mirrorInquiry, evidence: mirrorCatalog, snapshot: mirrorSnapshot }));
process.stdout.write("Mirror checks passed: chronological comparisons, values-relative growth, grounded/optional suggestions, dismissal, adoption, persistence, calibration and conflict protection.\n");

// Exercise the actual generation host with a deterministic provider, using current diary evidence.
const currentCatalog = conversation.observationEvidenceCatalog(descriptors.map(d => ({ ...d, report: { ...d.report, eventSnapshot: { records: currentRecords } } })));
let mappedRaw = JSON.stringify(mirrorRaw);
for (const old of mirrorCatalog) mappedRaw = mappedRaw.replaceAll(old.id, currentCatalog.find(item => item.date === old.date).id);
let mirrorRequests = 0; let generatedMirror;
const mirrorHost = { ...host, assertOperational() {}, observationRepository: { list: async () => [], save: async (_settings, value) => { generatedMirror = value; return { snapshot: value }; } },
  createProvider: () => ({ generate: async messages => { mirrorRequests++; assert.ok(messages[0].content.includes(mirrorInquiry.priorities)); return mappedRaw; } }) };
await main.default.prototype.generateSelfObservation.call(mirrorHost, descriptors, null, mirrorInquiry);
assert.equal(mirrorRequests, 1, "照见的对照与建议复用同一次生成");
assert.equal(generatedMirror.analysis.mirror.comparisons.length, 1);
assert.equal(generatedMirror.analysis.mirror.suggestions.length, 1);
assert.ok(generatedMirror.evidence.every(item => item.summary === "当前日记中的散步经历"));
const lockedMirrorHost = { ...mirrorHost, assertOperational() { throw new Error("隐私锁定"); } };
await assert.rejects(main.default.prototype.generateSelfObservation.call(lockedMirrorHost, descriptors, null, mirrorInquiry), /隐私锁定/);
assert.equal(mirrorRequests, 1);
const priorFile = new TestFile("prior-mirror.md"); files.set(priorFile.path, priorFile);
const concurrentMirrorHost = { ...mirrorHost, createProvider: () => ({ generate: async () => { priorFile.stat.mtime++; return mappedRaw; } }) };
await assert.rejects(main.default.prototype.generateSelfObservation.call(concurrentMirrorHost, descriptors, null, mirrorInquiry, { ...mirrorSnapshot, filePath: priorFile.path }), /理解或反馈发生修改/);
process.stdout.write("Mirror host checks passed: current sources, single request, privacy and concurrent feedback changes.\n");

assert.throws(() => storage.parseObservationMarkdown(freshMirrorMarkdown.replace("mind-trace-observation-version: 3", "mind-trace-observation-version: 2")), /当前照见格式/);
assert.throws(() => storage.parseObservationMarkdown(freshMirrorMarkdown.replace(/<!-- mind-trace-mirror: .*? -->/, "")), /缺少结构化/);

const damagedMirror = freshMirrorMarkdown.replace(/<!-- mind-trace-mirror: (.+?) -->/, (_all, json) => {
  const value = JSON.parse(json); value.comparisons[0].nowRefs.push("missing-evidence");
  return `<!-- mind-trace-mirror: ${JSON.stringify(value)} -->`;
});
assert.throws(() => storage.parseObservationMarkdown(damagedMirror), /无效依据/);
const prioritiesChanged = await repository.updateInquiry(savedMirror.file.path, { ...correctedMirror.inquiry, priorities: "更关注休息" }, correctedMirror.inquiry);
assert.equal(prioritiesChanged.analysis.mirror.priorities, mirrorInquiry.priorities, "历史判断保留生成时的成长参照");

// Adoption must revalidate feedback and sources inside the write transaction.
const beforeBlockedAdoption = contents.get(savedMirror.file.path);
await assert.rejects(repository.updateInquiry(savedMirror.file.path, prioritiesChanged.inquiry, prioritiesChanged.inquiry, current => {
  const reason = mirrorModule.mirrorSuggestionBlock(current, current.analysis.mirror.suggestions[0], app.vault);
  if (reason) throw new Error(reason);
}), /判断已被否定/);
assert.equal(contents.get(savedMirror.file.path), beforeBlockedAdoption);
const sourceProbe = new TestFile("mirror-source.md"); files.set(sourceProbe.path, sourceProbe);
const freshProbe = { ...mirrorSnapshot, journalSources: [{ filePath: sourceProbe.path, modifiedAt: sourceProbe.stat.mtime }] };
assert.equal(mirrorModule.mirrorSuggestionBlock(freshProbe, mirrorAnalysis.mirror.suggestions[0], app.vault), "");
sourceProbe.stat.mtime++;
assert.match(mirrorModule.mirrorSuggestionBlock(freshProbe, mirrorAnalysis.mirror.suggestions[0], app.vault), /来源已经变化/);
const dismissedInquiry = life.normalizeInquiry({ ...prioritiesChanged.inquiry, dismissedSuggestions: [mirrorAnalysis.mirror.suggestions[0].action] });
const dismissedSnapshot = await repository.updateInquiry(savedMirror.file.path, dismissedInquiry, prioritiesChanged.inquiry);
const restored = await repository.updateInquiry(savedMirror.file.path, { ...dismissedSnapshot.inquiry, dismissedSuggestions: [] }, dismissedSnapshot.inquiry);
assert.equal(restored.inquiry.dismissedSuggestions.length, 0);
assert.equal(restored.analysis.mirror.suggestions.length, 1);
process.stdout.write("Mirror refinement checks passed: transactional evidence/feedback checks and reversible dismissal.\n");

// Long records reach report prompts intact, across the old 3k/24k limits.
const longFiles = []; const longContents = new Map();
const longApp = { metadataCache: { getFileCache: file => ({ frontmatter: file.frontmatter }) }, vault: {
  getMarkdownFiles: () => longFiles,
  getAbstractFileByPath: path => longFiles.find(file => file.path === path) ?? null,
  cachedRead: async file => longContents.get(file),
  read: async file => longContents.get(file),
  create: async (path, content) => { const file = new TestFile(path); file.frontmatter = journal.parseFrontmatter(content); longFiles.push(file); longContents.set(file, content); return file; }
} };
const journalStorage = await loadWeeklyTestModule('src/storage.ts');
const longWriter = new journalStorage.JournalRepository(longApp); longWriter.ensureFolder = async () => {};
const longBodies = [];
for (let day = 1; day <= 6; day++) {
  const diary = `记录${day}开头` + '完整日记内容。'.repeat(800) + `记录${day}末尾的结果与反思`;
  longBodies.push(diary);
  await longWriter.save({ ratings: { mood: 3, energy: 3, stress: 3 }, answers: [{ question: '今天？', answer: diary }] }, { diary, events: [], facets: [], insights: [], themes: [] }, { pathSchemaVersion: 2, rootFolder: 'Mind Trace', journalFolder: '日记' }, new Date(2026, 8, day, 20));
}
const longRepository = new storage.WeeklyReportRepository(longApp);
for (const type of ['weekly', 'monthly']) {
  const collected = await longRepository.collect({ type, start: '2026-09-01', end: type === 'monthly' ? '2026-09-30' : '2026-09-07', status: 'complete' }, false);
  assert.equal(collected.truncated, false);
  assert.equal(collected.stats.sessions, 6);
  assert.ok(collected.excerpts.length > 24000);
  const messages = type === 'monthly' ? conversation.buildMonthlyReportMessages(collected, { customInstructions: "" }) : conversation.buildWeeklyReportMessages(collected, {});
  const input = messages.map(message => message.content).join('\n');
  for (const body of longBodies) {
    assert.ok(collected.excerpts.includes(body), `${type} must preserve the whole record`);
    assert.ok(input.includes(body), `${type} model prompt must preserve the whole record`);
  }
}
process.stdout.write('Full report input checks passed: weekly/monthly preserve >24k input and >3k individual records.\n');

const explanatory = { ...raw[0], explanation: "散步可能提供了从工作中缓一缓的时间。", alternative: "也可能与当天工作量不同有关，现有记录无法区分。", uncertainty: "没有足够的工作量对照记录。" };
const explanatoryItems = life.monthlyNoticings([explanatory], records, period);
assert.equal(explanatoryItems[0].explanation, explanatory.explanation);
const explanatoryMd = storage.monthlyReportMarkdown(source, { ...report, contentDesign: 2, noticings: explanatoryItems });
const explanatoryRead = reader.parseSavedReport(explanatoryMd, journal.parseFrontmatter(explanatoryMd));
assert.equal(explanatoryRead.noticings[0].alternative, explanatory.alternative);
assert.equal(explanatoryRead.noticings[0].explanation, explanatory.explanation);
assert.match(explanatoryMd, /可能的解释/);
for (const change of [{ alternative: "" }, { uncertainty: "" }, { explanation: "散步必然改善了状态" }]) {
  const checked = life.monthlyNoticings([{ ...explanatory, ...change }], records, period);
  assert.equal(checked[0].explanation, "");
  assert.equal(checked[0].text, explanatory.text);
}
assert.equal(life.monthlyNoticings([{ ...explanatory, eventRefs: ["E001"] }], records, period).length, 0);
assert.throws(() => life.monthlyNoticings([{ ...explanatory, eventRefs: ["E001", "E999"] }], records, period), /不存在/);
assert.equal(weekRead.chapters.filter(c => c.topicInsight).length, 2);
if (process.env.MONTH_EXPLANATION_FIXTURE) await writeFile(process.env.MONTH_EXPLANATION_FIXTURE, explanatoryMd);
process.stdout.write("Monthly tentative explanations: cross-week evidence, alternatives, uncertainty and persistence passed.\n");

// Connect real saved report parsers to the document index and shared-memory projection.
const docMemory = await loadWeeklyTestModule('src/document-memory.ts');
const sharedMemory = await loadWeeklyTestModule('src/shared-memory.ts');
const liveMemoryRecords = records.map((event, i) => ({ ...event, id: `live-${i}`, filePath: `diary-${i}.md`, sessionIndex: 0 }));
const liveReportSource = { ...source, events: { ...source.events, records: liveMemoryRecords } };
const memoryReportMarkdown = storage.monthlyReportMarkdown(liveReportSource, { ...report, contentDesign: 2, noticings: explanatoryItems });
const memoryReport = reader.parseSavedReport(memoryReportMarkdown, journal.parseFrontmatter(memoryReportMarkdown));
const memorySnapshot = { entries: [], eventRecords: liveMemoryRecords, ignoredFiles: 0 };
const memoryBase = sharedMemory.projectMemory(memorySnapshot, {}, {}, [], '2099-12-31');
const projectedReport = docMemory.projectDocumentMemory([{ path: 'monthly.md', generatedAt: '2026-10-01T00:00:00Z', report: memoryReport }], memorySnapshot, memoryBase, '2026-10-02');
assert.equal(projectedReport.length, 1);
assert.equal(projectedReport[0].status, 'active');
assert.match(projectedReport[0].text, /可能的解释/);
const indexedFile = new TestFile('monthly.md');
let indexedContent = memoryReportMarkdown; let reads = 0;
const indexApp = { vault: { getMarkdownFiles: () => [indexedFile], cachedRead: async () => { reads++; return indexedContent; } }, metadataCache: { getFileCache: () => ({ frontmatter: journal.parseFrontmatter(indexedContent) }) } };
const memoryIndex = new docMemory.MemoryDocumentIndex(indexApp);
assert.equal((await memoryIndex.load()).documents.length, 1);
await memoryIndex.load(); assert.equal(reads, 1);
indexedContent = indexedContent.replace('可能提供了', '也许提供了'); indexedFile.stat.mtime++;
assert.equal((await memoryIndex.load()).documents.length, 1); assert.equal(reads, 2);
indexedContent = '---\nmind-trace-report: true\n---\n损坏的报告'; indexedFile.stat.mtime++;
assert.equal((await memoryIndex.load()).ignored, 1);
process.stdout.write('Saved report memory bridge: real Markdown parsing, evidence identity, cache invalidation and malformed coverage passed.\n');
if (process.env.MEMORY_BRIDGE_FIXTURE) await writeFile(process.env.MEMORY_BRIDGE_FIXTURE, JSON.stringify({ markdown: memoryReportMarkdown, records: liveMemoryRecords, mirror: freshMirrorMarkdown }));

// Normal generation and JSON recovery must share the same current monthly contract.
const monthlyPrompt = conversation.buildMonthlyReportMessages({ ...await longRepository.collect(period, false), excerpts: "原始日记", memoryContext: "假设：散步可能有帮助。" }, { customInstructions: "" });
for (const shape of ["monthly-narrative", "monthly-report"]) {
  const repair = conversation.buildRepairMessages('{"summary":"未完成', shape)[0].content;
  for (const rule of ['arc 为 1–4', 'label 是具体事情标题', 'noticings 为现在回头看的 0–3', 'continuities、shifts、callbacks 固定为空数组']) {
    assert.ok(repair.includes(rule), `repair preserves current rule: ${rule}`);
    assert.ok(monthlyPrompt[0].content.includes(rule), `generation shares rule: ${rule}`);
  }
  assert.ok(repair.includes('"noticings":['), "repair schema preserves monthly observations");
  assert.doesNotMatch(repair, /label 使用 月初\/月中\/月末/);
}
assert.doesNotMatch(monthlyPrompt[1].content, /用户确认过的记忆与偏好/);
assert.match(monthlyPrompt[1].content, /假设不作为独立事实证据/);


// Regeneration reads only metadata from old formats and protects the original until acceptance.
const regen = await loadWeeklyTestModule("src/report-regeneration.ts");
const docsMemory = await loadWeeklyTestModule("src/document-memory.ts");
const legacyReportText = '---\nmind-trace-report: true\nmind-trace-report-version: 2\nreport-type: monthly\nperiod-start: 2026-09-01\nperiod-end: 2026-09-30\n---\n\n旧月记与我的手工批注';
const target = regen.reportRegenerationTarget("custom/old.md", legacyReportText);
assert.equal(target.period.type, "monthly");
assert.equal(target.outdated, true);
assert.throws(() => regen.reportRegenerationTarget("bad.md", legacyReportText.replace("2026-09-30", "2026-09-99")), /日期无效/);
assert.equal(regen.reportRegenerationTarget("backup.md", "---\nmind-trace-backup: true\n---\n"), null);
const ordered = regen.orderRegenerationTargets([target, { path: "week.md", period: { type: "weekly", start: "2026-09-07" } }]);
assert.equal(ordered[0].path, "week.md");
const marked = regen.regeneratedMarkdown(markdown, "我的原话\n\n不能丢", "generation-one");
assert.match(regen.personalReportNotes(marked), /我的原话\n\n不能丢/);
const markedReport = reader.parseSavedReport(marked, journal.parseFrontmatter(marked));
assert.equal(markedReport.memoryGeneration, "generation-one");
assert.notEqual(docsMemory.reportMemoryId("a.md", markedReport, "month:0"), docsMemory.reportMemoryId("a.md", { memoryGeneration: "generation-two" }, "month:0"), "new report must not inherit the old slot's memory correction");
const staleReview = docsMemory.invalidateReplacedReportMemory({ observations: [{ period, statement: "旧解释" }] }, [{ report: { ...markedReport, periodStart: period.start, periodEnd: period.end } }]);
assert.equal(staleReview.observations[0].dirty, true);

const regenFiles = new Map(); const regenContents = new Map();
const oldFile = new TestFile("custom/old.md"); regenFiles.set(oldFile.path, oldFile); regenContents.set(oldFile.path, legacyReportText);
const diaryFile = new TestFile("diary.md"); regenFiles.set(diaryFile.path, diaryFile); regenContents.set(diaryFile.path, "原始日记");
const regenApp = { vault: {
  getMarkdownFiles: () => [...regenFiles.values()].filter(file => file instanceof TestFile),
  read: async file => regenContents.get(file.path),
  getAbstractFileByPath: path => regenFiles.get(path) ?? null,
  createFolder: async path => { regenFiles.set(path, new TestFolder(path)); },
  create: async (path, text) => { const file = new TestFile(path); regenFiles.set(path, file); regenContents.set(path, text); return file; },
  process: async (file, transform) => { const text = transform(regenContents.get(file.path)); regenContents.set(file.path, text); file.stat.mtime++; }
} };
const replaceRepository = new storage.WeeklyReportRepository(regenApp);
let memoryChanged = false;
let stateCommits = 0;
const regenHost = { commitReportState: async () => { stateCommits++; }, app: regenApp, assertOperational() {}, assertSharedMemoryCurrent() { if (memoryChanged) throw new Error("记忆已更新"); }, weeklyReportRepository: replaceRepository,
  monthlyReportRepository: { collect: async () => ({ sourceFiles: [diaryFile] }) }, reportCoordinator: { clearSourceCaches() {} }, emitMetricsChanged() {} };
const controller = new AbortController();
const fakeDraft = () => ({ target, file: oldFile, original: regenContents.get(oldFile.path), version: { path: oldFile.path, mtime: oldFile.stat.mtime }, versions: [oldFile, diaryFile].map(file => ({ path: file.path, mtime: file.stat.mtime })), rendered: markdown, source: {}, signal: controller.signal, generation: "new-generation" });
const beforeChange = fakeDraft(); diaryFile.stat.mtime++;
await assert.rejects(regen.commitReportRegeneration(regenHost, beforeChange, ""), /发生变化/);
assert.equal(regenContents.get(oldFile.path), legacyReportText);
memoryChanged = true;
await assert.rejects(regen.commitReportRegeneration(regenHost, fakeDraft(), ""), /记忆已更新/);
memoryChanged = false;
const accepted = fakeDraft();
await regen.commitReportRegeneration(regenHost, accepted, "保留我的批注");
assert.match(regenContents.get(oldFile.path), /保留我的批注/);
assert.match(regenContents.get(oldFile.path), /report-generation: new-generation/);
assert.equal(stateCommits, 1, "accepted regeneration updates report analysis state exactly once");
assert.ok([...regenContents.values()].some(text => text.includes("mind-trace-backup: true") && text.includes("旧月记与我的手工批注")), "complete original retained outside report index");
await assert.rejects(regen.commitReportRegeneration(regenHost, accepted, ""), /发生变化/);
controller.abort();
await assert.rejects(regen.commitReportRegeneration(regenHost, fakeDraft(), ""), /已取消/);

// Exercise the real model/parser path with a deterministic provider, without spending tokens.
const coordinatorModule = await loadWeeklyTestModule("src/report-coordinator.ts");
const generatedSource = { ...await longRepository.collect(period, false), sourceFiles: [diaryFile], eventMissingSessions: [], stats: { ...stats, themes: [] } };
let sentInput = "", failNetwork = false;
regenHost.settings = { customInstructions: "", weeklyReportExperience: {} };
regenHost.isProviderConfigured = () => true;
regenHost.monthlyReportRepository.collect = async () => structuredClone({ ...generatedSource, sourceFiles: [] });
regenHost.createProvider = () => ({ generate: async messages => {
  sentInput = messages.map(m => m.content).join("\n");
  if (failNetwork) throw new Error("网络中断");
  return JSON.stringify({ summary: "这个月记录了几次平静日常。", arc: [], moments: [], noticings: [], openEnds: [], continuities: [], shifts: [], callbacks: [], threadUpdates: [], observations: [], lightChanges: [], compareHighlights: [], reflectionCandidates: [], topicPulse: null });
} });
const reviewModule = await loadWeeklyTestModule("src/review-engine.ts");
regenHost.reviewState = reviewModule.createReviewState(new Date("2026-09-30T00:00:00Z"));
const realCoordinator = new coordinatorModule.ReportCoordinator(regenHost);
regenHost.reportCoordinator = realCoordinator;
realCoordinator.buildReportMemory = async source => { source.sharedMemory = { items: [{ documentPath: oldFile.path, text: "旧报告的错误解释" }], query: { asOf: period.end }, coverage: { recentDays: 1, baselineDays: 0 }, warnings: [], constraints: [], reviewEvidence: [] }; return ""; };
const originalBeforeDraft = regenContents.get(oldFile.path);
const prepared = await regen.prepareReportRegeneration(regenHost, oldFile.path, new AbortController().signal);
assert.equal(regenContents.get(oldFile.path), originalBeforeDraft, "generation alone never replaces the file");
assert.doesNotMatch(sentInput, /旧报告的错误解释/);
assert.match(sentInput, /完整日记内容/);
assert.equal(prepared.target.path, oldFile.path);
failNetwork = true;
await assert.rejects(regen.prepareReportRegeneration(regenHost, oldFile.path, new AbortController().signal), /网络中断/);
assert.equal(regenContents.get(oldFile.path), originalBeforeDraft);

// A matching generation remains live; only the replaced generation becomes stale, including after reload.
const temporal = await loadWeeklyTestModule("src/report-state.ts");
const samePeriodDocuments = [{ path: "month.md", report: { memoryGeneration: "batch-new", periodStart: period.start, periodEnd: period.end } }];
const tagged = docsMemory.invalidateReplacedReportMemory({ observations: [
  { id: "fresh", period, reportGeneration: "batch-new", reportPath: "month.md", dirty: false },
  { id: "old", period, reportGeneration: "batch-old", reportPath: "month.md", dirty: false }
] }, samePeriodDocuments);
assert.equal(tagged.observations[0].dirty, false);
assert.equal(tagged.observations[1].dirty, true);
const preserved = temporal.preserveReportProvenance([{ id: "fresh" }], tagged.observations);
assert.equal(preserved[0].reportGeneration, "batch-new");
const history = temporal.reviewStateAsOf({ ...reviewModule.createReviewState(new Date()),
  threads: [{ id: "future-thread", updatedAt: "2026-10-01T01:00:00Z", lastSeen: "2026-10-01" }],
  observations: [{ id: "past", updatedAt: "2026-09-20T01:00:00Z", period, feedback: { updatedAt: "2026-09-20T01:00:00Z" } },
    { id: "later-feedback", updatedAt: "2026-09-20T01:00:00Z", period, feedback: { updatedAt: "2026-10-02T01:00:00Z" } }],
  rejectedClaims: [{ rejectedAt: "2026-10-02T00:00:00Z", statement: "未来否定" }]
}, period.end);
assert.equal(history.threads.length, 0);
assert.deepEqual(Array.from(history.observations, item => item.id), ["past"]);
assert.equal(history.rejectedClaims.length, 0);

const reconstructionSnapshot = { entries: [], eventRecords: liveMemoryRecords };
const reconstructionBase = sharedMemory.projectMemory(reconstructionSnapshot, {}, {}, [], period.end);
const weeklyEvidence = reviewModule.buildReviewEvidence({ period, entries: [], events: { records: liveMemoryRecords } });
const reconstructedWeek = { path: "rebuilt-week.md", generatedAt: "2026-11-16T01:00:00Z", report: {
  reportType: "weekly", contentStandard: regen.REPORT_STANDARD, memoryGeneration: "week-new",
  periodStart: "2026-09-01", periodEnd: "2026-09-20", eventSnapshot: { records: liveMemoryRecords },
  chapters: [{ topicInsight: { observation: "两次散步都提到放松，是否会延续？", evidenceIds: weeklyEvidence.filter(e => e.source === "event").map(e => e.id) } }]
} };
assert.equal(docsMemory.projectDocumentMemory([reconstructedWeek], reconstructionSnapshot, reconstructionBase, period.end).length, 0, "late observations never become past knowledge");
const hints = docsMemory.retrospectiveWeeklyHints([reconstructedWeek], reconstructionSnapshot, reconstructionBase, period);
assert.equal(hints.length, 1, "source-verified reconstructed weeks can suggest contemporary questions");
assert.equal(hints[0].formedAt, reconstructedWeek.generatedAt);
assert.ok(hints[0].eventRefs.every(ref => /^E\d+$/.test(ref)));
const hintId = docsMemory.reportMemoryId(reconstructedWeek.path, reconstructedWeek.report, "week:0");
assert.equal(docsMemory.retrospectiveWeeklyHints([reconstructedWeek], reconstructionSnapshot, reconstructionBase, period, new Set([hintId])).length, 0, "revised observations are not reintroduced through hints");
assert.equal(docsMemory.retrospectiveWeeklyHints([{ ...reconstructedWeek, report: { ...reconstructedWeek.report, periodEnd: "2026-10-04" } }], reconstructionSnapshot, reconstructionBase, period).length, 0);
assert.equal(docsMemory.retrospectiveWeeklyHints([reconstructedWeek], { ...reconstructionSnapshot, eventRecords: liveMemoryRecords.map(e => ({ ...e, summary: "改过的事实" })) }, reconstructionBase, period).length, 0, "changed evidence invalidates reconstructed hints");

const stateNow = new Date("2026-11-16T01:00:00Z");
const initialState = reviewModule.createReviewState(stateNow);
const batchInput = reviewModule.prepareReviewAnalysis(liveReportSource, initialState, stateNow);
const batchAnalysis = { ...reviewModule.localReviewAnalysis(batchInput), observations: [{ type: "recurrence", statement: "两次都记录了散步后的感受", evidenceIds: batchInput.evidenceCatalog.filter(e => e.source === "event").map(e => e.id), counterEvidenceIds: [], confidence: "low" }] };
const firstBatch = reviewModule.mergeReportState(initialState, batchInput, batchAnalysis, newMonth, "month.md", "batch-one", stateNow);
assert.equal(firstBatch.observations.length, 1);
assert.equal(firstBatch.observations[0].reportGeneration, "batch-one");
const reloadedBatch = reviewModule.normalizeReviewState(JSON.parse(JSON.stringify(firstBatch)), stateNow);
assert.equal(reloadedBatch.observations[0].reportGeneration, "batch-one");
const secondInput = { ...batchInput, baseRevision: reloadedBatch.revision };
const secondBatch = reviewModule.mergeReportState(reloadedBatch, secondInput, { ...batchAnalysis, observations: [{ ...batchAnalysis.observations[0], statement: "记录相似，但原因仍不确定" }] }, newMonth, "month.md", "batch-two", new Date("2026-11-16T01:01:00Z"));
const activeBatch = docsMemory.invalidateReplacedReportMemory(secondBatch, [{ path: "month.md", report: { memoryGeneration: "batch-two", periodStart: period.start, periodEnd: period.end } }]);
assert.equal(activeBatch.observations.find(o => o.reportGeneration === "batch-one").dirty, true);
assert.equal(activeBatch.observations.find(o => o.reportGeneration === "batch-two").dirty, false);
const pastInput = reviewModule.prepareReviewAnalysis(liveReportSource, secondBatch, stateNow);
assert.equal(pastInput.confirmedClaims.length, 0);

const comparisonHistory = temporal.reviewStateAsOf({ ...reviewModule.createReviewState(stateNow), comparisons: [
  { id: "past", currentPeriod: { end: period.end }, generatedAt: "2026-09-30T01:00:00Z" },
  { id: "future", currentPeriod: { end: period.end }, generatedAt: "2026-10-01T01:00:00Z" }
] }, period.end);
assert.deepEqual(Array.from(comparisonHistory.comparisons, item => item.id), ["past"]);

// A real saved weekly report sorts its snapshot and used to drop the event IDs.
const weeklyRecords = liveMemoryRecords.map((event, index) => ({ ...event, id: index ? "Daily notes/散步.md#0:1" : event.id, date: index ? "2026-09-14" : "2026-09-18" }));
const actualWeekSource = { ...weekSource, events: { records: weeklyRecords, nodes: [] } };
const weekRefs = reviewModule.buildReviewEvidence(actualWeekSource).map(e => e.id);
const actualWeekReport = { ...newWeek, chapters: [{ ...newWeek.chapters[0], topicInsight: { ...newWeek.chapters[0].topicInsight, evidenceRefs: undefined, evidenceIds: weekRefs } }] };
const weekMarkdown = regen.regeneratedMarkdown(storage.weeklyReportMarkdown(actualWeekSource, actualWeekReport), "", "roundtrip");
const weekDocument = content => ({ path: "week.md", generatedAt: "2026-11-16T01:00:00Z", report: reader.parseSavedReport(content, journal.parseFrontmatter(content)) });
const snapshotForWeek = { entries: [], eventRecords: weeklyRecords };
const baseForWeek = sharedMemory.projectMemory(snapshotForWeek, {}, {}, [], period.end);
const savedHints = content => docsMemory.retrospectiveWeeklyHints([weekDocument(content)], snapshotForWeek, baseForWeek, period);
assert.equal(savedHints(weekMarkdown).length, 1, "saved weekly observations survive Markdown round-trip and reach the monthly prompt");
assert.deepEqual(Array.from(savedHints(weekMarkdown)[0].eventRefs), ["E002", "E001"]);
assert.equal(docsMemory.projectDocumentMemory([weekDocument(weekMarkdown)], snapshotForWeek, baseForWeek, "2026-11-17")[0].status, "active");
const unmarkedEvents = weekMarkdown.replace(/^<!-- mind-trace-event-id: .* -->\n/gm, "");
assert.equal(savedHints(unmarkedEvents).length, 1, "existing snapshots can match unique events without rewriting");
const duplicateWeek = { ...snapshotForWeek, eventRecords: [...weeklyRecords, { ...weeklyRecords[0], id: "duplicate-id" }] };
assert.equal(docsMemory.retrospectiveWeeklyHints([weekDocument(unmarkedEvents)], duplicateWeek, baseForWeek, period).length, 0, "ambiguous old snapshots stay out of recall");
const changedStatus = { ...snapshotForWeek, eventRecords: weeklyRecords.map(e => ({ ...e, status: "resolved" })) };
assert.equal(docsMemory.retrospectiveWeeklyHints([weekDocument(weekMarkdown)], changedStatus, baseForWeek, period).length, 0);
const monthlyWithHint = conversation.buildMonthlyReportMessages({ ...await longRepository.collect(period, false), events: actualWeekSource.events, reconstructionHints: savedHints(weekMarkdown) }, { customInstructions: "" });
assert.ok(monthlyWithHint[1].content.includes(actualWeekReport.chapters[0].topicInsight.observation));
assert.match(monthlyWithHint[1].content, /不属于报告截止时已知的历史记忆/);
const previousAt = async timestamp => {
  const context = { period: weeklyPeriod, comparisonPeriod: { start: "2026-09-07", end: "2026-09-13" } };
  const previousText = '---\ngenerated-at: ' + JSON.stringify(timestamp) + '\n---\n<!-- mind-trace-weekly-narrative: {"timeHandoff":{"continuing":[{"text":"上期事项","evidenceIds":["event"]}]}} -->';
  const previousCoordinator = new coordinatorModule.ReportCoordinator({ weeklyReportRepository: { find: () => ({}) }, app: { vault: { cachedRead: async () => previousText } } });
  await previousCoordinator.buildReportMemory(context, false);
  return context.previousHandoff.length;
};
assert.equal(await previousAt(new Date(2026, 8, 20, 23, 59).toISOString()), 1);
assert.equal(await previousAt(new Date(2026, 8, 21, 0, 1).toISOString()), 0);
assert.equal(await previousAt(""), 0);

assert.equal(weekDocument(weekMarkdown).report.eventSnapshot.records.find(e => e.date === "2026-09-14").id, "Daily notes/散步.md#0:1");
