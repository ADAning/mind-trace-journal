import { fileProblem, readingProblem, readingStatus } from "./page-feedback";
import { appendPeriodScores } from "./journal-folio";
import { mountPeriodConnection } from "./connection-reading-ui";
import { installReaderBar, watchPaneToolbar } from "./reader-bar";
import { openReportInquiry } from "./inquiry-ui";
import { readMonthArcs } from "./month-review";
import { verifyMonthSource } from "./month-source";
import { callbackTitle, evidenceDays, handoffGroups, inquiryFromDiscovery, monthSections, readingChapters } from "./period-reading";
import { verifyDiscovery } from "./week-material";
import { personalReportNotes } from "./report-format";
import { readMonthlyNoticings } from "./life-review";
// src/saved-weekly-report-view.ts
import * as obsidian from "obsidian";
import { EVENT_KINDS, EVENT_KIND_LABELS, EVENT_LABEL_KINDS, EVENT_RELATION_LABEL_VALUES, EVENT_ROLES, EVENT_ROLE_LABEL_VALUES, EVENT_STATUSES, EVENT_STATUS_LABELS, EVENT_STATUS_LABEL_VALUES, EVENT_TYPE_LABELS, EVENT_TYPE_LABEL_VALUES, REVIEW_CONTINUITY_KIND_LABELS, REVIEW_OPEN_END_STATUS_LABELS, REVIEW_PRESENCE_LABELS, reviewNarrativeContinuityKindValue, reviewNarrativeOpenEndStatusValue, reviewNarrativePresenceValue, validateEvents } from "./conversation";
import { svgElement } from "./dashboard";
import { localDateString, localDayOrdinal, parseLocalDate } from "./date-utils";
import { errorMessage } from "./journal-view";
import { renderPrivacyGate } from "./privacy";
import { attachLlmActivityStatus, captureMindTraceContext, confirmMindTraceFileDeletion, openMindTraceOperation, restoreMindTraceContext } from "./providers";
import { mindTraceWindow } from "./runtime-preamble";
import { normalizeLlmGenerationMetadata } from "./llm-metadata";
import { aggregateEventRecords, eventArgumentKey, eventElementKey, parseEventTraces, parseFrontmatter, renderEventLedger, renderEventTraces } from "./saved-journal";
import { PROVIDER_LABELS } from "./settings";
import { parseEventMarkdownText } from "./storage";
import { weeklyReportFrontmatterStatus } from "./weekly-report";

export { SavedWeeklyReportView, WEEKLY_REPORT_VIEW_TYPE, parseSavedReport, weeklyGeneratedAtText, weeklyReportSection };

var WEEKLY_REPORT_VIEW_TYPE = "mind-trace-weekly-report-view";
function weeklyReportSection(content, heading) {
  // A title inside the inline JSON snapshot, a subsection, or personal notes
  // cannot stand in for the report's own heading.
  const body = content.split("<!-- mind-trace-personal-notes:start -->", 1)[0];
  const title = [...body.matchAll(/^## ([^\r\n]+)$/gm)].find(match => match[1].trim() === heading);
  if (!title) return "";
  return body.slice(title.index + title[0].length).split(/^## |^<\/?details>\s*$/m, 1)[0].trim();
}
function requiredWeeklyReportSection(content, heading) {
  const section = weeklyReportSection(content, heading);
  if (section.length === 0) {
    throw new Error(`周记缺少“${heading}”部分`);
  }
  return section;
}
function parseWeeklyNarrativeSnapshot(content) {
  const match = /<!-- mind-trace-weekly-narrative: ([\s\S]*?) -->/.exec(content);
  if (match === null) throw new Error("周记缺少 v7 叙事数据，请重新生成");
  let value;
  try {
    value = JSON.parse(match[1]);
  } catch {
    throw new Error("周记 v7 叙事数据已损坏，请重新生成");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value) || value.schemaVersion !== 7 || typeof value.headline !== "string" || typeof value.summary !== "string" || !Array.isArray(value.chapters) || value.chapters.length === 0) throw new Error("周记 v7 叙事结构无法识别，请重新生成");
  value.timeHandoff = { fading: [], continuing: [], carryForward: [], resolved: [], closed: [], unconfirmed: [], ...value.timeHandoff };
  return value;
}
function stripWeeklyInlineMarkdown(value) {
  return value.replace(/\*\*(.+?)\*\*/g, "$1").replace(/_(.+?)_/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
}
function parseWeeklyEvidenceItems(section, label) {
  const items = [];
  for (const line of section.split("\n")) {
    if (!line.startsWith("- ")) {
      continue;
    }
    let text = line.slice(2).trim();
    let evidenceDates = [];
    const evidence = /\s*_（((?:\d{4}-\d{2}-\d{2})(?:、\d{4}-\d{2}-\d{2})*)）_\s*$/.exec(text);
    if (evidence !== null && evidence[1] !== void 0) {
      evidenceDates = evidence[1].split("、").filter((date) => parseLocalDate(date) !== null);
      text = text.slice(0, evidence.index).trim();
    }
    text = stripWeeklyInlineMarkdown(text);
    if (text.length > 0) {
      items.push({ text, evidenceDates });
    }
  }
  if (items.length === 0) {
    throw new Error(`周记的“${label}”没有可识别内容`);
  }
  return items;
}




function parseNarrativeMarkdownItems(section) {
  const items = [];
  for (const line of String(section ?? "").split("\n")) {
    if (!line.startsWith("- ")) continue;
    let text = line.slice(2).trim();
    const refsMatch = /\s*<!--\s*mind-trace-event-refs:\s*([^>]+)-->\s*$/.exec(text);
    const eventRefs = refsMatch === null ? [] : refsMatch[1].split(",").map((value) => value.trim()).filter(Boolean);
    if (refsMatch !== null) text = text.slice(0, refsMatch.index).trim();
    // Only unwrap links inside the date suffix, leaving the author's text untouched.
    text = text.replace(/_（((?:\[\[[^\]\n|]+\|\d{4}-\d{2}-\d{2}\]\]|[\d、-])+)）_$/, (_, links) => "_（" + links.replace(/\[\[[^\]\n|]+\|(\d{4}-\d{2}-\d{2})\]\]/g, "$1") + "）_");
    const evidence = /\s*_（((?:\d{4}-\d{2}-\d{2})(?:、\d{4}-\d{2}-\d{2})*)）_\s*$/.exec(text);
    const evidenceDates = evidence === null ? [] : evidence[1].split("、").filter((date) => parseLocalDate(date) !== null);
    if (evidence !== null) text = text.slice(0, evidence.index).trim();
    if (text.length > 0) items.push({ text, evidenceDates, eventRefs });
  }
  return items;
}
function parseReviewItemSection(section) {
  const items = [];
  let metadata = null;
  for (const line of String(section ?? "").split("\n")) {
    const comment = /^<!--\s*mind-trace-review-item:\s*(\{[^\n]+\})\s*-->$/.exec(line.trim());
    if (comment !== null) {
      try { metadata = JSON.parse(comment[1]); } catch { metadata = null; }
      continue;
    }
    if (!line.startsWith("- ")) continue;
    let text = line.slice(2).trim();
    const evidence = /\s*_（((?:\d{4}-\d{2}-\d{2})(?:、\d{4}-\d{2}-\d{2})*)）_\s*$/.exec(text);
    const evidenceDates = evidence === null ? [] : evidence[1].split("、").filter((date) => parseLocalDate(date) !== null);
    if (evidence !== null) text = text.slice(0, evidence.index).trim();
    text = stripWeeklyInlineMarkdown(text);
    if (text.length > 0) {
      items.push({
        id: typeof metadata?.id === "string" ? metadata.id : "",
        kind: typeof metadata?.kind === "string" ? metadata.kind : "",
        text,
        evidenceDates,
        evidenceIds: Array.isArray(metadata?.evidenceIds) ? metadata.evidenceIds.filter((value) => typeof value === "string") : [],
        counterEvidenceIds: Array.isArray(metadata?.counterEvidenceIds) ? metadata.counterEvidenceIds.filter((value) => typeof value === "string") : [],
        comparisonCandidateIds: Array.isArray(metadata?.comparisonCandidateIds) ? metadata.comparisonCandidateIds.filter((value) => typeof value === "string") : []
      });
    }
    metadata = null;
  }
  return items;
}
function parseTopicPulseSection(section) {
  const match = /<!--\s*mind-trace-topic-pulse:\s*(\{[^\n]+\})\s*-->/.exec(String(section ?? ""));
  if (match === null) return null;
  try {
    const value = JSON.parse(match[1]);
    if (typeof value !== "object" || value === null || Array.isArray(value) || typeof value.id !== "string" || typeof value.threadCandidateId !== "string" || typeof value.title !== "string" || typeof value.summary !== "string") return null;
    const keyPoints = Array.isArray(value.keyPoints) ? value.keyPoints.flatMap((item) => typeof item === "object" && item !== null && !Array.isArray(item) && typeof item.text === "string" ? [{ text: item.text, evidenceIds: Array.isArray(item.evidenceIds) ? item.evidenceIds.filter((id) => typeof id === "string") : [] }] : []).slice(0, 3) : [];
    const suggestion = typeof value.suggestion === "object" && value.suggestion !== null && !Array.isArray(value.suggestion) && typeof value.suggestion.text === "string" ? { text: value.suggestion.text, evidenceIds: Array.isArray(value.suggestion.evidenceIds) ? value.suggestion.evidenceIds.filter((id) => typeof id === "string") : [] } : null;
    if (suggestion === null) return null;
    return { ...value, keyPoints, suggestion, evidenceIds: Array.isArray(value.evidenceIds) ? value.evidenceIds.filter((id) => typeof id === "string") : [] };
  } catch {
    return null;
  }
}
function parseNarrativeBoldLead(item) {
  const match = /^\*\*(.+?)\*\*：(.*)$/s.exec(item.text);
  if (match === null) return null;
  return { lead: stripWeeklyInlineMarkdown(match[1]).trim(), rest: match[2].trim() };
}
function parseNarrativeMomentItems(section) {
  return parseNarrativeMarkdownItems(section).map((item) => {
    const quoteMatch = /（“([^”]+)”）\s*$/.exec(item.text);
    const quote = quoteMatch === null ? "" : quoteMatch[1].trim();
    if (quoteMatch !== null) item.text = item.text.slice(0, quoteMatch.index).trim();
    return { ...item, quote };
  }).filter((item) => item.text.length > 0);
}
function parseNarrativeContinuityItems(section) {
  const items = [];
  for (const item of parseNarrativeMarkdownItems(section)) {
    const lead = parseNarrativeBoldLead(item);
    if (lead === null) continue;
    const parts = lead.lead.split("｜").map((part) => part.trim());
    if (parts.length < 3) continue;
    const presence = reviewNarrativePresenceValue(parts[parts.length - 1]);
    if (presence === null) continue;
    const kind = reviewNarrativeContinuityKindValue(parts[0]);
    const name = parts.slice(1, -1).join("｜");
    if (name.length === 0) continue;
    items.push({ ...item, kind, name, presence, observation: lead.rest });
  }
  return items;
}
function parseNarrativeContrastItems(section) {
  const items = [];
  for (const item of parseNarrativeMarkdownItems(section)) {
    const lead = parseNarrativeBoldLead(item);
    if (lead === null) continue;
    const parts = lead.lead.split("｜").map((part) => part.trim());
    if (parts.length < 3) continue;
    const subject = parts[0];
    const before = parts[1].replace(/^之前\s*/, "");
    const now = parts[2].replace(/^后来\s*/, "");
    if (subject.length === 0) continue;
    items.push({ ...item, subject, before, now, observation: lead.rest });
  }
  return items;
}
function parseNarrativeCallbackItems(section, periodStart = "") {
  return parseNarrativeMarkdownItems(section).map((item) => ({
    ...item,
    previousEvidenceDates: item.evidenceDates.filter((date) => date < periodStart),
    currentEvidenceDates: item.evidenceDates.filter((date) => date >= periodStart)
  }));
}
function parseNarrativeOpenEndItems(section) {
  const items = [];
  for (const item of parseNarrativeMarkdownItems(section)) {
    const lead = parseNarrativeBoldLead(item);
    if (lead === null) continue;
    const status = reviewNarrativeOpenEndStatusValue(lead.lead);
    if (status === null) continue;
    items.push({ ...item, status, text: lead.rest });
  }
  return items;
}
function parseNarrativeArcItems(section) {
  const items = [];
  for (const item of parseNarrativeMarkdownItems(section)) {
    const lead = parseNarrativeBoldLead(item);
    if (lead === null) continue;
    if (lead.lead.length === 0 || lead.rest.length === 0) continue;
    items.push({ ...item, label: lead.lead, observation: lead.rest });
  }
  return items;
}
function validWeeklyMetricValue(value, unit = null) {
  const normalized = stripWeeklyInlineMarkdown(value).replace(/\s+/g, " ");
  if (normalized === "—") {
    return normalized;
  }
  const unitPattern = unit === "天" || unit === "周" || unit === "份" ? `(?:\\s*${unit})?` : "";
  const pattern = new RegExp(`^[+-]?\\d+(?:\\.\\d+)?${unitPattern}$`);
  if (!pattern.test(normalized)) {
    throw new Error(`报告数字格式无法识别：${normalized}`);
  }
  return normalized;
}
function parseWeeklyMetrics(section) {
  const labels = {
    "记录日": "days",
    "心情": "mood",
    "精力": "energy",
    "压力": "stress"
  };
  const parsed: Record<string, any> = {};
  for (const line of section.split("\n")) {
    if (!line.trim().startsWith("|")) {
      continue;
    }
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells.length !== 3 || !(cells[0] in labels)) {
      continue;
    }
    const key = labels[cells[0]];
    const unit = key === "days" ? "天" : null;
    parsed[key] = {
      key,
      label: cells[0],
      current: validWeeklyMetricValue(cells[1], unit),
      delta: validWeeklyMetricValue(cells[2], unit)
    };
  }
  for (const key of ["mood", "energy", "stress"]) {
    if (parsed[key] === void 0) {
      throw new Error(`周记缺少${key === "mood" ? "心情" : key === "energy" ? "精力" : "压力"}对照数据`);
    }
    const currentValue = Number.parseFloat(parsed[key].current);
    const deltaValue = Number.parseFloat(parsed[key].delta);
    if (parsed[key].current !== "—" && (!Number.isFinite(currentValue) || currentValue < 1 || currentValue > 5)) {
      throw new Error(`周记${parsed[key].label}本周值应为 1–5`);
    }
    if (parsed[key].delta !== "—" && (!Number.isFinite(deltaValue) || Math.abs(deltaValue) > 4)) {
      throw new Error(`周记${parsed[key].label}变化量无法识别`);
    }
  }
  return [parsed.mood, parsed.energy, parsed.stress];
}



function parseWeeklyEventSnapshot(section) {
  if (section.length === 0) {
    return null;
  }
  if (section.includes("本周尚没有可用的结构化事件") || section.includes("本月尚没有可用的结构化事件")) {
    return aggregateEventRecords([]);
  }
  const indexMarker = "### 事件索引";
  const indexStart = section.indexOf(indexMarker);
  if (indexStart === -1) {
    return null;
  }
  const eventSection = section.slice(indexStart + indexMarker.length).trim();
  const headings = [...eventSection.matchAll(/^#### (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) · (.+?)\s*$/gm)];
  const records = [];
  for (const [index, heading] of headings.entries()) {
    const date = heading[1] ?? "";
    const time = heading[2] ?? "";
    const rawTitle = parseEventMarkdownText(heading[3] ?? "");
    const typeLabel = rawTitle.includes("｜") ? rawTitle.slice(0, rawTitle.indexOf("｜")).trim() : "";
    const type = EVENT_TYPE_LABEL_VALUES[typeLabel] ?? "other";
    const title = EVENT_TYPE_LABEL_VALUES[typeLabel] === void 0 ? rawTitle : rawTitle.slice(rawTitle.indexOf("｜") + 1).trim();
    const start = heading.index + heading[0].length;
    const end = headings[index + 1]?.index ?? eventSection.length;
    const block = eventSection.slice(start, end);
    const summary = parseEventMarkdownText(/^- 概要：(.+)$/m.exec(block)?.[1] ?? "");
    const rawStatus = parseEventMarkdownText(/^- 状态｜(.+?)：/m.exec(block)?.[1] ?? "");
    const status = EVENT_STATUSES.includes(rawStatus) ? rawStatus : EVENT_STATUS_LABEL_VALUES[rawStatus];
    const traces = parseEventTraces(block);
    const arguments2 = [];
    for (const match of block.matchAll(/^- 论元｜(.+?)｜(.+?)｜(.+?)：(.+)$/gm)) {
      const roleCode = parseEventMarkdownText(match[1] ?? "related");
      const roleLabel = parseEventMarkdownText(match[2] ?? "相关");
      const kind = EVENT_LABEL_KINDS[parseEventMarkdownText(match[3] ?? "")] ?? "topic";
      const name = parseEventMarkdownText(match[4] ?? "");
      if (name.length > 0) {
        arguments2.push({ role: EVENT_ROLES.includes(roleCode) ? roleCode : EVENT_ROLE_LABEL_VALUES[roleLabel] ?? "related", label: roleLabel, entity: { kind, name } });
      }
    }
    if (arguments2.length === 0) {
      for (const match of block.matchAll(/^- 论元｜(.+?)｜(.+?)：(.+)$/gm)) {
        const roleLabel = parseEventMarkdownText(match[1] ?? "相关");
        const kind = EVENT_LABEL_KINDS[parseEventMarkdownText(match[2] ?? "")] ?? "topic";
        const name = parseEventMarkdownText(match[3] ?? "");
        if (name.length > 0) {
          arguments2.push({ role: EVENT_ROLE_LABEL_VALUES[roleLabel] ?? "related", label: roleLabel, entity: { kind, name } });
        }
      }
    }
    if (arguments2.length === 0) {
      for (const [label, kind] of Object.entries(EVENT_LABEL_KINDS)) {
        for (const match of block.matchAll(new RegExp(`^- ${label}：(.+)$`, "gm"))) {
          const name = parseEventMarkdownText(match[1] ?? "");
          if (name.length > 0) {
            arguments2.push({ role: "related", label: "相关", entity: { kind, name } });
          }
        }
      }
    }
    const relations = [];
    for (const match of block.matchAll(/^- 关系｜(.+?)｜(.+?)｜(.+?)：(.+?)｜(.+?)：(.+)$/gm)) {
      relations.push({
        type: EVENT_RELATION_LABEL_VALUES[parseEventMarkdownText(match[1] ?? "")] ?? "other",
        label: parseEventMarkdownText(match[2] ?? "相关"),
        subject: { kind: EVENT_LABEL_KINDS[parseEventMarkdownText(match[3] ?? "")] ?? "topic", name: parseEventMarkdownText(match[4] ?? "") },
        object: { kind: EVENT_LABEL_KINDS[parseEventMarkdownText(match[5] ?? "")] ?? "topic", name: parseEventMarkdownText(match[6] ?? "") }
      });
    }
    try {
      const event = validateEvents([{ type, status, title, summary, traces, arguments: arguments2, relations }])[0];
      const sourceId = parseEventMarkdownText(/^<!-- mind-trace-event-id: (.+?) -->$/m.exec(block)?.[1] ?? "");
      records.push({ ...event, id: sourceId || `snapshot#${index}`, sourceId, filePath: "", sessionIndex: -1, eventIndex: index, date, time });
    } catch {
    }
  }
  return headings.length > 0 && records.length === 0 ? null : aggregateEventRecords(records);
}
function parseSavedWeeklyReport(content, frontmatter) {
  if (frontmatter["mind-trace-report"] !== true || frontmatter["report-type"] !== "weekly") {
    throw new Error("这不是可识别的心迹周记");
  }
  const reportVersion = Number(frontmatter["mind-trace-report-version"]);
  if (reportVersion !== 7) {
    throw new Error("这份周记不是 v7，请重新生成后再查看");
  }
  const periodStart = typeof frontmatter["period-start"] === "string" ? frontmatter["period-start"] : "";
  const periodEnd = typeof frontmatter["period-end"] === "string" ? frontmatter["period-end"] : "";
  if (parseLocalDate(periodStart) === null || parseLocalDate(periodEnd) === null || periodStart > periodEnd) {
    throw new Error("周记周期日期无法识别");
  }
  const sourceDays = Number(frontmatter["source-days"]);
  const sourceSessions = Number(frontmatter["source-sessions"]);
  if (!Number.isInteger(sourceDays) || sourceDays < 0 || !Number.isInteger(sourceSessions) || sourceSessions < 0) {
    throw new Error("周记记录数量无法识别");
  }
  const generatedAt = typeof frontmatter["generated-at"] === "string" ? frontmatter["generated-at"] : "";
  if (generatedAt.length === 0 || Number.isNaN(new Date(generatedAt).getTime())) {
    throw new Error("周记生成时间无法识别");
  }
  const generation = normalizeLlmGenerationMetadata({ provider: frontmatter["llm-provider"], model: frontmatter["llm-model"] });
  const eventSnapshot = parseWeeklyEventSnapshot(weeklyReportSection(content, "本周事件图谱"));
  const narrative = parseWeeklyNarrativeSnapshot(content);
  return {
    ...narrative,
    reportType: "weekly", reportVersion, periodStart, periodEnd,
    periodStatus: weeklyReportFrontmatterStatus(frontmatter), generatedAt, generation, sourceDays, sourceSessions,
    eventCount: Number(frontmatter["event-count"] ?? 0) || 0,
    eventCoveredSessions: Number(frontmatter["event-covered-sessions"] ?? 0) || 0,
    eventSourceSessions: Number(frontmatter["event-source-sessions"] ?? sourceSessions) || sourceSessions,
    eventSnapshot,
    metrics: parseWeeklyMetrics(requiredWeeklyReportSection(content, "本周数字")),
    truncated: narrative.coverage?.truncated === true
  };
}
function parseMonthlyMetrics(section) {
  const parsed: Record<string, any> = {};
  for (const line of section.split("\n")) {
    if (!line.trim().startsWith("|")) {
      continue;
    }
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells.length !== 3) {
      continue;
    }
    const labels = { "记录日": "days", "活跃周": "activeWeeks", "已生成周报": "activeWeeks", "心情": "mood", "精力": "energy", "压力": "stress" };
    const key = labels[cells[0]];
    if (key === void 0) {
      continue;
    }
    const unit = key === "days" ? "天" : key === "activeWeeks" ? cells[0] === "已生成周报" ? "份" : "周" : null;
    parsed[key] = { key, label: cells[0], current: validWeeklyMetricValue(cells[1], unit), delta: validWeeklyMetricValue(cells[2], unit) };
  }
  for (const key of ["mood", "energy", "stress"]) {
    if (parsed[key] === void 0) {
      throw new Error(`月记缺少${key === "mood" ? "心情" : key === "energy" ? "精力" : "压力"}对照数据`);
    }
  }
  return [parsed.mood, parsed.energy, parsed.stress];
}
function parseMonthlyRhythm(section, periodStart = "") {
  const weeks = [];
  for (const line of section.split("\n")) {
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells.length !== 6 || !/^\d{2}-\d{2}–\d{2}-\d{2}$/.test(cells[0])) {
      continue;
    }
    const [startLabel, endLabel] = cells[0].split("–");
    const anchor = parseLocalDate(periodStart) ?? new Date();
    const toDate = (value) => {
      const [month, day] = value.split("-").map(Number);
      const candidates = [-1, 0, 1].map((offset) => new Date(anchor.getFullYear() + offset, month - 1, day));
      candidates.sort((left, right) => Math.abs(localDayOrdinal(left) - localDayOrdinal(anchor)) - Math.abs(localDayOrdinal(right) - localDayOrdinal(anchor)));
      return localDateString(candidates[0]);
    };
    weeks.push({
      startLabel,
      endLabel,
      days: Number.parseInt(cells[1], 10) || 0,
      sessions: Number.parseInt(cells[2], 10) || 0,
      mood: cells[3] === "—" ? null : Number.parseFloat(cells[3]),
      energy: cells[4] === "—" ? null : Number.parseFloat(cells[4]),
      stress: cells[5] === "—" ? null : Number.parseFloat(cells[5]),
      start: toDate(startLabel),
      end: toDate(endLabel)
    });
  }
  let rhythm = [];
  try {
    rhythm = parseWeeklyEvidenceItems(section, "月内节奏");
  } catch {
    // 确定性自然周表可以独立存在；模型没有额外节奏文字时不应让整份月记失效。
    rhythm = [];
  }
  return { weeks, rhythm };
}
function parseSavedMonthlyReport(content, frontmatter) {
  if (frontmatter["mind-trace-report"] !== true || frontmatter["report-type"] !== "monthly") {
    throw new Error("这不是可识别的心迹月记");
  }
  const reportVersion = Number(frontmatter["mind-trace-report-version"]);
  if (reportVersion !== 6) {
    throw new Error("月记版本无法识别");
  }
  const periodStart = typeof frontmatter["period-start"] === "string" ? frontmatter["period-start"] : "";
  const periodEnd = typeof frontmatter["period-end"] === "string" ? frontmatter["period-end"] : "";
  if (parseLocalDate(periodStart) === null || parseLocalDate(periodEnd) === null || periodStart > periodEnd) {
    throw new Error("月记周期日期无法识别");
  }
  const periodStatus = frontmatter["period-status"] === "partial" ? "partial" : "complete";
  const comparisonStart = typeof frontmatter["comparison-start"] === "string" ? frontmatter["comparison-start"] : "";
  const comparisonEnd = typeof frontmatter["comparison-end"] === "string" ? frontmatter["comparison-end"] : "";
  if (parseLocalDate(comparisonStart) === null || parseLocalDate(comparisonEnd) === null || comparisonStart > comparisonEnd) {
    throw new Error("月记对照周期日期无法识别");
  }
  const sourceDays = Number(frontmatter["source-days"]);
  const sourceSessions = Number(frontmatter["source-sessions"]);
  const activeWeeks = Number(frontmatter["source-active-weeks"]);
  if (![sourceDays, sourceSessions, activeWeeks].every((value) => Number.isInteger(value) && value >= 0)) {
    throw new Error("月记记录数量无法识别");
  }
  const generatedAt = typeof frontmatter["generated-at"] === "string" ? frontmatter["generated-at"] : "";
  if (generatedAt.length === 0 || Number.isNaN(new Date(generatedAt).getTime())) {
    throw new Error("月记生成时间无法识别");
  }
  const generation = normalizeLlmGenerationMetadata({ provider: frontmatter["llm-provider"], model: frontmatter["llm-model"] });
  {
    const parsedRhythm = parseMonthlyRhythm(requiredWeeklyReportSection(content, "月内节奏"), periodStart);
    const eventSnapshot = parseWeeklyEventSnapshot(weeklyReportSection(content, "本月事件图谱"));
    const lightChanges = parseReviewItemSection(weeklyReportSection(content, "本月 Light Changes"));
    const observations = parseReviewItemSection(weeklyReportSection(content, "本月值得留意的观察"));
    const compareHighlights = parseReviewItemSection(weeklyReportSection(content, "与上月相比")).filter((item) => item.kind === "compare-highlight").map((item) => ({ text: item.text, comparisonCandidateIds: item.comparisonCandidateIds }));
    const topicPulse = parseTopicPulseSection(weeklyReportSection(content, "话题脉搏"));
    return {
      reportType: "monthly", contentDesign: Number(frontmatter["content-design"]) || 1, reportVersion, periodStart, periodEnd, periodStatus, comparisonStart, comparisonEnd, generatedAt, generation,
      sourceDays, sourceSessions, activeWeeks,
      eventCount: Number(frontmatter["event-count"] ?? eventSnapshot?.records.length ?? 0) || 0,
      eventCoveredSessions: Number(frontmatter["event-covered-sessions"] ?? 0) || 0,
      eventSourceSessions: Number(frontmatter["event-source-sessions"] ?? sourceSessions) || sourceSessions,
      eventSnapshot,
      summary: stripWeeklyInlineMarkdown(requiredWeeklyReportSection(content, "本月概览")),
      metrics: parseMonthlyMetrics(requiredWeeklyReportSection(content, "本月数字")),
      weekStats: parsedRhythm.weeks, rhythm: parsedRhythm.rhythm,
      arc: readMonthArcs(content, parseNarrativeArcItems(weeklyReportSection(content, "几件事，走到了这里") || weeklyReportSection(content, "这个月是怎样展开的"))),
      moments: parseNarrativeMomentItems((weeklyReportSection(content, "想留住的片段") || weeklyReportSection(content, "值得记住的几个片段"))),
      continuities: parseNarrativeContinuityItems(weeklyReportSection(content, "持续存在于生活里的东西")),
      shifts: parseNarrativeContrastItems(weeklyReportSection(content, "这个月发生的转向")),
      callbacks: parseNarrativeCallbackItems(weeklyReportSection(content, "有了后续"), periodStart),
      openEnds: parseNarrativeOpenEndItems((weeklyReportSection(content, "进入下个月") || weeklyReportSection(content, "还留到现在的事情"))),
      noticings: readMonthlyNoticings(content, eventSnapshot?.records ?? [], { start: periodStart, end: periodEnd }),
      lightChanges,
      observations,
      compareHighlights,
      topicPulse,
      truncated: content.includes("> [!info] 本月日记较长")
    };
  }
}

function parseSavedReport(content, frontmatter) {
  return { ...(frontmatter["report-type"] === "monthly" ? parseSavedMonthlyReport(content, frontmatter) : parseSavedWeeklyReport(content, frontmatter)), memoryGeneration: String(frontmatter["report-generation"] ?? ""), contentStandard: String(frontmatter["report-standard"] ?? "") };
}
function weeklyGeneratedAtText(value) {
  const date = new Date(value);
  if (value.length === 0 || Number.isNaN(date.getTime())) {
    return "生成时间未记录";
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")} 生成`;
}
function weeklyMetricDeltaClass(metric) {
  const value = Number.parseFloat(metric.delta);
  if (!Number.isFinite(value) || value === 0) {
    return "is-neutral";
  }
  const favorable = metric.key === "stress" ? value < 0 : value > 0;
  return favorable ? "is-favorable" : "is-unfavorable";
}

function eventAggregateSignature(aggregate) {
  if (aggregate === null || aggregate === void 0) {
    return "";
  }
  return aggregate.records.map((record) => `${record.date}|${record.time}|${record.type}|${record.title}|${record.summary}|${eventRecordArguments(record).map((argument) => `${argument.role}:${eventArgumentKey(argument)}`).sort().join(",")}|${(record.relations ?? []).map((relation) => `${relation.type}:${eventElementKey(relation.subject)}:${eventElementKey(relation.object)}:${relation.label}`).sort().join(",")}`).sort().join("\n");
}
function eventRecordArguments(record) {
  if (Array.isArray(record.arguments) && record.arguments.length > 0) {
    return record.arguments;
  }
  return (record.elements ?? []).map((entity) => ({ role: "related", label: "相关", entity }));
}
function memoryStarHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function memoryStarClamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}
function memoryStarCurve(left, right, seed) {
  const dx = right.x - left.x;
  const dy = right.y - left.y;
  const distance = Math.max(1, Math.hypot(dx, dy));
  const bend = memoryStarHash(seed) % 31 - 15;
  const middleX = (left.x + right.x) / 2 - dy / distance * bend;
  const middleY = (left.y + right.y) / 2 + dx / distance * bend;
  return {
    path: `M ${left.x.toFixed(1)} ${left.y.toFixed(1)} Q ${middleX.toFixed(1)} ${middleY.toFixed(1)} ${right.x.toFixed(1)} ${right.y.toFixed(1)}`,
    label: { x: middleX, y: middleY - 6 }
  };
}
function layoutMemoryStarGraph(records, entities, argumentLinks, relationLinks, targetWidth) {
  const nodes = [];
  for (const record of records) {
    nodes.push({
      key: `event:${record.id}`,
      nodeKind: "event",
      eventId: record.id,
      collisionRadius: 72,
      degree: 0
    });
  }
  for (const entity of entities.values()) {
    const radius = Math.min(27, 16 + entity.eventIds.size * 2);
    const labelWidth = Math.min(112, Math.max(48, entity.name.length * 11 + 14));
    nodes.push({
      key: `entity:${entity.key}`,
      nodeKind: "entity",
      entityKey: entity.key,
      radius,
      collisionRadius: Math.max(radius + 12, labelWidth / 2),
      degree: 0
    });
  }
  const nodeMap = new Map(nodes.map((node) => [node.key, node]));
  const adjacency = new Map(nodes.map((node) => [node.key, /* @__PURE__ */ new Set()]));
  const springs = [];
  const addSpring = (leftKey, rightKey, length, strength) => {
    if (!nodeMap.has(leftKey) || !nodeMap.has(rightKey)) return;
    adjacency.get(leftKey)?.add(rightKey);
    adjacency.get(rightKey)?.add(leftKey);
    nodeMap.get(leftKey).degree += 1;
    nodeMap.get(rightKey).degree += 1;
    springs.push({ leftKey, rightKey, length, strength });
  };
  for (const link of argumentLinks) {
    addSpring(`event:${link.eventId}`, `entity:${link.entityKey}`, 142, 0.034);
  }
  for (const link of relationLinks) {
    addSpring(`entity:${link.leftKey}`, `entity:${link.rightKey}`, 112, 0.018);
  }
  const components = [];
  const visited = /* @__PURE__ */ new Set();
  for (const start of [...nodes].sort((left, right) => left.key.localeCompare(right.key))) {
    if (visited.has(start.key)) continue;
    const queue = [start.key];
    const componentNodes = [];
    visited.add(start.key);
    while (queue.length > 0) {
      const key = queue.shift();
      const node = nodeMap.get(key);
      if (node !== void 0) componentNodes.push(node);
      for (const neighbor of [...(adjacency.get(key) ?? [])].sort()) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
    components.push(componentNodes);
  }
  const positionedComponents = components.map((componentNodes) => {
    const componentKeys = new Set(componentNodes.map((node) => node.key));
    const componentSprings = springs.filter((spring) => componentKeys.has(spring.leftKey) && componentKeys.has(spring.rightKey));
    const estimatedArea = componentNodes.reduce((sum, node) => sum + Math.PI * (node.collisionRadius + 16) ** 2, 0);
    const naturalSide = Math.sqrt(Math.max(1, estimatedArea) * 1.62);
    const boxWidth = memoryStarClamp(naturalSide * 1.22, 270, 1880);
    const boxHeight = Math.max(230, estimatedArea * 1.62 / boxWidth);
    const centerX = boxWidth / 2;
    const centerY = boxHeight / 2;
    const positions = new Map();
    [...componentNodes].sort((left, right) => right.degree - left.degree || left.key.localeCompare(right.key)).forEach((node, index) => {
      const seed = memoryStarHash(node.key);
      const angle = (seed % 360 + index * 137.508) * Math.PI / 180;
      const spread = Math.min(boxWidth, boxHeight) * (0.08 + 0.32 * Math.sqrt(index / Math.max(1, componentNodes.length - 1)));
      positions.set(node.key, {
        x: centerX + Math.cos(angle) * spread,
        y: centerY + Math.sin(angle) * spread,
        vx: 0,
        vy: 0,
        node
      });
    });
    const iterations = componentNodes.length > 180 ? 105 : componentNodes.length > 80 ? 135 : 175;
    const cellSize = 190;
    for (let iteration = 0; iteration < iterations; iteration += 1) {
      const force = new Map<string, { x: number; y: number }>(componentNodes.map((node) => [node.key, { x: 0, y: 0 }]));
      const grid = /* @__PURE__ */ new Map();
      for (const position of positions.values()) {
        const cellX = Math.floor(position.x / cellSize);
        const cellY = Math.floor(position.y / cellSize);
        const key = `${cellX}:${cellY}`;
        const bucket = grid.get(key) ?? [];
        bucket.push(position);
        grid.set(key, bucket);
      }
      const ordered = [...positions.values()].sort((left, right) => left.node.key.localeCompare(right.node.key));
      const orderIndex = new Map(ordered.map((position, index) => [position.node.key, index]));
      ordered.forEach((left, leftIndex) => {
        const cellX = Math.floor(left.x / cellSize);
        const cellY = Math.floor(left.y / cellSize);
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
            for (const right of grid.get(`${cellX + offsetX}:${cellY + offsetY}`) ?? []) {
              const rightIndex = orderIndex.get(right.node.key) ?? -1;
              if (rightIndex <= leftIndex) continue;
              let dx = right.x - left.x;
              let dy = right.y - left.y;
              let distance = Math.hypot(dx, dy);
              if (distance < 0.01) {
                const seed = memoryStarHash(`${left.node.key}|${right.node.key}`);
                dx = seed % 2 === 0 ? 0.1 : -0.1;
                dy = seed % 3 === 0 ? 0.1 : -0.1;
                distance = Math.hypot(dx, dy);
              }
              if (distance > 230) continue;
              const minimumDistance = left.node.collisionRadius + right.node.collisionRadius + 13;
              const push = 5200 / Math.max(900, distance * distance) + Math.max(0, minimumDistance - distance) * 0.115;
              const unitX = dx / distance;
              const unitY = dy / distance;
              force.get(left.node.key).x -= unitX * push;
              force.get(left.node.key).y -= unitY * push;
              force.get(right.node.key).x += unitX * push;
              force.get(right.node.key).y += unitY * push;
            }
          }
        }
      });
      for (const spring of componentSprings) {
        const left = positions.get(spring.leftKey);
        const right = positions.get(spring.rightKey);
        if (left === void 0 || right === void 0) continue;
        const dx = right.x - left.x;
        const dy = right.y - left.y;
        const distance = Math.max(0.01, Math.hypot(dx, dy));
        const pull = (distance - spring.length) * spring.strength;
        const unitX = dx / distance;
        const unitY = dy / distance;
        force.get(left.node.key).x += unitX * pull;
        force.get(left.node.key).y += unitY * pull;
        force.get(right.node.key).x -= unitX * pull;
        force.get(right.node.key).y -= unitY * pull;
      }
      for (const position of positions.values()) {
        const centering = 0.0045 + Math.min(0.008, position.node.degree * 8e-4);
        const currentForce = force.get(position.node.key);
        currentForce.x += (centerX - position.x) * centering;
        currentForce.y += (centerY - position.y) * centering;
        position.vx = (position.vx + currentForce.x) * 0.76;
        position.vy = (position.vy + currentForce.y) * 0.76;
        const speed = Math.hypot(position.vx, position.vy);
        if (speed > 9) {
          position.vx = position.vx / speed * 9;
          position.vy = position.vy / speed * 9;
        }
        position.x = memoryStarClamp(position.x + position.vx, position.node.collisionRadius + 24, boxWidth - position.node.collisionRadius - 24);
        position.y = memoryStarClamp(position.y + position.vy, position.node.collisionRadius + 24, boxHeight - position.node.collisionRadius - 24);
      }
    }
    const collisionOrder = [...positions.values()].sort((left, right) => left.node.key.localeCompare(right.node.key));
    const collisionIndex = new Map(collisionOrder.map((position, index) => [position.node.key, index]));
    const collisionPasses = Math.min(180, 64 + Math.ceil(Math.sqrt(componentNodes.length) * 5));
    for (let pass = 0; pass < collisionPasses; pass += 1) {
      const grid = /* @__PURE__ */ new Map();
      for (const position of collisionOrder) {
        const cellX = Math.floor(position.x / cellSize);
        const cellY = Math.floor(position.y / cellSize);
        const key = `${cellX}:${cellY}`;
        const bucket = grid.get(key) ?? [];
        bucket.push(position);
        grid.set(key, bucket);
      }
      let maximumOverlap = 0;
      collisionOrder.forEach((left, leftIndex) => {
        const cellX = Math.floor(left.x / cellSize);
        const cellY = Math.floor(left.y / cellSize);
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
            for (const right of grid.get(`${cellX + offsetX}:${cellY + offsetY}`) ?? []) {
              if ((collisionIndex.get(right.node.key) ?? -1) <= leftIndex) continue;
              let dx = right.x - left.x;
              let dy = right.y - left.y;
              let distance = Math.hypot(dx, dy);
              const minimumDistance = left.node.collisionRadius + right.node.collisionRadius + 14;
              if (distance >= minimumDistance) continue;
              if (distance < 0.01) {
                const seed = memoryStarHash(`collision:${left.node.key}|${right.node.key}`);
                const angle = seed % 360 * Math.PI / 180;
                dx = Math.cos(angle);
                dy = Math.sin(angle);
                distance = 1;
              }
              const overlap = minimumDistance - distance;
              maximumOverlap = Math.max(maximumOverlap, overlap);
              const shift = overlap * 0.7;
              const unitX = dx / distance;
              const unitY = dy / distance;
              left.x -= unitX * shift;
              left.y -= unitY * shift;
              right.x += unitX * shift;
              right.y += unitY * shift;
            }
          }
        }
      });
      if (maximumOverlap < 0.45) break;
    }
    const values = [...positions.values()];
    const minimumX = Math.min(...values.map((position) => position.x - position.node.collisionRadius)) - 30;
    const maximumX = Math.max(...values.map((position) => position.x + position.node.collisionRadius)) + 30;
    const minimumY = Math.min(...values.map((position) => position.y - position.node.collisionRadius)) - 30;
    const maximumY = Math.max(...values.map((position) => position.y + position.node.collisionRadius)) + 38;
    return {
      positions,
      minimumX,
      minimumY,
      width: Math.max(190, maximumX - minimumX),
      height: Math.max(170, maximumY - minimumY)
    };
  }).sort((left, right) => right.width * right.height - left.width * left.height);
  const padding = 34;
  const gap = 24;
  const packComponents = (shelfWidth) => {
    let cursorX = padding;
    let cursorY = padding;
    let rowHeight = 0;
    let maximumX = 0;
    const eventPositions = /* @__PURE__ */ new Map();
    const entityPositions = /* @__PURE__ */ new Map();
    for (const component of positionedComponents) {
      if (cursorX > padding && cursorX + component.width > shelfWidth) {
        cursorX = padding;
        cursorY += rowHeight + gap;
        rowHeight = 0;
      }
      const offsetX = cursorX - component.minimumX;
      const offsetY = cursorY - component.minimumY;
      for (const position of component.positions.values()) {
        const point = { x: position.x + offsetX, y: position.y + offsetY };
        if (position.node.nodeKind === "event") eventPositions.set(position.node.eventId, point);
        else entityPositions.set(position.node.entityKey, point);
      }
      cursorX += component.width + gap;
      rowHeight = Math.max(rowHeight, component.height);
      maximumX = Math.max(maximumX, cursorX - gap);
    }
    return {
      eventPositions,
      entityPositions,
      width: Math.max(680, maximumX + padding),
      height: Math.max(460, cursorY + rowHeight + padding)
    };
  };
  let shelfWidth = Math.max(680, targetWidth);
  let packed = packComponents(shelfWidth);
  for (let attempt = 0; attempt < 10 && packed.height > packed.width * 1.4; attempt += 1) {
    shelfWidth = Math.ceil(shelfWidth * 1.5);
    packed = packComponents(shelfWidth);
  }
  return {
    eventPositions: packed.eventPositions,
    entityPositions: packed.entityPositions,
    width: packed.width,
    height: packed.height
  };
}
function renderMemoryStarGraph(container, aggregate, options: any = {}) {
  const idCounts = /* @__PURE__ */ new Map();
  const allRecords = aggregate.records.map((record, index) => {
    const baseId = typeof record.id === "string" && record.id.length > 0 ? record.id : `record-${index}`;
    const count = idCounts.get(baseId) ?? 0;
    idCounts.set(baseId, count + 1);
    return count === 0 ? { ...record, id: baseId } : { ...record, id: `${baseId}#${count}` };
  });
  const eventLimit = Math.max(1, Math.min(allRecords.length, Number(options.eventLimit) || allRecords.length));
  const entityFrequency = /* @__PURE__ */ new Map();
  for (const record of allRecords) {
    for (const key of new Set(eventRecordArguments(record).map(eventArgumentKey))) {
      entityFrequency.set(key, (entityFrequency.get(key) ?? 0) + 1);
    }
  }
  const visibleRecords = [...allRecords].sort((left, right) => {
    const score = (record) => eventRecordArguments(record).reduce((sum, argument) => sum + (entityFrequency.get(eventArgumentKey(argument)) ?? 0), 0) + (record.relations?.length ?? 0) * 2 + eventRecordArguments(record).length;
    return score(right) - score(left) || left.date.localeCompare(right.date) || left.time.localeCompare(right.time);
  }).slice(0, eventLimit).sort((left, right) => left.id.localeCompare(right.id));
  const visibleEventIds = new Set(visibleRecords.map((record) => record.id));
  const entities = /* @__PURE__ */ new Map();
  const argumentLinks = [];
  const relationLinks = [];
  for (const record of visibleRecords) {
    for (const argument of eventRecordArguments(record)) {
      const key = eventArgumentKey(argument);
      const current = entities.get(key) ?? { key, ...argument.entity, eventIds: /* @__PURE__ */ new Set(), roles: /* @__PURE__ */ new Map() };
      current.eventIds.add(record.id);
      current.roles.set(record.id, argument.label);
      entities.set(key, current);
      argumentLinks.push({ eventId: record.id, entityKey: key, label: argument.label });
    }
    for (const relation of record.relations ?? []) {
      relationLinks.push({
        eventId: record.id,
        leftKey: eventElementKey(relation.subject),
        rightKey: eventElementKey(relation.object),
        label: relation.label
      });
    }
  }
  if (options.sharedEntitiesOnly) {
    for (const [key, entity] of entities) if (entity.eventIds.size < 2) entities.delete(key);
  }
  const compactRows = Math.ceil(visibleRecords.length / 2);
  const compactHeight = Math.max(440, compactRows * 82 + 60);
  const layout = options.sharedEntitiesOnly ? {
    width: 960, height: compactHeight,
    eventPositions: new Map([...visibleRecords].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)).map((record, index) => [record.id, { x: index < compactRows ? 140 : 820, y: 56 + (index % compactRows) * 82 }])),
    entityPositions: new Map([...entities.keys()].map((key, index) => [key, { x: 480, y: compactHeight * (index + 1) / (entities.size + 1) }]))
  } : layoutMemoryStarGraph(visibleRecords, entities, argumentLinks, relationLinks, Math.max(680, Math.min(1180, (container.clientWidth || 880) * 1.3)));
  const { eventPositions, entityPositions, width, height } = layout;
  container.empty();
  const shell = container.createDiv({ cls: "mind-trace-memory-layout" });
  const stage = shell.createDiv({ cls: "mind-trace-memory-stage" });
  const inspector = shell.createEl("aside", { cls: "mind-trace-memory-inspector", attr: { "aria-live": "polite", "aria-label": "图谱节点详情" } });
  const toolbar = stage.createDiv({ cls: "mind-trace-memory-toolbar", attr: { "aria-label": "图谱缩放工具" } });
  const zoomOut = toolbar.createEl("button", { attr: { type: "button", "aria-label": "缩小图谱", title: "缩小" } });
  (0, obsidian.setIcon)(zoomOut, "minus");
  const zoomReset = toolbar.createEl("button", { text: "适合", attr: { type: "button", "aria-label": "重置图谱视图", title: "适合画布" } });
  const zoomIn = toolbar.createEl("button", { attr: { type: "button", "aria-label": "放大图谱", title: "放大" } });
  (0, obsidian.setIcon)(zoomIn, "plus");
  const svg = svgElement(container, "svg", { viewBox: `0 0 ${width} ${height}`, role: "group", "aria-label": options.ariaLabel ?? "事件与论元记忆星图" });
  svg.classList.add("mind-trace-memory-star");
  const viewport = svgElement(container, "g", { class: "mind-trace-memory-viewport" });
  const edgeLayer = svgElement(container, "g", { class: "mind-trace-memory-edge-layer" });
  const relationLayer = svgElement(container, "g", { class: "mind-trace-memory-relation-layer" });
  for (const link of argumentLinks) {
      const eventPoint = eventPositions.get(link.eventId);
      const entityPoint = entityPositions.get(link.entityKey);
      if (eventPoint === void 0 || entityPoint === void 0) continue;
      const curve = memoryStarCurve(eventPoint, entityPoint, `${link.eventId}|${link.entityKey}`);
      const path = svgElement(container, "path", { d: curve.path, class: "mind-trace-memory-argument-edge", "data-event": link.eventId, "data-entity": link.entityKey });
      edgeLayer.append(path);
      const role = svgElement(container, "text", { x: String(curve.label.x), y: String(curve.label.y), "text-anchor": "middle", class: "mind-trace-memory-role-label", "data-event": link.eventId, "data-entity": link.entityKey });
      role.textContent = link.label;
      edgeLayer.append(role);
  }
  for (const link of relationLinks) {
      const left = entityPositions.get(link.leftKey);
      const right = entityPositions.get(link.rightKey);
      if (left === void 0 || right === void 0) continue;
      const curve = memoryStarCurve(left, right, `relation:${link.eventId}|${link.leftKey}|${link.rightKey}`);
      relationLayer.append(svgElement(container, "path", { d: curve.path, class: "mind-trace-memory-relation-edge", "data-event": link.eventId, "data-left": link.leftKey, "data-right": link.rightKey }));
      const label = svgElement(container, "text", { x: String(curve.label.x), y: String(curve.label.y), "text-anchor": "middle", class: "mind-trace-memory-relation-label", "data-event": link.eventId });
      label.textContent = link.label;
      relationLayer.append(label);
  }
  viewport.append(edgeLayer, relationLayer);
  const eventNodes = [];
  for (const record of visibleRecords) {
    const point = eventPositions.get(record.id);
    if (point === void 0) continue;
    const node = svgElement(container, "g", { class: `mind-trace-memory-event-node is-${record.type ?? "other"}`, "data-event": record.id, tabindex: "-1", role: "button", "aria-pressed": "false", "aria-label": `${EVENT_TYPE_LABELS[record.type] ?? "事件"}：${record.title}` });
    node.append(svgElement(container, "rect", { x: String(point.x - (options.sharedEntitiesOnly ? 110 : 68)), y: String(point.y - 27), width: options.sharedEntitiesOnly ? "220" : "136", height: "54", rx: "17" }));
    const type = svgElement(container, "text", { x: String(point.x), y: String(point.y - 7), "text-anchor": "middle", class: "mind-trace-memory-event-type" });
    type.textContent = options.sharedEntitiesOnly ? `${record.date.slice(5)} · ${EVENT_TYPE_LABELS[record.type] ?? "事件"}` : EVENT_TYPE_LABELS[record.type] ?? "事件";
    const title = svgElement(container, "text", { x: String(point.x), y: String(point.y + 12), "text-anchor": "middle", class: "mind-trace-memory-event-title" });
    const titleLimit = options.sharedEntitiesOnly ? 14 : 11;
    title.textContent = record.title.length > titleLimit ? `${record.title.slice(0, titleLimit)}…` : record.title;
    node.append(type, title);
    viewport.append(node);
    eventNodes.push(node);
  }
  const entityNodes = [];
  for (const entity of entities.values()) {
    const point = entityPositions.get(entity.key);
    if (point === void 0) continue;
    const node = svgElement(container, "g", { class: `mind-trace-memory-entity-node is-${entity.kind}`, "data-entity": entity.key, tabindex: "-1", role: "button", "aria-pressed": "false", "aria-label": `${EVENT_KIND_LABELS[entity.kind]} ${entity.name}，参与 ${entity.eventIds.size} 件事件` });
    const radius = Math.min(25, 15 + entity.eventIds.size * 2);
    if (["organization", "project", "product"].includes(entity.kind)) {
      node.append(svgElement(container, "rect", { x: String(point.x - radius), y: String(point.y - radius), width: String(radius * 2), height: String(radius * 2), rx: entity.kind === "organization" ? "5" : "10" }));
    } else if (["place", "activity"].includes(entity.kind)) {
      node.append(svgElement(container, "polygon", { points: `${point.x},${point.y - radius} ${point.x + radius},${point.y} ${point.x},${point.y + radius} ${point.x - radius},${point.y}` }));
    } else {
      node.append(svgElement(container, "circle", { cx: String(point.x), cy: String(point.y), r: String(radius) }));
    }
    const glyph = svgElement(container, "text", { x: String(point.x), y: String(point.y + 4), "text-anchor": "middle", class: "mind-trace-memory-entity-glyph" });
    glyph.textContent = EVENT_KIND_LABELS[entity.kind].slice(0, 1);
    const label = svgElement(container, "text", { x: String(point.x), y: String(point.y + radius + 16), "text-anchor": "middle", class: "mind-trace-memory-entity-label" });
    label.textContent = entity.name.length > 9 ? `${entity.name.slice(0, 9)}…` : entity.name;
    node.append(glyph, label);
    viewport.append(node);
    entityNodes.push(node);
  }
  svg.append(viewport);
  stage.append(svg);
  let activeEvent = visibleRecords.some((record) => record.id === options.initialState?.activeEvent) ? options.initialState.activeEvent : null;
  let activeEntity = entities.has(options.initialState?.activeEntity) ? options.initialState.activeEntity : null;
  const interactiveNodes = [...eventNodes, ...entityNodes];
  const rovingStart = interactiveNodes.find((node) => node.getAttribute("data-event") === activeEvent || node.getAttribute("data-entity") === activeEntity) ?? interactiveNodes[0];
  rovingStart?.setAttribute("tabindex", "0");
  const setRovingNode = (node, focus = false) => {
    for (const candidate of interactiveNodes) candidate.setAttribute("tabindex", candidate === node ? "0" : "-1");
    if (focus) node.focus();
  };
  const moveNodeFocus = (node, offset) => {
    const index = interactiveNodes.indexOf(node);
    if (index < 0 || interactiveNodes.length === 0) return;
    const target = interactiveNodes[(index + offset + interactiveNodes.length) % interactiveNodes.length];
    setRovingNode(target, true);
  };
  const timeText = (record) => typeof record.time === "string" && /^\d{2}:\d{2}/.test(record.time) ? record.time.slice(0, 5) : "未记录具体时间";
  const renderInspector = () => {
    inspector.empty();
    if (activeEvent === null && activeEntity === null) {
      inspector.createDiv({ cls: "mind-trace-memory-inspector-kicker", text: "节点详情" });
      inspector.createEl("h3", { text: "从一颗星开始" });
      inspector.createEl("p", { cls: "mind-trace-memory-inspector-empty", text: "选择事件查看发生时间、概要和论元；选择实体查看它连接的全部事件。" });
      return;
    }
    if (activeEvent !== null) {
      const record = allRecords.find((candidate) => candidate.id === activeEvent);
      if (record === void 0) return;
      inspector.createDiv({ cls: "mind-trace-memory-inspector-kicker", text: EVENT_TYPE_LABELS[record.type] ?? "事件" });
      inspector.createEl("h3", { text: record.title });
      const when = inspector.createEl("time", {
        cls: "mind-trace-memory-inspector-time",
        text: `${record.date} · ${timeText(record)}`,
        attr: { datetime: timeText(record) === "未记录具体时间" ? record.date : `${record.date}T${timeText(record)}` }
      });
      when.setAttribute("title", "事件发生时间");
      inspector.createEl("p", { cls: "mind-trace-memory-inspector-summary", text: record.summary });
      inspector.createDiv({ cls: "mind-trace-memory-inspector-count", text: `进展 · ${EVENT_STATUS_LABELS[record.status] ?? "待确认"}` });
      renderEventTraces(inspector, record.traces);
      const argumentTitle = inspector.createDiv({ cls: "mind-trace-memory-inspector-label", text: `论元 · ${eventRecordArguments(record).length}` });
      argumentTitle.setAttribute("role", "heading");
      argumentTitle.setAttribute("aria-level", "4");
      const argumentsList = inspector.createDiv({ cls: "mind-trace-memory-inspector-arguments" });
      for (const argument of eventRecordArguments(record)) {
        const item = argumentsList.createDiv({ cls: `mind-trace-memory-inspector-argument is-${argument.entity.kind}` });
        item.createSpan({ text: argument.label });
        item.createEl("strong", { text: argument.entity.name });
        item.createEl("small", { text: EVENT_KIND_LABELS[argument.entity.kind] });
      }
      if ((record.relations ?? []).length > 0) {
        inspector.createDiv({ cls: "mind-trace-memory-inspector-label", text: `明确关系 · ${record.relations.length}` });
        const relations = inspector.createDiv({ cls: "mind-trace-memory-inspector-relations" });
        for (const relation of record.relations) {
          relations.createDiv({ text: `${relation.subject.name} —${relation.label}→ ${relation.object.name}` });
        }
      }
      return;
    }
    const entity = entities.get(activeEntity) ?? aggregate.nodes.find((node) => node.key === activeEntity);
    const related = allRecords.filter((record) => eventRecordArguments(record).some((argument) => eventArgumentKey(argument) === activeEntity)).sort((left, right) => right.date.localeCompare(left.date) || right.time.localeCompare(left.time));
    inspector.createDiv({ cls: "mind-trace-memory-inspector-kicker", text: entity === void 0 ? "实体" : EVENT_KIND_LABELS[entity.kind] });
    inspector.createEl("h3", { text: entity?.name ?? "论元" });
    inspector.createDiv({ cls: "mind-trace-memory-inspector-count", text: `连接 ${related.length} 件事件` });
    const relatedList = inspector.createDiv({ cls: "mind-trace-memory-inspector-events" });
    for (const record of related) {
      const item = relatedList.createDiv({ cls: "mind-trace-memory-inspector-event" });
      item.createEl("time", { text: `${record.date} · ${timeText(record)}`, attr: { datetime: timeText(record) === "未记录具体时间" ? record.date : `${record.date}T${timeText(record)}` } });
      item.createEl("strong", { text: record.title });
      item.createSpan({ text: EVENT_TYPE_LABELS[record.type] ?? "事件" });
    }
  };
  const paint = () => {
    const activeEvents = /* @__PURE__ */ new Set();
    const activeEntities = /* @__PURE__ */ new Set();
    if (activeEvent !== null) {
      activeEvents.add(activeEvent);
      const record = visibleRecords.find((candidate) => candidate.id === activeEvent);
      for (const argument of record === void 0 ? [] : eventRecordArguments(record)) activeEntities.add(eventArgumentKey(argument));
    } else if (activeEntity !== null) {
      activeEntities.add(activeEntity);
      for (const record of visibleRecords) {
        if (eventRecordArguments(record).some((argument) => eventArgumentKey(argument) === activeEntity)) {
          activeEvents.add(record.id);
          for (const argument of eventRecordArguments(record)) activeEntities.add(eventArgumentKey(argument));
        }
      }
    }
    const selecting = activeEvent !== null || activeEntity !== null;
    for (const node of eventNodes) {
      const id = node.getAttribute("data-event") ?? "";
      node.classList.toggle("is-active", selecting && activeEvents.has(id));
      node.classList.toggle("is-dimmed", selecting && !activeEvents.has(id));
      node.setAttribute("aria-pressed", String(activeEvent === id));
    }
    for (const node of entityNodes) {
      const key = node.getAttribute("data-entity") ?? "";
      node.classList.toggle("is-active", selecting && activeEntities.has(key));
      node.classList.toggle("is-dimmed", selecting && !activeEntities.has(key));
      node.setAttribute("aria-pressed", String(activeEntity === key));
    }
    for (const edge of svg.querySelectorAll(".mind-trace-memory-argument-edge, .mind-trace-memory-role-label")) {
      const connected = activeEvents.has(edge.getAttribute("data-event") ?? "") && activeEntities.has(edge.getAttribute("data-entity") ?? "");
      edge.classList.toggle("is-active", selecting && connected);
      edge.classList.toggle("is-dimmed", selecting && !connected);
    }
    for (const edge of svg.querySelectorAll(".mind-trace-memory-relation-edge, .mind-trace-memory-relation-label")) {
      const connected = activeEvents.has(edge.getAttribute("data-event") ?? "");
      edge.classList.toggle("is-active", selecting && connected);
      edge.classList.toggle("is-dimmed", selecting && !connected);
    }
    const filtered = activeEvent !== null ? allRecords.filter((record) => record.id === activeEvent) : activeEntity !== null ? allRecords.filter((record) => eventRecordArguments(record).some((argument) => eventArgumentKey(argument) === activeEntity)) : allRecords;
    renderInspector();
    inspector.toggleClass("is-visible", selecting);
    options.onSelection?.(filtered, activeEvent, activeEntity);
    options.onStateChange?.({ activeEvent, activeEntity });
  };
  const activateNode = (node, kind) => {
    const activate = () => {
      if (kind === "event") {
        const id = node.getAttribute("data-event");
        activeEvent = activeEvent === id ? null : id;
        activeEntity = null;
      } else {
        const key = node.getAttribute("data-entity");
        activeEntity = activeEntity === key ? null : key;
        activeEvent = null;
      }
      paint();
    };
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      setRovingNode(node);
      activate();
    });
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      } else if (event.key === "Escape") {
        activeEvent = null;
        activeEntity = null;
        paint();
      } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        moveNodeFocus(node, 1);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        moveNodeFocus(node, -1);
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        setRovingNode(event.key === "Home" ? interactiveNodes[0] : interactiveNodes[interactiveNodes.length - 1], true);
      }
    });
  };
  eventNodes.forEach((node) => activateNode(node, "event"));
  entityNodes.forEach((node) => activateNode(node, "entity"));
  const view = {
    scale: Number.isFinite(options.initialState?.scale) ? memoryStarClamp(options.initialState.scale, 0.65, 3) : 1,
    x: Number.isFinite(options.initialState?.x) ? options.initialState.x : 0,
    y: Number.isFinite(options.initialState?.y) ? options.initialState.y : 0
  };
  const emitState = () => options.onStateChange?.({ activeEvent, activeEntity, scale: view.scale, x: view.x, y: view.y });
  const applyView = () => {
    viewport.setAttribute("transform", `translate(${view.x.toFixed(2)} ${view.y.toFixed(2)}) scale(${view.scale.toFixed(3)})`);
    emitState();
  };
  const zoomAround = (factor, centerX = width / 2, centerY = height / 2) => {
    const nextScale = memoryStarClamp(view.scale * factor, 0.65, 3);
    const worldX = (centerX - view.x) / view.scale;
    const worldY = (centerY - view.y) / view.scale;
    view.x = centerX - worldX * nextScale;
    view.y = centerY - worldY * nextScale;
    view.scale = nextScale;
    applyView();
  };
  zoomOut.addEventListener("click", () => zoomAround(0.82));
  zoomIn.addEventListener("click", () => zoomAround(1.22));
  zoomReset.addEventListener("click", () => {
    view.scale = 1;
    view.x = 0;
    view.y = 0;
    applyView();
  });
  const svgPointFromClient = (clientX, clientY) => {
    const matrix = svg.getScreenCTM?.();
    if (matrix !== null && matrix !== void 0) {
      const point = svg.createSVGPoint();
      point.x = clientX;
      point.y = clientY;
      const transformed = point.matrixTransform(matrix.inverse());
      return { x: transformed.x, y: transformed.y };
    }
    const bounds = svg.getBoundingClientRect();
    return {
      x: (clientX - bounds.left) / Math.max(1, bounds.width) * width,
      y: (clientY - bounds.top) / Math.max(1, bounds.height) * height
    };
  };
  svg.addEventListener("wheel", (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const point = svgPointFromClient(event.clientX, event.clientY);
    zoomAround(event.deltaY < 0 ? 1.12 : 0.89, point.x, point.y);
  }, { passive: false });
  let pan = null;
  let suppressBackgroundClick = false;
  svg.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest?.(".mind-trace-memory-event-node, .mind-trace-memory-entity-node")) return;
    const point = svgPointFromClient(event.clientX, event.clientY);
    pan = { x: point.x, y: point.y, clientX: event.clientX, clientY: event.clientY, viewX: view.x, viewY: view.y, moved: false };
    svg.setPointerCapture?.(event.pointerId);
    svg.classList.add("is-panning");
  });
  svg.addEventListener("pointermove", (event) => {
    if (pan === null) return;
    const point = svgPointFromClient(event.clientX, event.clientY);
    const deltaX = point.x - pan.x;
    const deltaY = point.y - pan.y;
    pan.moved = pan.moved || Math.hypot(event.clientX - pan.clientX, event.clientY - pan.clientY) > 4;
    view.x = pan.viewX + deltaX;
    view.y = pan.viewY + deltaY;
    applyView();
  });
  const endPan = (event) => {
    if (pan === null) return;
    suppressBackgroundClick = pan.moved;
    pan = null;
    svg.releasePointerCapture?.(event.pointerId);
    svg.classList.remove("is-panning");
  };
  svg.addEventListener("pointerup", endPan);
  svg.addEventListener("pointercancel", endPan);
  svg.addEventListener("click", () => {
    if (suppressBackgroundClick) {
      suppressBackgroundClick = false;
      return;
    }
    activeEvent = null;
    activeEntity = null;
    paint();
  });
  svg.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      activeEvent = null;
      activeEntity = null;
      paint();
    }
  });
  applyView();
  paint();
  emitState();
  return { visibleRecords, visibleEventIds, getState: () => ({ activeEvent, activeEntity, scale: view.scale, x: view.x, y: view.y }) };
}
// The graph is an appendix. A broken snapshot should never hide the report.
function renderWeeklyEventCenter(container, report, options: any = {}) {
  try {
    drawWeeklyEventCenter(container, report, options);
  } catch (error) {
    container.empty();
    const fallback = container.createEl("section", { cls: "mind-trace-event-section mind-trace-weekly-event-center" });
    options.onEventCenter?.(fallback);
    readingProblem(fallback, { title: "事件图谱暂时无法显示", hint: "正文和统计仍可阅读。", inline: true, error, retry: options.onRetryEvents });
  }
}
function drawWeeklyEventCenter(container, report, options) {
  const scope = options.scope ?? "本周";
  const monthly = options.reportType === "monthly";
  const section = options.existingSection ?? container.createEl("section", { cls: `mind-trace-event-section mind-trace-weekly-event-center${monthly ? " mind-trace-monthly-event-center" : ""}` });
  section.empty();
  section.addClass("mind-trace-event-section", "mind-trace-weekly-event-center");
  if (monthly) {
    section.addClass("mind-trace-monthly-event-center");
  }
  options.onEventCenter?.(section);
  const heading = section.createDiv({ cls: "mind-trace-card-heading" });
  const copy = heading.createDiv();
  copy.createDiv({ cls: "mind-trace-card-title", text: `${scope}围绕什么展开` });
  copy.createEl("p", { text: monthly ? "选择节点，查看发生时间与完整上下文。" : "选择事件或人物，查看关联记录。精简视图只连接重复出现的人物与事物。" });
  const liveSource = options.eventSource ?? null;
  const candidateAggregate = liveSource?.events ?? report.eventSnapshot;
  const aggregate = candidateAggregate !== null && typeof candidateAggregate === "object" && Array.isArray(candidateAggregate.records) && Array.isArray(candidateAggregate.nodes) ? candidateAggregate : aggregateEventRecords([]);
  const coverage = liveSource === null ? { covered: Number(report.eventCoveredSessions) || 0, source: Number(report.eventSourceSessions) || Number(report.sourceSessions) || 0 } : { covered: Number(liveSource.eventCoveredSessions) || 0, source: Number(liveSource.eventSourceSessions) || Number(report.sourceSessions) || 0 };
  const graphStatus = heading.createSpan({ text: aggregate.records.length || !options.eventError && !options.eventLoading
    ? `${aggregate.records.length} 件事件 · ${coverage.covered}/${coverage.source} 篇已覆盖` : "" });
  if (options.eventError) {
    readingProblem(section, { title: "暂时无法更新事件图谱", inline: true, error: options.eventError,
      hint: aggregate.records.length ? "先显示上次整理的事件。" : undefined, retry: options.onRetryEvents });
    if (!aggregate.records.length && !liveSource) return;
  }
  const eventLimit = Number(options.eventLimit ?? options.weeklyEventLimit) || (monthly ? 100 : 50);
  const graphLimit = Number(options.graphEventLimit ?? (monthly ? options.monthlyGraphEventLimit : 20)) || (monthly ? 100 : 20);
  if (monthly && aggregate.records.length > eventLimit) {
    section.createDiv({ cls: "mind-trace-event-inline-state", text: `${scope}有 ${aggregate.records.length} 件事件，超过当前显示上限；人工确认内容仍被完整保留。`, attr: { role: "status" } });
  }
  if (liveSource !== null && report.eventSnapshot !== null && eventAggregateSignature(liveSource.events) !== eventAggregateSignature(report.eventSnapshot)) {
    const stale = section.createDiv({ cls: "mind-trace-event-snapshot-status" });
    stale.createEl("strong", { text: "当前图谱已根据日记更新" });
    stale.createSpan({ text: `Markdown 快照仍是上次生成${monthly ? "月记" : "周记"}时的版本。` });
  }
  if ((liveSource?.eventInvalidSessions?.length ?? 0) > 0) {
    const invalidState = section.createDiv({ cls: "mind-trace-event-inline-state is-error", attr: { role: "alert" } });
    invalidState.createDiv({ cls: "mind-trace-event-empty-title", text: `${liveSource.eventInvalidSessions.length} 篇记录的事件结构不匹配` });
    invalidState.createEl("p", { text: `可以逐篇打开处理，也可以确认后批量重新生成${monthly ? "；月记会按自然周分组" : ""}。原事件章节在新结果校验成功前不会改写。` });
    if (options.onOpenEvent !== void 0 || options.onRegenerateInvalidEvents !== void 0) {
      const invalidActions = invalidState.createDiv({ cls: "mind-trace-actions" });
      if (options.onRegenerateInvalidEvents !== void 0) {
        const regenerate = invalidActions.createEl("button", { cls: "mod-cta", text: `批量重新生成 ${liveSource.eventInvalidSessions.length} 篇`, attr: { type: "button" } });
        regenerate.disabled = options.backfillBusy === true;
        regenerate.addEventListener("click", options.onRegenerateInvalidEvents);
      }
      if (options.onOpenEvent !== void 0) {
        for (const item of liveSource.eventInvalidSessions.slice(0, 8)) {
          const open = invalidActions.createEl("button", { text: `打开 ${item.date} ${item.time}`, attr: { type: "button" } });
          open.addEventListener("click", () => options.onOpenEvent(item));
        }
      }
    }
  }
  const calibrationCount = liveSource?.eventMissingSessions?.length ?? liveSource?.eventCalibrationSessions?.length ?? 0;
  if (calibrationCount > 0 && options.onBackfillEvents !== void 0) {
    const missing = section.createDiv({ cls: "mind-trace-event-coverage-card" });
    const missingCopy = missing.createDiv();
    missingCopy.createEl("strong", { text: `${calibrationCount} 篇记录缺少事件整理` });
    missingCopy.createEl("p", { text: "确认后仅从这些记录当天的日记正文和切片补全事件；已有事件不会重新抽取或改写。" });
    const button = missing.createEl("button", { text: `补全${scope}事件`, attr: { type: "button" } });
    button.disabled = options.backfillBusy === true;
    button.addEventListener("click", options.onBackfillEvents);
  }
  if (typeof options.backfillMessage === "string" && options.backfillMessage.length > 0) {
    if (options.backfillBusy === true) {
      section.createDiv({ cls: "mt-task-slot" });
    } else {
      section.createDiv({ cls: "mind-trace-event-backfill-message", text: options.backfillMessage, attr: { role: "status" } });
    }
  }
  if (options.eventLoading && liveSource === null) {
    readingStatus(section, `正在核对${scope}的事件…`, true);
    if (!aggregate.records.length) return;
  }
  if (aggregate.records.length === 0) {
    const empty = section.createDiv({ cls: "mind-trace-event-inline-state" });
    empty.createDiv({ cls: "mind-trace-event-empty-title", text: coverage.source > 0 && coverage.covered === coverage.source ? `${scope}没有提取到明确事件` : `${scope}事件图谱还没有足够数据` });
    empty.createEl("p", { text: "图谱不会写入系统推测；主观体验只在用户明确表达时保留。" });
    return;
  }
  let graphWrap;
  let graphDisclosure = null;
  if (monthly) {
    graphDisclosure = section.createEl("details", { cls: "mind-trace-monthly-graph-disclosure" });
    graphDisclosure.open = options.graphExpanded === true;
    const summary = graphDisclosure.createEl("summary", { text: "展开本月互动图谱" });
    summary.setAttribute("aria-label", "展开本月互动图谱");
    graphDisclosure.addEventListener("toggle", () => {
      if (graphDisclosure.open) {
        summary.textContent = "收起本月互动图谱";
      } else {
        summary.textContent = "展开本月互动图谱";
      }
      options.onGraphToggle?.(graphDisclosure.open);
    });
    graphWrap = graphDisclosure.createDiv({ cls: "mind-trace-weekly-element-graph mind-trace-monthly-element-graph" });
  } else {
    graphWrap = section.createDiv({ cls: "mind-trace-weekly-element-graph" });
  }
  const ledgerDetails = section.createEl("details", { cls: "mind-trace-event-ledger-disclosure mind-trace-weekly-event-ledger-disclosure" });
  ledgerDetails.open = options.ledgerOpen === true;
  ledgerDetails.addEventListener("toggle", () => options.onLedgerToggle?.(ledgerDetails.open));
  const ledgerSummary = ledgerDetails.createEl("summary");
  (0, obsidian.setIcon)(ledgerSummary.createSpan({ cls: "mind-trace-event-ledger-disclosure-chevron", attr: { "aria-hidden": "true" } }), "chevron-right");
  const ledgerSummaryTitle = ledgerSummary.createSpan({ cls: "mind-trace-event-ledger-disclosure-title", text: "完整事件账" });
  const ledgerSummaryCount = ledgerSummary.createSpan({ cls: "mind-trace-event-ledger-disclosure-count", text: `${aggregate.records.length} 件` });
  const ledgerHost = ledgerDetails.createDiv({ cls: "mind-trace-weekly-event-ledger-host" });
  const renderLedger = (filtered, activeEvent, activeEntity) => {
    const entityName = activeEntity === null ? "" : aggregate.nodes.find((node) => node.key === activeEntity)?.name ?? "论元";
    ledgerSummaryTitle.textContent = activeEvent !== null ? `${filtered[0]?.title ?? "事件"} · 所选事件` : activeEntity !== null ? `${entityName} · 相关事件` : "完整事件账";
    ledgerSummaryCount.textContent = `${filtered.length} 件`;
    ledgerHost.empty();
    const grouped = new Map();
    for (const record of [...filtered].sort((left, right) => right.date.localeCompare(left.date) || right.time.localeCompare(left.time))) {
      const group = grouped.get(record.date) ?? [];
      group.push(record);
      grouped.set(record.date, group);
    }
    for (const [date, records] of grouped) {
      const day = ledgerHost.createEl("section", { cls: "mind-trace-weekly-event-day" });
      day.createEl("time", { text: date, attr: { datetime: date } });
      renderEventLedger(day, records, {
        onOpenEvent: (record) => options.onOpenEvent?.(record)
      });
    }
  };
  if (monthly && graphDisclosure?.open !== true) {
    renderLedger(aggregate.records, null, null);
    graphStatus.textContent = `展开后显示图谱 · ${aggregate.records.length} 件 · ${coverage.covered}/${coverage.source} 篇已覆盖`;
    return;
  }
  const drawGraph = (compact) => {
    const result = renderMemoryStarGraph(graphWrap, aggregate, {
      eventLimit: compact ? Math.min(12, graphLimit) : graphLimit,
      sharedEntitiesOnly: compact,
      ariaLabel: `${scope}事件关联图`,
      initialState: options.graphState,
      onStateChange: options.onGraphStateChange,
      onSelection: renderLedger
    });
    graphWrap.toggleClass("is-compact-graph", compact);
    graphStatus.textContent = `显示 ${result.visibleRecords.length} / ${aggregate.records.length} 件事件`;
    const legend = graphWrap.createDiv({ cls: "mind-trace-event-kind-legend" });
    if (compact) {
      legend.createSpan({ text: "方框 · 事件" });
      legend.createSpan({ text: "连线 · 共同人物与事物" });
      legend.createSpan({ text: "全部记录见下方事件账" });
    } else for (const kind of EVENT_KINDS) legend.createSpan({ cls: `is-${kind}`, text: EVENT_KIND_LABELS[kind] });
  };
  if (!monthly) {
    const controls = section.createDiv({ cls: "mind-trace-weekly-graph-controls", attr: { role: "group", "aria-label": "图谱显示方式" } });
    section.insertBefore(controls, graphWrap);
    for (const [label, compact] of [["精简关联", true], ["更多关联", false]] as const) {
      const button = controls.createEl("button", { text: label, attr: { type: "button", "aria-pressed": String(compact) } });
      button.addEventListener("click", () => {
        for (const other of controls.querySelectorAll("button")) other.setAttribute("aria-pressed", String(other === button));
        drawGraph(compact);
      });
    }
  }
  drawGraph(!monthly);
}
function renderWeeklyMetricScale(card, metric) {
  const value = Number.parseFloat(metric?.current);
  const filled = Number.isFinite(value) ? Math.max(0, Math.min(5, Math.round(value))) : 0;
  const scale = card.createDiv({
    cls: "mind-trace-weekly-metric-scale",
    attr: {
      role: "img",
      "aria-label": Number.isFinite(value) ? `${metric.label} 当前 ${value.toFixed(1)} / 5` : `${metric.label} 暂无当前分值`
    }
  });
  for (let level = 1; level <= 5; level += 1) {
    scale.createSpan({ cls: `mind-trace-weekly-metric-scale-cell${level <= filled ? " is-filled" : ""}`, attr: { "aria-hidden": "true" } });
  }
}







var NARRATIVE_PRESENCE_GLYPHS = { appeared: "○", continued: "→", returned: "↗", less_present: "↘", shifted: "⇢", ended: "●", uncertain: "·" };
function narrativePresenceGlyph(presence) {
  return NARRATIVE_PRESENCE_GLYPHS[presence] ?? "·";
}
function chapterLink(nav, label, section) {
  const button = nav.createEl("button", { text: label, attr: { type: "button" } });
  button.addEventListener("click", () => {
    section.setAttribute("tabindex", "-1");
    section.scrollIntoView({ block: "start", behavior: "auto" });
    section.focus({ preventScroll: true });
  });
}

function renderRecordDate(host, date, report, options, cls) {
  const text = date.slice(0, 4) === report.periodEnd.slice(0, 4) ? date.slice(5).replace("-", "/") : date;
  const target = options.onOpenEvidenceDate
    ? host.createEl("button", { cls, attr: { type: "button", title: date, "aria-label": `打开 ${date} 的日记` } })
    : host;
  target.createEl("time", { text, attr: { datetime: date } });
  if (target !== host) target.addEventListener("click", () => options.onOpenEvidenceDate(date));
}

// Verify against live notes before showing a connection. A stale observation stays
// in the original Markdown but cannot start a new inquiry in the reading view.
function checkedPassage(host, item, report, options, subject, draw, dates, allowInquiry = true) {
  const status = host.createEl("small", { cls: "mind-trace-period-verification", text: "正在核对日记…", attr: { role: "status" } });
  const finish = (valid: boolean) => {
    if (!host.contains(status) || (options.isCurrent && !options.isCurrent())) return;
    if (!valid) {
      status.textContent = "待核对 · 引用的日记有变化或暂时无法读取";
      dates(host);
      return;
    }
    status.remove();
    draw();
    const foot = host.createDiv({ cls: "mind-trace-period-foot" });
    dates(foot);
    const legacy = !item.evidenceRefs && (item.evidenceKeys?.length || item.evidenceIds?.length)
      && evidenceDays(item).every(date => date >= report.periodStart && date <= report.periodEnd);
    if (!allowInquiry || !options.onInquiry || !options.reportPath || report.periodStatus !== "complete"
        || (!item.evidenceRefs?.length && !legacy)) return;
    const button = foot.createEl("button", { cls: "mind-trace-period-inquiry", text: "继续看看", attr: { type: "button", "aria-haspopup": "dialog", "aria-label": `在照见中继续看看${subject ? "「" + subject + "」" : "这条观察"}` } });
    const icon = button.createSpan({ attr: { "aria-hidden": "true" } });
    (0, obsidian.setIcon)(icon, "arrow-up-right");
    button.addEventListener("click", () => {
      void options.onInquiry(inquiryFromDiscovery(item, report, options.reportPath, subject));
    });
  };
  if (options.verify) void options.verify(item).then(finish, () => finish(false));
  else finish(true);
}

function renderSavedMonthlyNarrative(container, report, options: any = {}) {
  const monthly = report.reportType === "monthly";
  container.empty();
  container.addClass("mind-trace-surface", "mind-trace-view", "mind-trace-saved-weekly-report", "mind-trace-saved-monthly-narrative");
  if (monthly) container.addClass("mind-trace-saved-monthly-report");
  const shell = container.createDiv({
    cls: `mind-trace-journal-shell mind-trace-saved-shell mind-trace-weekly-shell mind-trace-narrative-report-shell mind-trace-report-dashboard${monthly ? " mind-trace-monthly-shell" : " mind-trace-weekly-report-dashboard"}`,
    attr: { "aria-busy": options.busy === true ? "true" : "false" }
  });
  const header = shell.createEl("header", { cls: "mind-trace-saved-header mind-trace-weekly-header" });
  const eyebrow = header.createDiv({ cls: "mind-trace-eyebrow mind-trace-report-eyebrow" });
  const eyebrowIcon = eyebrow.createSpan({ cls: "mind-trace-report-eyebrow-icon", attr: { "aria-hidden": "true" } });
  (0, obsidian.setIcon)(eyebrowIcon, "calendar-range");
  eyebrow.createSpan({ text: `心迹${monthly ? "月记" : "周记"} · ${report.periodStatus === "partial" ? "截至今天的预览" : "时间回看"}` });
  const range = `${report.periodStart} — ${report.periodEnd}`;
  const month = monthly && /^(\d{4})-(\d{2})-\d{2}$/.exec(report.periodStart);
  const headingText = month ? `${month[1]} 年 ${Number(month[2])} 月` : range;
  header.createEl("h1", { cls: "mind-trace-journal-title mind-trace-report-title", text: headingText });
  const headerMeta = header.createEl("p", { cls: "mind-trace-report-header-meta" });
  if (month) headerMeta.createSpan({ cls: "mind-trace-report-meta-item", text: range });
  headerMeta.createSpan({ cls: "mind-trace-report-meta-item", text: `${report.sourceDays} 个记录日` });
  if (monthly && report.weekStats?.length) headerMeta.createSpan({ cls: "mind-trace-report-meta-item", text: `覆盖 ${report.weekStats.length} 个自然周` });
  headerMeta.createSpan({ cls: "mind-trace-report-meta-item", text: weeklyGeneratedAtText(report.generatedAt) });
  const actions = header.createDiv({ cls: "mind-trace-saved-header-actions" });
  if (options.onRegenerate !== void 0) {
    const regenerate = actions.createEl("button", { cls: "mind-trace-export-pdf mind-trace-report-regenerate", text: options.busy ? "正在生成…" : "重新生成", attr: { type: "button" } });
    regenerate.disabled = options.busy === true;
    regenerate.addEventListener("click", options.onRegenerate);
  }
  if (options.onEditSource !== void 0) {
    const edit = actions.createEl("button", { cls: "mind-trace-edit-source mind-trace-report-secondary-action", text: "编辑 Markdown", attr: { type: "button" } });
    edit.disabled = options.busy === true;
    edit.addEventListener("click", options.onEditSource);
  }
  if (options.onDelete !== void 0) {
    const deleteFile = actions.createEl("button", { cls: "mind-trace-delete-file mind-trace-report-secondary-action", text: "删除", attr: { type: "button", "aria-label": `删除这篇心迹${monthly ? "月记" : "周记"}` } });
    deleteFile.disabled = options.deleteDisabled === true;
    deleteFile.addEventListener("click", options.onDelete);
  }
  if (options.busy === true) {
    const status = readingStatus(shell, "", true);
    attachLlmActivityStatus(status, options.llmActivitySource, `正在根据当前日记重新整理这${monthly ? "个月" : "一周"}…`);
  }
  if (typeof options.error === "string" && options.error.length > 0) {
    readingProblem(shell, { title: "这份回顾暂时无法更新", inline: true, error: options.error });
  }
  const snapshotRecords = report.eventSnapshot?.records ?? [];
  const liveRecordsNow = () => {
    const source = typeof options.eventSourceProvider === "function" ? options.eventSourceProvider() : options.eventSource;
    return source?.events?.records ?? [];
  };
  const resolveRef = (ref) => {
    const index = /^E(\d+)$/.exec(String(ref));
    if (index === null) return null;
    const position = Number(index[1]) - 1;
    return { live: liveRecordsNow()[position] ?? null, snapshot: snapshotRecords[position] ?? null };
  };
  const reviewEvidenceRecord = (id) => {
    const prefix = "evidence:event:";
    const evidence = options.reviewEvidenceProvider?.(id) ?? null;
    const eventId = typeof evidence?.eventId === "string" && evidence.eventId.length > 0 ? evidence.eventId : String(id).startsWith(prefix) ? String(id).slice(prefix.length) : "";
    return snapshotRecords.find((record) => String(record.id) === eventId) ?? liveRecordsNow().find((record) => String(record.id) === eventId) ?? null;
  };
  let drawerEl = null;
  let drawerBackdrop = null;
  let drawerOpener = null;
  function closeDrawer() {
    drawerEl?.remove();
    drawerEl = null;
    drawerBackdrop?.remove();
    drawerBackdrop = null;
    drawerOpener?.focus?.();
    drawerOpener = null;
  }
  function openDrawer(item, opener = null) {
    closeDrawer();
    drawerOpener = opener;
    const refs = Array.isArray(item.eventRefs) ? item.eventRefs : [];
    const evidenceIds = Array.isArray(item.evidenceIds) ? item.evidenceIds : [];
    const counterEvidenceIds = Array.isArray(item.counterEvidenceIds) ? item.counterEvidenceIds : [];
    drawerBackdrop = shell.createDiv({ cls: "mind-trace-evidence-backdrop" });
    drawerEl = drawerBackdrop.createEl("aside", { cls: "mind-trace-evidence-drawer", attr: { role: "dialog", "aria-modal": "false", "aria-label": "查看记录依据" } });
    const head = drawerEl.createDiv({ cls: "mind-trace-evidence-head" });
    head.createDiv({ cls: "mind-trace-evidence-kicker", text: "为什么这么写" });
    const close = head.createEl("button", { cls: "mind-trace-evidence-close", text: "关闭", attr: { type: "button", "aria-label": "关闭依据面板" } });
    close.addEventListener("click", closeDrawer);
    close.focus();
    drawerEl.createDiv({ cls: "mind-trace-evidence-copy", text: item.text ?? item.observation ?? "" });
    const list = drawerEl.createDiv({ cls: "mind-trace-evidence-list" });
    if (refs.length === 0 && evidenceIds.length === 0 && counterEvidenceIds.length === 0) {
      for (const date of item.evidenceDates ?? []) {
        const row = list.createDiv({ cls: "mind-trace-evidence-event" });
        row.createEl("time", { text: date, attr: { datetime: date } });
        const openDiary = row.createEl("button", { cls: "mind-trace-evidence-open", text: "打开这天的日记", attr: { type: "button" } });
        openDiary.addEventListener("click", () => options.onOpenEvidenceDate?.(date));
      }
    }
    for (const ref of refs) {
      const resolved = resolveRef(ref);
      const live = resolved?.live ?? null;
      const snapshot = resolved?.snapshot ?? null;
      const liveTrusted = live !== null && (snapshot === null || (live.date === snapshot.date && live.time === snapshot.time && live.title === snapshot.title && live.type === snapshot.type));
      const record = liveTrusted ? live : snapshot;
      if (record === null || record === void 0) continue;
      const row = list.createEl("section", { cls: "mind-trace-evidence-event" });
      const meta = row.createDiv({ cls: "mind-trace-evidence-meta" });
      meta.createEl("time", { text: record.date, attr: { datetime: record.date } });
      if (typeof record.time === "string" && record.time.length > 0) meta.createSpan({ text: record.time.slice(0, 5) });
      row.createDiv({ cls: "mind-trace-evidence-title", text: `${EVENT_TYPE_LABELS[record.type] ?? "事件"}｜${record.title}` });
      if (typeof record.summary === "string" && record.summary.length > 0) row.createDiv({ cls: "mind-trace-evidence-summary", text: record.summary });
      const openDiary = row.createEl("button", { cls: "mind-trace-evidence-open", text: "打开日记", attr: { type: "button" } });
      openDiary.addEventListener("click", () => {
        if (liveTrusted && typeof live.filePath === "string" && live.filePath.length > 0) {
          void options.onOpenEvent?.(live);
        } else {
          options.onOpenEvidenceDate?.(record.date);
        }
      });
    }
    const renderReviewEvidence = (id, counter = false) => {
      const evidence = options.reviewEvidenceProvider?.(id) ?? null;
      const record = reviewEvidenceRecord(id);
      const row = list.createEl("section", { cls: `mind-trace-evidence-event${counter ? " is-counter" : ""}` });
      const meta = row.createDiv({ cls: "mind-trace-evidence-meta" });
      if (record !== null) {
        meta.createEl("time", { text: record.date, attr: { datetime: record.date } });
        if (typeof record.time === "string" && record.time.length > 0) meta.createSpan({ text: record.time.slice(0, 5) });
        row.createDiv({ cls: "mind-trace-evidence-title", text: `${EVENT_TYPE_LABELS[record.type] ?? "事件"}｜${record.title}` });
        row.createDiv({ cls: "mind-trace-evidence-summary", text: record.summary ?? "" });
        const openDiary = row.createEl("button", { cls: "mind-trace-evidence-open", text: "打开日记", attr: { type: "button" } });
        openDiary.addEventListener("click", () => {
          if (typeof record.filePath === "string" && record.filePath.length > 0) void options.onOpenEvent?.(record);
          else options.onOpenEvidenceDate?.(record.date);
        });
      } else if (evidence !== null) {
        meta.createEl("time", { text: evidence.date, attr: { datetime: evidence.date } });
        row.createDiv({ cls: "mind-trace-evidence-title", text: evidence.source === "event" ? "事件证据" : "日报自评" });
        if (typeof evidence.excerpt === "string" && evidence.excerpt.length > 0) row.createDiv({ cls: "mind-trace-evidence-summary", text: evidence.excerpt });
        const openDiary = row.createEl("button", { cls: "mind-trace-evidence-open", text: "打开日记", attr: { type: "button" } });
        openDiary.addEventListener("click", () => {
          if (typeof evidence.filePath === "string" && evidence.filePath.length > 0) {
            void options.onOpenEvent?.({ filePath: evidence.filePath, sessionIndex: evidence.sessionIndex, date: evidence.date });
          } else {
            options.onOpenEvidenceDate?.(evidence.date);
          }
        });
      } else {
        const index = [...evidenceIds, ...counterEvidenceIds].indexOf(id);
        const date = item.evidenceDates?.[Math.max(0, index)] ?? "";
        row.createEl("time", { text: date || "来源已失效", attr: date ? { datetime: date } : {} });
        row.createDiv({ cls: "mind-trace-evidence-empty", text: "这条 Evidence 已失效，请重新生成本周期 Review。" });
        if (date.length > 0) {
          const openDiary = row.createEl("button", { cls: "mind-trace-evidence-open", text: "打开这天的日记", attr: { type: "button" } });
          openDiary.addEventListener("click", () => options.onOpenEvidenceDate?.(date));
        }
      }
    };
    if (evidenceIds.length > 0) list.createDiv({ cls: "mind-trace-evidence-support-heading", text: "支持记录" });
    evidenceIds.forEach((id) => renderReviewEvidence(id));
    if (counterEvidenceIds.length > 0) {
      list.createDiv({ cls: "mind-trace-evidence-counter-heading", text: "也存在不完全一致的记录" });
      counterEvidenceIds.forEach((id) => renderReviewEvidence(id, true));
    }
    if (refs.length > 0 && list.children.length === 0) {
      list.createEl("p", { cls: "mind-trace-evidence-empty", text: "对应事件快照暂时不可用；可以在事件图谱中查看，或重新生成这份回顾。" });
    }
    drawerBackdrop.addEventListener("click", (event) => {
      if (event.target === drawerBackdrop) closeDrawer();
    });
    drawerEl.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeDrawer();
    });
  }
  const renderDateChips = (host, dates) => {
    if (!Array.isArray(dates) || dates.length === 0) return;
    const chips = host.createDiv({ cls: "mind-trace-narrative-dates" });
    for (const date of dates) {
      renderRecordDate(chips, date, report, options, "mind-trace-narrative-date");
    }
  };
  const renderEvidenceToggle = (host, item) => {
    if ((item.eventRefs?.length ?? 0) > 0 || (item.evidenceIds?.length ?? 0) > 0 || (item.counterEvidenceIds?.length ?? 0) > 0) {
      const button = host.createEl("button", { cls: "mind-trace-narrative-evidence-toggle", text: "查看记录", attr: { type: "button", "aria-haspopup": "dialog" } });
      button.addEventListener("click", () => openDrawer(item, button));
    }
  };
  const renderReviewFeedback = (host, item, kind) => {
    if (typeof options.onReviewFeedback !== "function") return;
    const feedback = options.reviewFeedbackProvider?.(kind, item.id) ?? null;
    const actions = host.createDiv({ cls: "mind-trace-review-feedback", attr: { role: "group", "aria-label": "校准这条 Review" } });
    const status = actions.createSpan({ cls: "mind-trace-review-feedback-status", attr: { "aria-live": "polite" } });
    const values = [["confirmed", "是的，我也感觉到了"], ["uncertain", "还不确定"], ["rejected", "不太符合我的感受"]];
    for (const [value, label] of values) {
      const button = actions.createEl("button", { cls: `mind-trace-review-feedback-button${feedback?.value === value ? " is-selected" : ""}`, text: label, attr: { type: "button", "aria-pressed": String(feedback?.value === value) } });
      button.addEventListener("click", async () => {
        for (const action of actions.querySelectorAll("button")) action.disabled = true;
        actions.setAttribute("aria-busy", "true");
        status.textContent = "正在保存…";
        try {
          await options.onReviewFeedback(kind, item.id, value);
        } catch (error) {
          status.textContent = `保存失败：${errorMessage(error)}`;
          for (const action of actions.querySelectorAll("button")) action.disabled = false;
        } finally {
          actions.removeAttribute("aria-busy");
        }
      });
    }
  };
  const sectionHeading = (section, title, label) => {
    const heading = section.createDiv({ cls: "mind-trace-card-heading" });
    heading.createEl("h2", { cls: "mind-trace-card-title", text: title });
    if (!monthly) heading.createSpan({ text: label });
  };
  const comparisonLabel = monthly ? report.periodStatus === "partial" ? "上月同期" : "上月" : "前一周";
  const renderMetricCards = (host) => {
    const metricGrid = host.createDiv({ cls: "mind-trace-rating-comparison-grid" });
    for (const metric of report.metrics ?? []) {
      const card = metricGrid.createEl("section", { cls: `mind-trace-rating-comparison-card mind-trace-rating-comparison-${metric.key} mind-trace-weekly-metric-card` });
      const cardHeading = card.createDiv({ cls: "mind-trace-rating-card-heading" });
      cardHeading.createDiv({ cls: "mind-trace-rating-card-title", text: metric.label });
      cardHeading.createSpan({ cls: `mind-trace-rating-difference ${weeklyMetricDeltaClass(metric)}`, text: metric.delta === "—" ? "暂无对照" : `较${comparisonLabel} ${metric.delta}` });
      const value = card.createDiv({ cls: "mind-trace-weekly-metric-value" });
      value.createEl("output", { text: metric.current });
      value.createSpan({ text: metric.current === "—" ? "" : "/ 5" });
      renderWeeklyMetricScale(card, metric);
    }
  };
  const weeklyHeatClass = (metric, score) => {
    if (typeof score !== "number" || !Number.isFinite(score)) return "is-empty";
    if (score >= 2.5 && score <= 3.5) return "is-neutral";
    const positive = metric === "stress" ? score < 2.5 : score > 3.5;
    return positive ? "is-positive" : "is-negative";
  };
  const fold = shell.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-report-hero mind-trace-weekly-fold mind-trace-narrative-fold" });
  if (monthly) {
    fold.createEl("p", { cls: "mind-trace-saved-copy mind-trace-weekly-summary", text: report.summary });
  } else {
    fold.addClass("mind-trace-week-overview");
    const overviewTop = fold.createDiv({ cls: "mind-trace-week-overview-top" });
    const foldBody = overviewTop.createDiv({ cls: "mind-trace-weekly-fold-body mind-trace-week-overview-summary" });
    foldBody.createDiv({ cls: "mind-trace-diary-kicker", text: "时间回看 · 概览" });
    foldBody.createDiv({ cls: "mind-trace-card-title mind-trace-diary-title", text: "这一周是怎样度过的" });
    foldBody.createDiv({ cls: "mind-trace-saved-copy mind-trace-weekly-summary", text: report.summary });
    const overviewIndex = foldBody.createDiv({ cls: "mind-trace-weekly-overview-index", attr: { role: "list", "aria-label": "本周回顾索引" } });
    overviewIndex.createSpan({ text: `${report.moments?.length ?? 0} 个片段` });
    overviewIndex.createSpan({ text: `${report.continuities?.length ?? 0} 件持续出现` });
    overviewIndex.createSpan({ text: `${report.contrasts?.length ?? 0} 处变化` });
    overviewIndex.createSpan({ text: `${report.callbacks?.length ?? 0} 件有了后续` });
    overviewIndex.createSpan({ text: `${report.openEnds?.length ?? 0} 件还没有结束` });

    const metricPanel = overviewTop.createEl("section", { cls: "mind-trace-week-overview-metrics", attr: { "aria-label": "这一周状态如何移动" } });
    renderMetricCards(metricPanel);
    if (Array.isArray(report.compareHighlights) && report.compareHighlights.length > 0) {
      const comparison = metricPanel.createDiv({ cls: "mind-trace-week-overview-comparison" });
      comparison.createDiv({ cls: "mind-trace-week-overview-comparison-title", text: "与上周相比" });
      const highlights = comparison.createEl("ul");
      for (const item of report.compareHighlights.slice(0, 2)) highlights.createEl("li", { text: item.text });
    }

    const daily = fold.createEl("section", { cls: "mind-trace-week-daily-state" });
    const dailyHeading = daily.createDiv({ cls: "mind-trace-week-daily-state-heading" });
    dailyHeading.createDiv({ cls: "mind-trace-card-title", text: "每日状态一览" });
    dailyHeading.createSpan({ text: "心情 · 精力 · 压力" });
    const viewport = daily.createDiv({ cls: "mind-trace-week-daily-state-viewport" });
    const matrix = viewport.createDiv({ cls: "mind-trace-week-daily-state-matrix", attr: { role: "table", "aria-label": "每日心情、精力和压力状态" } });
    const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
    const canOpenEvidenceDate = typeof options.onOpenEvidenceDate === "function";
    const days = Array.isArray(report.dailyTrend) ? report.dailyTrend : [];
    const headerRow = matrix.createDiv({ cls: "mind-trace-week-daily-state-row is-header", attr: { role: "row" } });
    headerRow.createDiv({ cls: "mind-trace-week-daily-state-corner", attr: { role: "columnheader", "aria-label": "状态属性" } });
    for (const day of days) {
      const parsedDate = parseLocalDate(day.date);
      if (parsedDate === null) continue;
      const dateLabel = `${String(parsedDate.getMonth() + 1).padStart(2, "0")}/${String(parsedDate.getDate()).padStart(2, "0")}`;
      const ariaLabel = `周${weekdays[parsedDate.getDay()]} ${dateLabel}`;
      const header = headerRow.createDiv({ cls: "mind-trace-week-daily-state-date", attr: { role: "columnheader" } });
      const dateControl = canOpenEvidenceDate ? header.createEl("button", { attr: { type: "button", "aria-label": `打开${ariaLabel}的日记`, title: day.date } }) : header.createDiv({ attr: { title: day.date } });
      dateControl.createSpan({ text: `周${weekdays[parsedDate.getDay()]}` });
      dateControl.createEl("time", { text: dateLabel, attr: { datetime: day.date } });
      if (canOpenEvidenceDate) dateControl.addEventListener("click", () => options.onOpenEvidenceDate(day.date));
    }
    for (const [key, label, icon] of [["mood", "心情", "heart"], ["energy", "精力", "zap"], ["stress", "压力", "activity"]]) {
      const row = matrix.createDiv({ cls: `mind-trace-week-daily-state-row is-${key}`, attr: { role: "row" } });
      const rowHeader = row.createDiv({ cls: "mind-trace-week-daily-state-label", attr: { role: "rowheader" } });
      const rowIcon = rowHeader.createSpan({ attr: { "aria-hidden": "true" } });
      (0, obsidian.setIcon)(rowIcon, icon);
      rowHeader.createSpan({ text: label });
      for (const day of days) {
        if (parseLocalDate(day.date) === null) continue;
        const score = day[key];
        const hasValue = typeof score === "number" && Number.isFinite(score);
        row.createDiv({ cls: `mind-trace-week-daily-state-cell ${weeklyHeatClass(key, score)}`, text: hasValue ? score.toFixed(1) : "—", attr: { role: "cell", "aria-label": `${day.date} ${label}${hasValue ? ` ${score.toFixed(1)} / 5` : "无数据"}` } });
      }
    }
  }
  const insightGrid = shell.createDiv({ cls: "mind-trace-report-insight-grid" });
  if (monthly) {
    const metricsSection = insightGrid.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-rating-comparison mind-trace-weekly-metrics mind-trace-narrative-metrics" });
    const metricsHeading = metricsSection.createDiv({ cls: "mind-trace-rating-comparison-heading" });
    const metricsCopy = metricsHeading.createDiv();
    metricsCopy.createDiv({ cls: "mind-trace-section-kicker", text: `状态节奏 · ${comparisonLabel}` });
    metricsCopy.createDiv({ cls: "mind-trace-rating-comparison-title", text: "一个月，状态如何移动", attr: { role: "heading", "aria-level": "2" } });
    metricsCopy.createEl("p", { text: `数值来自日记自评的本地统计，不由模型估算；变化量用${comparisonLabel}作对照。` });
    renderMetricCards(metricsSection);
  }
  if (monthly) {
    const compare = insightGrid.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-review-comparison" });
    sectionHeading(compare, "与上月相比", "本地比较 · 只展示轻量变化");
    const rows = compare.createDiv({ cls: "mind-trace-review-comparison-rows", attr: { role: "list" } });
    for (const metric of report.metrics ?? []) {
      const delta = metric.delta === "—" ? null : Number.parseFloat(metric.delta);
      const direction = delta === null || !Number.isFinite(delta) || Math.abs(delta) < 0.05 ? "接近" : delta > 0 ? "上升" : "下降";
      const row = rows.createDiv({ cls: "mind-trace-review-comparison-row", attr: { role: "listitem" } });
      row.createSpan({ text: metric.label });
      row.createEl("strong", { text: direction });
      row.createSpan({ text: metric.delta === "—" ? "记录不足" : metric.delta });
    }
    if (Array.isArray(report.compareHighlights) && report.compareHighlights.length > 0) {
      const highlights = compare.createEl("ul", { cls: "mind-trace-review-comparison-highlights" });
      for (const item of report.compareHighlights.slice(0, 2)) highlights.createEl("li", { text: item.text });
    }
  }
  if (report.topicPulse !== null && report.topicPulse !== void 0) {
    const pulse = report.topicPulse;
    const trendLabels = { new: "本期新出现", rising: "展开增多", steady: "持续出现", cooling: "展开减少", returning: "再次出现" };
    const trendLabel = trendLabels[pulse.trend] ?? "持续出现";
    if (monthly) {
      const section = insightGrid.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-topic-pulse" });
      sectionHeading(section, pulse.title, "话题脉搏 · 本期多次展开");
      section.createDiv({ cls: "mind-trace-saved-copy", text: pulse.summary });
      section.createDiv({ cls: "mind-trace-narrative-dates", text: `${trendLabel} · 本期 ${pulse.currentMentionDays} 天 · 上期 ${pulse.previousMentionDays} 天` });
      if (Array.isArray(pulse.keyPoints) && pulse.keyPoints.length > 0) {
        const list = section.createEl("ul");
        for (const point of pulse.keyPoints.slice(0, 3)) {
          const item = list.createEl("li");
          item.createSpan({ text: point.text });
          renderEvidenceToggle(item, point);
        }
      }
      const suggestion = section.createDiv();
      suggestion.createEl("strong", { text: "可以轻量试试" });
      suggestion.createDiv({ cls: "mind-trace-saved-copy", text: pulse.suggestion.text });
      renderEvidenceToggle(suggestion, pulse.suggestion);
    } else {
      const section = insightGrid.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-topic-pulse mind-trace-topic-pulse-feature" });
      const overview = section.createDiv({ cls: "mind-trace-topic-pulse-overview" });
      const badges = overview.createDiv({ cls: "mind-trace-topic-pulse-badges" });
      const pulseBadge = badges.createDiv({ cls: "mind-trace-topic-pulse-badge is-primary" });
      const pulseBadgeIcon = pulseBadge.createSpan({ attr: { "aria-hidden": "true" } });
      (0, obsidian.setIcon)(pulseBadgeIcon, "audio-waveform");
      pulseBadge.createSpan({ text: "话题脉搏" });
      badges.createDiv({ cls: "mind-trace-topic-pulse-badge", text: trendLabel });
      overview.createEl("h2", { cls: "mind-trace-topic-pulse-title", text: pulse.title });
      overview.createSpan({ cls: "mind-trace-topic-pulse-accent", attr: { "aria-hidden": "true" } });
      overview.createDiv({ cls: "mind-trace-saved-copy mind-trace-topic-pulse-summary", text: pulse.summary });
      const stats = overview.createDiv({ cls: "mind-trace-topic-pulse-stats", attr: { role: "list", "aria-label": "话题出现统计" } });
      for (const [icon, label] of [["audio-waveform", trendLabel], ["calendar-days", `本期 ${pulse.currentMentionDays} 天`], ["calendar-range", `上期 ${pulse.previousMentionDays} 天`]]) {
        const stat = stats.createDiv({ cls: "mind-trace-topic-pulse-stat", attr: { role: "listitem" } });
        const statIcon = stat.createSpan({ attr: { "aria-hidden": "true" } });
        (0, obsidian.setIcon)(statIcon, icon);
        stat.createSpan({ text: label });
      }

      const detail = section.createDiv({ cls: "mind-trace-topic-pulse-detail" });
      if (Array.isArray(pulse.keyPoints) && pulse.keyPoints.length > 0) {
        const evidenceHeading = detail.createDiv({ cls: "mind-trace-topic-pulse-evidence-heading" });
        evidenceHeading.createSpan({ cls: "mind-trace-topic-pulse-heading-dot", attr: { "aria-hidden": "true" } });
        evidenceHeading.createEl("h3", { text: "证据脉搏" });
        evidenceHeading.createSpan({ text: "（典型片段）" });
        const list = detail.createDiv({ cls: "mind-trace-topic-pulse-evidence-list", attr: { role: "list" } });
        for (const point of pulse.keyPoints.slice(0, 3)) {
          const item = list.createDiv({ cls: "mind-trace-topic-pulse-evidence-item", attr: { role: "listitem" } });
          item.createSpan({ cls: "mind-trace-topic-pulse-evidence-dot", attr: { "aria-hidden": "true" } });
          item.createDiv({ cls: "mind-trace-saved-copy mind-trace-topic-pulse-evidence-copy", text: point.text });
          const actions = item.createDiv({ cls: "mind-trace-topic-pulse-evidence-actions" });
          renderEvidenceToggle(actions, point);
        }
      }

      const suggestion = detail.createDiv({ cls: "mind-trace-topic-pulse-suggestion" });
      const suggestionIcon = suggestion.createSpan({ cls: "mind-trace-topic-pulse-suggestion-icon", attr: { "aria-hidden": "true" } });
      (0, obsidian.setIcon)(suggestionIcon, "rocket");
      const suggestionCopy = suggestion.createDiv({ cls: "mind-trace-topic-pulse-suggestion-copy" });
      suggestionCopy.createEl("strong", { text: "可以轻量试试" });
      suggestionCopy.createDiv({ cls: "mind-trace-saved-copy", text: pulse.suggestion.text });
      const suggestionActions = suggestion.createDiv({ cls: "mind-trace-topic-pulse-suggestion-actions" });
      renderEvidenceToggle(suggestionActions, pulse.suggestion);
    }
  }
  if (monthly && Array.isArray(report.weekStats)) {
    const rhythm = insightGrid.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-monthly-rhythm mind-trace-narrative-monthly-rhythm" });
    sectionHeading(rhythm, "月内节奏", "自然周轴 · 本地统计");
    const axis = rhythm.createDiv({ cls: "mind-trace-monthly-rhythm-axis", attr: { role: "list", "aria-label": "月度节律轴" } });
    for (const week of report.weekStats) {
      const item = axis.createDiv({ cls: "mind-trace-monthly-rhythm-week", attr: { role: "listitem" } });
      item.createDiv({ cls: "mind-trace-monthly-rhythm-label", text: `${week.startLabel ?? week.start?.slice(5) ?? ""}–${week.endLabel ?? week.end?.slice(5) ?? ""}` });
      const bars = item.createDiv({ cls: "mind-trace-monthly-rhythm-bars" });
      for (const [key, label] of [["mood", "心"], ["energy", "精"], ["stress", "压"]]) {
        const score = week[key];
        const bar = bars.createDiv({ cls: `mind-trace-monthly-rhythm-bar is-${key}`, attr: { title: `${label} ${score === null ? "无数据" : Number(score).toFixed(1)}` } });
        bar.setCssProps({ "--mind-trace-rhythm-value": score === null ? "0" : String(score) });
      }
      item.createDiv({ cls: "mind-trace-monthly-rhythm-meta", text: `${week.days} 天日记` });
    }
  }
  if (insightGrid.childElementCount === 0) insightGrid.remove();
  const story = shell.createEl("section", { cls: "mind-trace-report-story" });
  if (monthly) {
    const stats = shell.createEl("details", { cls: "mind-trace-period-details" });
    stats.createEl("summary", { text: "本月状态与节奏" });
    stats.append(insightGrid);
  } else {
    story.addClass("mind-trace-week-story-grid");
  }
  if (monthly && Array.isArray(report.arc) && report.arc.length > 0) {
    const arcSection = story.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-narrative-arc" });
    sectionHeading(arcSection, report.contentDesign === 2 ? "几件事，走到了这里" : "这个月是怎样展开的", report.contentDesign === 2 ? "起点、经过与月末已知状态" : "月初 → 月中 → 月末");
    const timeline = arcSection.createDiv({ cls: "mind-trace-narrative-arc-timeline" });
    report.arc.forEach((segment, index) => {
      const node = timeline.createDiv({ cls: "mind-trace-narrative-arc-node" });
      const rail = node.createDiv({ cls: "mind-trace-narrative-arc-rail", attr: { "aria-hidden": "true" } });
      rail.createSpan({ cls: "mind-trace-narrative-arc-dot" });
      const body = node.createDiv({ cls: "mind-trace-narrative-arc-body" });
      body.createDiv({ cls: "mind-trace-narrative-arc-label", text: segment.label });
      if (segment.prior) {
        const prior = body.createEl("aside", { cls: "mind-trace-period-prior", attr: { "aria-label": "此前的记录" } });
        checkedPassage(prior, segment, report, options, segment.label, () => {
          prior.createEl("p", { text: segment.prior.text });
        }, host => renderDateChips(host, [segment.prior.date]), false);
      }
      body.createDiv({ cls: "mind-trace-saved-copy", text: segment.observation });
      const foot = body.createDiv({ cls: "mind-trace-narrative-item-foot" });
      renderDateChips(foot, segment.evidenceDates);
      renderEvidenceToggle(foot, segment);
    });
    if (report.arc.length > 1) timeline.classList.add("is-multi");
  }
  if (Array.isArray(report.moments) && report.moments.length > 0) {
    const section = story.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-narrative-moments" });
    sectionHeading(section, report.contentDesign === 2 ? "想留住的片段" : monthly ? "值得记住的几个片段" : "这一周的几个片段", "值得重新看到");
    const list = section.createDiv({ cls: "mind-trace-narrative-moments-list" });
    for (const item of report.moments) {
      const row = list.createDiv({ cls: "mind-trace-narrative-moment-row" });
      const copy = row.createDiv({ cls: "mind-trace-narrative-moment-copy" });
      copy.createDiv({ cls: "mind-trace-saved-copy", text: stripWeeklyInlineMarkdown(item.text) });
      if (typeof item.quote === "string" && item.quote.length > 0) copy.createDiv({ cls: "mind-trace-narrative-quote", text: `“${item.quote}”` });
      const foot = row.createDiv({ cls: "mind-trace-narrative-item-foot" });
      renderDateChips(foot, item.evidenceDates);
      renderEvidenceToggle(foot, item);
    }
  }
  if (Array.isArray(report.continuities) && report.continuities.length > 0) {
    const section = story.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-narrative-continuities" });
    sectionHeading(section, monthly ? "持续存在于生活里的东西" : "最近持续出现", "只描述出现方式");
    const list = section.createDiv({ cls: "mind-trace-narrative-continuity-list" });
    for (const item of report.continuities) {
      const row = list.createDiv({ cls: "mind-trace-narrative-continuity-row" });
      row.createSpan({ cls: "mind-trace-narrative-presence-glyph", text: narrativePresenceGlyph(item.presence), attr: { title: REVIEW_PRESENCE_LABELS[item.presence] ?? item.presence, "aria-hidden": "true" } });
      const copy = row.createDiv({ cls: "mind-trace-narrative-continuity-copy" });
      const head = copy.createDiv({ cls: "mind-trace-narrative-continuity-head" });
      head.createEl("strong", { text: `${REVIEW_CONTINUITY_KIND_LABELS[item.kind] ?? "其他"}｜${item.name}` });
      head.createSpan({ cls: "mind-trace-narrative-presence-label", text: REVIEW_PRESENCE_LABELS[item.presence] ?? item.presence });
      copy.createDiv({ cls: "mind-trace-saved-copy", text: item.observation });
      const foot = copy.createDiv({ cls: "mind-trace-narrative-item-foot" });
      renderDateChips(foot, item.evidenceDates);
      renderEvidenceToggle(foot, item);
    }
  }
  const shifts = monthly ? report.shifts : report.contrasts;
  if (Array.isArray(shifts) && shifts.length > 0) {
    const section = story.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-narrative-contrasts" });
    sectionHeading(section, monthly ? "这个月发生的转向" : "这一周发生的几个变化", "只对照时间差异");
    const list = section.createDiv({ cls: "mind-trace-narrative-contrast-list" });
    for (const item of shifts) {
      const row = list.createDiv({ cls: "mind-trace-narrative-contrast-row" });
      const copy = row.createDiv({ cls: "mind-trace-narrative-contrast-copy" });
      copy.createEl("strong", { cls: "mind-trace-narrative-contrast-subject", text: item.subject });
      copy.createDiv({ cls: "mind-trace-saved-copy", text: item.observation });
      const pair = copy.createDiv({ cls: "mind-trace-narrative-contrast-pair" });
      const before = pair.createDiv({ cls: "mind-trace-narrative-contrast-before" });
      before.createSpan({ text: "之前" });
      before.createDiv({ cls: "mind-trace-saved-copy", text: item.before || "—" });
      const after = pair.createDiv({ cls: "mind-trace-narrative-contrast-after" });
      after.createSpan({ text: "后来" });
      after.createDiv({ cls: "mind-trace-saved-copy", text: item.now || "—" });
      const foot = copy.createDiv({ cls: "mind-trace-narrative-item-foot" });
      renderDateChips(foot, item.evidenceDates);
      renderEvidenceToggle(foot, item);
    }
  }
  const reviewChanges = Array.isArray(report.lightChanges) ? report.lightChanges : [];
  if (reviewChanges.length > 0) {
    const section = story.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-review-light-changes" });
    sectionHeading(section, monthly ? "本月的新变化" : "本周的新变化", "轻量、可回看的变化");
    const list = section.createDiv({ cls: "mind-trace-review-item-list" });
    for (const item of reviewChanges) {
      const row = list.createDiv({ cls: "mind-trace-review-item-row" });
      row.createDiv({ cls: "mind-trace-saved-copy", text: stripWeeklyInlineMarkdown(item.text) ?? item.statement ?? "" });
      const foot = row.createDiv({ cls: "mind-trace-narrative-item-foot" });
      renderDateChips(foot, item.evidenceDates);
      renderEvidenceToggle(foot, item);
      renderReviewFeedback(foot, item, "light-change");
    }
  }
  const reviewObservations = Array.isArray(report.observations) ? report.observations : [];
  if (reviewObservations.length > 0) {
    const section = story.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-review-observations" });
    sectionHeading(section, monthly ? "本月值得留意的观察" : "值得留意的观察", "仍可由你校准");
    const list = section.createDiv({ cls: "mind-trace-review-item-list" });
    for (const item of reviewObservations) {
      const row = list.createDiv({ cls: "mind-trace-review-item-row" });
      row.createDiv({ cls: "mind-trace-saved-copy", text: stripWeeklyInlineMarkdown(item.text) ?? item.statement ?? "" });
      const foot = row.createDiv({ cls: "mind-trace-narrative-item-foot" });
      renderDateChips(foot, item.evidenceDates);
      renderEvidenceToggle(foot, item);
      renderReviewFeedback(foot, item, "observation");
    }
  }
  if (Array.isArray(report.callbacks) && report.callbacks.length > 0) {
    const section = story.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-narrative-callbacks" });
    sectionHeading(section, "有了后续", "过去的事情，本期有了下文");
    const list = section.createDiv({ cls: "mind-trace-narrative-callback-list" });
    for (const item of report.callbacks) {
      const row = list.createDiv({ cls: "mind-trace-narrative-callback-row" });
      const copy = row.createDiv({ cls: "mind-trace-narrative-callback-copy" });
      copy.createDiv({ cls: "mind-trace-saved-copy", text: stripWeeklyInlineMarkdown(item.text) });
      const pair = copy.createDiv({ cls: "mind-trace-narrative-callback-pair" });
      const previous = pair.createDiv({ cls: "mind-trace-narrative-callback-previous" });
      previous.createSpan({ text: "上次" });
      renderDateChips(previous, item.previousEvidenceDates ?? []);
      const current = pair.createDiv({ cls: "mind-trace-narrative-callback-current" });
      current.createSpan({ text: "这次" });
      renderDateChips(current, item.currentEvidenceDates ?? []);
      renderEvidenceToggle(current, item);
    }
  }
  if (Array.isArray(report.openEnds) && report.openEnds.length > 0) {
    const section = story.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-narrative-openends" });
    sectionHeading(section, monthly ? (report.contentDesign === 2 ? "进入下个月" : "还留到现在的事情") : "还没有结束", "只保留用户明确表达过的");
    const list = section.createDiv({ cls: "mind-trace-narrative-openend-list" });
    for (const item of report.openEnds) {
      const row = list.createDiv({ cls: "mind-trace-narrative-openend-row" });
      row.createSpan({ cls: "mind-trace-narrative-openend-status", text: REVIEW_OPEN_END_STATUS_LABELS[item.status] ?? "待确认" });
      const copy = row.createDiv({ cls: "mind-trace-narrative-openend-copy" });
      copy.createDiv({ cls: "mind-trace-saved-copy", text: stripWeeklyInlineMarkdown(item.text) });
      const foot = copy.createDiv({ cls: "mind-trace-narrative-item-foot" });
      renderDateChips(foot, item.evidenceDates);
      renderEvidenceToggle(foot, item);
    }
  }
  if (monthly && report.noticings?.length) {
    const section = story.createEl("section", { cls: "mind-trace-editor-card mind-trace-report-card mind-trace-month-noticings" });
    sectionHeading(section, report.contentDesign === 2 ? "现在回头看" : "这个月渐渐看见的事", "跨周核对，保留例外和不确定");
    for (const item of report.noticings) {
      const row = section.createEl("aside", { cls: "mind-trace-narrative-item mind-trace-period-observation" });
      checkedPassage(row, item, report, options, "", () => {
        row.createEl("p", { text: item.text });
        if (item.explanation) row.createEl("p", { text: `可能的解释：${item.explanation}` });
        if (item.alternative) row.createEl("p", { text: `其他解释与例外：${item.alternative}` });
        if (item.uncertainty) row.createEl("p", { text: `仍不确定：${item.uncertainty}` });
      }, host => renderDateChips(host, evidenceDays(item)));
    }
  }
  if (monthly) {
    const contents = shell.createEl("details", { cls: "mind-trace-period-contents" });
    contents.createEl("summary", { text: "本月目录" });
    const nav = contents.createEl("nav", { attr: { "aria-label": "月记阅读目录" } });
    shell.insertBefore(contents, story);
    const chapters = [
      [".mind-trace-narrative-arc", "月内发展"], [".mind-trace-narrative-continuities", "持续的事情"],
      [".mind-trace-narrative-contrasts", "发生的转向"], [".mind-trace-narrative-callbacks", "有了后续"],
      [".mind-trace-narrative-openends", "仍未结束"], [".mind-trace-narrative-moments", "生活片段"],
      [".mind-trace-month-noticings", "渐渐看见"], [".mind-trace-review-light-changes", "其他变化"], [".mind-trace-review-observations", "值得留意"]
    ];
    if (report.contentDesign === 2) {
      chapters.splice(0, chapters.length, ...monthSections.map(({ selector, title }) => [selector, title]));
    }
    for (const [selector, label] of chapters) {
      const section = story.querySelector(selector);
      if (!section) continue;
      story.append(section);
      chapterLink(nav, label, section);
    }
    if (nav.childElementCount < 2) contents.remove();
    const sources = story.createEl("details", { cls: "mind-trace-review-extras" });
    sources.createEl("summary", { text: "回到这份月记引用的日记" });
    const items = [report.arc, report.moments, report.continuities, report.shifts, report.callbacks, report.openEnds, report.lightChanges, report.observations, report.noticings].flatMap((items) => items ?? []);
    const dates = [...new Set(items.flatMap((item) => [...(item.evidenceDates ?? []), ...(item.previousEvidenceDates ?? []), ...(item.currentEvidenceDates ?? []), ...(item.prior?.date ? [item.prior.date] : [])]))].sort();
    sources.createEl("p", { text: "每个日期都可以回到原日记；这里列出正文引用的日期，不代表全部记录。" });
    renderDateChips(sources, dates);
    if (!dates.length) sources.remove();
  }
  const eventDetails = shell.createEl("details", { cls: "mind-trace-period-details" });
  eventDetails.createEl("summary", { text: monthly ? "本月事件图谱与记录" : "本周事件图谱与记录" });
  eventDetails.addEventListener("toggle", () => {
    if (eventDetails.open) options.onAppendixOpen?.();
  });
  const eventHost = eventDetails.createDiv({ cls: "mind-trace-narrative-event-host mind-trace-report-event-host" });
  renderWeeklyEventCenter(eventHost, report, { ...options, reportType: monthly ? "monthly" : "weekly", scope: monthly ? "本月" : "本周", eventLimit: monthly ? options.monthlyGraphEventLimit ?? 100 : options.weeklyGraphEventLimit ?? 20 });
  if (report.truncated) shell.createEl("p", { cls: "mind-trace-weekly-truncated", text: `${monthly ? "本月" : "本周"}日记较长，AI 整理使用了截取后的事实摘录。` });
}

function renderSavedWeeklyNarrative(container, report, options: any = {}) {
  container.empty();
  container.addClass("mind-trace-surface", "mind-trace-view", "mind-trace-saved-weekly-report", "mind-trace-saved-weekly-report-v7");
  const appendIcon = (host, name, cls = "mind-trace-weekly-story-icon") => {
    const icon = host.createSpan({ cls, attr: { "aria-hidden": "true" } });
    (0, obsidian.setIcon)(icon, name);
    return icon;
  };
  const actionButton = (host, label, icon, cls = "") => {
    const button = host.createEl("button", { cls, attr: { type: "button" } });
    appendIcon(button, icon);
    button.createSpan({ text: label });
    return button;
  };
  const subheading = (host, label, icon) => {
    const heading = host.createDiv({ cls: "mind-trace-weekly-story-subsection-title" });
    appendIcon(heading, icon);
    heading.createSpan({ text: label });
    return heading;
  };
  const appendStateTracks = (host, metricDefinitions) => {
    const days = Array.isArray(report.dailyTrend) ? report.dailyTrend : [];
    const definitions = metricDefinitions.filter((metric) => typeof metric?.key === "string");
    if (definitions.length === 0) return;
    const width = 720;
    const height = 52;
    const insetX = 7;
    const insetY = 6;
    const denominator = Math.max(days.length - 1, 1);
    const document = host.ownerDocument;
    const header = host.createDiv({ cls: "mind-trace-weekly-story-state-header" });
    const heading = header.createDiv({ cls: "mind-trace-weekly-story-state-heading" });
    appendIcon(heading, "chart-spline", "mind-trace-weekly-story-meta-icon");
    heading.createSpan({ text: "本周状态" });
    header.createEl("small", { text: days.length > 0 ? "每日评分 · 1–5" : "本周暂无每日评分" });
    const body = host.createDiv({ cls: "mind-trace-weekly-story-state-body" });
    for (const metric of definitions) {
      const row = body.createDiv({
        cls: `mind-trace-weekly-story-state-row is-${metric.key}`,
        attr: { "aria-label": `${metric.label}平均 ${metric.current}/5，${metric.delta === "—" ? "暂无上周对照" : `较上周 ${metric.delta}`}` }
      });
      const identity = row.createDiv({ cls: "mind-trace-weekly-story-state-identity" });
      appendIcon(identity, metricIcons[metric.key] ?? "activity", "mind-trace-weekly-story-state-icon");
      identity.createSpan({ text: metric.label });
      const summary = row.createDiv({ cls: "mind-trace-weekly-story-state-summary" });
      const value = summary.createDiv({ cls: "mind-trace-weekly-story-state-value" });
      value.createEl("strong", { text: metric.current });
      value.createSpan({ text: "/ 5" });
      summary.createEl("small", {
        cls: "mind-trace-weekly-story-state-delta",
        text: metric.delta === "—" ? "暂无对照" : `较上周 ${metric.delta}`
      });
      const plot = row.createDiv({ cls: "mind-trace-weekly-story-state-plot" });
      if (days.length === 0) {
        plot.createSpan({ cls: "mind-trace-weekly-story-state-empty", text: "暂无每日记录" });
        continue;
      }
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.classList.add("mind-trace-weekly-story-state-sparkline");
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("role", "img");
      const samples = days.map((day, index) => ({ date: day?.date, index, value: day?.[metric.key] }));
      const validSamples = samples.filter((sample): sample is { date: string; index: number; value: number } =>
        typeof sample.date === "string" && typeof sample.value === "number" && Number.isFinite(sample.value));
      svg.setAttribute("aria-label", `${metric.label}每日评分：${validSamples.map((sample) => `${sample.date.slice(5).replace("-", "/")} ${sample.value}`).join("，") || "暂无"}`);
      for (const level of [1, 3, 5]) {
        const normalized = (level - 1) / 4;
        const y = height - insetY - normalized * (height - insetY * 2);
        const guide = document.createElementNS("http://www.w3.org/2000/svg", "line");
        guide.classList.add("mind-trace-weekly-story-state-guide");
        guide.setAttribute("x1", String(insetX));
        guide.setAttribute("x2", String(width - insetX));
        guide.setAttribute("y1", y.toFixed(1));
        guide.setAttribute("y2", y.toFixed(1));
        guide.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(guide);
      }
      const coordinates = validSamples.map((sample) => {
        const x = insetX + (sample.index / denominator) * (width - insetX * 2);
        const normalized = (Math.min(Math.max(sample.value, 1), 5) - 1) / 4;
        const y = height - insetY - normalized * (height - insetY * 2);
        return { ...sample, x, y };
      });
      let segment: typeof coordinates = [];
      const appendSegment = () => {
        if (segment.length > 1) {
          const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
          line.classList.add("mind-trace-weekly-story-state-line");
          line.setAttribute("points", segment.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "));
          line.setAttribute("vector-effect", "non-scaling-stroke");
          svg.appendChild(line);
        }
        segment = [];
      };
      for (const sample of samples) {
        const coordinate = coordinates.find((item) => item.index === sample.index);
        if (coordinate === void 0) appendSegment();
        else segment.push(coordinate);
      }
      appendSegment();
      const latestIndex = coordinates.at(-1)?.index ?? -1;
      for (const sample of coordinates) {
        const point = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        point.classList.add("mind-trace-weekly-story-state-point");
        if (sample.index === latestIndex) point.classList.add("is-latest");
        point.setAttribute("cx", sample.x.toFixed(1));
        point.setAttribute("cy", sample.y.toFixed(1));
        point.setAttribute("r", "3");
        point.setAttribute("vector-effect", "non-scaling-stroke");
        const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
        title.textContent = `${sample.date.slice(5).replace("-", "/")} · ${metric.label} ${sample.value}`;
        point.appendChild(title);
        svg.appendChild(point);
      }
      plot.appendChild(svg);
    }
    if (days.length === 0) return;
    const dateRow = body.createDiv({ cls: "mind-trace-weekly-story-state-date-row" });
    const dayList = dateRow.createDiv({ cls: "mind-trace-weekly-story-state-day-list", attr: { "aria-label": "每日状态对应日期" } });
    for (const day of days.filter((candidate) => typeof candidate?.date === "string")) {
      const dateLabel = day.date.slice(5).replace("-", "/");
      const item = options.onOpenEvidenceDate
        ? dayList.createEl("button", {
          cls: "mind-trace-weekly-story-state-day",
          attr: { type: "button", title: `打开 ${day.date} 的日记`, "aria-label": `打开 ${day.date} 的日记` }
        })
        : dayList.createSpan({ cls: "mind-trace-weekly-story-state-day", attr: { title: day.date } });
      item.createSpan({ cls: "mind-trace-weekly-story-state-day-tick", attr: { "aria-hidden": "true" } });
      const stamp = item.createSpan();
      stamp.createSpan({ cls: "mt-review-day-month", text: dateLabel.slice(0, 3) });
      stamp.createSpan({ text: dateLabel.slice(3) });
      if (options.onOpenEvidenceDate) item.addEventListener("click", () => options.onOpenEvidenceDate(day.date));
    }
  };
  const shell = container.createEl("article", { cls: `mind-trace-weekly-story-folio${options.animate ? " is-entering" : ""}`, attr: { "aria-busy": options.busy === true ? "true" : "false" } });
  const header = shell.createEl("header", { cls: "mind-trace-weekly-story-header" });
  const headerTop = header.createDiv({ cls: "mind-trace-weekly-story-header-top" });
  const titleBlock = headerTop.createDiv({ cls: "mind-trace-weekly-story-title-block" });
  const kicker = titleBlock.createDiv({ cls: "mind-trace-weekly-story-kicker" });
  appendIcon(kicker, "notebook-tabs");
  kicker.createSpan({ text: report.periodStatus === "partial" ? "心迹周记 · 截至今天的预览" : "心迹周记" });
  titleBlock.createEl("h1", { text: report.headline });
  const period = titleBlock.createDiv({ cls: "mind-trace-weekly-story-period", attr: { "aria-label": "报告范围" } });
  for (const [icon, text] of [
    ["calendar-days", `${report.periodStart} — ${report.periodEnd}`],
    ["file-text", `${report.sourceDays} 天日记`]
  ]) {
    const item = period.createSpan({ cls: "mind-trace-weekly-story-period-item" });
    appendIcon(item, icon, "mind-trace-weekly-story-meta-icon");
    item.createSpan({ text });
  }
  const actions = headerTop.createDiv({ cls: "mind-trace-weekly-story-header-actions" });
  if (options.onRegenerate !== void 0) {
    const button = actionButton(actions, options.busy ? "正在生成…" : "重新生成", "refresh-cw");
    button.disabled = options.busy === true;
    button.addEventListener("click", options.onRegenerate);
  }
  if (options.onEditSource !== void 0) actionButton(actions, "编辑 Markdown", "square-pen").addEventListener("click", options.onEditSource);
  if (options.onDelete !== void 0) {
    const button = actionButton(actions, "删除", "trash-2");
    button.disabled = options.deleteDisabled === true;
    button.addEventListener("click", options.onDelete);
  }
  headerTop.prepend(period);
  headerTop.append(actions);
  header.append(titleBlock);
  header.createEl("p", { cls: "mind-trace-weekly-story-summary", text: report.summary });
  if (report.contentDesign !== 2 && report.metrics?.length) {
    const overview = header.createDiv({ cls: "mind-trace-weekly-overview-state", attr: { "aria-label": "本周自评均值" } });
    const icons = { mood: "heart", energy: "zap", stress: "circle-alert" };
    for (const metric of report.metrics) {
      const item = overview.createDiv({ cls: `mind-trace-weekly-overview-state-item is-${metric.key}` });
      appendIcon(item, icons[metric.key] ?? "activity");
      item.createSpan({ text: `${metric.label}均值` });
      item.createEl("strong", { text: metric.current });
      if (metric.delta && metric.delta !== "—") item.createEl("small", { text: `较上周 ${metric.delta}` });
    }
  }
  if (options.busy === true) attachLlmActivityStatus(readingStatus(shell, "", true), options.llmActivitySource, "正在重新整理这一周…");
  if (typeof options.error === "string" && options.error.length > 0) readingProblem(shell, { title: "这份回顾暂时无法更新", inline: true, error: options.error });

  const evidence = (host, item) => {
    const dates = evidenceDays(item);
    if (dates.length === 0) return;
    const row = host.createDiv({ cls: "mind-trace-weekly-story-evidence" });
    for (const date of dates) renderRecordDate(row, date, report, options, "mind-trace-weekly-story-date-link");
  };
  const metricIcons = { mood: "heart", energy: "zap", stress: "circle-alert" };
  const metrics = shell.createEl("section", { cls: "mind-trace-weekly-story-metrics", attr: { "aria-label": "本周状态总览" } });
  appendStateTracks(metrics, report.metrics ?? []);
  const chapters = report.contentDesign === 2 ? readingChapters(report) : report.chapters;
  const contents = shell.createEl("details", { cls: "mind-trace-period-contents" });
  contents.createEl("summary", { text: "本周目录" });
  const nav = contents.createEl("nav", { attr: { "aria-label": "周记阅读目录" } });
  const story = shell.createDiv({ cls: "mind-trace-weekly-story-story" });
  for (const [index, chapter] of chapters.entries()) {
    const section = story.createEl("section", {
      cls: `mind-trace-weekly-story-chapter is-${chapter.role}`,
      attr: { tabindex: "-1", "aria-label": chapter.title }
    });
    chapterLink(nav, chapter.title, section);
    const heading = section.createDiv({ cls: "mind-trace-weekly-story-chapter-heading" });
    const titleRow = heading.createDiv({ cls: "mind-trace-weekly-theme-title" });
    const prefix = report.contentDesign === 2 ? String(index + 1).padStart(2, "0") : index === 0 ? "本周主线" : `支线 ${index}`;
    titleRow.createSpan({ text: prefix });
    titleRow.createEl("h2", { text: chapter.title });
    heading.createEl("p", { text: chapter.synopsis });
    const overview = section.createDiv({ cls: "mind-trace-weekly-story-chapter-overview" });
    if (report.contentDesign === 2) overview.addClass("mind-trace-weekly-living-overview");
    const chronology = overview.createEl("section", { cls: "mind-trace-weekly-story-chronology" });
    if (report.contentDesign !== 2) subheading(chronology, "这一周的经过", "git-commit-horizontal");
    const sequence = chronology.createDiv({ cls: "mind-trace-weekly-story-sequence" });
    for (const event of chapter.eventSequence) {
      const row = sequence.createEl("article", { cls: "mind-trace-weekly-story-sequence-event" });
      renderRecordDate(row, event.date, report, options, "mind-trace-weekly-story-date-link");
      const copy = row.createDiv();
      copy.createEl("p", { text: event.text });
      if (event.quote) copy.createEl("blockquote", { text: `“${event.quote}”` });
      evidence(copy, { ...event, evidenceDates: (event.evidenceDates ?? []).filter((date) => date !== event.date) });
    }
    const development = overview.createEl("section", { cls: "mind-trace-weekly-story-development" });
    if (report.contentDesign !== 2) subheading(development, "这件事走到了哪里", "route");
    if (report.contentDesign !== 2) {
      const trajectory = development.createDiv({ cls: "mind-trace-weekly-story-trajectory", attr: { role: "list", "aria-label": `${chapter.title}的时间变化` } });
      for (const [key, label] of [["previous", "接着此前"], ["during", "本周展开"], ["current", "当前落点"]]) {
        if (!chapter.trajectory[key]) continue;
        const stage = trajectory.createDiv({ cls: `mind-trace-weekly-story-stage is-${key}`, attr: { role: "listitem" } });
        stage.createSpan({ text: label });
        stage.createEl("p", { text: chapter.trajectory[key].text });
        evidence(stage, chapter.trajectory[key]);
      }
    } else {
      development.remove();
      if (chapter.context) {
        const context = chronology.createEl("details", { cls: "mind-trace-period-context" });
        context.createEl("summary", { text: "此前的背景" });
        context.createEl("p", { text: chapter.context.text });
        evidence(context, chapter.context);
      }
    }
    if (chapter.topicInsight) {
      const item = chapter.topicInsight;
      const insight = (report.contentDesign === 2 ? chronology : development).createEl("aside", { cls: "mind-trace-weekly-story-topic-insight mind-trace-period-observation", attr: { "aria-label": `${chapter.title}的观察` } });
      checkedPassage(insight, item, report, options, chapter.title, () => {
        const insightHeading = insight.createDiv({ cls: "mind-trace-weekly-story-topic-insight-heading" });
        const insightTitle = insightHeading.createSpan();
        appendIcon(insightTitle, "scan-eye", "mind-trace-weekly-story-meta-icon");
        insightTitle.createSpan({ text: report.contentDesign === 2 ? "一点观察" : "主题解读" });
        insightHeading.createEl("small", { text: `基于 ${evidenceDays(item).length} 个记录日` });
        insight.createEl("p", { cls: "mind-trace-weekly-story-topic-insight-observation", text: item.observation });
        if (item.question) {
          const question = insight.createDiv({ cls: "mind-trace-weekly-story-topic-insight-question" });
          question.createSpan({ text: "还没看清" });
          question.createEl("p", { text: item.question });
        }
      }, host => evidence(host, item));
    }
    if (report.contentDesign !== 2 && chapter.meaningfulChange !== null && chapter.meaningfulChange !== void 0) {
      const change = development.createDiv({ cls: "mind-trace-weekly-story-change" });
      change.createSpan({ text: "这一周发生的变化" });
      change.createEl("p", { text: chapter.meaningfulChange.text });
      evidence(change, chapter.meaningfulChange);
      if (chapter.attribution !== null && chapter.attribution !== void 0) {
        const confidenceLabels = { low: "低", medium: "中", high: "较高" };
        const attribution = overview.createEl("section", { cls: `mind-trace-weekly-story-attribution is-${chapter.attribution.confidence}`, attr: { "aria-label": `${chapter.title}的可能归因` } });
        const attributionHeading = attribution.createDiv({ cls: "mind-trace-weekly-story-attribution-heading" });
        appendIcon(attributionHeading, "activity");
        const attributionHeadingCopy = attributionHeading.createDiv();
        attributionHeadingCopy.createEl("h3", { text: "这个变化可能与什么有关？" });
        attributionHeadingCopy.createEl("p", { text: "基于本周记录，以下是可能的原因分析。日期可以打开对应的原始记录。" });
        const attributionGrid = attribution.createDiv({ cls: "mind-trace-weekly-story-attribution-grid" });
        const judgment = attributionGrid.createDiv({ cls: "mind-trace-weekly-story-attribution-judgment" });
        const judgmentHeading = judgment.createDiv({ cls: "mind-trace-weekly-story-attribution-card-heading" });
        appendIcon(judgmentHeading, "lightbulb");
        judgmentHeading.createEl("strong", { text: "当前判断" });
        judgmentHeading.createSpan({ cls: "mind-trace-weekly-story-attribution-badge", text: "主要原因" });
        judgment.createEl("p", { text: chapter.attribution.judgment });
        evidence(judgment, chapter.attribution);
        const reasoning = attributionGrid.createEl("details", { cls: "mind-trace-weekly-story-attribution-reasoning" });
        reasoning.createEl("summary", { text: "为什么这样理解" });
        const evidenceGroup = (label, values, cls) => {
          if (!Array.isArray(values) || values.length === 0) return;
          const group = reasoning.createDiv({ cls: `mind-trace-weekly-story-attribution-group ${cls}` });
          const groupHeading = group.createDiv({ cls: "mind-trace-weekly-story-attribution-card-heading" });
          appendIcon(groupHeading, cls === "is-support" ? "circle-check" : cls === "is-counter" ? "circle-x" : "circle-help");
          groupHeading.createEl("h4", { text: label });
          groupHeading.createSpan({ cls: "mind-trace-weekly-story-attribution-count", text: String(values.length) });
          for (const value of values) {
            const row = group.createDiv({ cls: "mind-trace-weekly-story-attribution-evidence" });
            row.createEl("p", { text: value.text });
            evidence(row, value);
          }
        };
        evidenceGroup("支持依据", chapter.attribution.evidence, "is-support");
        evidenceGroup("反向证据", chapter.attribution.counterEvidence, "is-counter");
        evidenceGroup("其他可能解释", chapter.attribution.alternatives, "is-alternative");
        const meta = attributionGrid.createDiv({ cls: "mind-trace-weekly-story-attribution-meta" });
        appendIcon(meta, "chart-no-axes-column-increasing");
        meta.createSpan({ text: `判断强度：${confidenceLabels[chapter.attribution.confidence] ?? "低"}` });
        if (chapter.attribution.limitation) meta.createEl("p", { text: chapter.attribution.limitation });
        if (chapter.attribution.id && typeof options.onNarrativeFeedback === "function") {
          const selected = options.narrativeFeedbackProvider?.("attribution", chapter.attribution.id)?.value ?? null;
          const feedback = attribution.createDiv({ cls: "mind-trace-weekly-story-feedback mind-trace-weekly-story-attribution-feedback", attr: { role: "group", "aria-label": "校准这条归因判断" } });
          feedback.createSpan({ cls: "mind-trace-weekly-story-feedback-label", text: "这个解释符合你的感受吗？" });
          for (const [value, label] of [["confirmed", "认同"], ["uncertain", "不确定"], ["rejected", "不认同"]]) {
            const button = feedback.createEl("button", { text: label, cls: selected === value ? "is-selected" : "", attr: { type: "button", "aria-pressed": String(selected === value) } });
            button.addEventListener("click", async () => { await options.onNarrativeFeedback?.("attribution", chapter.attribution.id, value); });
          }
        }
        if (chapter.attribution.validation) {
        const validation = attribution.createDiv({ cls: "mind-trace-weekly-story-validation" });
        const validationHeading = validation.createDiv({ cls: "mind-trace-weekly-story-validation-heading" });
        appendIcon(validationHeading, "flask-conical");
        const validationHeadingCopy = validationHeading.createDiv();
        validationHeadingCopy.createSpan({ text: "下周怎么验证" });
        validationHeadingCopy.createEl("h4", { text: chapter.attribution.validation.title });
        const validationGrid = validation.createDiv({ cls: "mind-trace-weekly-story-validation-grid" });
        for (const [icon, label, text] of [
          ["target", "行动", chapter.attribution.validation.action],
          ["eye", "观察", chapter.attribution.validation.signal],
          ["file-check-2", "下周检查点", chapter.attribution.validation.checkIn]
        ]) {
          const item = validationGrid.createDiv({ cls: "mind-trace-weekly-story-validation-item" });
          appendIcon(item, icon);
          const copy = item.createDiv();
          copy.createEl("strong", { text: label });
          copy.createEl("p", { text });
        }
        const guidance = report.experimentLoop?.guidance;
        if (guidance?.source === "attribution" && guidance.id === chapter.attribution.validation.id) {
          const decision = options.narrativeFeedbackProvider?.("experiment", guidance.id) ?? "pending";
          const controls = validation.createDiv({ cls: "mind-trace-weekly-story-experiment-actions" });
          for (const [value, label] of [["adopted", "带到下周"], ["rejected", "不适合"]]) {
            const button = controls.createEl("button", { text: label, cls: decision === value ? "is-selected" : "", attr: { type: "button", "aria-pressed": String(decision === value) } });
            button.addEventListener("click", async () => { await options.onNarrativeFeedback?.("experiment", guidance.id, value); });
          }
        }
        }
      }
    }
    if (chapter.callback) {
      const item = chapter.callback;
      const selected = options.narrativeFeedbackProvider?.("callback", item.id)?.value ?? null;
      const callback = section.createEl("aside", { cls: "mind-trace-weekly-story-callback mind-trace-period-observation" });
      checkedPassage(callback, item, report, options, chapter.title, () => {
        callback.createSpan({ text: selected === "rejected" ? "已标记为不相关" : callbackTitle(item) });
        callback.createEl("p", { text: item.text });
        if (options.onNarrativeFeedback) {
          const controls = callback.createEl("details", { cls: "mind-trace-period-context" });
          controls.createEl("summary", { text: "这两件事有关吗？" });
          const feedback = controls.createDiv({ cls: "mind-trace-weekly-story-feedback", attr: { role: "group", "aria-label": "校准这条关联" } });
          for (const [value, label] of [["confirmed", "确实相关"], ["uncertain", "先保留"], ["rejected", "不相关"]]) {
            const button = feedback.createEl("button", { text: label, cls: selected === value ? "is-selected" : "", attr: { type: "button", "aria-pressed": String(selected === value) } });
            button.addEventListener("click", async () => {
              try { await options.onNarrativeFeedback("callback", item.id, value); }
              catch (error) { feedback.createEl("p", { text: errorMessage(error), attr: { role: "alert" } }); }
            });
          }
        }
      }, host => evidence(host, item), selected !== "rejected");
    }
  }

  const handoff = shell.createEl("section", { cls: "mind-trace-weekly-story-handoff" });
  handoff.hidden = report.contentDesign === 2 ? !report.timeHandoff.carryForward.length : !Object.values(report.timeHandoff).some((items) => Array.isArray(items) && items.length > 0);
  if (!handoff.hidden && report.contentDesign !== 2) chapterLink(nav, "时间交接", handoff);
  const handoffHeading = handoff.createDiv({ cls: "mind-trace-weekly-story-section-heading" });
  if (report.contentDesign !== 2) handoffHeading.createSpan({ text: "时间交接" });
  handoffHeading.createEl("h2", { text: report.contentDesign === 2 ? "带到下周" : "过去、现在，以及带到下周的事" });
  if (report.contentDesign !== 2) handoffHeading.createEl("p", { text: "哪些逐渐淡出，哪些仍在发生，哪些需要带到下周继续。" });
  const handoffIcons = { fading: "clock-fading", continuing: "activity", carryForward: "arrow-right", resolved: "circle-check", closed: "archive", unconfirmed: "circle-help" };
  for (const [key, title] of [["resolved", "有了结果"], ["continuing", "仍在发生"], ["carryForward", "带到下周"], ["closed", "已经放下／告一段落"], ["fading", "渐出视野"], ["unconfirmed", "尚无后续记录"]]) {
    if (report.contentDesign === 2 && key !== "carryForward") continue;
    if (!(report.timeHandoff[key]?.length > 0)) continue;
    const column = handoff.createDiv({ cls: `mind-trace-weekly-story-handoff-column is-${key}` });
    if (report.contentDesign !== 2) {
      const columnTitle = column.createEl("h3");
      appendIcon(columnTitle, handoffIcons[key] ?? "circle");
      columnTitle.createSpan({ text: title });
    } else column.addClass("is-continuous");
    const values = report.timeHandoff[key] ?? [];
    for (const value of values) {
      const row = column.createDiv({ cls: "mind-trace-weekly-story-handoff-item" });
      row.createEl("p", { text: value.text });
      evidence(row, value);
    }
  }

  if (report.contentDesign === 2 && handoff.hidden) handoff.remove();
  else if (report.contentDesign === 2) handoff.addClass("is-continuous");

  const guidance = report.experimentLoop.guidance;
  const standaloneGuidance = guidance?.source === "attribution" ? null : guidance;
  if (report.experimentLoop.previous !== null || standaloneGuidance !== null) {
    const closing = shell.createEl("section", { cls: "mind-trace-weekly-story-closing" });
    if (report.experimentLoop.previous !== null) {
      const previous = closing.createDiv({ cls: "mind-trace-weekly-story-previous-experiment" });
      previous.createSpan({ text: "上次带走的尝试" });
      previous.createEl("p", { text: report.experimentLoop.previous.observation });
      evidence(previous, report.experimentLoop.previous);
    }
    if (standaloneGuidance !== null) {
      closing.createSpan({ cls: "mind-trace-weekly-story-kicker", text: standaloneGuidance.mode === "experiment" ? "下周小实验" : standaloneGuidance.mode === "suggestions" ? "下周可以试试" : "留给下周的问题" });
      closing.createEl("h2", { text: standaloneGuidance.title });
      if (standaloneGuidance.why) closing.createEl("p", { cls: "mind-trace-weekly-story-guidance-why", text: standaloneGuidance.why });
      if (standaloneGuidance.items?.length > 0) {
        const list = closing.createEl("ul");
        for (const value of standaloneGuidance.items) list.createEl("li", { text: value });
      } else if (standaloneGuidance.action) closing.createEl("p", { cls: "mind-trace-weekly-story-guidance-action", text: standaloneGuidance.action });
      if (standaloneGuidance.signal) closing.createEl("p", { cls: "mind-trace-weekly-story-guidance-meta", text: `观察：${standaloneGuidance.signal}` });
      if (standaloneGuidance.checkIn) closing.createEl("p", { cls: "mind-trace-weekly-story-guidance-meta", text: `回看：${standaloneGuidance.checkIn}` });
      evidence(closing, standaloneGuidance);
      if (standaloneGuidance.mode === "experiment") {
        const decision = options.narrativeFeedbackProvider?.("experiment", standaloneGuidance.id) ?? "pending";
        const controls = closing.createDiv({ cls: "mind-trace-weekly-story-experiment-actions" });
        for (const [value, label] of [["adopted", "带到下周"], ["rejected", "不适合"]]) {
          const button = controls.createEl("button", { text: label, cls: decision === value ? "is-selected" : "", attr: { type: "button", "aria-pressed": String(decision === value) } });
          button.addEventListener("click", async () => { await options.onNarrativeFeedback?.("experiment", standaloneGuidance.id, value); });
        }
      }
    }
  }

    if (report.sideNotes.length > 0) {
      const notesHost = shell.createEl("section", { cls: "mind-trace-weekly-story-appendix mind-trace-period-notes", attr: { "aria-label": "本周侧记" } });
      chapterLink(nav, "本周侧记", notesHost);
      if (report.contentDesign === 2) shell.insertBefore(notesHost, handoff.parentElement ? handoff : shell.querySelector(".mind-trace-weekly-story-closing"));
      const notes = notesHost.createEl("section");
      notes.createEl("h2", { text: "本周侧记" });
      for (const note of report.sideNotes) {
        const row = notes.createDiv({ cls: "mind-trace-weekly-story-side-note" });
        renderRecordDate(row, note.date, report, options, "mind-trace-weekly-story-date-link");
        const copy = row.createDiv({ cls: "mind-trace-weekly-story-side-note-copy" });
        copy.createEl("p", { text: note.text });
        if (note.quote) copy.createEl("blockquote", { text: `“${note.quote}”` });
        evidence(copy, { evidenceDates: evidenceDays(note).filter(date => date !== note.date) });
      }
    }

  if (!handoff.hidden && report.contentDesign === 2) chapterLink(nav, "带到下周", handoff);
  if (nav.childElementCount < 2) contents.remove();
  const stats = shell.createEl("details", { cls: "mind-trace-period-details" });
  stats.createEl("summary", { text: "本周状态 · 心情、精力与压力" });
  stats.append(metrics);
  if (report.contentDesign === 2) {
    const groups = handoffGroups(report.timeHandoff);
    if (groups.length) {
      const details = shell.createEl("details", { cls: "mind-trace-period-details" });
      details.createEl("summary", { text: "时间交接" });
      for (const { label, items } of groups) {
        details.createEl("h3", { text: label });
        for (const item of items) {
          const row = details.createDiv({ cls: "mind-trace-weekly-story-handoff-item" });
          row.createEl("p", { text: item.text });
          evidence(row, item);
        }
      }
    }
  }

  if (report.preferencesSnapshot?.showAppendix) {
    const appendix = shell.createEl("section", { cls: "mind-trace-weekly-story-appendix", attr: { "aria-label": "本周侧记与来源" } });
    const sources = appendix.createEl("details", { cls: "mind-trace-weekly-story-sources" });
    const appendixSummary = sources.createEl("summary");
    appendIcon(appendixSummary, "archive");
    const sourceLabel = appendixSummary.createDiv({ cls: "mind-trace-weekly-story-sources-label" });
    sourceLabel.createSpan({ text: "事件图谱与完整证据" });
    sourceLabel.createEl("small", { text: `${report.coverage.sourceDays} 个记录日 · 查看事件关联与原始记录` });
    const disclosure = appendixSummary.createSpan({ cls: "mind-trace-weekly-story-sources-disclosure", attr: { "aria-hidden": "true" } });
    appendIcon(disclosure, "chevron-down");
    const eventHost = sources.createDiv({ cls: "mind-trace-weekly-story-event-host" });
    renderWeeklyEventCenter(eventHost, report, { ...options, reportType: "weekly", scope: "本周", eventLimit: options.weeklyEventLimit ?? 20 });
    sources.addEventListener("toggle", () => {
      if (sources.open) options.onAppendixOpen?.();
    });
    const narrativeCoverage = Number.isFinite(report.coverage.availableEventCount) && report.coverage.availableEventCount > 0
      ? `正文与侧记引用 ${report.coverage.narrativeEventCount} / ${report.coverage.availableEventCount} 条结构化事件；`
      : "";
    sources.createEl("p", { cls: "mind-trace-weekly-story-coverage", text: `数据覆盖 ${report.coverage.sourceDays} 天日记；${narrativeCoverage}周末落点固定为 ${report.coverage.lastRecordDate}。` });
  }
  if (report.truncated) shell.createEl("p", { cls: "mind-trace-weekly-truncated", text: "本周日记较长，AI 整理使用了截取后的事实摘录。" });
}

function renderSavedWeeklyReport(container, report, options: any = {}) {
  return renderSavedWeeklyNarrative(container, report, options);
}
var SavedWeeklyReportView = class extends obsidian.TextFileView {
  declare plugin: any;
  constructor(leaf, plugin) {
    super(leaf);
    watchPaneToolbar(this);
    this.plugin = plugin;
  }
  get ownerWindow() {
    return mindTraceWindow(this.contentEl);
  }
  busy = false;
  inlineError = "";
  hasRendered = false;
  eventSource = null;
  eventSourceKey = "";
  eventLoading = false;
  eventError = "";
  eventLoadToken = 0;
  backfillBusy = false;
  backfillMessage = "";
  currentReport = null;
  graphState = { activeEvent: null, activeEntity: null, scale: 1, x: 0, y: 0 };
  ledgerOpen = false;
  graphExpanded = false;
  eventCenterEl = null;
  getViewType() {
    return WEEKLY_REPORT_VIEW_TYPE;
  }
  getDisplayText() {
    return this.file?.basename ?? "心迹周记";
  }
  getIcon() {
    return "chart-no-axes-combined";
  }
  getViewData() {
    return this.data;
  }
  setViewData(data, clear) {
    this.data = data;
    if (clear) {
      this.clear();
      this.eventSource = null;
      this.eventSourceKey = "";
      this.backfillBusy = false;
      this.eventError = "";
      this.eventLoadToken += 1;
      this.eventLoading = false;
      this.backfillMessage = "";
    }
    this.render(!clear);
  }
  clear() {
    this.contentEl.empty();
  }
  markDeliveryRead(explicitOpen = false) {
    const report = this.currentReport;
    if (!report || !this.file || !this.plugin.isPrivacyUnlocked() || (!explicitOpen && this.app.workspace.getActiveViewOfType(SavedWeeklyReportView) !== this)) return;
    void this.plugin.reportDelivery?.markRead(report.reportType === "monthly" ? "monthly" : "weekly", report.periodStart, this.file.path, report.generatedAt).catch(() => {});
  }
  render(preserveContext = false) {
    this.currentReport = null;
    this.eventCenterEl = null;
    const context = preserveContext ? captureMindTraceContext(this.contentEl) : null;
    this.contentEl.empty();
    this.contentEl.addClass("mind-trace-surface", "mind-trace-view", "mind-trace-saved-file-view", "mind-trace-report-file-view");
    if (renderPrivacyGate(this.contentEl, this.plugin)) {
      return;
    }
    const rendered = this.contentEl.createDiv({ cls: "mind-trace-saved-render" });
    try {
      const frontmatter = parseFrontmatter(this.data, "心迹报告");
      const report = parseSavedReport(this.data, frontmatter);
      this.currentReport = report;

      const periodKey = `${report.reportType ?? "weekly"}--${report.periodStart}--${report.periodEnd}`;
      if (this.eventSourceKey !== periodKey) {
        this.eventSourceKey = periodKey;
        this.backfillBusy = false;
        this.backfillMessage = "";
        this.eventSource = null;
        this.eventError = "";
        this.graphState = { activeEvent: null, activeEntity: null, scale: 1, x: 0, y: 0 };
        this.ledgerOpen = false;
        this.graphExpanded = false;
      }
      const reportMtime = this.file?.stat.mtime;
      const renderOptions = {
        onInquiry: item => openReportInquiry(this.plugin, { ...item, reportMtime }),
        animate: !this.hasRendered,
        busy: this.busy,
        error: this.inlineError,
        isCurrent: () => this.currentReport === report && this.plugin.isPrivacyUnlocked() && this.contentEl.contains(rendered),
        verify: item => report.reportType === "monthly" && (item.prior || item.evidenceRefs)
          ? verifyMonthSource(this.app, item) : verifyDiscovery(this.app, item),
        eventSourceProvider: () => this.eventSource,
        ...this.eventRenderOptions(report),
        onRegenerate: () => this.plugin.openReportRegeneration(this.file?.path),
        onEditSource: () => {
          void this.openMarkdownSource();
        },
        onDelete: () => {
          confirmMindTraceFileDeletion(this, report.reportType === "monthly" ? "月记" : "周记");
        },
        deleteDisabled: this.busy || this.backfillBusy,
        onOpenEvidenceDate: (date) => {
          void this.plugin.openJournalDate(date);
        },
        onOpenEvent: (record) => {
          void this.plugin.openJournalSession(record.filePath, record.sessionIndex);
        },
        onBackfillEvents: () => {
          void this.beginEventBackfill(report);
        },
        reportPath: this.file?.path ?? "",
        echoFeedback: (this.plugin.echoFeedback ?? []).filter((entry) => entry.reportPath === (this.file?.path ?? "")),
        onEchoFeedback: (key, feedback) => {
          this.plugin.recordEchoFeedback(this.file?.path ?? "", key, feedback);
          this.render(true);
        },
        onAdoptSuggestion: (key, text) => {
          this.plugin.adoptSuggestion(this.file?.path ?? "", key, text);
          this.render(true);
        },
        reviewFeedbackProvider: (kind, id) => this.plugin.reviewFeedbackFor(kind, id),
        reviewEvidenceProvider: (id) => this.plugin.reviewEvidenceFor(id),
        onReviewFeedback: async (kind, id, value) => {
          await this.plugin.recordReviewFeedback(kind, id, value);
          this.render(true);
        },
        narrativeFeedbackProvider: (kind, id) => this.plugin.narrativeFeedbackFor(kind, id),
        onNarrativeFeedback: async (kind, id, value) => {
          await this.plugin.recordNarrativeFeedback(kind, id, value);
          this.render(true);
        }
      };
      if (report.reportType === "monthly") {
        renderSavedMonthlyReport(rendered, report, renderOptions);
      } else {
        renderSavedWeeklyReport(rendered, report, renderOptions);
      }
      appendPeriodScores(rendered, report);
      const story = rendered.querySelector<HTMLElement>(".mind-trace-report-story, .mind-trace-weekly-story-story");
      if (story) {
        const slot = story.createDiv({ cls: "mt-thread-slot" });
        void mountPeriodConnection(this, slot, report.periodStart, report.periodEnd, { monthly: report.reportType === "monthly", report });
      }
      const personalNotes = personalReportNotes(this.data);
      if (personalNotes) {
        const notes = rendered.createDiv({ cls: "mind-trace-personal-report-notes" });
        notes.createEl("h2", { text: "我的补记" });
        notes.createEl("p", { text: personalNotes.replace(/^## 我的补记\s*\n/, "") });
      }
      installReaderBar(rendered, this.plugin, rendered.querySelector(".mind-trace-saved-header-actions, .mind-trace-weekly-story-header-actions"), {
        kind: report.reportType === "monthly" ? "月记" : "周记", partial: report.periodStatus === "partial"
      });
      this.hasRendered = true;
      this.markDeliveryRead();
      if (!this.eventLoading && this.eventSource === null && this.eventError.length === 0) {
        void this.loadEventSource(report);
      }
    } catch (error) {
      this.renderError(rendered, errorMessage(error));
    }
    if (context !== null) {
      restoreMindTraceContext(this.contentEl, context);
    }
  }
  eventRenderOptions(report, existingSection = null) {
    const monthly = report.reportType === "monthly";
    return {
      eventSource: this.eventSource,
      eventLoading: this.eventLoading,
      eventError: this.eventError,
      graphEventLimit: monthly ? this.plugin.settings.monthlyGraphEventLimit : this.plugin.settings.weeklyGraphEventLimit,
      weeklyEventLimit: this.plugin.settings.weeklyEventLimit,
      eventLimit: monthly ? this.plugin.settings.monthlyGraphEventLimit : this.plugin.settings.weeklyEventLimit,
      monthlyGraphEventLimit: this.plugin.settings.monthlyGraphEventLimit,
      reportType: monthly ? "monthly" : "weekly",
      scope: monthly ? "本月" : "本周",
      llmActivitySource: this.plugin,
      backfillBusy: this.backfillBusy,
      backfillMessage: this.backfillMessage,
      graphState: this.graphState,
      ledgerOpen: this.ledgerOpen,
      graphExpanded: this.graphExpanded,
      existingSection,
      onRetryEvents: () => {
        if (report === this.currentReport && !this.backfillBusy && this.plugin.isPrivacyUnlocked()) return this.loadEventSource(report, true);
      },
      onEventCenter: (section) => {
        this.eventCenterEl = section;
      },
      onGraphStateChange: (state) => {
        this.graphState = { ...this.graphState, ...state };
      },
      onLedgerToggle: (open) => {
        this.ledgerOpen = open;
      },
      onGraphToggle: (open) => {
        this.graphExpanded = open;
        if (open && report.reportType === "monthly") {
          this.ownerWindow.requestAnimationFrame(() => this.refreshEventCenter(report));
        }
      },
      onAppendixOpen: () => {
        this.ownerWindow.requestAnimationFrame(() => this.refreshEventCenter(report));
      },
      onOpenEvent: (record) => {
        void this.plugin.openJournalSession(record.filePath, record.sessionIndex);
      },
      onBackfillEvents: () => {
        void this.beginEventBackfill(report);
      },
      onRegenerateInvalidEvents: () => {
        void this.beginInvalidEventRegeneration(report);
      }
    };
  }
  refreshEventCenter(report = this.currentReport) {
    if (report === null || this.eventCenterEl === null || !this.eventCenterEl.isConnected || this.eventCenterEl.parentElement === null) return;
    const context = captureMindTraceContext(this.contentEl);
    renderWeeklyEventCenter(this.eventCenterEl.parentElement, report, this.eventRenderOptions(report, this.eventCenterEl));
    restoreMindTraceContext(this.contentEl, context);
  }
  async loadEventSource(report, force = false) {
    if (this.eventLoading || !this.plugin.isPrivacyUnlocked()) {
      return;
    }
    if (!force && this.eventSource !== null) {
      return;
    }
    const token = ++this.eventLoadToken;
    this.eventLoading = true;
    this.eventError = "";
    this.refreshEventCenter(report);
    try {
      const period = { type: report.reportType === "monthly" ? "monthly" : "weekly", start: report.periodStart, end: report.periodEnd, status: report.periodStatus ?? "complete" };
      const repository = report.reportType === "monthly" ? this.plugin.monthlyReportRepository : this.plugin.weeklyReportRepository;
      const source = await repository.collect(period);
      if (token === this.eventLoadToken) {
        this.eventSource = source;
      }
    } catch (error) {
      if (token === this.eventLoadToken) {
        this.eventError = errorMessage(error);
      }
    } finally {
      if (token === this.eventLoadToken) {
        this.eventLoading = false;
        this.refreshEventCenter(report);
      }
    }
  }
  invalidateEventSource() {
    this.eventLoadToken += 1;
    this.eventLoading = false;
    this.eventSource = null;
    this.eventError = "";
    if (!this.backfillBusy && !this.busy && this.currentReport) {
      // Recheck cross-period links as well as this period’s event ledger.
      this.render(true);
    }
  }
  clearEventState() {
    this.eventLoadToken += 1;
    this.eventLoading = false;
    this.eventSource = null;
    this.eventError = "";
    this.backfillBusy = false;
    this.backfillMessage = "";
  }
  // The same report can be rendered again while an operation is running.
  // Identify the destination by file and period, never by the active tab.
  private graphTask() {
    const file = this.file;
    const key = this.eventSourceKey;
    const current = () => file && this.file === file && this.currentReport && key === this.eventSourceKey &&
      this.plugin.isPrivacyUnlocked() && !this.plugin.unloading;
    const finish = (source?: any) => {
      if (!current()) return;
      if (source) {
        this.eventSource = source;
        this.eventError = "";
      }
      this.backfillBusy = false;
      this.backfillMessage = "";
      this.refreshEventCenter();
    };
    return {
      current,
      options: {
        generationTarget: () => current() ? this.eventCenterEl?.querySelector(".mt-task-slot") : null,
        onSuccess: finish,
        onError: async () => {
          if (!current()) return;
          finish();
          await this.loadEventSource(this.currentReport, true);
        },
        onCancel: () => finish(),
        onViewResult: async () => {
          if (!file || !this.plugin.isPrivacyUnlocked()) return;
          if (!current() || this.leaf.view !== this) { await this.plugin.openWeeklyReportFile(file.path); return; }
          await this.app.workspace.revealLeaf(this.leaf);
          if (current()) this.eventCenterEl?.scrollIntoView({ block: "start" });
        }
      }
    };
  }
  async beginEventBackfill(report) {
    const candidates = this.eventSource?.eventMissingSessions ?? this.eventSource?.eventCalibrationSessions ?? [];
    if (candidates.length === 0 || this.backfillBusy || this.eventSource === null) {
      return;
    }
    const providerLabel = PROVIDER_LABELS[this.plugin.settings.activeProvider] ?? this.plugin.settings.activeProvider;
    const monthly = report.reportType === "monthly";
    const scope = monthly ? "本月" : "本周";
    const task = this.graphTask();
    openMindTraceOperation(this.app, this.plugin, {
      ...task.options,
      runningHeading: `正在补全${scope}事件`, errorTitle: "事件补全未完成",
      eyebrow: `心迹${monthly ? "月记" : "周记"} · 事件补全`,
      title: `补全${scope}图谱事件？`,
      description: `将只把 ${candidates.length} 篇缺少事件记录的日记正文和切片发送给 ${providerLabel}；已有事件不会重新抽取或改写。`,
      confirmLabel: "开始整理",
      stages: [`收集${scope}事件`, "补全缺失事件", "逐篇写回日记", "重新读取事件", "生成并更新图谱"],
      run: async (update, { signal }) => {
        if (!task.current()) throw new Error("当前回顾已切换，请打开原回顾后再试。");
        this.backfillBusy = true;
        this.backfillMessage = `正在后台用${monthly ? "自然周片段" : "分批上下文"}补全 ${candidates.length} 篇缺少事件的记录。`;
        this.refreshEventCenter();
        update({ stage: 1, total: 5, title: `收集${scope}事件`, detail: "正在读取最新日记，避免覆盖任务期间发生的修改。" });
        const period = { type: monthly ? "monthly" : "weekly", start: report.periodStart, end: report.periodEnd, status: report.periodStatus ?? "complete" };
        const repository = monthly ? this.plugin.monthlyReportRepository : this.plugin.weeklyReportRepository;
        const latestSource = await repository.collect(period);
        const calibrated = monthly ? await this.plugin.calibrateMonthlyEvents(latestSource, update, void 0, signal) : await this.plugin.calibrateWeeklyEvents(latestSource, update, void 0, signal);
        update({ stage: 5, total: 5, title: "生成并更新图谱", detail: "正在构建新的图谱布局并恢复当前浏览位置。" });
        return calibrated;
      },
      successTitle: `${scope}缺失事件已经补全`,
      successDetail: `已补全 ${candidates.length} 篇记录，并根据写回后的事件重新生成图谱。`,
      successLabel: "查看图谱",
      backgroundSuccess: `${scope}缺失事件补全完成`
    });
  }
  async beginInvalidEventRegeneration(report) {
    const candidates = this.eventSource?.eventInvalidSessions ?? [];
    if (candidates.length === 0 || this.backfillBusy || this.eventSource === null) {
      return;
    }
    const providerLabel = PROVIDER_LABELS[this.plugin.settings.activeProvider] ?? this.plugin.settings.activeProvider;
    const monthly = report.reportType === "monthly";
    const scope = monthly ? "本月" : "本周";
    const task = this.graphTask();
    openMindTraceOperation(this.app, this.plugin, {
      ...task.options,
      runningHeading: `正在修复${scope}事件`, errorTitle: "事件修复未完成",
      eyebrow: `心迹${monthly ? "月记" : "周记"} · 事件修复`,
      title: `批量重新生成 ${candidates.length} 篇事件？`,
      description: `将把结构不匹配记录的日记正文与切片发送给 ${providerLabel}${monthly ? "，并按自然周分组抽取" : ""}；已有效的事件只用于统一命名和控制每周数量，不会被改写，也不会发送原始问答。`,
      confirmLabel: "批量重新生成",
      stages: [`收集${scope}异常记录`, monthly ? "按自然周重新抽取" : "重新抽取事件", "校验并逐篇写回", "重新汇总图谱"],
      run: async (update, { signal }) => {
        if (!task.current()) throw new Error("当前回顾已切换，请打开原回顾后再试。");
        this.backfillBusy = true;
        this.backfillMessage = `正在批量重新生成 ${candidates.length} 篇结构不匹配的事件。`;
        this.refreshEventCenter();
        update({ stage: 1, total: 4, title: `收集${scope}异常记录`, detail: "正在读取最新日记，避免覆盖任务期间发生的修改。" });
        const period = { type: monthly ? "monthly" : "weekly", start: report.periodStart, end: report.periodEnd, status: report.periodStatus ?? "complete" };
        const repository = monthly ? this.plugin.monthlyReportRepository : this.plugin.weeklyReportRepository;
        const latestSource = await repository.collect(period);
        const regenerated = await this.plugin.regenerateInvalidEvents(latestSource, update, void 0, signal);
        return regenerated;
      },
      successTitle: `${scope}不匹配事件已经重新生成`,
      successDetail: `已重新生成 ${candidates.length} 篇记录，并根据写回后的事件更新图谱。`,
      successLabel: "查看图谱",
      backgroundSuccess: `${scope}事件批量重新生成完成`
    });
  }
  renderError(container, message) {
    container.empty();
    const file = this.file;
    fileProblem(container, "这份回顾", message, () => this.openMarkdownSource(), [{
      text: "从日记重新生成", icon: "refresh-cw", run: () => {
        if (file && file === this.file && this.plugin.isPrivacyUnlocked()) this.plugin.openReportRegeneration(file.path);
      }
    }]);
  }
  async openMarkdownSource() {
    if (this.file === null || !this.plugin.isPrivacyUnlocked()) {
      return;
    }
    await this.plugin.openProtectedMarkdownSource(this.leaf, this.file);
  }
};

function renderSavedMonthlyReport(container, report, options: any = {}) { return renderSavedMonthlyNarrative(container, report, options); }
