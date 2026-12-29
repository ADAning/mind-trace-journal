import assert from "node:assert/strict";
import { indexOriginalJournals, loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";

const [{ journalLater }, { verifyLater }, { readingSnapshot, writingMemoryScope }, { feedbackRule, readingGroupId }, { periodLife }] =
  await Promise.all(["journal-later", "journal-later-ui", "local-diary", "reading-feedback", "period-life"]
    .map(name => loadWeeklyTestModule("src/" + name + ".ts")));

const first = "我一直担心春山项目不能按时交付。";
const signed = "春山项目的验收单今天签好了。";
const delayed = "春山项目的交付日期推迟了。";
const done = "春山项目终于交付了。";
const opening = ["今天去江边走了一圈。", first + "还有两件事没做完。", "回家路上买了一束花。"];
const today = "2026-12-27";
const { snapshot, vault, files } = await indexOriginalJournals([
  ["2026-01-12", done], ["2026-03-04", opening.join("\n\n")],
  ["2026-03-20", "春山项目下周应该就能交付了。"], ["2026-04-30", "云岭项目终于交付了。"],
  ["2026-05-12", signed], ["2026-05-13", signed], ["2026-07-02", delayed],
  ["2026-11-08", done], ["2026-11-12", "春山项目的复盘会结束了。"],
  ["2026-11-13", "春山项目二期上线了。"], ["2027-01-04", "春山项目已经延期。"]
]);
const before = JSON.stringify(snapshot);
const start = snapshot.entries.find(e => e.date === "2026-03-04");
const base = { filePath: start.filePath, today, paragraphs: opening };
const read = (plugin = {}, extra = {}, source = snapshot) => {
  const safe = readingSnapshot(source, plugin, [], [], new Set(), today);
  return journalLater(safe, { ...base, policy: safe.policy, longMemory: plugin.longMemory, ...extra });
};
const all = read();
assert.equal(all.length, 1);
const [story] = all;
const description = s => Array.from(s.points, p => [p.ref.date, p.stage, p.ref.text]);
assert.equal(story.origin.verifiedQuote, first);
assert.equal(story.paragraph, 1);
assert.equal(story.exact, true);
assert.deepEqual(description(story), [
  ["2026-05-12", "进展", signed], ["2026-07-02", "转折", delayed], ["2026-11-08", "结果", done]
]);
assert.equal(read({}, { today: "2026-03-04" }).length, 0);
assert.equal(read({}, { today: "2026-05-11" }).length, 0);
assert.equal(read({}, { today: "2026-05-12" })[0].points.length, 1);
assert.equal(read({}, { sessionIndex: 1 }).length, 0);
assert.equal(read({}, { paragraphs: ["春山项目的进度让人有些担心。"] })[0].paragraph, 0);
assert.equal(read({}, { paragraphs: ["时间很紧。"] })[0].paragraph, -1);
assert.equal(read({}, { paragraphs: [first, first] })[0].paragraph, -1);
assert.equal(JSON.stringify(snapshot), before);
assert.equal(Object.keys(start).includes("answerTexts"), false);
const originals = [...files.values()];
const verified = await verifyLater(vault, all, () => true);
assert.equal(verified.current(), true);
assert.deepEqual(description(verified.stories[0]), description(story));
assert.deepEqual([...files.values()], originals);
assert.equal((await verifyLater(vault, all, () => false)).stories.length, 0);

// Raw text changed but a stale index still reports the old quote. An edit
// elsewhere in the very same answer invalidates its fingerprint too.
const editedFile = vault.getAbstractFileByPath(story.points[0].ref.filePath);
const original = files.get(editedFile);
files.set(editedFile, original.replaceAll(signed, signed + "（这里记错了。）"));
editedFile.stat.mtime++;
assert.equal(verified.current(), false);
assert.equal((await verifyLater(vault, all, () => true)).stories[0].points.length, 2);
const stillVisible = readingGroupId([story.origin, ...story.points.slice(1).map(p => p.ref)]);
assert.equal((await verifyLater(vault, all, () => true, [stillVisible])).stories.length, 0);
files.set(editedFile, original.replace("mind-trace: true", "mind-trace: false"));
assert.equal((await verifyLater(vault, all, () => true)).stories[0].points.length, 2);
files.set(editedFile, original);
const rebuilt = await verifyLater(vault, all, () => true);
const replacement = new TestFile(editedFile.path, editedFile.frontmatter);
files.delete(editedFile);
files.set(replacement, original);
assert.equal(rebuilt.current(), false);
const startFile = vault.getAbstractFileByPath(start.filePath);
files.set(startFile, files.get(startFile).replaceAll(first, "重新写过。"));
assert.equal((await verifyLater(vault, all, () => true)).stories.length, 0);
assert.equal((await verifyLater({ ...vault, cachedRead: () => Promise.reject(new Error("unavailable")) }, all, () => true)).stories.length, 0);

// Existing reading controls use the same identifiers, regardless of surface.
const point = story.points[1].ref;
const apart = feedbackRule("apart", [story.origin, point]);
const pause = ref => feedbackRule("pause", [ref]);
assert.equal(read({ readingFeedback: [apart] })[0].points.length, 2);
assert.equal(read({ readingFeedback: [pause(point)] })[0].points.length, 2);
assert.equal(read({ readingFeedback: [pause(story.origin)] }).length, 0);
assert.equal(read({ readingFeedback: [] })[0].points.length, 3);
const dismissed = [readingGroupId([story.origin, ...story.points.map(p => p.ref)])];
assert.equal(read({}, { dismissed }).length, 0);
assert.equal(read({}, { dismissed: [readingGroupId([story.origin, story.points[0].ref, point])] })[0].points.length, 3);
assert.equal(read({ sharedMemory: { revisions: [{ memoryId: "diary:" + start.id, text: "更正", effectiveDate: today }] } }).length, 0);
assert.equal(read({ callbackHistory: [{ date: today, id: point.eventId, feedback: "rejected" }] })[0].points.length, 2);

// A report compiled as of July never inherits a later outcome.
const period = { start: "2026-07-01", end: "2026-07-31", monthly: true };
assert.deepEqual(periodLife(snapshot.entries, period), periodLife(snapshot.entries.filter(e => e.date <= period.end), period));
assert.ok(!JSON.stringify(periodLife(snapshot.entries, period)).includes(done));

const make = (date, text, extra) => ({ date, filePath: date + ".md", answerTexts: [text], ...extra });
const probe = (origin, later, options = {}) => {
  const anchor = make("2024-11-01", origin);
  const entries = [anchor, ...later.map((s, i) => make("2026-08-" + String(i + 1).padStart(2,"0"), s))];
  return journalLater({ entries }, { filePath: anchor.filePath, today, paragraphs: [origin], ...options });
};
const texts = (origin, later, options = {}) =>
  Array.from(probe(origin, later, options)[0]?.points ?? [], p => p.ref.text);
const weekend = "没接那个长期项目，我想把周末留给自己。";
const busy = "最近周末还是在加班，接的是几个临时小活。";
const rest = "第一次把周六空了出来，坐了一下午轮渡。";
assert.deepEqual(texts(weekend, ["周末去公园吃了点东西。", busy, "周末接了个电话。", "周六如果能休息就好了。", rest]), [busy, rest]);
assert.deepEqual(texts("想考驾照，最近开始做准备。", ["驾校报名了。","今天科目一考过了。","同事拿到驾照了。","我拿到驾照了。"]),
  ["驾校报名了。","今天科目一考过了。","我拿到驾照了。"]);
assert.deepEqual(texts("我在考虑要不要换工作。", ["周三去面试了。","同事入职了新公司。","小安刚换了份工作。","我拿到了新公司的录用通知。","今天正式入职了新公司。"]),
  ["周三去面试了。","我拿到了新公司的录用通知。","今天正式入职了新公司。"]);
assert.deepEqual(texts("我在考虑要不要搬去成都。", ["去苏州看房了。","决定搬去广州了。","终于搬到了成都。"]), ["终于搬到了成都。"]);
assert.deepEqual(texts("我决定先不接春山项目。", ["小张说春山项目验收了。", signed, done]), [signed, done]);
assert.deepEqual(texts("我一直担心这个项目没办法按时交付。", ["另一个项目交付了。", done, "这个项目交付了。"]), []);
assert.deepEqual(texts("今天又讨论了春山项目。最近一直担心这个项目没办法按时交付。", [signed, "春山项目进展不错。这个项目终于交付了。"]), [signed, "这个项目终于交付了。"]);
assert.deepEqual(texts("今天讨论了春山项目和云岭项目。担心这个项目没办法交付。", [signed, "云岭项目交付了。"]), []);
assert.deepEqual(texts("今天讨论了春山项目。\n\n担心这个项目没办法交付。", [done]), []);
assert.deepEqual(texts(first, [
  "春山项目二期交付了。", "另一个春山项目验收通过了。", "春山项目还没有交付。",
  "春山项目终于交付了吗？", "云岭项目终于交付了。", "假如春山项目已经交付了就好了。",
  "春山项目还没交付，云岭项目已经交付了。", "春山项目预计下个月能按时交付。",
  "听说春山项目完成了。", "我以为春山项目终于交付了。", "春山项目没有延期。"
]), []);
assert.deepEqual(texts(first, [done, "春山项目已经上线了。"]), [done]);
assert.equal(probe(first, ["春山项目交付了第一版。"])[0].points[0].stage, "进展");
assert.deepEqual(texts(first, ["南春山项目终于交付了。", "春山项目的二期终于交付了。",
  "春山项目终于可以交付了。", "春山项目按时交付的压力很大。", "隔壁部门的春山项目交付了。"]), []);
const phases = (start, later) => Array.from(probe(start, later)[0]?.points ?? [], p => [p.stage, p.ref.text]);
const part = "春山项目的设计稿今天终于交付了。";
const finished = "春山项目已经交付了，明天再开复盘会。";
assert.deepEqual(phases(first, [part, delayed, finished]), [["进展",part],["转折",delayed],["结果",finished]]);
const interview = "我去了新公司面试。", notice = "我刚收到面试通知，明天去面试。", hired = "我正式入职了。";
assert.deepEqual(phases("我打算换工作。", ["我没有办完离职手续。", "昨天得知小王入职了新公司。",
  "还有一周我就正式入职了。", "今天换了工作电脑。", notice, interview, hired]),
  [["进展",notice],["进展",interview],["结果",hired]]);
const ticket = "今天我拿到了驾照考试的准考证。", licence = "驾照今天终于到手了。";
assert.deepEqual(phases("我准备考驾照。", ["拿到驾照以后就能开车了。", "我在等拿到驾照。", "我帮妹妹拿到了驾照。",
  ticket, licence]), [["进展",ticket],["结果",licence]]);
assert.deepEqual(texts("我想搬去成都生活。", ["我从成都搬到了重庆。"]), []);
assert.deepEqual(texts("我打算读博。", ["博士录取通知一直没有来。", "我在等博士录取通知。", "我收到了博士录取通知。"]),
  ["我收到了博士录取通知。"]);
const swim = "我到底要不要去学游泳？", lesson = "游泳课开始了，终于敢把脸埋进水里。", tried = "第一次去游泳，学会了换气。";
assert.deepEqual(texts(swim, ["同事第一次去游泳了。", "下周要去游泳。", lesson, tried]), [lesson, tried]);
assert.deepEqual(texts("同事问我到底要不要去学游泳？", [lesson]), []);
assert.deepEqual(texts("为什么我每天下班之后，都没有精力做自己喜欢的事情？",
  ["工作很忙的一天，晚上却和朋友打了两个小时球。"]), ["工作很忙的一天，晚上却和朋友打了两个小时球。"]);
const groups = [{ kind: "entity", label: "春山", members: ["project:春山项目","project:远山项目"] }];
assert.deepEqual(texts(first, ["远山项目终于交付了。"], { longMemory: { groups } }), ["远山项目终于交付了。"]);

// A confirmed link can identify an otherwise anonymous matter, but it
// still cannot turn a summary, an ambiguous quotation or a plan into a fact.
const a = make("2026-01-01", "我在等这一批的消息。");
const b = make("2026-03-02", "信封里是那张盖好章的确认单。");
const record = (entry, id) => ({ id, filePath: entry.filePath, date: entry.date, traces: [{ evidence: entry.answerTexts[0] }] });
const one = record(a, "ev-one"), two = record(b, "ev-two");
const link = { eventId: one.id, outcomeId: two.id, status: "resolved", date: b.date };
const thread = { title: "登记的后续", eventIds: [one.id, two.id] };
const linked = (events, longMemory, entries = [a,b], plugin = {}) =>
  read({ ...plugin, longMemory }, { filePath: a.filePath, paragraphs: [a.answerTexts[0]] }, { entries, eventRecords: events });
const manual = linked([one, two], { followups: [link] });
assert.equal(manual[0].points[0].ref.text, b.answerTexts[0]);
assert.equal(manual[0].points[0].stage, "已关联");
assert.equal(linked([one, two], { threads: [thread] })[0].title, thread.title);
assert.equal(linked([one, two], { threads: [thread], followups: [link] })[0].title, thread.title);
assert.equal(linked([one, two], { threads: [thread] }, [a,b], { readingFeedback: [pause({ date: b.date, eventId: two.id })] }).length, 0);
assert.equal(linked([one, two], { followups: [{ ...link, status: "paused" }], threads: [thread] }).length, 0);
assert.equal(linked([one, two], { followups: [{ ...link, date: "2027-01-01" }] }).length, 0);
assert.equal(linked([one, { ...two, status: "planned" }], { threads: [thread] }).length, 0);
assert.equal(linked([one, { ...two, dirty: true }], { threads: [thread] }).length, 0);
assert.equal(linked([one, { ...two, feedback: { value: "rejected" } }], { threads: [thread] }).length, 0);
assert.equal(linked([one, two, two], { threads: [thread] }).length, 0);
assert.equal(linked([one, { ...two, traces: [], summary: "出现了很好的结果。" }], { threads: [thread] }).length, 0);
assert.equal(linked([one, two], { threads: [thread] }, [a, { ...b, answerTexts: [...b.answerTexts, ...b.answerTexts] }]).length, 0);
assert.equal(linked([one, two], { threads: [thread] }, [a, { ...b, transcriptError: true }]).length, 0);

// The same two records are read backwards by journal writing and forwards
// by Later. Only a dated confirmation or a manual thread permits an
// otherwise anonymous outcome; a person or project is merely a cue.
const personal = [one, two].map(row => ({ ...row, elements: [{ kind: "person", name: "阿禾" }] }));
const campaign = [one, two].map(row => ({ ...row, elements: [{ kind: "project", name: "春季画展" }] }));
assert.equal(linked(personal, {}).length, 0);
assert.equal(linked(campaign, {}).length, 0);
assert.equal(linked(campaign, { followups: [{ ...link, date: a.date }] }).length, 0, "a confirmation cannot precede its outcome");
const eventRefs = [one, two].map(row => ({ eventId: row.id, date: row.date }));
const split = feedbackRule("apart", eventRefs);
assert.equal(linked(campaign, { threads: [thread], followups: [link] }, [a,b], { readingFeedback: [split] }).length, 0);
const indexed = { entries: [a,b], eventRecords: [one,two] };
const through = (asOf, plugin = {}, memories = [], observations = [], privacyThrough = asOf) =>
  readingSnapshot(indexed, plugin, memories, observations, new Set(), asOf, privacyThrough);
assert.deepEqual(Array.from(through(a.date).entries, e => e.date), [a.date]);
assert.deepEqual(Array.from(through(a.date).eventRecords, e => e.id), [one.id]);
assert.equal(through("2026-02-30").entries.length, 0);
const undated = { filePath: b.filePath, answerTexts: b.answerTexts };
const fallback = (records, rules = []) => readingSnapshot({ entries: [undated], eventRecords: records },
  { readingFeedback: rules }, [], [], new Set(), b.date);
assert.equal(fallback([two]).entries[0].date, b.date);
assert.ok(!JSON.stringify(fallback([two]).entries).includes(b.answerTexts[0]));
assert.equal(fallback([two], [pause(manual[0].points[0].ref)]).entries.length, 0);
assert.equal(fallback([two, { ...two, id: "conflict", date: a.date }]).entries.length, 0);
assert.equal(undated.date, undefined);
const rejected = { callbackHistory: [{ id: "event:" + one.id, feedback: "rejected", date: b.date }] };
assert.equal(through(a.date, rejected).entries.length, 1);
assert.equal(through(a.date, rejected, [], [], b.date).entries.length, 0, "today's privacy choices still apply to older reading");
assert.equal(through(a.date, {}, [], [{ generatedAt: b.date, inquiry: { id: "later", status: "closed" },
  evidence: [{ eventId: one.id }] }]).entries.length, 1, "a later decision cannot rewrite an earlier snapshot");
const correction = { memoryId: "event:" + one.id, effectiveDate: a.date, at: b.date, status: "confirmed",
  text: "后来更正", original: { text: a.answerTexts[0] } };
const edits = { sharedMemory: { revisions: [correction] } };
assert.equal(through(a.date, edits).entries.length, 1);
assert.equal(through(b.date, edits).entries.length, 1);
edits.sharedMemory.revisions.push({ ...correction, text: correction.original.text });
const restored = { id: correction.memoryId, status: "active", revision: "undo", text: correction.original.text, retrievalText: correction.original.text };
assert.equal(through(b.date, edits, [restored]).entries.length, 2, "undo restores direct and projected reading");
assert.equal(through(b.date, edits, [{ ...restored, status: "needs-review" }]).entries.length, 1, "a stale source still requires review");
const quiet = writingMemoryScope(indexed, [], [pause(manual[0].points[0].ref)], b.date);
assert.deepEqual(Array.from(quiet.blockedEvidenceIds), ["evidence:event:" + two.id], "a quote pause also covers the event in report handoffs");
const replacedSource = { id: "event:" + one.id, revision: "amended", sources: [{ id: "event:" + two.id }], counterSources: [] };
assert.equal(writingMemoryScope(indexed, [replacedSource], [split], b.date).items.length, 0,
  "changing the support list cannot reunite separated sources");
assert.equal(writingMemoryScope(indexed, [], [split], b.date).blockedEvidenceIds.length, 0);
assert.equal(writingMemoryScope(indexed, [], [pause(eventRefs[1])], a.date).blockedEvidenceIds.length, 0);
assert.equal(indexed.entries.length, 2);

const anchor = make("2026-02-01", first);
const target = make("2026-02-02", done);
const exact = entries => journalLater({ entries }, { filePath: anchor.filePath, today, paragraphs: [first] });
assert.equal(exact([anchor, target])[0].points.length, 1);
assert.equal(exact([anchor, anchor, target]).length, 0);
assert.equal(exact([anchor, target, target]).length, 0);
assert.equal(exact([anchor, { ...target, date: anchor.date }]).length, 0);
assert.equal(exact([anchor, { ...target, date: "2026-02-30" }]).length, 0);
assert.equal(exact([anchor, { ...target, eventState: "invalid" }]).length, 0);
assert.equal(exact([anchor, { ...target, diary: done, answerTexts: [] }]).length, 0);
assert.equal(exact([{ ...anchor, answerTexts: [first, first] }, target]).length, 0);
assert.equal(exact([anchor, { ...target, answerTexts: [done, done] }]).length, 0);
assert.equal(exact([anchor, { ...target, answerTexts: [signed] }, { ...target, filePath: "other.md" }])[0].points[0].ref.text, done);
const both = { ...target, answerTexts: [done + signed] };
const recordFor = (entry, text, id, status = "occurred") => ({ ...record(entry,id), status, traces: [{ evidence: text }] });
const automatic = (entries, eventRecords = [], longMemory = {}) =>
  journalLater({ entries, eventRecords }, { filePath: entries[0].filePath, today, paragraphs: entries[0].answerTexts, longMemory });
const manualFollowup = { threads: [{ title: "在跟进", eventIds: ["a","b"] }] };
for (const status of ["planned","uncertain"]) {
  const events = [recordFor(anchor, first, "a"), recordFor(both, done, "b"), recordFor(both, done, "not-yet", status),
    recordFor(both, signed, "fact")];
  const result = automatic([anchor,both], events, manualFollowup);
  assert.deepEqual(description(result[0]), [[both.date,"进展",signed]]);
  assert.equal(automatic([anchor, { ...both, events }])[0].points[0].ref.text, signed);
}
const sw = make("2024-02-28", "我想学游泳。");
const early = make("2024-03-05", "今天第一次参加游泳课。"), week = make("2024-03-06", "今天终于学会了游泳。");
assert.deepEqual(description(automatic([sw,early,week])[0]), [[week.date,"进展",week.answerTexts[0]]]);
const linkedSwim = automatic([sw,early], [record(sw,"a"), record(early,"b")], manualFollowup);
assert.equal(linkedSwim[0].points[0].stage, "已关联");
const second = "我在考虑要不要接春山项目。";
const twice = { ...anchor, answerTexts: [first + second] };
const anon = make(target.date, "电话接通了，也收到了那一封回信。");
assert.equal(automatic([twice,anon], [recordFor(twice,second,"a"),record(anon,"b")], manualFollowup)[0].origin.text, second);
process.stdout.write("Journal later passed: paragraph anchors, dated verbatim follow-ups, uncertain matches, consent, live verification, manual links and period cutoffs.\n");
