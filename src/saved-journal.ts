import { fileProblem, readingProblem, readingStatus } from "./page-feedback";
import { entrySource, rediscoverHistorySessions, relatedOriginal, suggested } from "./reading-returns";
import { readingSnapshot } from "./local-diary";
import { readingOptions } from "./reading-feedback-ui";
import { openSeeingSource } from "./seeing-source";
import { composeFolio, type PageLandscape } from "./journal-folio";
import { JournalProgress } from "./event-progress";
import { mountParagraphEditing } from "./paragraph-editor";
import { ratingAction } from "./rating-editor";
import { JournalLaterReading } from "./journal-later-ui";
import { readOriginal, literalTranscriptTitle, readSupplementedDiary, transcriptTitle } from "./original-journal";
import { locateAnswer } from "./answer-reference";
import { readingCopy, highlightText, suggestedJournalTitle, type ReadingChange } from "./journal-reading";
import { resolveHighlights } from "./reading-highlights";
import { focusPendingHighlight, mountReadingHighlights, renderReadingTitle } from "./journal-reading-ui";
import { clearReadingHighlightFocus, focusReadingHighlight } from "./journal-highlights";
import { installReaderBar, watchPaneToolbar } from "./reader-bar";
import { ReportDeliveryCard } from "./report-delivery";
import { callbackMemoryRecords } from "./long-memory";
import { parseFollowupMarkdown, followupItems } from "./journal-followups";
import { mergeJournalFacets, uniqueJournalText } from "./journal-dedup";
// src/saved-journal-view.ts
import * as obsidian from "obsidian";
import { EVENT_KIND_LABELS, EVENT_LABEL_KINDS, EVENT_RELATION_LABEL_VALUES, EVENT_ROLES, EVENT_ROLE_LABELS, EVENT_ROLE_LABEL_VALUES, EVENT_SCHEMA_VERSION, EVENT_STATUSES, EVENT_STATUS_LABELS, EVENT_STATUS_LABEL_VALUES, EVENT_TRACE_CERTAINTIES, EVENT_TRACE_CERTAINTY_LABELS, EVENT_TRACE_KINDS, EVENT_TRACE_KIND_LABELS, EVENT_TRACE_KIND_LABEL_VALUES, EVENT_TRACE_KIND_LAYERS, EVENT_TRACE_LAYER_LABELS, EVENT_TYPE_LABELS, EVENT_TYPE_LABEL_VALUES, JOURNAL_SCHEMA_VERSION, MAX_SESSION_EVENTS, eventEntityKey, normalizeDiaryText, normalizeEvent, normalizeEventElementName, normalizeEventEntity, normalizeEventRelation, validateEvents } from "./conversation";
import { addLocalDays, localDateString, parseLocalDate, parseLocalTime, periodWeekStart } from "./date-utils";
import { callbackCorrectionDetected, callbackShownToday, growthCandidates, rankCallbackCandidates, repetitionPenalty } from "./continuity";
import { viewpointSignalsFromRecords } from "./evidence";
import { EventEditor, generateCallbackConversationReply, generateEventBackfill, generateJournal } from "./generation";
import { renderJournalEvents, renderJournalSurface } from "./journal-surface";
import { errorMessage } from "./journal-view";
import { calculateStreaks, collectMetrics, updateMetricsFile, validScores } from "./metrics";
import { renderPrivacyGate } from "./privacy";
import { llmGenerationFromProvider, normalizeLlmGenerationMetadata } from "./llm-metadata";
import { JournalRegenerationPreviewModal, attachLlmActivityStatus, captureMindTraceContext, confirmMindTraceFileDeletion, openMindTraceOperation, restoreMindTraceContext } from "./providers";
import { mindTraceDocument, mindTraceWindow, showMindTraceNotice } from "./runtime-preamble";
import { PROVIDER_LABELS } from "./settings";
import { journalHeading, parseEventMarkdownText } from "./storage";

export { JournalHistoryIndex, SAVED_JOURNAL_VIEW_TYPE, SavedJournalView, aggregateEventRecords, clearParsedJournalCaches, createHistoryQuery, createTrajectoryQuery, eventArgumentKey, eventElementKey, eventEntityDisambiguationProfiles, filterTrajectoryEventRecords, flattenHistoryEventRecords, historyDateBounds, historyExcerpt, historyQueryIsActive, historyQueryTextIsActive, historySearchTokens, invalidateParsedJournal, mapWithConcurrency, normalizeHistoryText, parseEventSectionMeta, parseEventTraces, parseFrontmatter, parseHistoryQuery, parseSavedJournal, queryHistorySessions, readParsedJournal, rediscoverHistorySessions, renderEventLedger, renderEventTraces, renderSession, trajectoryDateBounds, trajectoryEntitySummaries, trajectoryEventStats };

// src/saved-journal.ts
var RATING_LABELS = {
  mood: "心情",
  energy: "精力",
  stress: "压力"
};
function savedIconLabel(parent, iconName, text, className = "mind-trace-icon-label") {
  const label = parent.createSpan({ cls: className });
  const icon = label.createSpan({ cls: "mind-trace-icon", attr: { "aria-hidden": "true" } });
  obsidian.setIcon(icon, iconName);
  label.createSpan({ text });
  return label;
}
function savedButton(parent, className, iconName, text, attrs = {}) {
  const button = parent.createEl("button", { cls: className, attr: { type: "button", ...attrs } });
  savedIconLabel(button, iconName, text);
  return button;
}
function sectionBlock(block, heading) {
  const marker = `### ${heading}`;
  const start = block.indexOf(marker);
  if (start === -1) {
    return "";
  }
  const contentStart = start + marker.length;
  const nextHeading = block.indexOf("\n### ", contentStart);
  return block.slice(contentStart, nextHeading === -1 ? block.length : nextHeading).trim();
}
function sectionText(block, heading) {
  const section = sectionBlock(block, heading);
  const callout = section.indexOf("\n> [!");
  return (callout === -1 ? section : section.slice(0, callout)).trim();
}
function frontmatterNumberArray(frontmatter, key) {
  const value = frontmatter[key];
  if (Array.isArray(value) && value.length > 1) throw new Error("每天只能为每项自评记一个分数");
  const ratings = validScores(value);
  if (!ratings) throw new Error(`日记属性 ${key} 应为 1–5 的整数列表，未评分时请填 []`);
  return ratings;
}
function frontmatterThemes(frontmatter) {
  const value = frontmatter.themes;
  if (!Array.isArray(value)) {
    throw new Error("日记属性 themes 已损坏");
  }
  const themes = [];
  for (const item of value) {
    if (typeof item !== "string") {
      throw new Error("日记属性 themes 已损坏");
    }
    themes.push(item);
  }
  return themes;
}
function parseList(section) {
  return [...section.matchAll(/^- (.+)$/gm)].flatMap(
    (match) => match[1] === void 0 ? [] : [match[1]]
  );
}
function parseFacets(section) {
  return [...section.matchAll(/^- \*\*(.+?)\*\*：(.+)$/gm)].flatMap(
    (match) => match[1] === void 0 || match[2] === void 0 ? [] : [{ category: match[1], summary: match[2] }]
  );
}
function parseEventSectionMeta(section) {
  const raw = /<!--\s*mind-trace-events:\s*(\{[^\n]+\})\s*-->/.exec(section)?.[1];
  if (raw === void 0) {
    throw new Error("事件章节缺少版本标记");
  }
  const value = JSON.parse(raw);
  if (Number(value.schema) !== EVENT_SCHEMA_VERSION) {
    throw new Error(`事件结构版本不匹配（当前需要 ${EVENT_SCHEMA_VERSION}）`);
  }
  return {
    schema: EVENT_SCHEMA_VERSION,
    source: ["daily", "weekly", "manual"].includes(value.source) ? value.source : "daily",
    reviewed: value.reviewed === true,
    generation: normalizeLlmGenerationMetadata({ provider: value.llmProvider, model: value.llmModel })
  };
}
function parseEventTraces(eventBlock) {
  const matches = [...eventBlock.matchAll(/^- 线索｜(.+?)｜(.+?)｜(.+?)：(.+)$/gm)];
  return matches.map((match, index) => {
    const kindText = parseEventMarkdownText(match[1] ?? "fact");
    const certaintyText = parseEventMarkdownText(match[2] ?? "stated");
    const kind = EVENT_TRACE_KINDS.includes(kindText) ? kindText : EVENT_TRACE_KIND_LABEL_VALUES[kindText] ?? "fact";
    const certainty = EVENT_TRACE_CERTAINTIES.includes(certaintyText) ? certaintyText : "stated";
    const start = match.index + match[0].length;
    const end = matches[index + 1]?.index ?? eventBlock.length;
    const evidence = parseEventMarkdownText(/^ {2}- 依据：(.+)$/m.exec(eventBlock.slice(start, end))?.[1] ?? "");
    return {
      kind,
      layer: EVENT_TRACE_KIND_LAYERS[kind],
      certainty,
      text: parseEventMarkdownText(match[4] ?? ""),
      evidence
    };
  });
}
function parseSavedEvents(block) {
  if (!block.includes("### 今日事件")) {
    return { state: "missing", events: [] };
  }
  const section = sectionBlock(block, "今日事件");
  let meta;
  try {
    meta = parseEventSectionMeta(section);
  } catch (error) {
    return {
      state: "invalid",
      events: [],
      schema: EVENT_SCHEMA_VERSION,
      source: "daily",
      reviewed: false,
      error: error instanceof Error ? error.message : "事件章节版本无法识别"
    };
  }
  if (section.length === 0 || section.includes("今天没有提取到明确事件")) {
    return { state: "ready", events: [], ...meta };
  }
  try {
    const headings = [...section.matchAll(/^#### (.+?)\s*$/gm)];
    if (headings.length === 0) {
      throw new Error("没有可识别的事件标题");
    }
    const events = headings.map((heading, index) => {
      const rawHeading = parseEventMarkdownText(heading[1] ?? "");
      const typeLabel = rawHeading.includes("｜") ? rawHeading.slice(0, rawHeading.indexOf("｜")).trim() : "";
      const type = EVENT_TYPE_LABEL_VALUES[typeLabel] ?? "other";
      const title = typeLabel.length > 0 && EVENT_TYPE_LABEL_VALUES[typeLabel] !== void 0 ? rawHeading.slice(rawHeading.indexOf("｜") + 1).trim() : rawHeading;
      const start = heading.index + heading[0].length;
      const end = headings[index + 1]?.index ?? section.length;
      const eventBlock = section.slice(start, end);
      const id = parseEventMarkdownText(/<!--\s*mind-trace-event-id:\s*(.+?)\s*-->/.exec(eventBlock)?.[1] ?? "");
      const summary = parseEventMarkdownText(/^- 概要：(.+)$/m.exec(eventBlock)?.[1] ?? "");
      const rawStatus = parseEventMarkdownText(/^- 状态｜(.+?)：/m.exec(eventBlock)?.[1] ?? "");
      const status = EVENT_STATUSES.includes(rawStatus) ? rawStatus : EVENT_STATUS_LABEL_VALUES[rawStatus];
      const traces = parseEventTraces(eventBlock);
      const arguments2 = [];
      for (const match of eventBlock.matchAll(/^- 论元｜(.+?)｜(.+?)｜(.+?)：(.+)$/gm)) {
        const roleCode = parseEventMarkdownText(match[1] ?? "related");
        const roleLabel = parseEventMarkdownText(match[2] ?? "相关");
        const kindLabel = parseEventMarkdownText(match[3] ?? "主题/概念");
        const name = parseEventMarkdownText(match[4] ?? "");
        const role = EVENT_ROLES.includes(roleCode) ? roleCode : EVENT_ROLE_LABEL_VALUES[roleLabel] ?? "related";
        const kind = EVENT_LABEL_KINDS[kindLabel] ?? "topic";
        if (name.length > 0) {
          arguments2.push({ role, label: roleLabel, entity: { kind, name } });
        }
      }
      if (arguments2.length === 0) {
        for (const match of eventBlock.matchAll(/^- 论元｜(.+?)｜(.+?)：(.+)$/gm)) {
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
          for (const match of eventBlock.matchAll(new RegExp(`^- ${label}：(.+)$`, "gm"))) {
            const name = parseEventMarkdownText(match[1] ?? "");
            if (name.length > 0) {
              arguments2.push({ role: "related", label: "相关", entity: { kind, name } });
            }
          }
        }
      }
      const relations = [];
      for (const match of eventBlock.matchAll(/^- 关系｜(.+?)｜(.+?)｜(.+?)：(.+?)｜(.+?)：(.+)$/gm)) {
        const typeText = parseEventMarkdownText(match[1] ?? "其他");
        const label = parseEventMarkdownText(match[2] ?? typeText);
        const subjectKind = EVENT_LABEL_KINDS[parseEventMarkdownText(match[3] ?? "")] ?? "topic";
        const subjectName = parseEventMarkdownText(match[4] ?? "");
        const objectKind = EVENT_LABEL_KINDS[parseEventMarkdownText(match[5] ?? "")] ?? "topic";
        const objectName = parseEventMarkdownText(match[6] ?? "");
        if (subjectName.length > 0 && objectName.length > 0) {
          relations.push({
            type: EVENT_RELATION_LABEL_VALUES[typeText] ?? "other",
            label,
            subject: { kind: subjectKind, name: subjectName },
            object: { kind: objectKind, name: objectName }
          });
        }
      }
      return { id, type, status, title, summary, traces, arguments: arguments2, relations };
    });
    return { state: "ready", events: validateEvents(events), ...meta };
  } catch (error) {
    return {
      state: "invalid",
      events: [],
      ...meta,
      error: error instanceof Error ? error.message : "今日事件格式无法识别"
    };
  }
}
function parseTranscriptBlock(block) {
  const marker = transcriptTitle;
  const start = block.indexOf(marker);
  if (start === -1) {
    return { text: "", markdown: "", answers: [], error: "这篇日记没有可用的原始问答" };
  }
  const raw = block.slice(start);
  const separator = /\n\n---\s*$/.exec(raw);
  const markdown = (separator === null ? raw : raw.slice(0, separator.index)).replace(/\r?\n+$/, "");
  const literal = literalTranscriptTitle;
  const encoded = markdown.startsWith(literal);
  const decode = encoded ? readOriginal : (value: string) => value;
  const quoted = markdown.slice(encoded ? literal.length : marker.length).split("\n").map((line) => line.replace(/^> ?/, ""));
  const answers = [];
  let current = null;
  let orphanContent = false;
  const questionMarkers = quoted.filter((line) => /^\*\*/.test(line.trim())).length;
  for (const line of quoted) {
    const question = /^\*\*(.+?)\*\*\s*$/.exec(line.trim());
    if (question !== null) {
      if (current !== null) answers.push(current);
      current = { question: (question[1] ?? "").trim(), lines: [] };
      continue;
    }
    if (current !== null) current.lines.push(line);
    else if (line.trim().length > 0) orphanContent = true;
  }
  if (current !== null) answers.push(current);
  const normalized = answers.map((answer) => ({
    question: decode(answer.question),
    answer: decode(answer.lines.join("\n").replace(/\n+$/g, "").trim()),
    kind: "saved"
  })).filter((answer) => answer.question.length > 0 && answer.answer.length > 0);
  const text = decode(quoted.join("\n").replace(/\*\*(.+?)\*\*/g, "$1").trim());
  return {
    text,
    markdown,
    answers: normalized,
    error: normalized.length === 0 ? "原始问答格式无法识别" : orphanContent || questionMarkers !== answers.length || normalized.length !== answers.length ? "原始问答包含空问题、空回答或无法识别的结构" : ""
  };
}
function parseSessionMeta(block) {
  const raw = /<!--\s*mind-trace-session:\s*(\{[^\n]+\})\s*-->/.exec(block)?.[1];
  if (raw === void 0) throw new Error("日记缺少当前格式的记录元数据");
  try {
    const value = JSON.parse(raw);
    if (Number(value.schema) !== JOURNAL_SCHEMA_VERSION) throw new Error("不支持的日记记录版本");
    return {
      schema: JOURNAL_SCHEMA_VERSION,
      highlights: value.highlights,
      generatedAt: typeof value.generatedAt === "string" ? value.generatedAt : "",
      source: value.source === "original" ? "original" : value.source === "regenerated" ? "regenerated" : "conversation",
      generation: normalizeLlmGenerationMetadata({ provider: value.llmProvider, model: value.llmModel })
    };
  } catch {
    throw new Error("日记记录元数据无效或版本不受支持");
  }
}
function parseRating(block, key, selfScore) {
  const section = sectionBlock(block, "状态对照");
  const label = RATING_LABELS[key];
  const row = new RegExp(
    `^\\| ${label} \\| (?:\\d/5|—) \\| (\\d)/5 \\|`,
    "m"
  ).exec(section);
  const reason = new RegExp(
    `^> - \\*\\*${label}\\*\\*：(.+)$`,
    "m"
  ).exec(section)?.[1];
  if (row?.[1] === void 0) {
    return { selfScore };
  }
  const aiScore = Number(row[1]);
  if (aiScore < 1 || aiScore > 5) {
    return { selfScore };
  }
  return reason === void 0 ? { selfScore, aiScore } : { selfScore, aiScore, reason };
}
function parseSavedJournal(content, frontmatter) {
  content = content.replace(/\r\n/g, "\n");
  if (typeof frontmatter.date !== "string") {
    throw new Error("日记日期已损坏");
  }
  const ratings = {
    mood: frontmatterNumberArray(frontmatter, "mood"),
    energy: frontmatterNumberArray(frontmatter, "energy"),
    stress: frontmatterNumberArray(frontmatter, "stress")
  };
  const dayThemes = frontmatterThemes(frontmatter);
  const fileVersion = Number(frontmatter["mind-trace-version"]);
  if (fileVersion !== JOURNAL_SCHEMA_VERSION) throw new Error("不支持的日记格式，请使用 Markdown 查看原文");
  const headings = [...content.matchAll(/^## (\d{2}:\d{2})\s*$/gm)];
  if (headings.length !== 1) {
    throw new Error("日记格式无效：每天只能有一篇正文，每项最多记一个分数，请在 Markdown 中检查内容");
  }
  const sessions = [(() => {
    const heading = headings[0];
    if (heading[1] === void 0) {
      throw new Error("日记记录时间已损坏");
    }
    const blockStart = heading.index + heading[0].length;
    const block = content.slice(blockStart);
    const mood = ratings.mood[0] ?? null;
    const energy = ratings.energy[0] ?? null;
    const stress = ratings.stress[0] ?? null;
    const savedThemes = parseList(sectionText(block, "今日主题"));
    const savedEvents = parseSavedEvents(block);
    const transcript = parseTranscriptBlock(block);
    const sessionMeta = parseSessionMeta(block);
    return {
      version: sessionMeta.schema,
      highlights: sessionMeta.highlights,
      generatedAt: sessionMeta.generatedAt,
      source: sessionMeta.source,
      generation: sessionMeta.generation,
      time: heading[1],
      diary: sessionMeta.source === "original" ? readOriginal(sectionText(block, "日记"))
        : readSupplementedDiary(sectionText(block, "日记"), normalizeDiaryText),
      events: savedEvents.events,
      eventState: savedEvents.state,
      eventSchema: savedEvents.schema ?? EVENT_SCHEMA_VERSION,
      eventSource: savedEvents.source ?? "daily",
      eventReviewed: savedEvents.reviewed === true,
      eventGeneration: savedEvents.generation ?? null,
      ...(savedEvents.error === void 0 ? {} : { eventError: savedEvents.error }),
      facets: mergeJournalFacets(parseFacets(sectionText(block, "今日切片"))),
      ratings: {
        mood: parseRating(block, "mood", mood),
        energy: parseRating(block, "energy", energy),
        stress: parseRating(block, "stress", stress)
      },
      insights: uniqueJournalText(parseList(sectionText(block, "今日回声"))),
      microAction: uniqueJournalText(parseFollowupMarkdown(sectionText(block, "明日微行动"))),
      selfQuestion: uniqueJournalText(parseFollowupMarkdown(sectionText(block, "留给自己的问题"))),
      themes: uniqueJournalText(savedThemes.length > 0 ? savedThemes : dayThemes),
      transcript: transcript.text,
      transcriptMarkdown: transcript.markdown,
      transcriptAnswers: transcript.answers,
      transcriptError: transcript.error
    };
  })()];
  const heading = journalHeading(content)?.text;
  const titled = heading && heading !== `${frontmatter.date} 心迹`;
  const shortNote = !titled && sessions[0].source === "original";
  return {
    journalTitle: titled ? heading : shortNote ? Number(frontmatter.date.slice(5, 7)) + " 月 " +
      Number(frontmatter.date.slice(8)) + " 日随记" : suggestedJournalTitle(sessions[0]),
    ...(shortNote ? { shortNote: true } : {}),
    version: fileVersion,
    date: frontmatter.date,
    sessions
  };
}
const PARSED_JOURNAL_CACHE_LIMIT = 500;
const parsedJournalCache = /* @__PURE__ */ new Map();
const parsedJournalInFlight = /* @__PURE__ */ new Map();
let parsedJournalCacheGeneration = 0;
function invalidateParsedJournal(filePath) {
  parsedJournalCacheGeneration += 1;
  const prefix = `${filePath}@`;
  for (const key of parsedJournalCache.keys()) {
    if (key.startsWith(prefix)) parsedJournalCache.delete(key);
  }
  for (const key of parsedJournalInFlight.keys()) {
    if (key.startsWith(prefix)) parsedJournalInFlight.delete(key);
  }
}
function clearParsedJournalCaches() {
  parsedJournalCacheGeneration += 1;
  parsedJournalCache.clear();
  parsedJournalInFlight.clear();
}
async function readParsedJournal(app, file, frontmatter) {
  const key = `${file.path}@${file.stat.mtime}`;
  const generation = parsedJournalCacheGeneration;
  const cached = parsedJournalCache.get(key);
  if (cached !== void 0) {
    parsedJournalCache.delete(key);
    parsedJournalCache.set(key, cached);
    return cached;
  }
  const inFlight = parsedJournalInFlight.get(key);
  if (inFlight !== void 0) {
    return inFlight;
  }
  const task = (async () => {
    const content = await app.vault.cachedRead(file);
    const document = parseSavedJournal(content, frontmatter);
    if (generation === parsedJournalCacheGeneration) parsedJournalCache.set(key, document);
    if (generation === parsedJournalCacheGeneration && parsedJournalCache.size > PARSED_JOURNAL_CACHE_LIMIT) {
      const oldest = parsedJournalCache.keys().next().value;
      if (oldest !== void 0) {
        parsedJournalCache.delete(oldest);
      }
    }
    return document;
  })();
  parsedJournalInFlight.set(key, task);
  try {
    return await task;
  } finally {
    if (parsedJournalInFlight.get(key) === task) parsedJournalInFlight.delete(key);
  }
}
async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  };
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results;
}
function normalizeHistoryText(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}
function tokenizeHistoryQuery(value) {
  const source = String(value ?? "");
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    while (index < source.length && /\s/.test(source[index])) index += 1;
    if (index >= source.length) break;
    let negative = false;
    if (source[index] === "-" && index + 1 < source.length) {
      negative = true;
      index += 1;
    }
    if (source[index] === '"') {
      index += 1;
      const start = index;
      while (index < source.length && source[index] !== '"') index += 1;
      tokens.push({ value: source.slice(start, index), quoted: true, negative });
      if (source[index] === '"') index += 1;
      continue;
    }
    const start = index;
    while (index < source.length && !/\s/.test(source[index])) index += 1;
    const token = source.slice(start, index);
    if (token.length > 0) tokens.push({ value: token, quoted: false, negative });
  }
  return tokens;
}
function parseHistoryQuery(value) {
  const groups = [];
  const negatives = [];
  let group = [];
  for (const token of tokenizeHistoryQuery(value)) {
    if (!token.negative && !token.quoted && /^or$/i.test(token.value)) {
      if (group.length > 0) {
        groups.push(group);
        group = [];
      }
      continue;
    }
    const normalized = normalizeHistoryText(token.value);
    if (normalized.length === 0) continue;
    const atom = { value: normalized, phrase: token.quoted };
    if (token.negative) negatives.push(atom);
    else group.push(atom);
  }
  if (group.length > 0) groups.push(group);
  const positive = groups.flat();
  return {
    groups,
    negatives,
    positive: [...new Map(positive.map((atom) => [atom.value, atom])).values()],
    hasAny: positive.length > 0 || negatives.length > 0
  };
}
function historySearchTokens(value) {
  return parseHistoryQuery(value).positive.map((atom) => atom.value);
}
function historySessionFields(session, journalTitle: string) {
  return [
    { key: "journalTitle", label: "日记标题", text: journalTitle, weight: 7 },
    { key: "events", label: "今日事件", text: session.events.map((event) => `${EVENT_TYPE_LABELS[event.type]}｜${EVENT_STATUS_LABELS[event.status]}｜${event.title}：${event.summary}\n${event.traces.map((trace) => `${EVENT_TRACE_KIND_LABELS[trace.kind]}：${trace.text}${trace.evidence.length > 0 ? `（原话：${trace.evidence}）` : ""}`).join(" · ")}\n${event.arguments.map((argument) => `${argument.label}｜${EVENT_KIND_LABELS[argument.entity.kind]}：${argument.entity.name}`).join(" · ")}\n${event.relations.map((relation) => `${relation.subject.name}${relation.label}${relation.object.name}`).join(" · ")}`).join("\n"), weight: 6 },
    { key: "themes", label: "主题", text: session.themes.join(" · "), weight: 5 },
    { key: "facets", label: "切片", text: session.facets.map((facet) => `${facet.category}：${facet.summary}`).join("\n"), weight: 5 },
    { key: "diary", label: "日记正文", text: session.diary, weight: 4 },
    { key: "insights", label: "今日回声", text: session.insights.join("\n"), weight: 3 },
    { key: "microAction", label: "微行动", text: followupItems(session.microAction).join("\n"), weight: 3 },
    { key: "selfQuestion", label: "自我问题", text: followupItems(session.selfQuestion).join("\n"), weight: 3 },
    { key: "transcript", label: "原始问答", text: session.transcript ?? "", weight: 1 }
  ].map((field) => ({ ...field, normalized: normalizeHistoryText(field.text) }));
}
function createHistorySession(filePath, document2, session, sessionIndex) {
  const fields = historySessionFields(session, document2.journalTitle);
  const entry = {
    id: `${filePath}#${sessionIndex}`,
    filePath,
    sessionIndex,
    journalTitle: document2.journalTitle,
    date: document2.date,
    time: session.time,
    mood: session.ratings.mood.selfScore,
    energy: session.ratings.energy.selfScore,
    stress: session.ratings.stress.selfScore,
    themes: [...new Set(session.themes)],
    facets: [...new Set(session.facets.map((facet) => facet.category))],
    events: session.events,
    eventState: session.eventState === "invalid" ? "invalid" : session.eventState === "missing" ? "missing" : "ready",
    eventError: typeof session.eventError === "string" ? session.eventError : "",
    eventSchema: Number.isInteger(session.eventSchema) ? session.eventSchema : 0,
    eventReviewed: session.eventReviewed === true,
    diary: session.diary,
    fields
  };
  // Local quote verification only. Exclude answers from JSON and object spreads.
  Object.defineProperty(entry, "answerTexts", { value: session.transcriptError ? [] : session.transcriptAnswers.map(pair => pair.answer) });
  Object.defineProperties(entry, {
    original: { value: session.source === "original" },
    noteTimes: { value: session.transcriptError ? [] : session.transcriptAnswers.map(pair =>
      /^随手记\s*·\s*((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(pair.question)?.[1] ?? "") }
  });
  // Keep saved selections local, outside serialized history and model payloads.
  if (Array.isArray(session.highlights) && session.highlights.length) {
    const { kept, pending } = resolveHighlights(session.highlights, highlightText(session));
    Object.defineProperty(entry, "keptLines", { value: kept });
    Object.defineProperty(entry, "pendingLines", { value: pending });
  }
  return entry;
}
function historyExcerpt(text, tokens, maximum = 150) {
  const compact = String(text ?? "").replace(/\s+/g, " ").trim();
  if (compact.length <= maximum) {
    return compact;
  }
  const normalized = normalizeHistoryText(compact);
  const firstMatch = tokens.map((token) => normalized.indexOf(token)).filter((index) => index >= 0).sort((left, right) => left - right)[0] ?? 0;
  const start = Math.max(0, Math.min(compact.length - maximum, firstMatch - Math.floor(maximum / 3)));
  return `${start > 0 ? "…" : ""}${compact.slice(start, start + maximum).trim()}${start + maximum < compact.length ? "…" : ""}`;
}
function historyQueryIsActive(query) {
  return historyQueryTextIsActive(query.text) || query.datePreset !== "all" || query.themes.size > 0 || query.facets.size > 0 || ["mood", "energy", "stress"].some((key) => query.ratings[key].min !== 1 || query.ratings[key].max !== 5);
}
function historyQueryTextIsActive(value) {
  return parseHistoryQuery(value).hasAny;
}
function createHistoryQuery() {
  return {
    text: "",
    datePreset: "all",
    dateStart: "",
    dateEnd: "",
    themes: /* @__PURE__ */ new Set(),
    facets: /* @__PURE__ */ new Set(),
    ratings: {
      mood: { min: 1, max: 5 },
      energy: { min: 1, max: 5 },
      stress: { min: 1, max: 5 }
    },
    sort: "latest"
  };
}
function historyDateBounds(query, now = /* @__PURE__ */ new Date()) {
  const today = localDateString(now);
  if (query.datePreset === "custom") {
    const normalize = (value) => {
      const parsed = parseLocalDate(value);
      if (parsed === null) return "";
      return value > today ? today : value;
    };
    const start = normalize(query.dateStart);
    const end = normalize(query.dateEnd) || today;
    return start.length > 0 && start > end ? { start: today, end: localDateString(addLocalDays(now, -1)) } : { start, end };
  }
  if (query.datePreset === "year") {
    return { start: `${now.getFullYear()}-01-01`, end: today };
  }
  const days = Number(query.datePreset);
  if (Number.isFinite(days) && days > 0) {
    return { start: localDateString(addLocalDays(now, -(days - 1))), end: today };
  }
  return { start: "", end: today };
}
function historyFieldMatches(field, atom) {
  return field.normalized.includes(atom.value);
}
function evaluateHistoryText(entry, parsed) {
  for (const atom of parsed.negatives) {
    if (entry.fields.some((field) => historyFieldMatches(field, atom))) return null;
  }
  if (parsed.groups.length === 0) {
    return { score: 0, matchedField: null };
  }
  for (const group of parsed.groups) {
    let score = 0;
    let matchedField = null;
    let matched = true;
    for (const atom of group) {
      const fields = entry.fields.filter((field) => historyFieldMatches(field, atom)).sort((left, right) => right.weight - left.weight);
      if (fields.length === 0) {
        matched = false;
        break;
      }
      score += fields[0].weight;
      if (matchedField === null || fields[0].weight > matchedField.weight) matchedField = fields[0];
    }
    if (matched) return { score, matchedField };
  }
  return null;
}
function queryHistorySessions(entries, query, now = /* @__PURE__ */ new Date()) {
  const parsedText = parseHistoryQuery(query.text);
  const tokens = parsedText.positive.map((atom) => atom.value);
  const bounds = historyDateBounds(query, now);
  const results = [];
  for (const entry of entries) {
    if (bounds.start.length > 0 && entry.date < bounds.start || bounds.end.length > 0 && entry.date > bounds.end) {
      continue;
    }
    if (query.themes.size > 0 && !entry.themes.some((theme) => query.themes.has(theme))) {
      continue;
    }
    if (query.facets.size > 0 && !entry.facets.some((facet) => query.facets.has(facet))) {
      continue;
    }
    if (["mood", "energy", "stress"].some((key) => {
      const { min, max } = query.ratings[key];
      return (min !== 1 || max !== 5) && (entry[key] == null || entry[key] < min || entry[key] > max);
    })) {
      continue;
    }
    const textMatch = evaluateHistoryText(entry, parsedText);
    if (textMatch === null) {
      continue;
    }
    const { score, matchedField } = textMatch;
    // The result already has a heading. A title hit still needs some context below it.
    const excerptField = matchedField?.key === "journalTitle"
      ? entry.fields.find(candidate => candidate.key !== "journalTitle" && tokens.some(token => candidate.normalized.includes(token)))
      : matchedField;
    results.push({
      entry,
      score,
      matchLabel: parsedText.hasAny ? matchedField?.label ?? "日记正文" : "日记正文",
      excerpt: historyExcerpt(excerptField?.text ?? entry.diary, tokens),
      tokens
    });
  }
  results.sort((left, right) => query.sort === "relevance" && tokens.length > 0 && right.score !== left.score ? right.score - left.score : right.entry.date.localeCompare(left.entry.date) || right.entry.time.localeCompare(left.entry.time));
  return results;
}
function createTrajectoryQuery() {
  return { datePreset: "all", dateStart: "", dateEnd: "", eventType: "all", entityKey: "", actionObstacle: false };
}
function trajectoryDateBounds(presetOrQuery, now = /* @__PURE__ */ new Date()) {
  const query = typeof presetOrQuery === "object" && presetOrQuery !== null ? presetOrQuery : { datePreset: presetOrQuery };
  const preset = query.datePreset;
  const today = localDateString(now);
  if (preset === "custom") {
    const normalize = (value) => {
      const parsed = parseLocalDate(value);
      if (parsed === null) return "";
      return value > today ? today : value;
    };
    const start = normalize(query.dateStart);
    const end = normalize(query.dateEnd) || today;
    return start.length > 0 && start > end ? { start: today, end: localDateString(addLocalDays(now, -1)) } : { start, end };
  }
  if (preset === "year") {
    return { start: `${now.getFullYear()}-01-01`, end: today };
  }
  const days = Number(preset);
  return Number.isFinite(days) && days > 0 ? { start: localDateString(addLocalDays(now, -(days - 1))), end: today } : { start: "", end: today };
}
function filterTrajectoryEventRecords(records, query = createTrajectoryQuery(), now = /* @__PURE__ */ new Date()) {
  const safeQuery = query ?? createTrajectoryQuery();
  const bounds = trajectoryDateBounds(safeQuery, now);
  return (Array.isArray(records) ? records : []).filter((record) => {
    if (bounds.start.length > 0 && record.date < bounds.start || bounds.end.length > 0 && record.date > bounds.end) {
      return false;
    }
    if (safeQuery.eventType !== "all" && record.type !== safeQuery.eventType) {
      return false;
    }
    if (safeQuery.actionObstacle && !["action", "obstacle", "intention", "open_loop"].includes(record.type)) {
      return false;
    }
    if (typeof safeQuery.entityKey === "string" && safeQuery.entityKey.length > 0 && !(Array.isArray(record?.elements) ? record.elements : []).some((element) => {
      try {
        return eventElementKey(element) === safeQuery.entityKey;
      } catch {
        return false;
      }
    })) {
      return false;
    }
    return true;
  }).sort((left, right) => right.date.localeCompare(left.date) || right.time.localeCompare(left.time) || left.sessionIndex - right.sessionIndex || left.eventIndex - right.eventIndex);
}
function trajectoryEntitySummaries(records) {
  const entities = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    const seen = new Set();
    for (const element of Array.isArray(record?.elements) ? record.elements : []) {
      const name = String(element?.name ?? "").trim();
      if (name.length === 0) continue;
      const entity = normalizeEventEntity(element);
      const key = eventElementKey(entity);
      if (seen.has(key)) continue;
      seen.add(key);
      const current = entities.get(key) ?? { key, kind: entity.kind, name: entity.name, count: 0, firstDate: record.date, lastDate: record.date, eventIds: new Set() };
      current.count += 1;
      current.eventIds.add(record.id);
      if (record.date < current.firstDate) current.firstDate = record.date;
      if (record.date > current.lastDate) {
        current.lastDate = record.date;
        current.name = entity.name;
      }
      entities.set(key, current);
    }
  }
  return [...entities.values()].sort((left, right) => (right.count - left.count) || right.lastDate.localeCompare(left.lastDate) || left.name.localeCompare(right.name));
}
function trajectoryEventStats(entries, records) {
  const dates = [...new Set((Array.isArray(entries) ? entries : []).map((entry) => entry.date).filter(Boolean))].sort();
  const streaks = calculateStreaks(Array.isArray(entries) ? entries : []);
  return {
    firstDate: dates[0] ?? "",
    lastDate: dates[dates.length - 1] ?? "",
    days: dates.length,
    events: Array.isArray(records) ? records.length : 0,
    currentStreak: streaks.current,
    longestStreak: streaks.longest
  };
}
var JournalHistoryIndex = class {
  declare plugin: any;
  constructor(plugin) {
    this.plugin = plugin;
  }
  cache = /* @__PURE__ */ new Map();
  snapshot = null;
  buildPromise = null;
  progress = { done: 0, total: 0 };
  version = 0;
  hasPath(filePath) {
    if (this.cache.has(filePath)) return true;
    return this.snapshot?.entries?.some((entry) => entry.filePath === filePath) === true;
  }
  invalidate(filePath = null) {
    this.version += 1;
    this.snapshot = null;
    if (filePath === null) {
      this.cache.clear();
    } else {
      this.cache.delete(filePath);
    }
  }
  clear() {
    this.invalidate();
    this.buildPromise = null;
    this.progress = { done: 0, total: 0 };
  }
  async load(onProgress = null) {
    if (!this.plugin.isPrivacyUnlocked()) {
      return { entries: [], themes: [], facets: [], ignoredFiles: 0, eventRecords: [], eventStats: { ready: 0, missing: 0, invalid: 0, noEvents: 0, total: 0 } };
    }
    if (this.snapshot !== null) {
      return this.snapshot;
    }
    while (this.plugin.isPrivacyUnlocked()) {
      if (this.snapshot !== null) {
        return this.snapshot;
      }
      if (this.buildPromise === null) {
        const buildVersion = this.version;
        const listeners = /* @__PURE__ */ new Set<(progress: any) => void>();
        this.buildPromise = {
          version: buildVersion,
          listeners,
          promise: this.build(buildVersion, (progress) => {
            this.progress = progress;
            for (const listener of listeners) {
              listener(progress);
            }
          })
        };
      }
      const current = this.buildPromise;
      if (onProgress !== null) {
        current.listeners.add(onProgress);
        onProgress(this.progress);
      }
      let result;
      try {
        result = await current.promise;
      } finally {
        if (onProgress !== null) {
          current.listeners.delete(onProgress);
        }
        if (this.buildPromise === current) {
          this.buildPromise = null;
        }
      }
      if (current.version === this.version) {
        return result;
      }
    }
    return { entries: [], themes: [], facets: [], ignoredFiles: 0, eventRecords: [], eventStats: { ready: 0, missing: 0, invalid: 0, noEvents: 0, total: 0 } };
  }
  async build(buildVersion, onProgress) {
    const files = this.plugin.app.vault.getMarkdownFiles().filter((file) => this.plugin.app.metadataCache.getFileCache(file)?.frontmatter?.["mind-trace"] === true);
    let completedFiles = 0;
    onProgress({ done: completedFiles, total: files.length });
    const currentPaths = new Set(files.map((file) => file.path));
    for (const path of this.cache.keys()) {
      if (!currentPaths.has(path)) {
        this.cache.delete(path);
      }
    }
    const entries = [];
    let ignoredFiles = 0;
    for (const file of files) {
      if (!this.plugin.isPrivacyUnlocked()) {
        return { entries: [], themes: [], facets: [], ignoredFiles: 0, eventRecords: [], eventStats: { ready: 0, missing: 0, invalid: 0, noEvents: 0, total: 0 } };
      }
      const cached = this.cache.get(file.path);
      if (cached !== void 0 && cached.mtime === file.stat.mtime) {
        entries.push(...cached.entries);
        ignoredFiles += cached.ignored ? 1 : 0;
        completedFiles += 1;
        onProgress({ done: completedFiles, total: files.length });
        continue;
      }
      try {
        const content = await this.plugin.app.vault.cachedRead(file);
        if (!this.plugin.isPrivacyUnlocked() || buildVersion !== this.version) {
          return { entries: [], themes: [], facets: [], ignoredFiles: 0, eventRecords: [], eventStats: { ready: 0, missing: 0, invalid: 0, noEvents: 0, total: 0 } };
        }
        const frontmatter = parseFrontmatter(content);
        if (frontmatter["mind-trace"] !== true) {
          continue;
        }
        const document2 = parseSavedJournal(content, frontmatter);
        const fileEntries = document2.sessions.map((session, sessionIndex) => createHistorySession(file.path, document2, session, sessionIndex));
        this.cache.set(file.path, { mtime: file.stat.mtime, entries: fileEntries, ignored: false });
        entries.push(...fileEntries);
      } catch {
        this.cache.set(file.path, { mtime: file.stat.mtime, entries: [], ignored: true });
        ignoredFiles += 1;
      }
      completedFiles += 1;
      onProgress({ done: completedFiles, total: files.length });
    }
    entries.sort((left, right) => left.date.localeCompare(right.date) || left.time.localeCompare(right.time));
    const frequency = (values) => {
      const counts = /* @__PURE__ */ new Map();
      for (const value of values) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      return [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).map(([value]) => value);
    };
    const snapshot = {
      entries,
      themes: frequency(entries.flatMap((entry) => entry.themes)),
      facets: frequency(entries.flatMap((entry) => entry.facets)),
      ignoredFiles,
      eventRecords: flattenHistoryEventRecords(entries),
      eventStats: (() => {
        const stats = { ready: 0, missing: 0, invalid: 0, noEvents: 0, total: entries.length };
        for (const entry of entries) {
          if (entry.eventState === "missing") {
            stats.missing += 1;
          } else if (entry.eventState === "invalid") {
            stats.invalid += 1;
          } else {
            stats.ready += 1;
            if (!Array.isArray(entry.events) || entry.events.length === 0) {
              stats.noEvents += 1;
            }
          }
        }
        return {
          ...stats,
          readySessions: stats.ready,
          missingSessions: stats.missing,
          invalidSessions: stats.invalid,
          noEventSessions: stats.noEvents
        };
      })()
    };
    if (buildVersion === this.version && this.plugin.isPrivacyUnlocked()) {
      this.snapshot = snapshot;
    }
    return snapshot;
  }
};
function eventElementKey(element) {
  return `${element.kind}:${normalizeEventElementName(element.name)}`;
}
function eventArgumentKey(argument) {
  return eventElementKey(argument.entity);
}
function normalizeTrajectoryEvent(raw) {
  const event = normalizeEvent(raw);
  const entities = new Map();
  const addEntity = (value) => {
    try {
      const entity = normalizeEventEntity(value);
      if (normalizeEventElementName(entity.name).length > 0) {
        entities.set(eventElementKey(entity), entity);
      }
    } catch {
    }
  };
  for (const element of event.elements) addEntity(element);
  for (const argument of Array.isArray(raw?.arguments) ? raw.arguments : []) addEntity(argument?.entity ?? argument);
  for (const element of Array.isArray(raw?.elements) ? raw.elements : []) addEntity(element);
  const relations = [];
  const relationKeys = new Set();
  for (const rawRelation of [...event.relations, ...(Array.isArray(raw?.relations) ? raw.relations : [])]) {
    try {
      const relation = normalizeEventRelation(rawRelation);
      addEntity(relation.subject);
      addEntity(relation.object);
      const key = `${relation.type}:${eventElementKey(relation.subject)}:${eventElementKey(relation.object)}:${relation.label.toLocaleLowerCase()}`;
      if (relation.subject.name.length > 0 && relation.object.name.length > 0 && !relationKeys.has(key)) {
        relationKeys.add(key);
        relations.push(relation);
      }
    } catch {
    }
  }
  return { ...event, elements: [...entities.values()], relations };
}
/*
 * Event records are deliberately flattened from the local history snapshot.
 * This keeps the trajectory layer evidence-only: no text generation, inferred
 * completion state, or cross-record causal links are introduced here.
 */
function flattenHistoryEventRecords(entries) {
  const records = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const events = Array.isArray(entry?.events) ? entry.events : [];
    for (let eventIndex = 0; eventIndex < events.length; eventIndex += 1) {
      try {
        const raw = events[eventIndex];
        const event = normalizeTrajectoryEvent(raw);
        if (event.title.length === 0 && event.summary.length === 0) {
          continue;
        }
        const filePath = typeof entry?.filePath === "string" ? entry.filePath : "";
        const sessionIndex = Number.isInteger(entry?.sessionIndex) ? entry.sessionIndex : 0;
        const id = typeof raw?.id === "string" && raw.id.trim().length > 0 ? raw.id.trim() : `${filePath || entry?.date || "journal"}#${sessionIndex}:${eventIndex}`;
        records.push({
          id,
          filePath,
          sessionIndex,
          eventIndex,
          date: typeof entry?.date === "string" ? entry.date : "",
          time: typeof entry?.time === "string" ? entry.time : "",
          themes: Array.isArray(entry?.themes) ? [...new Set(entry.themes.map((value) => String(value ?? "").trim()).filter(Boolean))] : [],
          facets: Array.isArray(entry?.facets) ? [...new Set(entry.facets.map((value) => String(value ?? "").trim()).filter(Boolean))] : [],
          type: event.type,
          status: event.status,
          title: event.title,
          summary: event.summary,
          traces: event.traces,
          arguments: event.arguments,
          relations: event.relations,
          elements: event.elements
        });
      } catch {
        // A malformed event must not prevent the rest of the trajectory from rendering.
      }
    }
  }
  records.sort((left, right) => right.date.localeCompare(left.date) || right.time.localeCompare(left.time) || left.sessionIndex - right.sessionIndex || left.eventIndex - right.eventIndex);
  return records;
}
function aggregateEventRecords(records, nodeLimit = 10) {
  const elements = /* @__PURE__ */ new Map();
  for (const record of records) {
    for (const element of record.elements) {
      const key = eventElementKey(element);
      const current = elements.get(key) ?? {
        key,
        kind: element.kind,
        name: element.name,
        eventIds: /* @__PURE__ */ new Set(),
        dates: /* @__PURE__ */ new Set(),
        firstDate: record.date,
        lastDate: record.date,
        latestDate: record.date
      };
      current.eventIds.add(record.id);
      current.dates.add(record.date);
      if (record.date < current.firstDate) {
        current.firstDate = record.date;
      }
      if (record.date > current.lastDate) {
        current.lastDate = record.date;
      }
      if (record.date > current.latestDate) {
        current.latestDate = record.date;
        current.name = element.name;
      }
      elements.set(key, current);
    }
  }
  const nodes = [...elements.values()].sort((left, right) => right.eventIds.size - left.eventIds.size || right.dates.size - left.dates.size || right.latestDate.localeCompare(left.latestDate) || left.name.localeCompare(right.name));
  const visibleNodes = nodes.slice(0, nodeLimit);
  const visibleKeys = /* @__PURE__ */ new Set(visibleNodes.map((node) => node.key));
  const edgeMap = /* @__PURE__ */ new Map();
  const relationMap = /* @__PURE__ */ new Map();
  for (const record of records) {
    const keys = [...new Set(record.elements.map(eventElementKey).filter((key) => visibleKeys.has(key)))].sort();
    for (let leftIndex = 0; leftIndex < keys.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < keys.length; rightIndex += 1) {
        const left = keys[leftIndex];
        const right = keys[rightIndex];
        const key = `${left}|${right}`;
        const edge = edgeMap.get(key) ?? { key, left, right, count: 0, eventIds: /* @__PURE__ */ new Set() };
        edge.count += 1;
        edge.eventIds.add(record.id);
        edgeMap.set(key, edge);
      }
    }
  }
  for (const record of records) {
    for (const relation of Array.isArray(record.relations) ? record.relations : []) {
      const left = eventElementKey(relation.subject);
      const right = eventElementKey(relation.object);
      const key = `${relation.type}:${left}:${right}:${relation.label.toLocaleLowerCase()}`;
      const current = relationMap.get(key) ?? { key, type: relation.type, label: relation.label, left, right, eventIds: /* @__PURE__ */ new Set() };
      current.eventIds.add(record.id);
      relationMap.set(key, current);
    }
  }
  return {
    records,
    nodes,
    visibleNodes,
    edges: [...edgeMap.values()].sort((left, right) => right.count - left.count || left.key.localeCompare(right.key)),
    relations: [...relationMap.values()].sort((left, right) => right.eventIds.size - left.eventIds.size || left.key.localeCompare(right.key))
  };
}
function eventEntityDisambiguationProfiles(records, limit = 60, focusSessions = []) {
  const profiles = /* @__PURE__ */ new Map();
  const ensureProfile = (rawEntity) => {
    const entity = normalizeEventEntity(rawEntity);
    if (normalizeEventElementName(entity.name).length === 0) {
      return null;
    }
    const key = eventEntityKey(entity);
    const profile = profiles.get(key) ?? {
      key,
      kind: entity.kind,
      name: entity.name,
      eventIds: /* @__PURE__ */ new Set(),
      dates: /* @__PURE__ */ new Set(),
      roles: /* @__PURE__ */ new Map(),
      related: /* @__PURE__ */ new Map(),
      relations: /* @__PURE__ */ new Map(),
      contexts: /* @__PURE__ */ new Map(),
      latestDate: ""
    };
    profiles.set(key, profile);
    return profile;
  };
  const increment = (map, key, value) => {
    const current = map.get(key) ?? { value, count: 0 };
    current.count += 1;
    map.set(key, current);
  };
  for (const record of Array.isArray(records) ? records : []) {
    const recordId = String(record?.id ?? `${record?.date ?? ""}:${record?.time ?? ""}:${record?.title ?? ""}`);
    const date = typeof record?.date === "string" ? record.date : "";
    const eventEntities = /* @__PURE__ */ new Map();
    for (const rawEntity of Array.isArray(record?.elements) ? record.elements : []) {
      const profile = ensureProfile(rawEntity);
      if (profile !== null) {
        eventEntities.set(profile.key, { kind: profile.kind, name: profile.name });
      }
    }
    for (const argument of Array.isArray(record?.arguments) ? record.arguments : []) {
      const profile = ensureProfile(argument?.entity ?? argument);
      if (profile === null) {
        continue;
      }
      eventEntities.set(profile.key, { kind: profile.kind, name: profile.name });
      const role = String(argument?.label ?? EVENT_ROLE_LABELS[argument?.role] ?? "相关").trim();
      if (role.length > 0) {
        increment(profile.roles, role, role);
      }
    }
    for (const [key, entity] of eventEntities) {
      const profile = profiles.get(key);
      if (profile === void 0) {
        continue;
      }
      profile.eventIds.add(recordId);
      if (date.length > 0) {
        profile.dates.add(date);
      }
      if (date >= profile.latestDate) {
        profile.latestDate = date;
        profile.name = entity.name;
      }
      const title = String(record?.title ?? "").trim();
      const summary = String(record?.summary ?? "").trim();
      const context = `${date}${date.length > 0 ? " " : ""}${title}${summary.length > 0 ? `｜${summary.slice(0, 72)}` : ""}`.trim();
      if (context.length > 0) {
        profile.contexts.set(recordId, { date, value: context });
      }
      for (const [relatedKey, relatedEntity] of eventEntities) {
        if (relatedKey !== key) {
          increment(profile.related, relatedKey, relatedEntity);
        }
      }
    }
    for (const rawRelation of Array.isArray(record?.relations) ? record.relations : []) {
      const relation = normalizeEventRelation(rawRelation);
      const subject = ensureProfile(relation.subject);
      const object = ensureProfile(relation.object);
      if (subject === null || object === null) {
        continue;
      }
      increment(subject.relations, `${relation.type}:${object.key}:${relation.label}:out`, `${relation.label}→${EVENT_KIND_LABELS[object.kind]}“${object.name}”`);
      increment(object.relations, `${relation.type}:${subject.key}:${relation.label}:in`, `${EVENT_KIND_LABELS[subject.kind]}“${subject.name}”→${relation.label}`);
    }
  }
  const focusText = normalizeEventElementName((Array.isArray(focusSessions) ? focusSessions : []).map((session) => [
    session?.diary,
    ...(Array.isArray(session?.facets) ? session.facets.flatMap((facet) => [facet?.category, facet?.summary]) : []),
    ...(Array.isArray(session?.events) ? session.events.flatMap((event) => [event?.title, event?.summary]) : [])
  ].filter((value) => typeof value === "string").join(" ")).join(" "));
  const topValues = (map, maximum) => [...map.values()].sort((left, right) => right.count - left.count || String(left.value?.name ?? left.value).localeCompare(String(right.value?.name ?? right.value))).slice(0, maximum).map((item) => item.value);
  const focusScore = (profile) => {
    const normalizedName = normalizeEventElementName(profile.name);
    return normalizedName.length >= 2 && focusText.includes(normalizedName) ? 1 : 0;
  };
  return [...profiles.values()].sort((left, right) => focusScore(right) - focusScore(left) || right.eventIds.size - left.eventIds.size || right.dates.size - left.dates.size || right.latestDate.localeCompare(left.latestDate) || left.name.localeCompare(right.name)).slice(0, Math.max(0, limit)).map((profile) => ({
    kind: profile.kind,
    name: profile.name,
    roles: topValues(profile.roles, 3),
    related: topValues(profile.related, 4),
    relations: topValues(profile.relations, 3),
    contexts: [...profile.contexts.values()].sort((left, right) => right.date.localeCompare(left.date) || right.value.localeCompare(left.value)).slice(0, 2).map((item) => item.value)
  }));
}
function renderEventTraces(container, traces, options: any = {}) {
  if (!Array.isArray(traces) || traces.length === 0) {
    return null;
  }
  const list = container.createDiv({ cls: "mind-trace-event-traces", attr: { "aria-label": "体验与方向线索" } });
  for (const trace of traces) {
    const item = list.createDiv({ cls: `mind-trace-event-trace is-${trace.layer} is-${trace.certainty}` });
    const heading = item.createDiv({ cls: "mind-trace-event-trace-heading" });
    heading.createSpan({ text: EVENT_TRACE_KIND_LABELS[trace.kind] ?? "线索" });
    heading.createSpan({ text: EVENT_TRACE_LAYER_LABELS[trace.layer] ?? "用户陈述" });
    if (trace.certainty === "uncertain") {
      heading.createSpan({ text: EVENT_TRACE_CERTAINTY_LABELS.uncertain });
    }
    item.createEl("p", { text: trace.text });
    if (options.showEvidence !== false && trace.evidence.length > 0) {
      const evidence = item.createEl("small");
      evidence.createSpan({ cls: "mind-trace-event-trace-evidence-label", text: "原话：" });
      evidence.createSpan({ cls: "mind-trace-event-trace-evidence-copy", text: trace.evidence });
    }
  }
  return list;
}
function renderEventLedger(container, events, options: any = {}) {
  const ledger = container.createDiv({ cls: "mind-trace-event-ledger" });
  for (const [index, event] of (Array.isArray(events) ? events : []).entries()) {
    const card = ledger.createEl("article", { cls: "mind-trace-event-ledger-item" });
    if (typeof event.id === "string" && event.id.length > 0) card.setAttribute("data-event-id", event.id);
    card.setAttribute("data-event-index", String(index));
    card.setAttribute("data-event-title", event.title ?? "");
    card.setAttribute("data-event-summary", event.summary ?? "");
    card.setAttribute("data-event-type", EVENT_TYPE_LABELS[event.type] ?? (typeof event.type === "string" ? event.type : ""));
    const heading = card.createDiv({ cls: "mind-trace-event-ledger-heading" });
    heading.createSpan({ cls: "mind-trace-event-ledger-index", text: String(index + 1).padStart(2, "0") });
    if (typeof options.onOpenEvent !== "function" || typeof event.filePath !== "string" || event.filePath.length === 0) {
      heading.createDiv({ cls: "mind-trace-event-ledger-title", text: event.title });
    } else {
      const open = heading.createEl("button", { cls: "mind-trace-event-ledger-title", text: event.title, attr: { type: "button" } });
      open.addEventListener("click", () => options.onOpenEvent(event));
    }
    card.createEl("p", { text: event.summary });
    heading.createSpan({ cls: "mind-trace-event-type", text: EVENT_TYPE_LABELS[event.type] });
    heading.createSpan({ cls: "mind-trace-event-status", text: EVENT_STATUS_LABELS[event.status] });
    renderEventTraces(card, event.traces);
    const elements = card.createDiv({ cls: "mind-trace-event-ledger-elements", attr: { "aria-label": "事件论元" } });
    for (const argument of Array.isArray(event.arguments) ? event.arguments : []) {
      const pill = elements.createSpan({ cls: `mind-trace-event-element is-${argument.entity.kind}` });
      pill.createSpan({ text: argument.label });
      pill.createEl("strong", { text: argument.entity.name });
    }
    if ((event.relations ?? []).length > 0) {
      const relations = card.createDiv({ cls: "mind-trace-event-ledger-relations", attr: { "aria-label": "明确关系" } });
      for (const relation of event.relations) relations.createSpan({ text: `${relation.subject.name} —${relation.label}→ ${relation.object.name}` });
    }
  }
  return ledger;
}
export function renderDailyEvents(container, session, options: any = {}) {
  if (!options.editing) {
    renderJournalEvents(container, session, options);
    return;
  }
  const section = container.createEl("section", { cls: "mind-trace-event-section mind-trace-saved-event-section" });
  const heading = section.createDiv({ cls: "mind-trace-card-heading" });
  const copy = heading.createDiv();
  copy.createDiv({ cls: "mind-trace-card-title", text: "整理事件" });
  copy.createEl("p", { text: "查看发生了什么、当时的体验与仍在继续的方向；系统推测不会写入这里。" });
  const headingActions = heading.createDiv({ cls: "mind-trace-event-heading-actions" });
  headingActions.createSpan({ text: session.eventState === "ready" ? `${session.events.length} 件事件` : "事件" });
  if (options.editing) {
    section.addClass("is-editing");
    const helper = copy.querySelector("p");
    if (helper !== null) {
      helper.textContent = options.draft ? "修改会随日记一起保存。" : "展开需要修改的事件，保存后更新这篇日记。";
    }
    if (typeof options.error === "string" && options.error.length > 0) {
      section.createDiv({ cls: "mind-trace-event-inline-state is-error", text: options.error, attr: { role: "alert" } });
    }
    const editorHost = section.createDiv({ cls: "mind-trace-event-editor mind-trace-saved-event-editor" });
    const editor = new EventEditor(editorHost, session.events, null, {
      collapsible: true, focusIndex: options.focusIndex, resumeDraft: options.draft && options.resumeDraft
    });
    const actions = section.createDiv({ cls: "mind-trace-actions mind-trace-event-edit-actions" });
    const cancel = actions.createEl("button", { text: "取消", attr: { type: "button" } });
    cancel.disabled = options.busy === true;
    cancel.addEventListener("click", () => options.onCancelEdit?.());
    const save = actions.createEl("button", { cls: "mod-cta", text: options.busy ? "正在保存…" : options.draft ? "应用到待保存日记" : "保存事件修改", attr: { type: "button" } });
    save.disabled = options.busy === true;
    save.addEventListener("click", () => {
      try {
        options.onSaveEvents?.(editor.getValues());
      } catch (error) {
        showMindTraceNotice(errorMessage(error));
      }
    });
    return editor;
  }
}
function renderSession(container, session, options: any = {}) {
  const article = container.createEl("article", { cls: "mind-trace-saved-session" });
  const eventSession = options.events?.editing && Array.isArray(options.events.values)
    ? { ...session, events: options.events.values, eventState: "ready", eventError: void 0 }
    : session;
  renderJournalSurface(article, {
    status: "saved",
    original: session.source === "original",
    time: session.time,
    diary: options.reading ? readingCopy(session) : session.diary,
    events: eventSession.events,
    eventState: eventSession.eventState,
    eventError: eventSession.eventError,
    facets: session.facets,
    insights: session.insights,
    microAction: session.microAction,
    selfQuestion: session.selfQuestion,
    themes: session.themes,
    ratings: session.ratings
  }, {
    editable: false,
    reading: options.reading,
    showEvents: options.events?.editing || options.events?.error,
    eventEditing: options.events?.editing,
    eventSaveError: options.events?.error,
    onEditEvents: options.events?.onEditEvents,
    onEventProgress: options.onEventProgress,
    stateRankText: options.stateRankText,
    printable: options.printable === true,
    compactHeading: options.compactHeading ?? true,
    hideSessionMeta: options.hideSessionMeta ?? true,
    regenerationBusy: options.regenerationBusy === true,
    regenerationDisabled: options.regenerationBusy === true || session.transcriptAnswers?.length === 0 || Boolean(session.transcriptError),
    regenerateLabel: "重新整理这篇日记",
    onRegenerateSession: options.onRegenerateSession,
    renderEvents: (host) => renderDailyEvents(host, eventSession, options.events ?? {}),
    renderThemeEditor: (host, themes) => {
      for (const theme of themes) host.createSpan({ cls: "mind-trace-theme-pill", text: String(theme) });
      return null;
    }
  });
}
function dailyEchoText(candidate) {
  if (candidate.kind === "original") return "“" + candidate.summary + "”";
  if (candidate.kind === "open_loop") {
    return "你 " + candidate.date + " 提过「" + candidate.title + "」" + (candidate.loopState === "dormant" ? "，已经 " + candidate.silenceDays + " 天未关联新的后续记录" : "") + "。今天写到的，像是有了后续，后来怎么样了？";
  }
  if (candidate.kind === "entity") {
    return "「" + candidate.entityName + "」今天又出现了。上次是 " + candidate.date + " 的「" + candidate.title + "」，这次有什么不一样吗？";
  }
  if (candidate.kind === "growth") {
    return "你采纳过的小实验：" + candidate.summary + "。今天的情况看起来有帮助吗？";
  }
  return "今天写到的，和 " + candidate.date + " 的「" + candidate.title + "」像是接着的。后来怎么样了？";
}
function renderDailyEcho(shell, candidate, options: any = {}) {
  if (candidate === null || candidate === void 0) return;
  const strip = shell.createEl("section", { cls: "mind-trace-daily-echo", attr: { "aria-label": "今日回想" } });
  const heading = strip.createDiv({ cls: "mind-trace-daily-echo-heading" });
  heading.createSpan({ cls: "mind-trace-daily-echo-mark", text: "今日回想" });
  const original = candidate.kind === "original";
  if (original) {
    strip.addClass("mt-echo-original");
    const open = heading.createEl("button", { cls: "mt-echo-date", attr: { type: "button",
      "aria-label": "回到 " + candidate.date + " 的原话" } });
    open.createEl("time", { text: candidate.date.replaceAll("-", "."), attr: { datetime: candidate.date } });
    obsidian.setIcon(open.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
    open.addEventListener("click", () => options.onOpenDailyEchoSource?.(candidate));
    heading.createSpan({ cls: "mind-trace-observation-muted", text: "也写到了「" + candidate.title + "」" });
  } else heading.createSpan({ cls: "mind-trace-observation-muted", text: "以前写到过的事" });
  if (options.feedbackHost && candidate.refs) readingOptions(heading, options.feedbackHost, candidate.refs,
    { onlyFirst: true, onDone: options.onReadingDismissed, onUndo: options.onReadingRestored });
  const copy = strip.createDiv({ cls: "mind-trace-daily-echo-copy" });
  copy.createSpan({ cls: "mind-trace-saved-copy", text: dailyEchoText(candidate) });
  if (original) return;
  const actions = strip.createDiv({ cls: "mind-trace-echo-actions" });
  const reply = actions.createEl("button", { cls: "mod-cta", text: options.dailyEchoHasConversation ? "继续聊" : "聊聊近况", attr: { type: "button" } });
  reply.addEventListener("click", () => options.onReplyDailyEcho?.(candidate));
  const open = actions.createEl("button", { text: "回到那天的日记", attr: { type: "button" } });
  open.addEventListener("click", () => options.onOpenDailyEchoSource?.(candidate));
  if (options.feedbackHost?.setReadingRule && candidate.refs) return;
  const dismiss = actions.createEl("button", { text: "不再提起", attr: { type: "button" } });
  dismiss.addEventListener("click", () => options.onDismissDailyEcho?.(candidate));
}
function renderSavedJournal(container, document2, options: any = {}) {
  container.empty();
    container.addClass("mind-trace-surface", "mind-trace-view", "mind-trace-saved-journal");
  const shell = container.createDiv({
    cls: "mind-trace-journal-shell mind-trace-saved-shell"
  });
  const selectedSessionIndex = 0;
  const selectedSession = document2.sessions[selectedSessionIndex];
  const header = shell.createEl("header", {
    cls: "mind-trace-saved-header"
  });
  shell.createDiv({ cls: "mt-task-slot" });
  savedIconLabel(header.createDiv({ cls: "mind-trace-eyebrow" }), "notebook-pen", "心迹日记 \xB7 已保存");
  const dateRow = header.createDiv({ cls: "mind-trace-saved-date-row" });
  dateRow.createEl("h1", {
    cls: "mind-trace-journal-title",
    text: document2.date.replace(/^(\d{4})-0?(\d+)-0?(\d+)$/, "$1 年 $2 月 $3 日")
  });
  const parsedDate = parseLocalDate(document2.date);
  if (parsedDate !== null) {
    dateRow.createSpan({ cls: "mind-trace-saved-weekday", text: parsedDate.toLocaleDateString("zh-CN", { weekday: "long" }) });
  }
  if (options.onEditSource !== void 0 || options.onExportPdf !== void 0 || options.onDelete !== void 0 || options.onRegenerateSession !== void 0) {
    const actions = header.createDiv({
      cls: "mind-trace-saved-header-actions"
    });
    if (options.onRegenerateSession !== void 0 && selectedSession !== void 0) {
      const sessionActions = actions.createDiv({ cls: "mind-trace-saved-session-actions" });
      sessionActions.createEl("time", { cls: "mind-trace-saved-session-time", text: selectedSession.time });
      const canRegenerateSession = selectedSession.transcriptAnswers?.length > 0 && !selectedSession.transcriptError;
      const regenerateSession = savedButton(sessionActions, "mind-trace-journal-regenerate-session", "refresh-cw", "重新整理这篇日记", { title: canRegenerateSession ? "根据这次原始问答生成最新版" : "这篇日记缺少可用的原始问答" });
      regenerateSession.disabled = options.regenerationBusy === true || !canRegenerateSession;
      regenerateSession.addEventListener("click", () => options.onRegenerateSession(selectedSessionIndex));
    }
    if (options.onExportPdf !== void 0) {
      const exportPdf = savedButton(actions, "mind-trace-export-pdf", "file-down", "导出 PDF", { "aria-label": "将这篇心迹日记导出为 PDF" });
      exportPdf.addEventListener("click", options.onExportPdf);
    }
    if (options.onEditSource !== void 0) {
      const editSource = savedButton(actions, "mind-trace-edit-source", "square-pen", "编辑 Markdown", { "aria-label": "编辑原始 Markdown" });
      editSource.addEventListener("click", options.onEditSource);
    }
    if (options.onDelete !== void 0) {
      const deleteFile = savedButton(actions, "mind-trace-delete-file", "trash-2", "删除", { "aria-label": "删除这篇心迹日记" });
      deleteFile.disabled = options.deleteDisabled === true;
      deleteFile.addEventListener("click", options.onDelete);
    }
  }
  const session = document2.sessions[selectedSessionIndex];
  if (session !== void 0) {
    if (document2.shortNote) header.addClass("mt-original-heading");
    renderReadingTitle(header, document2.shortNote ? "随手记" : document2.journalTitle, options.onReadingChange);
    renderSession(shell, session, {
      reading: true,
      onEventProgress: options.onEventProgress,
      regenerationBusy: options.regenerationBusy,
      stateRankText: options.stateRankText,
      onRegenerateSession: options.onRegenerateSession === void 0 ? void 0 : () => options.onRegenerateSession(selectedSessionIndex),
      events: {
        date: document2.date,
        editing: options.editingEventSessionIndex === selectedSessionIndex,
        focusIndex: options.editingEventFocusIndex,
        values: options.editingEventValues,
        busy: options.eventSaveBusy === true,
        error: options.eventSaveError,
        onEditEvents: options.onEditEvents === void 0 ? void 0 : (focusIndex) => options.onEditEvents(selectedSessionIndex, focusIndex),
        onRegenerateEvents: options.onRegenerateEvents === void 0 ? void 0 : () => options.onRegenerateEvents(selectedSessionIndex),
        onCancelEdit: options.onCancelEventEdit,
        onSaveEvents: options.onSaveEvents
      }
    });
    const reader = shell.querySelector(".mind-trace-saved-diary");
    if (reader && session.diary) mountReadingHighlights(reader, session.highlights, options.onReadingChange);
  }
  if (typeof options.weekProgressText === "string" && options.weekProgressText.length > 0) {
    shell.createEl("p", { cls: "mind-trace-week-progress-line", text: options.weekProgressText });
  }
  renderDailyEcho(shell, options.dailyEcho ?? null, options);
}
function renderPrintableJournal(container, document2, sourceHeader = null) {
  container.empty();
  container.addClass(
    "mind-trace-surface",
    "mind-trace-view",
    "mind-trace-saved-file-view",
    "mind-trace-saved-journal"
  );
  const shell = container.createDiv({
    cls: "mind-trace-journal-shell mind-trace-saved-shell mind-trace-print-shell"
  });
  if (sourceHeader !== null && typeof sourceHeader.cloneNode === "function") {
    const header = sourceHeader.cloneNode(true);
    header.querySelector?.(".mind-trace-saved-header-actions")?.remove();
    header.querySelector(".mt-title-form")?.remove();
    header.querySelector(".mt-day-title")?.remove();
    // Export an ordinary date heading, without the screen-only calendar layout.
    const title = header.querySelector?.("h1");
    if (title?.querySelector(".mt-day-number")) {
      const weekday = title.querySelector(".mind-trace-saved-weekday");
      if (weekday) title.after(weekday);
      title.setText(document2.date);
      header.querySelector(".mt-day-ordinal")?.remove();
    }
    shell.append(header);
  } else {
    const header = shell.createEl("header", { cls: "mind-trace-saved-header" });
    savedIconLabel(header.createDiv({ cls: "mind-trace-eyebrow" }), "notebook-pen", "心迹日记 \xB7 已保存");
    const dateRow = header.createDiv({ cls: "mind-trace-saved-date-row" });
    dateRow.createEl("h1", { cls: "mind-trace-journal-title", text: document2.date });
    const parsedDate = parseLocalDate(document2.date);
    if (parsedDate !== null) {
      dateRow.createSpan({ cls: "mind-trace-saved-weekday", text: parsedDate.toLocaleDateString("zh-CN", { weekday: "long" }) });
    }
  }
  if (document2.journalTitle) shell.createEl("h2", { text: document2.journalTitle });
  for (const session of document2.sessions) {
    renderSession(shell, session, {
      compactHeading: false,
      printable: true,
      hideSessionMeta: false,
      events: {}
    });
  }
}

// src/saved-journal-view.ts
var SAVED_JOURNAL_VIEW_TYPE = "mind-trace-saved-journal-view";
function parseFrontmatter(content, documentLabel = "心迹日记") {
  const info = (0, obsidian.getFrontMatterInfo)(content);
  if (!info.exists) {
    throw new Error(`缺少${documentLabel}属性`);
  }
  const parsed = (0, obsidian.parseYaml)(info.frontmatter);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${documentLabel}属性无法识别`);
  }
  return Object.fromEntries(Object.entries(parsed));
}
function journalReferenceDate(document2) {
  const date = parseLocalDate(document2?.date) ?? /* @__PURE__ */ new Date();
  const times = (Array.isArray(document2?.sessions) ? document2.sessions : []).map((session) => typeof session?.time === "string" ? session.time : "").filter((time) => parseLocalTime(time) !== null).sort();
  const latest = times[times.length - 1];
  const parsed = parseLocalTime(latest);
  if (parsed !== null) {
    date.setHours(parsed.hours, parsed.minutes, 0, 0);
  }
  return date;
}
function callbackConversationContext(document2) {
  const sessions = Array.isArray(document2?.sessions) ? document2.sessions : [];
  return sessions.flatMap((session) => {
    const events = Array.isArray(session?.events) ? session.events.map((event) => `${event.title ?? ""}：${event.summary ?? ""}`) : [];
    return [`${session?.time ?? ""} 的日记：${session?.diary ?? ""}`, ...events];
  }).filter((value) => value.trim().length > 0).join("\n").slice(-12000);
}
function callbackConversationAnswers(conversation) {
  const answers = [];
  let question = conversation.openingQuestion;
  for (const message of conversation.messages) {
    if (message.role === "assistant") {
      question = message.content;
      continue;
    }
    if (message.role !== "user") continue;
    answers.push({
      question,
      answer: message.content,
      kind: answers.length === 0 ? "core" : "adaptive"
    });
  }
  return answers;
}
var SavedJournalView = class extends obsidian.TextFileView {
  deliveryCard: ReportDeliveryCard | null = null;
  private folioArt: PageLandscape | null = null;
  private eventProgress: JournalProgress | null = null;
  private laterReading: JournalLaterReading | null = null;
  declare plugin: any;
  constructor(leaf, plugin) {
    super(leaf);
    watchPaneToolbar(this);
    this.plugin = plugin;
  }
  get ownerWindow() {
    return mindTraceWindow(this.contentEl);
  }
  pendingEventFocus = null;
  editingEventSessionIndex = null;
  editingEventFocusIndex = null;
  editingEventValues = null;
  eventEditMtime = null;
  eventSaveBusy = false;
  eventSaveError = "";
  journalRegenerationBusy = false;
  private readingSaveBusy = false;
  dailyEchoCandidate = null;
  dailyEchoLoaded = false;
  dailyEchoFileKey = "";
  dailyEchoConversation = null;
  dailyEchoConversationOpen = false;
  dailyEchoConversationBusy = false;
  dailyEchoConversationSaving = false;
  dailyEchoConversationError: { title: string; error: string } | null = null;
  getViewType() {
    return SAVED_JOURNAL_VIEW_TYPE;
  }
  getDisplayText() {
    return this.file?.basename ?? "心迹日记";
  }
  getIcon() {
    return "notebook-pen";
  }
  getViewData() {
    return this.data;
  }
  setViewData(data, clear) {
    const changed = data !== this.data;
    this.data = data;
    if (clear) {
      this.clear();
      if (this.dailyEchoConversation?.filePath !== this.file?.path) {
        this.dailyEchoConversation = null;
        this.dailyEchoConversationOpen = false;
        this.dailyEchoConversationBusy = false;
        this.dailyEchoConversationSaving = false;
        this.dailyEchoConversationError = null;
      }
      this.editingEventSessionIndex = null;
      this.editingEventFocusIndex = null;
      this.editingEventValues = null;
      this.eventEditMtime = null;
      this.eventSaveBusy = false;
      this.eventSaveError = "";
      this.journalRegenerationBusy = false;
    } else if (changed && this.editingEventSessionIndex !== null && !this.eventSaveBusy) {
      this.editingEventSessionIndex = null;
      this.editingEventFocusIndex = null;
      this.editingEventValues = null;
      this.eventEditMtime = null;
      this.eventSaveError = "日记已在其他位置更新，事件编辑已取消，请重新打开后修改。";
    }
    this.render(!clear);
  }
  clear() {
    if (this.laterReading) this.removeChild(this.laterReading);
    this.laterReading = null;
    this.contentEl.empty();
    this.pendingEventFocus = null;
  }
  focusEvent(event) {
    this.pendingEventFocus = event;
    if ((event.kind === "highlight" || event.kind === "pending-highlight" || event.kind === "answer") && this.dailyEchoConversationOpen) this.closeDailyEchoConversation();
    this.ownerWindow.requestAnimationFrame(() => this.applyEventFocus());
  }
  applyEventFocus() {
    const focus = this.pendingEventFocus;
    if (focus === null) {
      return;
    }
    if (focus.kind === "answer") {
      this.pendingEventFocus = null;
      if (!this.plugin.isPrivacyUnlocked()) return;
      const reader = this.contentEl.querySelector<HTMLElement>(".mind-trace-saved-diary");
      const ref = focus.reference;
      this.contentEl.querySelector(".mt-source-original")?.remove();
      try {
        const doc = parseSavedJournal(this.data, parseFrontmatter(this.data));
        const result = locateAnswer(doc, ref);
        if (!reader || !result || ref.filePath !== this.file?.path) throw new Error();
        const matches = Array.from(reader.querySelectorAll("p")).filter(p => p.textContent.includes(result.quote));
        let target: HTMLElement;
        if (matches.length === 1) {
          target = matches[0];
          target.tabIndex = -1;
          target.addClass("mt-source-paragraph");
          target.addEventListener("blur", () => {
            target.removeClass("mt-source-paragraph");
            target.removeAttribute("tabindex");
          }, { once: true });
        } else {
          // A later rewrite may paraphrase this answer. Keep its exact words
          // outside the diary and its highlight offsets.
          target = reader.parentElement.createEl("aside", { cls: "mt-source-original", attr: { tabindex: "-1" } });
          target.createEl("small", { text: "当时的原话" });
          target.createEl("p", { text: result.quote });
          const close = target.createEl("button", { text: "收起", attr: { type: "button" } });
          close.addEventListener("click", () => target.remove());
          reader.before(target);
        }
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "center" });
      } catch { showMindTraceNotice("原话已改变，请在当天的日记里核对。"); }
      return;
    }
    if (focus.kind === "highlight" || focus.kind === "pending-highlight") {
      this.pendingEventFocus = null;
      if (!this.plugin.isPrivacyUnlocked()) return;
      const reader = this.contentEl.querySelector<HTMLElement>(".mind-trace-saved-diary");
      if (focus.kind === "pending-highlight") {
        if (reader) clearReadingHighlightFocus(reader);
        if (!reader || !focusPendingHighlight(reader, focus)) showMindTraceNotice("待定位划线已改变，或日记正在编辑。请回到「我的划线」重试。");
      } else if (!reader || !focusReadingHighlight(reader, focus)) showMindTraceNotice("这处划线已改变，请回到「我的划线」查看。");
      return;
    }
    let target = null;
    for (const candidate of this.contentEl.querySelectorAll(".mt-day-events button[data-event-index], .mind-trace-event-title-row, article.mind-trace-event-selected-detail, article.mind-trace-event-ledger-item")) {
      if (Number.isInteger(focus.eventIndex) && candidate.getAttribute("data-event-index") === String(focus.eventIndex)) {
        target = candidate;
        break;
      }
      if (
        (typeof focus.id === "string" && focus.id.length > 0 && candidate.getAttribute("data-event-id") === focus.id || candidate.getAttribute("data-event-title") === focus.title) &&
        candidate.getAttribute("data-event-summary") === focus.summary &&
        (candidate.getAttribute("data-event-type") === focus.type || candidate.getAttribute("data-event-type") === EVENT_TYPE_LABELS[focus.type])
      ) {
        target = candidate;
        break;
      }
    }
    if (target === null) {
      return;
    }
    if (target.closest(".mt-day-events")) {
      this.pendingEventFocus = null;
      target.click();
      return;
    }
    const eventDetails = target.closest("details.mind-trace-daily-notes");
    if (eventDetails) eventDetails.open = true;
    if (target instanceof HTMLElement && target.classList.contains("mind-trace-event-title-row")) {
      target.click();
    }
    target.scrollIntoView({
      behavior: this.ownerWindow.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "center"
    });
    target.addClass("is-focused");
    this.ownerWindow.setTimeout(() => {
      target.removeClass("is-focused");
    }, 2400);
  }
  private async saveReadingChange(file: obsidian.TFile, source: string, change: ReadingChange) {
    if (!this.plugin.isPrivacyUnlocked() || this.file !== file || this.data !== source || this.leaf.view !== this ||
        this.editingEventSessionIndex !== null || this.journalRegenerationBusy || this.eventSaveBusy) {
      throw new Error("当前日记已改变，请重新打开后再试");
    }
    if (this.readingSaveBusy) throw new Error("正在保存，请稍后再试");
    this.readingSaveBusy = true;
    try {
      const path = file.path;
      const updated = await this.plugin.repository.updateReading(file, source, change, () => {
        if (!this.plugin.isPrivacyUnlocked() || this.leaf.view !== this || this.file !== file || this.data !== source || file.path !== path)
          throw new Error("当前日记已改变，请重新打开后再试");
      });
      if (updated === source) return;
      invalidateParsedJournal(file.path);
      this.plugin.historyIndex.invalidate(file.path);
      if ("ratings" in change) updateMetricsFile(this.app, file, parseFrontmatter(updated));
      this.plugin.emitMetricsChanged([file.path]);
      if (this.file !== file || this.leaf.view !== this || !this.plugin.isPrivacyUnlocked()) return;
      if (this.data === source) this.setViewData(updated, false);
      // Undo is a normal guarded write. It cannot overwrite subsequent edits,
      // even if the notice outlives this reader or the file changes elsewhere.
      if (this.data === updated && (("highlights" in change && change.undoLabel) || ("paragraph" in change && !change.undoFrom))) {
        const reversal: ReadingChange = "paragraph" in change ? { paragraph: change.paragraph, undoFrom: source }
          : { highlights: parseSavedJournal(source, parseFrontmatter(source)).sessions[0].highlights ?? [] };
        const notice = showMindTraceNotice(("paragraph" in change ? "这一段已修改" : change.undoLabel) + "　", 12000);
        const undo = notice.messageEl.createEl("button", { text: "撤销", attr: { type: "button" } });
        undo.addEventListener("click", () => {
          notice.hide();
          void this.saveReadingChange(file, updated, reversal)
            .catch(error => showMindTraceNotice(error.message));
        }, { once: true });
      } else if ("paragraph" in change && change.undoFrom) showMindTraceNotice("已撤销段落修改");
    } finally {
      this.readingSaveBusy = false;
    }
  }
  render(preserveContext = false) {
    if (this.laterReading) this.removeChild(this.laterReading);
    this.laterReading = null;
    if (this.eventProgress) this.removeChild(this.eventProgress);
    this.eventProgress = null;
    if (this.folioArt) this.removeChild(this.folioArt);
    this.folioArt = null;
    if (this.deliveryCard) this.removeChild(this.deliveryCard);
    this.deliveryCard = null;
    const context = preserveContext ? captureMindTraceContext(this.contentEl) : null;
    this.contentEl.empty();
    this.contentEl.addClass(
      "mind-trace-surface",
      "mind-trace-view",
      "mind-trace-saved-file-view"
    );
    if (renderPrivacyGate(this.contentEl, this.plugin)) {
      return;
    }
    const rendered = this.contentEl.createDiv({
      cls: "mind-trace-saved-render"
    });
    try {
      const frontmatter = parseFrontmatter(this.data);
      const document2 = parseSavedJournal(this.data, frontmatter);
      if (this.dailyEchoConversationOpen && this.dailyEchoConversation?.filePath === this.file?.path) {
        this.renderDailyEchoConversation(rendered, document2);
      } else {
        const file = this.file;
        const source = this.data;
        const canUpdate = file && this.editingEventSessionIndex === null && !this.journalRegenerationBusy && !this.eventSaveBusy;
        if (canUpdate) {
          this.eventProgress = this.addChild(new JournalProgress(this.plugin, file.path, document2.date, document2.sessions[0].time, 0));
        }
        renderSavedJournal(rendered, document2, {
        onEventProgress: this.eventProgress?.show,
        onReadingChange: !canUpdate ? undefined : async (change: ReadingChange) => {
          if (!rendered.isConnected) throw new Error("当前日记已改变，请重新打开后再试");
          await this.saveReadingChange(file, source, change);
        },
        regenerationBusy: this.journalRegenerationBusy,
        onRegenerateSession: () => this.beginJournalRegeneration(),
        editingEventSessionIndex: this.editingEventSessionIndex,
        editingEventFocusIndex: this.editingEventFocusIndex,
        editingEventValues: this.editingEventValues,
        eventSaveBusy: this.eventSaveBusy,
        eventSaveError: this.eventSaveError,
        onEditEvents: (sessionIndex, focusIndex) => {
          this.beginEventEditing(sessionIndex, focusIndex);
        },
        onRegenerateEvents: (sessionIndex) => {
          this.regenerateSessionEvents(sessionIndex);
        },
        onCancelEventEdit: () => {
          this.cancelEventEditing();
        },
        onSaveEvents: (events) => {
          void this.saveEventChanges(events);
        },
        dailyEcho: this.dailyEchoCandidate,
        feedbackHost: this.plugin,
        onReadingDismissed: () => {
          this.dailyEchoCandidate = null;
          if (this.plugin.isPrivacyUnlocked() && this.leaf?.view === this) this.render(true);
        },
        onReadingRestored: this.restoreEcho(this.dailyEchoCandidate, file, this.data),
        dailyEchoHasConversation: this.dailyEchoConversation?.candidate?.sourceId === this.dailyEchoCandidate?.sourceId,
        stateRankText: this.dailyStateRankText(document2.date),
        weekProgressText: document2.date === localDateString(new Date()) ? this.weekProgressText(document2.date) : "",
        onReplyDailyEcho: (candidate) => {
          this.openDailyEchoConversation(candidate);
        },
        onOpenDailyEchoSource: (candidate) => {
          if (candidate.original) { void openSeeingSource(this.plugin, candidate.original); return; }
          if (candidate.kind === "growth" && typeof candidate.reportPath === "string" && candidate.reportPath.length > 0) {
            void this.plugin.openWeeklyReportFile(candidate.reportPath);
          } else if (typeof candidate.filePath === "string" && candidate.filePath.length > 0) {
            void this.plugin.openSavedJournalFile(candidate.filePath, candidate.sessionIndex, { eventIndex: candidate.eventIndex });
          }
        },
        onDismissDailyEcho: (candidate) => {
          this.plugin.recordCallbackFeedback(candidate.sourceId, "rejected");
          this.dailyEchoCandidate = null;
          this.dailyEchoConversation = null;
          this.dailyEchoConversationOpen = false;
          this.render(true);
        },
        onEditSource: () => {
          void this.openMarkdownSource();
        },
        onExportPdf: () => {
          this.exportPdf(document2);
        },
        onDelete: () => {
          confirmMindTraceFileDeletion(this, "日记");
        },
        deleteDisabled: this.eventSaveBusy
        });
        const time = rendered.querySelector(".mind-trace-saved-session-time");
        if (time) rendered.querySelector(".mind-trace-saved-date-row")?.append(time);
        const session = document2.sessions[0];
        const art = composeFolio(rendered, {
          app: this.app, entries: collectMetrics(this.app).entries, date: document2.date,
          mode: "read", ratings: session.ratings,
          answerTexts: session.transcriptError ? [] : session.transcriptAnswers.map(row => row.answer),
          ruled: this.plugin.settings.journalRuledLines,
          indent: this.plugin.settings.journalFirstLineIndent
        });
        if (art) this.folioArt = this.addChild(art);
        if (canUpdate) mountParagraphEditing(rendered, this.plugin, source, document2.date, session,
          change => this.saveReadingChange(file, source, change));
        installReaderBar(rendered, this.plugin, rendered.querySelector(".mind-trace-saved-header-actions"), {
          kind: "日记", date: document2.date, readerPath: file?.path, journalTitle: document2.journalTitle,
          ratings: canUpdate ? ratingAction(this.plugin, document2.date, session.ratings,
            ratings => this.saveReadingChange(file, source, { ratings })) : undefined,
          readTitle: async path => {
            const neighbor = this.app.vault.getAbstractFileByPath(path);
            if (!(neighbor instanceof obsidian.TFile)) return "";
            const parsed = await readParsedJournal(this.app, neighbor, this.app.metadataCache.getFileCache(neighbor)?.frontmatter ?? {});
            return parsed.journalTitle;
          },
          reader: this.dailyEchoConversation ? undefined : this.leaf,
          editing: this.editingEventSessionIndex !== null || this.eventSaveBusy || this.journalRegenerationBusy
        });
        if (session.source === "original" && !session.events.length && session.eventState === "ready") {
          if (canUpdate) {
            const foot = rendered.querySelector(".mind-trace-saved-session")?.createDiv({ cls: "mt-original-actions" });
            if (foot) {
              savedButton(foot, "mt-original-link", "pen-line", "补一笔")
                .addEventListener("click", () => this.plugin.openQuickEntry(document2.date, file.path));
              savedButton(foot, "mt-original-link", "plus", "补充事件")
                .addEventListener("click", () => this.beginEventEditing(0, null));
              if (this.plugin.isProviderConfigured() && !session.transcriptError) {
                savedButton(foot, "mt-original-link", "sparkles", "用 AI 整理")
                  .addEventListener("click", () => this.beginJournalRegeneration());
              }
            }
          }
        } else {
          const delivery = rendered.createDiv({ cls: "mind-trace-delivery" });
          this.deliveryCard = this.addChild(new ReportDeliveryCard(this.plugin, delivery));
        }
        if (canUpdate && document2.date < localDateString(new Date()) && session.eventState !== "invalid" &&
            !session.transcriptError && session.transcriptAnswers?.length) {
          const reader = rendered.querySelector<HTMLElement>(".mind-trace-saved-diary");
          if (reader) this.laterReading = this.addChild(new JournalLaterReading(this.plugin, reader, file,
            () => this.leaf?.view === this && this.file === file && this.data === source));
        }
        // Unscored quick entries also qualify for a local, verifiable return.
        void this.loadDailyEcho(document2);
      }
    } catch (error) {
      this.renderError(
        rendered,
        error instanceof Error ? error.message : "日记格式无法识别"
      );
    }
    if (context !== null) {
      restoreMindTraceContext(this.contentEl, context);
    }
    this.applyEventFocus();
  }
  openDailyEchoConversation(candidate) {
    if (this.file === null) return;
    if (this.dailyEchoConversation?.candidate?.sourceId !== candidate.sourceId || this.dailyEchoConversation.filePath !== this.file.path) {
      this.dailyEchoConversation = {
        filePath: this.file.path,
        candidate,
        openingQuestion: dailyEchoText(candidate),
        messages: [],
        draftText: ""
      };
    }
    this.dailyEchoConversationOpen = true;
    this.dailyEchoConversationError = null;
    this.render(false);
    this.ownerWindow.requestAnimationFrame(() => {
      this.contentEl.querySelector<HTMLTextAreaElement>(".mind-trace-callback-reply-editor")?.focus();
    });
  }
  closeDailyEchoConversation() {
    if (this.dailyEchoConversationSaving) return;
    this.dailyEchoConversationOpen = false;
    this.render(false);
  }
  openDailyEchoSource(candidate) {
    if (candidate.kind === "growth" && typeof candidate.reportPath === "string" && candidate.reportPath.length > 0) {
      void this.plugin.openWeeklyReportFile(candidate.reportPath);
    } else if (typeof candidate.filePath === "string" && candidate.filePath.length > 0) {
      void this.plugin.openSavedJournalFile(candidate.filePath, candidate.sessionIndex, { eventIndex: candidate.eventIndex });
    }
  }
  renderDailyEchoConversation(container, document2) {
    const conversation = this.dailyEchoConversation;
    if (conversation === null) return;
    container.addClass("mind-trace-callback-reply-view");
    const page = container.createEl("main", { cls: "mind-trace-callback-reply-page" });
    const back = page.createEl("button", {
      cls: "mind-trace-callback-reply-back",
      attr: { type: "button", "aria-label": "返回日记" }
    });
    (0, obsidian.setIcon)(back.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-left");
    back.createSpan({ text: "返回日记" });
    back.disabled = this.dailyEchoConversationSaving;
    back.addEventListener("click", () => this.closeDailyEchoConversation());

    const header = page.createEl("header", { cls: "mind-trace-callback-reply-header" });
    header.createDiv({ cls: "mind-trace-callback-reply-kicker", text: "今日回想" });
    header.createEl("h1", { text: "接着聊聊这件事" });
    header.createEl("p", { text: "这里承接过去的回想，也补上今天还没写完整的部分。只聊你愿意继续说的内容。" });

    const source = page.createEl("aside", { cls: "mind-trace-callback-reply-source", attr: { "aria-label": "这次回想的来源" } });
    const sourceCopy = source.createDiv();
    sourceCopy.createSpan({ cls: "mind-trace-callback-reply-source-date", text: `${conversation.candidate.date} 的记录` });
    sourceCopy.createEl("strong", { text: conversation.candidate.title });
    if (conversation.candidate.summary) sourceCopy.createEl("p", { text: conversation.candidate.summary });
    const openSource = source.createEl("button", { text: "查看原记录", attr: { type: "button" } });
    openSource.addEventListener("click", () => this.openDailyEchoSource(conversation.candidate));

    const log = page.createDiv({
      cls: "mind-trace-callback-reply-log",
      attr: { role: "log", "aria-label": "今日回想对话", "aria-live": "polite" }
    });
    const renderMessage = (role, content, opening = false) => {
      const item = log.createEl("article", { cls: `mind-trace-callback-reply-message is-${role}${opening ? " is-opening" : ""}` });
      const meta = item.createDiv({ cls: "mind-trace-callback-reply-message-meta" });
      meta.createSpan({ text: role === "user" ? "你" : opening ? "这次回想" : "心迹" });
      item.createEl("p", { text: content });
      return item;
    };
    renderMessage("assistant", conversation.openingQuestion, true);
    for (const message of conversation.messages) renderMessage(message.role, message.content);
    if (this.dailyEchoConversationBusy || this.dailyEchoConversationSaving) {
      const waiting = log.createEl("article", { cls: "mind-trace-callback-reply-message is-assistant is-waiting" });
      waiting.createDiv({ cls: "mind-trace-callback-reply-message-meta", text: "心迹" });
      const status = readingStatus(waiting, "", true);
      attachLlmActivityStatus(status, this.plugin, this.dailyEchoConversationSaving ? "正在保存到原日记" : "正在回应这段近况");
    }

    const form = page.createEl("form", { cls: "mind-trace-callback-reply-form" });
    const editorId = `mind-trace-callback-reply-${document2.date}`;
    form.createEl("label", { attr: { for: editorId }, text: "你的回复" });
    const editor = form.createEl("textarea", {
      cls: "mind-trace-callback-reply-editor",
      text: conversation.draftText,
      attr: {
        id: editorId,
        rows: "5",
        placeholder: "这件事后来……",
        "data-mind-trace-focus-key": "daily-echo-reply"
      }
    });
    editor.disabled = this.dailyEchoConversationBusy || this.dailyEchoConversationSaving;
    editor.addEventListener("input", () => {
      conversation.draftText = editor.value;
      editor.classList.remove("is-invalid");
    });
    form.createEl("p", { cls: "mind-trace-callback-reply-helper", text: "可以只回答一句，也可以多写一点。补充会写入原日记正文，不另建一篇。保存前只保留在本次回想中。" });
    if (this.dailyEchoConversationError) readingProblem(form, { ...this.dailyEchoConversationError, inline: true });
    const actions = form.createDiv({ cls: "mind-trace-callback-reply-actions" });
    const save = actions.createEl("button", {
      text: "补充到原日记",
      attr: { type: "button" }
    });
    const hasReply = conversation.messages.some((message) => message.role === "user") || conversation.draftText.trim().length > 0;
    save.disabled = !hasReply || this.dailyEchoConversationBusy || this.dailyEchoConversationSaving;
    editor.addEventListener("input", () => {
      save.disabled = editor.value.trim().length === 0 && !conversation.messages.some((message) => message.role === "user");
    });
    save.addEventListener("click", () => {
      void this.saveDailyEchoConversation(document2, editor.value.trim());
    });
    const submit = actions.createEl("button", {
      cls: "mod-cta",
      text: "发送回复",
      attr: { type: "submit" }
    });
    submit.disabled = this.dailyEchoConversationBusy || this.dailyEchoConversationSaving;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = editor.value.trim();
      if (value.length === 0) {
        editor.addClass("is-invalid");
        editor.focus();
        return;
      }
      void this.submitDailyEchoReply(document2, value);
    });
    editor.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    this.ownerWindow.requestAnimationFrame(() => {
      log.scrollTop = log.scrollHeight;
    });
  }
  async submitDailyEchoReply(document2, value) {
    const conversation = this.dailyEchoConversation;
    if (conversation === null || this.dailyEchoConversationBusy || this.dailyEchoConversationSaving) return;
    if (!this.plugin.isProviderConfigured()) {
      showMindTraceNotice("请先在心迹设置中配置模型与 API Key");
      return;
    }
    const message = { role: "user", content: value };
    conversation.messages.push(message);
    conversation.draftText = "";
    this.dailyEchoConversationBusy = true;
    this.dailyEchoConversationError = null;
    this.render(true);
    try {
      const reply = await generateCallbackConversationReply(
        this.plugin.createProvider(),
        conversation.candidate,
        conversation.openingQuestion,
        callbackConversationContext(document2),
        conversation.messages,
        this.plugin.preferences
      );
      if (this.dailyEchoConversation !== conversation) return;
      conversation.messages.push({ role: "assistant", content: reply });
      this.plugin.recordCallbackFeedback(conversation.candidate.sourceId, callbackCorrectionDetected(value) ? "rejected" : "engaged");
    } catch (error) {
      if (this.dailyEchoConversation !== conversation) return;
      const index = conversation.messages.lastIndexOf(message);
      if (index >= 0) conversation.messages.splice(index, 1);
      conversation.draftText = value;
      this.dailyEchoConversationError = { title: "暂时没能回应，你写的内容仍在输入框里", error: errorMessage(error) };
    } finally {
      this.dailyEchoConversationBusy = false;
      if (this.leaf.view === this) this.render(true);
    }
  }
  async saveDailyEchoConversation(document2, pendingText = "") {
    const conversation = this.dailyEchoConversation;
    const file = this.file;
    if (conversation === null || file === null || this.dailyEchoConversationBusy || this.dailyEchoConversationSaving) return;
    const trimmed = pendingText.trim();
    if (trimmed.length > 0) {
      conversation.messages.push({ role: "user", content: trimmed });
      conversation.draftText = "";
    }
    const answers = callbackConversationAnswers(conversation);
    if (answers.length === 0) return;
    const expectedMtime = file.stat.mtime;
    this.dailyEchoConversationSaving = true;
    this.dailyEchoConversationError = null;
    this.render(true);
    try {
      const updated = await this.plugin.repository.supplementDiary(file, answers, expectedMtime);
      if (this.file === file) this.data = updated;
      invalidateParsedJournal(file.path);
      this.plugin.historyIndex.invalidate(file.path);
      void this.plugin.markReviewStateDirty([file.path]);
      this.plugin.emitMetricsChanged([file.path]);
      this.plugin.refreshWeeklyEventViews();
      this.plugin.recordCallbackFeedback(conversation.candidate.sourceId, callbackCorrectionDetected(answers[0]?.answer ?? "") ? "rejected" : "engaged");
      if (this.dailyEchoConversation === conversation) {
        this.dailyEchoConversation = null;
        this.dailyEchoConversationOpen = false;
        this.dailyEchoCandidate = null;
      }
      showMindTraceNotice("这段近况已补充到原日记");
    } catch (error) {
      if (this.dailyEchoConversation === conversation) this.dailyEchoConversationError = { title: "暂时没能补充到原日记", error: errorMessage(error) };
    } finally {
      this.dailyEchoConversationSaving = false;
      if (this.leaf.view === this) this.render(true);
    }
  }
  dailyStateRankText(date) {
    const entries = collectMetrics(this.app).entries.filter((entry) => entry.date <= date).sort((left, right) => right.date.localeCompare(left.date)).slice(0, 30);
    const today = entries.find((entry) => entry.date === date);
    if (today === void 0 || entries.length < 3) return "";
    const channel = (key, label) => {
      const value = today[key];
      const rated = entries.filter(entry => Number.isFinite(entry[key]));
      if (!Number.isFinite(value) || rated.length < 3) return "";
      const lower = rated.filter(entry => entry[key] < value).length;
      return `${label} ${Number(value.toFixed(1))}/5，在最近 ${rated.length} 个评分日里排第 ${lower + 1} 低`;
    };
    const parts = [channel("mood", "心情"), channel("energy", "精力"), channel("stress", "压力")].filter((value) => value.length > 0);
    return parts.length === 0 ? "" : `今天的位置：${parts.join("；")}。`;
  }
  weekProgressText(date) {
    const all = collectMetrics(this.app).entries;
    const weekStart = periodWeekStart(date) ?? date;
    const weekEnd = localDateString(addLocalDays(parseLocalDate(weekStart) ?? parseLocalDate(date) ?? /* @__PURE__ */ new Date(), 6));
    const days = new Set(all.filter((entry) => entry.date >= weekStart && entry.date <= weekEnd).map((entry) => entry.date)).size;
    const minimum = Math.min(7, Math.max(4, Number(this.plugin.settings.weeklyReportMinimumDays) || 5));
    const upTo = all.filter((entry) => entry.date <= date);
    const streaks = calculateStreaks(upTo);
    const parts = [];
    if (days > 0) parts.push(`本周已有 ${days} 个记录日（周记门槛 ${minimum} 天）`);
    if ((streaks.current ?? 0) >= 2) parts.push(`连续记录第 ${streaks.current} 天`);
    return parts.join(" · ");
  }
  private restoreEcho(candidate, file, originalData) {
    if (!candidate?.refs) return;
    return () => {
      if (this.leaf?.view !== this || this.file !== file || this.data !== originalData || this.dailyEchoCandidate ||
          !this.plugin.isPrivacyUnlocked() || this.dailyEchoConversationOpen) return;
      const snapshot = this.plugin.historyIndex.snapshot;
      if (!snapshot || !snapshot.entries.some(e => e.filePath === file?.path && e.date === localDateString(new Date()))) return;
      const safe = readingSnapshot(snapshot, this.plugin);
      if (safe.blocked.has(candidate.sourceId) ||
          !suggested(candidate.refs, { policy: safe.policy, dismissed: this.plugin.dismissedConnections })) return;
      this.dailyEchoCandidate = candidate;
      this.render(true);
    };
  }
  refreshReadingFeedback() {
    const candidate = this.dailyEchoCandidate;
    if (!candidate?.refs) return;
    const safe = readingSnapshot(this.plugin.historyIndex.snapshot ?? {}, this.plugin);
    if (suggested(candidate.refs, { policy: safe.policy, dismissed: this.plugin.dismissedConnections }) &&
      !safe.blocked.has(candidate.sourceId)) return;
    this.dailyEchoCandidate = null;
    if (!this.dailyEchoConversationOpen && this.plugin.isPrivacyUnlocked() && this.leaf?.view === this) this.render(true);
  }
  async loadDailyEcho(document2) {
    if (this.file === null) return;
    const fileKey = this.file.path;
    if (this.dailyEchoFileKey !== fileKey) {
      this.dailyEchoFileKey = fileKey;
      this.dailyEchoLoaded = false;
      this.dailyEchoCandidate = null;
    }
    if (this.dailyEchoLoaded || document2.date !== localDateString(new Date())) return;
    this.dailyEchoLoaded = true;
    if (callbackShownToday(this.plugin.callbackHistory)) return;
    try {
      const [snapshot, saved] = await Promise.all([this.plugin.historyIndex.load(), this.plugin.observationRepository.list()]);
      if (this.file?.path !== fileKey || this.dailyEchoCandidate !== null || !this.plugin.isPrivacyUnlocked()) return;
      const safe = readingSnapshot(snapshot, this.plugin, [], saved);
      const options = { policy: safe.policy, dismissed: this.plugin.dismissedConnections, groups: this.plugin.longMemory?.groups };
      const records = safe.eventRecords.filter(e => e.date < document2.date);
      const todayEntries = safe.entries.filter(e => e.filePath === fileKey && e.date === document2.date);
      const latest = todayEntries.at(-1);
      if (!latest) return;
      const text = todayEntries.map(e => e.diary).join("\n");
      if (text.trim().length === 0) return;
      const referenceDate = journalReferenceDate(document2);
      const ranked = rankCallbackCandidates(text, callbackMemoryRecords(records, this.plugin.longMemory, document2.date), {
        now: referenceDate,
        dormantDays: this.plugin.settings.continuityDormantDays,
        history: this.plugin.callbackHistory,
        limit: 6
      });
      const growth = growthCandidates(text, this.plugin.userCalibratedMemory, viewpointSignalsFromRecords(records), { now: referenceDate });
      const merged = [...ranked, ...growth].sort((left, right) => right.score - left.score);
      let candidate = null;
      for (const item of merged) {
        if (item.date >= document2.date || safe.blocked.has(item.sourceId)) continue;
        const refs = [{ eventId: item.sourceId, date: item.date }, entrySource(latest, item.entityName ?? "")];
        if (suggested(refs, options)) { candidate = { ...item, refs }; break; }
      }
      if (!candidate) {
        const related = relatedOriginal(latest, safe.entries.filter(e => e.date < latest.date && !e.events?.length), {
          ...options, canReturn: sourceId => repetitionPenalty({ sourceId }, this.plugin.callbackHistory, referenceDate) === 0
        });
        if (related) {
          const { entry, before, current, topic } = related;
          candidate = { kind: "original", id: "cb-" + before.eventId, sourceId: before.eventId, date: entry.date,
            title: topic, summary: before.text, filePath: entry.filePath, sessionIndex: entry.sessionIndex,
            original: before, refs: [before, current] };
        }
      }
      if (candidate !== null && !callbackShownToday(this.plugin.callbackHistory) && this.plugin.recordCallbackShown(candidate)) {
        this.dailyEchoCandidate = candidate;
        this.render(true);
      }
    } catch {
      // 今日回响是尽力而为的旁注，任何失败都不影响日记阅读。
    }
  }
  beginJournalRegeneration() {
    if (this.file === null || this.journalRegenerationBusy) return;
    if (!this.plugin.isProviderConfigured()) {
      showMindTraceNotice("请先在心迹设置中配置模型与 API Key");
      return;
    }
    const file = this.file;
    let document2;
    try {
      document2 = parseSavedJournal(this.data, parseFrontmatter(this.data));
    } catch (error) {
      showMindTraceNotice(errorMessage(error));
      return;
    }
    const session = document2.sessions[0];
    if (session.transcriptAnswers?.length === 0 || session.transcriptError) {
      showMindTraceNotice("选中的记录缺少可解析的原始问答");
      return;
    }
    const reviewedEventCount = session.eventReviewed ? session.events.length : 0;
    const firstPass = session.source === "original" && !session.events.length;
    const finish = () => {
      if (this.file !== file) return;
      this.journalRegenerationBusy = false;
      this.render(true);
    };
    openMindTraceOperation(this.app, this.plugin, {
      generationTarget: () => this.file === file ? this.contentEl.querySelector(".mind-trace-saved-shell > .mt-task-slot") : null,
      runningHeading: "正在整理日记校样", errorTitle: "日记校样未完成",
      previewOnCompletion: true,
      eyebrow: firstPass ? "心迹日记 · 整理原话" : "心迹日记 · 更新到最新版",
      title: firstPass ? "用 AI 整理这篇日记？" : "更新这篇日记？",
      description: firstPass
        ? "将当天的原话发给当前模型，按设置带上近期日记片段和已确认的偏好。先看校样，确认保存后才更新日记，原话会保留。"
        : `将根据原始问答重新生成正文、全部事件、切片、回声、行动和问题。日期、自评、时间和原始问答保持不变${reviewedEventCount > 0 ? `。${reviewedEventCount} 件人工确认事件也会被替换` : ""}。生成后先显示校样，不会立即写回。`,
      confirmLabel: "生成校样",
      warning: reviewedEventCount > 0,
      stages: ["读取原始问答", "生成最新版内容", "核对来源", "准备校样"],
      run: async (update, { signal }) => {
        if (this.file !== file) throw new Error("当前日记已切换，请打开原日记后再试。");
        this.journalRegenerationBusy = true;
        this.render(true);
        const expectedMtime = file.stat.mtime;
        update({ stage: 1, total: 4, title: "读取原始问答", detail: "已确认原始问答可以安全恢复。" });
        const history = await this.plugin.repository.recentContext(this.plugin.settings, parseLocalDate(document2.date) ?? (/* @__PURE__ */ new Date()));
        update({ stage: 2, total: 4, title: "生成最新版内容", detail: "正在使用当前提示与事件结构重新整理。" });
        const replacement = await (async () => {
          const draft = {
            createdAt: `${document2.date}T${session.time}:00`,
            entryDate: document2.date,
            entryTime: session.time,
            step: session.transcriptAnswers.length,
            coreQuestions: session.transcriptAnswers.map((answer) => answer.question),
            adaptiveQuestionLimit: 0,
            ratings: { mood: session.ratings.mood.selfScore, energy: session.ratings.energy.selfScore, stress: session.ratings.stress.selfScore },
            answers: session.transcriptAnswers,
            pendingQuestion: null,
            adaptiveCount: 0,
            generated: null
          };
          const provider = this.plugin.createProvider(signal);
          const entry = await generateJournal(provider, draft, history, this.plugin.settings, this.plugin.preferences);
          const assessment = Object.fromEntries(Object.entries<any>(session.ratings).flatMap(([key, rating]) =>
            rating.aiScore == null ? [] : [[key, { score: rating.aiScore, reason: rating.reason ?? "" }]]));
          if (signal.aborted) throw new Error("任务已取消");
          return { sessionIndex: 0, source: session, entry, assessment: Object.keys(assessment).length ? assessment : undefined, generatedAt: (/* @__PURE__ */ new Date()).toISOString(), generation: llmGenerationFromProvider(provider) };
        })();
        const replacements = [replacement];
        update({ stage: 3, total: 4, title: "核对来源", detail: "已从原回答整理这篇日记，原有标记保持不变。" });
        update({ stage: 4, total: 4, title: "准备校样", detail: "正在准备写回前的完整预览。" });
        return { file, expectedMtime, document: document2, replacements, reviewedEventCount };
      },
      onSuccess: finish, onError: finish, onCancel: finish,
      onViewResult: (payload) => {
        new JournalRegenerationPreviewModal(this.app, this.plugin, payload, (value) => this.commitJournalRegeneration(value)).open();
      },
      successTitle: "最新版校样已经生成",
      successDetail: "请核对后再确认替换原记录。",
      successLabel: "查看校样",
      backgroundSuccess: "日记校样已经生成"
    });
  }
  async commitJournalRegeneration(payload) {
    // A background preview belongs to the file it was produced for, even
    // when Obsidian has reused this same leaf to display a different journal.
    if (this.file === payload.file) {
      this.journalRegenerationBusy = true;
      this.render(true);
    }
    try {
      const updated = await this.plugin.repository.updateJournalSessions(payload.file, payload.document, payload.replacements, payload.expectedMtime);
      if (this.file === payload.file) this.data = updated;
      invalidateParsedJournal(payload.file.path);
      this.plugin.historyIndex.invalidate(payload.file.path);
      this.plugin.emitMetricsChanged([payload.file.path]);
      this.plugin.refreshWeeklyEventViews();
      showMindTraceNotice("这篇日记已更新到最新版");
    } finally {
      if (this.file === payload.file) {
        this.journalRegenerationBusy = false;
        this.render(true);
      }
    }
  }
  beginEventEditing(sessionIndex, focusIndex = null) {
    if (this.file === null || this.eventSaveBusy) {
      return;
    }
    this.editingEventSessionIndex = sessionIndex;
    this.editingEventFocusIndex = Number.isInteger(focusIndex) ? focusIndex : null;
    this.editingEventValues = null;
    this.eventEditMtime = this.file.stat.mtime;
    this.eventSaveError = "";
    this.render(true);
    this.ownerWindow.requestAnimationFrame(() => {
      const editor = this.contentEl.querySelector<HTMLElement>(".mind-trace-saved-event-editor");
      if (!editor) return;
      const field = editor.querySelector<HTMLInputElement>(".mind-trace-event-title-input");
      (field ?? editor.querySelector("button"))?.focus({ preventScroll: true });
      (field ?? editor).scrollIntoView({ block: field ? "center" : "start" });
    });
  }
  returnToEvent(index: number | null) {
    if (index === null) return;
    const count = this.contentEl.querySelectorAll(".mt-day-events li button").length;
    if (count) this.focusEvent({ eventIndex: Math.min(index, count - 1) });
  }
  cancelEventEditing(render = true) {
    const index = this.editingEventFocusIndex;
    this.editingEventSessionIndex = null;
    this.editingEventFocusIndex = null;
    this.editingEventValues = null;
    this.eventEditMtime = null;
    this.eventSaveError = "";
    if (render) {
      this.render(true);
      this.returnToEvent(index);
    }
  }
  async saveEventChanges(events) {
    if (this.file === null || this.editingEventSessionIndex === null || this.eventSaveBusy) {
      return;
    }
    this.eventSaveBusy = true;
    const index = this.editingEventFocusIndex;
    this.eventSaveError = "";
    this.editingEventValues = events;
    this.render(true);
    try {
      const updated = await this.plugin.repository.updateSessionEvents(
        this.file,
        this.editingEventSessionIndex,
        events,
        this.eventEditMtime
      );
      this.data = updated;
      this.editingEventSessionIndex = null;
      this.editingEventFocusIndex = null;
      this.editingEventValues = null;
      this.eventEditMtime = null;
      showMindTraceNotice("事件修改已保存");
    } catch (error) {
      this.eventSaveError = errorMessage(error);
    } finally {
      this.eventSaveBusy = false;
      this.render(true);
      if (this.editingEventSessionIndex === null) this.returnToEvent(index);
    }
  }
  regenerateSessionEvents(sessionIndex) {
    if (this.file === null || this.eventSaveBusy || !Number.isInteger(sessionIndex)) {
      return;
    }
    if (!this.plugin.isProviderConfigured()) {
      showMindTraceNotice("请先在心迹设置中配置模型与 API Key");
      return;
    }
    let document2;
    try {
      document2 = parseSavedJournal(this.data, parseFrontmatter(this.data));
    } catch (error) {
      showMindTraceNotice(errorMessage(error));
      return;
    }
    const session = document2.sessions[sessionIndex];
    if (session === void 0) {
      showMindTraceNotice("要重新生成的日记会话已经不存在");
      return;
    }
    const file = this.file;
    const source = {
      filePath: file.path,
      fileMtime: file.stat.mtime,
      date: document2.date,
      time: session.time,
      sessionIndex,
      diary: session.diary,
      facets: session.facets,
      events: [],
      eventState: "invalid",
      eventSchema: EVENT_SCHEMA_VERSION,
      eventReviewed: false
    };
    const providerLabel = PROVIDER_LABELS[this.plugin.settings.activeProvider] ?? this.plugin.settings.activeProvider;
    const finish = () => {
      if (this.file !== file) return;
      this.eventSaveBusy = false;
      this.render(true);
    };
    openMindTraceOperation(this.app, this.plugin, {
      generationTarget: () => this.file === file ? this.contentEl.querySelector(".mind-trace-saved-shell > .mt-task-slot") : null,
      runningHeading: "正在整理日记事件", errorTitle: "事件整理未完成",
      eyebrow: "心迹日记 · 事件重建",
      title: "重新生成这篇日记的事件？",
      description: `将把这篇日记的日记正文与切片发送给 ${providerLabel}，使用当前事件结构重新抽取；不会发送原始问答。原事件章节只在生成与校验成功后替换。`,
      confirmLabel: "重新生成",
      stages: ["读取这篇日记", "重新抽取事件", "校验事件结构", "写回日记"],
      run: async (update, { signal }) => {
        if (this.file !== file) throw new Error("当前日记已切换，请打开原日记后再试。");
        this.eventSaveBusy = true;
        this.eventSaveError = "";
        this.render(true);
        update({ stage: 1, total: 4, title: "读取这篇日记", detail: "正在确认日记没有在任务开始后被修改。" });
        if (file.stat.mtime !== source.fileMtime) {
          throw new Error("日记已经发生修改，请重新打开后再生成事件");
        }
        update({ stage: 2, total: 4, title: "重新抽取事件", detail: "正在提取事件事实、主观体验、目标与未决事项。" });
        const provider = this.plugin.createProvider(signal);
        const generated = await generateEventBackfill(provider, [source], [], MAX_SESSION_EVENTS, []);
        const generation = llmGenerationFromProvider(provider);
        const results = generated.map((result) => ({ ...result, generation }));
        if (signal.aborted) throw new Error("任务已取消");
        update({ stage: 3, total: 4, title: "校验事件结构", detail: `已生成 ${results[0]?.events.length ?? 0} 件记录，正在验证字段与证据边界。` });
        update({ stage: 4, total: 4, title: "写回日记", detail: "正在替换不匹配的事件章节。" });
        const outcome = await this.plugin.repository.applyEventBackfill(results);
        if (outcome.failed.length > 0) {
          throw new Error(outcome.failed.map((failure) => failure.message).join("；"));
        }
        const updated = await this.app.vault.cachedRead(file);
        if (this.file === file) this.data = updated;
        return results[0]?.events ?? [];
      },
      onSuccess: finish, onError: finish, onCancel: finish,
      successTitle: "事件已经重新生成",
      successDetail: "新的事件结构已写回日记，并可继续手动校正。",
      successLabel: "查看事件",
      onViewResult: () => this.plugin.openSavedJournalFile(file.path, 0, { eventIndex: 0 }),
      backgroundSuccess: "日记事件重新生成完成"
    });
  }
  renderError(container, message) {
    container.empty();
    fileProblem(container, "这篇日记", message, () => this.openMarkdownSource());
  }
  async openMarkdownSource() {
    if (this.file === null || !this.plugin.isPrivacyUnlocked()) {
      return;
    }
    await this.plugin.openProtectedMarkdownSource(this.leaf, this.file);
  }
  exportPdf(journal) {
    if (!this.plugin.isPrivacyUnlocked()) {
      this.render();
      return;
    }
    const ownerDocument = mindTraceDocument(this.contentEl);
    const ownerWindow = mindTraceWindow(this.contentEl);
    const previousTitle = ownerDocument.title;
    const documentElement = ownerDocument.documentElement;
    const body = ownerDocument.body;
    const printDocument = ownerDocument.createElement("main");
    printDocument.addClass("mind-trace-print-document");
    renderPrintableJournal(
      printDocument,
      journal,
      this.contentEl.querySelector(".mind-trace-saved-header")
    );
    body.append(printDocument);
    const cleanup = () => {
      ownerDocument.title = previousTitle;
      documentElement.removeClass("mind-trace-printing");
      body.removeClass("mind-trace-printing");
      printDocument.remove();
      ownerWindow.removeEventListener("afterprint", cleanup);
      ownerWindow.removeEventListener("focus", restoreAfterFocus);
    };
    const restoreAfterFocus = () => {
      ownerWindow.setTimeout(cleanup, 0);
    };
    ownerDocument.title = `${journal.date}-心迹`;
    documentElement.addClass("mind-trace-printing");
    body.addClass("mind-trace-printing");
    ownerWindow.addEventListener("afterprint", cleanup, { once: true });
    ownerWindow.addEventListener("focus", restoreAfterFocus, { once: true });
    showMindTraceNotice("请在系统打印窗口中选择“存储为 PDF”");
    ownerWindow.setTimeout(() => {
      try {
        ownerWindow.print();
      } catch (error) {
        cleanup();
        showMindTraceNotice(
          error instanceof Error ? `无法打开 PDF 导出窗口：${error.message}` : "无法打开 PDF 导出窗口"
        );
      }
    }, 50);
  }
};
