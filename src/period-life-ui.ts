import { TFile, setIcon } from "obsidian";
import { locateAnswer } from "./answer-reference";
import { highlightText } from "./journal-reading";
import { readingHighlights, sameHighlight } from "./reading-highlights";
import { parseFrontmatter, readParsedJournal } from "./saved-journal";
import { openSeeingSource } from "./seeing-source";
import { storiesIn, type Moment, type PeriodLife } from "./period-life";
import { readingOptions } from "./reading-feedback-ui";

// Verify only the handful of selected lines, including the start position of
// a manual highlight. A stale index may still contain text the writer removed.
export async function verifiedLife(plugin, value: PeriodLife): Promise<PeriodLife> {
  const items = [...storiesIn(value).flatMap(s => s.steps), ...value.kept, ...value.ordinary];
  const checked = new Map<Moment, () => boolean>();
  await Promise.all(items.map(async item => {
    try {
      const { vault } = plugin.app;
      const file = vault.getAbstractFileByPath(item.filePath);
      if (!(file instanceof TFile)) return;
      const version = file.stat.mtime;
      const doc = await readParsedJournal(plugin.app, file, parseFrontmatter(await vault.cachedRead(file)));
      const session = doc.sessions[item.sessionIndex];
      if (!session || doc.date !== item.date || session.eventState === "invalid") return;
      if (item.highlight) {
        const lines = readingHighlights(session.highlights, highlightText(session));
        if (!lines.some(line => sameHighlight(line, item.highlight))) return;
      } else if (item.bodyExcerpt) {
        if (!item.text?.trim() || !session.diary?.includes(item.text)) return;
      } else if (!item.ref || !locateAnswer(doc, item.ref)) return;
      checked.set(item, () => vault.getAbstractFileByPath(item.filePath) === file && version === file.stat.mtime);
    } catch { /* An unreadable file never supplies a quote. */ }
  }));
  const valid = (m: Moment) => checked.get(m)?.();
  return { stories: value.stories.filter(s => s.steps.every(valid)),
    supplements: value.supplements?.filter(s => s.steps.every(valid)),
    kept: value.kept.filter(valid), ordinary: value.ordinary.filter(valid) };
}

export function lifeRow(parent: HTMLElement, item: Moment, plugin, stage = "", year = false) {
  const element = parent.createEl("li");
  const when = element.createDiv({ cls: "mt-life-date" });
  const link = when.createEl("button", { attr: { type: "button", "aria-label": "回到 " + item.date + (item.highlight ? " 的划线" : item.bodyExcerpt ? " 的日记正文" : " 的原话") } });
  link.createEl("time", { text: (year ? item.date : item.date.slice(5)).replaceAll("-", "."), attr: { datetime: item.date } });
  setIcon(link.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
  link.addEventListener("click", () => {
    if (plugin.unloading || !plugin.isPrivacyUnlocked()) return;
    if (item.highlight) void plugin.openJournalSession(item.filePath, item.sessionIndex, { kind: "highlight", ...item.highlight });
    else if (item.ref) void openSeeingSource(plugin, item.ref);
    else void plugin.openJournalSession(item.filePath, item.sessionIndex);
  });
  if (stage || item.highlight) when.createEl("small", { text: item.highlight ? "我的划线" : stage });
  const quote = element.createEl("p");
  // Keep the date available when the selected text spans several paragraphs.
  if (item.text.length > 150) {
    const excerpt = quote.createSpan({ text: item.text.slice(0,146) + "…" });
    const more = quote.createEl("button", { text: "展开", attr: { type: "button", "aria-expanded": "false" } });
    more.addEventListener("click", () => {
      const open = more.getAttribute("aria-expanded") !== "true";
      more.setAttribute("aria-expanded", String(open));
      excerpt.setText(open ? item.text : item.text.slice(0,146) + "…");
      more.setText(open ? "收起" : "展开");
    });
  } else quote.setText(item.text);
}

export function renderLife(parent: HTMLElement, life: PeriodLife, plugin) {
  const section = (title: string, icon: string, sources: Moment[] = [], supplement = false) => {
    const block = parent.createEl("section", { cls: "mt-life-passages", attr: { "aria-label": title } });
    const head = block.createEl("h2");
    setIcon(head.createSpan({ attr: { "aria-hidden": "true" } }), icon);
    head.createSpan({ text: title });
    if (supplement) head.createEl("small", { text: "当时还写过" });
    if (sources.length) readingOptions(head, plugin, sources.map(m => m.ref), {
      label: "调整「" + title + "」的关联",
      onDone: () => { block.hidden = true; }, onUndo: () => { block.hidden = false; }
    });
    return block.createEl("ol");
  };
  for (const story of storiesIn(life)) {
    const supplement = story.before.inReport || story.after.inReport;
    const list = section(story.topic, story.after.role === "转折" ? "signpost" : "route", story.steps, supplement);
    list.addClass("is-story");
    const year = story.before.date.slice(0,4) !== story.after.date.slice(0,4);
    for (const step of story.steps) {
      if (!step.inReport) lifeRow(list, step, plugin, step.role, year);
    }
  }
  if (life.kept.length) {
    const list = section("值得再读一遍", "bookmark");
    for (const item of life.kept) lifeRow(list, item, plugin);
  }
  if (life.ordinary.length) {
    const list = section("那些普通的日子", "sunset");
    for (const item of life.ordinary) lifeRow(list, item, plugin);
  }
}
