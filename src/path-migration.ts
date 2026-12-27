import * as obsidian from "obsidian";

export { moveFolderContents };



function collectFolderFiles(folder) {
  const files = [];
  const visit = (current) => {
    for (const child of [...current.children]) {
      if (child instanceof obsidian.TFolder) {
        visit(child);
      } else if (child instanceof obsidian.TFile) {
        files.push(child);
      }
    }
  };
  visit(folder);
  return files;
}

function targetPathFor(file, sourceFolder, targetFolder) {
  const prefix = `${sourceFolder}/`;
  const relative = file.path.startsWith(prefix) ? file.path.slice(prefix.length) : file.name;
  return obsidian.normalizePath(`${targetFolder}/${relative}`);
}

function targetFolderPaths(targetPath) {
  const parts = targetPath.split("/");
  parts.pop();
  const folders = [];
  let current = "";
  for (const part of parts) {
    current = current.length > 0 ? `${current}/${part}` : part;
    folders.push(current);
  }
  return folders;
}

async function applyFileMoves(app, moves, requiredFolders, label) {
  const uniqueMoves = [];
  const sourceTargets = new Map();
  const targetSources = new Map();
  for (const move of moves) {
    if (move.file.path === move.targetPath) continue;
    const priorTarget = sourceTargets.get(move.file.path);
    if (priorTarget !== void 0 && priorTarget !== move.targetPath) {
      throw new Error(`${label}迁移计划冲突：${move.file.path}`);
    }
    const priorSource = targetSources.get(move.targetPath);
    if (priorSource !== void 0 && priorSource !== move.file.path) {
      throw new Error(`${label}目标位置重复：${move.targetPath}`);
    }
    if (priorTarget === void 0) {
      sourceTargets.set(move.file.path, move.targetPath);
      targetSources.set(move.targetPath, move.file.path);
      uniqueMoves.push({ ...move, sourcePath: move.file.path });
    }
  }

  const folders = new Set<string>();
  for (const folder of requiredFolders) {
    for (const path of targetFolderPaths(`${folder}/placeholder`)) folders.add(path);
  }
  for (const move of uniqueMoves) {
    for (const folder of targetFolderPaths(move.targetPath)) folders.add(folder);
    const existing = app.vault.getAbstractFileByPath(move.targetPath);
    if (existing !== null && existing.path !== move.file.path) {
      throw new Error(`${label}目标位置已有文件：${move.targetPath}`);
    }
  }

  const orderedFolders = [...folders].sort((left, right) => left.split("/").length - right.split("/").length);
  for (const folderPath of orderedFolders) {
    const existing = app.vault.getAbstractFileByPath(folderPath);
    if (existing !== null && !(existing instanceof obsidian.TFolder)) {
      throw new Error(`${label}无法创建目录：${folderPath} 已经是文件`);
    }
  }

  const createdFolders = [];
  const moved = [];
  try {
    for (const folderPath of orderedFolders) {
      if (app.vault.getAbstractFileByPath(folderPath) === null) {
        await app.vault.createFolder(folderPath);
        createdFolders.push(folderPath);
      }
    }
    for (const move of uniqueMoves) {
      await app.fileManager.renameFile(move.file, move.targetPath);
      moved.push(move);
    }
  } catch (error) {
    for (const move of [...moved].reverse()) {
      const movedFile = app.vault.getAbstractFileByPath(move.targetPath);
      if (movedFile instanceof obsidian.TFile && app.vault.getAbstractFileByPath(move.sourcePath) === null) {
        try {
          await app.fileManager.renameFile(movedFile, move.sourcePath);
        } catch {
          // Preserve the original migration error.
        }
      }
    }
    for (const folderPath of [...createdFolders].reverse()) {
      const folder = app.vault.getAbstractFileByPath(folderPath);
      if (folder instanceof obsidian.TFolder && folder.children.length === 0) {
        try {
          await app.fileManager.trashFile(folder);
        } catch {
          // An empty helper folder is harmless if Obsidian still has it locked.
        }
      }
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${label}迁移中断：${message}`);
  }
  return uniqueMoves.length;
}

async function removeEmptyFolderTree(app, folderPath) {
  const folder = app.vault.getAbstractFileByPath(folderPath);
  if (!(folder instanceof obsidian.TFolder)) return;
  const folders = [];
  const visit = (current) => {
    for (const child of [...current.children]) {
      if (child instanceof obsidian.TFolder) visit(child);
    }
    folders.push(current);
  };
  visit(folder);
  for (const current of folders) {
    if (current.children.length === 0) {
      try {
        await app.fileManager.trashFile(current);
      } catch {
        // Empty source folders may remain when another plugin still references them.
      }
    }
  }
}

async function moveFolderContents(app, previousPath, nextPath, label = "目录") {
  if (previousPath === nextPath) return 0;
  if (nextPath.startsWith(`${previousPath}/`)) {
    throw new Error(`新${label}不能位于原${label}内部`);
  }
  const source = app.vault.getAbstractFileByPath(previousPath);
  if (source !== null && !(source instanceof obsidian.TFolder)) {
    throw new Error(`${label}迁移失败：${previousPath} 已经是文件`);
  }
  const files = source instanceof obsidian.TFolder ? collectFolderFiles(source) : [];
  const moves = files.map((file) => ({ file, targetPath: targetPathFor(file, previousPath, nextPath) }));
  const moved = await applyFileMoves(app, moves, [nextPath], label);
  if (source instanceof obsidian.TFolder) await removeEmptyFolderTree(app, previousPath);
  return moved;
}
