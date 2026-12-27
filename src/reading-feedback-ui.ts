import { Menu, Notice, setIcon } from "obsidian";
import { feedbackRule, readingGroupId, type QuietRule, type ReadingRef } from "./reading-feedback";

type Options = {
  id?: string; includeSkip?: boolean; onDone?: () => void; onUndo?: () => void;
  onlyFirst?: boolean; label?: string;
};

export function readingOptions(parent: HTMLElement, plugin, sources: ReadingRef[], options: Options = {}) {
  if (!plugin.setReadingRule || !sources.length) return;
  const button = parent.createEl("button", { cls: "mt-reading-options", attr: {
    type: "button", "aria-label": options.label ?? "调整这次回望", "aria-haspopup": "menu", title: "调整这次回望"
  } });
  setIcon(button, "ellipsis");
  const alive = () => !plugin.unloading && plugin.isPrivacyUnlocked();
  async function save(rule: QuietRule | null) {
    if (!alive() || button.disabled || !button.isConnected) return;
    button.disabled = true;
    const id = options.id ?? readingGroupId(sources);
    const apply = (enabled: boolean) => rule ? plugin.setReadingRule(rule, enabled) : plugin.setConnectionHidden(id, enabled);
    try {
      await apply(true);
      if (!alive()) return;
      options.onDone?.();
      const message = createFragment();
      message.createSpan({ text: !rule ? "已略过这次回望　" : rule.action === "apart" ? "这两段将不再放在一起　" : "已暂停主动提起这件事　" });
      const undo = message.createEl("button", { text: "撤销", attr: { type: "button" } });
      const notice = new Notice(message, 7500);
      undo.addEventListener("click", () => {
        notice.hide();
        if (alive()) void apply(false).then(() => {
          if (alive()) options.onUndo?.();
        }).catch(() => new Notice("暂时无法恢复，请在设置的「记忆」中重试。"));
      });
    } catch {
      if (alive()) new Notice("未能保存回望偏好，请稍后重试。");
    } finally { button.disabled = false; }
  }
  button.addEventListener("click", () => {
    if (!alive()) return;
    const menu = new Menu().setUseNativeMenu(false);
    const item = (label: string, icon: string, rule: QuietRule | null) => {
      menu.addItem(i => i.setTitle(label).setIcon(icon).onClick(() => void save(rule)));
    };
    if (options.includeSkip !== false) item("略过这次", "skip-forward", null);
    for (const [i, a] of sources.entries()) for (const b of sources.slice(i + 1)) {
      if (a.eventId === b.eventId) continue;
      item(sources.length === 2 ? "这两件事无关" : a.date + " 和 " + b.date + " 无关", "unlink", feedbackRule("apart", [a, b]));
    }
    if (sources.length > 1) menu.addSeparator();
    for (const ref of options.onlyFirst ? [sources[0]] : sources) {
      item(options.onlyFirst || sources.length === 1 ? "这件事先别提" : "先别提 " + ref.date + " 的这件事", "bell-off", feedbackRule("pause", [ref]));
    }
    const rect = button.getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom }, button.ownerDocument);
  });
  return button;
}
