import { readingProblem, readingStatus } from "./page-feedback";
import { TFile } from "obsidian";
import { addLocalDays, localDateString, localTimeString, parseLocalDate, periodWeekStart } from "./date-utils";
import { collectMetrics } from "./metrics";
import { openMindTraceOperation } from "./providers";
import { restoreFileVersion } from "./file-versions";
import { journalMetadata } from "./journal-days";
import { resolveJournalFolder, resolveMindTraceRoot } from "./paths";

export function historicalPeriods(dates: string[], now = new Date()) {
  const today = localDateString(now); const periods = new Map<string, any>();
  for (const date of dates) {
    const parsed = parseLocalDate(date); if (!parsed || date > today) continue;
    const start = periodWeekStart(date); const weekEnd = localDateString(addLocalDays(parseLocalDate(start), 6));
    if (weekEnd < today) periods.set(`weekly:${start}`, { type: "weekly", start, end: weekEnd, status: "complete" });
    const monthStart = date.slice(0, 7) + "-01"; const monthEnd = localDateString(new Date(parsed.getFullYear(), parsed.getMonth() + 1, 0));
    if (monthEnd < today) periods.set(`monthly:${monthStart}`, { type: "monthly", start: monthStart, end: monthEnd, status: "complete" });
  }
  // Earlier weekly reports feed later weeks; finish all weeks before months.
  return [...periods.values()].sort((a, b) => (a.type === b.type ? a.start.localeCompare(b.start) : a.type === "weekly" ? -1 : 1));
}
export function maintenanceReason(status: any) {
  if (status.kind === "missing") return "尚未生成";
  if (status.kind === "insufficient") return `记录不足（需要 ${status.minimum} 个记录日）`;
  if (status.kind === "unconfigured") return "请先配置模型";
  if (status.kind === "stale") {
    const extra = Math.max(0, (status.source?.stats?.days ?? 0) - (status.recordedDays ?? 0));
    return (status.preview ? "预览可补成完整回顾" : "来源或报告版本已变化，可更新") + (extra ? ` · 新增 ${extra} 天记录` : "");
  }
  return "已与记录同步";
}

// Keep the generated backup filename out of the reading line. Older copies
// can lack one of the two metadata fields, so keep the file itself reachable.
function versionLabel(file: TFile, metadata: Record<string, unknown>) {
  const path = metadata?.["original-path"];
  const saved = metadata?.["saved-at"];
  const title = typeof path === "string" && path.trim() ? path.split("/").pop().replace(/\.md$/i, "") : file.basename;
  const stamp = typeof saved === "string" ? Date.parse(saved) : NaN;
  const date = new Date(Number.isFinite(stamp) ? stamp : file.stat.mtime);
  const time = `${localDateString(date)} ${localTimeString(date)}:${String(date.getSeconds()).padStart(2, "0")}`;
  return { title, time, original: typeof path === "string" && path.trim() ? path : file.path };
}

function action(parent: HTMLElement, text: string, label = text) {
  return parent.createEl("button", { cls: "mt-rev-link", text, attr: { type: "button", "aria-label": label } });
}

export function renderReportMaintenance(shell: HTMLElement, view: any) {
  const host = view.plugin;
  const panel = shell.createEl("section", { cls: "mt-review-maintenance" });
  panel.createEl("h2", { text: "回顾同步与历史版本" });
  panel.createEl("p", { text: "检查已结束的自然周和月份，补齐缺失的回顾。重新生成已有回顾时，可以先对照原文，替换前会自动备份。" });
  const actions = panel.createDiv({ cls: "mt-review-actions" });
  const check = action(actions, "检查历史回顾");
  action(actions, "检查记录完整性").addEventListener("click", () => host.openJournalInspection());
  action(actions, "重新生成周记／月记").addEventListener("click", () => host.openReportRegeneration());
  const list = panel.createDiv({ cls: "mt-review-results" });
  let statuses: any[] = []; const selected = new Set<string>();
  const scan = async () => {
    if (!panel.isConnected || check.disabled || !host.isPrivacyUnlocked() || host.unloading) return;
    check.disabled = true;
    list.empty();
    readingStatus(list, "正在核对日记和回顾…", true);
    try {
      host.reportCoordinator.clearSourceCaches(); const next = [];
      for (const period of historicalPeriods(collectMetrics(view.app).entries.map((e) => e.date))) {
        if (!panel.isConnected || !host.isPrivacyUnlocked() || host.unloading) return;
        const status = period.type === "weekly" ? await host.reportCoordinator.weeklyReportStatus(period) : await host.reportCoordinator.monthlyReportStatus(period);
        next.push({ ...status, period });
      }
      if (!panel.isConnected || !host.isPrivacyUnlocked()) return;
      statuses = next; selected.clear(); render();
    } catch (error) {
      if (!list.isConnected || !host.isPrivacyUnlocked()) return;
      list.empty();
      readingProblem(list, { title: "暂时无法核对回顾", error, inline: true, retry: scan });
    }
    finally { check.disabled = false; }
  };
  const render = () => {
    list.empty(); const issues = statuses.filter((s) => s.kind !== "ready");
    const message = issues.length ? `${issues.length} 个周期需要留意，${statuses.length - issues.length} 个已同步。`
      : statuses.length ? "所有有记录的完整周期均已同步。" : "还没有可检查的完整周或月份。";
    list.createEl("p", { text: message, attr: { role: "status" } });
    for (const status of issues) {
      const row = list.createDiv({ cls: "mt-review-row" }); const key = `${status.period.type}:${status.period.start}`;
      const label = row.createEl("label"); const input = label.createEl("input", { attr: { type: "checkbox" } });
      input.disabled = status.kind !== "missing";
      const period = `${status.period.type === "weekly" ? "周记" : "月记"} · ${status.period.start} — ${status.period.end}`;
      const copy = label.createSpan();
      copy.createEl("strong", { text: period });
      copy.createEl("small", { text: maintenanceReason(status) });
      input.addEventListener("change", () => { if (input.checked) selected.add(key); else selected.delete(key); });
      if (status.file) {
        const links = row.createDiv({ cls: "mt-review-actions" });
        action(links, "查看现有报告", "查看 " + period).addEventListener("click", () => { void host.openMindTraceFile(status.file); });
        action(links, "预览重新生成", "预览重新生成 " + period).addEventListener("click", () => host.openReportRegeneration(status.file.path));
      }
    }
    if (issues.some((s) => s.kind === "missing")) {
      const task = list.createDiv({ cls: "mt-task-slot" });
      const update = list.createEl("button", { text: "补生成选中的缺失回顾", cls: "mod-cta", attr: { type: "button" } });
      const error = list.createEl("p", { attr: { role: "alert" } });
      update.addEventListener("click", () => {
        const queue = statuses.filter((s) => s.kind === "missing" && selected.has(`${s.period.type}:${s.period.start}`));
        if (!queue.length) { error.textContent = "请先勾选需要更新的周期。"; return; }
        if (!host.isProviderConfigured()) { host.openSettings(); return; }
        openMindTraceOperation(view.app, host, {
          generationTarget: () => task, runningHeading: "正在补齐回顾", errorTitle: "回顾尚未补齐",
          title: `补齐 ${queue.length} 份回顾？`, confirm: true, confirmLabel: "开始补齐",
          description: "按时间顺序先补周记，再补月记。会将日记正文、自评、事件、切片和相关历史线索发给当前模型，缺失事件会补写回原日记。只补缺失的回顾，可中途取消。",
          run: async (progress, { signal }) => {
            update.disabled = true;
            const done = [];
            for (const item of queue) {
              if (signal.aborted) throw new Error(`已取消，已完成 ${done.length}/${queue.length} 份`);
              host.assertOperational(); host.reportCoordinator.clearSourceCaches();
              try {
                const generator = item.period.type === "weekly" ? "generateWeeklyReport" : "generateMonthlyReport";
                const result = await host.reportCoordinator[generator](item.period, false, false, (p) => progress({ ...p, title: `${done.length + 1}/${queue.length} · ${p.title}` }), signal);
                done.push(result.file.path);
              } catch (e) { throw new Error(`已完成 ${done.length}/${queue.length} 份；停止于 ${item.period.start}。${e instanceof Error ? e.message : "更新失败"}`); }
            }
            return done;
          }, onSuccess: () => { void scan(); }, onError: () => { void scan(); }, onCancel: () => { void scan(); }, successTitle: "选中的回顾已同步", successDetail: "旧内容保存在原目录下的历史版本中。"
        });
      });
    }
  };
  check.addEventListener("click", () => { void scan(); });
  const versions = panel.createEl("details", { cls: "mt-review-versions" }); versions.createEl("summary", { text: "查看／恢复历史版本" });
  const items = versions.createDiv();
  versions.addEventListener("toggle", () => {
    if (!versions.open) return; items.empty();
    const prefix = resolveMindTraceRoot(host.settings) + "/";
    const files = view.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix) && view.app.metadataCache.getFileCache(f)?.frontmatter?.["mind-trace-backup"] === true).sort((a, b) => b.stat.mtime - a.stat.mtime);
    if (!files.length) items.createEl("p", { text: "还没有历史版本。覆盖写入时会自动保存。" });
    for (const file of files.slice(0, 100)) {
      const { title, time, original } = versionLabel(file, view.app.metadataCache.getFileCache(file)?.frontmatter);
      const row = items.createDiv({ cls: "mt-review-row" });
      const copy = row.createDiv({ attr: { title: original } });
      copy.createEl("strong", { text: title });
      copy.createEl("small", { text: time + " 备份" });
      const links = row.createDiv({ cls: "mt-review-actions" });
      const open = action(links, "查看", `查看 ${title} 在 ${time} 的备份`);
      open.addEventListener("click", () => { void view.app.workspace.getLeaf(true).openFile(file); });
      const target = view.app.vault.getAbstractFileByPath(original);
      if (original.startsWith(resolveJournalFolder(host.settings) + "/") ||
        (target instanceof TFile && journalMetadata(view.app.metadataCache.getFileCache(target)?.frontmatter))) {
        action(links, "对照与恢复", `对照 ${title} 在 ${time} 的备份`).addEventListener("click", () =>
          host.openJournalInspection({ versionPath: file.path }));
        continue;
      }
      const restore = action(links, "恢复此版本", `恢复 ${title} 在 ${time} 的备份`);
      restore.addEventListener("click", () => openMindTraceOperation(view.app, host, {
        title: "恢复这个版本？", confirm: true, description: `将恢复「${original}」在 ${time} 的备份。恢复前会再备份当前文件。恢复后的报告仍可能需要重新同步。`, confirmLabel: "恢复", warning: true,
        run: async () => { const current = view.app.vault.getAbstractFileByPath(file.path); if (!(current instanceof TFile)) throw new Error("版本文件已不存在"); return await restoreFileVersion(view.app, current, () => host.assertOperational()); },
        onSuccess: () => { void scan(); }, successTitle: "已恢复", successDetail: "恢复前的内容也已保留为历史版本。"
      }));
    }
    if (files.length > 100) items.createEl("p", { text: "显示最近 100 个版本，较早版本可在各目录的历史版本文件夹查看。" });
  });
}
