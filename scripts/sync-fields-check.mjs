import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";

const { profileFields, applyProfileFields, validateProfileField, profileFieldLabel } = await loadWeeklyTestModule("src/sync-fields.ts");
const { normalizePluginSettings } = await loadWeeklyTestModule("src/defaults.ts");
const { normalizePreferences, normalizeEchoFeedback, normalizeUserCalibratedMemory } = await loadWeeklyTestModule("src/evidence.ts");
const { normalizeCallbackHistory, repetitionPenalty } = await loadWeeklyTestModule("src/continuity.ts");
const { feedbackRule } = await loadWeeklyTestModule("src/reading-feedback.ts");
const { normalizeSharedMemory, projectMemory, reviseMemory, applyMemoryRevisions } = await loadWeeklyTestModule("src/shared-memory.ts");
const { mergeMemoryGroup, normalizeLongMemory } = await loadWeeklyTestModule("src/long-memory.ts");
const asPlain = value => JSON.parse(JSON.stringify(value));
const date = "2026-04-02";
const at = new Date(date + "T12:30:00");
const events = ["b", "a"].map((id, i) => ({
  id, title: "一起听分享" + i, summary: "报名参加读书会" + i, date, filePath: "test.md",
  time: "10:00", sessionIndex: 0, eventIndex: i, type: "intention", status: "planned", elements: []
}));
const memories = projectMemory({ entries: [], eventRecords: events }, {}, {}, [], date);
const [first, second] = events.map(e => memories.find(row => row.id === "event:" + e.id));
const patch = (state, event, status, text = event.text) =>
  reviseMemory(state, event, { text, status }, state.revision, at);
const empty = normalizeSharedMemory(null);
const shared = patch(patch(patch(empty, first, "paused"), second, "confirmed", "更正为自习"), first, first.status);
const shown = { id: first.id, date, type: "event", status: "shown", feedback: "none" };
const rejected = { ...shown, feedback: "rejected" };
const preference = { text: "只问一件事", date };
const alias = { id: "s", label: "读书会", members: ["topic:读书", "topic:阅读"], kind: "entity" };
const inherited = {
  settings: normalizePluginSettings({ historyDays: 0, customInstructions: "简短回答" }),
  draft: { private: "草稿不会进入资料" }, otherDrafts: { [date]: { private: "旧日草稿" } },
  reviewState: { private: "报告证据不会进入资料" },
  callbackHistory: normalizeCallbackHistory([rejected, shown, shown]),
  preferences: normalizePreferences([preference, { text: "不追问原因", date }]),
  userCalibratedMemory: normalizeUserCalibratedMemory([{ id: "experiment", type: "experiment", experiment: "先读一点", nowDate: date }]),
  echoFeedback: normalizeEchoFeedback([{ reportPath: "test.md", key: "hint", feedback: "adopted" }]),
  dismissedConnections: ["seeing_abcd0123", "seeing_a1234bcd"],
  readingFeedback: [feedbackRule("pause", [{ eventId: first.id, date }])],
  lifeStageNames: [{ start: date, end: date, title: "四月初" }],
  reportReceipts: { ["weekly:" + date]: { revision: "report-A", read: false, laterUntil: date } },
  sharedMemory: shared,
  longMemory: normalizeLongMemory({ groups: [alias], threads: [{ id: "story", title: "读书会", eventIds: ["b", "a"] }],
    followups: [{ eventId: "b", outcomeId: "", status: "paused", date }] })
};
const base = asPlain(inherited);
const initial = profileFields(base);
const preserved = JSON.stringify(inherited);
for (const [key, value] of initial) {
  assert.equal(validateProfileField(key, value, false), true, key);
  assert.ok(["setting", "memory"].includes(profileFieldLabel(key).kind));
  if (key.startsWith("setting:")) assert.notEqual(profileFieldLabel(key).label, "心迹设置");
  else if (key !== "aliases") assert.ok(validateProfileField(key, undefined, true), key);
  assert.doesNotMatch(key, /只问一件事|不追问原因|^draft:|^review:/);
}
assert.doesNotMatch(JSON.stringify([...initial]), /草稿|报告证据不会进入资料/);
assert.equal(JSON.stringify(applyProfileFields(base, new Map([...initial].reverse()))), preserved);
assert.equal(JSON.stringify(base), preserved);
const independent = applyProfileFields(base, initial);
independent.settings.providers.openai.secretId = "not-shared";
independent.sharedMemory.revisions[0].text = "另一个窗口";
assert.equal(JSON.stringify(applyProfileFields(base, initial)), preserved);
assert.equal(JSON.stringify(base), preserved);

// Compare the same two independent snapshots against an immutable baseline.
// Deleting a row is distinct from never seeing it on the other writer.
function changes(before, after) {
  const source = profileFields(before), target = profileFields(after);
  const out = new Map();
  for (const key of new Set([...source.keys(), ...target.keys()])) {
    const value = target.get(key);
    if (isDeepStrictEqual(source.get(key), value)) continue;
    assert.equal(validateProfileField(key, value, !target.has(key)), true, key);
    out.set(key, value);
  }
  return out;
}
function combine(before, ...patches) {
  const fields = profileFields(before);
  for (const delta of patches) for (const [key, value] of delta) {
    if (value === undefined) fields.delete(key);
    else fields.set(key, value);
  }
  const result = applyProfileFields(before, fields);
  assert.equal(JSON.stringify(result), JSON.stringify(applyProfileFields(before, new Map([...fields].reverse()))));
  return result;
}
const left = structuredClone(base), right = structuredClone(base);
left.settings.historyDays = 9;
left.settings.providers.gemini.secretId = "explicit-choice";
left.settings.activeProvider = "gemini";
left.settings.credentialInitialized = true;
left.settings.coreQuestions.reverse();
left.settings.coreQuestionSkippable.reverse();
left.preferences = normalizePreferences(left.preferences.slice(1));
left.longMemory.followups = [];
delete left.readingFeedback;
delete left.dismissedConnections;
left.userCalibratedMemory = [];
left.sharedMemory = patch(left.sharedMemory, first, "paused");
right.settings.journalRuledLines = false;
right.settings.weeklyEventLimit = 10;
right.settings.weeklyGraphEventLimit = 10;
right.settings.journalFolder = "新目录";
right.preferences = normalizePreferences([{ text: "换个话题", date }, ...right.preferences]);
right.longMemory.threads.push({ id: "other", title: "夜读", eventIds: ["g", "k"] });
right.longMemory.groups = mergeMemoryGroup(right.longMemory, { ...alias, id: "another", label: "读书", members: ["topic:阅读", "topic:品读"] }).groups;
right.sharedMemory = patch(right.sharedMemory, second, "rejected");
right.callbackHistory.unshift({ ...shown, id: "later" });
const a = changes(base, left), b = changes(base, right);
assert.ok([...a.keys()].every(key => !b.has(key)));
assert.equal([...b.keys()].filter(k => k.startsWith("preference:")).length, 1, "ordinal preference ids are not sync identities");
assert.deepEqual([...a.keys()].filter(k => k.startsWith("setting:")).sort(), ["setting:historyDays", "setting:provider", "setting:questions"]);
assert.equal([...b.keys()].filter(k => k === "aliases").length, 1);
const together = combine(base, a, b);
assert.equal(JSON.stringify(together), JSON.stringify(combine(base, b, a)));
assert.equal(together.settings.providers.gemini.secretId, "explicit-choice");
assert.equal(together.settings.activeProvider, "gemini");
assert.equal(together.settings.historyDays, 9);
assert.equal(together.settings.journalRuledLines, false);
assert.equal(together.settings.journalFolder, "新目录");
assert.equal(together.settings.weeklyGraphEventLimit, 10);
assert.deepEqual(together.settings.coreQuestions, left.settings.coreQuestions);
assert.deepEqual(together.settings.coreQuestionSkippable, left.settings.coreQuestionSkippable);
assert.equal(together.readingFeedback, undefined);
assert.equal(together.dismissedConnections, undefined);
assert.equal(together.userCalibratedMemory.length, 0);
assert.deepEqual(together.preferences.map(r => r.text), ["换个话题", "不追问原因"]);
assert.deepEqual(together.longMemory.followups, []);
assert.equal(together.longMemory.threads.length, 2);
assert.deepEqual(together.longMemory.groups, asPlain(right.longMemory.groups));
assert.equal(together.sharedMemory.revisions.length, 5);
assert.equal(together.sharedMemory.revision, 5);
const replay = applyMemoryRevisions(memories, together.sharedMemory, date);
assert.equal(replay.find(item => item.id === first.id).status, "paused");
assert.equal(replay.find(item => item.id === second.id).status, "rejected");
assert.equal(JSON.stringify(applyProfileFields(together, profileFields(together))), JSON.stringify(together));
assert.equal(JSON.stringify(base), preserved);

// Same-length edits belong to one chain, even with identical local counters.
const revisionKey = "revision:" + first.id;
const peer = structuredClone(base);
peer.sharedMemory.revisions.at(-1).text = "另一种说法";
const peerChanges = changes(base, peer);
assert.deepEqual([...peerChanges.keys()], [revisionKey]);
assert.ok(combine(base, peerChanges).sharedMemory.revision > base.sharedMemory.revision);
const blank = { ...base, callbackHistory: [], preferences: [], reportReceipts: {} };
const allNew = combine(blank, changes(blank, base));
assert.equal(repetitionPenalty({ sourceId: first.id }, allNew.callbackHistory, at), 8, "a merged rejection remains ahead of an automated display");
assert.equal(allNew.callbackHistory.length, 2);
const many = structuredClone(blank);
many.settings.callbackHistoryCap = 50;
many.callbackHistory = Array.from({ length: 65 }, (_, i) => ({ ...shown, id: "r" + i }));
many.preferences = Array.from({ length: 22 }, (_, i) => ({ text: "偏好" + i, date }));
const bounded = combine(blank, changes(blank, many));
assert.equal(bounded.callbackHistory.length, 50);
assert.equal(bounded.preferences.length, 20);
const older = { ...base, preferences: [...base.preferences, { text: "较早的偏好", date: "2026-03-31" }] };
const fresh = combine(base, changes(base, older));
assert.deepEqual(fresh.preferences, asPlain(normalizePreferences(fresh.preferences)), "preference ids survive the next reload");

const security = initial.get("setting:security");
for (const [key, value] of [
  ["setting:__proto__", {}], ["setting:security", { ...security, enabled: "false" }],
  ["setting:historyDays", 900], ["setting:provider", { ...initial.get("setting:provider"), apiKey: "forbidden" }],
  ["setting:paths", { ...initial.get("setting:paths"), journalFolder: "../bad" }],
  ["setting:questions", { coreQuestions: ["问题"], coreQuestionSkippable: [] }],
  ["followup:a", base.longMemory.followups[0]], ["receipt:weekly:2026-02-31", {}], ["quiet:unrelated", base.readingFeedback[0]],
  ["aliases", [alias, { ...alias, id: "bad" }]], ["thread:story", {}],
  ["revision:other", initial.get(revisionKey)], [revisionKey, []], [revisionKey, [{ ...initial.get(revisionKey)[0], original: null }]],
  ["callback:fake", shown], ["draft:" + date, {}], ["review:any", {}]
]) assert.equal(validateProfileField(key, value, false), false, key);
assert.ok(!validateProfileField("setting:security", undefined, true));
for (const invalid of ["__proto__:invalid", "quiet:bad", "callback:{}", "callback:[1]", "stage:2026-02-30", "dismissed:", "preference:x", "aliases"]) {
  assert.ok(!validateProfileField(invalid, undefined, true), invalid);
}
assert.ok(!validateProfileField("followup:b", base.longMemory.followups[0], true));
assert.doesNotMatch(profileFieldLabel("echo:private.md|topic").label, /private|topic/);
process.stdout.write("Sync fields passed: atomic settings, identity, deletion, convergence, revision chains, privacy and validation.\n");
