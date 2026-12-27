import assert from 'node:assert/strict';
import { loadWeeklyTestModule } from './weekly-test-runtime.mjs';
const memory = await loadWeeklyTestModule('src/long-memory.ts');
const evidence = await loadWeeklyTestModule('src/evidence.ts');
const versions = await loadWeeklyTestModule('src/file-versions.ts');
const reports = await loadWeeklyTestModule('src/report-maintenance.ts');
const continuity = await loadWeeklyTestModule('src/continuity.ts');
const empty = memory.normalizeLongMemory(null);
const records = [
  {id:'a',date:'2026-08-01',time:'20:00',eventIndex:0,filePath:'a.md',title:'准备去噪实验',summary:'计划明天开展去噪实验',type:'intention',status:'planned',elements:[{kind:'project',name:'去噪'}],themes:['研发']},
  {id:'b',date:'2026-09-05',time:'20:00',eventIndex:0,filePath:'b.md',title:'去噪实验完成',summary:'去噪实验已经完成',type:'progress',status:'resolved',elements:[{kind:'activity',name:'去噪'}],themes:['实验']},
  {id:'c',date:'2026-09-06',time:'20:00',eventIndex:0,filePath:'c.md',title:'读小说',summary:'今天读完一本小说',type:'action',status:'occurred',elements:[],themes:[]}
];
const state = memory.mergeMemoryGroup(empty,{id:'g',label:'去噪研究',kind:'entity',members:['project:去噪','activity:去噪']});
assert.equal(memory.canonicalMemoryRecords(records,state)[1].elements[0].name,'去噪研究');
assert.equal(records[1].elements[0].name,'去噪','original must not mutate');
assert.equal(memory.canonicalMemoryRecords(records,empty)[1].elements[0].kind,'activity');
assert.equal(memory.mergeMemoryGroup(state,{id:'new',label:'new',kind:'entity',members:['activity:去噪','product:去噪']}).groups.length,1,'no conflicting aliases');
assert.deepEqual(Array.from(memory.threadTimeline({eventIds:['b','a']},records),r=>r.id),['a','b']);
assert.throws(()=>memory.recordFollowup(empty,{eventId:'b',outcomeId:'a',status:'resolved',date:'2026-10-01'},records),/后续证据/);
const linked = memory.recordFollowup(state,{eventId:'a',outcomeId:'b',status:'resolved',date:'2026-09-06'},records);
assert.equal(memory.callbackMemoryRecords(records,linked).some(r=>r.id==='a'),false);
assert.equal(memory.callbackMemoryRecords(records,linked,'2026-09-01').some(r=>r.id==='a'),true,'no future confirmation for historical callbacks');
assert.equal(memory.callbackMemoryRecords(records.filter(r=>r.id!=='b'),linked).some(r=>r.id==='a'),true,'missing outcome must not silently close');
const found=memory.retrieveMemory('去噪研究后来怎么样',[],records,state);
assert.equal(found.length,2); assert.ok(found.every(r=>r.id!=='c'));
assert.equal(memory.retrieveMemory('完全不存在的量子散射',[],records,state).length,0);
assert.throws(()=>memory.parseMemoryAnswer('{"points":[{"text":"完成了","refs":["E99"]}]}',found),/无法核验/);
assert.equal(memory.parseMemoryAnswer('{"points":[{"text":"记录提到完成","refs":["E1"]}]}',found).length,1);
const original='---\nmind-trace: true\n---\n正文\n~~~\n```\n';
const backup=versions.versionMarkdown('Mind Trace/日记/a.md',original,new Date('2026-10-01T00:00:00Z'));
assert.equal(versions.parseVersionMarkdown(backup).content,original);
assert.ok(!backup.split('---')[1].includes('mind-trace: true'),'versions excluded from journal metadata');
assert.throws(()=>versions.parseVersionMarkdown(versions.versionMarkdown('../bad.md',original)),/路径无效/);
const periods=reports.historicalPeriods(['2026-08-31','2026-09-30','2026-10-08'],new Date(2026,9,9));
assert.equal(periods.some(p=>p.type==='monthly'&&p.start==='2026-10-01'),false);
assert.ok(periods.some(p=>p.type==='monthly'&&p.start==='2026-09-01'&&p.end==='2026-09-30'));
const signals=[{id:'old',kind:'thought',date:'2026-08-30',evidence:'今天想读一本小说',entityKeys:['activity:阅读']},{id:'new',kind:'thought',date:'2026-09-05',evidence:'工作表现已经不再定义我的价值',entityKeys:['topic:工作价值']}];
assert.equal(evidence.detectViewpointChanges(signals,{now:new Date(2026,8,10)}).length,0,'unrelated views must never be paired');
assert.equal(continuity.rankCallbackCandidates('读小说',records,{now:new Date(2026,8,10)}).some(c=>c.sourceId==='a'),false,'irrelevant open loops cannot win');
process.stdout.write('Long memory: aliases, timelines, closure, evidence, report periods and version round-trip passed.\n');

// Vault boundary: backups must precede overwrites, and concurrent edits must win.
const { TestFile, TestFolder } = await import('./weekly-test-runtime.mjs');
const files = new Map(); const contents = new Map(); const folders = new Map();
const app = { vault: {
  getAbstractFileByPath: path => files.get(path) ?? folders.get(path) ?? null,
  read: async file => contents.get(file.path),
  createFolder: async path => { const folder = new TestFolder(path); folders.set(path,folder); return folder; },
  create: async (path,content) => { const file = new TestFile(path); files.set(path,file); contents.set(path,content); return file; },
  process: async (file,transform) => { contents.set(file.path,transform(contents.get(file.path))); file.stat.mtime++; }
}};
const target=await app.vault.create('Mind Trace/日记/test.md','旧内容');
const originalText=await versions.prepareFileVersion(app,target,1);
assert.equal(originalText,'旧内容');
const copy=[...files.values()].find(f=>f!==target);
assert.equal(versions.parseVersionMarkdown(contents.get(copy.path)).content,'旧内容');
contents.set(target.path,'新内容');target.stat.mtime++;
await versions.restoreFileVersion(app,copy,()=>{});
assert.equal(contents.get(target.path),'旧内容');
assert.ok([...contents.values()].some(c=>c.includes('\n新内容\n')),'restore backs up current content');
const { WeeklyReportRepository }=await loadWeeklyTestModule('src/weekly-report.ts');
const repository=new WeeklyReportRepository(app);
const version={path:target.path,mtime:target.stat.mtime};
const normalCreate=app.vault.create;
app.vault.create=async(path,content)=>{const result=await normalCreate(path,content); contents.set(target.path,'并发编辑');return result;};
await assert.rejects(repository.replaceExisting(target,'模型生成',version,'周报'),/内容已改变/);
assert.equal(contents.get(target.path),'并发编辑','same mtime concurrent changes must also survive');
app.vault.create=async()=>{throw new Error('磁盘空间不足');};
await assert.rejects(repository.replaceExisting(target,'模型生成',version,'周报'),/磁盘空间不足/);
assert.equal(contents.get(target.path),'并发编辑','failed backup must prevent overwrite');
process.stdout.write('Version safety: restore, concurrent edit and backup failure passed.\n');
