import { TFile, TFolder } from "obsidian";
import { parseLocalDate } from "./date-utils";
import { checkJournalEditor, parseVersionMarkdown, saveFileVersion } from "./file-versions";
import { filenameDate, journalMetadata, observedDays, rememberDays } from "./journal-days";
import { resolveJournalFolder } from "./paths";
import { mapWithConcurrency, parseFrontmatter, parseSavedJournal } from "./saved-journal";

export type CheckedFile = {
  file: TFile; path: string; day: string; mtime: number; title: string; excerpt: string; issue: string; readable: boolean;
};
export type VersionRef = { file: TFile; path: string; target: string; mtime: number; saved: string };
export type JournalGroup = {
  day: string; files: CheckedFile[]; versions: VersionRef[];
  kind: "missing" | "conflict" | "invalid" | "history" | "ok";
};
export type Audit = {
  files: number; days: number; groups: JournalGroup[]; remembered: boolean;
  skipped: number;
};

const cleanError = (err: unknown) => err instanceof Error && /^(日记|不支持|无法|每天|缺少|当前)/.test(err.message)
  ? err.message.slice(0,130) : "日记属性或正文格式不完整";
const safeDate = (value: unknown) => typeof value === "string" && parseLocalDate(value) ? value : "";
const versionFolder = (path: string) => path.split("/").slice(0,-1).concat("历史版本").join("/") + "/";
const asVersion = (path: string) => path.split("/").at(-2) === "历史版本";
const marked = (raw: string) => /^(?:mind-trace(?:-version)?:\s*[^\n]+|<!--\s*mind-trace-session:)/m.test(raw);
const validDayFile = (raw: string) => {
  const meta = parseFrontmatter(raw);
  if (!journalMetadata(meta) || !safeDate(meta.date)) throw new Error("日记日期或心迹标识缺失");
  const doc = parseSavedJournal(raw,meta);
  const session = doc.sessions[0];
  if (!session.diary?.trim()) throw new Error("日记正文为空");
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(session.time)) throw new Error("日记记录时间无效");
  return { doc, session };
};

function journalIssues(session) {
  const issues: string[] = [];
  if (session.eventState === "invalid") issues.push("事件格式异常");
  if (session.transcriptError) issues.push(session.transcriptError);
  else if (session.source === "original" && session.diary !== session.transcriptAnswers.map(a=>a.answer).join("\n\n"))
    issues.push("正文与原始回答不一致");
  return issues.join(" · ");
}

async function checkJournal(app, file: TFile, assertOpen: () => void): Promise<CheckedFile | null> {
  const path = file.path;
  const cached = app.metadataCache.getFileCache(file)?.frontmatter;
  const state = {
    file, path, mtime:file.stat.mtime, day:safeDate(cached?.date) || filenameDate(path),
    title:"", excerpt:"", issue:"", readable:false
  };
  let raw: string;
  try { raw = await app.vault.read(file); }
  catch { return { ...state, issue:"暂时无法读取，请检查本地下载或同步状态" }; }
  assertOpen();
  if (file.path !== path || file.stat.mtime !== state.mtime) return { ...state,issue:"检查时文件发生了变化，请重新检查" };
  if (!journalMetadata(cached) && !marked(raw)) return null;
  try {
    const meta = parseFrontmatter(raw);
    if (meta["mind-trace-backup"] || meta["mind-trace-report"] || meta["mind-trace-observation"] || meta["report-type"]) return null;
    state.day = safeDate(meta.date) || state.day;
    const { doc, session } = validDayFile(raw);
    return { ...state, title:doc.journalTitle, excerpt:session.diary.slice(0,130), readable:true, issue:journalIssues(session) };
  } catch (error) { return { ...state, issue:cleanError(error) }; }
}

function checkPath(path: string, backup: string) {
  return typeof path === "string" && path.endsWith(".md") && !asVersion(path) &&
    !path.includes("\\") && path.split("/").every(part=>part && part !== ".." && !part.startsWith(".")) &&
    backup.startsWith(versionFolder(path)) && !backup.slice(versionFolder(path).length).includes("/");
}

// The metadata cache can find candidate backups, never authorize a write.
// Confirm the original address against the actual fenced journal.
export async function readJournalVersion(app, ref: VersionRef) {
  if (!checkPath(ref.target,ref.path) || app.vault.getAbstractFileByPath(ref.path) !== ref.file ||
    ref.file.path !== ref.path || ref.file.stat.mtime !== ref.mtime) throw new Error("版本文件已改变，请重新检查。");
  const raw = await app.vault.read(ref.file);
  if (parseFrontmatter(raw)["mind-trace-backup"] !== true) throw new Error("版本标识不完整，未恢复。");
  const parsed = parseVersionMarkdown(raw);
  if (parsed.path !== ref.target) throw new Error("版本中的原文件路径已改变，请重新核对。");
  const { doc, session } = validDayFile(parsed.content);
  const issue = journalIssues(session);
  if (issue) throw new Error("这个版本暂时无法恢复，" + issue + "。请先查看 Markdown。");
  return { raw, content:parsed.content, day:doc.date as string, diary:session.diary, title:doc.journalTitle as string };
}

/** Explicit local inspection, never called on every render. Includes damaged
 * YAML in the journal folder, renamed notes, and backups of missing files. */
export async function inspectJournals(app, settings, assertOpen: () => void): Promise<Audit> {
  assertOpen();
  const prefix = resolveJournalFolder(settings) + "/";
  const candidates: TFile[] = [];
  const versions: VersionRef[] = [];
  const unindexed: TFile[] = [];
  let skipped = 0;
  for (const file of app.vault.getMarkdownFiles() as TFile[]) {
    const meta = app.metadataCache.getFileCache(file)?.frontmatter;
    if (asVersion(file.path) || meta?.["mind-trace-backup"]) {
      const target = meta?.["original-path"];
      if (meta?.["mind-trace-backup"] && checkPath(target,file.path))
        versions.push({file,path:file.path,target,mtime:file.stat.mtime,saved:meta["saved-at"] ?? ""});
      else if (file.path.startsWith(prefix) && asVersion(file.path)) unindexed.push(file);
    } else if (journalMetadata(meta) || file.path.startsWith(prefix)) candidates.push(file);
  }
  // Vault can see a synced version before MetadataCache has indexed it.
  await mapWithConcurrency(unindexed,4,async file=>{
    assertOpen();
    const { path,stat:{mtime} } = file;
    try {
      const meta = parseFrontmatter(await app.vault.read(file));
      const target = meta["original-path"];
      if (meta["mind-trace-backup"] === true && typeof target === "string" && checkPath(target,path))
        versions.push({file,path,target,mtime,saved:String(meta["saved-at"] ?? "")});
      else if (meta["mind-trace-backup"]) skipped++;
    } catch { skipped++; }
  });
  const checked = await mapWithConcurrency(candidates,4,async file=>{
    assertOpen();
    return checkJournal(app,file,assertOpen);
  });
  assertOpen();
  const rows: CheckedFile[] = checked.filter(Boolean);
  const byPath = new Map(rows.map(f=>[f.path,f]));
  const groups = new Map<string, JournalGroup>();
  const get = (day: string, path = "") => {
    const id = day || path;
    if (!groups.has(id)) groups.set(id,{day, files:[], versions:[], kind:"ok"});
    return groups.get(id);
  };
  for (const row of rows) get(row.day,row.path).files.push(row);
  for (const version of versions.sort((a,b)=>b.mtime-a.mtime)) {
    assertOpen();
    const present = byPath.get(version.target);
    if (present) { get(present.day,present.path).versions.push(version); continue; }
    if (!version.target.startsWith(prefix)) continue;
    try {
      const { day } = await readJournalVersion(app,version);
      assertOpen();
      get(day).versions.push(version);
    } catch { assertOpen(); skipped++; }
  }
  assertOpen();
  const seen = observedDays(app);
  const readable = new Set(rows.filter(f=>f.readable).map(f=>f.day));
  const remembered = rememberDays(app,[...readable]);
  for (const day of seen) get(day);
  for (const group of groups.values()) {
    if (group.files.length > 1) group.kind = "conflict";
    else if (!group.files.length) group.kind = seen.has(group.day) ? "missing" : "history";
    else if (group.files[0].issue) group.kind = "invalid";
  }
  return { groups:[...groups.values()].sort((a,b)=>b.day.localeCompare(a.day)), days:readable.size, files:rows.length, remembered, skipped };
}

export async function previewRestore(host, ref: VersionRef, expectedDay: string, assertOpen: () => void) {
  assertOpen();
  const { app } = host;
  const version = await readJournalVersion(app,ref);
  assertOpen();
  if (expectedDay && version.day !== expectedDay) throw new Error("备份日期和当前日记不一致，请先核对。");
  const file = app.vault.getAbstractFileByPath(ref.target) ?? null;
  if (file && !(file instanceof TFile)) throw new Error("原位置被文件夹占用，未恢复。");
  const mtime = file?.stat.mtime;
  const current = file ? await app.vault.read(file) : null;
  assertOpen();
  if (current !== null) {
    // A corrupt journal can be restored, but never an unrelated note that
    // has taken the same name or a different day's journal.
    let meta;
    try { meta = parseFrontmatter(current); } catch { /* inspect native markers below */ }
    const damaged = !safeDate(meta?.date) && filenameDate(ref.target) === version.day &&
      /<!--\s*mind-trace-session:/.test(current) && (!meta || journalMetadata(meta));
    if (!journalMetadata(meta,version.day) && !damaged) throw new Error("原位置已有其他文件，不会覆盖。");
  } else if (!ref.target.startsWith(resolveJournalFolder(host.settings) + "/")) {
    throw new Error("原目录已经改变，请从历史版本核对原文。");
  }
  return { ref, version, file, mtime, current };
}

export async function restoreCheckedJournal(host, preview: Awaited<ReturnType<typeof previewRestore>>, assertOpen: () => void) {
  const { app } = host;
  const { version, file, mtime, current, ref } = preview;
  const check = () => {
    assertOpen();
    if (app.vault.getAbstractFileByPath(ref.path) !== ref.file || ref.file.stat.mtime !== ref.mtime ||
      (app.vault.getAbstractFileByPath(ref.target) ?? null) !== file ||
      file && (file.stat.mtime !== mtime || file.path !== ref.target)) throw new Error("文件已改变，请重新检查后再恢复。");
    if (file) checkJournalEditor(app,file,current);
  };
  check();
  const fresh = await readJournalVersion(app,ref);
  if (fresh.raw !== version.raw || fresh.content !== version.content) throw new Error("备份已更新，请重新检查。");
  const matches = await host.repository.findDateFilesFresh(resolveJournalFolder(host.settings),version.day,file);
  if (matches.some(candidate => candidate !== file)) throw new Error("这一天还存在其他日记，请先核对同日文件。");
  check();
  if (!file) {
    const folder = ref.target.slice(0,ref.target.lastIndexOf("/"));
    if (!ref.target.startsWith(resolveJournalFolder(host.settings) + "/") || !(app.vault.getAbstractFileByPath(folder) instanceof TFolder))
      throw new Error("原日记目录不存在或已经更改，未创建文件。");
    return await app.vault.create(ref.target,version.content);
  }
  if (current === version.content) throw new Error("当前文件和这个版本相同。");
  if (await app.vault.read(file) !== current) throw new Error("日记已更新，未覆盖。");
  check();
  await saveFileVersion(app,file,current,check);
  check();
  if (await app.vault.read(ref.file) !== version.raw) throw new Error("备份已更新，请重新检查。");
  const other = await host.repository.findDateFilesFresh(resolveJournalFolder(host.settings),version.day,file);
  if (other.length) throw new Error("这一天还存在其他日记，请先核对同日文件。");
  check();
  await app.vault.process(file,text=>{
    check();
    if (text !== current) throw new Error("日记已更新，未覆盖。");
    return version.content;
  });
  return file;
}
