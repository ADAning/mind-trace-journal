import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reportView = await readFile(path.join(root, "src", "saved-weekly-report-view.ts"), "utf8");
const reportStorage = await readFile(path.join(root, "src", "weekly-report.ts"), "utf8");
const defaultsSource = await readFile(path.join(root, "src", "defaults.ts"), "utf8");
const settingsSource = await readFile(path.join(root, "src", "settings.ts"), "utf8");
const reportStyles = await readFile(path.join(root, "src", "styles", "journal-report.css"), "utf8");

const unsupportedDomConveniences = [...reportView.matchAll(/\.create(?:Small|Nav|Aside|Article|Header|Footer|Main|Section)\s*\(/g)]
  .map((match) => match[0]);

assert.deepEqual(
  unsupportedDomConveniences,
  [],
  `Use Obsidian's createEl(tag, options) for semantic elements; unsupported helpers found: ${unsupportedDomConveniences.join(", ")}`
);

const weeklyParser = reportView.slice(
  reportView.indexOf("function parseSavedWeeklyReport("),
  reportView.indexOf("function parseMonthlyMetrics(")
);
const weeklyRenderer = reportView.slice(
  reportView.indexOf("function renderSavedWeeklyReport("),
  reportView.indexOf("function renderSavedMonthlyReport(")
);

assert.match(weeklyParser, /reportVersion !== 7/, "Saved weekly reports must reject every schema except v7");
assert.doesNotMatch(weeklyParser, /reportVersion === [456]/, "Saved weekly parser must not retain v4-v6 compatibility branches");
assert.doesNotMatch(weeklyRenderer, /renderSaved(?:V4|V5)Report/, "Saved weekly renderer must only dispatch to v7");
assert.doesNotMatch(reportStorage, /function weeklyReportMarkdownV[56]\b/, "Weekly report storage must not retain v5-v6 serializers");
assert.match(reportStorage, /report\.schemaVersion !== 7/, "Weekly report storage must reject non-v7 generated data");
assert.match(defaultsSource, /topicAnalysisDepth:\s*"concise"/, "Weekly topic analysis must have a concise default");
assert.match(defaultsSource, /\["off",\s*"concise",\s*"deep"\]/, "Stored topic analysis depth must be normalized");
assert.match(settingsSource, /setName\("轻量观察篇幅"\)/, "Settings must expose the weekly topic analysis depth control");
assert.match(reportView, /mind-trace-weekly-story-topic-insight/, "The v7 report renderer must expose topic insights");
assert.match(reportView, /mind-trace-weekly-story-state-row/, "Weekly metrics must render as three separate state tracks");
assert.doesNotMatch(reportView, /mind-trace-weekly-story-sparkline-series/, "Weekly metrics must not return to an overlaid three-series chart");
assert.match(reportStyles, /mind-trace-weekly-story-state-row\.is-mood\s*\{\s*--mind-trace-weekly-story-channel:\s*var\(--mind-trace-mood\)/, "Weekly mood must reuse the home mood color token");
assert.match(reportStyles, /mind-trace-weekly-story-state-row\.is-energy\s*\{\s*--mind-trace-weekly-story-channel:\s*var\(--mind-trace-energy\)/, "Weekly energy must reuse the home energy color token");
assert.match(reportStyles, /mind-trace-weekly-story-state-row\.is-stress\s*\{\s*--mind-trace-weekly-story-channel:\s*var\(--mind-trace-stress\)/, "Weekly stress must reuse the home stress color token");

const styleDir = path.join(root, "src", "styles");
for (const file of (await readdir(styleDir)).filter(name => name.endsWith(".css"))) {
  const style = await readFile(path.join(styleDir, file), "utf8");
  assert.doesNotMatch(style, /--font-(?:interface|text|monospace)-theme\b|Songti SC|STSong|SimSun/i, file + " must respect the active font settings");
}
const nativeStyles = await readFile(path.join(styleDir, "native-home.css"), "utf8");
for (const name of ["--text-normal", "--mt-display", "--mt-title", "--font-text", "--font-interface", "--font-text-size", "--interactive-accent", "--input-height", "--button-radius", "--background-modifier-border"]) {
  assert.ok(nativeStyles.includes("var(" + name), "Native home must use " + name);
}
assert.doesNotMatch(nativeStyles, /var\(--h[123]-(?:color|size|font)\b/, "The workspace must not inherit document heading colors or sizes");
process.stdout.write("UI DOM contract checks passed.\n");

const { DEFAULT_SETTINGS, normalizePluginSettings } = await loadWeeklyTestModule("src/defaults.ts");
const { PrivacyController } = await loadWeeklyTestModule("src/privacy-controller.ts");
const { openMindTraceOperation } = await loadWeeklyTestModule("src/providers.ts");
const { default: Plugin } = await loadWeeklyTestModule("src/main.ts");

const values = s => [s.autoLockMinutes, s.journalFirstLineIndent, s.aiTasksInBackground];
assert.deepEqual(values(DEFAULT_SETTINGS), [120, true, false]);
assert.deepEqual(values(normalizePluginSettings({ journalRuledLines: false })), [120, true, false]);
for (const invalid of [0, 10, -30, "15 minutes", true, null, Infinity, { value: 30 }]) {
  const normalized = normalizePluginSettings({ autoLockMinutes: invalid, journalFirstLineIndent: null, aiTasksInBackground: "true" });
  assert.deepEqual(values(normalized), [120, true, false]);
}
for (const duration of [15, 30, 60, 120]) {
  const loaded = normalizePluginSettings({ autoLockMinutes: String(duration), journalFirstLineIndent: false, aiTasksInBackground: true });
  assert.deepEqual(values(normalizePluginSettings(loaded)), [duration, false, true]);
  assert.equal(loaded.journalRuledLines, true);
}

const minute = 60_000;
let now = 0, id = 0, cleanups = 0, locks = 0;
const alarms = new Map();
const settings = normalizePluginSettings({});
settings.security.enabled = true;
const host = {
  settings, persist: async () => {}, refreshProtectedViews: () => {},
  historyIndex: { clear: () => cleanups++ }, handlePrivacyLock: () => locks++,
  scheduleTimeout: (callback, delay) => { alarms.set(++id, { callback, delay }); return id; },
  cancelTimeout: timer => alarms.delete(timer)
};
const privacy = new PrivacyController(host, () => now);
await privacy.setAutoLockMinutes(30);
assert.equal(alarms.size, 0);
assert.equal(privacy.isUnlocked(), false);
await privacy.setAutoLockMinutes(120);
privacy.activateUnlock();
assert.equal(alarms.get(id).delay, 120 * minute);
now += 10 * minute;
await privacy.setAutoLockMinutes(15);
assert.equal(alarms.size, 1);
assert.equal(alarms.get(id).delay, 5 * minute);
await privacy.setAutoLockMinutes(60);
assert.equal(alarms.get(id).delay, 50 * minute);
assert.equal(alarms.size, 1);
const fail = async () => { throw new Error("write failed"); };
host.persist = fail;
await assert.rejects(privacy.setAutoLockMinutes(30), /write failed/);
assert.equal(settings.autoLockMinutes, 60);
assert.equal(alarms.get(id).delay, 50 * minute);
host.persist = async () => {};
now += 6 * minute;
await privacy.setAutoLockMinutes(15);
assert.equal(privacy.isUnlocked(), false);
assert.deepEqual([locks, cleanups, alarms.size], [1, 1, 0]);
privacy.activateUnlock();
now += 15 * minute;
await privacy.setAutoLockMinutes(120); // Sleeping renderer, timeout has not yet fired.
assert.equal(privacy.isUnlocked(), false);
assert.deepEqual([locks, cleanups, alarms.size], [2, 2, 0]);
privacy.activateUnlock();
now += 120 * minute;
alarms.get(id).callback();
assert.deepEqual([locks, cleanups, alarms.size], [3, 3, 0]);
settings.security.enabled = false;
await privacy.setAutoLockMinutes(30);
assert.equal(privacy.isUnlocked(), true);
assert.equal(alarms.size, 0);
privacy.dispose();

const plugin = new Plugin();
plugin.settings = normalizePluginSettings({});
plugin.app = { workspace: { getLeavesOfType: () => [] } };
const writes = [];
plugin.saveData = async data => { writes.push(structuredClone(data)); };
await plugin.setDisplayPreference("journalFirstLineIndent", false);
await plugin.setDisplayPreference("aiTasksInBackground", true);
assert.deepEqual(values(writes.at(-1).settings), [120, false, true]);
plugin.saveData = fail;
await assert.rejects(plugin.setDisplayPreference("journalFirstLineIndent", true), /write failed/);
await assert.rejects(plugin.setDisplayPreference("aiTasksInBackground", false), /write failed/);
assert.deepEqual(values(plugin.settings), [120, false, true]);

// Only opt-in generation operations use the background preference. Cancel
// during the anti-flicker delay; no real model or Obsidian DOM is needed.
const doc = { defaultView: { setTimeout, clearTimeout } };
doc.body = { ownerDocument: doc };
plugin.app.workspace.getMostRecentLeaf = () => ({ view: { containerEl: doc.body } });
for (const [generation, enabled, minimized] of [[false, true, false], [true, false, false], [true, true, true]]) {
  plugin.settings.aiTasksInBackground = enabled;
  let signal;
  const task = openMindTraceOperation(plugin.app, plugin, {
    title: "测试任务", confirm: false, generationTarget: generation ? () => null : undefined,
    run: (_, options) => new Promise(resolve => {
      signal = options.signal;
      signal.addEventListener("abort", () => resolve("cancelled"));
    })
  });
  await Promise.resolve();
  assert.equal(task.minimized, minimized);
  assert.equal(plugin.activeOperations.has(task), true);
  task.cancelFromPlugin();
  assert.equal(signal.aborted, true);
  assert.equal(plugin.activeOperations.size, 0);
}
process.stdout.write("Preferences passed: defaults, migration, rollback, session deadlines, foreground safeguards and background cancellation.\n");

// Exercise the pinned toolbar when Obsidian inserts the navigation after
// the pane, resizes it, then replaces the page on a lock or a tab switch.
{
  const { watchPaneToolbar } = await loadWeeklyTestModule("src/reader-bar.ts");
  let attach, resize, scroll, dispose, bar = null;
  let removed = 0;
  const observed = new Set();
  const win = {
    MutationObserver: class {
      constructor(run) { attach = run; }
      observe(target) { observed.add(target); }
      disconnect() { observed.clear(); }
    },
    ResizeObserver: class {
      constructor(run) { resize = run; }
      observe() {}
      disconnect() {}
    }
  };
  const shell = {};
  const contentEl = { ownerDocument: { defaultView: win }, children: [shell], scrollTop: 0,
    querySelector: () => bar, getBoundingClientRect: () => ({ top: 7 }) };
  const props = {};
  const page = {
    instanceOf: () => true, nextElementSibling: null,
    getBoundingClientRect: () => ({ top: 78 - contentEl.scrollTop, bottom: 875 }),
    setCssProps: changes => Object.assign(props, changes),
    style: { removeProperty(key) { delete props[key]; removed++; } }
  };
  watchPaneToolbar({ contentEl, register: fn => { dispose = fn; },
    registerDomEvent(el, type, listener, options) {
      assert.equal(el, contentEl);
      assert.equal(type, "scroll");
      assert.ok(options.passive);
      scroll = listener;
    }
  });
  assert.ok(observed.has(shell));
  let bottom = 78;
  bar = { parentElement: shell, nextElementSibling: page, getBoundingClientRect: () => ({ bottom }) };
  attach();
  assert.deepEqual(props, {});
  contentEl.scrollTop = 125;
  scroll();
  assert.match(props["--mt-toolbar-overlap"], /^inset\(125px /);
  bottom = 61;
  resize();
  assert.match(props["--mt-toolbar-overlap"], /^inset\(108px /);
  contentEl.scrollTop = 0;
  scroll();
  assert.deepEqual(props, {});
  contentEl.scrollTop = 50;
  scroll();
  bar = null;
  attach();
  assert.equal(removed, 2);
  assert.deepEqual(props, {});
  dispose();
  assert.equal(observed.size, 0);
}
