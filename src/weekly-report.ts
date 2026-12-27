import { groupSeeingHistory } from "./seeing-history";
import { monthArcMarkdown } from "./month-review";
import { callbackTitle, dateLinks, evidenceDays, handoffGroups, monthSections, readingChapters } from "./period-reading";
import { personalReportNotes, regeneratedMarkdown, unchangedPreview } from "./report-format";
import { mirrorMarkdown, readMirror } from "./mirror";
import { monthlyNoticingsMarkdown, inquiryMarkdown, readInquiry, replaceInquiry } from "./life-review";
import { prepareFileVersion } from "./file-versions";
// src/weekly-report.ts
import * as obsidian from "obsidian";
import { EVENT_KIND_LABELS, EVENT_RELATION_LABELS, EVENT_STATUS_LABELS, EVENT_TRACE_KIND_LABELS, EVENT_TYPE_LABELS, OBSERVATION_DIMENSIONS, REVIEW_CONTINUITY_KIND_LABELS, REVIEW_OPEN_END_STATUS_LABELS, REVIEW_PRESENCE_LABELS, metricSnapshot, observationClaimMetrics, observationDimension, observationItemKey } from "./conversation";
import { activeWeekStats, addLocalDays, comparisonPeriod, localDateString, parseLocalDate, periodEntries, periodWeekStart } from "./date-utils";
import { errorMessage } from "./journal-view";
import { llmFrontmatterLines, normalizeLlmGenerationMetadata } from "./llm-metadata";
import { collectMetrics, metricsFromFrontmatter, recordedScores } from "./metrics";
import { normalizeVaultFolderValue as normalizeReportFolderValue, resolveObservationFolder as observationFolder, resolveReportFolder } from "./paths";
import { aggregateEventRecords, parseFrontmatter, readParsedJournal } from "./saved-journal";
import { weeklyReportSection } from "./saved-weekly-report-view";
import { eventMarkdownText, inlineMarkdown, yamlString } from "./storage";
import { PeriodComparison } from "./review-engine";

export { MonthlyReportRepository, ObservationRepository, WeeklyReportRepository, normalizeReportFolderValue, observationEvidenceMarkdown, observationFolder, parseObservationMarkdown, reportSummaryFromMarkdown, resolveReportFolder, weeklyReportFrontmatterStatus, weeklyReportMarkdown, monthlyReportMarkdown };

function weeklyReportFolder(settings) {
  return resolveReportFolder(settings, "weekly");
}
function weeklyPeriodStatus(period) {
  if (period?.status === "partial") {
    return "partial";
  }
  if (period?.status === "complete") {
    return "complete";
  }
  const start = parseLocalDate(period?.start ?? "");
  const end = parseLocalDate(period?.end ?? "");
  if (start !== null && end !== null && localDateString(addLocalDays(start, 6)) === localDateString(end)) {
    return "complete";
  }
  return "partial";
}
function weeklyReportFrontmatterStatus(frontmatter) {
  // A preview saved on Sunday spans all seven dates, but the day is still in progress.
  if (frontmatter?.["period-status"] === "partial") return "partial";
  const start = typeof frontmatter?.["period-start"] === "string" ? frontmatter["period-start"] : "";
  const end = typeof frontmatter?.["period-end"] === "string" ? frontmatter["period-end"] : "";
  const inferred = weeklyPeriodStatus({ start, end });
  if (inferred === "complete") {
    return "complete";
  }
  return frontmatter?.["period-status"] === "complete" ? "complete" : "partial";
}
function generatedWeeklyReportCount(app, period) {
  const periods = new Set();
  for (const file of app.vault.getMarkdownFiles()) {
    const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
    if (frontmatter?.["mind-trace-report"] !== true || frontmatter?.["report-type"] !== "weekly" || weeklyReportFrontmatterStatus(frontmatter) !== "complete") {
      continue;
    }
    const start = typeof frontmatter["period-start"] === "string" ? frontmatter["period-start"] : "";
    const end = typeof frontmatter["period-end"] === "string" ? frontmatter["period-end"] : "";
    if (parseLocalDate(start) === null || parseLocalDate(end) === null || start > period.end || end < period.start) {
      continue;
    }
    periods.add(`${start}--${end}`);
  }
  return periods.size;
}
function weeklyReportPath(settings, period) {
  return (0, obsidian.normalizePath)(`${weeklyReportFolder(settings)}/${period.start}--${period.end}.md`);
}
function monthlyReportFolder(settings) {
  return resolveReportFolder(settings, "monthly");
}
function monthlyReportPath(settings, period) {
  return (0, obsidian.normalizePath)(`${monthlyReportFolder(settings)}/${period.start.slice(0, 7)}.md`);
}
function scoreCell(value) {
  return value === null ? "—" : value.toFixed(1);
}
function scoreDelta(current, previous, key) {
  if (current[key] === null || previous[key] === null) {
    return "—";
  }
  const value = current[key] - previous[key];
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}`;
}

function evidenceSuffix(dates) {
  return dates.length > 0 ? ` _（${dates.join("、")}）_` : "";
}
function weeklyEventSnapshotLines(source, options: any = {}) {
  const scope = options.scope ?? "本周";
  const aggregate = source.events ?? aggregateEventRecords([]);
  if (aggregate.records.length === 0) {
    return [`_${scope}尚没有可用的结构化事件。_`];
  }
  const hubs = aggregate.nodes.slice(0, 10).map((node) => `- **${EVENT_KIND_LABELS[node.kind]}｜${eventMarkdownText(node.name)}**：${node.eventIds.size} 个事件，${node.dates.size} 天`);
  const records = [...aggregate.records].sort((left, right) => left.date.localeCompare(right.date) || left.time.localeCompare(right.time) || left.eventIndex - right.eventIndex).flatMap((record) => {
    const lines = [
      `#### ${record.date} ${record.time} · ${EVENT_TYPE_LABELS[record.type] ?? EVENT_TYPE_LABELS.other}｜${eventMarkdownText(record.title)}`,
      ...(record.id ? [`<!-- mind-trace-event-id: ${eventMarkdownText(record.id)} -->`] : []),
      `- 概要：${eventMarkdownText(record.summary)}`,
      `- 状态｜${record.status}：${EVENT_STATUS_LABELS[record.status]}`
    ];
    for (const trace of record.traces ?? []) {
      lines.push(`- 线索｜${trace.kind}｜${trace.certainty}｜${EVENT_TRACE_KIND_LABELS[trace.kind]}：${eventMarkdownText(trace.text)}`);
      if (trace.evidence.length > 0) {
        lines.push(`  - 依据：${eventMarkdownText(trace.evidence)}`);
      }
    }
    for (const argument of record.arguments ?? []) {
      lines.push(`- 论元｜${argument.role}｜${eventMarkdownText(argument.label)}｜${EVENT_KIND_LABELS[argument.entity.kind]}：${eventMarkdownText(argument.entity.name)}`);
    }
    for (const relation of record.relations ?? []) {
      lines.push(`- 关系｜${EVENT_RELATION_LABELS[relation.type]}｜${eventMarkdownText(relation.label)}｜${EVENT_KIND_LABELS[relation.subject.kind]}：${eventMarkdownText(relation.subject.name)}｜${EVENT_KIND_LABELS[relation.object.kind]}：${eventMarkdownText(relation.object.name)}`);
    }
    return [...lines, ""];
  });
  return ["### 核心元素", "", ...hubs, "", "### 事件索引", "", ...records];
}
function monthlyRhythmLines(source, report) {
  const rows = source.weekStats.map((week) => [
    `| ${week.start.slice(5)}–${week.end.slice(5)} | ${week.days} | ${week.sessions} | ${scoreCell(week.mood)} | ${scoreCell(week.energy)} | ${scoreCell(week.stress)} |`
  ]).flat();
  const observations = report.rhythm.map((item) => `- ${item.observation}${evidenceSuffix(item.evidenceDates)}`).join("\n");
  return [
    "| 自然周 | 记录日 | 篇数 | 心情 | 精力 | 压力 |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...rows,
    "",
    observations
  ];
}
function reviewNarrativeItemLine(text, item) {
  const refs = Array.isArray(item.eventRefs) ? item.eventRefs.filter((ref) => typeof ref === "string" && ref.length > 0) : [];
  return `- ${text}${evidenceSuffix(item.evidenceDates)}${refs.length > 0 ? ` <!-- mind-trace-event-refs: ${refs.join(",")} -->` : ""}`;
}
function reviewNarrativeMomentLines(report, fallback) {
  return (report.moments ?? []).map((item) => {
    const quote = typeof item.quote === "string" && item.quote.trim().length > 0 ? `（“${inlineMarkdown(item.quote.trim())}”）` : "";
    return reviewNarrativeItemLine(`${item.text}${quote}`, item);
  }).join("\n") || `_${fallback}_`;
}
function reviewNarrativeContinuityLines(report, fallback) {
  return (report.continuities ?? []).map((item) => reviewNarrativeItemLine(`**${REVIEW_CONTINUITY_KIND_LABELS[item.kind] ?? "其他"}｜${inlineMarkdown(item.name)}｜${REVIEW_PRESENCE_LABELS[item.presence] ?? item.presence}**：${item.observation}`, item)).join("\n") || `_${fallback}_`;
}
function reviewNarrativeContrastLines(items, fallback) {
  return (items ?? []).map((item) => reviewNarrativeItemLine(`**${inlineMarkdown(item.subject)}｜之前 ${item.before}｜后来 ${item.now}**：${item.observation}`, item)).join("\n") || `_${fallback}_`;
}
function reviewNarrativeCallbackLines(report, fallback) {
  return (report.callbacks ?? []).map((item) => reviewNarrativeItemLine(item.text, { evidenceDates: [...(item.previousEvidenceDates ?? []), ...(item.currentEvidenceDates ?? [])], eventRefs: item.currentEventRefs })).join("\n") || `_${fallback}_`;
}
function reviewNarrativeOpenEndLines(report, fallback) {
  return (report.openEnds ?? []).map((item) => reviewNarrativeItemLine(`**${REVIEW_OPEN_END_STATUS_LABELS[item.status] ?? "待确认"}**：${item.text}`, item)).join("\n") || `_${fallback}_`;
}
function weeklyHeader(source, report) {
  const stats = source.stats;
  const snapshot = JSON.stringify({ ...report, dailyTrend: (source.entries ?? []).map((entry) => ({ date: entry.date, mood: entry.mood, energy: entry.energy, stress: entry.stress })) }).replace(/-->/g, "--\\u003e");
  return [
    "---", "mind-trace-report: true", "mind-trace-report-version: 7", "report-type: weekly",
    `period-start: ${source.period.start}`, `period-end: ${source.period.end}`, `period-status: ${weeklyPeriodStatus(source.period)}`,
    `generated-at: ${new Date().toISOString()}`, ...llmFrontmatterLines(report.generation), `source-days: ${stats.days}`, `source-sessions: ${stats.sessions}`,
    `event-count: ${source.events?.records.length ?? 0}`, `event-covered-sessions: ${source.eventCoveredSessions ?? 0}`, `event-source-sessions: ${source.eventSourceSessions ?? stats.sessions}`,
    `weekly-preferences: ${yamlString(JSON.stringify(report.preferencesSnapshot))}`, "---", "",
    `<!-- mind-trace-weekly-narrative: ${snapshot} -->`, "",
    `# ${report.headline}`, "", `${source.period.start} 至 ${source.period.end} · 心迹周记`, "",
    "## 一周概览", "", report.summary, "",
  ];
}
function weeklyNumbers(source) {
  const stats = source.stats;
  const previous = source.previousStats;
  return [
    "## 本周数字", "", "| 维度 | 本周 | 较前一周 |", "| --- | ---: | ---: |",
    `| 记录日 | ${stats.days} 天 | ${stats.days - previous.days >= 0 ? "+" : ""}${stats.days - previous.days} 天 |`,
    `| 心情 | ${scoreCell(stats.mood)} | ${scoreDelta(stats, previous, "mood")} |`,
    `| 精力 | ${scoreCell(stats.energy)} | ${scoreDelta(stats, previous, "energy")} |`,
    `| 压力 | ${scoreCell(stats.stress)} | ${scoreDelta(stats, previous, "stress")} |`, "",
  ];
}
function weeklyClosing(report) {
  const guidance = report.experimentLoop.guidance ?? null;
  const standaloneGuidance = guidance?.source === "attribution" ? null : guidance;
  const guidanceLines = standaloneGuidance === null ? [] : standaloneGuidance.mode === "suggestions" ? [standaloneGuidance.why, "", ...standaloneGuidance.items.map((item) => `- ${item}`)] : [standaloneGuidance.why, "", `**${standaloneGuidance.action}**`, standaloneGuidance.signal ? `- 观察：${standaloneGuidance.signal}` : "", standaloneGuidance.checkIn ? `- 回看：${standaloneGuidance.checkIn}` : ""].filter(Boolean);
  const previousLines = report.experimentLoop.previous === null ? [] : ["### 上次带走的尝试", "", report.experimentLoop.previous.observation, ""];
  return previousLines.length === 0 && standaloneGuidance === null ? [] : ["## 带到下周", "", ...previousLines, ...(standaloneGuidance === null ? [] : [`### ${standaloneGuidance.title}`, ""]), ...guidanceLines, ""];
}
function weeklySources(source, report) {
  const dailyRows = (source.entries ?? []).map((entry) => `| ${entry.date.slice(5).replace("-", "/")} | ${scoreCell(entry.mood)} | ${scoreCell(entry.energy)} | ${scoreCell(entry.stress)} |`).join("\n");
  return [
    "### 每日状态", "", "| 日期 | 心情 | 精力 | 压力 |", "| --- | ---: | ---: | ---: |", dailyRows || "| — | — | — | — |", "",
    "## 本周事件图谱", "", ...weeklyEventSnapshotLines(source), "", `数据覆盖：${report.coverage.sourceDays} 天日记；${Number.isFinite(report.coverage.availableEventCount) && report.coverage.availableEventCount > 0 ? `正文与侧记引用 ${report.coverage.narrativeEventCount} / ${report.coverage.availableEventCount} 条结构化事件；` : ""}周末落点固定为 ${report.coverage.lastRecordDate}。`, "", "</details>", ""
  ];
}
function weeklyReportMarkdown(source, report) {
  if (report.contentDesign === 2) return weeklyLivingMarkdown(source, report);
  const evidenceComment = (item) => Array.isArray(item?.evidenceIds) && item.evidenceIds.length > 0 ? ` <!-- mind-trace-evidence-ids: ${item.evidenceIds.join(",")} -->` : "";
  const chapterLines = report.chapters.flatMap((chapter, index) => {
    const callbackLabels = { continuation: "延续", return: "再次出现", outcome: "有了结果" };
    const confidenceLabels = { low: "低", medium: "中", high: "较高" };
    const events = chapter.eventSequence.map((item) => `- **${item.date}** ${item.text}${item.quote ? `（“${inlineMarkdown(item.quote)}”）` : ""}${evidenceComment(item)}`);
    const trajectory = [["接着此前", chapter.trajectory.previous], ["本周展开", chapter.trajectory.during], ["当前落点", chapter.trajectory.current]].filter(([, item]) => item != null).map(([label, item]) => `- **${label}**：${item.text}${evidenceComment(item)}`);
    const change = chapter.meaningfulChange === null || chapter.meaningfulChange === void 0 ? [] : ["", "### 这一周发生的变化", "", `${chapter.meaningfulChange.text}${evidenceComment(chapter.meaningfulChange)}`];
    const attribution = chapter.attribution === null || chapter.attribution === void 0 ? [] : [
      "", "### 这个变化可能与什么有关？", "", `**当前判断**：${chapter.attribution.judgment}${evidenceComment(chapter.attribution)}`, "",
      "**支持依据**", ...chapter.attribution.evidence.map((item) => `- ${item.text}${evidenceComment(item)}`),
      ...(chapter.attribution.counterEvidence.length > 0 ? ["", "**反向证据**", ...chapter.attribution.counterEvidence.map((item) => `- ${item.text}${evidenceComment(item)}`)] : []),
      ...(chapter.attribution.alternatives.length > 0 ? ["", "**其他可能解释**", ...chapter.attribution.alternatives.map((item) => `- ${item.text}${evidenceComment(item)}`)] : []),
      "", `**判断强度**：${confidenceLabels[chapter.attribution.confidence] ?? "低"}`,
      ...(chapter.attribution.limitation ? ["", `> ${chapter.attribution.limitation}`] : []),
      ...(chapter.attribution.validation ? ["", "#### 下周怎么验证", "", `**${chapter.attribution.validation.title}**`, chapter.attribution.validation.action, `- 观察：${chapter.attribution.validation.signal}`, `- 回看：${chapter.attribution.validation.checkIn}`] : [])
    ];
    const callback = chapter.callback === null ? [] : ["", `> **Callback · ${callbackLabels[chapter.callback.type] ?? "回响"}** ${chapter.callback.text}${evidenceComment(chapter.callback)}`];
    return [`## ${index === 0 ? "本周主线" : "本周支线"} · ${chapter.title}`, "", chapter.synopsis, "", "### 这一章怎样展开", "", ...events, "", "### 时间变化轨", "", ...trajectory, ...change, ...attribution, ...callback, ""];
  });
  const handoff = (title, items = []) => items.length ? [`### ${title}`, "", ...items.map((item) => `- ${item.text}${evidenceComment(item)}`), ""] : [];
  const appendix = [
    "<details>", "<summary>展开本周侧记、状态日历与事件证据</summary>", "", "### 本周侧记", "",
    ...(report.sideNotes.length > 0 ? report.sideNotes.map((item) => `- **${item.date}** ${item.text}${item.quote ? `（“${inlineMarkdown(item.quote)}”）` : ""}${evidenceComment(item)}`) : ["_没有需要单独保留的片段。_"]), "",
    ...weeklySources(source, report)
  ];
  return [
    ...weeklyHeader(source, report),
    ...weeklyNumbers(source),
    ...chapterLines,
    "## 时间交接", "", ...[["resolved", "有了结果"], ["continuing", "仍在发生"], ["carryForward", "带到下周"], ["closed", "已经放下／告一段落"], ["fading", "渐出视野"], ["unconfirmed", "尚无后续记录"]].flatMap(([key, title]) => handoff(title, report.timeHandoff[key])),
    ...weeklyClosing(report),
    ...appendix,
    source.truncated ? "> [!info] 本周日记较长，AI 整理使用了截取后的事实摘录。" : "", ""
  ].join("\n");
}
function weeklyLivingMarkdown(source, report) {
  const link = dateLinks(source);
  const dates = (item, skip = "") => evidenceDays(item).filter(date => date !== skip).map(date => link(date, item)).join("、");
  const refs = item => item.evidenceIds?.length ? ` <!-- mind-trace-evidence-ids: ${item.evidenceIds.join(",").replace(/-->/g, "--&gt;")} -->` : "";
  const itemLine = item => {
    const other = dates(item, item.date);
    return `- ${item.date ? `**${link(item.date, item)}** ` : ""}${item.text}${item.quote ? `（“${inlineMarkdown(item.quote)}”）` : ""}${other ? `  _${other}_` : ""}${refs(item)}`;
  };
  const lines = weeklyHeader(source, report);
  for (const chapter of readingChapters(report)) {
    lines.push(`## 这一周的生活 · ${chapter.title}`, "", chapter.synopsis, "", ...chapter.eventSequence.map(itemLine), "");
    if (chapter.context) lines.push(`此前的背景 · ${chapter.context.text}  ${dates(chapter.context)}`, "");
    if (chapter.topicInsight) {
      const insight = chapter.topicInsight;
      lines.push("### 一点观察", "", `${insight.observation}${refs(insight)}`, "",
        ...(insight.question ? [insight.question, ""] : []), dates(insight), "");
    }
    if (chapter.callback) {
      const callback = chapter.callback;
      lines.push(`### ${callbackTitle(callback)}`, "", `${callback.text}${refs(callback)}`, "", dates(callback), "");
    }
  }
  if (report.sideNotes.length) lines.push("## 本周侧记", "", ...report.sideNotes.map(itemLine), "");
  if (report.timeHandoff.carryForward.length) lines.push("## 带到下周", "", ...report.timeHandoff.carryForward.map(itemLine), "");
  const closing = weeklyClosing(report);
  if (closing.length) lines.push("## 自选收束与尝试回看", "", ...closing.slice(2));
  const groups = handoffGroups(report.timeHandoff);
  lines.push("<details>", "<summary>本周统计、交接与来源</summary>", "", ...weeklyNumbers(source));
  if (groups.length) lines.push("## 时间交接", "");
  for (const { label, items } of groups) lines.push(`### ${label}`, "", ...items.map(itemLine), "");
  lines.push(...weeklySources(source, report));
  return lines.join("\n");
}

function monthlyReadingLines(source, report, arcLines) {
  const link = dateLinks(source);
  const sections = {
    arc: () => arcLines,
    moments: () => reviewNarrativeMomentLines(report, ""),
    noticings: () => monthlyNoticingsMarkdown(report.noticings).split("\n").slice(2).join("\n"),
    openEnds: () => reviewNarrativeOpenEndLines(report, "")
  };
  return monthSections.flatMap(({ key, title }) => {
    if (!report[key]?.length) return [];
    const lines = sections[key]().split("\n").map(line => {
      if (line.startsWith("依据：")) return line.replace(/\[\[(\d{4}-\d{2}-\d{2})\]\]/g, (_, date) => link(date));
      if (!line.startsWith("- ")) return line;
      return line.replace(/_（[\d、-]+）_(?=\s*(?:<!-- mind-trace-event-refs: .*?-->)?$)/, suffix => suffix.replace(/\d{4}-\d{2}-\d{2}/g, date => link(date)));
    });
    return [`## ${title}`, "", ...lines, ""];
  });
}
function monthlyNarrativeMarkdown(source, report) {
  const stats = source.stats;
  const previous = source.previousStats;
  const comparisonLabel = source.period.status === "partial" ? "较上月同期" : "较上月";
  const arcLines = (report.arc ?? []).map((item) => reviewNarrativeItemLine(`**${item.label}**：${monthArcMarkdown(item)}`, item)).join("\n") || "_没有足够记录重建这个月的展开过程。_";
  const rhythmLines = monthlyRhythmLines(source, { rhythm: [] });
  return [
    "---",
    "mind-trace-report: true",
    "mind-trace-report-version: 6",
    "report-type: monthly",
    ...(report.contentDesign === 2 ? ["content-design: 2"] : []),
    `period-start: ${source.period.start}`,
    `period-end: ${source.period.end}`,
    `period-status: ${source.period.status === "partial" ? "partial" : "complete"}`,
    `comparison-start: ${source.comparisonPeriod.start}`,
    `comparison-end: ${source.comparisonPeriod.end}`,
    `generated-at: ${new Date().toISOString()}`,
    ...llmFrontmatterLines(report.generation),
    `source-days: ${stats.days}`,
    `source-sessions: ${stats.sessions}`,
    `source-active-weeks: ${stats.activeWeeks}`,
    `event-count: ${source.events?.records.length ?? 0}`,
    `event-covered-sessions: ${source.eventCoveredSessions ?? 0}`,
    `event-source-sessions: ${source.eventSourceSessions ?? stats.sessions}`,
    "---",
    "",
    `# ${source.period.start} 至 ${source.period.end} · 心迹月记${source.period.status === "partial" ? "（截至今天）" : ""}`,
    "",
    "## 本月概览",
    "",
    report.summary,
    "",
    ...(report.contentDesign === 2 ? [
      ...monthlyReadingLines(source, report, arcLines),
      "<details>", "<summary>本月统计、节奏与来源</summary>", ""
    ] : [
      "## 这个月是怎样展开的",
      "",
      arcLines,
      "",
      "## 值得记住的几个片段",
      "",
      reviewNarrativeMomentLines(report, "这个月没有足够的片段记录。"),
      "",
      "## 持续存在于生活里的东西",
      "",
      reviewNarrativeContinuityLines(report, "这个月没有足够的持续出现记录。"),
      "",
      "## 这个月发生的转向",
      "",
      reviewNarrativeContrastLines(report.shifts, "这个月没有足够证据标记跨周转向。"),
      "",
      "## 有了后续",
      "",
      reviewNarrativeCallbackLines(report, "没有记录到过去事情在本月的明确后续。"),
      "",
      "## 还留到现在的事情",
      "",
      reviewNarrativeOpenEndLines(report, "没有记录到仍留到现在的事情。"),
      "",
      monthlyNoticingsMarkdown(report.noticings),
    ]),
    "## 本月数字",
    "",
    `| 维度 | 本月 | ${comparisonLabel} |`,
    "| --- | ---: | ---: |",
    `| 记录日 | ${stats.days} 天 | ${stats.days - previous.days >= 0 ? "+" : ""}${stats.days - previous.days} 天 |`,
    `| 已生成周报 | ${stats.activeWeeks} 份 | ${stats.activeWeeks - previous.activeWeeks >= 0 ? "+" : ""}${stats.activeWeeks - previous.activeWeeks} 份 |`,
    `| 心情 | ${scoreCell(stats.mood)} | ${scoreDelta(stats, previous, "mood")} |`,
    `| 精力 | ${scoreCell(stats.energy)} | ${scoreDelta(stats, previous, "energy")} |`,
    `| 压力 | ${scoreCell(stats.stress)} | ${scoreDelta(stats, previous, "stress")} |`,
    "",
    "## 月内节奏",
    "",
    ...rhythmLines,
    "",
    "## 本月事件图谱",
    "",
    ...weeklyEventSnapshotLines(source, { scope: "本月" }),
    "",
    source.truncated ? "\n> [!info] 本月日记较长，AI 整理使用了截取后的事实摘录。" : "",
    ""
  ].join("\n");
}

function reviewItemComment(item, kind) {
  const metadata = {
    id: typeof item?.id === "string" ? item.id : "",
    kind,
    evidenceIds: Array.isArray(item?.evidenceIds) ? item.evidenceIds : [],
    counterEvidenceIds: Array.isArray(item?.counterEvidenceIds) ? item.counterEvidenceIds : [],
    comparisonCandidateIds: Array.isArray(item?.comparisonCandidateIds) ? item.comparisonCandidateIds : []
  };
  return `<!-- mind-trace-review-item: ${JSON.stringify(metadata).replace(/-->/g, "--\\u003e")} -->`;
}

function reviewEvidenceMetricDirection(value) {
  if (value?.direction === "up") return "上升";
  if (value?.direction === "down") return "下降";
  if (value?.direction === "stable") return "接近";
  return "记录不足，暂不比较";
}

function reviewEvidenceComparisonLines(comparison) {
  if (!comparison || comparison.coverage.currentDays === 0 || comparison.coverage.previousDays === 0) {
    return ["_记录不足，暂不比较。_"];
  }
  const labels = { mood: "心情", energy: "精力", stress: "压力", days: "记录日", sessions: "记录篇数" };
  const lines = Object.keys(labels).map((key) => {
    const value = comparison.metrics[key];
    const current = value.current === null ? "—" : value.current.toFixed(1);
    const delta = value.delta === null ? "—" : `${value.delta >= 0 ? "+" : ""}${value.delta.toFixed(1)}`;
    return `- **${labels[key]}**：${reviewEvidenceMetricDirection(value)}（${current}，${delta}）`;
  });
  const candidates = comparison.candidates.filter((item) => item.kind === "topic" || item.kind === "thread" || item.kind === "entity").slice(0, 2);
  lines.push(...candidates.map((item) => `- **${item.label}**：${item.direction === "up" ? "上升" : item.direction === "down" ? "下降" : "接近"}（${item.delta >= 0 ? "+" : ""}${item.delta}）`));
  return lines;
}

function reviewEvidenceChangeLines(items, monthly) {
  const limit = monthly ? 5 : 3;
  if (!Array.isArray(items) || items.length === 0) return ["_本周期没有足够证据标记轻量变化。_"];
  return items.slice(0, limit).map((item) => `${reviewItemComment(item, "light-change")}\n- ${item.statement}${evidenceSuffix(item.evidenceDates ?? [])}`);
}

function reviewEvidenceObservationLines(items) {
  if (!Array.isArray(items) || items.length === 0) return ["_本周期没有足够证据形成新的观察。_"];
  return items.slice(0, 4).map((item) => `${reviewItemComment(item, "observation")}\n- ${item.statement}${evidenceSuffix(item.evidenceDates ?? [])}`);
}

function reviewEvidenceTopicPulseSection(topicPulse) {
  if (topicPulse === null || topicPulse === void 0) return "";
  const trendLabels = { new: "本期新出现", rising: "展开增多", steady: "持续出现", cooling: "展开减少", returning: "再次出现" };
  const metadata = JSON.stringify(topicPulse).replace(/-->/g, "--\\u003e");
  const keyPoints = Array.isArray(topicPulse.keyPoints) ? topicPulse.keyPoints.slice(0, 3).map((item) => `- ${inlineMarkdown(item.text)}`) : [];
  return [
    "## 话题脉搏",
    "",
    `<!-- mind-trace-topic-pulse: ${metadata} -->`,
    `### ${inlineMarkdown(topicPulse.title)}`,
    "",
    `${trendLabels[topicPulse.trend] ?? "持续出现"} · 本期 ${topicPulse.currentMentionDays} 天 · 上期 ${topicPulse.previousMentionDays} 天`,
    "",
    topicPulse.summary,
    "",
    ...(keyPoints.length > 0 ? ["#### 这次展开的关键点", "", ...keyPoints, ""] : []),
    "#### 可以轻量试试",
    "",
    `> ${topicPulse.suggestion.text}`,
    ""
  ].join("\n");
}

function reviewEvidenceSections(source, report, monthly) {
  const review = source.review ?? {};
  const comparison: PeriodComparison | null = review.comparison ?? source.reviewComparison ?? null;
  const changes = Array.isArray(report.lightChanges) ? report.lightChanges : [];
  const observations = Array.isArray(report.observations) ? report.observations : [];
  const highlights = Array.isArray(report.compareHighlights) ? report.compareHighlights : [];
  const compareTitle = monthly ? "## 与上月相比" : "## 与上周相比";
  const changeTitle = monthly ? "## 本月 Light Changes" : "## 本周的新变化";
  const observationTitle = monthly ? "## 本月值得留意的观察" : "## 值得留意的观察";
  const compareLines = reviewEvidenceComparisonLines(comparison);
  const highlightLines = highlights.slice(0, 2).map((item) => `${reviewItemComment(item, "compare-highlight")}\n- ${typeof item === "string" ? item : item.text}`);
  return [
    reviewEvidenceTopicPulseSection(report.topicPulse),
    ...(report.topicPulse ? [""] : []),
    compareTitle,
    "",
    ...compareLines,
    ...(highlightLines.length > 0 ? ["", ...highlightLines] : []),
    "",
    changeTitle,
    "",
    ...reviewEvidenceChangeLines(changes, monthly),
    "",
    observationTitle,
    "",
    ...reviewEvidenceObservationLines(observations),
    ""
  ].join("\n");
}

function monthlyReportMarkdown(source, report) {
  if (report.contentDesign === 2) {
    const original = source.events?.records ?? [];
    const ordered = [...original].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.eventIndex - b.eventIndex);
    const refs = new Map(original.map((record, index) => [`E${String(index + 1).padStart(3, "0")}`, `E${String(ordered.indexOf(record) + 1).padStart(3, "0")}`]));
    const reindex = items => (items ?? []).map(item => ({ ...item, eventRefs: (item.eventRefs ?? []).map(ref => refs.get(ref) ?? ref) }));
    report = { ...report, arc: reindex(report.arc), moments: reindex(report.moments), openEnds: reindex(report.openEnds) };
    source = { ...source, events: { ...source.events, records: ordered } };
  }
  let content = monthlyNarrativeMarkdown(source, report);
  if (report.contentDesign === 2) return content + "\n</details>\n";
  const review = reviewEvidenceSections(source, report, true);
  content = content.replace("## 值得记住的几个片段", `${review}\n## 值得记住的几个片段`);
  return content;
}

function reportSummaryFromMarkdown(content, heading = "一周概览") {
  return new RegExp(`^## ${heading}\\s*\\n+([\\s\\S]*?)(?=\\n## |$)`, "m").exec(content)?.[1]?.trim() ?? (heading === "本月概览" ? "打开月记，回看这个月的变化。" : "打开周记，回看这一周的变化。");
}
var WeeklyReportRepository = class {
  declare app: any;
  declare assertOperational: () => void;
  constructor(app, assertOperational = () => {}) {
    this.app = app;
    this.assertOperational = assertOperational;
  }
  async collect(period, includeComparison = true) {
    const indexedEntries = collectMetrics(this.app).entries;
    const allEntries = [...indexedEntries];
    const indexedPaths = new Set(indexedEntries.map((entry) => entry.filePath));
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (indexedPaths.has(file.path)) {
        continue;
      }
      const cachedFrontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (cachedFrontmatter !== void 0) {
        if (cachedFrontmatter?.["mind-trace"] === true) {
          const metrics = metricsFromFrontmatter(cachedFrontmatter, file.path);
          if (metrics !== null) allEntries.push(metrics);
        }
        continue;
      }
      try {
        const content = await this.app.vault.cachedRead(file);
        const info = (0, obsidian.getFrontMatterInfo)(content);
        if (!info.exists) {
          continue;
        }
        const parsed = (0, obsidian.parseYaml)(info.frontmatter);
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed) || parsed["mind-trace"] !== true) {
          continue;
        }
        const metrics = metricsFromFrontmatter(parsed, file.path);
        if (metrics !== null) {
          allEntries.push(metrics);
        }
      } catch {
      }
    }
    allEntries.sort((left, right) => left.date.localeCompare(right.date));
    const entries = periodEntries(allEntries, period);
    const comparison = comparisonPeriod(period);
    const previousStats: any = metricSnapshot(periodEntries(allEntries, comparison));
    const excerpts = [];
    const answerTextsByDate = new Map<string, string[]>();
    const sourceFiles = [];
    const successfulDays = /* @__PURE__ */ new Set();
    let sessions = 0;
    const eventRecords = [];
    const eventMissingSessions = [];
    const eventCalibrationSessions = [];
    const eventReadySessions = [];
    const eventReviewedSessions = [];
    const eventInvalidSessions = [];
    let eventSourceSessions = 0;
    let eventCoveredSessions = 0;
    for (const entry of entries) {
      try {
        const file = this.app.vault.getAbstractFileByPath(entry.filePath);
        if (!(file instanceof obsidian.TFile)) {
          continue;
        }
        let frontmatter = {};
        const cachedFrontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
        if (cachedFrontmatter !== null && typeof cachedFrontmatter === "object" && !Array.isArray(cachedFrontmatter)) {
          frontmatter = cachedFrontmatter;
        } else {
          const content = await this.app.vault.cachedRead(file);
          try {
            const info = (0, obsidian.getFrontMatterInfo)(content);
            const parsed = info.exists ? (0, obsidian.parseYaml)(info.frontmatter) : {};
            frontmatter = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
          } catch {
          }
        }
        const journal = await readParsedJournal(this.app, file, frontmatter);
        sourceFiles.push(file);
        for (const [sessionIndex, session] of journal.sessions.entries()) {
          eventSourceSessions += 1;
          answerTextsByDate.set(journal.date, session.transcriptError ? [] : (session.transcriptAnswers ?? []).map(a => a.answer));
          if (session.eventState === "ready") {
            eventCoveredSessions += 1;
            eventRecords.push(...session.events.map((event, eventIndex) => ({
              id: event.id || `${file.path}#${sessionIndex}:${eventIndex}`,
              filePath: file.path,
              sessionIndex,
              eventIndex,
              date: journal.date,
              time: session.time,
              type: event.type,
              status: event.status,
              title: event.title,
              summary: event.summary,
              traces: event.traces,
              arguments: event.arguments,
              relations: event.relations,
              elements: event.elements
            })));
            const sourceSession = {
              filePath: file.path,
              fileMtime: file.stat.mtime,
              date: journal.date,
              time: session.time,
              sessionIndex,
              diary: session.diary,
              facets: session.facets,
              events: session.events,
              eventState: "ready",
              eventSchema: session.eventSchema,
              eventReviewed: session.eventReviewed
            };
            eventReadySessions.push(sourceSession);
            if (session.eventReviewed) {
              eventReviewedSessions.push(sourceSession);
            }
          } else if (session.eventState === "missing") {
            const sourceSession = {
              filePath: file.path,
              fileMtime: file.stat.mtime,
              date: journal.date,
              time: session.time,
              sessionIndex,
              diary: session.diary,
              facets: session.facets,
              events: [],
              eventState: "missing",
              eventSchema: 0,
              eventReviewed: false
            };
            eventMissingSessions.push(sourceSession);
            eventCalibrationSessions.push(sourceSession);
          } else {
            eventInvalidSessions.push({
              filePath: file.path,
              fileMtime: file.stat.mtime,
              date: journal.date,
              time: session.time,
              sessionIndex,
              diary: session.diary,
              facets: session.facets,
              events: [],
              eventState: "invalid",
              eventSchema: session.eventSchema,
              eventReviewed: false,
              error: session.eventError ?? "格式无法识别"
            });
          }
          const rawBlock = [
            `【${journal.date} ${session.time}】`,
            recordedScores(session.ratings),
            `日记：${session.diary}`,
            session.events.length > 0 ? `事件：${session.events.map((event) => `${EVENT_TYPE_LABELS[event.type]}｜${EVENT_STATUS_LABELS[event.status]}｜${event.title}（${event.arguments.map((argument) => `${argument.label}：${argument.entity.name}`).join("、")}；${event.traces.map((trace) => `${EVENT_TRACE_KIND_LABELS[trace.kind]}：${trace.text}`).join("、")}）`).join("；")}` : "",
            session.facets.length > 0 ? `记录切片：${session.facets.map((item) => `${item.category}：${item.summary}`).join("；")}` : ""
          ].filter((line) => line.length > 0).join("\n");
          // Preserve the entire record, including outcomes and reflections at its end.
          excerpts.push(rawBlock);
          sessions += 1;
          successfulDays.add(journal.date);
        }
      } catch {
      }
    }
    const stats: any = metricSnapshot(entries.filter((entry) => successfulDays.has(entry.date)));
    stats.days = successfulDays.size;
    stats.sessions = sessions;
    const weekStats = activeWeekStats(entries.filter((entry) => successfulDays.has(entry.date)), period);
    stats.activeWeeks = period.type === "monthly" ? generatedWeeklyReportCount(this.app, period) : weekStats.length;
    previousStats.activeWeeks = period.type === "monthly" ? generatedWeeklyReportCount(this.app, comparison) : activeWeekStats(periodEntries(allEntries, comparison), comparison).length;
    const excerptText = excerpts.join("\n\n");
    const result = {
      period,
      comparisonPeriod: comparison,
      entries,
      sourceFiles,
      currentSourceFiles: [...sourceFiles],
      recordedDates: [...successfulDays],
      excerpts: excerptText,
      answerTextsByDate,
      stats,
      previousStats,
      weekStats,
      truncated: false,
      events: aggregateEventRecords(eventRecords),
      eventSourceSessions,
      eventCoveredSessions,
      eventMissingSessions,
      eventCalibrationSessions,
      eventReadySessions,
      eventReviewedSessions,
      eventInvalidSessions,
      comparisonEntries: entries.slice(0, 0),
      comparisonEvents: aggregateEventRecords([])
    };
    if (includeComparison) {
      const comparisonSource = await this.collect(comparison, false);
      result.comparisonEntries = comparisonSource.entries;
      result.comparisonEvents = comparisonSource.events;
      result.sourceFiles = [...new Map([...result.sourceFiles, ...comparisonSource.sourceFiles].map((file) => [file.path, file])).values()];
    } else {
      result.comparisonEntries = [];
      result.comparisonEvents = aggregateEventRecords([]);
    }
    return result;
  }
  find(settings, period) {
    const targetStatus = weeklyPeriodStatus(period);
    const exact = this.app.vault.getAbstractFileByPath(weeklyReportPath(settings, period));
    if (exact instanceof obsidian.TFile) {
      const frontmatter = this.app.metadataCache.getFileCache(exact)?.frontmatter;
      if (frontmatter?.["mind-trace-report"] === true && frontmatter?.["report-type"] === "weekly" && frontmatter["period-start"] === period.start && frontmatter["period-end"] <= period.end && weeklyReportFrontmatterStatus(frontmatter) === targetStatus) {
        return exact;
      }
    }
    const targetWeek = periodWeekStart(period.start) ?? period.start;
    const folder = weeklyReportFolder(settings);
    const candidates = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!file.path.startsWith(`${folder}/`)) {
        continue;
      }
      const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (frontmatter?.["mind-trace-report"] !== true || frontmatter?.["report-type"] !== "weekly") {
        continue;
      }
      const start = typeof frontmatter["period-start"] === "string" ? frontmatter["period-start"] : "";
      const end = typeof frontmatter["period-end"] === "string" ? frontmatter["period-end"] : "";
      if (periodWeekStart(start) !== targetWeek || start !== period.start || !end || end > period.end) {
        continue;
      }
      const status = weeklyReportFrontmatterStatus(frontmatter);
      if (status !== targetStatus) {
        continue;
      }
      candidates.push({ file, end });
    }
    candidates.sort((left, right) => right.end.localeCompare(left.end) || right.file.path.localeCompare(left.file.path));
    return candidates[0]?.file ?? null;
  }
  isStale(file, source) {
    return source.sourceFiles.some((candidate) => candidate.stat.mtime > file.stat.mtime);
  }
  resolveWriteTarget(settings, period) {
    const path = weeklyReportPath(settings, period);
    let file = this.find(settings, period);
    let completingPreview = false;
    if (file === null && weeklyPeriodStatus(period) === "complete") {
      const exact = this.app.vault.getAbstractFileByPath(path) ?? this.find(settings, { ...period, status: "partial" });
      const frontmatter = exact instanceof obsidian.TFile ? this.app.metadataCache.getFileCache(exact)?.frontmatter : null;
      if (exact instanceof obsidian.TFile && frontmatter?.["mind-trace-report"] === true && frontmatter?.["report-type"] === "weekly" && frontmatter?.["period-start"] === period.start && frontmatter?.["period-end"] <= period.end && weeklyReportFrontmatterStatus(frontmatter) === "partial") {
        file = exact;
        completingPreview = true;
      }
    }
    return { file, completingPreview };
  }
  captureWriteVersion(settings, period) {
    const { file } = this.resolveWriteTarget(settings, period);
    return file instanceof obsidian.TFile ? { path: file.path, mtime: file.stat.mtime } : null;
  }
  async replaceExisting(file, content, expectedVersion, label, guard = () => {}) {
    guard();
    if (expectedVersion === null || file.path !== expectedVersion.path || file.stat.mtime !== expectedVersion.mtime) {
      throw new Error(`${label}在生成期间发生了修改，未覆盖新内容`);
    }
    this.assertOperational();
    const original = await prepareFileVersion(this.app, file, expectedVersion.mtime, this.assertOperational);
    await this.app.vault.process(file, (currentContent) => {
      guard();
      if (expectedVersion.requireUnchangedPreview && !unchangedPreview(currentContent)) throw new Error("预览已修改，已保留原文");
      if (currentContent !== original) throw new Error(`${label}内容已改变，未覆盖`);
      this.assertOperational();
      const current = this.app.vault.getAbstractFileByPath(file.path);
      if (!(current instanceof obsidian.TFile) || current.stat.mtime !== expectedVersion.mtime) {
        throw new Error(`${label}在保存前发生了修改，未覆盖新内容`);
      }
      return content;
    });
  }
  async save(settings, source, report, overwrite = false, expectedVersion = null) {
    const path = weeklyReportPath(settings, source.period);
    let { file: existing } = this.resolveWriteTarget(settings, source.period);
    if (report.schemaVersion !== 7) {
      throw new Error("周记只支持 v7 数据，请重新生成");
    }
    const content = regeneratedMarkdown(weeklyReportMarkdown(source, report), existing instanceof obsidian.TFile ? personalReportNotes(await this.app.vault.read(existing)) : "", crypto.randomUUID());
    if (existing instanceof obsidian.TFile) {
      if (!overwrite) {
        return existing;
      }
      if (expectedVersion === null || existing.path !== expectedVersion.path || existing.stat.mtime !== expectedVersion.mtime) {
        throw new Error("周记在生成期间发生了修改，未覆盖新内容");
      }
      if (existing.path !== path && this.app.vault.getAbstractFileByPath(path) === null && typeof this.app.vault.rename === "function") {
        try {
          this.assertOperational();
          await this.app.vault.rename(existing, path);
          existing = this.app.vault.getAbstractFileByPath(path) ?? existing;
        } catch {
        }
      }
      await this.replaceExisting(existing, content, { ...expectedVersion, path: existing.path }, "周记");
      return existing;
    }
    if (expectedVersion !== null) throw new Error("原周记已移动或删除，请重新检查");
    await this.ensureFolder(weeklyReportFolder(settings));
    this.assertOperational();
    return await this.app.vault.create(path, content);
  }
  async ensureFolder(folder) {
    const parts = folder.split("/");
    let current = "";
    for (const part of parts) {
      current = current.length > 0 ? `${current}/${part}` : part;
      const existing = this.app.vault.getAbstractFileByPath(current);
      if (existing === null) {
        this.assertOperational();
        await this.app.vault.createFolder(current);
      } else if (!(existing instanceof obsidian.TFolder)) {
        throw new Error(`无法创建报告目录：${current} 已经是文件`);
      }
    }
  }
};
var MonthlyReportRepository = class extends WeeklyReportRepository {
  find(settings, period) {
    const file = this.app.vault.getAbstractFileByPath(monthlyReportPath(settings, period));
    return file instanceof obsidian.TFile ? file : null;
  }
  resolveWriteTarget(settings, period) {
    return { file: this.find(settings, period), completingPreview: false };
  }
  async save(settings, source, report, overwrite = false, expectedVersion = null) {
    const path = monthlyReportPath(settings, source.period);
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (report.schemaVersion !== 6) throw new Error("不支持的月记格式，请重新生成");
    const content = regeneratedMarkdown(monthlyReportMarkdown(source, report), existing instanceof obsidian.TFile ? personalReportNotes(await this.app.vault.read(existing)) : "", crypto.randomUUID());
    if (existing instanceof obsidian.TFile) {
      if (!overwrite) {
        return existing;
      }
      await this.replaceExisting(existing, content, expectedVersion, "月记");
      return existing;
    }
    if (expectedVersion !== null) throw new Error("原月记已移动或删除，请重新检查");
    await this.ensureFolder(monthlyReportFolder(settings));
    this.assertOperational();
    return await this.app.vault.create(path, content);
  }
};
function observationStatusLabel(status) {
  return status === "confirmed" ? "确认" : status === "partial" ? "部分符合" : status === "rejected" ? "否认" : status === "uncertain" ? "不确定" : "待校准";
}
function observationStatusValue(label) {
  return label === "确认" ? "confirmed" : label === "部分符合" ? "partial" : label === "否认" ? "rejected" : label === "不确定" ? "uncertain" : "pending";
}
function observationFrontmatter(snapshot) {
  const sources = Array.isArray(snapshot.sources) ? snapshot.sources : [];
  const starts = sources.map((source) => source.periodStart).filter(Boolean).sort();
  const ends = sources.map((source) => source.periodEnd).filter(Boolean).sort();
  return [
    "---",
    "mind-trace-observation: true",
    "mind-trace-observation-version: 3",
    `observation-id: ${yamlString(snapshot.id)}`,
    `generated-at: ${snapshot.generatedAt}`,
    ...llmFrontmatterLines(snapshot.generation),
    `period-start: ${starts[0] ?? ""}`,
    `period-end: ${ends[ends.length - 1] ?? ""}`,
    `stage: ${snapshot.maturity?.stage ?? "initial"}`,
    `source-report-count: ${sources.length}`,
    "---"
  ].join("\n");
}
function observationEvidenceMarkdown(item) {
  const time = item.time ? ` ${item.time}` : "";
  const quote = item.quote ? `；“${inlineMarkdown(item.quote)}”` : "";
  return `${item.date}${time}｜${inlineMarkdown(item.title || "未命名事件")}：${inlineMarkdown(item.summary || "无摘要")}${quote}`;
}
function observationSubsection(block, heading) {
  const marker = `#### ${heading}`;
  const start = block.indexOf(marker);
  if (start === -1) return "";
  const contentStart = start + marker.length;
  const next = block.indexOf("\n#### ", contentStart);
  return block.slice(contentStart, next === -1 ? block.length : next).trim();
}
function observationMarkdown(snapshot) {
  const analysis = snapshot.analysis;
  if (!analysis?.mirror || !snapshot.inquiry) throw new Error("照见记录缺少问题或分析内容，请重新生成");
  const lines = [observationFrontmatter(snapshot), "", "# 照见", "", inquiryMarkdown(snapshot.inquiry), "## 概览", "", analysis.summary, ""];
  for (const dimension of OBSERVATION_DIMENSIONS) {
    const claims = analysis.claims.filter((claim) => claim.dimension === dimension);
    if (claims.length === 0) continue;
    lines.push(`## ${dimension}`, "");
    for (const claim of claims) {
      const metrics = observationClaimMetrics(claim, snapshot.evidence ?? [], snapshot.sources ?? []);
      const metadata = { id: claim.key, dimension: claim.dimension, layer: claim.layer, support: claim.supportEvidenceRefs, counter: claim.counterEvidenceRefs };
      const feedback = snapshot.feedback?.[claim.key] ?? { status: "pending", correction: "" };
      lines.push(`### ${claim.statement}`, `<!-- mind-trace-observation-claim: ${JSON.stringify(metadata)} -->`, "");
      lines.push(`**此前：**${claim.before || "暂无明确对照"}`, `**现在：**${claim.now || "暂无明确对照"}`, `**线索阶段：**${metrics.signal}`, `**依据充分度：**${metrics.sufficiency}`, `**依据统计：**支持 ${metrics.support.length} · 反例 ${metrics.counter.length} · 独立周期 ${metrics.independentPeriods} · 跨度 ${metrics.spanDays} 天`, "");
      lines.push("#### 支持记录", "", ...(metrics.support.length > 0 ? metrics.support.map((item) => `- [${item.id}] ${observationEvidenceMarkdown(item)}`) : ["_暂无可用支持记录。_"]), "");
      lines.push("#### 反例", "", ...(metrics.counter.length > 0 ? metrics.counter.map((item) => `- [${item.id}] ${observationEvidenceMarkdown(item)}`) : ["_暂未找到反例，不等于不存在反例。_"]), "");
      lines.push("#### 另一种解释", "", claim.alternative || "这条事实性观察暂不需要替代解释。", "", "#### 仍缺少的信息", "", claim.missingInformation || "暂无。", "", "#### 可以问自己", "", claim.verificationQuestion || "这条记录与你的实际体验一致吗？", "", "#### 我的校准", "", `- 状态：${observationStatusLabel(feedback.status)}`, `- 修正：${String(feedback.correction ?? "").replace(/\n/g, " ")}`, "", `<!-- mind-trace-observation-claim-end: ${claim.key} -->`, "");
    }
  }
  lines.push(mirrorMarkdown(analysis.mirror));
  lines.push("## 接下来值得观察", "", analysis.nextObservation, "", "## 证据索引", "");
  for (const item of snapshot.evidence ?? []) {
    lines.push(`<!-- mind-trace-observation-evidence: ${JSON.stringify(item)} -->`, `- [${item.id}] ${observationEvidenceMarkdown(item)}`);
  }
  lines.push("", "## 来源报告", "");
  for (const source of snapshot.journalSources ?? []) {
    lines.push(`<!-- mind-trace-observation-journal: ${JSON.stringify(source)} -->`);
  }
  for (const source of snapshot.sources ?? []) {
    lines.push(`<!-- mind-trace-observation-source: ${JSON.stringify(source)} -->`, `- [[${source.filePath}|${source.type === "monthly" ? "月记" : "周记"} ${source.periodStart} — ${source.periodEnd}]]`);
  }
  return `${lines.join("\n").trim()}\n`;
}
function parseObservationMarkdown(content, filePath = "") {
  const frontmatter = parseFrontmatter(content, "照见");
  if (frontmatter["mind-trace-observation"] !== true) throw new Error("不是心迹照见文件");

  if (Number(frontmatter["mind-trace-observation-version"]) !== 3) throw new Error("这不是当前照见格式，请生成一份新的照见记录");
  const summary = weeklyReportSection(content, "概览");
  const nextObservation = weeklyReportSection(content, "接下来值得观察");
  const evidence = [];
  const sources = [];
  for (const match of content.matchAll(/<!-- mind-trace-observation-evidence: (\{[^\n]+\}) -->/g)) {
    try { evidence.push(JSON.parse(match[1])); } catch { throw new Error("证据索引格式损坏"); }
  }
  for (const match of content.matchAll(/<!-- mind-trace-observation-source: (\{[^\n]+\}) -->/g)) {
    try { sources.push(JSON.parse(match[1])); } catch { throw new Error("来源报告索引格式损坏"); }
  }
  const claims = [];
  const feedback = {};
  const claimPattern = /### ([^\n]+)\n<!-- mind-trace-observation-claim: (\{[^\n]+\}) -->\n([\s\S]*?)<!-- mind-trace-observation-claim-end: ([^>]+) -->/g;
  for (const match of content.matchAll(claimPattern)) {
    let metadata;
    try { metadata = JSON.parse(match[2]); } catch { throw new Error(`观察“${match[1]}”的隐藏引用格式损坏`); }
    const id = String(metadata.id || match[4]).trim() || observationItemKey("claim", { dimension: metadata.dimension, observation: match[1] }, claims.length);
    const block = match[3];
    const field = (label) => block.match(new RegExp(`\\*\\*${label}：\\*\\*([^\\n]*)`))?.[1]?.trim() ?? "";
    const calibration = observationSubsection(block, "我的校准");
    const status = observationStatusValue(calibration.match(/^- 状态：([^\n]+)/m)?.[1]?.trim() ?? "暂存");
    const correction = calibration.match(/^- 修正：([^\n]*)/m)?.[1]?.trim() ?? "";
    const claim = {
      key: id,
      dimension: observationDimension(metadata.dimension),
      layer: ["fact", "inference", "hypothesis"].includes(metadata.layer) ? metadata.layer : "inference",
      statement: match[1].trim(), before: field("此前"), now: field("现在"),
      supportEvidenceRefs: Array.isArray(metadata.support) ? metadata.support : [],
      counterEvidenceRefs: Array.isArray(metadata.counter) ? metadata.counter : [],
      alternative: observationSubsection(block, "另一种解释"),
      missingInformation: observationSubsection(block, "仍缺少的信息"),
      verificationQuestion: observationSubsection(block, "可以问自己")
    };
    claims.push(claim);
    feedback[id] = { status, correction, updatedAt: "" };
  }
  const evidenceIds = new Set(evidence.map((item) => item.id));
  const broken = claims.find((claim) => [...claim.supportEvidenceRefs, ...claim.counterEvidenceRefs].some((id) => !evidenceIds.has(id)));
  if (broken !== void 0) throw new Error(`观察“${broken.statement}”的证据引用已经断裂`);
  if (summary.length === 0 || nextObservation.length === 0 || (claims.length === 0 && !readInquiry(content))) throw new Error("照见正文缺少概览、观察条目或后续观察");
  return {
    version: 3,
    id: String(frontmatter["observation-id"] ?? ""),
    generatedAt: String(frontmatter["generated-at"] ?? ""),
    generation: normalizeLlmGenerationMetadata({ provider: frontmatter["llm-provider"], model: frontmatter["llm-model"] }),
    maturity: { stage: String(frontmatter.stage ?? "initial") },
    sources,
    evidence,
    analysis: { schemaVersion: 2, summary, claims, nextObservation, mirror: readMirror(content, claims, evidence, readInquiry(content)) },
    inquiry: readInquiry(content),
    journalSources: [...content.matchAll(/<!-- mind-trace-observation-journal: (\{[^\n]+\}) -->/g)].map(match => JSON.parse(match[1])),
    feedback,
    filePath,

  };
}

/** Change only this calibration. Preserve the writer's edits elsewhere in the Markdown file. */
function replaceObservationFeedback(content: string, claimId: string, value) {
  const marker = "<!-- mind-trace-observation-claim-end: " + claimId + " -->";
  const end = content.indexOf(marker);
  const start = content.lastIndexOf("#### 我的校准", end);
  const invalid = "这条观察的校准区已变化，请先检查原文件。";
  if (end < 0 || start < 0 || end !== content.lastIndexOf(marker) ||
    start < content.lastIndexOf("<!-- mind-trace-observation-claim:", end)) throw new Error(invalid);
  const section = content.slice(start, end);
  if ((section.match(/^- 状态：/gm) ?? []).length !== 1 || (section.match(/^- 修正：/gm) ?? []).length !== 1) throw new Error(invalid);
  const correction = String(value?.correction ?? "").slice(0, 800).replace(/[\r\n]+/g, " ");
  const revised = section.replace(/^- 状态：[^\r\n]*/m, () => "- 状态：" + observationStatusLabel(value?.status))
    .replace(/^- 修正：[^\r\n]*/m, () => "- 修正：" + correction);
  const result = content.slice(0, start) + revised + content.slice(end);
  const saved = parseObservationMarkdown(result).feedback[claimId];
  if (saved?.status !== observationStatusValue(observationStatusLabel(value?.status)) || saved.correction !== correction.trim()) {
    throw new Error(invalid);
  }
  return result;
}

function observationFileStem(date = /* @__PURE__ */ new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}--${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
var ObservationRepository = class extends WeeklyReportRepository {
  observationPaths: Set<string> | null = null;
  private initialScan: Promise<any[]> | null = null;
  invalidatePath(path: string, isObservation: boolean | null = null) {
    if (this.observationPaths === null) return;
    if (isObservation === false) {
      this.observationPaths.delete(path);
      return;
    }
    this.observationPaths.add(path);
  }
  async list() {
    // A second view must not treat a partially populated path index as the entire history.
    if (this.initialScan !== null) await this.initialScan;
    if (this.observationPaths !== null) return this.scanObservations();
    this.initialScan = this.scanObservations();
    try { return await this.initialScan; }
    catch (error) { this.observationPaths = null; throw error; }
    finally { this.initialScan = null; }
  }
  private async scanObservations() {
    const results = [];
    const indexReady = this.observationPaths !== null;
    if (!indexReady) this.observationPaths = new Set();
    const files = indexReady
      ? [...this.observationPaths].map((path) => this.app.vault.getAbstractFileByPath(path)).filter((file) => file instanceof obsidian.TFile)
      : this.app.vault.getMarkdownFiles();
    for (const file of files) {
      const cached = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (cached !== void 0 && cached?.["mind-trace-observation"] !== true) {
        this.observationPaths.delete(file.path);
        continue;
      }
      let content;
      const modifiedAt = file.stat.mtime;
      try {
        content = await this.app.vault.cachedRead(file);
        const info = (0, obsidian.getFrontMatterInfo)(content);
        if (!info.exists) continue;
        const parsed = (0, obsidian.parseYaml)(info.frontmatter);
        if (parsed?.["mind-trace-observation"] !== true || Number(parsed["mind-trace-observation-version"]) !== 3) {
          this.observationPaths.delete(file.path);
          continue;
        }
        this.observationPaths.add(file.path);
        const snapshot = parseObservationMarkdown(content, file.path);
        results.push({ file, modifiedAt, snapshot, error: "" });
      } catch (error) {
        if (cached?.["mind-trace-observation"] === true || content?.includes("mind-trace-observation: true")) {
          this.observationPaths.add(file.path);
          results.push({ file, modifiedAt, snapshot: null, error: errorMessage(error) });
        }
      }
    }
    results.sort((left, right) => String(right.snapshot?.generatedAt ?? "").localeCompare(String(left.snapshot?.generatedAt ?? "")) || right.file.stat.mtime - left.file.stat.mtime);
    return results;
  }
  async save(settings, snapshot, content = null, beforeCreate?: boolean | (() => void)) {
    const folder = observationFolder(settings);
    await this.ensureFolder(folder);
    const generated = new Date(snapshot.generatedAt || Date.now());
    const stem = observationFileStem(Number.isNaN(generated.getTime()) ? /* @__PURE__ */ new Date() : generated);
    let suffix = 1;
    let path = (0, obsidian.normalizePath)(`${folder}/${stem}.md`);
    while (this.app.vault.getAbstractFileByPath(path) !== null) {
      suffix += 1;
      path = (0, obsidian.normalizePath)(`${folder}/${stem}-${suffix}.md`);
    }
    this.assertOperational();
    if (typeof beforeCreate === "function") beforeCreate();
    const file = await this.app.vault.create(path, content ?? observationMarkdown(snapshot));
    this.observationPaths?.add(file.path);
    const verified = parseObservationMarkdown(await this.app.vault.cachedRead(file), file.path);
    return { file, snapshot: verified };
  }
  async updateFeedback(filePath, claimId, value, expectedMtime = null) {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!(file instanceof obsidian.TFile)) throw new Error("照见文件已不存在");
    if (expectedMtime !== null && file.stat.mtime !== expectedMtime) throw new Error("照见文件已在其他位置修改，请重新打开后再校准");
    const startingMtime = file.stat.mtime;
    let updated = "";
    this.assertOperational();
    await this.app.vault.process(file, (content) => {
      this.assertOperational();
      const current = this.app.vault.getAbstractFileByPath(filePath);
      if (!(current instanceof obsidian.TFile) || current.stat.mtime !== startingMtime) {
        throw new Error("照见文件在校准期间发生了修改，请重新打开后再保存");
      }
      const snapshot = parseObservationMarkdown(content, file.path);
      if (!snapshot.analysis?.claims?.some((claim) => claim.key === claimId)) throw new Error("找不到要校准的观察条目");
      updated = replaceObservationFeedback(content, claimId, value);
      return updated;
    });
    return parseObservationMarkdown(updated, file.path);
  }
  // A second leaf can append a visit while the first one is still on screen.
  // Only the latest visit may change a question. Feedback stays per-visit.
  async updateCurrentInquiry(filePath, inquiry, expected, validate = (_snapshot) => {}) {
    this.assertOperational();
    const group = groupSeeingHistory(await this.list()).find(item => item.id === expected.id);
    this.assertOperational();
    if (!group || group.latest.file.path !== filePath) {
      throw new Error("这个问题已有新的回看，或暂时无法核对历史。请重新打开最新一次，修改仍留在草稿里。");
    }
    return this.updateInquiry(filePath, inquiry, expected, validate);
  }
  async updateInquiry(filePath, inquiry, expected, validate = (_snapshot) => {}) {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!(file instanceof obsidian.TFile)) throw new Error("照见文件已不存在");
    let result = "";
    this.assertOperational();
    await this.app.vault.process(file, content => {
      this.assertOperational();
      const snapshot = parseObservationMarkdown(content, filePath);
      if (JSON.stringify(snapshot.inquiry) !== JSON.stringify(expected)) throw new Error("问题或尝试已在其他位置修改，请重新打开后再保存");
      validate(snapshot);
      result = replaceInquiry(content, inquiry);
      parseObservationMarkdown(result, filePath);
      return result;
    });
    return parseObservationMarkdown(result, filePath);
  }
};
