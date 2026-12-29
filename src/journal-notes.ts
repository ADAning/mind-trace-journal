import { setIcon } from "obsidian";
import {
  EVENT_STATUS_LABELS, EVENT_TRACE_CERTAINTY_LABELS, EVENT_TRACE_KIND_LABELS, EVENT_TRACE_LAYER_LABELS, EVENT_TYPE_LABELS
} from "./conversation";
import { eventIndexLabels } from "./journal-event-index";
import { linkJournalEvents } from "./journal-folio";

type Facet = { category: string; summary: string };
type Fields = { category: HTMLInputElement; summary: HTMLTextAreaElement };
type JournalEvent = {
  title: string; summary?: string; type?: string; id?: string; status?: string;
  traces?: { text: string; kind: string; layer: string; certainty: string; evidence?: string }[];
  arguments?: { label: string; entity: { name: string } }[];
  relations?: { subject: { name: string }; label: string; object: { name: string } }[];
};
type NotesOptions = {
  facets: Facet[];
  fields?: Fields[];
  events: JournalEvent[];
  error?: string;
  renderFallback?: (host: HTMLElement) => void;
  editSaved?: (index: number | null) => void;
  onEventProgress?: (host: HTMLElement, event: JournalEvent, index: number) => void;
  editDraft?: (host: HTMLElement, index: number | null, finish: (events?: JournalEvent[]) => void) => void;
  resumeDraft?: boolean;
  refreshDraft?: () => void;
  preview?: () => void;
};

function icon(parent: HTMLElement, name: string) {
  setIcon(parent.createSpan({ cls: "mt-folio-icon", attr: { "aria-hidden": "true" } }), name);
}

function control(parent: HTMLElement, cls: string, text: string, glyph?: string) {
  const el = parent.createEl("button", { cls: "mt-note-control " + cls, attr: { type: "button" } });
  if (glyph) icon(el, glyph);
  if (text) el.createSpan({ text });
  return el;
}

function disclosure(parent: HTMLElement, label: string, target: HTMLElement,
  { close = "收起", preview }: { close?: string; preview?: HTMLElement } = {}) {
  const el = control(parent, "mt-note-disclose", label);
  icon(el, "chevron-down");
  target.id = "mt-extra-" + crypto.randomUUID();
  el.setAttribute("aria-controls", target.id);
  const toggle = (open: boolean) => {
    target.hidden = !open;
    if (preview) preview.hidden = open;
    el.setAttribute("aria-expanded", String(open));
    el.firstElementChild.setText(open ? close : label);
  };
  el.addEventListener("click", () => toggle(target.hidden));
  toggle(false);
  return { el, toggle };
}

const subjectIcons: [RegExp, string][] = [
  [/未解决|未决|待定|待办|待确认|悬而未决|尚未|还没|挂念/, "bookmark"],
  [/身体|健康|运动|休息|睡眠/, "leaf"], [/家人|家庭|人际|关系|朋友|社交|陪伴/, "users"],
  [/心情|情绪|感受|情感|心境/, "heart"], [/生活|日常|饮食/, "coffee"],
  [/工作|项目|事业|职业/, "briefcase"], [/学习|阅读|成长/, "book-open"], [/出行|旅行|散步/, "footprints"]
];

export function facetIcon(category: string) {
  return subjectIcons.find(([match]) => match.test(category))?.[1] ?? "feather";
}

export function eventStatus(status?: string): string {
  return status && status !== "occurred" ? EVENT_STATUS_LABELS[status] ?? status : "";
}

// The preview and reader share their typeset rows. Only the preview owns
// editable fields, and these remain the source for validation and saving.
function renderFacets(panel: HTMLElement, tools: HTMLElement, options: NotesOptions, emptied: () => void) {
  const fields = options.fields;
  const edit = fields ? control(tools, "mt-note-edit-facets", "修改切片", "pencil") : null;
  const list = panel.createDiv({ cls: "mt-facets", attr: { role: "list" } });
  const sync = new Map<Fields, () => void>();
  const editing = (open: boolean) => {
    panel.classList.toggle("is-editing", open);
    const label = open ? "完成修改" : "修改切片";
    edit.lastElementChild.setText(label);
    edit.setAttribute("aria-label", label);
    setIcon(edit.firstElementChild as HTMLElement, open ? "check" : "pencil");
    edit.setAttribute("aria-expanded", String(open));
    if (!open) sync.forEach(update => update());
  };
  options.facets.forEach((facet, i) => {
    const row = list.createDiv({ cls: "mt-facet", attr: { role: "listitem" } });
    const name = row.createDiv({ cls: "mt-facet-name" });
    const body = row.createDiv({ cls: "mt-facet-copy" });
    const paint = (category: string, summary: string) => {
      const symbol = facetIcon(category);
      name.empty();
      name.toggleClass("is-pending", symbol === "bookmark");
      icon(name, symbol);
      name.createSpan({ text: category || "未填写" });
      body.setText(summary || "未填写");
    };
    paint(facet.category, facet.summary);
    if (!fields) return;
    const form = row.createDiv({ cls: "mt-facet-fields" });
    const category = form.createEl("input", { attr: {
      type: "text", value: facet.category, maxlength: "12", "aria-label": `切片 ${i + 1} 类别`
    } });
    const summary = form.createEl("textarea", { text: facet.summary, attr: { rows: "2", "aria-label": `切片 ${i + 1} 内容` } });
    const binding = { category, summary };
    fields.push(binding);
    sync.set(binding, () => paint(category.value.trim(), summary.value.trim()));
    const remove = control(form, "mt-note-remove", "移除");
    remove.setAttribute("aria-label", "移除切片 " + facet.category);
    remove.addEventListener("click", () => {
      const index = fields.indexOf(binding);
      if (index < 0) return;
      fields.splice(index, 1);
      sync.delete(binding);
      row.remove();
      if (!fields.length) emptied();
      else fields[Math.min(index, fields.length - 1)].category.focus();
    });
  });
  if (!edit) return;
  editing(false);
  edit.addEventListener("click", () => {
    const open = !panel.classList.contains("is-editing");
    editing(open);
    if (open) fields[0]?.category.focus({ preventScroll: true });
  });
  panel.addEventListener("mt-reveal-field", () => editing(true));
}

// A reflection is sometimes copied verbatim to the end of the summary.
// Only move intact sentences into the reading margin. Keep partial matches,
// attribution, uncertainty and the original event used by the editor/index.
export function eventReadingSummary(summary: string, traces: readonly { text: string }[]) {
  const sentence = (text: string) => text.trim().replace(/([^…。．.])[。．.]$/u, "$1").trimEnd();
  const remaining = traces.map(t => sentence(t.text)).filter(Boolean).sort((a, b) => b.length - a.length);
  let result = summary.trim();
  while (remaining.length) {
    const body = sentence(result);
    const match = remaining.findIndex(text => {
      if (!body.endsWith(text)) return false;
      const before = body.slice(0, -text.length);
      return !before || /(?:[。！？!?][”’」』"]?\s*|\.\s+)$/u.test(before);
    });
    if (match < 0) break;
    result = body.slice(0, -remaining[match].length).trimEnd();
    remaining.splice(match, 1);
  }
  return result;
}

function renderDetail(host: HTMLElement, item: JournalEvent, index: number, options: NotesOptions) {
  host.empty();
  const heading = host.createDiv({ cls: "mt-note-heading", attr: { "aria-live": "polite" } });
  heading.createEl("h3", { text: item.title });
  const status = eventStatus(item.status);
  if (status) heading.createSpan({ cls: "mt-note-status", text: status });
  const traces = item.traces ?? [];
  const copy = eventReadingSummary(item.summary ?? "", traces);
  if (copy && copy !== item.title.trim()) host.createEl("p", { cls: "mt-note-summary", text: copy });
  for (const trace of traces) {
    const row = host.createDiv({ cls: "mt-note-trace" });
    const line = row.createDiv({ cls: "mt-note-line" });
    const kind = EVENT_TRACE_KIND_LABELS[trace.kind] ?? "线索";
    line.createEl("strong", { text: kind });
    const words = row.createDiv({ cls: "mt-note-words", attr: { "aria-live": "polite", "aria-atomic": "true" } });
    const text = trace.text.trim();
    const evidence = trace.evidence?.trim();
    const preview = text && text !== evidence ? words.createEl("p", { text }) : null;
    const meta = [EVENT_TRACE_LAYER_LABELS[trace.layer], EVENT_TRACE_CERTAINTY_LABELS[trace.certainty]].filter(Boolean).join(" · ");
    if (evidence) {
      const quote = words.createEl("blockquote");
      quote.createEl("p", { text: evidence });
      if (meta) quote.createEl("footer", { text: meta });
      if (preview) {
        const { el } = disclosure(line, "原话", quote, { preview });
        el.setAttribute("aria-description", kind + "的原话");
      }
    } else if (meta) {
      words.createEl("small", { text: meta });
    }
  }
  const facts = (item.arguments ?? []).filter(a => a.entity?.name);
  const links = (item.relations ?? []).filter(r => r.subject?.name && r.object?.name);
  if (!facts.length && !links.length && !options.onEventProgress) return;
  const footer = host.createDiv({ cls: "mt-note-footer" });
  if (facts.length || links.length) renderRelated(footer, facts, links);
  options.onEventProgress?.(footer, item, index);
}

function renderRelated(footer: HTMLElement, facts: JournalEvent["arguments"], links: JournalEvent["relations"]) {
  const details = footer.createEl("details", { cls: "mt-note-related" });
  const summary = details.createEl("summary", { text: "人物与关联" });
  icon(summary, "chevron-down");
  if (facts.length) {
    const pairs = details.createDiv({ cls: "mt-note-pairs" });
    for (const fact of facts) {
      const pair = pairs.createSpan();
      pair.createSpan({ text: fact.label || "相关" });
      pair.createEl("strong", { text: fact.entity.name });
    }
  }
  for (const r of links) details.createEl("p", { text: `${r.subject.name} ${r.label} ${r.object.name}` });
}

function scrollToNote(el: HTMLElement) {
  const win = el.ownerDocument.defaultView;
  el.scrollIntoView({ block: "start", behavior: win.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}

function passages(reader: HTMLElement | null, index: number) {
  if (!reader) return [];
  const hits = Array.from(reader.querySelectorAll<HTMLElement>(`[data-mt-events~="${index}"]`));
  return hits.length ? hits : Array.from(reader.querySelectorAll<HTMLElement>(`mark[data-evidence-event-index="${index}"]`));
}

// A single index moves between the margin and this pane's picker. Hover
// remains transient. Only explicit navigation changes the selected event.
export function mountJournalNotes(surface: HTMLElement, options: NotesOptions) {
  const { events, facets } = options;
  const root = surface.createEl("section", { cls: "mt-notes", attr: { "aria-label": "日记补充内容" } });
  const bar = root.createDiv({ cls: "mt-notes-bar" });
  const tabs = bar.createDiv({ cls: "mt-notes-tabs", attr: { role: "tablist", "aria-label": "日记补充内容" } });
  const tools = bar.createDiv({ cls: "mt-notes-tools" });
  const panels = root.createDiv({ cls: "mt-notes-panels" });
  const makeTab = (label: string, cls: string) => {
    const tab = control(tabs, "mt-notes-tab", label);
    const id = "mt-note-" + crypto.randomUUID();
    tab.id = id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", id + "-panel");
    const panel = panels.createDiv({ cls, attr: { id: id + "-panel", role: "tabpanel", "aria-labelledby": id } });
    return { tab, panel };
  };
  const slices = makeTab("生活切片", "mt-notes-facets");
  const event = makeTab("事件详情", "mt-notes-event");
  slices.tab.hidden = facets.length === 0;
  let active = !slices.tab.hidden && !options.error && !options.renderFallback ? slices : event;
  let index = 0;
  const fold = disclosure(bar, "展开", panels);
  const pager = event.panel.createDiv({ cls: "mt-note-pager" });
  const step = pager.createDiv({ cls: "mt-note-step" });
  const previous = control(step, "mt-note-arrow", "", "chevron-left");
  previous.setAttribute("aria-label", "上一件");
  const count = step.createSpan();
  const next = control(step, "mt-note-arrow", "", "chevron-right");
  next.setAttribute("aria-label", "下一件");
  const picker = event.panel.createDiv({ cls: "mt-notes-picker" });
  const choose = disclosure(pager, "全部事件", picker, { close: "关闭列表" });
  const locate = control(pager, "mt-note-locate", "对应正文", "book-open");
  const detail = event.panel.createDiv({ cls: "mt-note-detail" });
  const empty = event.panel.createDiv({ cls: "mt-notes-empty" });
  const catalog = picker.createEl("section", { cls: "mt-day-events" });
  const title = catalog.createDiv({ cls: "mt-margin-heading" });
  title.createEl("strong", { text: "这一天的事" });
  const list = catalog.createEl("ol", { attr: { "aria-label": "这一天的事" } });
  let buttons: HTMLButtonElement[] = [];
  let labels: string[] = [];
  const reader = () => surface.querySelector<HTMLElement>(".mind-trace-saved-diary");
  const selected = () => buttons.forEach((button, i) => {
    if (active === event && !panels.hidden && index === i) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  });
  const select = (page: typeof active) => {
    active = page;
    for (const { tab, panel } of [slices, event]) {
      const on = tab === active.tab;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      panel.hidden = !on;
    }
    tools.hidden = active !== slices;
    fold.toggle(true);
    choose.toggle(false);
    selected();
  };
  fold.el.addEventListener("click", () => {
    tools.hidden = active !== slices || panels.hidden;
    selected();
  });
  for (const page of [slices, event]) {
    page.tab.addEventListener("click", () => select(page));
    page.tab.addEventListener("keydown", e => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const first = e.key === "Home" || (e.key !== "End" && page === event);
      select(first && !slices.tab.hidden ? slices : event);
      active.tab.focus();
    });
  }
  if (facets.length) {
    renderFacets(slices.panel, tools, options, () => {
      slices.tab.hidden = true;
      select(event);
      event.tab.focus();
    });
    slices.panel.addEventListener("mt-reveal-field", () => select(slices));
  }
  select(active);
  if (options.renderFallback) {
    pager.hidden = catalog.hidden = detail.hidden = true;
    options.renderFallback(empty);
    return root;
  }
  if (options.error) root.createDiv({ cls: "mt-note-error", text: options.error, attr: { role: "alert" } });
  const updateLocation = () => {
    const copy = reader();
    const matched = !copy || passages(copy, index).length > 0;
    locate.disabled = !matched;
    locate.lastElementChild.setText(matched ? "对应正文" : "正文未定位");
  };
  const show = (i: number) => {
    if (!events[i]) return;
    index = i;
    count.setText(`${i + 1} / ${events.length}`);
    previous.disabled = i === 0;
    next.disabled = i === events.length - 1;
    renderDetail(detail, events[index], index, options);
    updateLocation();
    selected();
  };
  const open = (i: number) => {
    if (!events[i]) return;
    select(event);
    show(i);
    const rect = bar.getBoundingClientRect();
    const view = surface.closest(".mt-journal-folio")?.parentElement?.closest(".mind-trace-view")?.getBoundingClientRect();
    const top = view?.top ?? 0;
    if (rect.top < top + 75 || rect.bottom > top + (view?.height ?? bar.ownerDocument.defaultView.innerHeight) * .55) scrollToNote(bar);
    if (catalog.parentElement === picker) choose.el.focus({ preventScroll: true });
    else event.tab.focus({ preventScroll: true });
  };
  previous.addEventListener("click", () => show(index - 1));
  next.addEventListener("click", () => show(index + 1));
  surface.addEventListener("mind-trace-select-event", (e: CustomEvent<{ index: number; focus?: boolean }>) => {
    if (e.detail.focus && !bar.hidden) open(e.detail.index);
  });
  locate.addEventListener("click", () => {
    if (!reader()) options.preview?.();
    const parts = passages(reader(), index);
    if (!parts.length) return;
    const win = surface.ownerDocument.defaultView;
    parts[0].scrollIntoView({ block: "center", behavior: win.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    parts.forEach(part => part.addClass("mt-event-located"));
    win.setTimeout(() => parts.forEach(part => part.removeClass("mt-event-located")), 2400);
  });

  const refresh = () => {
    const copy = reader();
    const matches = events.map((_, i) => passages(copy, i));
    if (copy || labels.length !== events.length) {
      labels = eventIndexLabels(events, matches.map(nodes => nodes.map(el => el.textContent).join("")));
    }
    list.empty();
    buttons = events.map((item, i) => {
      const button = list.createEl("li").createEl("button", { attr: {
        type: "button", "aria-label": item.title, "data-event-index": String(i), "data-event-id": item.id ?? "",
        "data-event-title": item.title, "data-event-summary": item.summary ?? "", "data-event-type": EVENT_TYPE_LABELS[item.type] ?? item.type ?? ""
      } });
      button.createSpan({ cls: "mt-event-label", text: labels[i] });
      const state = eventStatus(item.status);
      if (state) button.createSpan({ cls: "mt-note-status", text: state });
      icon(button, "chevron-right");
      button.addEventListener("click", () => open(i));
      return button;
    });
    linkJournalEvents(buttons, matches, copy, surface);
    selected();
    updateLocation();
  };
  const rebuild = () => {
    empty.empty();
    const none = !events.length;
    pager.hidden = detail.hidden = catalog.hidden = none;
    empty.hidden = !none;
    if (none) {
      empty.createEl("p", { text: "这一天还没有单独记录的事件。" });
      if (options.editSaved || options.editDraft) {
        control(empty, "mt-note-add", "补充事件", "plus").addEventListener("click", () => edit());
      }
    }
    if (!none) show(Math.min(index, events.length - 1));
  };
  const edit = (resume = false) => {
    const focus = active === event && events.length ? index : null;
    if (options.editSaved) return options.editSaved(focus);
    if (!options.editDraft) return;
    select(event);
    bar.hidden = panels.hidden = catalog.hidden = true;
    const host = root.createDiv({ cls: "mt-note-editor" });
    options.editDraft(host, focus, updated => {
      host.remove();
      bar.hidden = panels.hidden = false;
      if (updated) {
        events.splice(0, events.length, ...updated);
        labels = [];
        options.refreshDraft?.();
      }
      rebuild();
      event.tab.focus({ preventScroll: true });
      scrollToNote(bar);
    });
    if (!resume) scrollToNote(host);
  };
  if (options.editSaved || options.editDraft) {
    control(title, "mt-margin-link", "整理事件", "square-pen").addEventListener("click", () => edit());
  }
  surface.addEventListener("mt-proof-changed", refresh);
  refresh();
  rebuild();
  if (options.resumeDraft) edit(true);
  return root;
}
