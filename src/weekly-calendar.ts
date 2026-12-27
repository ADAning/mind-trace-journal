import { addLocalDays, localDateString, startOfLocalWeek } from "./date-utils";

/** One row is one local Monday–Sunday week, even across month/year boundaries. */
export function weeklyCalendarRows(cursor: Date, now = new Date()) {
  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
  const today = localDateString(now);
  const currentStart = localDateString(startOfLocalWeek(now));
  const rows = [];
  for (let start = startOfLocalWeek(monthStart); start <= monthEnd; start = addLocalDays(start, 7)) {
    const key = localDateString(start);
    const end = localDateString(addLocalDays(start, 6));
    const current = key === currentStart;
    rows.push({ key, end, current, future: key > today,
      period: { type: "weekly", start: key, end: current ? today : end, status: current ? "partial" : "complete" },
      days: Array.from({ length: 7 }, (_, index) => {
        const date = addLocalDays(start, index);
        return { date: localDateString(date), label: date.getDate(), outside: date.getMonth() !== cursor.getMonth(), today: localDateString(date) === today };
      })
    });
  }
  return rows;
}

export function weeklyCalendarLabel(row, status, activity) {
  if (activity?.state === "running") return "生成中";
  if (activity?.state === "error") return "生成失败";
  if (row.future) return "尚未开始";
  if (!status) return "检查中";
  if (status.file && status.preview) return "待补全";
  if (status.file && row.current) return status.kind === "stale" ? "预览待更新" : "已有预览";
  if (status.file) return status.kind === "stale" ? "待更新" : "已生成";
  if (status.kind === "insufficient") return "记录不足";
  if (status.kind === "error") return "检查失败";
  if (status.kind === "unconfigured") return "需配置模型";
  return row.current ? "可预览" : "可生成";
}
