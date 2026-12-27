import { Menu, setIcon } from "obsidian";
import { cleanJournalTitle, type ReadingChange } from "./journal-reading";
import { overlaps, resolveHighlights, sameHighlight, selectionChange, type Highlight, type HighlightState, type SavedHighlight } from "./reading-highlights";
import { showMindTraceNotice } from "./runtime-preamble";

type Save = (change: ReadingChange) => Promise<void>;

export function renderReadingTitle(header: HTMLElement, text: string, save?: Save) {
  const heading = header.createEl("h2", { cls: "mt-day-title" });
  if (!save) {
    heading.setText(text);
    return;
  }
  const button = heading.createEl("button", { attr: { type: "button", title: "修改日记标题", "aria-label": "修改日记标题，" + text } });
  button.createSpan({ text });
  setIcon(button.createSpan({ cls: "mt-title-pencil", attr: { "aria-hidden": "true" } }), "pencil");
  button.addEventListener("click", () => {
    const form = header.createEl("form", { cls: "mt-title-form" });
    heading.hidden = true;
    const field = form.createEl("input", { attr: { type: "text", "aria-label": "日记标题", maxlength: "60", required: "" } });
    field.value = text;
    const accept = form.createEl("button", { attr: { type: "submit", "aria-label": "保存标题", title: "保存标题" } });
    setIcon(accept, "check");
    const cancel = form.createEl("button", { attr: { type: "button", "aria-label": "取消修改标题", title: "取消" } });
    setIcon(cancel, "x");
    const close = () => {
      form.remove();
      heading.hidden = false;
      button.focus({ preventScroll: true });
    };
    cancel.addEventListener("click", close);
    field.addEventListener("keydown", event => {
      if (event.key === "Escape" && !event.isComposing && !field.disabled) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (field.disabled) return;
      const title = cleanJournalTitle(field.value);
      if (!title || title.length > 60) {
        showMindTraceNotice("请写一个 60 字以内的标题");
        field.focus();
        return;
      }
      field.disabled = accept.disabled = cancel.disabled = true;
      void save({ title }).then(() => {
        if (form.isConnected) close();
      }).catch(error => {
        field.disabled = accept.disabled = cancel.disabled = false;
        showMindTraceNotice(error.message);
        field.focus();
      });
    });
    field.focus({ preventScroll: true });
    field.select();
  });
}

/** Apply a decoration inside the existing text nodes. A sentence may
 * cross several event links or a personal highlight without replacing them. */
export function wrapReadingRanges<T extends { start: number; text: string }>(
  reader: HTMLElement, items: T[], decorate: (span: HTMLElement, item: T, index: number) => void
) {
  if (!items.length) return;
  const doc = reader.ownerDocument;
  const walker = doc.createTreeWalker(reader, 4 /* SHOW_TEXT */);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  let offset = 0;
  for (const node of nodes) {
    const end = offset + node.length;
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      const from = Math.max(offset, item.start);
      const to = Math.min(end, item.start + item.text.length);
      if (from >= to || to - offset > node.length) continue;
      const middle = from === offset ? node : node.splitText(from - offset);
      if (to < end && to - from < middle.length) middle.splitText(to - from);
      const span = doc.defaultView.createSpan();
      decorate(span, item, i);
      middle.replaceWith(span);
      span.append(middle);
    }
    offset = end;
  }
}

function selectedQuote(reader: HTMLElement): Highlight | null {
  const doc = reader.ownerDocument;
  const selection = doc.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!reader.contains(range.commonAncestorContainer)) return null;
  const before = doc.createRange();
  before.selectNodeContents(reader);
  before.setEnd(range.startContainer, range.startOffset);
  const text = range.toString();
  const start = before.toString().length;
  return text.trim() && reader.textContent.startsWith(text, start) ? { start, text } : null;
}

type Write = (lines: SavedHighlight[], undoLabel?: string) => void;
const pendingFocus = new WeakMap<HTMLElement, (line: Highlight, index: number) => boolean>();
export function focusPendingHighlight(reader: HTMLElement, focus: Highlight & { index: number }) {
  return pendingFocus.get(reader)?.(focus, focus.index) ?? false;
}

function mountPending(reader: HTMLElement, state: HighlightState, write: Write) {
  const { pending, kept } = state;
  const panel = reader.parentElement.createEl("details", { cls: "mt-reader-pending" });
  reader.before(panel);
  panel.createEl("summary", { text: pending.length + " 条划线待定位" });
  let chosen = -1;
  const replace = (quote: Highlight) => {
    if (!pending[chosen] || !panel.open) return;
    if (kept.some(line => overlaps(line, quote))) {
      showMindTraceNotice("选中的位置已有划线，请重新选一段文字");
      return;
    }
    write([...kept, quote, ...pending.filter((_, index) => chosen !== index)], "已重新定位划线");
  };
  const options = pending.map((line, index) => {
    const row = panel.createDiv({ cls: "mt-pending-choice" });
    row.createEl("p", { text: line.text });
    const controls = row.createDiv();
    const button = (label: string) => controls.createEl("button", { text: label, attr: { type: "button" } });
    const choose = button("重新定位");
    const use = button("使用所选文字");
    use.hidden = true;
    use.addEventListener("mousedown", event => event.preventDefault());
    use.addEventListener("click", () => {
      const selection = selectedQuote(reader);
      if (selection) replace(selection);
      else showMindTraceNotice("请先在这篇日记的正文里选中新的文字");
    });
    const remove = button("移除");
    remove.addEventListener("click", () => write([...kept, ...pending.filter((_, i) => i !== index)], "已移除 1 条待定位划线"));
    const hint = row.createEl("p", { cls: "mt-relocate-help", text: "选中正文里的新文字，右键选「定位到这里」，或点「使用所选文字」。" });
    hint.hidden = true;
    choose.addEventListener("click", () => select(chosen === index ? -1 : index));
    return { choose, use, hint, remove };
  });
  function select(index: number) {
    chosen = index;
    options.forEach(({ choose, use, hint, remove }, i) => {
      choose.setText(i === index ? "取消定位" : "重新定位");
      choose.setAttribute("aria-pressed", String(i === index));
      hint.hidden = use.hidden = i !== index;
      remove.hidden = i === index;
    });
  }
  panel.addEventListener("toggle", () => { if (!panel.open) select(-1); });
  pendingFocus.set(reader, (line, index) => {
    if (!sameHighlight(pending[index], line)) return false;
    panel.open = true;
    select(index);
    options[index].choose.focus({ preventScroll: true });
    options[index].choose.scrollIntoView({ block: "center" });
    return true;
  });
  return (menu: Menu, quote: Highlight) => {
    if (panel.open && chosen >= 0) {
      menu.addItem(item => item.setTitle("定位到这里").setIcon("map-pin").onClick(() => replace(quote)));
    }
  };
}

export function mountReadingHighlights(reader: HTMLElement, saved: unknown, save?: Save) {
  const doc = reader.ownerDocument;
  const state = resolveHighlights(saved, reader.textContent);
  const { kept, pending } = state;
  wrapReadingRanges(reader, kept, (span, item, i) => {
    span.className = "mt-kept-line";
    span.dataset.highlight = String(i);
    span.dataset.highlightStart = String(item.start);
    span.title = "右键取消划线";
  });
  if (!save) return;
  const write: Write = (highlights, undoLabel) => void save({ highlights, undoLabel }).catch(error => showMindTraceNotice(error.message));
  const attach = pending.length ? mountPending(reader, state, write) : null;
  reader.addEventListener("contextmenu", event => {
    const quote = selectedQuote(reader);
    const hit = (event.target as Element).closest<HTMLElement>(".mt-kept-line");
    if (!quote && !hit) return;
    const menu = new Menu().setUseNativeMenu(false);
    if (quote) {
      const selected = doc.getSelection().toString();
      const { touched, replace, remove } = selectionChange(state, quote);
      menu.addItem(item => item.setTitle("复制").setIcon("copy").onClick(() =>
        void doc.defaultView.navigator.clipboard.writeText(selected).catch(() => showMindTraceNotice("无法复制所选文字"))));
      attach?.(menu, quote);
      if (!touched.length) {
        menu.addItem(item => item.setTitle("划线收藏").setIcon("highlighter").onClick(() => write(replace)));
      } else {
        if (touched.length === 1 && !sameHighlight(touched[0], quote)) {
          menu.addItem(item => item.setTitle("调整划线到所选范围").setIcon("highlighter").onClick(() => write(replace, "已调整划线范围")));
        }
        const label = touched.length === 1 ? "取消划线" : "取消 " + touched.length + " 条划线";
        menu.addItem(item => item.setTitle(label).setIcon("eraser").onClick(() => write(remove, "已取消 " + touched.length + " 条划线")));
      }
    } else {
      menu.addItem(item => item.setTitle("取消划线").setIcon("eraser").onClick(() =>
        write([...kept.filter((_, i) => i !== Number(hit.dataset.highlight)), ...pending], "已取消 1 条划线")));
    }
    event.preventDefault();
    event.stopPropagation();
    menu.showAtMouseEvent(event);
  });
}
