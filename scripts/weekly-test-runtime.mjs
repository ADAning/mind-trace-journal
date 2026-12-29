import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import { parse, stringify } from "yaml";
import { build } from "esbuild";

/** Test-only Obsidian boundary; no filesystem or host UI operations are simulated. */
export class TestFolder { constructor(path) { this.path = path; } }
export class TestFile { constructor(path, frontmatter = {}) { this.path = path; this.extension = "md"; this.stat = { mtime: 1 }; this.frontmatter = frontmatter; } }
const api = { setIcon: (host, icon) => { host.icon = icon; }, TFile: TestFile, TFolder: TestFolder, normalizePath: value => value.replace(/\\/g, "/"), Platform: { isDesktop: true }, parseYaml: parse, stringifyYaml: stringify,
  getFrontMatterInfo: content => { const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content); return { exists: !!match, from: match ? match[0].indexOf("\n") + 1 : 0, to: match ? match[0].lastIndexOf("---") : 0, frontmatter: match?.[1] ?? "", contentStart: match?.[0].length ?? 0 }; },
  ...Object.fromEntries(["ItemView", "MarkdownView", "TextFileView", "Modal", "Notice", "Plugin", "PluginSettingTab", "SecretComponent", "Setting", "MarkdownRenderChild", "Component"].map(key => [key, class {}])) };

export async function loadWeeklyTestModule(entry, overrides = {}) {
  const bundle = await build({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", external: ["obsidian"], write: false });
  const module = { exports: {} };
  const host = { ...api, ...overrides };
  const context = { module, exports: module.exports, require: id => { if (id === "obsidian") return host; throw new Error(`Unexpected test import ${id}`); }, console, structuredClone, setTimeout, clearTimeout, AbortController, crypto: webcrypto };
  vm.runInNewContext(bundle.outputFiles[0].text, context, { filename: entry });
  return module.exports;
}

let loadedJournals;
const journalModules = () => loadedJournals ??= Promise.all(["original-journal", "storage", "saved-journal"]
  .map(name => loadWeeklyTestModule("src/" + name + ".ts")));

// Round trip synthetic, unscored, untagged quick entries through real Markdown and index code.
export async function indexOriginalJournals(rows, ratings) {
  const [{ originalJournal }, { JournalRepository }, { JournalHistoryIndex, parseFrontmatter }] = await journalModules();
  const files = new Map();
  const app = {
    vault: {
      getMarkdownFiles: () => [...files.keys()],
      getAbstractFileByPath: path => [...files.keys()].find(f => f.path === path) ?? null,
      create: async (path, text) => {
        const file = new TestFile(path, parseFrontmatter(text));
        files.set(file, text);
        return file;
      },
      read: async file => files.get(file),
      cachedRead: async file => files.get(file)
    },
    metadataCache: { getFileCache: file => ({ frontmatter: file.frontmatter }) }
  };
  const repo = new JournalRepository(app);
  repo.ensureFolder = async () => {};
  const settings = { pathSchemaVersion: 2, rootFolder: "Mind Trace", journalFolder: "日记" };
  for (const [date, answer] of rows) {
    const answers = [{ kind: "quick", question: "随手记 · 21:00", answer }];
    await repo.save({ answers, ...(ratings ? { ratings } : {}) }, originalJournal(answers), settings, new Date(date + "T21:00:00"));
  }
  const snapshot = await new JournalHistoryIndex({ app, isPrivacyUnlocked: () => true }).load();
  assert.equal(snapshot.entries.length, rows.length);
  assert.equal(snapshot.ignoredFiles, 0);
  return { snapshot, files, vault: app.vault };
}
