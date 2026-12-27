import { setIcon } from "obsidian";

// One small drawing for local reads and the longer pause between questions.
// The label lives outside the SVG so progress updates keep the boat in place.
export function waitingBoat(pause: HTMLElement) {
  const art = pause.createSvg("svg", { cls: "mt-wait-landscape", attr: {
    viewBox: "0 0 74 38", fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round",
    "aria-hidden": "true"
  } });
  art.createSvg("path", { cls: "mt-wait-ripples", attr: {
    d: "M1 28h17m27 0h26M9 33h24m4 0h20m-31 4h15", stroke: "currentColor", "stroke-width": 1.4
  } });
  const boat = art.createSvg("g", { cls: "mt-wait-boat" });
  boat.createSvg("path", { attr: { d: "M34 2C26 8 21 14 20 20h14Z", fill: "currentColor" } });
  boat.createSvg("path", { attr: { d: "M37 7v13h10q-1-5-10-13", fill: "currentColor", opacity: .54 } });
  boat.createSvg("path", { attr: { d: "M15 22q18 3 38-1l-8 8H23Z", fill: "currentColor" } });
}

export function readingStatus(host: HTMLElement, text: string, inline = false) {
  const row = host.createDiv({ cls: "mt-reading-status" + (inline ? " is-inline" : ""),
    attr: { role: "status", "aria-live": "polite", "aria-atomic": "true" } });
  if (row.createSvg) waitingBoat(row);
  return row.createSpan({ cls: "mt-status-copy", text });
}

type Action = { text: string; icon: string; run: () => void | Promise<void> };
type Problem = {
  title: string;
  hint?: string;
  error?: unknown;
  inline?: boolean;
  retry?: Action["run"];
  actions?: Action[];
};

// Keep technical details available without turning a file path or server
// response into the heading. Never render the diagnostic as Markdown.
export function problemMessage(error: unknown) {
  // A pop-out window may supply an Error from another JS realm.
  if (typeof error === "string") return error.trim();
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message.trim();
  return "";
}

export function problemSummary(error: unknown, fallback: string) {
  const message = problemMessage(error);
  if (!message || message.length > 96 || !/[\u4e00-\u9fff]/.test(message) ||
    /[\r\n{}<>]|(?:https?:\/\/|\b(?:Error|E[A-Z]{3,}):|\/Users\/)/.test(message)) return fallback;
  return message;
}

export function problemDetails(host: HTMLElement, error: unknown) {
  const message = problemMessage(error);
  if (!message) return;
  const details = host.createEl("details", { cls: "mt-problem-details" });
  details.createEl("summary", { text: "错误详情" });
  details.createEl("p", { text: message });
}

export function readingProblem(host: HTMLElement, options: Problem) {
  const block = host.createDiv({ cls: "mt-reading-problem" + (options.inline ? " is-inline" : "") });
  const line = block.createDiv({ cls: "mt-problem-message", attr: { role: "alert" } });
  setIcon(line.createSpan({ attr: { "aria-hidden": "true" } }), "circle-alert");
  line.createEl("strong", { text: options.title });
  if (options.hint) line.createEl("p", { text: options.hint });
  const actions = block.createDiv({ cls: "mt-problem-actions" });
  const add = ({ text, icon, run }: Action) => {
    const button = actions.createEl("button", { cls: "mt-feedback-action", attr: { type: "button" } });
    setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), icon);
    button.createSpan({ text });
    const perform = async () => {
      if (!button.isConnected || button.disabled) return;
      button.disabled = true;
      try {
        await run();
      } catch (error) {
        if (!block.isConnected) return;
        block.querySelector(".mt-problem-details")?.remove();
        problemDetails(block, error);
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    };
    button.addEventListener("click", () => void perform());
  };
  if (options.retry) add({ text: "重试", icon: "refresh-cw", run: options.retry });
  for (const action of options.actions ?? []) add(action);
  const diagnostic = problemMessage(options.error);
  if (diagnostic && diagnostic !== options.title && diagnostic !== options.hint) problemDetails(block, diagnostic);
  return actions;
}

export function fileProblem(host: HTMLElement, kind: string, error: unknown, openSource: Action["run"], extra: Action[] = []) {
  readingProblem(host, {
    title: kind + "暂时无法显示",
    hint: "原文件没有改动，可以打开 Markdown 原文查看。",
    error, actions: [{ text: "打开 Markdown 原文", icon: "file-text", run: openSource }, ...extra]
  });
}
