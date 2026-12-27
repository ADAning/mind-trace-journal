import { monthEvidence } from "./month-review";
import { parseLocalDate, periodWeekStart } from "./date-utils";

const metadataJson = value => JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
const quoted = value => String(value).split("\n").map(line => `> ${line}`).join("\n");
const eventKey = event => JSON.stringify([event.date, event.time ?? "", event.title ?? "", event.summary ?? ""]);

export function monthlyNoticings(value, records, period) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("月记观察必须为数组");
  const catalog = new Map(records.map((record, index) => [`E${String(index + 1).padStart(3, "0")}`, record]));
  return value.slice(0, 3).flatMap((item) => {
    if (!item || typeof item.text !== "string" || !item.text.trim()) return [];
    const refs = [...new Set<string>(Array.isArray(item.eventRefs) ? item.eventRefs : [])];
    const events: any[] = refs.map(ref => catalog.get(ref));
    if (events.some(event => !event)) throw new Error("月记观察引用了不存在的事件");
    const dates = [...new Set<string>(events.map(event => event.date))].sort();
    if (dates.some(date => !parseLocalDate(date) || date < period.start || date > period.end)) throw new Error("月记观察证据超出本月");
    if (new Set(dates.map(date => periodWeekStart(date))).size < 2) return [];
    const text = item.text.trim().slice(0, 600);
    if (/证明|必然|根本原因|你就是|你总是|你从来/.test(text)) return [];
    const explanation = typeof item.explanation === "string" ? item.explanation.trim().slice(0, 600) : "";
    const alternative = typeof item.alternative === "string" ? item.alternative.trim().slice(0, 600) : "";
    const uncertainty = typeof item.uncertainty === "string" ? item.uncertainty.trim().slice(0, 300) : "";
    // An incomplete explanation must not erase the grounded observation.
    const accepted = explanation && alternative && uncertainty
      && /可能|也许|或许|似乎|未必/.test(explanation)
      && !/证明|必然|根本原因|你就是|你总是|你从来/.test(explanation + alternative);
    const evidenceRefs = events.map(monthEvidence);
    const links = evidenceRefs.every(Boolean) ? { evidenceRefs, evidenceIds: evidenceRefs.map(ref => ref.id) } : {};
    return [{ ...links, text, explanation: accepted ? explanation : "", alternative: accepted ? alternative : "", uncertainty, eventRefs: refs, evidenceDates: dates, evidenceKeys: events.map(eventKey) }];
  });
}

export function monthlyNoticingsMarkdown(items) {
  if (!items?.length) return "";
  return ["## 这个月渐渐看见的事", "", ...items.flatMap(item => [
    `<!-- mind-trace-month-noticing: ${metadataJson(item)} -->`,
    quoted(item.text),
    item.explanation ? quoted(`可能的解释：${item.explanation}`) : "",
    item.alternative ? quoted(`其他解释与例外：${item.alternative}`) : "",
    item.uncertainty ? quoted(`仍不确定：${item.uncertainty}`) : "",
    `依据：${item.evidenceDates.map(date => `[[${date}]]`).join("、")}`, ""
  ])].join("\n");
}

export function readMonthlyNoticings(content, records, period) {
  const items = [...content.matchAll(/<!-- mind-trace-month-noticing: (\{[^\n]+\}) -->/g)].map(match => JSON.parse(match[1]));
  return items.slice(0, 3).flatMap(item => {
    if (!Array.isArray(item.evidenceKeys)) throw new Error("月记观察缺少事件依据");
    const refs = item.evidenceRefs;
    const eventRefs = item.evidenceKeys.map((key, i) => {
      const id = refs?.[i]?.eventId;
      const matches = records.flatMap((record, index) => eventKey(record) === key && (!id || record.id === id) ? [index] : []);
      if (matches.length !== 1) return null;
      return `E${String(matches[0] + 1).padStart(3, "0")}`;
    });
    // A corrupt observation must not make the rest of the month unreadable.
    if (eventRefs.includes(null)) return [];
    const verified = monthlyNoticings([{ ...item, eventRefs }], records, period);
    if (!Array.isArray(refs) || refs.length !== eventRefs.length) return verified;
    return verified.map(row => ({ ...row, evidenceRefs: refs, evidenceIds: refs.map(ref => ref.id) }));
  });
}

export type InquiryOrigin = {
  periodEnd: string;
  reportPath: string;
  reportMtime: number;
  evidenceDates: string[];
  sources: { date: string; filePath: string; id: string; eventId: string; fingerprint: string }[];
};

export function normalizeInquiryOrigin(value): InquiryOrigin {
  if (!value || !parseLocalDate(value.periodEnd) || typeof value.reportPath !== "string" || !value.reportPath ||
    !Number.isFinite(value.reportMtime) || !Array.isArray(value.sources) || value.sources.length < 2 || value.sources.length > 32 ||
    value.sources.some(r => !r || !parseLocalDate(r.date) || r.date > value.periodEnd ||
      [r.id, r.eventId, r.filePath, r.fingerprint].some(v => typeof v !== "string" || !v.trim()))) {
    throw new Error("这条观察的来源不完整，请从原报告重新打开。");
  }
  const evidenceDates = [...new Set<string>(value.sources.map(r => r.date))].sort();
  if (evidenceDates.length < 2 || !Array.isArray(value.evidenceDates) ||
    JSON.stringify([...new Set(value.evidenceDates)].sort()) !== JSON.stringify(evidenceDates)) throw new Error("这条观察的前后两次记录无法核对。");
  return { periodEnd: value.periodEnd, reportPath: value.reportPath, reportMtime: value.reportMtime, evidenceDates,
    sources: value.sources.map(({date, filePath, id, eventId, fingerprint}) => ({date, filePath, id, eventId, fingerprint})) };
}

export type Inquiry = {
  origin?: InquiryOrigin;
  id: string; question: string; status: "open" | "resting" | "closed";
  understanding: string;
  priorities?: string;
  dismissedSuggestions?: string[];
  focus?: "changes" | "question";
  attempts: { id: string; action: string; startedAt: string; outcome: string; reviewedAt: string; status: "trying" | "reviewed" | "stopped"; sourceSuggestionId?: string; signal?: string }[];
};
export function normalizeInquiry(value): Inquiry | null {
  if (!value || typeof value.question !== "string" || !value.question.trim()) return null;
  return {
    ...(value.origin ? { origin: normalizeInquiryOrigin(value.origin) } : {}),
    id: String(value.id ?? ""), question: value.question.trim().slice(0, 500),
    status: ["open", "resting", "closed"].includes(value.status) ? value.status : "open",
    understanding: String(value.understanding ?? "").slice(0, 2000),
    dismissedSuggestions: [...new Set<string>((Array.isArray(value.dismissedSuggestions) ? value.dismissedSuggestions : []).filter(item => typeof item === "string").map(item => item.slice(0, 500)))].slice(-50),
    priorities: String(value.priorities ?? "").trim().slice(0, 1000),
    focus: value.focus === "changes" ? "changes" : "question",
    attempts: (Array.isArray(value.attempts) ? value.attempts : []).map(item => ({
      sourceSuggestionId: String(item.sourceSuggestionId ?? ""), signal: String(item.signal ?? "").slice(0, 400),
      id: String(item.id ?? ""), action: String(item.action ?? "").slice(0, 1000),
      startedAt: String(item.startedAt ?? ""), outcome: String(item.outcome ?? "").slice(0, 2000),
      reviewedAt: String(item.reviewedAt ?? ""), status: ["trying", "reviewed", "stopped"].includes(item.status) ? item.status : "trying"
    }))
  };
}
export function inquiryMarkdown(value) {
  const inquiry = normalizeInquiry(value);
  if (!inquiry) return "";
  return ["## 我想理解的问题", "", `<!-- mind-trace-inquiry: ${metadataJson(inquiry)} -->`,
    quoted(inquiry.question), "", `状态：${{ open: "继续理解", resting: "暂时放下", closed: "已经收束" }[inquiry.status]}`,
    "", ...(inquiry.origin ? [`从回顾继续 · 截至 ${inquiry.origin.periodEnd} · ${inquiry.origin.evidenceDates.map(date => `[[${date}]]`).join("、")}`, ""] : []),
    ...(inquiry.priorities ? ["### 我在意的方向", "", quoted(inquiry.priorities), ""] : []), "### 我的理解", "", quoted(inquiry.understanding || "还没有写下自己的理解。"), "",
    "### 我选择的尝试", "", ...(inquiry.attempts.length ? inquiry.attempts.flatMap(item => [
      `- ${item.action.replace(/\n/g, " ")}`, `  - 状态：${{ trying: "尝试中", reviewed: "已回看", stopped: "已停止" }[item.status]}`,
      `  - 开始：${item.startedAt}`, `  - 回看：${item.outcome.replace(/\n/g, " ") || "尚未记录结果，不代表失败"}`, ""
    ]) : ["这次没有安排尝试。"]), ""
  ].join("\n");
}
export function readInquiry(content) {
  const match = /<!-- mind-trace-inquiry: (\{[^\n]+\}) -->/.exec(content);
  if (!match) return null;
  const value = normalizeInquiry(JSON.parse(match[1]));
  if (!value) throw new Error("照见问题格式损坏");
  const section = /^## 我想理解的问题\s*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(content)?.[1];
  if (!section) throw new Error("找不到照见问题正文");
  const unquote = text => text.trim().split("\n").map(line => line.replace(/^> ?/, "")).join("\n").trim();
  const question = /-->\s*\n([\s\S]*?)\n状态：/.exec(section)?.[1];
  const understanding = /### 我的理解\s*\n([\s\S]*?)\n### 我选择的尝试/.exec(section)?.[1];
  if (question === undefined || understanding === undefined) throw new Error("照见问题正文结构已改变，请保留问题、状态、我的理解与尝试标题");
  value.question = unquote(question);
  const priorities = /### 我在意的方向\s*\n([\s\S]*?)\n### 我的理解/.exec(section)?.[1];
  if (priorities !== undefined) value.priorities = unquote(priorities);
  const currentUnderstanding = unquote(understanding);
  value.understanding = currentUnderstanding === "还没有写下自己的理解。" ? "" : currentUnderstanding;
  const statuses = { "继续理解": "open", "暂时放下": "resting", "已经收束": "closed" };
  const status = statuses[/^状态：(.+)$/m.exec(section)?.[1]?.trim() ?? ""];
  if (!status) throw new Error("照见问题状态无法识别");
  value.status = status;
  const attempts = [...section.matchAll(/^- (.+)\n {2}- 状态：(.+)\n {2}- 开始：([^\n]*)\n {2}- 回看：([^\n]*)/gm)];
  if (attempts.length !== value.attempts.length) throw new Error("尝试记录的结构已改变，请使用照见页面添加尝试");
  value.attempts = attempts.map((match, index) => {
    const original = value.attempts[index];
    const attemptStatus = ({ "尝试中": "trying", "已回看": "reviewed", "已停止": "stopped" } as const)[match[2].trim()];
    if (!attemptStatus) throw new Error("尝试状态无法识别");
    const outcome = match[4] === "尚未记录结果，不代表失败" ? "" : match[4];
    return { ...original, status: attemptStatus,
      action: match[1] === original.action.replace(/\n/g, " ") ? original.action : match[1],
      outcome: outcome === original.outcome.replace(/\n/g, " ") ? original.outcome : outcome,
      startedAt: match[3]
    };
  });
  return normalizeInquiry(value);
}
export function replaceInquiry(content, inquiry) {
  const section = inquiryMarkdown(inquiry);
  if (!section) throw new Error("请先写下想理解的问题");
  const pattern = /^## 我想理解的问题\s*\n[\s\S]*?(?=^## |$(?![\s\S]))/m;
  return pattern.test(content) ? content.replace(pattern, () => `${section}\n`) : `${content.trimEnd()}\n\n${section}\n`;
}
