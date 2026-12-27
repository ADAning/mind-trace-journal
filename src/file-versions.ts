import { App, MarkdownView, TFile, TFolder, normalizePath } from "obsidian";

// Vault.process guards on-disk changes. An unsaved buffer in another leaf
// has not reached Vault yet, so compare it separately before writing.
export function checkJournalEditor(app: App, file: TFile, expected: string) {
  const open = app.workspace?.getLeavesOfType?.("markdown") ?? [];
  if (open.some(({view}) => view instanceof MarkdownView && view.file === file &&
    view.editor.getValue().replace(/\r\n/g,"\n") !== expected.replace(/\r\n/g,"\n"))) {
    throw new Error("原日记仍在编辑，请先保存编辑器里的内容。");
  }
}

/** A fenced copy has no journal/report frontmatter, so it cannot enter statistics. */
export function versionMarkdown(path: string, content: string, now = new Date()) {
  const fence = "~".repeat(Math.max(3, ...[...content.matchAll(/~+/g)].map((m) => m[0].length + 1)));
  return `---\nmind-trace-backup: true\noriginal-path: ${JSON.stringify(path)}\nsaved-at: ${JSON.stringify(now.toISOString())}\n---\n\n# 更新前的版本\n\n原文件：${path}\n\n${fence}markdown\n${content}\n${fence}\n`;
}
export function parseVersionMarkdown(content: string) {
  const path = /^original-path: (.+)$/m.exec(content)?.[1];
  const block = /^(~{3,})markdown\n([\s\S]*)\n\1\n?$/.exec(content.slice(content.search(/^~{3,}markdown$/m)));
  if (!path || !block) throw new Error("版本文件格式不完整，未恢复");
  const target = JSON.parse(path);
  if (typeof target !== "string" || target.startsWith("/") || target.split("/").some((part) => part === "..") || !target.endsWith(".md")) throw new Error("版本文件中的来源路径无效");
  return { path: normalizePath(target), content: block[2] };
}
export async function saveFileVersion(app: App, file: TFile, content: string, assertOperational: () => void = () => {}) {
  const folder = normalizePath(`${file.parent?.path ?? file.path.slice(0, file.path.lastIndexOf("/"))}/历史版本`);
  const existing = app.vault.getAbstractFileByPath(folder);
  assertOperational();
  if (!existing) await app.vault.createFolder(folder);
  else if (!(existing instanceof TFolder)) throw new Error("历史版本目录被同名文件占用，未覆盖原文件");
  const path = normalizePath(`${folder}/${file.basename ?? file.path.split("/").at(-1)?.replace(/\.md$/, "")}--${Date.now()}-${crypto.randomUUID().slice(0, 8)}.md`);
  assertOperational();
  return await app.vault.create(path, versionMarkdown(file.path, content));
}
export async function prepareFileVersion(app: App, file: TFile, expectedMtime: number, assertOperational: () => void = () => {}) {
  const path = file.path;
  if (file.stat.mtime !== expectedMtime) throw new Error("原文件发生了修改，未覆盖");
  const original = await app.vault.read(file);
  if (file.path !== path || file.stat.mtime !== expectedMtime || app.vault.getAbstractFileByPath(path) !== file) throw new Error("原文件已移动或改变，未覆盖");
  await saveFileVersion(app, file, original, assertOperational);
  return original;
}
export async function restoreFileVersion(app: App, backup: TFile, assertOperational: () => void) {
  const parsed = parseVersionMarkdown(await app.vault.read(backup));
  const file = app.vault.getAbstractFileByPath(parsed.path);
  if (!(file instanceof TFile)) throw new Error("原文件已移动或删除，请先核对路径，再手动恢复");
  const mtime = file.stat.mtime;
  const original = await prepareFileVersion(app, file, mtime, assertOperational);
  await app.vault.process(file, (current) => {
    assertOperational();
    if (current !== original || file.path !== parsed.path || file.stat.mtime !== mtime) throw new Error("原文件在恢复期间改变，未覆盖");
    return parsed.content;
  });
  return file;
}
