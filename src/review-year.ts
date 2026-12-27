import { setIcon } from "obsidian";
import { trajectoryBreakdown, openTrajectoryFilter } from "./trajectory-stats";
import { previousYearPeriod } from "./review-comparison";
import { short, type ReviewPeriod } from "./review-periods";
import { recurringTopics, topicPassage } from "./topic-passage";

export type ReviewDay = {
  date: string; filePath: string; journalTitle: string; diary: string;
  themes: string[]; events: { title: string }[]; mood: number; energy: number; stress: number;
  sessionIndex?: number; keptLines?: { start: number; text: string }[];
};

const seasons = [
  ["第一季度", "sprout"], ["第二季度", "sun"], ["第三季度", "leaf"], ["第四季度", "snowflake"]
];

function representative(days: ReviewDay[]) {
  // Keep the user's own selections local. Never substitute event summaries or model text.
  const topics = recurringTopics(days);
  const candidates = days.map(day => {
    const original = (day.diary || "").replace(/\s/g, "");
    const anchor = day.keptLines?.find(line => line.text?.trim() && original.includes(line.text.replace(/\s/g, "")));
    const quote = anchor?.text.trim();
    const recurrence = topics.find(([word, dates]) => dates.has(day.date) && day.diary?.includes(word));
    const topic = recurrence?.[0];
    const text = quote ? (quote.length > 96 ? quote.slice(0, 96) + "…" : quote) : topicPassage(day, topic || "", 88).text;
    const priority = quote ? 3 : topic ? 2 : text ? 1 : 0;
    return { day, text, anchor, highlighted: !!quote, priority, frequency: recurrence?.[1].size ?? 0 };
  });
  return candidates.sort((a, b) => b.priority - a.priority || b.frequency - a.frequency ||
    Math.min(60, b.text.length) - Math.min(60, a.text.length) || a.day.date.localeCompare(b.day.date))[0];
}

export function yearChapters(rows: ReviewDay[], period: ReviewPeriod) {
  const through = Number(period.through.slice(5, 7));
  const selected = rows.filter(day => day.date >= period.start && day.date <= period.through);
  return seasons.slice(0, Math.ceil(through / 3)).map(([label, icon], index) => {
    const start = 3 * index + 1;
    const end = Math.min(through, start + 2);
    const days = selected.filter(day => Number(day.date.slice(5, 7)) >= start && Number(day.date.slice(5, 7)) <= end);
    const ratings = days.map(d => d.mood).filter(n => n >= 1 && n <= 5);
    const mood = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : "";
    return { label, icon, start, end, count: new Set(days.map(day => day.date)).size, mood, story: representative(days) };
  });
}

export function renderYearChapters(view: any, main: HTMLElement, rows: ReviewDay[], period: ReviewPeriod) {
  const chapters = main.createEl("section", { cls: "mt-year-chapters", attr: { "aria-label": "四季里的日记" } });
  for (const part of yearChapters(rows, period)) {
    const section = chapters.createEl("section", { cls: "mt-year-season" });
    const heading = section.createEl("h2");
    setIcon(heading.createSpan({ attr: { "aria-hidden": "true" } }), part.icon);
    heading.createSpan({ text: part.label });
    heading.createEl("small", { text: (part.start === part.end ? part.start : part.start + " — " + part.end) + " 月" });
    if (!part.story) {
      heading.createEl("small", { text: "没有留下日记" });
      continue;
    }
    heading.createEl("small", { text: part.count + " 天" + (part.mood ? " · 心情 " + part.mood : "") });
    const { day, text, anchor, highlighted } = part.story;
    const title = day.journalTitle || short(day.date) + "的日记";
    const story = section.createEl("button", { cls: "mt-year-story", attr: { type: "button", "aria-label": "阅读 " + day.date + " · " + title } });
    story.createEl("strong", { text: title });
    if (text) story.createSpan({ text, cls: "mt-year-excerpt" });
    const date = story.createEl("time", { text: short(day.date) + (highlighted ? " · 我的划线" : ""), attr: { datetime: day.date } });
    setIcon(date.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
    story.addEventListener("click", () => {
      if (anchor && Number.isInteger(anchor.start)) {
        void view.openJournalFile(day.filePath, day.sessionIndex ?? 0, { kind: "highlight", start: anchor.start, text: anchor.text });
      } else void view.openJournalFile(day.filePath);
    });
  }
}

export function renderYearTopics(view: any, aside: HTMLElement, period: ReviewPeriod) {
  const bounds = { start: period.start, end: period.through };
  const snapshot = view.historySnapshot;
  const data = trajectoryBreakdown(snapshot, bounds, view.plugin.longMemory);
  const prior = previousYearPeriod(bounds);
  const earlier = new Set(snapshot.entries.filter(entry => entry.date >= prior.start && entry.date <= prior.end).map(entry => entry.date));
  const chart = aside.querySelector<HTMLElement>(".mt-rev-chart");
  if (chart && earlier.size) {
    const label = period.through < period.end ? "去年同期" : prior.start.slice(0, 4) + " 年";
    chart.createEl("small", { cls: "mt-year-baseline", text: "共记录 " + data.days + " 天 · " + label + " " + earlier.size + " 天" });
  }
  const terms = (label: string, group: "themes" | "entityKey", rows: { key: string; name: string; count: number }[]) => {
    if (!rows.length) return;
    const section = aside.createEl("section", { cls: "mt-year-terms" });
    section.createEl("h2", { text: label });
    for (const item of rows) {
      const b = section.createEl("button", { cls: "mt-rev-link", attr: { type: "button" } });
      b.createSpan({ text: item.name });
      b.createEl("small", { text: item.count + (group === "themes" ? " 天" : " 件事") });
      setIcon(b.createSpan({ attr: { "aria-hidden": "true" } }), "chevron-right");
      b.addEventListener("click", () => {
        if (b.isConnected) openTrajectoryFilter(view, bounds, group, item.key);
      });
    }
  };
  terms("常写的主题", "themes", data.themes.slice(0, 6));
  terms("常出现的人与项目", "entityKey", data.entities.slice(0, 5));
  const stats = aside.createEl("button", { text: "查看全年统计与同比", cls: "mt-rev-link mt-year-stats", attr: { type: "button" } });
  setIcon(stats.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-right");
  stats.addEventListener("click", () => {
    if (!stats.isConnected || !view.plugin.isPrivacyUnlocked()) return;
    view.statsRange = period.start.slice(0, 4);
    view.trajectoryView = "stats";
    view.setMode("trajectory");
  });
}
