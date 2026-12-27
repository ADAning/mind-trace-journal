import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundle = await build({
  entryPoints: [path.join(root, "src", "paths.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  target: "es2022",
  plugins: [{
    name: "obsidian-path-stub",
    setup(builder) {
      builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "mind-trace-test" }));
      builder.onLoad({ filter: /.*/, namespace: "mind-trace-test" }, () => ({
        contents: `export function normalizePath(value) {
          const parts = String(value ?? "").replace(/\\\\/g, "/").split("/");
          const result = [];
          for (const part of parts) {
            if (part.length === 0 || part === ".") continue;
            if (part === "..") result.pop(); else result.push(part);
          }
          return result.join("/");
        }`
      }));
    }
  }]
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`;
// The URL is generated from the local esbuild output immediately above.
// eslint-disable-next-line no-unsanitized/method -- The URL is generated from the local bundle above.
const paths = await import(moduleUrl);

const defaults = paths.normalizePathSettings(paths.DEFAULT_PATH_SETTINGS);
assert.deepEqual(defaults, {
  pathSchemaVersion: 2,
  rootFolder: "Mind Trace",
  journalFolder: "日记",
  reportFolder: "报告",
  observationFolder: "镜子"
});
assert.equal(paths.resolveJournalFolder(defaults), "Mind Trace/日记");
assert.equal(paths.resolveReportRootFolder(defaults), "Mind Trace/报告");
assert.equal(paths.resolveReportFolder(defaults, "weekly"), "Mind Trace/报告/周报");
assert.equal(paths.resolveReportFolder(defaults, "monthly"), "Mind Trace/报告/月报");
assert.equal(paths.resolveObservationFolder(defaults), "Mind Trace/镜子");

const customized = paths.validatePathSettings({
  ...defaults,
  rootFolder: "个人/心迹",
  journalFolder: "个人/心迹/每天",
  reportFolder: "回顾报告",
  observationFolder: "自我观照"
});
assert.equal(customized.journalFolder, "每天");
assert.equal(paths.resolveJournalFolder(customized), "个人/心迹/每天");
assert.equal(paths.normalizeChildFolderValue("../越界", defaults.rootFolder), "");
assert.equal(paths.resolveReportRootFolder(customized), "个人/心迹/回顾报告");
assert.equal(paths.resolveObservationFolder(customized), "个人/心迹/自我观照");
assert.throws(() => paths.validatePathSettings({ ...defaults, observationFolder: "报告/观照" }), /报告与照见子目录不能相同或互相包含/);
assert.throws(() => paths.validatePathSettings({ ...defaults, observationFolder: "日记" }), /不能相同/);

assert.throws(() => paths.resolveJournalFolder({journalFolder:"Mind Trace"}), /根目录/);

const migrationBundle = await build({
  stdin: {
    contents: `export * from "./src/path-migration.ts"; export { TFile, TFolder } from "obsidian";`,
    resolveDir: root
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  target: "es2022",
  plugins: [{
    name: "obsidian-migration-stub",
    setup(builder) {
      builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "mind-trace-migration-test" }));
      builder.onLoad({ filter: /.*/, namespace: "mind-trace-migration-test" }, () => ({
        contents: `
          export function normalizePath(value) {
            const parts = String(value ?? "").replace(/\\\\/g, "/").split("/");
            const result = [];
            for (const part of parts) {
              if (part.length === 0 || part === ".") continue;
              if (part === "..") result.pop(); else result.push(part);
            }
            return result.join("/");
          }
          export class TFolder {
            constructor(path) { this.path = path; this.name = path.split("/").at(-1) ?? path; this.children = []; }
          }
          export class TFile {
            constructor(path, content = "") {
              this.path = path;
              this.name = path.split("/").at(-1) ?? path;
              this.extension = this.name.includes(".") ? this.name.split(".").at(-1) : "";
              this.content = content;
            }
          }
          export function getFrontMatterInfo(content) {
            const match = /^---\\n([\\s\\S]*?)\\n---/.exec(content);
            return match === null ? { exists: false, frontmatter: "" } : { exists: true, frontmatter: match[1] };
          }
          export function parseYaml(value) {
            const result = {};
            for (const line of String(value).split("\\n")) {
              const match = /^([^:]+):\\s*(.*)$/.exec(line);
              if (match !== null) result[match[1].trim()] = match[2].trim() === "true" ? true : match[2].trim();
            }
            return result;
          }
        `
      }));
    }
  }]
});
const migrationModuleUrl = `data:text/javascript;base64,${Buffer.from(migrationBundle.outputFiles[0].contents).toString("base64")}`;
// The URL is generated from the local esbuild output immediately above.
// eslint-disable-next-line no-unsanitized/method -- The URL is generated from the local bundle above.
const migrationModule = await import(migrationModuleUrl);

function createVaultFixture() {
  const entries = new Map();
  const rootFolder = new migrationModule.TFolder("");
  entries.set("", rootFolder);
  const parentPath = (value) => value.includes("/") ? value.slice(0, value.lastIndexOf("/")) : "";
  const addFolder = (folderPath) => {
    if (entries.has(folderPath)) return entries.get(folderPath);
    const parent = addFolder(parentPath(folderPath));
    const folder = new migrationModule.TFolder(folderPath);
    entries.set(folderPath, folder);
    parent.children.push(folder);
    return folder;
  };
  const addFile = (filePath, content) => {
    const parent = addFolder(parentPath(filePath));
    const file = new migrationModule.TFile(filePath, content);
    entries.set(filePath, file);
    parent.children.push(file);
    return file;
  };
  const removeFromParent = (entry) => {
    const parent = entries.get(parentPath(entry.path));
    if (parent instanceof migrationModule.TFolder) parent.children = parent.children.filter((child) => child !== entry);
  };
  const app = {
    vault: {
      getAbstractFileByPath: (value) => entries.get(value) ?? null,
      createFolder: async (value) => addFolder(value),
      cachedRead: async (file) => file.content
    },
    metadataCache: {
      getFileCache: () => void 0
    },
    fileManager: {
      renameFile: async (entry, targetPath) => {
        if (entries.has(targetPath)) throw new Error(`collision: ${targetPath}`);
        const oldPath = entry.path;
        removeFromParent(entry);
        entries.delete(oldPath);
        const parent = addFolder(parentPath(targetPath));
        entry.path = targetPath;
        entry.name = targetPath.split("/").at(-1) ?? targetPath;
        entries.set(targetPath, entry);
        parent.children.push(entry);
      },
      trashFile: async (entry) => {
        if (entry instanceof migrationModule.TFolder && entry.children.length > 0) throw new Error("folder not empty");
        removeFromParent(entry);
        entries.delete(entry.path);
      }
    }
  };
  return { app, addFile, entries };
}

const fixture = createVaultFixture();
fixture.addFile("Source/note.md", "keep content");
assert.equal(await migrationModule.moveFolderContents(fixture.app, "Source", "Target"), 1);
assert.ok(fixture.entries.has("Target/note.md"));

const collisionFixture = createVaultFixture();
collisionFixture.addFile("Source/item.md", "source");
collisionFixture.addFile("Target/item.md", "target");
await assert.rejects(() => migrationModule.moveFolderContents(collisionFixture.app, "Source", "Target", "测试目录"), /目标位置已有文件/);
assert.ok(collisionFixture.entries.has("Source/item.md"));
assert.ok(collisionFixture.entries.has("Target/item.md"));

process.stdout.write("Path settings checks passed.\n");
