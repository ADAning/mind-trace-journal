import { verifiedLife } from "../period-life-ui";
import { openSeeingSource } from "../seeing-source";
import { discoveryFingerprint } from "../week-editor";
import { action, icon } from "./map-controls";
import { eventsFor, type StageLibrary } from "./stage-library";
import { returnPassages, stagePassages, type StagePassage } from "./stage-passages";
import type { StagePlugin } from "./stage-reader";
import { distance, type LifeStage, type LifeJourney } from "./stages";

function passageRow(host: HTMLElement, item: StagePassage, plugin: StagePlugin, crossYear: boolean) {
  const row = action(host, "mt-stage-passage", "", () => {
    if (!host.isConnected || !plugin.isPrivacyUnlocked()) return;
    if (item.highlight) void plugin.openJournalSession(item.filePath, item.sessionIndex, { kind: "highlight", ...item.highlight });
    else if (item.ref) void openSeeingSource(plugin, item.ref);
    else void plugin.openJournalSession(item.filePath, item.sessionIndex);
  });
  row.title = "打开 " + item.date + " 的" + (item.highlight ? "划线" : item.ref ? "原始回答" : "日记正文");
  const meta = row.createSpan({ cls: "mt-stage-when" });
  meta.createEl("time", { text: (crossYear ? item.date : item.date.slice(5)).replaceAll("-", "."), attr: { datetime: item.date } });
  meta.createEl("small", { text: item.kind });
  const copy = row.createSpan({ cls: "mt-stage-line" });
  if (item.highlight) copy.addClass("is-kept");
  if (item.kind !== "原话" && !item.bodyExcerpt) row.addClass("is-moment");
  copy.createSpan({ text: item.text });
  icon(row, "arrow-up-right");
}

async function passages(host: HTMLElement, stage: LifeStage, journey: LifeJourney, id: string, plugin: StagePlugin) {
  const pair = id ? returnPassages(journey, stage, id) : [];
  const selection = stagePassages(stage, journey.library, id);
  if (!selection.length && !pair.length) { host.remove(); return; }
  const checked = await verifiedLife(plugin, { stories: [], kept: [...pair, ...selection], ordinary: [] });
  if (!host.isConnected || !plugin.isPrivacyUnlocked()) return;
  const compared = pair.length === 2 && pair.every(item => checked.kept.includes(item));
  if (compared) {
    host.createEl("h3", { text: "相隔 " + distance(pair[0].date, pair[1].date) + " 天的两次记录" });
    const contrast = host.createDiv({ cls: "mt-stage-passages mt-stage-pair" });
    for (const item of pair) passageRow(contrast, item, plugin, true);
  }
  const others = selection.filter(item => checked.kept.includes(item) && !(compared && pair.some(row => row.date === item.date)));
  if (others.length) {
    host.createEl("h3", { text: id ? "这段时间的片段" : "那时写下的" });
    const list = host.createDiv({ cls: "mt-stage-passages" });
    for (const item of others) passageRow(list, item, plugin, stage.start.slice(0,4) !== stage.end.slice(0,4));
  }
  if (!host.childElementCount) host.remove();
}

function journalIndex(host: HTMLElement, stage: LifeStage, library: StageLibrary, id: string, plugin: StagePlugin) {
  const rows = stage.rows.filter(row => !id || row.ids.has(id))
    .map(({ source }) => ({ source, events: eventsFor(library, source, id) }));
  if (!rows.length) return;
  const count = rows.reduce((n, row) => n + row.events.length, 0);
  const days = new Set(rows.map(row => row.source.date)).size;
  const details = host.createEl("details", { cls: "mt-stage-index" });
  const summary = details.createEl("summary");
  icon(summary, "book-open");
  summary.createSpan({ text: (id ? "相关日记" : "这一段的日记") + (count ? "与事件" : "") });
  summary.createEl("small", { text: days + " 天" + (count ? " · " + count + " 件事" : "") });
  icon(summary, "chevron-down");
  let cursor = 0;
  const list = details.createDiv();
  const append = () => {
    if (!list.isConnected || !plugin.isPrivacyUnlocked()) return;
    for (const { source, events } of rows.slice(cursor, cursor + 12)) {
      const date = source.date;
      const wrap = list.createDiv({ cls: "mt-stage-day" });
      const day = action(wrap, "mt-stage-journal", "", () => {
        if (list.isConnected && plugin.isPrivacyUnlocked()) void plugin.openJournalSession(source.filePath, source.sessionIndex);
      });
      const time = rows.length > days && source.time ? " " + source.time : "";
      day.createEl("time", { text: date.replaceAll("-", ".") + time, attr: { datetime: date } });
      day.createSpan({ text: source.journalTitle?.trim() || (source.diary ?? "").split("\n")[0].slice(0, 56) || "打开日记" });
      icon(day, "arrow-up-right");
      for (const event of events) {
        const link = action(wrap, "mt-stage-event", "", () => {
          if (!list.isConnected || !plugin.isPrivacyUnlocked()) return;
          void openSeeingSource(plugin, { date, filePath: source.filePath, eventId: event.id, fingerprint: discoveryFingerprint(event) });
        }, "git-commit-horizontal");
        const title = event.title?.trim() || event.summary;
        link.createSpan({ text: events.length === 1 && title === source.journalTitle?.trim() ? "查看事件详情" : title });
        link.title = "查看当天的事件";
      }
    }
    cursor += 12;
    if (cursor < rows.length) {
      const more = action(list, "mt-stage-link", "再看 " + Math.min(12, rows.length - cursor) + " 篇", () => {
        const last = more.previousElementSibling;
        more.remove();
        append();
        last?.nextElementSibling?.querySelector("button")?.focus({ preventScroll: true });
      }, "chevron-down");
    }
  };
  details.addEventListener("toggle", () => { if (details.open && !cursor) append(); });
}

export function stageEvidence(host: HTMLElement, stage: LifeStage, journey: LifeJourney, id: string, plugin: StagePlugin) {
  const section = host.createEl("section", { cls: "mt-stage-section" });
  void passages(section, stage, journey, id, plugin).catch(() => section.remove());
  journalIndex(host, stage, journey.library, id, plugin);
}
