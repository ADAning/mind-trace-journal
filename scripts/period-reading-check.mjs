import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { indexOriginalJournals, loadWeeklyTestModule, TestFile } from "./weekly-test-runtime.mjs";

const [storage, journals, repository, reader, reading, verify, engine, mirror] = await Promise.all([
  "storage", "saved-journal", "weekly-report", "saved-weekly-report-view", "period-reading", "week-material", "review-engine", "mirror-sources"
].map(name => loadWeeklyTestModule("src/" + name + ".ts")));
const files = new Map();
const app = {
  metadataCache: { getFileCache: file => ({ frontmatter: file.frontmatter }) },
  vault: {
    getMarkdownFiles: () => [...files.values()],
    getAbstractFileByPath: path => files.get(path) ?? null,
    cachedRead: async file => file.body,
    read: async file => file.body,
    create: async (path, body) => {
      const file = new TestFile(path, journals.parseFrontmatter(body));
      file.body = body;
      files.set(path, file);
      return file;
    }
  }
};
const settings = { pathSchemaVersion: 2, rootFolder: "心迹测试", journalFolder: "日常", customInstructions: "" };
const writer = new storage.JournalRepository(app);
writer.ensureFolder = async () => {};
async function record(date, title, body, subject) {
  const event = { id: "activity-" + date, title, summary: body, status: "occurred", type: "experience",
    arguments: [{ role: "related", label: "活动", entity: { kind: "activity", name: subject } }], relations: [],
    traces: [{ kind: "thought", layer: "self_report", certainty: "stated", text: body, evidence: body }] };
  const ratings = { mood: 4, energy: 3, stress: 2 };
  await writer.save({ ratings, answers: [{ question: "今天记得什么？", answer: body }] },
    { diary: body, events: [event], facets: [], insights: [], themes: [subject] }, settings, new Date(date + "T20:15:00"));
}
await record("2026-02-02", "线稿画了一半", "等线稿都画好，我再跟大家去写生。", "河边写生");
await record("2026-02-10", "第一次去写生", "还差最后一条船没画，我先把本子放进包里了。", "河边写生");
await record("2026-02-12", "第二次去写生", "到河边一看，船开走了。回去只画了半页的水。", "河边写生");
await record("2026-02-13", "下班走小路", "公交车到了我也没上。路边的海棠开了。", "散步");
await record("2026-02-14", "晚饭", "汤里多放了两片姜。", "晚餐");
const period = { type: "weekly", start: "2026-02-09", end: "2026-02-15", status: "complete" };
const source = await new repository.WeeklyReportRepository(app).collect(period);
const records = [...source.events.records, ...source.comparisonEvents.records];
const ref = date => {
  const record = records.find(e => e.date === date);
  const evidence = engine.buildReviewEvidence({ period: { ...period, start: date, end: date }, entries: [], events: { records: [record] } })[0];
  return { id: evidence.id, date, filePath: record.filePath, eventId: record.id, fingerprint: verify.discoveryFingerprint(record) };
};
const [before, start, end, walk, soup] = ["02", "10", "12", "13", "14"].map(day => ref("2026-02-" + day));
const event = item => ({ date: item.date, text: records.find(r => r.id === item.eventId).summary, evidenceIds: [item.id], evidenceDates: [item.date] });
const callback = {
  id: "sketch", text: "上周说要等线稿都画好。这周还差一条船，你已经去了两次河边。", type: "outcome", confidence: "confirmed",
  previousEvidenceIds: [before.id], currentEvidenceIds: [start.id, end.id], evidenceIds: [before.id, start.id, end.id],
  evidenceDates: [before.date, start.date, end.date], evidenceRefs: [before, start, end]
};
const empty = { resolved: [], continuing: [], fading: [], closed: [], unconfirmed: [], carryForward: [] };
const report = {
  schemaVersion: 7, contentDesign: 2, preferencesSnapshot: { showAppendix: true },
  headline: "本子里有了半页的水", summary: "这周两次走到河边。后来船开走了，纸上留下了水纹。",
  chapters: [
    { title: "带着未画完的线稿出门", role: "primary", synopsis: "星期二把画具放进了包里。", eventSequence: [event(start), event(end)], trajectory: {}, callback },
    { title: "下班路上的海棠", role: "supporting", synopsis: "走回家的那一天有了意外的发现。", eventSequence: [event(walk)], trajectory: {} }
  ],
  sideNotes: [event(soup)], experimentLoop: { previous: null, guidance: null }, coverage: { sourceDays: source.stats.days, lastRecordDate: soup.date },
  timeHandoff: { ...empty, resolved: [event(end)], fading: [{ ...event(walk), text: "后来没有再提到这条路。" }] }
};
const note = repository.weeklyReportMarkdown(source, report);
const text = note.slice(note.indexOf("\n# "));
let cursor = -1;
for (const part of [report.summary, report.chapters[0].title, callback.text, report.chapters[1].title, "## 本周侧记", "<details>", "## 时间交接", "### 渐出视野", "## 本周事件图谱"]) {
  const next = text.indexOf(part);
  assert.ok(next > cursor, part + " should follow the previous passage");
  cursor = next;
}
for (const item of [before, start, end, walk, soup]) {
  assert.ok(text.includes("[[" + item.filePath.slice(0, -3) + "|" + item.date + "]]"), "go straight to the correct journal folder");
}
assert.doesNotMatch(text, /## 带到下周|## 自选收束|### 一点观察/);
const parsed = reader.parseSavedReport(note, journals.parseFrontmatter(note));
const saved = reading.readingChapters(parsed)[0].callback;
assert.ok(await verify.verifyDiscovery(app, saved));
assert.equal(saved.text, callback.text);
assert.equal(reading.handoffGroups(parsed.timeHandoff).length, 2);
const context = reading.inquiryFromDiscovery(saved, parsed, "周记.md", report.chapters[0].title);
assert.ok(context.question.includes(report.chapters[0].title));
const descriptor = { filePath: context.reportPath, periodStart: period.start, periodEnd: period.end, modifiedAt: 1, periodStatus: "complete", report: parsed };
const origin = mirror.captureInquiryOrigin(context, descriptor, { eventRecords: records });
assert.deepEqual(Array.from(origin.evidenceDates), callback.evidenceDates);
assert.deepEqual(Array.from(origin.sources, item => item.eventId), [before.eventId, start.eventId, end.eventId]);
assert.throws(() => mirror.captureInquiryOrigin(context, { ...descriptor, periodStatus: "partial" }, { eventRecords: records }));
const muted = repository.weeklyReportMarkdown(source, { ...report, preferencesSnapshot: { topicAnalysisDepth: "off" }, timeHandoff: empty });
assert.doesNotMatch(muted.slice(muted.indexOf("\n# ")), /从前到现在|## 时间交接/);
assert.equal(reading.readingChapters(reader.parseSavedReport(muted, journals.parseFrontmatter(muted)))[0].callback, null);
assert.equal(reading.dateLinks({})(before.date, { evidenceRefs: [{ ...before, filePath: "注入]]\n# 新标题.md" }] }), before.date);
const legacy = repository.weeklyReportMarkdown(source, {
  ...report, contentDesign: undefined, headline: "标题中写到 ## 本周数字",
  chapters: report.chapters.map(chapter => ({
    ...chapter, callback: chapter.callback ?? null, trajectory: { current: chapter.eventSequence[0] }
  }))
});
const old = reader.parseSavedReport(legacy, journals.parseFrontmatter(legacy));
assert.equal(old.chapters.length, 2);
assert.equal(old.chapters[0].callback.text, callback.text);
assert.equal(old.headline, "标题中写到 ## 本周数字");
assert.equal(old.metrics.length, 3);
const monthly = { type: "monthly", start: "2026-02-01", end: "2026-02-28", status: "complete" };
const monthSource = await new repository.MonthlyReportRepository(app).collect(monthly);
const month = { contentDesign: 2, schemaVersion: 6, summary: "这个月只记下了几笔。", arc: [], moments: [], noticings: [], openEnds: [] };
const sparse = repository.monthlyReportMarkdown(monthSource, month);
assert.doesNotMatch(sparse, /## 几件事|## 想留住|## 现在回头看|## 进入下个月/);
assert.equal(reader.parseSavedReport(sparse, journals.parseFrontmatter(sparse)).summary, month.summary, "no details markup in sparse monthly summaries");
const oldMonth = repository.monthlyReportMarkdown(monthSource, { ...month, contentDesign: undefined, arc: [{ label: "河边", observation: "第一天。", evidenceDates: [start.date] }] });
assert.equal(reader.parseSavedReport(oldMonth, journals.parseFrontmatter(oldMonth)).arc[0].label, "河边");
const linked = repository.monthlyReportMarkdown(monthSource, { ...month, moments: [{ text: "只有半页水纹。", evidenceDates: [start.date, end.date], quote: "船开走了" }] });
assert.match(linked, /\[\[心迹测试\/日常\/2026-02-10\|2026-02-10\]\]/);
const savedMoment = reader.parseSavedReport(linked, journals.parseFrontmatter(linked)).moments[0];
assert.deepEqual(Array.from(savedMoment.evidenceDates), [start.date, end.date]);
assert.equal(savedMoment.quote, "船开走了");
assert.equal(savedMoment.text, "只有半页水纹。");
if (process.env.MINDTRACE_READING_FIXTURE) {
  const fixture = Object.fromEntries([...files].map(([key, file]) => [key, file.body]));
  fixture["心迹测试/报告/周报/" + period.start + "--" + period.end + ".md"] = note;
  await writeFile(process.env.MINDTRACE_READING_FIXTURE, JSON.stringify(fixture));
}
const priorFile = files.get(before.filePath);
priorFile.body = priorFile.body.replaceAll("等线稿都画好", "只想自己画");
priorFile.stat.mtime++;
assert.equal(await verify.verifyDiscovery(app, saved), false);
files.delete(before.filePath);
assert.equal(await verify.verifyDiscovery(app, saved), false);
process.stdout.write("Period reading passed: narrative order, date targets, opt-out, handoff, saved evidence, mirror handoff and stale links.\n");

async function checkLifePassages() {
  const { periodLife } = await loadWeeklyTestModule("src/period-life.ts");
  const { verifiedLife } = await loadWeeklyTestModule("src/period-life-ui.ts");
  const { originalJournal } = await loadWeeklyTestModule("src/original-journal.ts");
  const text = [
    ["2026-01-06","去河边看晚霞。"],
    ["2026-01-29","我一直担心春山项目不能按时交付。"],
    ["2026-02-02","春山项目这次卡在了验收环节。"],
    ["2026-02-06","春山项目终于顺利交付了。"],
    ["2026-02-07","自己做了一顿晚饭。"],
    ["2026-02-09","走路回家的路上，看到特别漂亮的晚霞。"],
    ["2026-02-10","今天妈妈打电话说，家里的桂花开了。"],
    ["2026-02-11","和多年没见的朋友聊到深夜。"],
    ["2026-02-12","我一直在考虑要不要换个城市生活。"],
    ["2026-02-13","和家人聊了很久，换城市的事还有些顾虑。"],
    ["2026-02-14","我把那张小时候的合影夹进了书里。","最后决定暂时留在原地，把手上的事慢慢做完。"],
    ["2026-02-15","想去海边看日落。"],
    ["2026-02-16","终于看到了海边的日落。"]
  ];
  const items = text.map(([date,...answerTexts]) => ({date,filePath:"片段/"+date+".md",diary:answerTexts.join("\n\n"),answerTexts,sessionIndex:0}));
  const photo = items[10];
  photo.keptLines = [{ start:0, text:photo.answerTexts[0] }];
  const weekBounds = { start:"2026-02-09", end:"2026-02-15", monthly:false };
  const monthBounds = { ...weekBounds, start:"2026-02-01", monthly:true };
  const whole = periodLife(items,monthBounds);
  assert.deepEqual(Array.from(whole.stories, row => row.title),["后来怎么样了","事情有了转折"]);
  assert.deepEqual(Array.from(whole.stories, row => [row.before.date,row.point?.date,row.after.date]),
    [["2026-01-29","2026-02-02","2026-02-06"],["2026-02-12","2026-02-13","2026-02-14"]]);
  assert.deepEqual(Array.from(whole.kept, row=>row.date),["2026-02-11","2026-02-14"]);
  assert.deepEqual(Array.from(whole.ordinary, row=>row.date),["2026-02-07","2026-02-09","2026-02-10"]);
  const week = periodLife(items,weekBounds);
  assert.deepEqual(Array.from(week.stories,s=>s.topic),["换城市"]);
  assert.equal(week.kept[0].highlight.text,photo.keptLines[0].text);
  assert.deepEqual(Array.from(week.ordinary,row=>row.date),["2026-02-09","2026-02-10"]);
  assert.equal(periodLife(items,{...weekBounds,stories:false}).stories.length,0);
  assert.equal(periodLife(items,{...weekBounds,stories:false}).kept[0].highlight.text,photo.keptLines[0].text);
  assert.equal(periodLife(items,{...weekBounds,end:"2026-02-13"}).stories.length,0);
  assert.equal(periodLife(items,monthBounds,{summary:text[3][1]}).stories.length,1);
  assert.equal(periodLife(items,weekBounds,{moments:[{quote:text[5][1]}]}).ordinary.length,1);
  assert.equal(periodLife(items,{...weekBounds,cover:[text[6][1]]}).ordinary.length,1);
  assert.equal(periodLife(items,weekBounds,undefined,[text[5][1],text[6][1]]).ordinary.length,0);
  const alternate = sentence => periodLife([items[1], { ...items[3],answerTexts:[sentence] }],monthBounds).stories;
  for (const sentence of ["秋山项目终于顺利交付了。","如果春山项目终于交付了就好了。","小明说春山项目交付了。","春山项目还没有完成。","春山项目预计下周交付了。"]) {
    assert.equal(alternate(sentence).length,0,sentence);
  }
  assert.equal(periodLife([{...photo,keptLines:[{...photo.keptLines[0],pending:true}]}],weekBounds).kept.length,0);
  assert.equal(periodLife([{...photo,keptLines:[{...photo.keptLines[0],start:2}]}],weekBounds).kept.length,0);
  assert.equal(periodLife([{...items[5],eventState:"invalid"}],weekBounds).ordinary.length,0);
  assert.equal(periodLife([{...items[5],answerTexts:[]}],weekBounds).ordinary.length,0);
  assert.equal(periodLife([{...items[5],answerTexts:[text[5][1],text[5][1]]}],weekBounds).ordinary.length,0);
  // Exercise live Markdown, including notes with an actual user highlight.
  const isolated = new Map();
  const vault = { getMarkdownFiles:()=>[...isolated.values()],getAbstractFileByPath:path=>isolated.get(path) ?? null,
    read:async f=>f.body,cachedRead:async f=>f.body,create:async (path,body)=>{
      const f = new TestFile(path,journals.parseFrontmatter(body));
      f.body=body; isolated.set(path,f); return f;
    } };
  const local = {app:{ vault,metadataCache:{getFileCache:f=>({frontmatter:f.frontmatter})} }, isPrivacyUnlocked:()=>true,
    createProvider:()=>assert.fail("local reading must not request a model")};
  const repo = new storage.JournalRepository(local.app);
  repo.ensureFolder = async()=>{};
  for (const item of items) {
    const answers = item.answerTexts.map(answer=>({kind:"quick",question:"随手记 · 12:05",answer}));
    const f = await repo.save({answers},originalJournal(answers),{...settings,rootFolder:"片段测试"},new Date(item.date+"T12:05:00"));
    if (item.keptLines) f.body = f.body.replace(/<!--\s*mind-trace-session:\s*(\{[^\n]+\})\s*-->/, (_,json) =>
      "<!-- mind-trace-session: "+JSON.stringify({...JSON.parse(json),highlights:item.keptLines})+" -->");
  }
  const original = [...isolated.values()].map(f=>f.body);
  const snap = await new journals.JournalHistoryIndex(local).load();
  const generated = periodLife(snap.entries,monthBounds);
  const checked = await verifiedLife(local,generated);
  assert.equal(checked.stories.length,2);
  assert.equal(checked.kept.at(-1).highlight.text,photo.keptLines[0].text);
  assert.equal(checked.ordinary.length,3);
  assert.deepEqual([...isolated.values()].map(f=>f.body),original,"reading cannot change any note");
  const changed = isolated.get(checked.stories[0].point.filePath);
  changed.body=changed.body.replaceAll("验收环节","其他地方");changed.stat.mtime++;
  const highlighted = isolated.get(checked.kept.at(-1).filePath);
  highlighted.body=highlighted.body.replace(/"highlights":\[[^\]]+\]/,'"highlights":[]');highlighted.stat.mtime++;
  isolated.delete(checked.ordinary[0].filePath);
  const refreshed = await verifiedLife(local,generated);
  assert.equal(refreshed.stories.length,1);
  assert.equal(refreshed.kept.length,1);
  assert.equal(refreshed.ordinary.length,2);
  process.stdout.write("Period life passed: stories, ordinary days, manual lines, deduplication, period cutoffs and stale-source handling.\n");
}
await checkLifePassages();

async function checkStorySelection() {
  const { periodLife, storiesIn } = await loadWeeklyTestModule("src/period-life.ts");
  const { verifiedLife } = await loadWeeklyTestModule("src/period-life-ui.ts");
  const rows = [
    ["2026-12-01", "我在考虑搬家，想每天少花一点时间在路上。"],
    ["2026-12-02", "和同事在办公室喝着咖啡开会。"],
    ["2026-12-03", "隔壁同事看了三套房，房租都涨了很多。"],
    ["2026-12-04", "下午和爸爸一起包饺子，包了一桌。"],
    ["2026-12-05", "今天照例买了一杯咖啡。"],
    ["2026-12-07", "下班后躺在阳台上发呆，什么都没做。"],
    ["2026-12-08", "今天又买了一杯咖啡。"],
    ["2026-12-09", "中午照例去买了杯咖啡。"],
    ["2026-12-10", "今天又是咖啡配面包。"],
    ["2026-12-11", "我陪朋友看了两套房，感觉房租很贵。"],
    ["2026-12-12", "明天去看两套房，如果合适的话就签合同。"],
    ["2026-12-13", "周末看了两套房，都比现在贵了一千多。"],
    ["2026-12-14", "刚接手青松方案，担心不能按时交付。"],
    ["2026-12-15", "青松方案第一轮试点失败了，几个路口的标记看不清。"],
    ["2026-12-16", "青松方案改为只在一条街试用。"],
    ["2026-12-17", "上午开会。晚上和多年没见的朋友聊到深夜。"],
    ["2026-12-18", "青松方案终于顺利交付了。"],
    ["2026-12-19", "回家路上没想到看到了双彩虹。"],
    ["2026-12-20", "收到一封学校送来的通知。"],
    ["2026-12-23", "算了算每月开支，决定暂缓搬家。"],
    ["2026-12-27", "青松方案第二期也交付了。"]
  ];
  const { snapshot, files, vault } = await indexOriginalJournals(rows);
  const { entries } = snapshot;
  const bounds = { start: "2026-12-01", end: "2026-12-26", monthly: true };
  const month = periodLife(entries.slice().reverse(), bounds);
  const day = row => Number(row.date.slice(8));
  const dates = array => Array.from(array, day);
  const find = n => entries.find(item => day(item) === n);
  const story = (life, topic) => storiesIn(life).find(item => item.topic === topic);
  const project = story(month, "青松方案"), move = story(month, "搬家");
  assert.deepEqual(dates(move.steps), [1,13,23], "the actual cost explains the later choice");
  assert.deepEqual(dates(project.steps), [14,15,16,18]);
  assert.deepEqual(Array.from(project.steps, item => item.role), ["起初","经过","转折","结果"]);
  assert.deepEqual(dates(month.ordinary), [4,7,19], "regular purchases cannot crowd out companionship, leisure or surprise");
  assert.deepEqual(dates(month.kept), [17]);
  const week = periodLife(entries, { ...bounds, start: "2026-12-14", end: "2026-12-20", monthly: false });
  assert.deepEqual(dates(week.stories[0].steps), [14,15,16,18]);
  assert.deepEqual(dates(week.ordinary), [19]);
  assert.deepEqual(dates(week.kept), [17]);
  assert.equal(story(periodLife(entries, { ...bounds, end: "2026-12-22" }), "搬家"), undefined);
  const savedLife = periodLife(entries, bounds, { summary: move.before.text + move.after.text });
  assert.equal(savedLife.stories.length, 1);
  assert.deepEqual(dates(savedLife.supplements[0].steps.filter(item => !item.inReport)), [13]);
  const protectedLife = periodLife(entries, { ...bounds, allow: refs => !refs.some(r => day(r) === 16) });
  assert.deepEqual(Array.from(protectedLife.stories, s => s.topic), ["搬家"]);
  const pending = [13,19].map(n => ({ date: find(n).date, filePath: find(n).filePath, sessionIndex: 0,
    status: n === 13 ? "uncertain" : "planned", verifiedQuote: find(n).answerTexts[0] }));
  const cautious = periodLife(entries, { ...bounds, records: pending });
  assert.deepEqual(dates(story(cautious, "搬家").steps), [1,23]);
  assert.ok(!dates(cautious.ordinary).includes(19));
  for (const text of ["青松方案暂时不错。","如果青松方案交付了就好了。","青松方案的第一版交付了。",
    "青松方案最后没有决定暂缓。","我听说青松方案交付了。","春山方案和青松方案都交付了。","同事把青松方案交付了。"]) {
    const answer = { ...find(18), answerTexts: [text] };
    assert.equal(periodLife([find(14), answer], bounds).stories.length, 0, text);
  }
  for (const text of ["我陪朋友看了两套房，都贵了一千。","昨天刷到看房视频。","同事去看了两套房，贵了一千。",
    "下午的报价比现在贵了一千多。","如果能看两套房就好了。","听说房租涨了一千。","我看了两套房屋装修教程。"]) {
    const answer = { ...find(13), answerTexts: [text] };
    const result = periodLife([find(1), answer, find(23)], bounds);
    assert.deepEqual(dates(result.stories[0].steps), [1,23], text);
    assert.equal(result.ordinary.length, 0, text);
  }
  const local = { app: { vault, metadataCache: { getFileCache: file => ({ frontmatter: file.frontmatter }) } } };
  const checked = await verifiedLife(local, month);
  assert.equal(checked.stories.length, 2);
  const changed = vault.getAbstractFileByPath(find(16).filePath);
  files.set(changed, files.get(changed).replaceAll("一条街", "三条街"));
  changed.stat.mtime++;
  assert.equal((await verifiedLife(local, month)).stories.length, 1, "verify the second middle step too");
  files.delete(vault.getAbstractFileByPath(find(1).filePath));
  assert.equal((await verifiedLife(local, savedLife)).supplements.length, 0, "the original context of a supplement is required");
  process.stdout.write("Period stories passed: complete sequences, sparse scenes, consent, date and source boundaries.\n");
}
await checkStorySelection();

async function checkYearReading() {
  const { yearStages } = await loadWeeklyTestModule("src/year-life.ts");
  const { verifiedLife } = await loadWeeklyTestModule("src/period-life-ui.ts");
  const first = ["今天开始做青松项目，第一张草图画在餐巾纸上。","青松项目的第一轮测试结束了。","初春又去河边跑步，风很大。","为青松项目找到了合适的木色。","青松项目第一批样品交付了。","青松项目终于交付了，桌上还放着那张餐巾纸。"];
  const middle = ["第一次上摄影课，在河岸等天黑。","周六的摄影课教了构图。","拍照时遇到一只小猫。","想学摄影，拍下四季的桥。","摄影课那天带错了镜头。","带上新相机去摄影展。","把摄影课的照片洗了出来。","傍晚出门拍照。"];
  const last = ["又回到河堤跑步，树都绿了。","夜跑时正好遇到朋友。","今天跑步时遇到了下雨。","第一次报名跑步比赛。","沿河边跑了五公里。","周六去了跑团。","晨跑结束，吃了碗面。","跑步时带上了毛巾。"];
  const day = i => new Date(Date.UTC(2025,0,2+i*5)).toISOString().slice(0,10);
  const selection = first.concat(middle,last).map((answer,i) => [day(i),answer]);
  const rows = [["2024-12-30","第一次接触摄影。"], ...selection, ["2025-07-04","今天又去摄影。"],["2026-01-01","第一次走进画室，开始画画。"]];
  const { snapshot, vault, files } = await indexOriginalJournals(rows);
  const period = { start:"2025-01-01", through:day(21) };
  const stages = yearStages(snapshot, period);
  assert.deepEqual(Array.from(stages, item => item.title), ["青松项目","摄影","跑步"]);
  assert.deepEqual(Array.from(stages, item => item.days), [6,8,8]);
  assert.deepEqual(Array.from(stages[0].lines, line => [line.label, line.item.date]), [["开始",day(0)],["告一段落",day(5)]]);
  assert.ok(stages[1].note.includes("摄影"));
  const again = stages[2].lines.find(l => l.previous);
  assert.equal(again.previous.date, day(2));
  assert.equal(again.item.date, day(14));
  assert.ok(stages.every(s => s.start >= period.start && s.end <= period.through && s.anchor >= s.start && s.anchor <= s.end));
  const inputs = stages.flatMap(s => s.lines.flatMap(l => l.previous ? [l.item,l.previous] : [l.item]));
  const local = { app: { vault, metadataCache: { getFileCache: f => ({ frontmatter: f.frontmatter }) } } };
  const notes = [...files.values()];
  const evidence = { stories:[], ordinary:[], kept:inputs };
  assert.equal((await verifiedLife(local,evidence)).kept.length, inputs.length);
  assert.deepEqual([...files.values()], notes, "reading the year must not rewrite the journal");
  const ignored = yearStages(snapshot,period,{ allow:(a,b) => a.date !== day(2) || b.date !== day(14) });
  assert.ok(!ignored.some(s => s.lines.some(l => l.previous?.date === day(2))));
  const names = [{ start:day(0), end:day(5), title:"那张餐巾纸" }];
  assert.equal(yearStages(snapshot,period,{ names })[0].title, names[0].title, "respect a chapter named in the map");
  const earlier = yearStages(snapshot, { ...period, through:day(10) });
  assert.ok(earlier.every(s => s.end <= day(10) && s.lines.every(l => !l.previous)));
  const pending = snapshot.entries.find(e => e.date === day(5));
  const eventRecords = [{ filePath:pending.filePath, sessionIndex:pending.sessionIndex, date:day(5), status:"uncertain",
    verifiedQuote: first[5], id:"unconfirmed", elements:[] }];
  const open = yearStages({ ...snapshot, eventRecords },period);
  assert.ok(!open[0].lines.some(l => l.label === "告一段落"), "neither samples nor unconfirmed events imply completion");
  const gap = selection.slice(0,6).concat(last.map((answer,i) => [day(i+22),answer]));
  const afterGap = yearStages((await indexOriginalJournals(gap)).snapshot, { ...period, through:"2025-12-31" });
  assert.ok(afterGap.length >= 2 && !afterGap.some(s => s.lines.some(l => l.previous)), "a missing stretch is not a return");
  const steady = Array.from({length:36},(_,i) => [day(i),"晚上在河边跑步，沿着熟悉的路回家。"]);
  assert.equal(yearStages((await indexOriginalJournals(steady)).snapshot, { ...period, through:"2025-12-31" }).length, 0,
    "mere calendar stops do not prove a shift");
  assert.equal(yearStages(snapshot,{ ...period, through:day(4) }).length,0);
  const removed = vault.getAbstractFileByPath(again.previous.filePath);
  files.delete(removed);
  assert.equal((await verifiedLife(local,evidence)).kept.length, inputs.length - 1, "check the earlier half of a return");
  process.stdout.write("Annual reading passed: mapped phases, named stages, returns, source checks, gaps and sparse years.\n");
}
await checkYearReading();
