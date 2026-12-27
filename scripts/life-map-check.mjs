import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const {
  buildLibrary, rangeOf, growthStops, growthLevel, frameAt,
  featuredNodes, graphFor, matchingRows, diaryQuote
} = await loadWeeklyTestModule("src/life-map/model.ts");

const date = offset => new Date(Date.UTC(2024, 0, 1 + offset)).toISOString().slice(0, 10);
const journal = (day, sessionIndex, themes, diary = "") => ({
  date: date(day), filePath: `fixtures/d${day}.md`, sessionIndex, themes, diary
});
const event = ({ filePath, sessionIndex }, ...elements) => ({
  filePath, sessionIndex, elements: elements.map(([kind, name]) => ({ kind, name }))
});
const rawSources = rows => Array.from(rows, row => row.source);
const edgeBetween = (graph, a, b) => graph.edges.find(edge =>
  (edge.a === a && edge.b === b) || (edge.a === b && edge.b === a));

// Each session is a diary, each recording day advances growth only once.
// Another file and another session may reuse the same day and session index respectively.
const morning = journal(0, 0, ["样本展厅", "测试访客", "今天"], "  测试访客  \n到了样本展厅。 ");
const evening = journal(0, 1, ["阅读", "阅读"], "独自阅读。");
const addendum = journal(0, 2, [], "在展厅再次遇见测试访客。");
const otherFile = { ...journal(0, 0, ["标本盒"]), filePath: "fixtures/other.md" };
const later = journal(30, 0, ["样本展厅"], "测试访客在样本展厅闭馆前到达。");
const last = journal(31, 0, ["明信片"]);
const visitor = ["person", "测试访客"];
const hall = ["place", "样本展厅"];
const snapshot = {
  entries: [
    last, evening, morning, otherFile, later, addendum,
    { ...morning, themes: ["重复导入"] },
    { ...later, date: "2024-02-30", filePath: "fixtures/invalid.md" },
    { ...later, filePath: "" }
  ],
  eventRecords: [
    event(morning, visitor, visitor, ["person", "自己"]),
    event(morning, hall, visitor, hall),
    event(evening, hall, ["activity", " 阅读 "]),
    event(addendum, visitor, hall),
    event(later, hall, visitor),
    event({ ...last, sessionIndex: 99 }, ["place", "孤立记录"])
  ]
};
const library = buildLibrary(snapshot);
assert.deepEqual([...library.dates], [date(0), date(30), date(31)]);
assert.equal(library.rows.length, 6);
assert.deepEqual([...library.subjects.keys()].sort(), [
  "person:测试访客", "place:样本展厅", "theme:标本盒", "theme:阅读", "theme:明信片"
].sort());
const person = "person:测试访客", place = "place:样本展厅", books = "theme:阅读";
const initial = frameAt(library, date(0));
assert.equal(initial.journals, 4);
assert.equal(initial.nodes.get(person).count, 1);
assert.equal(initial.nodes.get(place).count, 1);
assert.equal(initial.nodes.get(books).level, 0);
assert.deepEqual(rawSources(matchingRows(initial, books)), [evening]);
assert.deepEqual(rawSources(matchingRows(initial, "theme:标本盒")), [otherFile]);
assert.deepEqual(rawSources(matchingRows(initial, person, place)), [addendum, morning]);
assert.equal(initial.nodes.has("theme:明信片"), false);

const middle = frameAt(library, date(30));
const featured = featuredNodes(middle);
const graph = graphFor(middle, new Set(), person, featured);
assert.equal(middle.nodes.get(place).count, 2);
assert.equal(edgeBetween(graph, person, place).count, 3);
assert.equal(edgeBetween(graph, books, place).count, 1);
assert.equal(edgeBetween(graph, books, person), undefined, "Separate sessions must never create a shared edge");
assert.equal(edgeBetween(graph, "theme:标本盒", place), undefined);
assert.equal(graph.edges.length, 2);
assert.equal(matchingRows(middle, books, person).length, 0);
for (const { a, b, count } of graph.edges) {
  const rows = matchingRows(middle, a, b);
  assert.equal(rows.length, count);
  assert.deepEqual(rawSources(rows), rawSources(matchingRows(middle, b, a)));
}
const originals = matchingRows(middle, place, person);
assert.deepEqual(rawSources(originals), [later, addendum, morning]);
assert.equal(originals[2].source, morning);
assert.equal(diaryQuote(originals[2], "测试访客"), "测试访客 到了样本展厅。");
assert.equal(diaryQuote(matchingRows(initial, "theme:标本盒")[0], "标本盒"), "打开当天的日记");
const long = { source: { diary: "前".repeat(100) + "样本展厅" + "后".repeat(100) } };
assert.match(diaryQuote(long, "样本展厅", 16), /^…前+样本展厅后+…$/);

// Hiding must apply to selected and featured nodes too. It must not mutate the underlying frame.
const filtered = graphFor(middle, new Set(["person"]), person, featured);
assert.equal(filtered.nodes.has(person), false);
assert.equal(filtered.edges.length, 1);
assert.equal(edgeBetween(filtered, place, books).count, 1);
const invisible = graphFor(middle, new Set(["person", "place", "theme"]), place, featured);
assert.equal(invisible.nodes.size, 0);
assert.equal(invisible.edges.length, 0);
assert.equal(middle.nodes.has(person), true);
assert.equal(initial.nodes.get(place).count, 1);
const scoped = rangeOf(library, date(30), date(31));
assert.deepEqual([...scoped.dates], [date(30), date(31)]);
const scopedFrame = frameAt(scoped, date(30));
assert.deepEqual(rawSources(scopedFrame.rows), [later]);
assert.equal(scopedFrame.nodes.get(place).first, date(30));
assert.equal(scopedFrame.nodes.get(place).count, 1);
assert.equal(scopedFrame.nodes.has(books), false);
assert.equal(frameAt(scoped, date(31)).journals, 2);
assert.equal(rangeOf(library, date(1), date(29)).rows.length, 0);

// Both elapsed time and number of distinct days matter, including leap day.
for (const [count, span, expected] of [
  [1, 0, 0], [2, 1, 1], [3, 120, 1], [4, 29, 1], [4, 30, 2],
  [6, 120, 2], [7, 119, 2], [7, 120, 3]
]) {
  assert.equal(growthLevel(count, date(0), date(span)), expected, `${count} days over ${span} elapsed days`);
}
const days = [0, 1, 2, 30, 60, 119, 120];
const recurring = days.map((d, i) => journal(d, 0, [
  "阅读", "折纸样本", ...(i < 6 ? ["读书"] : []),
  ...(i < 4 ? ["编程"] : []), ...(i < 2 ? ["摄影"] : [])
]));
const series = buildLibrary({
  entries: [...recurring, journal(300, 0, [])],
  eventRecords: recurring.map(entry => event(entry, ["group", "阅读小组"]))
});
assert.deepEqual(days.map(d => frameAt(series, date(d)).nodes.get(books).level), [0, 1, 1, 2, 2, 2, 3]);
const complete = frameAt(series, date(300));
assert.equal(complete.nodes.get(books).level, 3, "Idle days cannot erase prior growth");
for (const id of ["theme:折纸样本", "person:阅读小组"]) {
  const dot = complete.nodes.get(id);
  assert.equal(dot.count, 7);
  assert.equal(dot.art, "");
  assert.equal(dot.level, 0);
}
const highlights = featuredNodes(complete);
assert.deepEqual(Array.from(highlights, n => n.art), ["books", "code", "camera"]);
const first = frameAt(series, date(0));
const firstGraph = graphFor(first, new Set(), books, highlights);
assert.equal(firstGraph.nodes.get(books).level, 0, "Later featured art cannot leak into earlier frames");
assert.equal(firstGraph.nodes.get(books).count, 1);
const singleDay = frameAt(rangeOf(series, date(120), date(120)), date(120));
assert.equal(singleDay.nodes.get(books).level, 0);
assert.equal(graphFor(singleDay, new Set(), "theme:摄影", highlights).nodes.has("theme:摄影"), false);
for (let n = 0; n <= series.dates.length; n++) {
  const dates = series.dates.slice(0, n);
  const stops = [...growthStops(dates)];
  if (n <= 4) assert.deepEqual(stops, [...dates]);
  else {
    assert.equal(stops.length, 4);
    assert.equal(stops[0], dates[0]);
    assert.equal(stops.at(-1), dates.at(-1));
    assert.ok(stops.every((s, i) => dates.includes(s) && (!i || s > stops[i - 1])));
  }
}

// A rare selected subject must survive the display budget, including in a crowded index.
const numerous = Array.from({ length: 32 }, (_, i) => "模拟主题" + i);
const many = buildLibrary({
  entries: Array.from({ length: 90 }, (_, i) => journal(i, 0, i ? numerous : [...numerous, "稀有样本"])),
  eventRecords: []
});
const denseFrame = frameAt(many, date(89));
const dense = graphFor(denseFrame, new Set(), "theme:稀有样本", featuredNodes(denseFrame));
assert.equal(dense.nodes.size, 18);
assert.equal(dense.nodes.get("theme:稀有样本").count, 1);
assert.ok(dense.edges.every(edge => dense.nodes.has(edge.a) && dense.nodes.has(edge.b)));
assert.equal(denseFrame.nodes.size, 33);

// The rings show recording days independently of the optional illustration.
const { atlasRing, atlasSize, atlasStrands, positionAtlas } = await loadWeeklyTestModule("src/life-map/layout.ts");
for (const [count, bands] of [[1, 0], [2, 1], [3, 1], [4, 2], [6, 2], [7, 3], [120, 3]]) {
  assert.equal(atlasRing(count, false).bands, bands);
}
assert.equal(positionAtlas(graph, false, false).get(person).ring.bands, 1);
assert.equal(positionAtlas(graph, false, false).get(person).label, "测试访客");

// Dense labels and rings stay within the workspace, including comparison thumbnails.
const crowded = { ...dense, nodes: new Map([...dense.nodes].map(([id, node]) =>
  [id, { ...node, name: "横跨几个月的长线索" + node.name, count: 90 }])) };
for (const [narrow, small] of [[true, false], [false, false], [false, true]]) {
  const { width, height } = atlasSize(narrow, small);
  const layout = positionAtlas(crowded, narrow, small);
  const entries = [...layout.values()];
  assert.equal(entries.length, 18);
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i];
    assert.equal(a.ring.bands, 3);
    assert.ok(a.label.endsWith("…"));
    assert.ok(a.x >= a.rx && a.x <= width - a.rx && a.cy >= a.ry && a.cy <= height - a.ry);
    for (const b of entries.slice(i + 1)) {
      assert.ok(Math.abs(a.x - b.x) >= a.rx + b.rx - .01 || Math.abs(a.cy - b.cy) >= a.ry + b.ry - .01);
    }
  }
  const selected = "theme:稀有样本";
  const main = [...atlasStrands(crowded, layout, selected)];
  assert.ok(main.length <= 8);
  assert.equal(main.filter(e => e.a === selected || e.b === selected).length, 2);
  assert.ok(main.every(e => dense.edges.includes(e)), "No invented links");
}
const cars = buildLibrary({entries:[journal(0,0,["买车","开车","汽车","买电车","Model Y","Vibe Coding"])],eventRecords:[]});
const carFrame = frameAt(cars, date(0));
const carMap = graphFor(carFrame,new Set(),"",[]);
assert.equal(carMap.nodes.size, 6, "Similar illustration motifs must not obscure separate subjects");
const visual = positionAtlas(carMap, false, false, undefined, name => name.length * 10);
assert.equal(visual.get("theme:model y").label, "Model Y");
assert.equal(visual.get("theme:vibe coding").label, "Vibe Coding");

for (const entries of [[], [journal(0, 0, ["今天", "自己", " "])]]) {
  const empty = buildLibrary({ entries, eventRecords: [] });
  const frame = frameAt(empty, date(0));
  assert.equal(frame.journals, entries.length);
  assert.equal(featuredNodes(frame).length, 0);
  assert.equal(matchingRows(frame, books).length, 0);
  const blank = graphFor(frame, new Set(), books, highlights);
  assert.equal(blank.nodes.size, 0);
  assert.equal(blank.edges.length, 0);
}
process.stdout.write("Life map passed: isolated sessions, source links, ranges, growth, snapshots, hidden subjects, rings, layout, text sizing, major relationships, highlights and empty states.\n");

async function checkLifeStages() {
  const { stageLibrary, includesTerm, eventsFor } = await loadWeeklyTestModule("src/life-map/stage-library.ts");
  const { lifeJourney, distance, season } = await loadWeeklyTestModule("src/life-map/stages.ts");
  const { stagePassages, returnPassages } = await loadWeeklyTestModule("src/life-map/stage-passages.ts");
  const { locateAnswer } = await loadWeeklyTestModule("src/answer-reference.ts");
  const { eligibleEntries } = await loadWeeklyTestModule("src/local-diary.ts");
  const { readStageNames, nameFor, changedNames } = await loadWeeklyTestModule("src/life-map/stage-names.ts");
  const { default: MindTrace } = await loadWeeklyTestModule("src/main.ts");
  const note = (day, text, themes = [], index = 0) => {
    const entry = journal(day, index, themes, text);
    Object.defineProperty(entry, "answerTexts", { value: [text] });
    return entry;
  };
  const read = (entries, eventRecords = [], state) => lifeJourney(stageLibrary({ entries, eventRecords }, state, date(1000)));
  const run = "theme:跑步";
  assert.equal(read([]).stages.length, 0);
  assert.equal(season("2025-12-24"), "冬");
  assert.equal(season("2026-01-01"), "冬");
  assert.equal(distance("2024-02-28", "2024-03-01"), 2);
  const raw = note(0, "和小林在河边跑步，今天风很大。");
  const one = read([raw, raw, note(0, "晚上跑步回家。", [], 1), note(1001, "摄影"), { ...raw, date: "2024-02-31", filePath: "invalid.md" },
    { ...note(12, "跑步"), eventState: "invalid" }]);
  assert.equal(one.stages.length, 1);
  assert.equal(one.stages[0].rows.length, 2, "Retain both sessions, but not repeated index rows");
  assert.equal(one.stages[0].mentions.get(run).length, 1);
  assert.equal(one.stages[0].mentions.get("person:小林").length, 1);
  assert.equal(one.stages[0].changes.length, 0);
  assert.equal(one.stages[0].rows[0].source, raw, "Keep the private non-enumerable answer");
  assert.equal(JSON.stringify(raw).includes("answerTexts"), false);
  const sparse = read([note(0, "风。"), note(9, "夜里很静。"), note(12, "在家。")]);
  assert.equal(sparse.stages.length, 1);
  assert.equal(sparse.stages[0].topics.length, 0);
  assert.equal(stagePassages(sparse.stages[0], sparse.library).length, 3, "Read even an untagged short original");
  assert.equal(includesTerm("train", "ai"), false);
  assert.equal(includesTerm("今天用ai写下想法", "ai"), true);

  const chapters = ["跑步", "摄影", "读书", "跑步"].flatMap((theme, i) =>
    Array.from({ length: 10 }, (_, j) => note(300 + i * 60 + j * 6, "第" + (j + 1) + "次和朋友一起" + theme + "。", [theme])));
  const journey = read(chapters.slice().reverse());
  const { stages } = journey;
  assert.deepEqual(Array.from(stages, s => s.title), ["跑步", "摄影", "读书", "跑步"]);
  assert.deepEqual(Array.from(stages, s => s.start), [300,360,420,480].map(date));
  assert.deepEqual(Array.from(read(chapters).stages, s => s.start), Array.from(stages, s => s.start));
  assert.equal(stages[0].changes.length, 0);
  assert.ok(stages[1].changes.some(c => c.id === "theme:摄影" && c.kind === "first"));
  assert.ok(stages[1].changes.some(c => c.id === run && c.kind === "less" && c.from === 10 && c.to === 0));
  const reappeared = stages.at(-1).changes.find(c => c.id === run);
  assert.equal(reappeared.kind, "return");
  assert.equal(reappeared.before, date(354));
  assert.equal(reappeared.after, date(480));
  const pair = returnPassages(journey, stages.at(-1), run);
  assert.deepEqual(Array.from(pair, p => p.date), [date(354), date(480)]);
  assert.ok(pair.every(p => p.ref && p.text.includes("跑步")));
  const pauses = read([0,7,14,21,120,130,140,150].map(i => note(i, "去跑步了。")));
  assert.deepEqual(Array.from(pauses.stages, s => s.reason), ["start","gap"]);
  assert.equal(pauses.stages[1].changes.length, 0, "A break in writing cannot signify a return or a drop");
  const occasional = read([note(0, "跑步。"), note(30, "下雨。"), note(60, "放晴。"), note(90, "跑步。")]);
  assert.equal(occasional.stages.flatMap(s => s.changes).length, 0, "Two intervening dates do not establish a return");
  const stable = read(Array.from({ length: 150 }, (_, i) => note(i, "今天很好。", ["工作", i % 2 ? "下棋" : "烘焙"])));
  assert.equal(stable.stages.length, 1, "Alternating topics do not form chapters");
  const quiet = read(Array.from({ length: 370 }, (_, i) => note(i, "没有特别的事。", ["写作"])));
  assert.ok(quiet.stages.length > 1 && quiet.stages.slice(1).every(s => s.reason === "calendar" && !s.changes.length));
  assert.equal(quiet.stages.flatMap(s => s.dates).length, 370);
  const irregular = read([0,1,2,3,4,5,6,7,8,9,10,11,22,36,46,57,61,66,76,84].map(i => note(i, "一起做木工。", ["木工"])));
  assert.equal(irregular.stages.length, 1, "Frequency of writing alone is not a new topic");
  const recurrence = read(Array.from({ length: 70 }, (_, i) => note(i, "记下来。", [
    i < 35 ? "旅行" : "绘画", ...(i % 6 === 0 || i >= 35 ? ["手工"] : [])
  ])));
  assert.ok(recurrence.stages.at(-1).changes.some(c => c.kind === "more" && c.id === "theme:手工"));

  // A strong subsequent change cannot provide evidence for an extra,
  // unsupported cut within the preceding chapter.
  const near = read([
    ...[0,8,19,29,36,43,52,59].map(d => journal(d,0,["跑步"])),
    ...[69,80,92,102,111,121,131,142].map((d,i) => journal(d,0,[...([0,2,4,5].includes(i) ? ["职业方向"] : []), ...([1,2,3,4,6,7].includes(i) ? ["换工作"] : [])])),
    ...[151,161,169,180,190,200,210,221,232].map(d => journal(d,0,["个人项目","青杉项目"]))
  ]);
  assert.deepEqual(Array.from(near.stages, s => s.start), [0,69,151].map(date));
  assert.equal(near.stages.at(-1).title, "青杉项目");

  const contacts = [note(10,"阿青陪我去打样。",["春天"]), note(18,"和青青聊到青杉项目。",["春日"]), note(25,"青杉项目和青青都写进了日记。")];
  const people = [event(contacts[0], ["person","阿青"]), event(contacts[1], ["person","青青"], ["project","青杉项目"])];
  const linked = read(contacts, people, { groups: [
    { id:"a",kind:"entity",label:"青禾",members:["person:阿青","person:青青"] },
    { id:"b",kind:"theme",label:"春游",members:["春天","春日"] }
  ] });
  assert.equal(linked.mentions.get("person:青禾").length, 3);
  assert.equal(linked.mentions.get("theme:春游").length, 2);
  assert.ok(linked.library.projects.has("theme:青杉项目"));
  assert.equal(linked.mentions.get("theme:青杉项目").length, 2, "Recognize a known project in an untagged note");
  assert.equal(stagePassages(linked.stages[0], linked.library, "person:青禾").length, 3);
  const sameDay = read([contacts[0]], [
    { ...people[0], title:"一起打样" }, { ...event(contacts[0],["place","河岸"]),title:"傍晚过桥" }
  ], { groups: [{ id:"a",kind:"entity",label:"青禾",members:["person:阿青","person:青青"] }] });
  assert.equal(eventsFor(sameDay.library, contacts[0]).length, 2);
  assert.deepEqual(Array.from(eventsFor(sameDay.library, contacts[0], "person:青禾"), item => item.title), ["一起打样"]);
  const ambiguous = read(contacts, [event(contacts[0], ["person","青青"]),event(contacts[1], ["place","青青"])]);
  assert.ok(!ambiguous.library.rows[2].ids.has("place:青青") && !ambiguous.library.rows[2].ids.has("person:青青"));
  const corrected = eligibleEntries({ entries:contacts,eventRecords:[{...people[0],id:"e1"},{...people[1],id:"e2"}] },
    { longMemory:{followups:[{date:"2024-01-02",eventId:"e1",status:"paused"}]} },[{id:"event:e2",revision:2}]);
  assert.deepEqual(Array.from(corrected, e => e.filePath), [contacts[2].filePath]);
  const filtered = read(corrected, people);
  assert.ok(!filtered.library.subjects.has("person:阿青"), "Excluded sessions cannot supply entities");

  const source = note(51, "我决定先把原型发出去。第二天再看反馈。", ["原型"]);
  const plain = journal(55, 0, ["原型"], "原型还有一处需要完善。");
  const unrelated = note(65, "今天出门时下了大雨。", ["原型"]);
  const highlight = note(72, "原型已经上线了。", ["原型"]);
  highlight.keptLines = [{ start:0, text:"原型已经上线了。" },{start:1,text:"原型已经上线了。"}, { start:0,text:"原型",pending:true }];
  const evidence = read([source, plain, unrelated, highlight]);
  const extracts = stagePassages(evidence.stages[0], evidence.library, "theme:原型");
  assert.deepEqual(Array.from(extracts, e => e.kind), ["决定", "日记正文", "我的划线"]);
  assert.equal(extracts[0].text,"我决定先把原型发出去。");
  assert.ok(!extracts[1].ref && extracts[1].bodyExcerpt && extracts[2].highlight);
  assert.ok(!extracts.some(item => "answer" in item), "Only a short excerpt and reference may leave the selector");
  const doc = { date:source.date,sessions:[{transcriptAnswers:[{answer:source.diary}]}] };
  assert.equal(locateAnswer(doc, extracts[0].ref).sessionIndex,0);
  doc.sessions[0].transcriptAnswers[0].answer += "后来改了。";
  assert.equal(locateAnswer(doc, extracts[0].ref),null);
  const uncertain = read([note(0,"如果我决定去北京呢？"), note(8,"小张决定先去一趟。")]);
  assert.ok(stagePassages(uncertain.stages[0], uncertain.library).every(item => item.kind === "原话"));
  const names = readStageNames([null,{}, {start:date(4),end:date(2),title:"无效"}, {start:date(4),end:date(7),title:"   "},
    {start:date(0),end:date(55),title:" 秋天\n 的小路 ",extra:"never save this"}]);
  assert.equal(names.length, 1);
  assert.equal(names[0].title, "秋天 的小路");
  assert.equal(names[0].extra, undefined);
  assert.equal(nameFor({start:date(0),end:date(74)}, names).title, names[0].title);
  assert.equal(nameFor({start:date(0),end:date(4)}, names), undefined, "Don't attach a name to a newly split episode");
  assert.throws(() => changedNames(names, names[0], "旧名", "新名"), /更新/);
  assert.throws(() => changedNames(names, names[0], names[0].title, "新".repeat(49)), /48/);
  const plugin = new MindTrace();
  plugin.isPrivacyUnlocked = () => true;
  const writes = [];
  plugin.persist = async () => { writes.push(plugin.durableData()); };
  assert.equal("lifeStageNames" in plugin.durableData(), false);
  await plugin.renameLifeStage(stages[0], "", " 清晨的河岸 ");
  assert.deepEqual(Object.keys(writes[0].lifeStageNames[0]).sort(), ["end","start","title"]);
  assert.ok(!JSON.stringify(writes[0]).includes("次和朋友"));
  const sameTime = await Promise.allSettled(["第一次晨跑", "不应覆盖"].map(title => plugin.renameLifeStage(stages[0],"清晨的河岸",title)));
  assert.deepEqual(sameTime.map(task => task.status),["fulfilled","rejected"]);
  plugin.persist = async () => { throw new Error("test disk full"); };
  await assert.rejects(plugin.renameLifeStage(stages[0], "第一次晨跑", "改名"), /disk full/);
  assert.equal(plugin.lifeStageNames[0].title, "第一次晨跑");
  plugin.isPrivacyUnlocked = () => false;
  await assert.rejects(plugin.renameLifeStage(stages[0],"第一次晨跑",""), /解锁/);
  plugin.isPrivacyUnlocked = () => true;
  plugin.persist = async () => {};
  await plugin.renameLifeStage(stages[0], "第一次晨跑", "");
  assert.equal("lifeStageNames" in plugin.durableData(), false);
  process.stdout.write("Life stages passed: chronology, sustained shifts, silence, returns, dates, original answers, aliases, evidence, privacy, naming and write recovery.\n");
}

await checkLifeStages();
