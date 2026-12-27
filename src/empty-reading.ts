import { localDateString } from "./date-utils";
import { draftAt } from "./dated-drafts";
import { setIcon } from "obsidian";
import { inspectionHint } from "./journal-days";
import { inspectionLink } from "./journal-inspection-ui";

type EmptyAction = { text: string; icon: string; run: () => void };

export function emptyLink(host: HTMLElement, { text, icon, run }: EmptyAction) {
  const button = host.createEl("button", { cls: "mt-empty-link", attr: { type: "button" } });
  setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), icon);
  button.createSpan({ text });
  button.addEventListener("click", () => { if (button.isConnected) run(); });
  return button;
}

// Whole pages get the same opening as 照见. A filtered list keeps its
// surrounding tools and only needs a short, inline message.
export function emptyReading(view, host: HTMLElement, title: string, detail: string) {
  const area = host.createDiv({ cls: "mt-empty-page" });
  const intro = area.createDiv({ cls: "mt-empty-intro" });
  const copy = intro.createDiv();
  copy.createEl(host.tagName === "HEADER" ? "h1" : "h2", { text: title });
  copy.createEl("p", { text: detail });
  const links = copy.createDiv({ cls: "mt-empty-actions" });
  const art = intro.createDiv({ cls: "mt-empty-landscape", attr: { "aria-hidden": "true" } });
  view.mountPageLandscape?.(art);
  return links;
}

export function journalSearchLink(view, host: HTMLElement) {
  emptyLink(host, { text: "查找日记", icon: "search", run: () => {
    if (view.plugin.isPrivacyUnlocked()) view.showJournalHistory(false);
  } });
}

export function firstJournal(view, host: HTMLElement, snapshot, title: string, detail: string, check = false) {
  // An unreadable file or a missing previously observed day is not a new vault.
  const hint = inspectionHint(view.app, snapshot);
  if (hint) {
    const links = emptyReading(view, host, "有些日记需要核对", hint);
    inspectionLink(links, view.plugin, "核对文件和历史版本");
    return;
  }
  const links = emptyReading(view, host, title, detail);
  const draft = draftAt(view.plugin, localDateString(new Date()));
  const text = draft && !draft.untouched ? "继续今天的记录" : "记录今天";
  emptyLink(links, { text, icon: "pencil-line", run: () => {
    // Without a date, the wizard would resume the active draft, even if it
    // belongs to a different day. A tab can also stay open past midnight.
    if (links.isConnected && view.plugin.isPrivacyUnlocked()) void view.startWizard(localDateString(new Date()));
  } });
  if (check) inspectionLink(links, view.plugin);
}

export function emptyResult(host: HTMLElement, message: string, action?: EmptyAction) {
  const line = host.createDiv({ cls: "mt-empty-result" });
  line.createEl("p", { text: message, attr: { role: "status" } });
  if (action) emptyLink(line, action);
  return line;
}
