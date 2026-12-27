import { mountJournalNotes } from "./journal-notes";
import { followupItems } from "./journal-followups";
import { proofOffset, readingBreaks, readingCopy } from "./journal-reading";
import { eventPassages } from "./journal-event-index";
import { wrapReadingRanges } from "./journal-reading-ui";
// Shared visual surface for the editable draft and the saved journal reader.
// This module deliberately knows nothing about persistence or generation so
// both states can use the same content order and semantic HTML.
import * as obsidian from "obsidian";
import { EVENT_STATUS_LABELS, EVENT_TRACE_CERTAINTY_LABELS, EVENT_TRACE_KIND_LABELS, EVENT_TRACE_LAYER_LABELS, EVENT_TYPE_LABELS, normalizeDiaryText } from "./conversation";

const RATING_LABELS = {
  mood: "心情",
  energy: "精力",
  stress: "压力"
};

const RATING_ICONS = {
  mood: "heart",
  energy: "zap",
  stress: "gauge"
};

const RATING_WORDS = {
  mood: ["低落", "偏低", "平稳", "不错", "明亮"],
  energy: ["耗尽", "疲惫", "尚可", "充足", "充沛"],
  stress: ["松弛", "轻松", "适中", "偏高", "紧绷"]
};

const DIARY_EVIDENCE_TONES = ["blue", "green", "orange", "purple", "cyan", "pink"];
const EVENT_TYPE_ICONS = {
  interaction: "users",
  decision: "check",
  action: "zap",
  progress: "trending-up",
  obstacle: "alert-circle",
  change: "sparkles",
  experience: "book-open",
  intention: "target",
  open_loop: "hourglass",
  other: "circle-dot"
};

function appendIcon(parent, iconName, className = "mind-trace-icon") {
  const icon = parent.createSpan({ cls: className, attr: { "aria-hidden": "true" } });
  obsidian.setIcon(icon, iconName);
  return icon;
}

function createIconLabel(parent, iconName, text, className = "mind-trace-icon-label") {
  const label = parent.createSpan({ cls: className });
  appendIcon(label, iconName);
  label.createSpan({ text });
  return label;
}

function evidenceTone(index) {
  return DIARY_EVIDENCE_TONES[index % DIARY_EVIDENCE_TONES.length];
}

function normalizedEvidenceText(value) {
  return String(value ?? "").normalize("NFKC").replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

function normalizedDiaryWithMap(value) {
  const source = String(value ?? "");
  let normalized = "";
  const map = [];
  for (let offset = 0; offset < source.length;) {
    const codePoint = source.codePointAt(offset);
    if (codePoint === void 0) break;
    const raw = String.fromCodePoint(codePoint);
    const end = offset + raw.length;
    const chunk = raw.normalize("NFKC").toLocaleLowerCase();
    if (/\s/.test(chunk)) {
      if (normalized.length > 0 && !normalized.endsWith(" ")) {
        normalized += " ";
        map.push({ start: offset, end });
      }
    } else {
      normalized += chunk;
      for (let index = 0; index < chunk.length; index += 1) {
        map.push({ start: offset, end });
      }
    }
    offset = end;
  }
  let start = 0;
  let end = normalized.length;
  while (start < end && normalized[start] === " ") start += 1;
  while (end > start && normalized[end - 1] === " ") end -= 1;
  return { text: normalized.slice(start, end), map: map.slice(start, end) };
}

function meaningfulEvidencePhrase(value) {
  const normalized = normalizedEvidenceText(value);
  const compact = normalized.replace(/[\s\p{P}\p{S}]/gu, "");
  if (compact.length === 0 || compact.length > 180) return "";
  const hasCjk = /[\u3400-\u9fff]/u.test(compact);
  if (hasCjk ? Array.from(compact).length < 2 : compact.length < 3) return "";
  return normalized;
}

function diaryEvidenceCandidates(event) {
  const candidates = [];
  const add = (value, priority, source, expand = false) => {
    const text = meaningfulEvidencePhrase(value);
    if (text.length === 0) return;
    candidates.push({ text, priority, source, expand });
  };
  add(event?.title, 0, "标题");
  for (const [key, label] of [["evidence", "原文"], ["quote", "引文"], ["sourceText", "原文"]]) {
    add(event?.[key], 1, label, true);
  }
  for (const trace of Array.isArray(event?.traces) ? event.traces : []) {
    add(trace?.evidence, 1, "原话", true);
    add(trace?.text, 2, "线索");
  }
  add(event?.summary, 3, "摘要");
  for (const argument of Array.isArray(event?.arguments) ? event.arguments : []) {
    add(argument?.entity?.name, 4, "实体");
  }
  return candidates;
}

function longestExactEvidenceOverlap(candidateText, diaryText) {
  const candidate = [...normalizedEvidenceText(candidateText)];
  const diary = [...normalizedDiaryWithMap(diaryText).text];
  if (candidate.length < 4 || diary.length < 4) return "";
  let previous = new Array(diary.length + 1).fill(0);
  let best = "";
  for (let row = 1; row <= candidate.length; row += 1) {
    const current = new Array(diary.length + 1).fill(0);
    for (let column = 1; column <= diary.length; column += 1) {
      if (candidate[row - 1] !== diary[column - 1]) continue;
      current[column] = previous[column - 1] + 1;
      const length = current[column];
      if (length > best.length) {
        best = candidate.slice(row - length, row).join("");
      }
    }
    previous = current;
  }
  const meaningful = meaningfulEvidencePhrase(best);
  const compactLength = meaningful.replace(/[\s\p{P}\p{S}]/gu, "").length;
  const minimumLength = /[\u3400-\u9fff]/u.test(meaningful) ? 4 : 6;
  return compactLength >= minimumLength ? meaningful : "";
}

function isHardEvidenceBoundary(value) {
  return /[。！？!?；;\n]/u.test(value);
}

function isSoftEvidenceBoundary(value) {
  return /[，,、]/u.test(value);
}

function trimEvidenceRange(text, start, end) {
  let nextStart = Math.max(0, start);
  let nextEnd = Math.min(text.length, end);
  while (nextStart < nextEnd && /\s/u.test(text[nextStart])) nextStart += 1;
  while (nextEnd > nextStart && /\s/u.test(text[nextEnd - 1])) nextEnd -= 1;
  return { start: nextStart, end: nextEnd };
}

function expandEvidenceRange(text, start, end, shouldExpand) {
  const exact = trimEvidenceRange(text, start, end);
  if (!shouldExpand || exact.start >= exact.end) return exact;

  let sentenceStart = exact.start;
  while (sentenceStart > 0 && !isHardEvidenceBoundary(text[sentenceStart - 1])) sentenceStart -= 1;
  let sentenceEnd = exact.end;
  while (sentenceEnd < text.length && !isHardEvidenceBoundary(text[sentenceEnd])) sentenceEnd += 1;
  if (sentenceEnd < text.length) sentenceEnd += 1;
  let expanded = trimEvidenceRange(text, sentenceStart, sentenceEnd);

  const compactLength = expanded.end - expanded.start - (text.slice(expanded.start, expanded.end).match(/\s/g) ?? []).length;
  if (compactLength > 240) {
    let clauseStart = exact.start;
    while (clauseStart > 0 && !isHardEvidenceBoundary(text[clauseStart - 1]) && !isSoftEvidenceBoundary(text[clauseStart - 1])) clauseStart -= 1;
    let clauseEnd = exact.end;
    while (clauseEnd < text.length && !isHardEvidenceBoundary(text[clauseEnd]) && !isSoftEvidenceBoundary(text[clauseEnd])) clauseEnd += 1;
    if (clauseEnd < text.length && isSoftEvidenceBoundary(text[clauseEnd])) clauseEnd += 1;
    expanded = trimEvidenceRange(text, clauseStart, clauseEnd);
  }
  return expanded;
}

/**
 * Build runtime-only ranges that connect the generated prose with extracted
 * events. The result is deliberately pure text metadata; it is never written
 * back to the journal Markdown.
 */
export function buildDiaryEvidence(diary, events) {
  const text = String(diary ?? "");
  const list = Array.isArray(events) ? events : [];
  const normalizedDiary = normalizedDiaryWithMap(text);
  const candidates = [];
  list.forEach((event, eventIndex) => {
    for (const candidate of diaryEvidenceCandidates(event)) {
      candidates.push({ ...candidate, eventIndex });
    }
  });
  for (const candidate of [...candidates]) {
    if (candidate.source === "实体") continue;
    const overlap = longestExactEvidenceOverlap(candidate.text, text);
    if (overlap.length > 0 && overlap !== candidate.text) {
      candidates.push({
        ...candidate,
        text: overlap,
        priority: candidate.priority + 1,
        source: "原文片段"
      });
    }
  }
  const candidateOwners = new Map();
  for (const candidate of candidates) {
    const key = candidate.text;
    if (!candidateOwners.has(key)) candidateOwners.set(key, new Set());
    candidateOwners.get(key).add(candidate.eventIndex);
  }
  const ranges = [];
  for (const candidate of candidates) {
    const owners = candidateOwners.get(candidate.text);
    if (owners?.size !== 1 || normalizedDiary.text.length === 0) continue;
    let cursor = 0;
    while (cursor < normalizedDiary.text.length) {
      const matchIndex = normalizedDiary.text.indexOf(candidate.text, cursor);
      if (matchIndex === -1) break;
      const first = normalizedDiary.map[matchIndex];
      const last = normalizedDiary.map[matchIndex + candidate.text.length - 1];
      if (first !== void 0 && last !== void 0 && last.end > first.start) {
        const exactStart = first.start;
        const exactEnd = last.end;
        const expanded = expandEvidenceRange(text, exactStart, exactEnd, candidate.expand);
        ranges.push({
          eventIndex: candidate.eventIndex,
          start: expanded.start,
          end: expanded.end,
          matchStart: exactStart,
          matchEnd: exactEnd,
          text: text.slice(expanded.start, expanded.end),
          phrase: candidate.text,
          priority: candidate.priority,
          source: candidate.source,
          expanded: expanded.start !== exactStart || expanded.end !== exactEnd
        });
      }
      cursor = matchIndex + Math.max(candidate.text.length, 1);
    }
  }
  ranges.sort((left, right) => left.start - right.start || (right.end - right.start) - (left.end - left.start) || left.priority - right.priority || left.eventIndex - right.eventIndex);
  const accepted = [];
  for (const range of ranges) {
    const conflictIndex = accepted.findIndex((item) => range.eventIndex !== item.eventIndex && range.start < item.end && range.end > item.start);
    if (conflictIndex === -1) {
      accepted.push(range);
      continue;
    }
    const conflict = accepted[conflictIndex];
    const exactRanges = [
      { ...conflict, start: conflict.matchStart, end: conflict.matchEnd, text: text.slice(conflict.matchStart, conflict.matchEnd), expanded: false },
      { ...range, start: range.matchStart, end: range.matchEnd, text: text.slice(range.matchStart, range.matchEnd), expanded: false }
    ].sort((left, right) => left.start - right.start || left.end - right.end);
    if (exactRanges[0].end <= exactRanges[1].start) {
      accepted.splice(conflictIndex, 1, exactRanges[0], exactRanges[1]);
      continue;
    }
    const currentWins = range.priority < conflict.priority || (range.priority === conflict.priority && range.eventIndex < conflict.eventIndex);
    if (currentWins) accepted.splice(conflictIndex, 1, range);
  }
  accepted.sort((left, right) => left.start - right.start || left.end - right.end);
  const matched = new Set(accepted.map((range) => range.eventIndex));
  return {
    text,
    ranges: accepted,
    unmatched: list.map((_, index) => index).filter((index) => !matched.has(index))
  };
}

export function renderJournalSurface(container, model, options: any = {}) {
  const surface = container.createDiv({
    cls: `mind-trace-journal-surface ${options.editable ? "is-editable" : "is-readonly"}`
  });
  const folio = !options.printable && (options.reading || options.proofToggle);
  const bindings = {
    diary: null,
    refreshProof: null as ((show?: boolean) => void) | null,
    facets: [],
    insights: [],
    action: [],
    selfQuestion: [],
    ratings: {},
    themes: null,
    events: Array.isArray(model.events) ? model.events : []
  };
  const events = Array.isArray(model.events) ? model.events : [];
  const diaryText = options.resumeProof ? model.diary : normalizeDiaryText(model.diary);
  const diaryEvidence = buildDiaryEvidence(diaryText, events);

  if (options.hideSessionMeta !== true) {
    const sessionHeading = surface.createDiv({ cls: `mind-trace-journal-surface-heading${options.compactHeading ? " is-compact" : ""}` });
    const sessionCopy = sessionHeading.createDiv();
    createIconLabel(sessionCopy, "notebook-pen", model.status === "saved" ? "今日记录 · 已保存" : "今日记录 · 校正前", "mind-trace-section-kicker mind-trace-icon-label");
    sessionCopy.createDiv({
      cls: "mind-trace-saved-session-title",
      text: "今日记录",
      attr: { role: "heading", "aria-level": "2" }
    });
    const sessionMeta = sessionHeading.createDiv({ cls: "mind-trace-journal-surface-meta" });
    if (typeof model.time === "string" && model.time.length > 0) {
      sessionMeta.createEl("time", { text: model.time });
    }
    if (typeof options.onRegenerateSession === "function") {
      const regenerate = sessionMeta.createEl("button", {
        cls: "mind-trace-session-regenerate",
        attr: { type: "button" }
      });
      createIconLabel(regenerate, "refresh-cw", options.regenerationBusy ? "正在整理…" : model.regenerateLabel ?? "重新整理这次记录", "mind-trace-icon-label");
      regenerate.disabled = options.regenerationBusy === true || options.regenerationDisabled === true;
      regenerate.addEventListener("click", options.onRegenerateSession);
    }
  }

  const ratingSection = surface.createEl("section", { cls: "mind-trace-rating-comparison" });
  renderRatings(ratingSection, model, options, bindings);

  const reviewMap = surface.createDiv({
    cls: "mind-trace-review-map",
    attr: { role: "list", "aria-label": "日记内容概览" }
  });
  const facets = Array.isArray(model.facets) ? model.facets : [];
  const insights = Array.isArray(model.insights) ? model.insights : [];
  const mapItems = [
    ["今日事件", model.eventState === "ready" || model.eventState === void 0 ? `${events.length} 件` : "待整理"],
    ["今日切片", `${facets.length} 个`],
    ["今日回声", insights.length > 0 ? `${insights.length} 条` : "暂无"],
    ["明日行动", `${followupItems(model.microAction).length} 项`]
  ];
  for (const [label, value] of mapItems) {
    if (!options.editable && ((label === "今日回声" && insights.length === 0) || (label === "今日切片" && facets.length === 0))) continue;
    const item = reviewMap.createDiv({ cls: "mind-trace-review-map-item", attr: { role: "listitem" } });
    const icons = { 今日事件: "route", 今日切片: "layers", 今日回声: "message-circle", 明日行动: "arrow-up-right" };
    createIconLabel(item, icons[label] ?? "circle-dot", label);
    const count = item.createEl("strong", { text: value });
    if (label === "今日切片") count.dataset.facetCount = "true";
    if (label === "明日行动") {
      item.dataset.followupCount = "actions";
      item.hidden = followupItems(model.microAction).length === 0;
    }
  }

  const diaryEventGrid = surface.createDiv({ cls: "mind-trace-diary-event-grid" });
  const diarySection = diaryEventGrid.createEl("section", {
    cls: "mind-trace-editor-card mind-trace-diary-card"
  });
  const diaryHeading = diarySection.createDiv({ cls: "mind-trace-card-heading mind-trace-diary-heading" });
  const diaryTitle = diaryHeading.createDiv();
  createIconLabel(diaryTitle, "highlighter", model.status === "saved" ? "今日 · 已保存" : "今日 · 未保存", "mind-trace-diary-kicker mind-trace-icon-label");
  diaryTitle.createDiv({
    cls: "mind-trace-card-title mind-trace-diary-title",
    text: "今天的正文",
    attr: { role: "heading", "aria-level": "2" }
  });
  const diaryMeta = diaryHeading.createDiv({ cls: "mind-trace-diary-meta" });
  diaryMeta.createSpan({ text: options.editable ? "日记校样" : "心迹日记" });
  diaryMeta.createSpan({ text: options.editable ? "可直接修改" : "只读" });
  const diaryWriting = diarySection.createDiv({ cls: "mind-trace-diary-writing" });
  if (options.editable) {
    const editorShell = diaryWriting.createDiv({ cls: "mind-trace-diary-editor-shell" });
    const mirror = editorShell.createDiv({ cls: "mind-trace-diary-mirror", attr: { "aria-hidden": "true" } });
    renderAnnotatedDiary(mirror, diaryEvidence, events, surface);
    bindings.diary = editorShell.createEl("textarea", {
      cls: "mind-trace-editor-area mind-trace-diary-editor",
      text: diaryText,
      attr: { rows: "3", "aria-label": "日记正文" }
    });
    bindings.diary.value = diaryText;
    const updateMirror = () => {
      const nextEvidence = buildDiaryEvidence(bindings.diary.value, events);
      mirror.empty();
      renderAnnotatedDiary(mirror, nextEvidence, events, surface);
      renderEvidenceLegend(nextEvidence);
      syncDiaryEditorScroll(bindings.diary, mirror);
    };
    bindings.diary.addEventListener("input", updateMirror);
    surface.addEventListener("mt-events-updated", updateMirror);
    bindings.diary.addEventListener("scroll", () => syncDiaryEditorScroll(bindings.diary, mirror));
    if (options.proofToggle) {
      diaryHeading.remove();
      bindings.refreshProof = mountProofCopy(surface, editorShell, options.proofToggle, bindings, model.transcriptAnswers);
    }
  } else {
    const reader = diaryWriting.createDiv({ cls: "mind-trace-saved-copy mind-trace-saved-diary" });
    renderAnnotatedDiary(reader, diaryEvidence, events, surface, options.reading);
  }
  const evidenceLegendHost = diarySection.createDiv({ cls: "mind-trace-diary-evidence-host" });
  const renderEvidenceLegend = (evidence) => {
    if (folio) return;
    evidenceLegendHost.empty();
    renderDiaryEvidenceLegend(evidenceLegendHost, evidence, events, surface);
  };
  if (folio) evidenceLegendHost.remove();
  else renderEvidenceLegend(diaryEvidence);

  let eventsHost: HTMLElement, facetsSection: HTMLElement;
  if (!folio) {
    eventsHost = diaryEventGrid.createDiv({ cls: "mind-trace-journal-events-slot" });
    if (typeof options.renderEvents === "function") {
      options.renderEvents(eventsHost, model);
    } else {
      renderJournalEvents(eventsHost, model, options);
    }

    facetsSection = surface.createEl("section", { cls: "mind-trace-facets-section" });
    facetsSection.hidden = facets.length === 0;
    const facetsHeading = facetsSection.createDiv({ cls: "mind-trace-card-heading" });
    const facetsTitle = facetsHeading.createDiv({ cls: "mind-trace-card-title", attr: { role: "heading", "aria-level": "2" } });
    createIconLabel(facetsTitle, "layers", "今天由这些组成");
    facetsHeading.createSpan({ text: options.editable ? "智能切片 · 可编辑" : "智能切片" });
    const facetsGrid = facetsSection.createDiv({ cls: "mind-trace-facets-grid" });
    facets.forEach((facet, index) => {
      const card = facetsGrid.createDiv({ cls: "mind-trace-facet-card" });
      const facetHeader = card.createDiv({ cls: "mind-trace-facet-header" });
      facetHeader.createSpan({ cls: "mind-trace-facet-kind", text: "今日切片" });
      if (options.editable) {
        const category = card.createEl("input", {
          cls: "mind-trace-facet-category",
          attr: { type: "text", value: String(facet.category ?? ""), maxlength: "12", "aria-label": `智能切片 ${index + 1} 类别` }
        });
        card.createDiv({ cls: "mind-trace-facet-divider", attr: { "aria-hidden": "true" } });
        const summary = card.createEl("textarea", {
          cls: "mind-trace-facet-summary",
          text: String(facet.summary ?? ""),
          attr: { rows: "2", "aria-label": `智能切片 ${facet.category ?? ""} 总结` }
        });
        options.autoGrow?.(summary);
        const binding = { category, summary };
        bindings.facets.push(binding);
        const remove = facetHeader.createEl("button", {
          cls: "mind-trace-facet-edit-hint", text: "移除",
          attr: { type: "button", "aria-label": `移除切片 ${facet.category}` }
        });
        remove.addEventListener("click", () => {
          const position = bindings.facets.indexOf(binding);
          if (position < 0) return;
          bindings.facets.splice(position, 1);
          card.remove();
          const remaining = bindings.facets.length;
          reviewMap.querySelector("[data-facet-count]").textContent = `${remaining} 个`;
          facetsSection.hidden = remaining === 0;
          const group = facetsSection.closest<HTMLDetailsElement>("details.mind-trace-daily-notes");
          if (group) {
            group.hidden = remaining === 0;
            group.querySelector("summary").setText(`生活切片 · ${remaining} 个`);
          }
          (bindings.facets[Math.min(position, remaining - 1)]?.category ?? bindings.diary).focus();
        });
      } else {
        card.createDiv({ cls: "mind-trace-facet-category", text: String(facet.category ?? "") });
        card.createDiv({ cls: "mind-trace-facet-divider", attr: { "aria-hidden": "true" } });
        card.createDiv({ cls: "mind-trace-saved-copy mind-trace-facet-summary", text: String(facet.summary ?? "") });
      }
    });
  }

  const reflectionGrid = surface.createDiv({ cls: "mind-trace-reflection-grid" });
  if (options.editable || insights.length > 0) {
    const insightsSection = reflectionGrid.createEl("section", {
      cls: "mind-trace-editor-card mind-trace-insights-card"
    });
    const insightsHeading = insightsSection.createDiv({ cls: "mind-trace-card-heading" });
    const insightsTitle = insightsHeading.createDiv({ cls: "mind-trace-card-title", attr: { role: "heading", "aria-level": "2" } });
    if (options.reading || options.proofToggle) {
      insightsSection.addClass("mt-echo-letter");
      insightsTitle.setText("今日回声");
      renderPaperPlane(insightsHeading);
    } else {
      createIconLabel(insightsTitle, "message-circle", "今日回声");
    }
    insightsHeading.createSpan({ text: options.editable ? "值得时才写，没有也可以留空" : "只依据本次问答，不代表长期模式" });
    (insights.length > 0 ? insights : [""]).forEach((insight, index) => {
      const row = insightsSection.createDiv({ cls: "mind-trace-insight-row" });
      row.createSpan({ cls: "mind-trace-insight-mark", text: `回声 ${index + 1}`, attr: { "aria-hidden": "true" } });
      if (options.editable) {
        const input = row.createEl("textarea", {
          cls: "mind-trace-editor-area mind-trace-insight-editor",
          text: String(insight ?? ""),
          attr: { rows: "2", "aria-label": "今日回声", placeholder: "今天值得回听的一句话（可留空）" }
        });
        if (!options.proofToggle || !CSS.supports("field-sizing", "content")) options.autoGrow?.(input);
        bindings.insights.push(input);
      } else {
        row.createDiv({ cls: "mind-trace-saved-copy mind-trace-insight-editor", text: String(insight ?? "") });
      }
    });
  }

  const nextColumn = reflectionGrid.createDiv({ cls: "mind-trace-next-column" });
  const renderFollowups = (field, title, icon, maximum, inputs, cardClass) => {
    const values = options.resumeProof ? model[field] : followupItems(model[field]);
    if (!options.editable && values.length === 0) return;
    const section = nextColumn.createEl("section", { cls: `mind-trace-editor-card ${cardClass}` });
    const heading = section.createDiv({ cls: "mind-trace-card-heading" });
    const headingTitle = heading.createDiv({ cls: "mind-trace-card-title", attr: { role: "heading", "aria-level": "2" } });
    createIconLabel(headingTitle, icon, title);
    heading.createSpan({ text: options.editable ? `最多 ${maximum} 项` : field === "microAction" ? "不必一次完成" : "不急着回答" });
    const list = section.createDiv({ cls: "mind-trace-followup-list", attr: { role: "list" } });
    let add;
    const update = () => {
      if (add) add.disabled = inputs.length >= maximum;
      if (field === "microAction") {
        const count = options.editable ? inputs.filter(input => input.value.trim()).length : values.length;
        const item = reviewMap.querySelector('[data-followup-count="actions"]');
        item.hidden = count === 0;
        item.querySelector("strong").textContent = `${count} 项`;
      }
    };
    const append = value => {
      const row = list.createDiv({ cls: "mind-trace-followup-item", attr: { role: "listitem" } });
      if (!options.editable) {
        row.createDiv({ cls: "mind-trace-saved-copy", text: value });
        return;
      }
      const input = row.createEl("textarea", { cls: "mind-trace-editor-area mind-trace-compact-editor", text: value,
        attr: { rows: "2", "aria-label": title, placeholder: field === "microAction" ? "一个具体、轻量的行动" : "一个想继续想想的问题" } });
      inputs.push(input);
      input.addEventListener("input", update);
      if (!CSS.supports("field-sizing", "content")) options.autoGrow?.(input);
      const remove = row.createEl("button", { attr: { type: "button", "aria-label": `删除${title}中的这一项` } });
      obsidian.setIcon(remove, "x");
      remove.addEventListener("click", () => {
        inputs.splice(inputs.indexOf(input), 1);
        row.remove();
        update();
        add.focus();
      });
      update();
    };
    values.forEach(append);
    if (options.editable) {
      add = section.createEl("button", { cls: "mind-trace-followup-add", attr: { type: "button" } });
      createIconLabel(add, "plus", field === "microAction" ? "添加行动" : "添加问题");
      add.addEventListener("click", () => {
        if (inputs.length >= maximum) return;
        append("");
        inputs[inputs.length - 1].focus();
      });
      update();
    }
  };
  renderFollowups("microAction", "明天的一小步", "arrow-up-right", 3, bindings.action, "mind-trace-action-card");
  renderFollowups("selfQuestion", "留给明天的问题", "help-circle", 2, bindings.selfQuestion, "mind-trace-question-card");
  nextColumn.hidden = nextColumn.childElementCount === 0;
  reflectionGrid.hidden = !options.editable && insights.length === 0 && nextColumn.hidden;

  const themesSection = surface.createEl("section", { cls: "mind-trace-themes-section" });
  const themesHeading = themesSection.createDiv({ cls: "mind-trace-card-heading" });
  const themesTitle = themesHeading.createDiv({ cls: "mind-trace-card-title", attr: { role: "heading", "aria-level": "2" } });
  createIconLabel(themesTitle, "tags", "今天关于");
  themesHeading.createSpan({ text: options.editable ? "最多 5 个主题" : "主题" });
  const themesHost = themesSection.createDiv({ cls: "mind-trace-theme-editor" });
  if (options.editable && typeof options.renderThemeEditor === "function") {
    bindings.themes = options.renderThemeEditor(themesHost, Array.isArray(model.themes) ? model.themes : []);
  } else {
    for (const theme of Array.isArray(model.themes) ? model.themes : []) {
      themesHost.createSpan({ cls: "mind-trace-theme-pill", text: String(theme) });
    }
    if (!Array.isArray(model.themes) || model.themes.length === 0) {
      themesHost.createEl("p", { cls: "mind-trace-reflection-quiet", text: "今天没有标记主题。" });
    }
  }
  const fold = (name, parts, before = null) => {
    const group = surface.createEl("details", { cls: "mind-trace-daily-notes" });
    group.createEl("summary", { text: name });
    for (const part of parts) group.appendChild(part);
    if (options.printable) group.open = true;
    if (before) surface.insertBefore(group, before);
    return group;
  };
  if (!options.editable) {
    // Move the actual controls, so event selection and feedback keep their bindings.
    reviewMap.remove();
    diaryMeta.remove();
    diaryHeading.remove();
    if (!folio) {
      const details = fold(`当天的事件 · ${events.length} 件`, [evidenceLegendHost, eventsHost]);
      if (model.eventState === "invalid" || options.showEvents) details.open = true;
      if (facets.length) fold(`生活切片 · ${facets.length} 个`, [facetsSection]);
    }
    const state = fold(ratingSection.hidden ? "当天的主题" : "当天的状态和主题", [ratingSection, themesSection]);
    if (ratingSection.hidden) {
      state.addClass("mt-only-themes");
      if (!model.themes?.length) state.remove();
    }
    if (options.stateRankText) state.createEl("p", { cls: "mind-trace-saved-meta-line", text: options.stateRankText });
    if (nextColumn.querySelector(".mind-trace-question-card")) {
      fold("留给自己的问题", [nextColumn.querySelector(".mind-trace-question-card")]);
      nextColumn.hidden = nextColumn.childElementCount === 0;
      reflectionGrid.hidden = insights.length === 0 && nextColumn.hidden;
    }
  } else {
    surface.insertBefore(diaryEventGrid, ratingSection);
    surface.insertBefore(reviewMap, ratingSection);
    const fitOnOpen = (group) => group.addEventListener("toggle", () => {
      if (group.open) group.querySelectorAll("textarea").forEach(input => {
        if (options.proofToggle && input.matches(".mind-trace-insight-editor,.mind-trace-compact-editor") && CSS.supports("field-sizing", "content")) return;
        options.autoGrow?.(input);
      });
    });
    if (!folio && facets.length) fitOnOpen(fold(`生活切片 · ${facets.length} 个`, [facetsSection], themesSection));
    if (insights.length) {
      fitOnOpen(fold(bindings.action.length || bindings.selfQuestion.length ? "行动与问题" : "补充行动或问题", [nextColumn], themesSection));
    }
    if (!insights.length && !bindings.action.length && !bindings.selfQuestion.length) {
      const group = fold("补充回声、行动或问题", [reflectionGrid], themesSection);
      fitOnOpen(group);
    }
  }
  if (folio) {
    const fallback = options.eventEditing || model.eventState === "invalid" || model.eventState === "missing";
    if (model.original && !events.length && !facets.length && !fallback && !options.eventSaveError) return bindings;
    const notes = mountJournalNotes(surface, {
      facets, events, fields: options.editable ? bindings.facets : undefined,
      editSaved: options.onEditEvents, editDraft: options.editDraftEvents, resumeDraft: options.resumeEventEdit,
      onEventProgress: options.onEventProgress,
      renderFallback: fallback ? host => options.renderEvents(host, model) : undefined,
      error: options.eventSaveError,
      preview: () => bindings.refreshProof?.(true),
      refreshDraft: () => {
        surface.dispatchEvent(new surface.ownerDocument.defaultView.Event("mt-events-updated"));
        bindings.refreshProof?.(true);
      }
    });
    // The echo may itself live inside an optional proof-only disclosure.
    (reflectionGrid.closest("details") ?? reflectionGrid).after(notes);
  }
  return bindings;
}

function renderRatings(section, model, options: any, bindings) {
  const ratings = model.ratings ?? {};
  const marked = Object.keys(RATING_LABELS).filter(key => Number.isFinite(ratings[key]?.selfScore ?? ratings[key]));
  if (!marked.length) { section.hidden = true; return; }
  if (options.editable && options.renderProofRatings) {
    section.classList.replace("mind-trace-rating-comparison", "mt-proof-scales");
    bindings.ratings = options.renderProofRatings(section, marked);
    return;
  }
  const hasAssessment = Object.keys(RATING_LABELS).some((key) => Number.isFinite(readAiScore(ratings[key], model.aiAssessment?.[key])));
  const heading = section.createDiv({ cls: "mind-trace-rating-comparison-heading" });
  const copy = heading.createDiv();
  createIconLabel(copy, "activity", hasAssessment ? "状态对照 · AI 盲评" : "状态回看", "mind-trace-section-kicker mind-trace-icon-label");
  copy.createDiv({ cls: "mind-trace-rating-comparison-title", text: hasAssessment ? "同一天，两种读法" : "这是我此刻的感受", attr: { role: "heading", "aria-level": "2" } });
  copy.createEl("p", { text: hasAssessment ? "你的分数来自内在感受；AI 没有看到它，只根据回答中的语言留下另一种观察。差异不是对错。" : options.editable ? "这里保留了你写日记时的标记。" : "你在这一天标记的感受。" });
  heading.createSpan({ cls: "mind-trace-rating-comparison-badge", text: hasAssessment ? "独立观察" : "本人标记" });
  const grid = section.createDiv({ cls: "mind-trace-rating-comparison-grid" });
  for (const key of marked) {
    const rating = ratings[key] ?? {};
    const selfScore = rating.selfScore ?? rating;
    const aiScore = readAiScore(rating, model.aiAssessment?.[key]);
    const detail = model.aiAssessment?.[key] ?? rating;
    const card = grid.createEl("section", { cls: `mind-trace-rating-comparison-card mind-trace-rating-comparison-${key}` });
    const cardHeading = card.createDiv({ cls: "mind-trace-rating-card-heading" });
    createIconLabel(cardHeading, RATING_ICONS[key] ?? "activity", RATING_LABELS[key], "mind-trace-rating-card-title mind-trace-icon-label");
    cardHeading.createSpan({ cls: "mind-trace-rating-difference", text: aiScore === null ? ratingWord(key, selfScore) : aiScore === selfScore ? "两种读法一致" : `AI ${aiScore > selfScore ? "高" : "低"} ${Math.abs(aiScore - selfScore)} 分` });
    const self = card.createDiv({ cls: "mind-trace-rating-self" });
    const selfHeading = self.createDiv({ cls: "mind-trace-rating-ai-heading" });
    selfHeading.createSpan({ text: "我的感受" });
    selfHeading.createEl("output", { text: `${selfScore}/5 · ${ratingWord(key, selfScore)}` });
    renderScale(self, selfScore, "mind-trace-rating-ai-scale mind-trace-saved-self-scale");
    if (aiScore !== null) {
      const ai = card.createDiv({ cls: "mind-trace-rating-ai" });
      const aiHeading = ai.createDiv({ cls: "mind-trace-rating-ai-heading" });
      aiHeading.createSpan({ text: "AI 观察" });
      aiHeading.createEl("output", { text: `${aiScore}/5 · ${ratingWord(key, aiScore)}` });
      renderScale(ai, aiScore, "mind-trace-rating-ai-scale");
      ai.createEl("p", { text: String(detail?.reason ?? "") });
    }
  }
}

function dispatchEventSelection(surface, index, focus = false) {
  if (!(surface instanceof HTMLElement)) return;
  const CustomEventConstructor = surface.ownerDocument.defaultView?.CustomEvent ?? CustomEvent;
  surface.dispatchEvent(new CustomEventConstructor("mind-trace-select-event", {
    bubbles: true,
    detail: { index, focus }
  }));
}

function renderEventDetails(container, event, index, surface, titleRow = null) {
  const tone = evidenceTone(index);
  const card = container.createEl("article", {
    cls: `mind-trace-event-selected-detail is-evidence-tone-${tone}`,
    attr: { "data-event-index": String(index), tabindex: "-1", "aria-label": `事件 ${String(index + 1).padStart(2, "0")} 详情` }
  });
  if (titleRow instanceof HTMLElement) card.appendChild(titleRow);
  const status = EVENT_STATUS_LABELS[event.status] ?? "未标记";
  const statusRow = card.createDiv({ cls: "mind-trace-event-selected-status-row" });
  statusRow.createSpan({ cls: "mind-trace-event-selected-status-tag", text: status, attr: { role: "status" } });
  const summary = String(event.summary ?? "").trim();
  if (summary.length > 0) card.createEl("p", { cls: "mind-trace-event-selected-summary", text: summary });

  const traces = Array.isArray(event.traces) ? event.traces : [];
  if (traces.length > 0) {
    const traceList = card.createDiv({ cls: "mind-trace-event-traces", attr: { "aria-label": "体验与方向线索" } });
    for (const trace of traces) {
      const traceItem = traceList.createDiv({ cls: `mind-trace-event-trace is-${trace.layer ?? "self_report"} is-${trace.certainty ?? "stated"}` });
      const traceHeading = traceItem.createDiv({ cls: "mind-trace-event-trace-heading" });
      traceHeading.createSpan({ text: EVENT_TRACE_KIND_LABELS[trace.kind] ?? "线索" });
      traceHeading.createSpan({ text: EVENT_TRACE_LAYER_LABELS[trace.layer] ?? "用户陈述" });
      traceHeading.createSpan({ text: EVENT_TRACE_CERTAINTY_LABELS[trace.certainty] ?? "明确表达" });
      if (String(trace.text ?? "").trim().length > 0) traceItem.createEl("p", { text: String(trace.text) });
      if (String(trace.evidence ?? "").trim().length > 0) {
        const evidence = traceItem.createEl("small");
        evidence.createSpan({ cls: "mind-trace-event-trace-evidence-label", text: "原话：" });
        evidence.createSpan({ cls: "mind-trace-event-trace-evidence-copy", text: String(trace.evidence) });
      }
    }
  }

  const argumentsList = Array.isArray(event.arguments) ? event.arguments : [];
  if (argumentsList.length > 0) {
    const elements = card.createDiv({ cls: "mind-trace-event-ledger-elements", attr: { "aria-label": "事件论元" } });
    for (const argument of argumentsList) {
      const entity = argument?.entity;
      const name = String(entity?.name ?? "").trim();
      if (name.length === 0) continue;
      const pill = elements.createSpan({ cls: `mind-trace-event-element is-${entity?.kind ?? "topic"}` });
      pill.createSpan({ text: String(argument?.label ?? "相关") });
      pill.createEl("strong", { text: name });
    }
  }

  const relations = Array.isArray(event.relations) ? event.relations : [];
  if (relations.length > 0) {
    const relationList = card.createDiv({ cls: "mind-trace-event-ledger-relations", attr: { "aria-label": "明确关系" } });
    for (const relation of relations) {
      const subject = String(relation?.subject?.name ?? "").trim();
      const object = String(relation?.object?.name ?? "").trim();
      const label = String(relation?.label ?? "相关").trim();
      if (subject.length > 0 && object.length > 0) relationList.createSpan({ text: `${subject} —${label}→ ${object}` });
    }
  }
  wireEvidenceTarget(card, surface, index);
  return card;
}

export function renderJournalEvents(container, model, options: any = {}) {
  const events = Array.isArray(model.events) ? model.events : [];
  const section = container.createEl("section", { cls: "mind-trace-event-section mind-trace-saved-event-section" });
  const surface = container.closest(".mind-trace-journal-surface");
  const heading = section.createDiv({ cls: "mind-trace-card-heading" });
  const copy = heading.createDiv();
  const title = copy.createDiv({ cls: "mind-trace-card-title", attr: { role: "heading", "aria-level": "2" } });
  createIconLabel(title, "route", "今天发生了什么");
  copy.createEl("p", { text: "查看发生了什么、当时的体验与仍在继续的方向；系统推测不会写入这里。" });
  const headingActions = heading.createDiv({ cls: "mind-trace-event-heading-actions" });
  headingActions.createSpan({ text: model.eventState === "ready" || model.eventState === void 0 ? `${events.length} 件事件` : "事件" });
  if (typeof options.onEditEvents === "function") {
    const edit = headingActions.createEl("button", { attr: { type: "button", "aria-label": "编辑今天的事件" } });
    createIconLabel(edit, "square-pen", events.length > 0 ? "整理事件" : "补充事件", "mind-trace-icon-label");
    edit.addEventListener("click", () => options.onEditEvents(null));
  }
  if (typeof options.error === "string" && options.error.length > 0) {
    section.createDiv({ cls: "mind-trace-event-inline-state is-error", text: options.error, attr: { role: "alert" } });
  }
  if (model.eventState === "missing") {
    const state = section.createDiv({ cls: "mind-trace-event-inline-state" });
    state.createDiv({ cls: "mind-trace-event-empty-title", text: "这篇旧记录还没有结构化事件" });
    state.createEl("p", { text: "可以在对应周记中按周提取，确认后再写回日记。" });
    return section;
  }
  if (model.eventState === "invalid") {
    const state = section.createDiv({ cls: "mind-trace-event-inline-state is-error", attr: { role: "alert" } });
    state.createDiv({ cls: "mind-trace-event-empty-title", text: "事件结构需要重新生成" });
    state.createEl("p", { text: model.eventError ?? "原始 Markdown 未被修改。重新生成后会使用当前事件结构替换这一节。" });
    if (typeof options.onRegenerateEvents === "function") {
      const regenerate = state.createEl("button", { cls: "mod-cta", text: options.busy ? "正在重新生成…" : "重新生成事件", attr: { type: "button" } });
      regenerate.disabled = options.busy === true;
      regenerate.addEventListener("click", options.onRegenerateEvents);
    }
    return section;
  }
  if (events.length === 0) {
    const state = section.createDiv({ cls: "mind-trace-event-inline-state" });
    state.createEl("p", { text: "这一天还没有单独记录的事件。" });
    return section;
  }

  const ledgerHost = section.createDiv({ cls: "mind-trace-event-ledger-host" });
  const list = ledgerHost.createDiv({ cls: "mind-trace-event-title-list", attr: { role: "listbox", "aria-label": "今天记录到的事情" } });
  const detailHost = list.createDiv({ cls: "mind-trace-event-selected-detail-host", attr: { role: "presentation" } });
  const rows = [];
  const entries = [];
  let selectedIndex = 0;
  const renderSelectedDetail = (index) => {
    selectedIndex = Math.max(0, Math.min(events.length - 1, index));
    rows.forEach((row, rowIndex) => {
      const entry = entries[rowIndex];
      if (entry instanceof HTMLElement && row.parentElement !== entry) entry.insertBefore(row, entry.firstChild);
    });
    rows.forEach((row, rowIndex) => {
      const selected = rowIndex === selectedIndex;
      row.toggleClass("is-selected", selected);
      row.setAttribute("aria-selected", String(selected));
      row.setAttribute("aria-expanded", String(selected));
      row.setAttribute("tabindex", selected ? "0" : "-1");
      entries[rowIndex]?.toggleClass("is-selected", selected);
    });
    const selectedEntry = entries[selectedIndex];
    if (selectedEntry instanceof HTMLElement) {
      selectedEntry.appendChild(detailHost);
    }
    detailHost.empty();
    const detail = renderEventDetails(detailHost, events[selectedIndex], selectedIndex, surface, rows[selectedIndex]);
    detail.addClass("is-selected");
  };
  if (surface instanceof HTMLElement) {
    surface.addEventListener("mind-trace-select-event", (event) => {
      const detail = (event as CustomEvent<{ index?: number; focus?: boolean }>).detail ?? {};
      if (!Number.isInteger(detail.index)) return;
      renderSelectedDetail(detail.index);
      if (detail.focus === true) rows[detail.index]?.focus({ preventScroll: true });
    });
  }
  events.forEach((event, index) => {
    const tone = evidenceTone(index);
    const entry = list.createDiv({ cls: `mind-trace-event-entry is-evidence-tone-${tone}` });
    entries.push(entry);
    const eventTitle = String(event.title ?? "未命名事件").trim() || "未命名事件";
    const titleLength = Array.from(eventTitle).length;
    const titleFitClass = titleLength > 30 ? "is-event-title-dense" : titleLength > 18 ? "is-event-title-compact" : "";
    const row = entry.createEl("button", {
      cls: `mind-trace-event-title-row is-evidence-tone-${tone}${titleFitClass.length > 0 ? ` ${titleFitClass}` : ""}`,
      attr: {
        type: "button",
        role: "option",
        "data-event-index": String(index),
        "data-event-id": typeof event.id === "string" ? event.id : "",
        "data-event-title": eventTitle,
        "data-event-summary": String(event.summary ?? ""),
        "data-event-type": EVENT_TYPE_LABELS[event.type] ?? String(event.type ?? ""),
        "aria-label": `事件 ${String(index + 1).padStart(2, "0")}：${eventTitle}，${EVENT_STATUS_LABELS[event.status] ?? ""}`,
        title: eventTitle,
        "aria-selected": String(index === selectedIndex),
        tabindex: index === selectedIndex ? "0" : "-1"
      }
    });
    rows.push(row);
    row.createSpan({ cls: "mind-trace-event-ledger-index", text: String(index + 1).padStart(2, "0") });
    createIconLabel(row, EVENT_TYPE_ICONS[event.type] ?? EVENT_TYPE_ICONS.other, eventTitle, "mind-trace-event-ledger-title mind-trace-icon-label");
    row.createSpan({ cls: "mind-trace-event-status", text: EVENT_STATUS_LABELS[event.status] ?? "" });
    row.addEventListener("keydown", (keyboardEvent) => {
      let nextIndex = null;
      if (keyboardEvent.key === "ArrowDown" || keyboardEvent.key === "ArrowRight") nextIndex = (index + 1) % events.length;
      if (keyboardEvent.key === "ArrowUp" || keyboardEvent.key === "ArrowLeft") nextIndex = (index - 1 + events.length) % events.length;
      if (keyboardEvent.key === "Home") nextIndex = 0;
      if (keyboardEvent.key === "End") nextIndex = events.length - 1;
      if (nextIndex === null) return;
      keyboardEvent.preventDefault();
      dispatchEventSelection(surface, nextIndex, true);
    });
    wireEvidenceTarget(row, surface, index, true);
  });
  renderSelectedDetail(0);
  return section;
}

function renderPaperPlane(header: HTMLElement) {
  const drawing = header.createSvg("svg", { cls: "mt-echo-plane", attr: {
    "aria-hidden": "true", viewBox: "0 0 156 44", fill: "none", stroke: "currentColor",
    "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-width": "1.5"
  } });
  drawing.createSvg("path", { attr: { d: "M2 29C31 46 71 38 72 18C73 3 51 10 59 24C68 40 94 38 112 23", "stroke-dasharray": "3 5", opacity: ".6" } });
  drawing.createSvg("path", { attr: { d: "M112 14L153 3L137 34L127 23L122 29L121 20Z", fill: "currentColor", "fill-opacity": ".09" } });
  drawing.createSvg("path", { attr: { d: "M121 20L153 3L127 23M122 29L127 23L153 3", fill: "currentColor", "fill-opacity": ".22" } });
}

/** Keep the textarea as the save source, including text suppressed only for
 * reading. Switching views must never turn visual paragraph breaks into edits. */
function mountProofCopy(surface: HTMLElement, shell: HTMLElement, toggle: HTMLButtonElement, bindings, transcriptAnswers) {
  const input: HTMLTextAreaElement = bindings.diary;
  const doc = shell.ownerDocument;
  let copy: HTMLElement | null = null;
  const changed = () => surface.dispatchEvent(new doc.defaultView.Event("mt-proof-changed"));
  const edit = (offset = input.selectionStart) => {
    if (input.disabled) return;
    copy?.remove();
    copy = null;
    shell.hidden = false;
    toggle.setText("完成修改");
    changed();
    input.focus({ preventScroll: true });
    input.setSelectionRange(offset, offset);
  };
  const preview = () => {
    if (!input.value.trim()) {
      input.focus();
      return;
    }
    const ratings = Object.fromEntries(Object.entries<{ getValue(): number }>(bindings.ratings)
      .map(([key, editor]) => [key, editor.getValue()]));
    const text = readingCopy({ diary: normalizeDiaryText(input.value), ratings, transcriptAnswers });
    const evidence = buildDiaryEvidence(text, bindings.events);
    copy?.remove();
    copy = doc.defaultView.createDiv({ cls: "mind-trace-saved-copy mind-trace-saved-diary mt-proof-copy" });
    renderAnnotatedDiary(copy, evidence, bindings.events, surface, true);
    shell.before(copy);
    shell.hidden = true;
    toggle.setText("编辑正文");
    copy.addEventListener("click", event => {
      if (!doc.getSelection()?.isCollapsed || input.disabled) return;
      const point = doc.caretPositionFromPoint?.(event.clientX, event.clientY);
      const p = point?.offsetNode.parentElement?.closest("p");
      if (!p || !copy.contains(p)) return edit();
      const prefix = doc.createRange();
      prefix.selectNodeContents(p);
      prefix.setEnd(point.offsetNode, point.offset);
      const paragraphs = Array.from(copy.querySelectorAll("p"));
      edit(proofOffset(input.value, paragraphs.map(el => el.textContent), paragraphs.indexOf(p), prefix.toString().length));
    });
    changed();
  };
  toggle.addEventListener("click", () => copy ? edit() : preview());
  preview();
  return (show = false) => { if (show || copy) preview(); };
}

function renderAnnotatedDiary(container, evidence, events, surface, reading = false) {
  const ranges = Array.isArray(evidence?.ranges) ? evidence.ranges : [];
  let cursor = 0;
  const isReader = container.classList.contains("mind-trace-saved-diary") && !container.closest(".mind-trace-print-shell");
  let paragraph = isReader ? container.createEl("p") : container;
  // The editor mirror keeps exact offsets. Both formatted views convert
  // paragraph separators to blocks with typographic spacing.
  const breaks = reading ? readingBreaks(evidence.text, ranges) : [];
  let nextBreak = 0;
  const appendPart = (text) => {
    const parts = isReader ? text.split(/\n{2,}/) : [text];
    parts.forEach((part, i) => {
      if (i) paragraph = container.createEl("p");
      if (part) paragraph.createSpan({ text: part });
    });
  };
  const appendUntil = (end: number) => {
    while (breaks[nextBreak] <= end) {
      const split = breaks[nextBreak++];
      appendPart(evidence.text.slice(cursor, split));
      paragraph = container.createEl("p");
      cursor = split;
    }
    appendPart(evidence.text.slice(cursor, end));
  };
  for (const range of ranges) {
    if (range.start < cursor) continue;
    appendUntil(range.start);
    if (container.classList.contains("mt-proof-copy")) {
      // Clicking the proof edits the prose. Its event list still uses the
      // same sentence ranges as the saved reader.
      paragraph.createSpan({ text: evidence.text.slice(range.start, range.end) });
      cursor = range.end;
      continue;
    }
    const tone = evidenceTone(range.eventIndex);
    const event = events[range.eventIndex] ?? {};
    const mark = paragraph.createEl("mark", {
      cls: `mind-trace-diary-evidence-mark is-evidence-tone-${tone}`,
      text: evidence.text.slice(range.start, range.end),
      attr: {
        tabindex: "0",
        role: "button",
        "data-evidence-event-index": String(range.eventIndex),
        // In the reader the visible words name the link. Describe the event
        // without Obsidian's aria-label tooltip covering the following line.
        [reading ? "aria-description" : "aria-label"]: `事件 ${String(range.eventIndex + 1).padStart(2, "0")}：${String(event.title ?? "未命名事件")}`
      }
    });
    wireEvidenceTarget(mark, surface, range.eventIndex);
    cursor = range.end;
  }
  appendUntil(evidence.text.length);
  if (reading) {
    // Chromium can still leave one or two Han characters on a line by themselves.
    // Keep a short ending together without inserting spaces into copied text.
    for (const p of container.querySelectorAll("p")) {
      const last = p.lastElementChild;
      const text = last?.textContent ?? "";
      const tail = /[\p{Script=Han}]{6}[。！？][”」]?$/u.exec(text);
      if (tail) {
        last.setText(text.slice(0, tail.index));
        last.createSpan({ cls: "mt-reading-tail", text: tail[0] });
      }
    }
    const rendered = container.textContent;
    const passages = eventPassages(evidence.text, events, ranges)
      .filter(({ start, text }) => rendered.startsWith(text, start));
    wrapReadingRanges(container, passages, (span, passage) => {
      span.dataset.mtEvents = passage.events.join(" ");
    });
  }
  if (ranges.length === 0 && evidence.text.length === 0) {
    container.createSpan({ cls: "mind-trace-diary-empty-copy", text: "今天还没有留下正文。" });
  }
}

function renderDiaryEvidenceLegend(section, evidence, events, surface) {
  if (events.length === 0 && evidence.text.length === 0) return;
  const legend = section.createDiv({ cls: "mind-trace-diary-notes mind-trace-diary-evidence-legend" });
  const heading = legend.createDiv({ cls: "mind-trace-diary-margin-title" });
  createIconLabel(heading, "highlighter", "正文证据");
  legend.createEl("p", { cls: "mind-trace-diary-evidence-help", text: "点选事件，可以查看它在正文里对应的句子。" });
  const list = legend.createDiv({ cls: "mind-trace-diary-evidence-list", attr: { role: "list", "aria-label": "正文事件标注" } });
  const unmatched = new Set(evidence.unmatched ?? []);
  events.forEach((event, index) => {
    const tone = evidenceTone(index);
    const item = list.createEl("button", {
      cls: `mind-trace-diary-evidence-item is-evidence-tone-${tone}${unmatched.has(index) ? " is-unmatched" : ""}`,
      attr: {
        type: "button",
        "data-evidence-event-index": String(index),
        "aria-label": `定位事件 ${String(index + 1).padStart(2, "0")}：${String(event.title ?? "未命名事件")}`
      }
    });
    item.createSpan({ cls: "mind-trace-diary-evidence-number", text: String(index + 1).padStart(2, "0") });
    item.createSpan({ cls: "mind-trace-diary-evidence-swatch", attr: { "aria-hidden": "true" } });
    item.createSpan({ cls: "mind-trace-diary-evidence-title", text: String(event.title ?? "未命名事件") });
    item.createSpan({ cls: "mind-trace-diary-evidence-state", text: unmatched.has(index) ? "未定位" : "正文已标注" });
    wireEvidenceTarget(item, surface, index, true);
  });
}

function syncDiaryEditorScroll(editor, mirror) {
  mirror.scrollTop = editor.scrollTop;
  mirror.scrollLeft = editor.scrollLeft;
}

function wireEvidenceTarget(element, surface, index, shouldFocus = false) {
  if (!(element instanceof HTMLElement) || !(surface instanceof HTMLElement)) return;
  const selectable = shouldFocus || element.tagName === "MARK" || element.getAttribute("role") === "option";
  const setFocused = (active) => {
    surface.querySelectorAll(`[data-evidence-event-index="${index}"]`).forEach((target) => target.toggleClass("is-evidence-focused", active));
    surface.querySelectorAll(`[data-event-index="${index}"]`).forEach((target) => target.toggleClass("is-evidence-focused", active));
  };
  element.addEventListener("mouseenter", () => setFocused(true));
  element.addEventListener("mouseleave", () => setFocused(false));
  element.addEventListener("focus", () => {
    setFocused(true);
    if (selectable) dispatchEventSelection(surface, index);
  });
  element.addEventListener("blur", () => setFocused(false));
  if (selectable) {
    element.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      focusEvidenceEvent(surface, index);
    });
  }
  element.addEventListener("click", (event) => {
    if (selectable) {
      const selection = element.ownerDocument.getSelection();
      if (element.tagName === "MARK" && selection && !selection.isCollapsed && selection.containsNode(element, true)) return;
      event.preventDefault();
      focusEvidenceEvent(surface, index);
    }
  });
}

function focusEvidenceEvent(surface, index) {
  dispatchEventSelection(surface, index, true);
  const target = surface.querySelector(`.mind-trace-event-title-row[data-event-index="${index}"]`);
  if (!(target instanceof HTMLElement)) return;
  const group = target.closest<HTMLDetailsElement>("details.mind-trace-daily-notes");
  if (group) group.open = true;
  const ownerWindow = target.ownerDocument.defaultView;
  const reduceMotion = ownerWindow?.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
  target.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
  target.focus({ preventScroll: true });
  target.addClass("is-evidence-focused");
  ownerWindow?.setTimeout(() => target.removeClass("is-evidence-focused"), 1200);
}

function renderScale(container, score, className) {
  const scale = container.createDiv({ cls: className, attr: { role: "img", "aria-label": `${score}/5` } });
  for (let value = 1; value <= 5; value += 1) {
    scale.createSpan({ cls: value === score ? "mind-trace-rating-ai-point is-selected" : "mind-trace-rating-ai-point", text: String(value) });
  }
}

function readAiScore(rating, assessment) {
  const value = assessment?.score ?? rating?.aiScore;
  const score = Number(value);
  return Number.isInteger(score) && score >= 1 && score <= 5 ? score : null;
}

function ratingWord(key, score) {
  return RATING_WORDS[key]?.[score - 1] ?? "—";
}
