import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const { default: Plugin } = await loadWeeklyTestModule("src/main.ts", {
  Scope: class {},
  ItemView: class { constructor(leaf) { this.app = leaf.app; this.leaf = leaf; } }
});
const { createDraft } = await loadWeeklyTestModule("src/defaults.ts");
const { draftAt } = await loadWeeklyTestModule("src/dated-drafts.ts");
const { draftInputKey } = await loadWeeklyTestModule("src/draft-autosave.ts");
const [base, early, late] = ["2023-06-17", "2023-06-18", "2023-06-19"];
const words = (p, day = base) => draftAt(p, day)?.inputBuffer?.text;
const input = (draft, text) => ({ key: draftInputKey(draft, draft.coreQuestions[draft.step]), text });

// Register the real journal view from the same bundle as the plugin. A plain
// object with mode = "record" would not exercise the host's editor guard.
async function recordView(p) {
  const factories = new Map(), ignore = () => {};
  p.registerView = (type, factory) => factories.set(type, factory);
  p.addSettingTab = tab => { tab.containerEl = { isConnected: false }; };
  p.addRibbonIcon = p.addCommand = p.registerEvent = ignore;
  p.app.metadataCache = { on: ignore };
  p.app.workspace.on = p.app.workspace.onLayoutReady = p.app.vault.on = ignore;
  await p.onload();
  const leaf = { app: p.app };
  leaf.view = factories.get("mind-trace-journal-view")(leaf);
  leaf.view.mode = "record";
  p.app.workspace.getLeavesOfType = type => type === leaf.view.getViewType() ? [leaf] : [];
  return leaf.view;
}

// Each device has its own vault-local storage. Offline devices get a fork of
// the files. Delivery copies only files actually written by that device, as a
// late upload must never replace another device's copy in this test harness.
function vault(configDir = ".test-vault", installed = true) {
  const dir = configDir + "/plugins/mind-trace-journal", legacy = dir + "/data.json";
  const seed = new Plugin().durableData();
  seed.draft = { ...createDraft(), entryDate: base, entryTime: "18:12" };
  seed.draft.inputBuffer = input(seed.draft, "傍晚沿河散步");
  const baseline = installed ? JSON.stringify(seed) : undefined;
  const shared = {
    files: new Map(installed ? [[legacy, { text: baseline, mtime: 1 }]] : []),
    folders: new Set([configDir, configDir + "/plugins", dir])
  };
  let clock = 1;
  const writes = [], owners = new Map();
  const device = (name, offline = false) => {
    let disk = offline ? structuredClone(shared) : shared;
    const local = new Map();
    const read = path => {
      const file = disk.files.get(path);
      if (!file) throw new Error("ENOENT " + path);
      return file.text;
    };
    const write = (path, text) => {
      assert.notEqual(path, legacy, "the legacy baseline is read-only");
      assert.equal(typeof text, "string");
      assert.ok(disk.folders.has(path.slice(0, path.lastIndexOf("/"))), "missing parent folder");
      assert.equal(owners.get(path) ?? name, name, "different devices must never write the same path");
      if (client.full || client.blocked === path) throw new Error("ENOSPC");
      owners.set(path, name);
      writes.push({ name, path });
      disk.files.set(path, { text, mtime: ++clock });
    };
    const adapter = {
      exists: async path => disk.files.has(path) || disk.folders.has(path),
      mkdir: async path => { disk.folders.add(path); },
      list: async path => {
        if (!disk.folders.has(path)) throw new Error("ENOENT " + path);
        const children = paths => [...paths].filter(file => file.slice(0, file.lastIndexOf("/")) === path);
        return { files: children(disk.files.keys()), folders: children(disk.folders) };
      },
      stat: async path => {
        const file = disk.files.get(path);
        if (file) return { type: "file", size: Buffer.byteLength(file.text), ctime: 1, mtime: file.mtime };
        return disk.folders.has(path) ? { type: "folder", size: 0, ctime: 1, mtime: 1 } : null;
      },
      read: async path => read(path),
      write: async (path, text) => write(path, text),
      process: async (path, update) => {
        const result = update(read(path));
        write(path, result);
        return result;
      }
    };
    const client = {
      full: false,
      async boot({ record = false, secrets = [] } = {}) {
        const p = new Plugin();
        p.manifest = { id: "mind-trace-journal", dir };
        p.app = {
          vault: { adapter, configDir, getMarkdownFiles: () => [] },
          workspace: { getLeavesOfType: () => [], iterateAllLeaves: () => {} },
          secretStorage: { listSecrets: () => [...secrets] },
          loadLocalStorage: key => structuredClone(local.get(key) ?? null),
          saveLocalStorage: (key, value) => value === null ? local.delete(key) : local.set(key, structuredClone(value))
        };
        p.loadData = async () => disk.files.has(legacy) ? JSON.parse(read(legacy)) : null;
        p.saveData = async () => assert.fail("legacy data.json must not be published from a device");
        p.isPrivacyUnlocked = () => true;
        p.createProvider = () => assert.fail("device sync cannot request a model");
        const count = writes.length;
        if (record) client.view = await recordView(p);
        else await p.loadPluginData();
        if (installed || count || !secrets.length) {
          assert.equal(writes.length, count, "opening a vault must not republish the loaded snapshot");
        }
        return p;
      },
      upload(reconnect = false) {
        for (const path of disk.folders) shared.folders.add(path);
        for (const [path, owner] of owners) if (owner === name) shared.files.set(path, disk.files.get(path));
        if (reconnect) disk = shared;
      }
    };
    return client;
  };
  async function inspect(...plugins) {
    const count = writes.length;
    for (const p of plugins) await p.checkDeviceSync();
    assert.equal(writes.length, count, "a read must not create an echo write");
    assert.equal(shared.files.get(legacy)?.text, baseline);
  }
  return { device, inspect, writes, files: shared.files, legacy };
}

async function edit(p, day, text) {
  await p.selectDraftDate(day);
  p.draft.inputBuffer = input(p.draft, text);
  await p.saveDraftSilently(p.draft);
}
const conflicts = p => p.syncStatus().conflicts;
const drafts = (p, day = base) => conflicts(p).find(c => c.kind === "draft" && c.day === day);
const versionText = v => v.deleted ? null : v.value.inputBuffer.text;
function alternatives(p, expected) {
  const choice = drafts(p);
  assert.ok(choice?.signature && choice.key, "parallel drafts need a versioned choice");
  assert.deepEqual(Array.from(choice.versions, versionText).sort(), [...expected].sort());
  assert.equal(new Set(choice.versions.map(v => v.id)).size, expected.length);
  return choice;
}

{
  const { device, inspect, files, legacy, writes } = vault(".clean", false);
  const desk = device("desktop");
  const first = await desk.boot({ secrets: ["example-10", "example-2"] });
  assert.ok(writes.length, "a first automatic provider selection is a real setting change");
  const restarted = await desk.boot({ secrets: ["example-1", "example-2"] });
  const phone = await device("phone").boot({ secrets: ["phone-only"] });
  for (const p of [first, restarted, phone]) {
    assert.equal(p.settings.credentialInitialized, true);
    assert.equal(p.settings.activeProvider, "gemini");
    assert.equal(p.settings.providers.gemini.secretId, "example-2");
  }
  await inspect(first, restarted, phone);
  assert.ok(!files.has(legacy), "a new vault should not acquire a legacy import file");
}

{
  const { device, inspect, writes } = vault();
  const left = device("desktop"), right = device("phone");
  const a = await left.boot(), b = await right.boot();
  await inspect(a, b);
  assert.equal(words(a), "傍晚沿河散步");
  assert.equal(words(b), words(a));
  await Promise.all([edit(a, early, "在旧站看书"), edit(b, late, "带了两本书出门")]);
  a.settings.historyDays = 14;
  b.settings.reflectionTone = "direct";
  a.settings.dashboardRange = b.settings.dashboardRange = 90;
  await Promise.all([a.persist(), b.saveSettings()]);
  await inspect(a, b);
  assert.equal(a.draft.entryDate, early);
  assert.equal(b.draft.entryDate, late, "selection belongs to this device");
  for (const p of [a, b]) {
    assert.equal(words(p, early), "在旧站看书");
    assert.equal(words(p, late), "带了两本书出门");
    assert.equal(words(p), "傍晚沿河散步");
    assert.equal(p.settings.historyDays, 14);
    assert.equal(p.settings.reflectionTone, "direct");
    assert.equal(p.settings.dashboardRange, 90);
    assert.equal(conflicts(p).length, 0);
  }
  assert.equal(new Set(writes.map(w => w.name)).size, 2);
  a.settings.dashboardRange = 7;
  await a.saveSettings();
  await inspect(b);
  assert.equal(b.settings.dashboardRange, 7, "observing identical changes must acknowledge both writers");
  assert.equal(conflicts(b).length, 0);
  await b.selectDraftDate(early);
  assert.equal(b.draft.inputBuffer.text, "在旧站看书");
  await edit(b, early, "在旧站看书，读完了第一章");
  await inspect(a, b);
  assert.equal(words(a, early), "在旧站看书，读完了第一章");
  assert.equal(conflicts(a).length, 0, "resuming a known draft is a continuation");
  const offline = device("tablet", true);
  const c = await offline.boot();
  await a.discardDraft(draftAt(a, early));
  await a.discardDraft(draftAt(a, base));
  c.settings.historyDays = 21;
  await c.saveSettings();
  offline.upload(true);
  await inspect(a, b, c);
  for (const p of [a, b, c, await left.boot()]) {
    assert.equal(words(p, early), undefined, "a stale write to another setting cannot revive a draft");
    assert.equal(words(p), undefined, "the read-only baseline cannot revive a discarded draft");
    assert.equal(words(p, late), "带了两本书出门");
    assert.equal(p.settings.historyDays, 21);
    assert.equal(conflicts(p).length, 0);
  }
}

{
  const { device, inspect } = vault();
  const phone = device("phone", true);
  const a = await device("desktop").boot(), b = await phone.boot();
  const remember = (p, eventId, status) => p.saveLongMemory({
    ...p.longMemory, followups: [{ eventId, status, date: base, outcomeId: "" }]
  }, p.longMemory);
  await Promise.all([remember(a, "library", "resolved"), remember(b, "train", "paused")]);
  await Promise.all([a.markReviewStateDirty(["book.md"]), b.markReviewStateDirty(["station.md"])]);
  const old = a.longMemory;
  phone.upload(true);
  await inspect(a, b);
  for (const p of [a, b]) {
    assert.deepEqual(Array.from(p.longMemory.followups, row => row.eventId).sort(), ["library", "train"]);
    assert.deepEqual(Array.from(p.reviewState.dirtySourcePaths).sort(), ["book.md", "station.md"]);
    assert.equal(conflicts(p).length, 0);
  }
  await assert.rejects(a.saveLongMemory(old, old), /另一个窗口/, "a stale editor must not undo the other device's new progress");
  await a.saveLongMemory({ ...a.longMemory, followups: a.longMemory.followups.filter(row => row.eventId !== "library") }, a.longMemory);
  await inspect(b);
  assert.deepEqual(Array.from(b.longMemory.followups, row => row.eventId), ["train"]);
}

{
  const { device, inspect, writes } = vault();
  const desk = device("desktop"), phone = device("phone", true), tablet = device("tablet", true);
  const a = await desk.boot(), b = await phone.boot(), c = await tablet.boot();
  await edit(a, base, "桌面写到桥边");
  await edit(b, base, "手机写到渡口");
  await edit(c, base, "平板补记了天气");
  a.settings.historyDays = 10;
  b.settings.historyDays = 22;
  await Promise.all([a.saveSettings(), b.saveSettings()]);
  phone.upload();
  await inspect(a);
  const stale = alternatives(a, ["桌面写到桥边", "手机写到渡口"]);
  assert.equal(versionText(stale.versions.find(v => v.local)), "桌面写到桥边");
  await edit(b, base, "手机写到渡口又加了一段");
  phone.upload(true);
  const count = writes.length;
  await assert.rejects(a.resolveSyncConflict(stale, stale.versions[0].id));
  assert.equal(writes.length, count, "an outdated comparison must not overwrite a newer upload");
  await inspect(a, b);
  const choices = ["桌面写到桥边", "手机写到渡口又加了一段"];
  const current = alternatives(a, choices);
  assert.notEqual(current.signature, stale.signature);
  alternatives(b, choices);
  const remote = current.versions.find(v => versionText(v) === choices[1]);
  a.isPrivacyUnlocked = () => false;
  const locked = a.syncStatus();
  assert.equal(locked.conflicts.length, 0);
  assert.equal(locked.pending, false);
  assert.equal(locked.problem, "");
  assert.doesNotMatch(JSON.stringify(locked), /桌面写到桥边|手机写到渡口/);
  await assert.rejects(a.resolveSyncConflict(current, remote.id), /解锁/);
  await assert.rejects(a.discardDraft(a.draft), /解锁/);
  await inspect(a);
  a.isPrivacyUnlocked = () => true;
  await assert.rejects(a.discardDraft(a.draft), /多设备同步/);
  await assert.rejects(a.selectDraftDate(early, true), /多设备同步/);
  assert.equal(writes.length, count);
  alternatives(a, choices);
  await a.resolveSyncConflict(current, remote.id);
  await inspect(a, b);
  for (const p of [a, b]) {
    assert.equal(drafts(p), undefined);
    const [setting] = conflicts(p);
    assert.equal(setting.kind, "setting", "choosing a draft must leave unrelated preferences unresolved");
    assert.deepEqual(Array.from(setting.versions, v => v.value).sort(), [10, 22]);
  }
  const [setting] = conflicts(b);
  await b.resolveSyncConflict(setting, setting.versions.find(v => v.value === 10).id);
  await inspect(a, b);
  for (const p of [a, b, await desk.boot(), await phone.boot()]) {
    assert.equal(words(p), choices[1]);
    assert.equal(p.settings.historyDays, 10);
    assert.equal(p.syncStatus().devices, 2, "restarting a known device should not allocate a new identity");
    assert.equal(conflicts(p).length, 0);
  }
  tablet.upload(true);
  await inspect(a, b, c);
  for (const p of [a, b, c]) alternatives(p, [choices[1], "平板补记了天气"]);
}

{
  const { device, inspect } = vault();
  const desktop = device("desktop");
  const a = await desktop.boot({ record: true }), b = await device("phone").boot();
  const opened = a.draft;
  await edit(b, base, "在手机上加的一行");
  await inspect(a);
  assert.equal(a.syncStatus().pending, true);
  assert.equal(a.draft, opened, "an open writing page must keep its current object and caret");
  assert.equal(words(a), "傍晚沿河散步");
  desktop.view.runBusy = (_label, task) => task();
  a.saveEntry = async () => assert.fail("a stale writing page must not create a final diary entry");
  await assert.rejects(desktop.view.saveDraftEntry(opened, {}), /多设备同步/);
  await assert.rejects(a.discardDraft(opened), /多设备同步/);
  desktop.view.mode = "home";
  await inspect(a);
  assert.equal(words(a), "在手机上加的一行");
  assert.equal(a.syncStatus().pending, false);
  await assert.rejects(a.saveDraftSilently(opened), /切换/);

  desktop.view.mode = "record";
  await edit(b, base, "手机又补了一行");
  await inspect(a);
  a.draft.inputBuffer = input(a.draft, "电脑上继续写的行");
  await a.saveDraftSilently(a.draft);
  desktop.view.mode = "home";
  await inspect(a, b);
  for (const p of [a, b]) alternatives(p, ["电脑上继续写的行", "手机又补了一行"]);
  a.onunload();
}

{
  // A debounce interval leaves the editor ahead of the last committed state.
  // A refresh in this gap must neither replace its object nor silently claim
  // that its next save has already seen and incorporated the remote edit.
  const { device, inspect } = vault();
  const a = await device("desktop").boot(), b = await device("phone").boot();
  const typing = a.draft;
  typing.inputBuffer = input(typing, "还没自动保存的半句话");
  await edit(b, base, "另一端正在写");
  await inspect(a);
  assert.equal(a.syncStatus().pending, true);
  assert.equal(a.draft, typing);
  assert.equal(words(a), "还没自动保存的半句话");
  assert.match(a.draftSyncNotice(base), /返回首页/);
  assert.equal(a.draftSyncNotice(early), "");
  await a.saveDraftSilently(typing);
  await inspect(a, b);
  for (const p of [a, b]) {
    assert.equal(p.syncStatus().pending, false);
    alternatives(p, ["还没自动保存的半句话", "另一端正在写"]);
    assert.match(p.draftSyncNotice(base), /比较/);
  }
}

{
  const { device, inspect, files, legacy, writes } = vault();
  const desk = device("desktop");
  const a = await desk.boot(), b = await device("phone").boot();
  const oldDraft = draftAt(a, base);
  await edit(b, base, "删除按钮打开后在手机写的字");
  const count = writes.length;
  await assert.rejects(a.discardDraft(oldDraft));
  await inspect(a, b);
  assert.equal(words(a), "删除按钮打开后在手机写的字");
  assert.equal(conflicts(a).length, 0);
  assert.equal(writes.length, count, "stale delete actions must not publish tombstones");
  const changed = JSON.parse(files.get(legacy).text);
  changed.settings.historyDays = 0;
  files.set(legacy, { text: JSON.stringify(changed), mtime: 90 });
  await assert.rejects(a.checkDeviceSync());
  assert.ok(a.syncStatus().problem);
  await b.onExternalSettingsChange();
  assert.ok(b.syncStatus().problem);
  await assert.rejects(desk.boot(), "a new baseline must not be combined with old deltas");
  assert.equal(writes.length, count);
}

{
  const { device, inspect } = vault();
  const desk = device("desktop"), phone = device("phone", true);
  const a = await desk.boot(), b = await phone.boot();
  await a.discardDraft(draftAt(a, base));
  await edit(b, base, "手机上暂时还留着这一份");
  phone.upload(true);
  await inspect(a, b);
  const choice = alternatives(b, [null, "手机上暂时还留着这一份"]);
  const superseded = b.draft;
  await b.resolveSyncConflict(choice, choice.versions.find(v => v.deleted).id);
  await inspect(a, b);
  await assert.rejects(b.saveDraftSilently(superseded), "a delayed callback cannot write through a confirmed deletion");
  for (const p of [a, b, await phone.boot()]) {
    assert.equal(draftAt(p, base), null);
    assert.equal(conflicts(p).length, 0);
  }
  await edit(b, base, "同一天主动开始一份新草稿");
  await inspect(a);
  assert.equal(words(a), "同一天主动开始一份新草稿");
  assert.equal(conflicts(a).length, 0);
}

{
  const { device, inspect, files, writes } = vault(".移动端 设置");
  const desk = device("desktop"), phone = device("phone", true);
  const a = await desk.boot(), b = await phone.boot();
  await a.discardDraft(draftAt(a, base));
  await edit(b, base, "离线时补写了两句");
  phone.upload(true);
  await inspect(a, b);
  const choice = alternatives(a, [null, "离线时补写了两句"]);
  assert.equal(words(a), "离线时补写了两句", "make the competing edit readable until the deletion is confirmed");
  const keep = choice.versions.find(v => !v.deleted);
  desk.full = true;
  const before = structuredClone(files);
  await assert.rejects(a.resolveSyncConflict(choice, keep.id));
  assert.deepEqual(files, before, "failed resolution cannot erase either version");
  desk.full = false;
  await inspect(a, b);
  await a.resolveSyncConflict(alternatives(a, [null, "离线时补写了两句"]), keep.id);
  await inspect(a, b);
  assert.equal(words(a), "离线时补写了两句");
  assert.equal(words(b), words(a));
  assert.equal(conflicts(b).length, 0);
  const good = structuredClone(files);
  desk.full = true;
  await assert.rejects(a.discardDraft(draftAt(a, base)));
  assert.equal(words(a), "离线时补写了两句");
  assert.deepEqual(files, good);
  desk.full = false;
  const path = writes.at(-1).path, file = files.get(path);
  files.set(path, { text: '{"partial":', mtime: file.mtime + 1 });
  const count = writes.length;
  await assert.rejects(b.checkDeviceSync());
  assert.ok(b.syncStatus().problem);
  assert.equal(words(b), "离线时补写了两句", "a truncated peer cannot erase the last known good draft");
  assert.equal(writes.length, count);
  files.set(path, file);
  await inspect(b);
  assert.ok(!b.syncStatus().problem);
  await edit(a, base, "恢复后继续写下去");
  await inspect(b);
  assert.equal(words(b), "恢复后继续写下去");
  const current = files.get(path);
  for (const replaced of [file, null]) {
    if (replaced) files.set(path, replaced);
    else files.delete(path);
    await assert.rejects(b.checkDeviceSync());
    assert.equal(words(b), "恢复后继续写下去", "rollback and disappearance both retain the last verified version");
    files.set(path, current);
    await inspect(b);
  }
}

{
  // Publish an analysis in two stages. A crash before publishing its pointer
  // and a peer receiving the pointer before the body must both be recoverable.
  const { device, inspect, files, writes } = vault();
  const desk = device("desktop"), phone = device("phone");
  const a = await desk.boot(), b = await phone.boot();
  const review = statement => a.updateReviewState(previous => ({
    ...previous, revision: previous.revision + 1,
    rejectedClaims: [{ statement, fingerprint: "test", rejectedAt: "2023-06-18T12:00:00.000Z" }]
  }));
  const claim = p => p.reviewState.rejectedClaims[0]?.statement;
  await review("较早的反馈");
  await inspect(b);
  assert.equal(claim(b), "较早的反馈");
  const head = writes.at(-1).path, firstBody = writes.at(-2).path;
  const published = files.get(head);
  desk.blocked = head;
  await assert.rejects(review("后来的反馈"));
  const nextBody = writes.at(-1).path;
  assert.notEqual(nextBody, firstBody, "the new analysis must use a separate slot");
  assert.equal(files.get(head), published);
  assert.equal(claim(a), "较早的反馈");
  assert.equal(claim(await phone.boot()), "较早的反馈");
  desk.blocked = undefined;
  await review("后来的反馈");
  const body = files.get(nextBody);
  files.delete(nextBody);
  await assert.rejects(b.checkDeviceSync());
  assert.equal(claim(b), "较早的反馈");
  files.set(nextBody, body);
  await inspect(b);
  assert.equal(claim(b), "后来的反馈");
}

{
  // A fresh installation has no local watermark. A continuation still
  // implies a dependency, and a valid JSON file can still be incomplete.
  const { device, files, writes } = vault();
  const first = await device("first").boot();
  const delayed = await device("delayed").boot();
  await edit(first, base, "第一份记录");
  const firstHead = writes.at(-1).path;
  const second = await device("second").boot();
  await edit(second, base, "接着写了第二句");
  const original = files.get(firstHead);
  files.set(firstHead, { ...original, text: original.text.replace("第一份记录", "意外变更的内容") });
  await assert.rejects(device("corrupt").boot());
  files.delete(firstHead);
  await assert.rejects(device("incomplete").boot());

  const count = writes.length;
  let attempts = 0, retry;
  delayed.addCommand = () => {};
  delayed.scheduleTimeout = callback => { retry = callback; return 1; };
  delayed.cancelTimeout = () => {};
  let ready;
  const started = new Promise(resolve => { ready = resolve; });
  delayed.startWorkspace = () => { attempts++; ready(); };
  await delayed.onload();
  assert.equal(attempts, 0, "no view can use a partial snapshot during startup");
  assert.equal(typeof retry, "function");
  files.set(firstHead, original);
  retry();
  await started;
  assert.equal(attempts, 1);
  assert.equal(words(delayed), "接着写了第二句");
  assert.equal(writes.length, count);
}

process.stdout.write("Device sync passed: read-only baseline, separate writers, interleaving, offline drafts, late edits, stale choices, deletion and recovery.\n");
