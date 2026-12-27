import { Component, setIcon, TFile } from "obsidian";
import { locateAnswer } from "./answer-reference";
import { localDateString } from "./date-utils";
import { journalLater, type LaterStory } from "./journal-later";
import { readingSnapshot } from "./local-diary";
import { readingOptions } from "./reading-feedback-ui";
import { readingGroupId } from "./reading-feedback";
import { mapWithConcurrency, parseFrontmatter, parseSavedJournal } from "./saved-journal";
import type { SeeingSource } from "./seeing-discoveries";
import { openSeeingSource } from "./seeing-source";

const storyId = (story: LaterStory) => readingGroupId([story.origin, ...story.points.map(p => p.ref)]);

// Only the small set of selected files is read again. A stale index, moved
// note or edited answer must not supply even a collapsed count.
export async function verifyLater(vault, stories: LaterStory[], live: () => boolean, dismissed: string[] = []) {
  const byPath = new Map<string, SeeingSource[]>();
  const checked = new Map<SeeingSource, () => boolean>();
  for (const story of stories) {
    for (const ref of [story.origin, ...story.points.map(point => point.ref)]) {
      if (!byPath.has(ref.filePath)) byPath.set(ref.filePath, []);
      byPath.get(ref.filePath).push(ref);
    }
  }
  await mapWithConcurrency([...byPath], 4, async ([path, refs]) => {
    if (!live()) return;
    const file = vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const { mtime, size } = file.stat;
    const current = () => file.stat.mtime === mtime && file.stat.size === size && vault.getAbstractFileByPath(path) === file;
    try {
      const raw = await vault.cachedRead(file);
      if (!current() || !live()) return;
      const meta = parseFrontmatter(raw);
      if (meta["mind-trace"] !== true) return;
      const doc = parseSavedJournal(raw, meta);
      for (const ref of refs) {
        const match = locateAnswer(doc, ref);
        if (match && doc.sessions[match.sessionIndex]?.eventState !== "invalid") checked.set(ref, current);
      }
    } catch { /* Missing, conflicted or unreadable journals have no visible excerpts. */ }
  });
  const valid = (ref: SeeingSource) => !!checked.get(ref)?.();
  const verified = stories.filter(s => valid(s.origin)).map(s => ({ ...s, points: s.points.filter(p => valid(p.ref)) }))
    .filter(s => s.points.length && !dismissed.includes(storyId(s)));
  return { stories: verified, current: () => live() && verified.every(s => valid(s.origin) && s.points.every(p => valid(p.ref))) };
}

function timeline(parent: HTMLElement, plugin, story: LaterStory, valid: () => boolean, revealed: Set<string>) {
  parent.empty();
  if (!valid()) return;
  if (!story.exact) {
    const original = parent.createDiv({ cls: "mt-later-original" });
    original.createSpan({ text: "当时写下" });
    original.createEl("p", { text: story.origin.text });
  }
  const list = parent.createEl("ol", { attr: { "aria-label": "后来的记录" } });
  const id = storyId(story);
  const showAll = revealed.has(story.origin.eventId);
  const count = story.points.length;
  for (const [index, point] of story.points.entries()) {
    if (!showAll && count > 4 && index >= 2 && index < count - 1) {
      if (index !== 2) continue;
      const gap = list.createEl("li", { cls: "mt-later-gap" });
      const more = gap.createEl("button", { text: "展开中间 " + (count - 3) + " 条", attr: { type: "button" } });
      more.dataset.laterTarget = "more";
      more.addEventListener("click", () => {
        revealed.add(story.origin.eventId);
        timeline(parent, plugin, story, valid, revealed);
        parent.querySelectorAll<HTMLButtonElement>(".mt-later-date")[2]?.focus({ preventScroll: true });
      });
      continue;
    }
    const { ref, stage } = point;
    const row = list.createEl("li");
    const meta = row.createDiv({ cls: "mt-later-meta" });
    const link = meta.createEl("button", { cls: "mt-later-date", attr: {
      type: "button", "aria-label": "回到 " + ref.date + " 的原话"
    } });
    link.dataset.laterTarget = "date:" + ref.eventId;
    link.createEl("time", { text: ref.date.replaceAll("-", "."), attr: { datetime: ref.date } });
    setIcon(link.createSpan({ attr: { "aria-hidden": "true" } }), "arrow-up-right");
    link.addEventListener("click", () => { if (valid()) void openSeeingSource(plugin, ref); });
    meta.createEl("small", { text: stage });
    row.createEl("p", { text: ref.text });
    const options = readingOptions(row, plugin, [story.origin, ref], { id, label: "调整 " + ref.date + " 的后续" });
    if (options) options.dataset.laterTarget = "options:" + ref.eventId;
  }
}

/** Sibling notes leave the reader's textContent and all saved UTF-16 offsets
 * intact, even for a selection spanning two paragraphs and an expanded note. */
export class JournalLaterReading extends Component {
  private generation = 0;
  private timer?: number;
  private expanded = new Set<string>();
  private revealed = new Set<string>();
  private pendingFocus?: { origin: string; target?: string };
  private notes: HTMLDetailsElement[] = [];

  constructor(private plugin, private reader: HTMLElement, private file: TFile, private active: () => boolean) {
    super();
  }
  onload() {
    this.register(this.plugin.onMetricsChanged(() => this.refresh()));
    this.register(() => {
      this.generation++;
      this.reader.ownerDocument.defaultView.clearTimeout(this.timer);
      this.clearNotes();
    });
    void this.loadNotes();
  }

  private clearNotes() {
    for (const note of this.notes) note.remove();
    if (this.notes.length) for (const p of this.reader.querySelectorAll<HTMLElement>(":scope > p")) {
      p.removeClass("mt-before-later");
      p.style.removeProperty("--mt-later-order");
    }
    this.notes = [];
    this.reader.parentElement?.removeClass("mt-later-flow");
  }

  private refresh() {
    const doc = this.reader.ownerDocument;
    const win = doc.defaultView;
    const active = doc.activeElement;
    // Multiple invalidations can arrive before the next verified render.
    // Keep only identifiers across that gap. Remove stale excerpts at once.
    if (active && active !== doc.body) {
      const note = this.notes.find(n => n.contains(active));
      this.pendingFocus = note ? { origin: note.dataset.laterOrigin, target: active.getAttribute("data-later-target") } : undefined;
    }
    this.generation++;
    this.clearNotes();
    win.clearTimeout(this.timer);
    this.timer = win.setTimeout(() => void this.loadNotes(), 100);
  }

  private async loadNotes() {
    const { reader, file, plugin } = this;
    const token = ++this.generation;
    const path = file.path;
    const live = () => token === this.generation && !plugin.unloading && plugin.isPrivacyUnlocked() &&
      file.path === path && reader.isConnected && this.active();
    if (!plugin.isPrivacyUnlocked() || plugin.unloading) return;
    try {
      const [snapshot, saved] = await Promise.all([plugin.historyIndex.load(), plugin.observationRepository.list()]);
      if (!live()) return;
      const rows = Array.from(reader.querySelectorAll<HTMLElement>(":scope > p"));
      if (!rows.length) return;
      const safe = readingSnapshot(snapshot, plugin, [], saved);
      const stories = journalLater(safe, {
        filePath: path, today: localDateString(new Date()), paragraphs: rows.map(p => p.textContent),
        longMemory: plugin.longMemory, dismissed: plugin.dismissedConnections, policy: safe.policy
      });
      if (!stories.length) return;
      const checked = await verifyLater(plugin.app.vault, stories, live, plugin.dismissedConnections);
      if (!checked.stories.length || !checked.current()) return;
      const valid = () => {
        if (checked.current()) return true;
        if (live()) this.refresh();
        return false;
      };
      const flow = reader.parentElement;
      flow.addClass("mt-later-flow");
      rows.forEach((p, i) => p.setCssProps({ "--mt-later-order": String(2 * i + 2) }));
      for (const story of checked.stories) {
        const { paragraph, title, origin } = story;
        const note = flow.createEl("details", { cls: "mt-later-note" });
        note.dataset.laterOrigin = origin.eventId;
        this.notes.push(note);
        const position = paragraph === -1 ? rows.length - 1 : paragraph;
        note.setCssProps({ "--mt-later-order": String(2 * position + 3) });
        if (position === rows.length - 1) note.addClass("mt-later-end");
        rows[position].addClass("mt-before-later");
        const summary = note.createEl("summary");
        setIcon(summary.createSpan({ cls: "mt-later-mark", attr: { "aria-hidden": "true" } }), "history");
        summary.createEl("strong", { text: "后来呢" });
        if (title && (paragraph < 0 || checked.stories.some(s => s !== story && s.paragraph === paragraph))) {
          summary.createSpan({ cls: "mt-later-title", text: title });
        }
        summary.createSpan({ cls: "mt-later-count", text: story.points.length + " 条后续" });
        setIcon(summary.createSpan({ cls: "mt-later-arrow", attr: { "aria-hidden": "true" } }), "chevron-right");
        const body = note.createDiv({ cls: "mt-later-body" });
        if (this.expanded.has(origin.eventId)) {
          note.open = true;
          timeline(body, plugin, story, valid, this.revealed);
        }
        note.addEventListener("toggle", () => {
          if (!note.isConnected || !valid()) return;
          if (note.open) {
            this.expanded.add(origin.eventId);
            if (!body.childElementCount) timeline(body, plugin, story, valid, this.revealed);
          } else {
            this.expanded.delete(origin.eventId);
            this.revealed.delete(origin.eventId);
            body.empty();
          }
        });
      }
      const focus = this.pendingFocus;
      const doc = reader.ownerDocument;
      if (focus && doc.hasFocus() && doc.activeElement === doc.body && checked.current()) {
        const note = this.notes.find(n => n.dataset.laterOrigin === focus.origin);
        if (note) {
          const control = Array.from(note.querySelectorAll("button")).find(b => b.dataset.laterTarget === focus.target);
          (control ?? note.querySelector("summary"))?.focus({ preventScroll: true });
        }
      }
    } catch {
      // The original journal remains available while the history index rebuilds.
      if (live()) this.clearNotes();
    } finally {
      if (token === this.generation) this.pendingFocus = undefined;
    }
  }
}
