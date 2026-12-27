import assert from "node:assert/strict";
import { loadWeeklyTestModule, TestFile, TestFolder, indexOriginalJournals } from "./weekly-test-runtime.mjs";
const [storage, saved, original, edits, timeline, versions, refs, marks] = await Promise.all([
  "storage","saved-journal","original-journal","paragraph-edit","timeline-notes","file-versions","answer-reference","reading-highlights"
].map(name=>loadWeeklyTestModule("src/"+name+".ts")));
const files = new Map();
let guard = () => {};
const vault = {
  getMarkdownFiles: () => [...files.values()].filter(file=>file instanceof TestFile),
  getAbstractFileByPath: path=>files.get(path) ?? null,
  createFolder: async path=>files.set(path,new TestFolder(path)),
  create: async (path,content)=>{
    assert.ok(!files.has(path), "never overwrite with create");
    const file = new TestFile(path,saved.parseFrontmatter(content));
    file.content=content; files.set(path,file);
    return file;
  },
  cachedRead: async file=>file.content,
  read: async file=>file.content,
  process: async (file,fn)=>{ guard(file); file.content=fn(file.content); file.stat.mtime++; }
};
const settings = {pathSchemaVersion:2,rootFolder:"Mind Trace",journalFolder:"日记"};
const app = { vault, metadataCache:{getFileCache:f=>({frontmatter:f.frontmatter})} };
const plugin = {app,settings,isPrivacyUnlocked:()=>true};
const repo = new storage.JournalRepository(app);
repo.ensureFolder=async()=>{};
const doc = file => saved.parseSavedJournal(file.content, saved.parseFrontmatter(file.content));
const read = file=>doc(file).sessions[0];
const quick = (time,answer)=>({question:"随手记 · "+time,answer});
const time = n=>new Date(2026,11,n,14,10);
const create = async (day,answers)=>repo.save({answers},original.originalJournal(answers),settings,time(day));
const phrase="到河边找小林。";
const answers = [quick("09:10",phrase),quick("17:20",phrase+"\n\n后来我们一起散步。")];
const file=await create(2,answers);
const targets=edits.paragraphTargets(read(file),[phrase,phrase,"后来我们一起散步。"]);
assert.equal(targets[1].start,phrase.length+2);
const after="到河边找小黄，走了一段。";
await repo.updateReading(file,file.content,{highlights:[{start:phrase.length+4,text:"小林"},{start:phrase.length*2+6,text:"散步"}]});
const old=file.content;
const change={paragraph:{...targets[1],after}};
const modified=await repo.updateReading(file,old,change);
assert.deepEqual(Array.from(read(file).transcriptAnswers,a=>a.answer),[phrase,after+"\n\n后来我们一起散步。"]);
assert.equal(read(file).diary,phrase+"\n\n"+after+"\n\n后来我们一起散步。");
assert.ok([...files.values()].some(f=>f.frontmatter?.["mind-trace-backup"] && versions.parseVersionMarkdown(f.content).content===old));
assert.equal(read(file).highlights.length,2);
assert.equal(read(file).highlights.find(h=>h.text==="散步").start, phrase.length+after.length+6);
assert.equal(read(file).highlights.find(h=>h.text==="小林").pending,true,"do not jump back to the first person");
assert.equal(await repo.updateReading(file,modified,{...change,undoFrom:old}),old);
const nameChange={paragraph:{...targets[1],after:"到河边找小黄。"}};
await repo.updateReading(file,old,nameChange);
assert.equal(read(file).highlights[0].text,"小黄");
assert.equal(read(file).highlights[0].start,phrase.length+4);
const now=file.content;
await assert.rejects(repo.updateReading(file,now,{...change,undoFrom:old}),/其他修改/);
await assert.rejects(repo.updateReading(file,old,change),/未覆盖/);
assert.equal(file.content,now);
const reserved="### 路上\n## 10:20\n**问题**\n> [!note]\n<!--x--> &#x26; \\n";
await repo.updateReading(file,now,{paragraph:{start:0,before:phrase,after:reserved}});
assert.equal(read(file).transcriptAnswers[0].answer,reserved);
assert.equal(read(file).transcriptAnswers[1].answer,"到河边找小黄。\n\n后来我们一起散步。");
const guarded=file.content;
await assert.rejects(repo.updateReading(file,guarded,{paragraph:{start:0,before:reserved,after:"   "}}),/不能为空/);
guard=target=>{target.content+="\n外部增加的文字";};
const newEdit={paragraph:{start:0,before:reserved,after:"来过。"}};
await assert.rejects(repo.updateReading(file,guarded,newEdit),/未覆盖/);
assert.ok(file.content.endsWith("外部增加的文字"));
file.content=guarded;
let unlocked=true;
guard=()=>{unlocked=false;};
await assert.rejects(repo.updateReading(file,guarded,newEdit,()=>{if(!unlocked)throw new Error("锁定");}),/锁定/);
assert.equal(file.content,guarded);
guard=()=>{};
const note={ diary:"去看了雪。\n\n风吹过衣角。", journalTitle:"老街", events:[], facets:[], themes:["雪"], insights:["下雪了。"] };
const written=await repo.save({answers:[{question:"今天去哪了？",answer:"在街上走了一会儿。"}]},note,settings,time(3));
const initialSession=read(written);
const editMain={paragraph:{start:0,before:"去看了雪。",after:"去看了初雪。"}};
await repo.updateReading(written,written.content,editMain);
assert.equal(read(written).diary,"去看了初雪。\n\n风吹过衣角。");
assert.equal(read(written).transcriptMarkdown,initialSession.transcriptMarkdown);
assert.equal(doc(written).journalTitle,"老街");
assert.deepEqual(read(written).insights,initialSession.insights);
await assert.rejects(repo.updateReading(written,written.content,{paragraph:{start:0,before:"去看了初雪。",after:"第一段\n### 章节"}}),/章节/);
const later="晚上和小林散步。";
await repo.supplementDiary(written,[quick("20:11",later)],written.stat.mtime);
await repo.supplementDiary(written,[quick("23:19","临睡前又下雪了。")],written.stat.mtime);
const lateIndex=read(written).diary.indexOf(later);
await repo.updateReading(written,written.content,{paragraph:{start:lateIndex,before:later,after:"晚上和小黄散步。"}});
assert.deepEqual(Array.from(read(written).transcriptAnswers,a=>a.answer),["在街上走了一会儿。","晚上和小黄散步。","临睡前又下雪了。"]);
assert.equal(read(written).diary,"去看了初雪。\n\n风吹过衣角。\n\n晚上和小黄散步。\n\n临睡前又下雪了。");
const crlf=await create(4,[quick("10:00","第一句。\n\n第二句。")]);
crlf.content=crlf.content.replace(/\n/g,"\r\n");
await repo.updateReading(crlf,crlf.content,{paragraph:{start:6,before:"第二句。",after:"第二段。"}});
assert.equal(read(crlf).diary,"第一句。\n\n第二段。");
assert.ok(!/(?<!\r)\n/.test(crlf.content));
await repo.supplementDiary(crlf,[quick("21:15","补了一段 **原话**。")],crlf.stat.mtime);
assert.ok(!/(?<!\r)\n/.test(crlf.content));
assert.equal(read(crlf).transcriptAnswers.at(-1).answer,"补了一段 **原话**。");
const outside=await create(5,[quick("10:10","原来的答案。")]);
outside.content=outside.content.replace("原来的答案。","只改了正文。");
await assert.rejects(repo.updateReading(outside,outside.content,{paragraph:{start:0,before:"只改了正文。",after:"还有别的话。"}}),/对不上/);
const history=await new saved.JournalHistoryIndex(plugin).load();
const day=history.entries.find(e=>e.date==="2026-12-02");
const fromGenerated=timeline.timelineNotes([history.entries.find(e=>e.date==="2026-12-03")]);
assert.deepEqual(Array.from(fromGenerated,r=>r.time),["14:10","20:11","23:19"]);
assert.equal(fromGenerated[0].summary,"去看了初雪。\n\n风吹过衣角。");
assert.equal(fromGenerated[2].label,"随手记");
assert.equal(fromGenerated[1].summary,"晚上和小黄散步。");
const beforeIndex=JSON.stringify(history);
const notes=timeline.timelineNotes([day]);
assert.equal(notes.length,2);
assert.equal(notes[0].label,"随手记");
assert.ok(!("status" in notes[0]));
const filtered=saved.filterTrajectoryEventRecords(notes,saved.createTrajectoryQuery(),time(8));
assert.deepEqual(Array.from(filtered,r=>r.time),["17:20","09:10"]);
assert.ok(filtered[0].elements.some(e=>e.name==="小黄"));
assert.equal(refs.locateAnswer(doc(file),filtered[0].reference).quote,"到河边找小黄。");
assert.equal(saved.filterTrajectoryEventRecords(notes,{...saved.createTrajectoryQuery(),actionObstacle:true},time(8)).length,0);
assert.equal(saved.filterTrajectoryEventRecords(notes,{...saved.createTrajectoryQuery(),eventType:"journal",entityKey:"person:小黄"},time(8)).length,1);
assert.equal(JSON.stringify(history),beforeIndex);
assert.equal(history.eventRecords.length,0);
assert.ok(!JSON.stringify(day).includes("noteTimes"));
assert.equal(timeline.timelineCount(3,2),"1 件事 · 2 笔原文");
assert.equal(timeline.timelineCount(2,2),"2 笔原文");
assert.equal(timeline.timelineNotes([{...day,eventState:"invalid"}]).length,0);
const longDay=await create(6,[quick("10:10","早上写了很多。\n\n坐下读书。")]);
const savedCopy=read(longDay);
const once=edits.reviseParagraph(longDay.content,savedCopy,{start:2,before:"写了很多。",after:"又写了一封信。"});
assert.equal(once.diary,"早上又写了一封信。\n\n坐下读书。");
assert.equal(marks.resolveHighlights(once.highlights,once.diary).pending.length,0);
const {snapshot}=await indexOriginalJournals([["2026-01-01","开始学画画。"],["2026-05-04","和小陈去跑步。"]]);
assert.equal(timeline.timelineNotes(snapshot.entries).length,2);
process.stdout.write("Journal care passed: exact paragraph writes, appends, Markdown safety, reversible highlights, concurrency, local timeline and dated source jumps.\n");

// Synthetic vault. An observed date can disappear, an unwritten day cannot.
const audit=await loadWeeklyTestModule("src/journal-integrity.ts");
const ledger=await loadWeeklyTestModule("src/journal-days.ts");
let days=[];
app.loadLocalStorage=()=>days;
app.saveLocalStorage=(_,dates)=>{days=dates;};
plugin.repository=repo;
const check=()=>{};
const folder=file.path.slice(0,file.path.lastIndexOf("/"));
await vault.createFolder(folder);
const scan=()=>audit.inspectJournals(app,settings,check);
const key=day=>"2026-12-"+String(day).padStart(2,"0");
const group=async day=>(await scan()).groups.find(g=>g.day===key(day));
assert.equal((await group(3)).kind,"ok");
assert.equal((await group(5)).kind,"invalid");
assert.equal(await group(1),undefined);
assert.ok(days.includes(key(2)) && days.every(day=>/^\d{4}-\d\d-\d\d$/.test(day)));
const conflict=await vault.create(folder+"/复制的日记.md",file.content);
assert.equal((await group(2)).kind,"conflict");
const observed=days.map(date=>({date}));
assert.equal(ledger.inspectionHint(app,{entries:observed}),"");
assert.equal(ledger.inspectionHint(app,{entries:[...observed,{date:key(2)}]}),"1 天有多份日记");
assert.equal(ledger.inspectionHint(app,{entries:observed.slice(1)}),"1 个记录日暂未找到");
assert.equal(ledger.inspectionHint(app,{entries:observed.slice(1),ignoredFiles:1}),"1 篇格式异常");
await assert.rejects(repo.findDateFileFresh(folder,key(2)),/多份日记/);
await assert.rejects(repo.quickEntryFile(folder,key(2)),/多份日记/);
assert.equal(await repo.quickEntryFile(folder,key(2),conflict.path),conflict);
assert.equal(repo.findDateFile(folder,key(2)),null);
const ref=(await group(2)).versions.find(v=>versions.parseVersionMarkdown(v.file.content).content===old);
const cachedRef=ref.file.frontmatter;
ref.file.frontmatter=undefined;
assert.ok((await group(2)).versions.some(v=>v.path===ref.path),"a version must be available before metadata indexing");
ref.file.frontmatter=cachedRef;
const view=()=>audit.previewRestore(plugin,ref,key(2),check);
const restore=p=>audit.restoreCheckedJournal(plugin,p,check);
await assert.rejects(restore(await view()),/其他日记/);
files.delete(conflict.path);
const preview=await view();
assert.equal(preview.current,guarded);
assert.equal(preview.version.content,old);
await assert.rejects(audit.previewRestore(plugin,ref,key(3),check),/日期/);
await assert.rejects(audit.readJournalVersion(app,{...ref,target:folder+"/../其他.md"}),/改变/);
const priorBackup=ref.file.content;
ref.file.content=priorBackup.replace(phrase,"这句变了。");
await assert.rejects(restore(preview),/备份已更新/);
ref.file.content=priorBackup;
file.content+="\n别的设备补写了。";
await assert.rejects(restore(preview),/未覆盖/);
file.content="这个文件已经被其他笔记占用了。";
await assert.rejects(view(),/不会覆盖/);
file.content=guarded;
await assert.rejects(audit.restoreCheckedJournal(plugin,preview,()=>{throw new Error("已锁定");}),/已锁定/);
const backupCount=files.size;
await restore(preview);
assert.equal(file.content,old);
assert.equal(files.size,backupCount+1);
assert.ok([...files.values()].some(f=>f.frontmatter?.["mind-trace-backup"] && versions.parseVersionMarkdown(f.content).content===guarded));
files.delete(file.path);
assert.equal((await group(2)).kind,"missing");
const missing=await view();
assert.equal(missing.current,null);
const arriving=await vault.create(file.path,guarded);
await assert.rejects(restore(missing),/改变/);
assert.equal(arriving.content,guarded);
files.delete(file.path);
const restored=await restore(missing);
assert.equal(restored.content,old);
assert.equal((await group(2)).kind,"ok");
files.delete(restored.path);
assert.equal(ledger.rememberDays(app,[key(2)],true),true);
assert.equal((await group(2)).kind,"history");
assert.equal(days.includes(key(2)),false);
files.delete(longDay.path);
assert.equal((await group(6)).kind,"missing");
assert.equal((await group(6)).versions.length,0);
const damage=await create(9,[quick("07:30","出门前记了一笔。")]);
const undamaged=damage.content;
const copy=await versions.saveFileVersion(app,damage,undamaged);
const copyRef=(await group(9)).versions.find(v=>v.path===copy.path);
damage.content=damage.content.replace(/^date:.+$/m,"date: [");
damage.frontmatter=undefined;
assert.equal((await group(9)).kind,"invalid");
await assert.rejects(repo.findDateFileFresh(folder,key(9)),/格式异常/);
const broken=await audit.previewRestore(plugin,copyRef,key(9),check);
await restore(broken);
assert.equal(damage.content,undamaged,"repair a damaged header only after matching the actual backup");
assert.equal((await group(9)).kind,"ok");
damage.content=damage.content.replace(/^date:.+$/m,"date: unknown");
await assert.rejects(repo.findDateFileFresh(folder,key(9)),/格式异常/);
damage.content=undamaged;
await assert.rejects(audit.inspectJournals(app,settings,()=>{throw new Error("已关闭");}),/已关闭/);
app.saveLocalStorage=()=>{throw new Error("本地存储已满");};
assert.equal(ledger.rememberDays(app,[key(11)]),false);
process.stdout.write("Journal integrity passed: local day inventory, missing/conflicting/malformed files, explicit target selection and conflict-safe version recovery.\n");

const { passageChanges } = await loadWeeklyTestModule("src/journal-comparison.ts");
for (const [a,b,expected] of [
  ["原样。","原样。",0],["","第一段。",1],["这一段。","",1],
  ["旧书店","巷口的旧书店",1],["早上🚲\n\n回到家。\n\n喝水。","早上🌧️\n\n回到家。\n\n喝茶。",2],
  ["笨拙地练了两次。\n".repeat(1700),"认真练了两次。\n".repeat(1700),1]
]) {
  const changes=passageChanges(a,b);
  assert.equal(changes.length,expected);
  let rebuilt=a;
  for (const {current:[from,to],backup:[left,right]} of changes.reverse()) {
    assert.ok(!/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(a.slice(from,to)+b.slice(left,right)));
    rebuilt=rebuilt.slice(0,from)+b.slice(left,right)+rebuilt.slice(to);
  }
  assert.equal(rebuilt,b);
}
process.stdout.write("Journal comparison passed: independent spans, pure insertions, emoji and very long versions.\n");

// A year of writing, without ratings, tags or event extraction, must be
// browsable while leaving the event evidence index completely untouched.
const year=Array.from({length:365},(_,i)=>[
  new Date(Date.UTC(2025,11,27+i)).toISOString().slice(0,10),
  (i%2 ? "和小林在河边散步。" : "到图书馆看书。")+"\n\n第 "+(i+1)+" 天。"
]);
const fullYear=await indexOriginalJournals(year);
const annualNotes=timeline.timelineNotes(fullYear.snapshot.entries);
assert.equal(annualNotes.length,365);
assert.equal(new Set(annualNotes.map(n=>n.date)).size,365);
assert.equal(fullYear.snapshot.eventRecords.length,0);
for (const row of annualNotes) {
  const raw=fullYear.files.get(fullYear.vault.getAbstractFileByPath(row.filePath));
  const source=saved.parseSavedJournal(raw,saved.parseFrontmatter(raw));
  assert.equal(refs.locateAnswer(source,row.reference).quote,row.summary.split("\n")[0]);
}
process.stdout.write("Local timeline passed: 365 untitled, unscored diaries, 365 verified jumps and zero extracted events.\n");
