import { readingProblem } from "./page-feedback";
import { localDateString } from "./date-utils";
import { openMindTraceOperation } from "./providers";
import type { ReviewIssue, ReviewPeriod } from "./review-periods";

type ReportPeriod = { type: "weekly" | "monthly"; start: string; end: string; status: "partial" | "complete" };

export function reviewTarget(period: ReviewPeriod, now = new Date()): ReportPeriod {
  if (period.scope !== "weekly" && period.scope !== "monthly") throw new Error("请选择周记或月记");
  const today = localDateString(now);
  return { type: period.scope, start: period.start, end: period.end < today ? period.end : today, status: period.end >= today ? "partial" : "complete" };
}

/** One period, one status and at most one write action. Reading the original is always available. */
export function periodActionState(period: ReportPeriod, state: any, configured: boolean, settings?: any, issue?: ReviewIssue) {
  const weekly = period.type === "weekly";
  const name = weekly ? "周记" : "月记";
  const current = period.status === "partial";
  const days = state.source.stats.days;
  const minimum = state.minimum ?? 1;
  const relocated = !weekly && !state.file && !!issue;
  const count = !days && (state.file || relocated) ? "原日记暂不可用" : `已记录 ${days} 天`;
  const open = state.file ? "阅读" + (current || state.preview ? "预览" : name) : "";
  let label = days ? days + " 天" : "无记录";
  let detail = "";
  let write = "";
  if (state.file && state.preview) {
    label = "待补全";
    detail = "预览尚未补全";
    write = "补成完整" + name;
  } else if (state.file && current) {
    label = state.kind === "stale" ? "预览待更新" : "已有预览";
    const added = days - state.recordedDays;
    const through = state.savedThrough?.slice(5).replace("-", ".");
    detail = state.kind === "stale" ? added > 0 ? `比预览多了 ${added} 天记录` : "预览待更新" : through ? "预览截至 " + through : "已保存预览";
    write = "更新预览";
  } else if (state.file) {
    label = state.kind === "stale" ? "待更新" : "已生成";
    detail = state.kind === "stale" ? name + "待更新" : name + "已保存";
    if (state.kind === "stale") write = "更新" + name;
  } else {
    write = current ? "生成本" + (weekly ? "周" : "月") + "预览" : "生成" + name;
    detail = current ? "可先看预览" : "可以整理成" + name;
  }
  if (days < minimum || state.kind === "insufficient") {
    const gap = Math.max(0, minimum - days);
    detail = !state.file || write ? `还差 ${gap} 天可${state.file ? "更新" : "生成"}${current ? "预览" : name}` : detail;
    write = "";
    if (!days && state.file) label = "原日记暂缺";
  }
  if (!weekly && current && !state.file && write && settings?.monthlyReportAutoGenerate && state.source.weekStats) {
    const remaining = (Number(settings.monthlyReportMinimumWeeks) || 4) - state.source.weekStats.length;
    detail = remaining > 0 ? `可预览，自动整理还差 ${remaining} 个有记录的自然周` : "已满足月末自动整理条件";
  }
  if (relocated) {
    label = "原件在别处";
    detail = "原件位于其他路径";
    if (write) write = current ? "另存本月预览" : "另存月记";
  }
  const setup = !!write && !configured;
  if (setup) detail = (relocated ? detail + "，" : "") + "配置模型后可" + write;
  return { label, text: `${count} · ${detail}`, write: setup ? "" : write, open, setup, trial: weekly && days > 0 && configured };
}

function generate(view: any, period: ReportPeriod, state: any, label: string, refresh: () => void, otherPath: string) {
  const plugin = view.plugin;
  const weekly = period.type === "weekly";
  const name = weekly ? "周记" : "月记";
  const preview = period.status === "partial";
  const existing = state.file ? { path: state.file.path, mtime: state.savedMtime } : null;
  const save = existing ? "会先备份现有文件，再替换内容。「我的补记」会保留。" : otherPath ? `将在设置的月记目录中另存一份，原文件「${otherPath}」将保留。` : preview ? "预览会保存到本地库。" : `生成后会保存${name}。`;
  openMindTraceOperation(view.app, plugin, {
    generationTarget: () => view.contentEl.querySelector(`.mt-period-actions[data-period="${period.type}-${period.start}"]`),
    runningHeading: "正在整理" + name, errorTitle: name + "生成未完成",
    eyebrow: `${period.start} — ${period.end}`,
    title: label + "？",
    description: `将 ${period.start} 至 ${period.end} 的日记正文、自评、事件、切片和相关历史线索发送给当前模型。缺失的事件会补写回原日记。` + save,
    confirm: true, confirmLabel: label, warning: !!existing,
    stages: ["读取日记", "整理事件", "核对事件", "补写缺失事件", "整理" + name, "保存" + name, "更新轨迹", "完成"],
    run: async (progress, { signal }) => {
      if (!plugin.isPrivacyUnlocked()) throw new Error("心迹已锁定");
      const target = reviewTarget(view.nativeReview.current(period.type));
      if (target.start !== period.start || target.end !== period.end || target.status !== period.status) throw new Error("所选日期已变化，请重新确认");
      const repository = weekly ? plugin.weeklyReportRepository : plugin.monthlyReportRepository;
      const version = repository.captureWriteVersion(plugin.settings, period);
      if (version?.path !== existing?.path || version?.mtime !== existing?.mtime) throw new Error("回顾已被修改，请刷新后再试");
      const result = await plugin[weekly ? "generateWeeklyReport" : "generateMonthlyReport"](period, !!existing, false, progress, signal);
      if (!result.file) throw new Error("记录状态有变化，请重新检查");
      return result;
    },
    successTitle: (preview ? name + "预览" : name) + "已保存",
    successDetail: existing ? "上一个版本已保留，可从回顾右上角的更多入口查看。" : "可以打开阅读了。",
    successLabel: preview ? "阅读预览" : "阅读" + name,
    backgroundSuccess: (preview ? name + "预览" : name) + "已保存",
    onSuccess: () => { if (view.mode === "reports" && plugin.isPrivacyUnlocked()) view.render(true); },
    onViewResult: async (result) => plugin.openWeeklyReportFile(result.file.path),
    onError: refresh, onCancel: refresh
  });
}

export function mountPeriodActions(view: any, cover: HTMLElement, period: ReviewPeriod, issue: any, initial: any) {
  const plugin = view.plugin;
  const target = reviewTarget(period);
  const weekly = target.type === "weekly";
  const initialPath = initial?.file?.path;
  const initialMtime = initial?.savedMtime;
  const host = cover.createDiv({ cls: "mt-period-actions", attr: { "data-period": target.type + "-" + target.start } });
  const status = host.createSpan({ cls: "mt-period-status", attr: { role: "status" } });
  const actions = host.createDiv({ cls: "mt-period-links" });
  let failure: HTMLElement | undefined;
  let request = 0;
  const active = () => host.isConnected && plugin.isPrivacyUnlocked() && view.mode === "reports";
  const action = (text: string, run: () => void, primary = false) => {
    const button = actions.createEl("button", { cls: primary ? "mt-period-primary" : "mt-rev-link", text, attr: { type: "button" } });
    button.addEventListener("click", () => { if (active()) run(); });
    return button;
  };
  const refresh = async () => {
    if (!active()) return;
    const seq = ++request;
    failure?.remove();
    failure = undefined;
    const activity = weekly ? plugin.reportCoordinator.weeklyTask(target.start) : null;
    const running = activity?.state === "running" || plugin.reportCoordinator.reportRunning(target);
    if (running) {
      host.hidden = false;
      actions.empty();
      status.setText("正在整理" + (weekly ? "周记" : "月记") + "…");
      return;
    }
    if (!status.textContent) status.setText("正在核对记录…");
    try {
      const state = seq === 1 && initial ? initial : await plugin[weekly ? "weeklyReportStatus" : "monthlyReportStatus"](target);
      if (!active() || request !== seq) return;
      // If a background save moved, created, deleted or replaced the selected
      // report, refresh its contents and picker together with the action row.
      if (!weekly && seq > 1 && (initialPath !== state.file?.path || initialMtime !== state.savedMtime)) {
        view.render(true);
        return;
      }
      // The cover already explains an empty period. Keep saved reports,
      // retries and background progress available even if sources are missing.
      host.hidden = !issue && !state.file && state.source.stats.days === 0;
      if (host.hidden) {
        actions.empty();
        status.setText("");
        return;
      }
      const info = periodActionState(target, state, plugin.isProviderConfigured(), plugin.settings, issue);
      const otherPath = !weekly && !state.file && issue ? issue.file.path : "";
      status.title = otherPath ? "原件位置 · " + otherPath : "";
      actions.empty();
      status.setText(activity?.state === "error" && info.write && state.kind !== "ready" ? "上次生成未完成，可重试" : info.text);
      if (info.write) action(info.write, () => generate(view, target, state, info.write, () => void refresh(), otherPath), true);
      if (info.setup) action("配置模型", () => plugin.openSettings());
      if (info.open) action(info.open, () => void view.openWeeklyReportFile(state.file.path), !info.write);
      else if (issue) action("打开原文", () => void view.openWeeklyReportFile(issue.file.path)).title = issue.file.path;
      if (info.trial) action("只读试写", () => plugin.openWeekTrial(target.start)).title = "发送给当前模型试写，不保存，也不补写事件";
    } catch (error) {
      if (!active() || request !== seq) return;
      host.hidden = false;
      status.setText("");
      actions.empty();
      failure = host.createDiv();
      readingProblem(failure, {
        title: weekly ? "暂时无法确认周记状态" : "暂时无法确认月记状态", inline: true, error, retry: refresh,
        actions: issue ? [{ text: "打开原文", icon: "file-text", run: () => view.openWeeklyReportFile(issue.file.path) }] : []
      });
    }
  };
  void refresh();
  return refresh;
}
