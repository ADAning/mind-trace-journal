import { type Modal, Platform, setIcon } from "obsidian";

/** Keep a single paper surface and one keyboard path in both writing dialogs. */
export function writingDialog(modal: Modal, title: string, icon: string, lines: boolean) {
  modal.modalEl.addClass("mt-native-dialog", "mt-quick-modal");
  modal.modalEl.toggleClass("mt-ruled", lines);
  modal.setTitle(title);
  const mark = modal.titleEl.createSpan({ cls: "mt-note-mark", attr: { "aria-hidden": "true" } });
  setIcon(mark, icon);
  modal.titleEl.prepend(mark);
  return modal.contentEl;
}

export function writingField(root: HTMLElement, label: string, value = "") {
  const paper = root.createDiv({ cls: "mt-note-paper" });
  const field = paper.createEl("textarea", { attr: {
    rows: "5", "aria-label": label, "aria-keyshortcuts": "Control+Enter Meta+Enter"
  } });
  field.value = value;
  return field;
}

export function writingActions(modal: Modal, input: HTMLTextAreaElement, label: string, save: () => void) {
  const actions = modal.contentEl.createDiv({ cls: "mt-quick-actions" });
  const cancel = actions.createEl("button", { text: "取消", attr: { type: "button" } });
  const submit = actions.createEl("button", { cls: "mod-cta", text: label, attr: {
    type: "button", "aria-keyshortcuts": "Control+Enter Meta+Enter"
  } });
  if (!Platform.isMobile) submit.dataset.shortcut = Platform.isMacOS ? "⌘ ↵" : "Ctrl ↵";
  cancel.addEventListener("click", () => modal.close());
  submit.addEventListener("click", save);
  input.addEventListener("keydown", event => {
    if (event.isComposing || event.defaultPrevented || event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    save();
  });
  modal.scope.register(["Mod"], "Enter", event => {
    if (!event.isComposing && !event.defaultPrevented && !modal.contentEl.querySelector(".mt-record-calendar")) save();
    return false;
  });
  // Obsidian will otherwise move focus to the first header control.
  input.ownerDocument.defaultView?.requestAnimationFrame(() => {
    if (input.isConnected) input.focus({ preventScroll: true });
  });
  return { actions, cancel, submit };
}
