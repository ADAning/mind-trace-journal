import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadWeeklyTestModule } from './weekly-test-runtime.mjs';
const {parseSavedJournal,parseFrontmatter}=await loadWeeklyTestModule('src/saved-journal.ts');
const {parseSavedReport}=await loadWeeklyTestModule('src/saved-weekly-report-view.ts');
const {parseObservationMarkdown}=await loadWeeklyTestModule('src/weekly-report.ts');
const root=process.argv[2];
if(!root) throw new Error('Provide vault data directory');
async function walk(dir){const entries=await readdir(dir,{withFileTypes:true});return (await Promise.all(entries.map(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]))).flat()}
const failures=[];let supported=0;
for(const file of (await walk(root)).filter(p=>p.endsWith('.md'))){
 const content=await readFile(file,'utf8');
 try {const fm=parseFrontmatter(content);
 if(fm['mind-trace-report']===true)parseSavedReport(content,fm);
 else if(fm['mind-trace-observation']===true)parseObservationMarkdown(content,file);
 else if(fm['mind-trace']===true)parseSavedJournal(content,fm);
 else continue;
 supported++;
 }catch(error){failures.push({file,error:error.message})}
}
process.stdout.write(JSON.stringify({supported,failures},null,2)+"\n");
