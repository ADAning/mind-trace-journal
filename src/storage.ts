import { AmbiguousJournal, JournalNeedsCheck, filenameDate, journalMetadata } from "./journal-days";
import { checkJournalEditor, prepareFileVersion } from "./file-versions";
import { reviseParagraph } from "./paragraph-edit";
import { asLiteralTranscript, literalTranscriptTitle, supplementTitle, transcriptTitle, writeOriginal } from "./original-journal";
import { cleanJournalTitle, highlightText, type ReadingChange } from "./journal-reading";
import { isSelfScore, type SelfRatings } from "./metrics";
import { storedHighlights } from "./reading-highlights";
import { followupMarkdown } from "./journal-followups";
// src/storage.ts
import * as obsidian from "obsidian";
import { EVENT_KIND_LABELS, EVENT_RELATION_LABELS, EVENT_SCHEMA_VERSION, EVENT_STATUS_LABELS, EVENT_TRACE_KIND_LABELS, EVENT_TYPE_LABELS, JOURNAL_SCHEMA_VERSION, normalizeDiaryText, validateEvents } from "./conversation";
import { addLocalDays, localDateString, localTimeString, parseLocalDate } from "./date-utils";
import { errorMessage } from "./journal-view";
import { llmCollectionFrontmatterLines, mergeLlmGenerationMetadata, normalizeLlmGenerationMetadata } from "./llm-metadata";
import { resolveJournalFolder } from "./paths";
import { parseEventSectionMeta, parseFrontmatter, parseSavedJournal } from "./saved-journal";

export { JournalRepository, eventMarkdownText, inlineMarkdown, parseEventMarkdownText, regeneratedSessionValue, yamlString };
function yamlString(value) {
  return JSON.stringify(value);
}
function frontmatterText(frontmatter) {
  return [
    "---",
    "mind-trace: true",
    `mind-trace-version: ${JOURNAL_SCHEMA_VERSION}`,
    `date: ${frontmatter.date}`,
    `mood: [${frontmatter.mood.join(", ")}]`,
    `energy: [${frontmatter.energy.join(", ")}]`,
    `stress: [${frontmatter.stress.join(", ")}]`,
    `themes: [${frontmatter.themes.map(yamlString).join(", ")}]`,
    ...llmCollectionFrontmatterLines(frontmatter.generations ?? []),
    "---"
  ].join("\n");
}
function quoteCalloutLine(line) {
  return line.length > 0 ? `> ${line}` : ">";
}
function inlineMarkdown(value) {
  return value.replace(/\n/g, " ").replace(/\|/g, "\\|");
}
function eventMarkdownText(value) {
  return value.replace(/\n/g, " ").replace(/([\\`*_[\]{}<>#+.!|])/g, "\\$1");
}
function parseEventMarkdownText(value) {
  return value.replace(/\\([\\`*_[\]{}<>#+.!|])/g, "$1").trim();
}
function ratingDifferenceText2(selfScore, aiScore) {
  const difference = aiScore - selfScore;
  if (difference === 0) {
    return "一致";
  }
  return `AI ${difference > 0 ? "高" : "低"} ${Math.abs(difference)} 分`;
}
const ratingNames = { mood: "心情", energy: "精力", stress: "压力" } as const;
function comparisonRow(label: string, self: number | null, ai: number) {
  const score = self == null ? "—" : self + "/5";
  const difference = self == null ? "—" : ratingDifferenceText2(self, ai);
  return `| ${label} | ${score} | ${ai}/5 | ${difference} |`;
}
function ratingComparisonLines(draft) {
  const assessment = draft.aiAssessment;
  if (!assessment) {
    return [];
  }
  const rows = Object.entries(ratingNames).map(([key, label]) =>
    assessment[key] ? comparisonRow(label, draft.ratings[key], assessment[key].score) : "");
  const reasons = Object.entries(ratingNames).map(
    ([key, label]) => !assessment[key] ? "" : `> - **${label}**：${inlineMarkdown(assessment[key].reason)}`
  );
  return [
    "### 状态对照",
    "",
    "| 维度 | 我的感受 | AI 观察 | 差异 |",
    "| --- | ---: | ---: | --- |",
    ...rows.filter(Boolean),
    "",
    "> [!note]- AI 判断依据",
    ...reasons.filter(Boolean),
    ""
  ];
}
function createEventId() {
  if (typeof activeWindow.crypto?.randomUUID === "function") {
    return activeWindow.crypto.randomUUID();
  }
  return `event-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
function eventMarkdownBody(events) {
  const validated = validateEvents(Array.isArray(events) ? events : []);
  if (validated.length === 0) {
    return "_今天没有提取到明确事件。_";
  }
  return validated.flatMap((event) => {
    const id = event.id.length > 0 ? event.id : createEventId();
    const lines = [
      `#### ${EVENT_TYPE_LABELS[event.type]}｜${eventMarkdownText(event.title)}`,
      `<!-- mind-trace-event-id: ${eventMarkdownText(id)} -->`,
      `- 概要：${eventMarkdownText(event.summary)}`,
      `- 状态｜${event.status}：${EVENT_STATUS_LABELS[event.status]}`
    ];
    for (const trace of event.traces) {
      lines.push(`- 线索｜${trace.kind}｜${trace.certainty}｜${EVENT_TRACE_KIND_LABELS[trace.kind]}：${eventMarkdownText(trace.text)}`);
      if (trace.evidence.length > 0) {
        lines.push(`  - 依据：${eventMarkdownText(trace.evidence)}`);
      }
    }
    for (const argument of event.arguments) {
      lines.push(`- 论元｜${argument.role}｜${eventMarkdownText(argument.label)}｜${EVENT_KIND_LABELS[argument.entity.kind]}：${eventMarkdownText(argument.entity.name)}`);
    }
    for (const relation of event.relations) {
      lines.push(`- 关系｜${EVENT_RELATION_LABELS[relation.type]}｜${eventMarkdownText(relation.label)}｜${EVENT_KIND_LABELS[relation.subject.kind]}：${eventMarkdownText(relation.subject.name)}｜${EVENT_KIND_LABELS[relation.object.kind]}：${eventMarkdownText(relation.object.name)}`);
    }
    return [...lines, ""];
  }).join("\n").trimEnd();
}
function eventMarkdownSection(events, options: any = {}) {
  const generation = normalizeLlmGenerationMetadata(options.generation);
  const meta = {
    schema: EVENT_SCHEMA_VERSION,
    source: ["daily", "weekly", "manual"].includes(options.source) ? options.source : "daily",
    reviewed: options.reviewed === true,
    ...(generation === null ? {} : { llmProvider: generation.provider, llmModel: generation.model })
  };
  return `### 今日事件\n\n<!-- mind-trace-events: ${JSON.stringify(meta)} -->\n\n${eventMarkdownBody(events)}`;
}
function renderJournalSection(date, draft, entry, options: any = {}) {
  const literal = entry.original === true;
  const encode = literal ? writeOriginal : (value: string) => value;
  const insights = entry.insights.map((insight) => `- ${insight}`).join("\n");
  const facets = entry.facets.map(
    (facet) => `- **${facet.category.replace(/\n/g, " ")}**：${facet.summary.replace(/\n/g, " ")}`
  ).join("\n");
  const themes = entry.themes.map((theme) => `- ${theme}`).join("\n");
  const transcript = draft.answers.flatMap((answer) => [
    `> **${encode(answer.question.replace(/\r?\n/g, " "))}**`,
    ...encode(answer.answer).split("\n").map(quoteCalloutLine),
    ">"
  ]).join("\n");
  const marker = literal ? literalTranscriptTitle : transcriptTitle;
  const transcriptBlock = typeof options.transcriptMarkdown === "string" && options.transcriptMarkdown.trim().length > 0 ? options.transcriptMarkdown.replace(/\r?\n+$/, "") : [marker, transcript].join("\n");
  const generation = normalizeLlmGenerationMetadata(options.generation ?? draft.generation);
  const sessionMeta = {
    schema: JOURNAL_SCHEMA_VERSION,
    generatedAt: options.generatedAt ?? (/* @__PURE__ */ new Date()).toISOString(),
    source: literal ? "original" : options.source === "regenerated" ? "regenerated" : "conversation",
    ...(generation === null ? {} : { llmProvider: generation.provider, llmModel: generation.model })
  };
  return [
    `## ${options.time ?? localTimeString(date)}`,
    `<!-- mind-trace-session: ${JSON.stringify(sessionMeta)} -->`,
    "",
    "### 日记",
    "",
    literal ? writeOriginal(entry.diary) : normalizeDiaryText(entry.diary),
    "",
    eventMarkdownSection(entry.events, { generation }),
    "",
    "### 今日切片",
    "",
    facets,
    "",
    ...ratingComparisonLines(draft),
    ...(insights.trim().length > 0 ? ["### 今日回声", "", insights, ""] : []),
    ...(followupMarkdown(entry.microAction) ? ["### 明日微行动", "", followupMarkdown(entry.microAction), ""] : []),
    ...(followupMarkdown(entry.selfQuestion) ? ["### 留给自己的问题", "", followupMarkdown(entry.selfQuestion), ""] : []),
    "### 今日主题",
    "",
    themes,
    "",
    transcriptBlock
  ].join("\n");
}
function renderNewJournal(date, draft, entry) {
  const dateString = localDateString(date);
  const title = cleanJournalTitle(entry.journalTitle);
  const frontmatter = {
    "mind-trace": true,
    "mind-trace-version": JOURNAL_SCHEMA_VERSION,
    date: dateString,
    mood: draft.ratings?.mood == null ? [] : [draft.ratings.mood],
    energy: draft.ratings?.energy == null ? [] : [draft.ratings.energy],
    stress: draft.ratings?.stress == null ? [] : [draft.ratings.stress],
    themes: [...new Set(entry.themes)],
    generations: [draft.generation]
  };
  return [
    frontmatterText(frontmatter),
    "",
    title ? `# ${eventMarkdownText(title)}` : `# ${dateString} 心迹`,
    "",
    renderJournalSection(date, draft, entry),
    ""
  ].join("\n");
}
// A Markdown heading is outside the generated session. Keep it through
// event corrections, supplements and regeneration, including hand-written titles.
export function journalHeading(content: string) {
  const start = obsidian.getFrontMatterInfo(content).contentStart;
  const session = content.search(/^## \d{2}:\d{2}\s*$/m);
  const match = /^# [^\r\n]*/m.exec(content.slice(start, session));
  return match ? { text: parseEventMarkdownText(match[0].slice(2)), start: start + match.index, length: match[0].length } : null;
}

// The header and the optional historical comparison table must change in
// one guarded write. Only replace known score lists, preserving other YAML,
// comments, line endings, prose, and the original AI observations.
function editSelfRatings(content: string, ratings: SelfRatings) {
  const meta = parseFrontmatter(content);
  if (!journalMetadata(meta)) throw new Error("请先核对日记属性，未修改自评。");
  const previous = parseSavedJournal(content, meta).sessions[0].ratings;
  const keys = Object.keys(ratingNames) as (keyof SelfRatings)[];
  for (const key of keys) {
    if (ratings[key] !== null && !isSelfScore(ratings[key])) throw new Error("自评请选 1–5 分，或留空。");
  }
  const changed = keys.filter(key => ratings[key] !== previous[key].selfScore);
  if (!changed.length) return content;
  const { contentStart } = obsidian.getFrontMatterInfo(content);
  const header = content.slice(0, contentStart).replace(
    /^(mood|energy|stress):[ \t]*(?:\[[^\r\n#\]]*\]|\r?\n[ \t]*-[ \t]+(?:[1-5]|"[1-5]"|'[1-5]'))(?=[ \t]*(?:#|$))/gm,
    (original, key: keyof SelfRatings) => changed.includes(key) ? key + ": [" + (ratings[key] ?? "") + "]" : original
  );
  let body = content.slice(contentStart);
  const compared = changed.filter(key => previous[key].aiScore != null);
  if (compared.length) {
    const start = body.search(/^### 状态对照[ \t]*\r?$/m);
    if (start < 0) throw new Error("找不到状态对照表，未修改自评。");
    const nextHeading = body.indexOf("\n### ", start + 1);
    const end = nextHeading < 0 ? body.length : nextHeading;
    const pending = new Set(compared);
    const section = body.slice(start, end).replace(
      /^\| (心情|精力|压力) \| (?:[1-5]\/5|—) \| ([1-5])\/5 \| (?:一致|AI [高低] [1-4] 分|—) \|(?=[ \t]*\r?$)/gm,
      (row, label, ai) => {
        const key = compared.find(k => ratingNames[k] === label);
        if (!key) return row;
        if (!pending.delete(key) || previous[key].aiScore !== Number(ai)) throw new Error("状态对照中有重复或不一致的评分，未修改自评。");
        return comparisonRow(label, ratings[key], Number(ai));
      });
    if (pending.size) throw new Error("无法核对状态对照表，原文件已保留。");
    body = body.slice(0, start) + section + body.slice(end);
  }
  const updated = header + body;
  const next = parseSavedJournal(updated, parseFrontmatter(updated)).sessions[0].ratings;
  if (keys.some(key => next[key].selfScore !== ratings[key] || next[key].aiScore !== previous[key].aiScore)) {
    throw new Error("无法核对日记中的评分格式，原文件已保留。");
  }
  return updated;
}

function editReading(content: string, change: ReadingChange) {
  if ("ratings" in change) return editSelfRatings(content, change.ratings);
  if ("paragraph" in change) {
    if (change.undoFrom !== undefined) {
      if (editReading(change.undoFrom, { paragraph: change.paragraph }) !== content) throw new Error("日记已有其他修改，未撤销。");
      return change.undoFrom;
    }
    const old = parseSavedJournal(content, parseFrontmatter(content));
    const session = old.sessions[0];
    const result = reviseParagraph(content, session, change.paragraph);
    if (session.diary === result.diary) return content;
    const updated = session.highlights?.length ? editReading(result.content, { highlights: result.highlights }) : result.content;
    const parsed = parseSavedJournal(updated, parseFrontmatter(updated));
    const next = parsed.sessions[0];
    if (next.diary !== result.diary || parsed.date !== old.date || next.time !== session.time ||
      next.transcriptError !== session.transcriptError || next.transcriptAnswers.length !== result.answers.length ||
      next.transcriptAnswers.some((a,i) => a.answer !== result.answers[i] || a.question !== session.transcriptAnswers[i].question) ||
      JSON.stringify(next.events) !== JSON.stringify(session.events)) throw new Error("修改后无法完整读回日记，原文件已保留。");
    return updated;
  }
  if ("title" in change) {
    const title = cleanJournalTitle(change.title);
    if (!title || title.length > 60) throw new Error("请写一个 60 字以内的标题");
    const heading = journalHeading(content);
    const line = "# " + eventMarkdownText(title);
    if (heading) return content.slice(0, heading.start) + line + content.slice(heading.start + heading.length);
    const index = content.search(/^## \d{2}:\d{2}\s*$/m);
    if (index < 0) throw new Error("日记结构已改变，未添加标题");
    return content.slice(0, index) + line + (content.includes("\r\n") ? "\r\n\r\n" : "\n\n") + content.slice(index);
  }
  // Annotations live with their session. Never inject markup into the
  // diary, quotes, event evidence or model context.
  return content.replace(/<!--\s*mind-trace-session:\s*(\{[^\n]+\})\s*-->/, (_, raw) => {
    const meta = JSON.parse(raw);
    if (change.highlights.length) meta.highlights = change.highlights;
    else delete meta.highlights;
    const json = JSON.stringify(meta).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/#/g, "\\u0023");
    return `<!-- mind-trace-session: ${json} -->`;
  });
}
function isMindTraceFrontmatter(frontmatter, date = undefined) {
  return frontmatter?.["mind-trace"] === true && (date === void 0 || frontmatter.date === date);
}
function chooseJournalPath(folder, date, exists) {
  const preferred = `${folder}/${date}.md`;
  if (!exists(preferred)) {
    return preferred;
  }
  const fallback = `${folder}/${date}-心迹.md`;
  if (!exists(fallback)) {
    return fallback;
  }
  let suffix = 2;
  while (exists(`${folder}/${date}-心迹-${suffix}.md`)) {
    suffix += 1;
  }
  return `${folder}/${date}-心迹-${suffix}.md`;
}
function historyDateIncluded(date, historyDays, now) {
  if (historyDays === 0) {
    return false;
  }
  const threshold = localDateString(addLocalDays(now, -historyDays));
  const today = localDateString(now);
  return date >= threshold && date < today;
}
function extractSections(content) {
  const sessionBlocks = content.split(/^## \d{2}:\d{2}\s*$/m).slice(1);
  const excerpts = sessionBlocks.flatMap((block) => {
    const diary = /### 日记\s*\n+([\s\S]*?)(?=\n### |\n> \[!|$)/.exec(block);
    const events = /### 今日事件\s*\n+([\s\S]*?)(?=\n### |\n> \[!|$)/.exec(block);
    const action = /### 明日微行动\s*\n+([\s\S]*?)(?=\n### |\n> \[!|$)/.exec(
      block
    );
    if (diary?.[1] === void 0) {
      return [];
    }
    const parts = [`日记：${diary[1].trim()}`];
    if (events?.[1] !== void 0 && !events[1].includes("今天没有提取到明确事件")) {
      try {
        parseEventSectionMeta(events[1]);
        parts.push(`事件与元素：${events[1].trim()}`);
      } catch {
      }
    }
    if (action?.[1] !== void 0) {
      parts.push(`微行动：${action[1].trim()}`);
    }
    return [parts.join("\n")];
  });
  return excerpts.join("\n\n");
}
function insertSessionEventSection(content, sessionIndex, events, options: any = {}) {
  const headings = [...content.matchAll(/^## \d{2}:\d{2}\s*$/gm)];
  if (headings.length !== 1 || sessionIndex !== 0) throw new Error("日记必须只有一篇正文");
  const heading = headings[0];
  if (heading === void 0) {
    throw new Error("待补全的日记会话已经不存在");
  }
  const blockStart = heading.index + heading[0].length;
  const blockEnd = content.length;
  const block = content.slice(blockStart, blockEnd);
  if (block.includes("### 今日事件")) {
    throw new Error("事件章节已经存在");
  }
  const nextSection = block.indexOf("\n### 今日切片");
  if (nextSection === -1) {
    throw new Error("找不到今日切片，无法安全插入事件章节");
  }
  const insertion = `\n\n${eventMarkdownSection(events, options)}\n`;
  const absolute = blockStart + nextSection;
  const updated = `${content.slice(0, absolute)}${insertion}${content.slice(absolute)}`;
  return updated;
}
function replaceSessionEventSection(content, sessionIndex, events, options: any = {}) {
  const validated = validateEvents(events);
  const headings = [...content.matchAll(/^## \d{2}:\d{2}\s*$/gm)];
  if (headings.length !== 1 || sessionIndex !== 0) throw new Error("日记必须只有一篇正文");
  const heading = headings[0];
  if (heading === void 0) {
    throw new Error("要修改的日记会话已经不存在");
  }
  const blockStart = heading.index + heading[0].length;
  const blockEnd = content.length;
  const block = content.slice(blockStart, blockEnd);
  const eventHeading = /^### 今日事件\s*$/m.exec(block);
  if (eventHeading === null) {
    return insertSessionEventSection(content, sessionIndex, validated, options);
  }
  const following = /^### .+$/gm;
  following.lastIndex = eventHeading.index + eventHeading[0].length;
  const nextHeading = following.exec(block);
  if (nextHeading === null) {
    throw new Error("找不到事件章节后的内容，无法安全保存修改");
  }
  const replacement = `${eventMarkdownSection(validated, options)}\n\n`;
  const updatedBlock = `${block.slice(0, eventHeading.index)}${replacement}${block.slice(nextHeading.index)}`;
  return `${content.slice(0, blockStart)}${updatedBlock}${content.slice(blockEnd)}`;
}
function regeneratedSessionValue(source, entry, assessment, generation = null) {
  return {
    ...source,
    version: JOURNAL_SCHEMA_VERSION,
    source: "regenerated",
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    generation: normalizeLlmGenerationMetadata(generation ?? source.generation),
    diary: entry.diary,
    events: entry.events,
    eventState: "ready",
    eventSchema: EVENT_SCHEMA_VERSION,
    eventSource: "daily",
    eventReviewed: false,
    facets: entry.facets,
    ratings: Object.fromEntries(Object.entries<any>(source.ratings).map(([key, value]) =>
      [key, assessment?.[key] ? { selfScore: value.selfScore, aiScore: assessment[key].score, reason: assessment[key].reason } : value])),
    insights: entry.insights,
    microAction: entry.microAction,
    selfQuestion: entry.selfQuestion,
    themes: entry.themes
  };
}
function regeneratedSessionMarkdown(documentDate, replacement) {
  const draft = {
    entryDate: documentDate,
    ratings: {
      mood: replacement.source.ratings.mood.selfScore,
      energy: replacement.source.ratings.energy.selfScore,
      stress: replacement.source.ratings.stress.selfScore
    },
    answers: replacement.source.transcriptAnswers,
    aiAssessment: replacement.assessment
  };
  return renderJournalSection(parseLocalDate(documentDate) ?? (/* @__PURE__ */ new Date()), draft, replacement.entry, {
    time: replacement.source.time,
    source: "regenerated",
    generatedAt: replacement.generatedAt,
    generation: replacement.generation,
    transcriptMarkdown: replacement.source.transcriptMarkdown
  });
}
function updateJournalHeaderText(content, themes, generations = []) {
  const info = (0, obsidian.getFrontMatterInfo)(content);
  if (!info.exists) {
    throw new Error("日记属性已损坏");
  }
  const parsed = (0, obsidian.parseYaml)(info.frontmatter);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed) || parsed["mind-trace"] !== true) {
    throw new Error("日记属性已损坏");
  }
  parsed["mind-trace-version"] = JOURNAL_SCHEMA_VERSION;
  parsed.themes = [...new Set(themes)];
  const merged = mergeLlmGenerationMetadata(generations);
  parsed["llm-providers"] = merged.providers;
  parsed["llm-models"] = merged.models;
  if (parsed["llm-providers"].length === 0) delete parsed["llm-providers"];
  if (parsed["llm-models"].length === 0) delete parsed["llm-models"];
  const yaml = (0, obsidian.stringifyYaml)(parsed);
  const updated = `${content.slice(0, info.from)}${yaml}${content.slice(info.to)}`;
  const updatedInfo = (0, obsidian.getFrontMatterInfo)(updated);
  const updatedFrontmatter = updatedInfo.exists ? (0, obsidian.parseYaml)(updatedInfo.frontmatter) : null;
  if (typeof updatedFrontmatter !== "object" || updatedFrontmatter === null || Array.isArray(updatedFrontmatter) || updatedFrontmatter["mind-trace"] !== true || updatedFrontmatter["mind-trace-version"] !== JOURNAL_SCHEMA_VERSION) {
    throw new Error("日记属性更新失败");
  }
  return updated;
}
function replaceJournalSessionsContent(content, document2, replacements) {
  const headings = [...content.matchAll(/^## \d{2}:\d{2}\s*$/gm)];
  if (headings.length !== 1 || replacements.length !== 1 || replacements[0].sessionIndex !== 0) throw new Error("只能更新当天的一篇日记");
  let updated = `${content.slice(0, headings[0].index)}${regeneratedSessionMarkdown(document2.date, replacements[0])}\n`;
  const parsed = parseSavedJournal(updated, parseFrontmatter(updated));
  const previous = document2.sessions[0];
  const anchored = storedHighlights(previous.highlights, highlightText(previous));
  const highlights = storedHighlights(anchored, highlightText(parsed.sessions[0]));
  if (highlights.length) updated = editReading(updated, { highlights });
  return updateJournalHeaderText(
    updated,
    parsed.sessions.flatMap((session) => session.themes),
    parsed.sessions.flatMap((session) => [session.generation, session.eventGeneration])
  );
}
var JournalRepository = class {
  declare app: any;
  declare assertOperational: () => void;
  constructor(app, assertOperational = () => {}) {
    this.app = app;
    this.assertOperational = assertOperational;
  }
  saving = false;
  savedDates = new Map<string, { path: string; mtime: number }>();
  async updateReading(file: obsidian.TFile, expected: string, change: ReadingChange, guard: () => void = () => {}) {
    if (!(file instanceof obsidian.TFile)) throw new Error("日记已移动或删除");
    const path = file.path;
    const mtime = file.stat.mtime;
    const updated = editReading(expected, "highlights" in change ? {
      highlights: storedHighlights(change.highlights, highlightText(parseSavedJournal(expected, parseFrontmatter(expected)).sessions[0]))
    } : change);
    if (updated === expected) return expected;
    parseSavedJournal(updated, parseFrontmatter(updated));
    const check = () => {
      this.assertOperational();
      guard();
      if (file.path !== path || this.app.vault.getAbstractFileByPath(path) !== file) throw new Error("日记已移动或删除");
      checkJournalEditor(this.app, file, expected);
    };
    check();
    const original = await prepareFileVersion(this.app, file, mtime, check);
    await this.app.vault.process(file, (current) => {
      check();
      if (current !== original || current !== expected || file.path !== path || file.stat.mtime !== mtime ||
        this.app.vault.getAbstractFileByPath(path) !== file) throw new Error("日记已在其他位置更新，未覆盖。请重新打开后再试。");
      return updated;
    });
    return updated;
  }
  async save(draft, entry, settings, date = /* @__PURE__ */ new Date(), check = () => {}) {
    if (this.saving) {
      throw new Error("日记正在保存，请稍候");
    }
    this.saving = true;
    try {
      const folder = resolveJournalFolder(settings);
      await this.ensureFolder(folder);
      const dateString = localDateString(date);
      const existing = await this.findDateFileFresh(folder, dateString);
      if (existing !== null) throw new Error(`${dateString} 已有日记，请打开原篇修改；当前草稿已保留`);
      const path = chooseJournalPath(
        folder,
        dateString,
        (candidate) => this.app.vault.getAbstractFileByPath(candidate) !== null
      );
      this.assertOperational();
      const content = renderNewJournal(date, draft, entry);
      if (entry.original) {
        const session = parseSavedJournal(content, parseFrontmatter(content)).sessions[0];
        if (session.transcriptError || session.diary !== entry.diary || session.transcriptAnswers.length !== draft.answers.length ||
          session.transcriptAnswers.some((item, i) => item.answer !== draft.answers[i].answer.trim())) {
          throw new Error("没有完整读回原文，未写入日记。请检查文字格式");
        }
      }
      check();
      const file = await this.app.vault.create(path, content);
      this.savedDates.set(`${folder}|${dateString}`, { path: file.path, mtime: file.stat.mtime });
      return file;
    } finally {
      this.saving = false;
    }
  }
  async recentContext(settings, now = /* @__PURE__ */ new Date()) {
    if (settings.historyDays === 0) {
      return "";
    }
    const candidates = this.app.vault.getMarkdownFiles().flatMap((file) => {
      const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (frontmatter === void 0 || !isMindTraceFrontmatter(frontmatter) || typeof frontmatter.date !== "string" || !historyDateIncluded(
        frontmatter.date,
        settings.historyDays,
        now
      )) {
        return [];
      }
      return [{ file, date: frontmatter.date }];
    }).sort((left, right) => left.date.localeCompare(right.date));
    const excerpts = [];
    for (const candidate of candidates) {
      const content = await this.app.vault.cachedRead(candidate.file);
      const sections = extractSections(content);
      if (sections.length > 0) {
        excerpts.push(`【${candidate.date}】
${sections}`);
      }
    }
    return excerpts.join("\n\n");
  }
  async supplementDiary(file, answers, expectedMtime, day?: string) {
    if (!(file instanceof obsidian.TFile)) throw new Error("日记文件不存在");
    let updated = "";
    this.assertOperational();
    const original = await prepareFileVersion(this.app, file, expectedMtime, this.assertOperational);
    await this.app.vault.process(file, (content) => {
      if (content !== original) throw new Error("日记内容已改变，未覆盖");
      checkJournalEditor(this.app, file, original);
      this.assertOperational();
      if (this.app.vault.getAbstractFileByPath(file.path) !== file || file.stat.mtime !== expectedMtime) throw new Error("日记在补充期间发生了修改，请重新打开后再保存");
      const crlf = content.includes("\r\n");
      if (crlf) content = content.replace(/\r\n/g,"\n");
      const parsed = parseSavedJournal(content, parseFrontmatter(content));
      if (day && parsed.date !== day) throw new Error("日记的日期已变化，未写入补充");
      const headings = [...content.matchAll(/^## \d{2}:\d{2}\s*$/gm)];
      const last = headings[0];
      if (!last || !parsed.sessions.length) throw new Error("无法找到日记正文，未写入补充");
      const block = content.slice(last.index);
      const bodyStart = block.indexOf("### 日记");
      const nextSection = bodyStart < 0 ? -1 : block.indexOf("\n### ", bodyStart + 7);
      if (bodyStart < 0 || nextSection < 0) throw new Error("日记正文结构无法识别，未写入补充");
      const session = parsed.sessions[0];
      const literal = session.source === "original";
      const words = answers.map(item => String(item.answer).trim()).join("\n\n");
      const copy = writeOriginal(words);
      const supplement = literal ? copy : supplementTitle + "\n\n" + copy.split("\n").map(quoteCalloutLine).join("\n");
      const position = last.index + nextSection;
      updated = `${content.slice(0, position).trimEnd()}\n\n${supplement}\n${content.slice(position)}`;
      // Preserve the original raw answers and append the user's additional answers for future regeneration.
      if (session.transcriptMarkdown) {
        const previous = session.transcriptMarkdown;
        if (!previous.startsWith(literalTranscriptTitle) && (copy !== words || answers.some(a => writeOriginal(String(a.question)) !== a.question))) {
          const index = updated.lastIndexOf(previous);
          if (index < 0) throw new Error("无法核对原始问答，未写入补充");
          updated = updated.slice(0, index) + asLiteralTranscript(previous) + updated.slice(index + previous.length);
        }
        const extra = answers.flatMap((answer) => [
          `> **${writeOriginal(String(answer.question).replace(/\n/g, " "))}**`,
          ...writeOriginal(String(answer.answer)).split("\n").map(quoteCalloutLine),
          ">"
        ]).join("\n");
        updated = `${updated.trimEnd()}\n>\n${extra}\n`;
      }
      const next = parseSavedJournal(updated, parseFrontmatter(updated)).sessions[0];
      if (next.diary !== [session.diary, words].filter(Boolean).join("\n\n")) {
        throw new Error("未能完整追加正文，原日记保持不变");
      }
      if (session.transcriptMarkdown && !session.transcriptError &&
        (next.transcriptError || next.transcriptAnswers.length !== session.transcriptAnswers.length + answers.length ||
          session.transcriptAnswers.some((item, i) => next.transcriptAnswers[i].answer !== item.answer ||
            next.transcriptAnswers[i].question !== item.question) ||
          answers.some((item, i) => next.transcriptAnswers[session.transcriptAnswers.length + i].answer !== item.answer.trim()))) {
        throw new Error("未能完整追加原话，原日记保持不变");
      }
      if (crlf) updated = updated.replace(/\n/g,"\r\n");
      return updated;
    });
    return updated;
  }
  async updateSessionEvents(file, sessionIndex, events, expectedMtime) {
    if (!(file instanceof obsidian.TFile)) {
      throw new Error("日记文件已经移动或删除");
    }
    if (typeof expectedMtime !== "number" || file.stat.mtime !== expectedMtime) {
      throw new Error("日记在编辑期间发生了修改，请重新检查后再保存");
    }
    const filePath = file.path;
    let updated = "";
    this.assertOperational();
    const original = await prepareFileVersion(this.app, file, expectedMtime, this.assertOperational);
    await this.app.vault.process(file, (content) => {
      if (content !== original) throw new Error("日记内容已改变，未覆盖");
      this.assertOperational();
      const current = this.app.vault.getAbstractFileByPath(filePath);
      if (!(current instanceof obsidian.TFile) || current.stat.mtime !== expectedMtime) {
        throw new Error("日记在编辑期间发生了修改，请重新检查后再保存");
      }
      updated = replaceSessionEventSection(content, sessionIndex, events, { source: "manual", reviewed: true });
      return updated;
    });
    return updated;
  }
  async updateJournalSessions(file, document2, replacements, expectedMtime) {
    if (!(file instanceof obsidian.TFile) || file.stat.mtime !== expectedMtime) {
      throw new Error("日记在生成校样后发生了修改，请重新生成后再保存");
    }
    const filePath = file.path;
    let updated = "";
    this.assertOperational();
    const original = await prepareFileVersion(this.app, file, expectedMtime, this.assertOperational);
    await this.app.vault.process(file, (content) => {
      if (content !== original) throw new Error("日记内容已改变，未覆盖");
      this.assertOperational();
      const current = this.app.vault.getAbstractFileByPath(filePath);
      if (!(current instanceof obsidian.TFile) || current.stat.mtime !== expectedMtime) {
        throw new Error("日记在读取期间发生了修改，请重新生成后再保存");
      }
      updated = replaceJournalSessionsContent(content, document2, replacements);
      parseSavedJournal(updated, parseFrontmatter(updated));
      return updated;
    });
    return updated;
  }
  async applyEventBackfill(results, onProgress = null) {
    const grouped = /* @__PURE__ */ new Map();
    for (const result of results) {
      const values = grouped.get(result.source.filePath) ?? [];
      values.push(result);
      grouped.set(result.source.filePath, values);
    }
    const blocked = /* @__PURE__ */ new Map();
    for (const [filePath, fileResults] of grouped) {
      const file = this.app.vault.getAbstractFileByPath(filePath);
      if (!(file instanceof obsidian.TFile)) {
        blocked.set(filePath, `日记文件已经移动或删除：${filePath}`);
        continue;
      }
      const expectedMtime = fileResults[0]?.source.fileMtime;
      if (typeof expectedMtime !== "number" || file.stat.mtime !== expectedMtime) {
        blocked.set(filePath, `日记在校准期间发生了修改：${filePath}`);
      }
    }
    const succeeded = [];
    const failed = [];
    let processed = 0;
    for (const [filePath, fileResults] of grouped) {
      const blockedMessage = blocked.get(filePath);
      if (blockedMessage !== void 0) {
        failed.push(...fileResults.map((result) => ({ date: result.source.date, time: result.source.time, filePath, message: blockedMessage })));
        processed += 1;
        onProgress?.(processed, grouped.size, filePath);
        continue;
      }
      try {
        const file = this.app.vault.getAbstractFileByPath(filePath);
        if (!(file instanceof obsidian.TFile)) {
          throw new Error("日记文件已经移动或删除");
        }
        const expectedMtime = fileResults[0]?.source.fileMtime;
        if (typeof expectedMtime !== "number" || file.stat.mtime !== expectedMtime) {
          throw new Error("日记在提取后发生了修改，已跳过以避免覆盖");
        }
        this.assertOperational();
        const original = await prepareFileVersion(this.app, file, expectedMtime, this.assertOperational);
        await this.app.vault.process(file, (currentContent) => {
          if (currentContent !== original) throw new Error("日记内容已改变，未覆盖");
          this.assertOperational();
          const current = this.app.vault.getAbstractFileByPath(filePath);
          if (!(current instanceof obsidian.TFile) || current.stat.mtime !== expectedMtime) {
            throw new Error("日记在读取期间发生了修改，已跳过以避免覆盖");
          }
          if (fileResults.length !== 1 || fileResults[0].source.sessionIndex !== 0) throw new Error("每天只能更新一篇日记的事件");
          const result = fileResults[0];
          const options = { source: "weekly", reviewed: false, generation: result.generation };
          const updated = result.source.eventState === "missing" ? insertSessionEventSection(currentContent, 0, result.events, options) : replaceSessionEventSection(currentContent, 0, result.events, options);
          const document2 = parseSavedJournal(updated, parseFrontmatter(updated));
          return updateJournalHeaderText(
            updated,
            document2.sessions.flatMap((session) => session.themes),
            document2.sessions.flatMap((session) => [session.generation, session.eventGeneration])
          );
        });
        succeeded.push(...fileResults.map((result) => ({ date: result.source.date, time: result.source.time, filePath })));
      } catch (error) {
        failed.push(...fileResults.map((result) => ({ date: result.source.date, time: result.source.time, filePath, message: errorMessage(error) })));
      } finally {
        processed += 1;
        onProgress?.(processed, grouped.size, filePath);
      }
    }
    return { succeeded, failed };
  }
  // A reader can display a diary moved outside the configured folder. A note
  // started there must never silently land in a second diary or a new draft.
  async quickEntryFile(folder: string, day: string, readerPath?: string) {
    if (!readerPath) return this.findDateFileFresh(folder, day);
    const file = this.app.vault.getAbstractFileByPath(readerPath);
    if (file instanceof obsidian.TFile) {
      const metadata = parseFrontmatter(await this.app.vault.read(file));
      if (journalMetadata(metadata, day)) return file;
    }
    throw new Error("原日记的日期或位置已变化，请重新打开日记");
  }
  async findDateFilesFresh(folder: string, date: string, exclude?: obsidian.TFile) {
    const matches: obsidian.TFile[] = [];
    // Only read possible matches and unindexed files in the journal folder.
    // This also catches a fresh sync conflict while metadata is catching up.
    for (const file of this.app.vault.getMarkdownFiles()) {
      const cached = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (file === exclude || cached?.["mind-trace-backup"] || file.path.includes("/历史版本/")) continue;
      if (!journalMetadata(cached, date) && !(file.path.startsWith(folder + "/") &&
        (!cached || cached.date === date || !cached.date || filenameDate(file.path) === date))) continue;
      const content = await this.app.vault.read(file);
      let metadata;
      try { metadata = parseFrontmatter(content); }
      catch {
        if (journalMetadata(cached, date) || (filenameDate(file.path) === date &&
          /mind-trace-session:|^mind-trace: *true/m.test(content))) throw new JournalNeedsCheck(date);
        continue;
      }
      if (journalMetadata(metadata, date)) matches.push(file);
      else if (filenameDate(file.path) === date && !parseLocalDate(metadata.date) && /<!--\s*mind-trace-session:/.test(content))
        throw new JournalNeedsCheck(date);
    }
    return matches;
  }
  async findDateFileFresh(folder, date) {
    const files = await this.findDateFilesFresh(folder,date);
    if (files.length > 1) throw new AmbiguousJournal(date);
    return files[0] ?? null;
  }
  findDateFiles(folder: string, date: string) {
    const matches = new Set<obsidian.TFile>();
    const saved = this.savedDates.get(`${folder}|${date}`);
    if (saved) {
      const file = this.app.vault.getAbstractFileByPath(saved.path);
      if (file instanceof obsidian.TFile && file.stat.mtime === saved.mtime) matches.add(file);
      else this.savedDates.delete(`${folder}|${date}`);
    }
    for (const file of this.app.vault.getMarkdownFiles()) {
      const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (journalMetadata(frontmatter, date)) matches.add(file);
    }
    return [...matches];
  }
  findDateFile(folder, date) {
    const files = this.findDateFiles(folder,date);
    return files.length === 1 ? files[0] : null;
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
        throw new Error(`无法创建日记目录：${current} 已经是文件`);
      }
    }
  }
};
