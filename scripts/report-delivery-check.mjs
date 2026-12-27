import assert from "node:assert/strict";
import { loadWeeklyTestModule } from "./weekly-test-runtime.mjs";
const { ReportDelivery, normalizeReportReceipts } = await loadWeeklyTestModule("src/report-delivery.ts");
const { ReportCoordinator } = await loadWeeklyTestModule("src/report-coordinator.ts");
const dates = await loadWeeklyTestModule("src/date-utils.ts");
let now = new Date(2026, 9, 13, 12);
function fixture() {
  const calls = []; const files = new Map();
  const host = {
    settings: { weeklyReportAutoGenerate: true, monthlyReportAutoGenerate: true },
    reportReceipts: {}, unlocked: true, unloading: false,
    isPrivacyUnlocked() { return this.unlocked; },
    persist: async () => {}, reportCoordinator: { weeklyBusy: false, clearSourceCaches() {} }
  };
  for (const type of ["weekly", "monthly"]) {
    const prefix = type === "weekly" ? "Weekly" : "Monthly";
    host[`${type}ReportStatus`] = async period => files.get(`${type}:${period.start}`) ?? { kind: "missing", period, source: { stats: { days: 5 }, entries: [] } };
    host[`generate${prefix}Report`] = async (period, overwrite, automatic, progress, signal) => {
      assert.equal(overwrite, false); assert.equal(signal.aborted, false);
      calls.push(`${type}:${period.start}`);
      const status = { kind: "ready", period, file: { path: `${type}/${period.start}.md` }, generatedAt: "2026-10-13T04:00:00Z", summary: "测试回顾" };
      files.set(`${type}:${period.start}`, status); return status;
    };
  }
  return { host, calls, files, service: new ReportDelivery(host, () => now) };
}
const shared = fixture();
await Promise.all([shared.service.check(), shared.service.check(), shared.service.check()]);
assert.deepEqual(shared.calls, ["weekly:2026-10-05", "monthly:2026-09-01"]);
await shared.service.check(); assert.equal(shared.calls.length, 2);
const ready = shared.service.states.weekly;
await shared.service.later("weekly", ready);
assert.equal(shared.service.visible("weekly", ready), false);
now = new Date(2026, 9, 14, 12);
assert.equal(shared.service.visible("weekly", ready), true);
await shared.service.markRead("weekly", ready.period.start, ready.file.path, ready.generatedAt);
assert.equal(shared.service.visible("weekly", ready), false);
const reopened = new ReportDelivery({ ...shared.host, reportReceipts: normalizeReportReceipts(JSON.parse(JSON.stringify(shared.host.reportReceipts))) }, () => now);
assert.equal(reopened.visible("weekly", ready), false);
assert.equal(reopened.visible("weekly", { ...ready, generatedAt: "2026-10-14T04:00:00Z" }), true);
now = new Date(2026, 9, 19, 12);
await shared.service.check(); assert.equal(shared.calls.at(-1), "weekly:2026-10-12");
assert.equal(shared.calls.filter(call => call.startsWith("monthly")).length, 1);
now = new Date(2026, 9, 13, 12);
const failed = fixture(); let attempts = 0;
const generate = failed.host.generateWeeklyReport;
failed.host.generateWeeklyReport = async (...args) => { if (++attempts === 1) throw new Error("network unavailable"); return generate(...args); };
await failed.service.check();
assert.equal(failed.service.states.weekly.kind, "error");
assert.equal(failed.service.states.monthly.kind, "ready", "Weekly failure must not block monthly delivery");
failed.service.invalidate(); await failed.service.check();
assert.equal(attempts, 1); assert.equal(failed.service.states.weekly.kind, "error");
await Promise.all([failed.service.retry("weekly"), failed.service.retry("weekly")]);
assert.equal(attempts, 2); assert.equal(failed.service.states.weekly.kind, "ready");
const disabled = fixture(); disabled.host.settings.weeklyReportAutoGenerate = false; disabled.host.settings.monthlyReportAutoGenerate = false;
await disabled.service.check(); assert.equal(disabled.calls.length, 0);
await disabled.service.retry("monthly"); assert.equal(disabled.calls.length, 1);
const accepted = fixture();
const pendingPreview = async period => ({ kind: "stale", period, file: { path: "preview.md" }, preview: true, autoComplete: true, source: { weekStats: [{}] } });
accepted.host.weeklyReportStatus = pendingPreview;
accepted.host.monthlyReportStatus = pendingPreview;
accepted.host.generateWeeklyReport = async (period, overwrite, automatic) => {
  assert.equal(overwrite, false, "automatic completion must pass through the coordinator's edit check");
  assert.equal(automatic, true);
  accepted.calls.push("safe");
  return { period, kind: "ready" };
};
await accepted.service.check();
accepted.service.invalidate();
await accepted.service.check();
assert.deepEqual(accepted.calls, ["safe"], "complete the week once, leave sparse months alone");
const optedOut = fixture();
optedOut.host.settings.weeklyReportAutoGenerate = false;
optedOut.host.settings.monthlyReportAutoGenerate = false;
optedOut.host.weeklyReportStatus = pendingPreview;
optedOut.host.monthlyReportStatus = pendingPreview;
await optedOut.service.check();
assert.deepEqual(optedOut.calls, []);
const stale = fixture(); stale.host.weeklyReportStatus = async period => ({ kind: "stale", period, preview: true, file: {} });
await stale.service.check(); assert.equal(stale.calls.some(call => call.startsWith("weekly")), false, "Never silently overwrite previews or edited reports");
const locked = fixture(); locked.host.unlocked = false;
await locked.service.check(); assert.equal(locked.calls.length, 0);
locked.host.unlocked = true; await locked.service.check(); assert.equal(locked.calls.length, 2);
const paused = fixture(); let release; let began;
const started = new Promise(resolve => { began = resolve; });
paused.host.generateWeeklyReport = async (_p, _o, _a, _progress, signal) => {
  await new Promise(resolve => { release = resolve; began(); }); assert.equal(signal.aborted, true); throw new Error("cancelled");
};
const pending = paused.service.check(); await started;
paused.host.unlocked = false; paused.service.pause(); release(); await pending;
assert.equal(Object.keys(paused.service.states).length, 0);
assert.equal(paused.calls.length, 0);
const rollback = fixture(); await rollback.service.check(); rollback.host.persist = async () => { throw new Error("disk full"); };
await assert.rejects(rollback.service.later("weekly", rollback.service.states.weekly));
assert.equal(rollback.service.visible("weekly", rollback.service.states.weekly), true);
assert.equal(Object.keys(normalizeReportReceipts({ bad: { revision: "x" }, "weekly:2026-10-05": { revision: "x", read: true }, nope: "x" })).length, 1);
// Monthly eligibility is based on diary coverage, independent of weekly report files.
const source = { stats: { days: 4, sessions: 4, activeWeeks: 0 }, weekStats: [{}, {}, {}, {}] };
const monthHost = { settings: { monthlyReportMinimumWeeks: 4 }, isProviderConfigured: () => true, monthlyReportRepository: { collect: async () => source, find: () => null } };
const coordinator = new ReportCoordinator(monthHost);
const period = dates.completedPeriod("monthly", now);
assert.equal((await coordinator.monthlyReportStatus(period)).kind, "missing");
source.weekStats.pop(); coordinator.clearSourceCaches();
assert.equal((await coordinator.monthlyReportStatus(period)).kind, "missing", "稀疏月份允许手动整理");
assert.equal((await coordinator.monthlyReportStatus({ ...period, status: "partial" })).kind, "missing");
process.stdout.write("Report delivery checks passed: shared queue, failure recovery, monthly independence, read/later persistence, rollover, privacy cancellation and no overwrite.\n");

const sparseAuto = fixture();
sparseAuto.host.settings.monthlyReportMinimumWeeks = 4;
sparseAuto.host.monthlyReportStatus = async period => ({ kind: "missing", period, source: { stats: { days: 1 }, weekStats: [{}] } });
await sparseAuto.service.check();
assert.equal(sparseAuto.calls.some(call => call.startsWith("monthly")), false, "稀疏月不自动生成");
await sparseAuto.service.retry("monthly");
assert.equal(sparseAuto.calls.some(call => call.startsWith("monthly")), true, "稀疏月允许主动生成");
source.stats.days = 0; coordinator.clearSourceCaches();
assert.equal((await coordinator.monthlyReportStatus(period)).kind, "insufficient", "零记录仍阻止生成");
