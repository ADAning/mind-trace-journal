import { Menu, setIcon, type App, type Component, type WorkspaceLeaf } from "obsidian";
import { collectMetrics } from "./metrics";

/** The pane can show a tint, an image or the desktop behind it. Leave the
 * toolbar transparent and clip only the part of the document passing under it.
 * Each view replaces its immediate child on render, including privacy lock. */
export function watchPaneToolbar(view: Component & { contentEl: HTMLElement }) {
  const root = view.contentEl;
  const win = root?.ownerDocument?.defaultView;
  if (!win) return;
  let bar: HTMLElement | null;
  const clipped = new Set<HTMLElement>();
  const sync = () => {
    const pending = new Map<HTMLElement, number>();
    if (bar && root.scrollTop > 0) {
      const top = root.getBoundingClientRect().top;
      const bottom = bar.getBoundingClientRect().bottom;
      for (let page = bar.nextElementSibling; page; page = page.nextElementSibling) {
        if (!page.instanceOf(win.HTMLElement) || page.hidden) continue;
        const bounds = page.getBoundingClientRect();
        if (bounds.top >= bottom) break;
        if (bounds.bottom > top) pending.set(page, Math.ceil(bottom - bounds.top));
      }
    }
    for (const page of clipped) {
      if (!pending.has(page)) {
        page.style.removeProperty("--mt-toolbar-overlap");
        clipped.delete(page);
      }
    }
    for (const [page, height] of pending) {
      page.setCssProps({ "--mt-toolbar-overlap": `inset(${height}px -100vw -100vh)` });
      clipped.add(page);
    }
  };
  const resize = new win.ResizeObserver(sync);
  const attach = () => {
    // Some views insert the shell before its navigation. Watch just those
    // two levels so typing, animations and expanding a note do not rebind.
    changes.disconnect();
    changes.observe(root, { childList: true });
    for (const child of root.children) changes.observe(child, { childList: true });
    resize.disconnect();
    bar = root.querySelector(":scope > .mt-native-pane > .mind-trace-nav, :scope > .mt-reader-page > .mt-reader-bar");
    if (bar) {
      resize.observe(bar);
      resize.observe(bar.parentElement);
    }
    sync();
  };
  const changes = new win.MutationObserver(attach);
  view.registerDomEvent(root, "scroll", sync, { passive: true });
  view.register(() => {
    changes.disconnect();
    resize.disconnect();
    bar = null;
    sync();
  });
  attach();
}

type ReaderHost = {
  app: App;
  isPrivacyUnlocked(): boolean;
  openJournal(): Promise<void>;
  openQuickEntry?(day: string, readerPath?: string): void;
  openJournalDate(date: string, reader?: WorkspaceLeaf): Promise<void>;
};

type ReadingLocation = {
  kind: "日记" | "周记" | "月记" | "照见";
  date?: string;
  journalTitle?: string;
  readerPath?: string;
  readTitle?: (path: string) => Promise<string>;
  reader?: WorkspaceLeaf;
  editing?: boolean;
  ratings?: { label: string; open: () => void };
  partial?: boolean;
  seeing?: HTMLButtonElement;
};

export function neighboringDays(entries: {date: string}[], date: string) {
  let previous = "", next = "";
  for (const day of entries) {
    if (day.date < date && day.date > previous) previous = day.date;
    if (day.date > date && (!next || day.date < next)) next = day.date;
  }
  return { previous, next };
}

function control(parent: HTMLElement, label: string, icon: string, cls: string, visible = false) {
  const button = parent.createEl("button", { cls, attr: { type: "button", "aria-label": label, title: label } });
  setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), icon);
  if (visible) button.createSpan({ text: label });
  return button;
}

function sections(host: HTMLElement) {
  return Array.from(host.querySelectorAll<HTMLElement>([
    ".mind-trace-journal-surface .mind-trace-daily-notes > summary",
    ".mt-notes-tab",
    ".mind-trace-weekly-story-chapter h2", ".mind-trace-weekly-story-handoff h2",
    ".mind-trace-weekly-story-closing h2", ".mind-trace-personal-report-notes h2",
    ".mind-trace-monthly-shell .mind-trace-report-story h2", ".mind-trace-period-details > summary",
    ".mind-trace-review-extras > summary",
    ".mt-visit-claim > .mt-visit-heading h4", ".mt-visit-thought > summary strong", ".mt-attempts > h3", ".mt-visit-closing h4"
  ].join(","))).filter(item => item.textContent?.trim() && !item.closest("[hidden]"));
}

/** The bar lives inside the unlocked view, outside the header cloned for printing.
 * Keep the original action buttons so disabled states and confirmation flows survive. */
export function installReaderBar(host: HTMLElement, plugin: ReaderHost, actions: HTMLElement | null, location: ReadingLocation) {
  host.addClass("mt-reader-page");
  const nav = host.createEl("nav", { cls: "mt-reader-bar", attr: { "aria-label": location.kind + "阅读工具" } });
  host.prepend(nav);
  const back = control(nav, "心迹", "chevron-left", "mt-reader-back", true);
  back.setAttribute("aria-label", "回到心迹工作区");
  back.title = "回到心迹工作区";
  back.addEventListener("click", () => void plugin.openJournal());
  nav.createSpan({ cls: "mt-reader-kind", text: location.kind + (location.partial ? " · 预览" : "") });
  const tools = nav.createDiv({ cls: "mt-reader-tools" });
  if (location.date) {
    const entries = collectMetrics(plugin.app).entries;
    const { previous, next } = neighboringDays(entries, location.date);
    for (const [target, label, icon] of [[previous, "上一篇日记", "chevron-left"], [next, "下一篇日记", "chevron-right"]]) {
      const button = control(tools, target ? label + " · " + target : label, icon, "mt-reader-step");
      button.disabled = !target || location.editing === true;
      const path = target && entries.find(entry => entry.date === target)?.filePath;
      if (path && location.readTitle && plugin.isPrivacyUnlocked()) {
        void location.readTitle(path).then(title => {
          if (!title || !button.isConnected || !plugin.isPrivacyUnlocked()) return;
          button.title = `${label} · ${target} · ${title}`;
          button.setAttribute("aria-label", button.title);
        }).catch(() => { /* The date remains usable if the neighboring note cannot be parsed. */ });
      }
      button.addEventListener("click", () => {
        if (target && button.isConnected && !button.disabled && plugin.isPrivacyUnlocked()) void plugin.openJournalDate(target, location.reader);
      });
    }
  }
  if (location.kind === "日记" && location.date && plugin.openQuickEntry) {
    const day = location.date;
    const quick = control(tools, "补一笔", "pen-line", "mt-reader-quick", true);
    quick.disabled = !!location.editing;
    quick.addEventListener("click", () => plugin.openQuickEntry(day, location.readerPath));
  }
  if (location.ratings) {
    const { label, open } = location.ratings;
    const button = control(tools, label, "activity", "mt-reader-ratings", true);
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () => {
      if (button.isConnected && plugin.isPrivacyUnlocked()) open();
    });
  }
  if (location.seeing) {
    location.seeing.removeClass("mod-cta");
    location.seeing.addClass("mt-reader-continue");
    tools.append(location.seeing);
  }
  // Existing period chapters include optional sections without a heading.
  // Reuse their actual destinations so the menu follows the saved report.
  const contents = host.querySelector<HTMLElement>(".mind-trace-period-contents");
  const chapters = Array.from(contents?.querySelectorAll<HTMLButtonElement>("nav button") ?? []);
  if (contents && chapters.length) contents.hidden = true;
  const extraSections = () => sections(host).filter(item => !chapters.length ||
    !item.closest(".mind-trace-weekly-story-chapter, .mind-trace-weekly-story-handoff, .mind-trace-report-story h2"));
  if (chapters.length || extraSections().length) {
    const index = control(tools, "目录", "list", "mt-reader-index", true);
    index.setAttribute("aria-haspopup", "menu");
    index.addEventListener("click", () => {
      if (!plugin.isPrivacyUnlocked()) return;
      const toggle = nav.querySelector<HTMLButtonElement>(".mt-reader-toggle");
      if (toggle?.getAttribute("aria-expanded") === "true") toggle.click();
      const menu = new Menu();
      const go = (el: HTMLElement) => {
        if (!el.isConnected || !plugin.isPrivacyUnlocked()) return;
        if (el.classList.contains("mt-notes-tab")) el.click();
        for (let ancestor: HTMLElement | null = el; ancestor && ancestor !== host; ancestor = ancestor.parentElement) {
          if (ancestor.tagName === "DETAILS") (ancestor as HTMLDetailsElement).open = true;
        }
        if (!el.hasAttribute("tabindex") && el.tagName !== "SUMMARY") el.tabIndex = -1;
        el.focus({ preventScroll: true });
        (el === back ? host : el).scrollIntoView({ block: "start", behavior: "instant" });
      };
      const start = location.journalTitle ? "回到开头 · " + location.journalTitle : "回到开头";
      menu.addItem(item => item.setTitle(start).setIcon("arrow-up").onClick(() => go(back)));
      for (const chapter of chapters) {
        menu.addItem(item => item.setTitle(chapter.textContent.trim()).onClick(() => {
          if (chapter.isConnected && plugin.isPrivacyUnlocked()) chapter.click();
        }));
      }
      for (const part of extraSections()) {
        const label = part.textContent.trim().replace(/\s+/g, " ");
        menu.addItem(item => item.setTitle(label).onClick(() => go(part)));
      }
      const rect = index.getBoundingClientRect();
      menu.showAtPosition({ x: rect.left, y: rect.bottom }, host.ownerDocument);
    });
  }
  if (actions?.querySelector("button")) {
    const toggle = control(tools, "更多" + location.kind + "操作", "ellipsis", "mt-reader-toggle");
    actions.addClass("mt-reader-action-list");
    actions.id = "mt-reader-actions-" + crypto.randomUUID();
    toggle.setAttribute("aria-controls", actions.id);
    nav.append(actions);
    const reveal = (expanded: boolean) => {
      toggle.setAttribute("aria-expanded", String(expanded));
      actions.hidden = !expanded;
    };
    reveal(false);
    toggle.addEventListener("click", () => reveal(actions.hidden));
    nav.addEventListener("keydown", event => {
      if (event.key !== "Escape" || actions.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      reveal(false);
      toggle.focus();
    });
  }
}
