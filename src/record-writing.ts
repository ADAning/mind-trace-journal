import { waitingBoat } from "./page-feedback";
import { setIcon, type Component } from "obsidian";

const states = [
  ["mood", "心情"], ["energy", "精力"], ["stress", "压力"]
] as const;
type Metric = typeof states[number][0];
export type WritingPreferences = { focus: boolean; outline: boolean };
export type FollowUpPause = { startedAt: number; skipped: boolean; skip: () => void };

const words = {
  mood: ["低落", "偏低", "平稳", "不错", "明亮"],
  energy: ["耗尽", "疲惫", "尚可", "充足", "充沛"],
  stress: ["松弛", "轻松", "适中", "偏高", "紧绷"]
};

export function ratingStateWord(key: Metric, score: number) {
  const word = words[key][score - 1];
  if (!word) throw new Error("评分必须为 1–5");
  return word;
}

// All three marks stay legible without colour. The mouth, sun and ripples
// change shape, including in themes which override the accent colours.
export function scorePath(key: Metric, score: number) {
  if (key === "mood") {
    const eyes = score === 5 ? "M7 10q1.5-2.5 3 0m4 0q1.5-2.5 3 0" : "M8.5 9.5v.6M15.5 9.5v.6";
    return "M12 2.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 0 0 0-19" + eyes +
      ["M8 16q4-5 8 0","M9 15q3-2 6 0","M9 14.5h6","M8.5 14q3.5 4 7 0","M7 13.5q5 7 10 0"][score - 1];
  }
  if (key === "energy") {
    if (score === 1) return "M19 15A8.5 8.5 0 0 1 9 4a8.5 8.5 0 1 0 10 11ZM17 3v5m-2.5-2.5h5";
    const y = 20 - score * 2;
    const rays = ["M12 11V8", "M12 9V6M5 12 3.5 10M19 12l1.5-2",
      "M12 4V2M6 6 4.5 4.5M18 6l1.5-1.5M4 12H2m20 0h-2",
      "M12 3.5V1M6 5.5 4.5 4M18 5.5 19.5 4M4 10H1.5m21 0H20M6 14.5 4.5 16m13.5-1.5 1.5 1.5"][score - 2];
    const sun = score <= 3 ? ["M7 18q5-7 10 0", "M7 18a5 5 0 0 1 10 0"][score - 2] :
      `M7 ${y}a5 5 0 1 1 10 0a5 5 0 1 1-10 0`;
    return "M2 19h20M8 22h8" + sun + rays;
  }
  const rise = .8 + (score - 1) * 1.5;
  return [7, 12, 17].map(y => `M2 ${y}q5 -${rise} 10 0t10 0`).join("");
}

function glyph(host: HTMLElement) {
  return host.createSvg("svg", { cls: "mt-state-glyph", attr: {
    viewBox: "0 0 24 24", stroke: "currentColor", fill: "none", "stroke-width": 1.8,
    "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true"
  } }).createSvg("path");
}

export function renderWritingRatings(container: HTMLElement, ratings: Record<Metric, number>, disabled: boolean, onChange: (key?: Metric) => void, proof = false) {
  // A separate form scopes radio names to this pane, even with two leaves open.
  const scales = container.createEl("form", { cls: "mt-record-scales", attr: { "aria-label": "状态自评" } });
  scales.addEventListener("submit", event => event.preventDefault());
  for (const [key, label] of states) {
    if (proof && ratings[key] == null) continue;
    const row = scales.createDiv({ cls: "mt-record-scale is-" + key, attr: { role: "radiogroup", "aria-label": label + "自评" } });
    const name = row.createSpan({ cls: "mt-record-metric" });
    const path = glyph(name);
    name.createSpan({ text: label });
    const stops = row.createDiv({ cls: "mt-record-stops" });
    const word = row.createSpan({ cls: "mt-record-word", attr: { "aria-hidden": "true" } });
    const caption = word.createSpan();
    const number = word.createEl("strong");
    const scale = word.createEl("small", { text: " / 5" });
    const show = (value: number) => {
      if (value == null) delete row.dataset.level;
      else row.dataset.level = String(value);
      caption.setText(value == null ? "" : ratingStateWord(key, value));
      number.setText(value == null ? "—" : String(value));
      scale.hidden = value == null;
      path.setAttribute("d", scorePath(key, value ?? 3));
      Array.from(stops.children).forEach((stop, i) => stop.classList.toggle("is-filled", i < value));
    };
    for (let score = 1; score <= 5; score++) {
      const description = `${label} ${score} 分 · ${ratingStateWord(key, score)}`;
      const stop = stops.createEl("label", { cls: "mt-record-stop", attr: { title: description } });
      const radio = stop.createEl("input", {
        attr: { type: "radio", name: "mt-rating-" + key, value: String(score), "aria-label": description }
      });
      radio.checked = ratings[key] === score;
      radio.disabled = disabled;
      stop.createSpan({ text: String(score), attr: { "aria-hidden": "true" } });
      radio.addEventListener("change", () => {
        if (!radio.checked || radio.disabled) return;
        ratings[key] = score;
        show(score);
        onChange(key);
      });
      stop.addEventListener("pointerenter", event => {
        if (event.pointerType === "mouse" && !radio.disabled) show(score);
      });
    }
    const reset = () => show(ratings[key]);
    stops.addEventListener("pointerleave", reset);
    stops.addEventListener("pointercancel", reset);
    show(ratings[key]);
  }
  if (proof) return scales;
  const clear = scales.createEl("button", { cls: "mt-record-link mt-clear-state", text: "清空标记", attr: { type: "button" } });
  const sync = () => { clear.hidden = !states.some(([key]) => ratings[key] != null); };
  clear.disabled = disabled;
  scales.addEventListener("change", sync);
  clear.addEventListener("click", () => {
    for (const [key] of states) ratings[key] = null;
    for (const radio of scales.querySelectorAll<HTMLInputElement>("input")) radio.checked = false;
    for (const row of scales.querySelectorAll<HTMLElement>(".mt-record-stops")) row.dispatchEvent(new row.ownerDocument.defaultView.Event("pointerleave"));
    sync();
    onChange();
  });
  sync();
}

/** Offsets use the same UTF-16 coordinates as textarea.selectionStart.
 * Blank lines don't get their own entry and wrapped lines stay together. */
export function writingParagraphs(text: string) {
  const parts: { start: number; excerpt: string }[] = [];
  for (const match of text.matchAll(/[^\r\n]+/g)) {
    const line = match[0].trimStart();
    if (!line) continue;
    const excerpt = Array.from(line.slice(0, 96)).slice(0, 48).join("");
    parts.push({ start: match.index + match[0].length - line.length, excerpt: excerpt.trimEnd() });
  }
  return parts;
}

export function currentParagraph(parts: { start: number }[], offset: number) {
  let lo = 0, hi = parts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (parts[mid].start <= offset) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// A transient mirror measures just the prefix on explicit navigation. Never
// replace the live value to measure a caret, which would clear native undo.
function jumpTo(answer: HTMLTextAreaElement, offset: number, pane: HTMLElement) {
  const win = answer.ownerDocument.defaultView;
  answer.focus({ preventScroll: true });
  answer.setSelectionRange(offset, offset);
  const style = win.getComputedStyle(answer);
  const mirror = answer.parentElement.createDiv({ cls: "mt-writing-measure", attr: { "aria-hidden": "true" } });
  mirror.setCssStyles({
    width: answer.clientWidth + "px", lineHeight: style.lineHeight,
    fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight,
    letterSpacing: style.letterSpacing, whiteSpace: style.whiteSpace, overflowWrap: style.overflowWrap,
    wordBreak: style.wordBreak, tabSize: style.tabSize, padding: style.padding, direction: style.direction
  });
  mirror.setText(answer.value.slice(0, offset));
  const marker = mirror.createSpan({ text: "\u200b" });
  const line = marker.getBoundingClientRect().top - mirror.getBoundingClientRect().top;
  mirror.remove();
  const lineHeight = parseFloat(style.lineHeight);
  const local = line - answer.scrollTop;
  if (local < 0 || local + lineHeight > answer.clientHeight) answer.scrollTop = Math.max(0, line - answer.clientHeight / 3);
  const y = answer.getBoundingClientRect().top + line - answer.scrollTop - pane.getBoundingClientRect().top;
  const nav = pane.querySelector<HTMLElement>(".mind-trace-nav")?.offsetHeight ?? 0;
  if (y < nav + 12 || y + lineHeight > pane.clientHeight - 22) {
    pane.scrollTop += y - Math.max(nav + 16, pane.clientHeight * .34);
  }
}

function mountOutline(scope: Component, side: HTMLElement, answer: HTMLTextAreaElement, prefs: WritingPreferences) {
  const pane = side.closest<HTMLElement>(".mind-trace-view");
  const win = answer.ownerDocument.defaultView;
  const section = side.createEl("section", { cls: "mt-writing-index" });
  const header = section.createDiv({ cls: "mt-margin-heading" });
  const toggle = header.createEl("button", { cls: "mt-margin-link mt-index-toggle", attr: { type: "button" } });
  toggle.createEl("strong", { text: "写到这里" });
  setIcon(toggle.createSpan({ cls: "mt-folio-icon", attr: { "aria-hidden": "true" } }), "chevron-down");
  const count = header.createSpan();
  const end = header.createEl("button", { cls: "mt-margin-link mt-index-end", text: "到文末", attr: { type: "button" } });
  setIcon(end.createSpan({ cls: "mt-folio-icon", attr: { "aria-hidden": "true" } }), "arrow-down-to-line");
  const list = section.createEl("ol", { attr: { "aria-label": "跳转到段落" } });
  let parts: ReturnType<typeof writingParagraphs> = [];
  let active: HTMLButtonElement | null = null;
  const markCurrent = () => {
    if (prefs.focus) return;
    const index = currentParagraph(parts, answer.selectionStart);
    const next = list.children[index]?.querySelector("button") ?? null;
    if (active === next) return;
    active?.removeAttribute("aria-current");
    active = next;
    if (!active) return;
    active.setAttribute("aria-current", "true");
    if (!list.clientHeight) return;
    const item = active.getBoundingClientRect();
    const frame = list.getBoundingClientRect();
    if (item.bottom > frame.bottom) list.scrollTop += item.bottom - frame.bottom;
    else if (item.top < frame.top) list.scrollTop -= frame.top - item.top;
  };
  const expand = () => {
    toggle.setAttribute("aria-expanded", String(prefs.outline));
    list.hidden = !prefs.outline;
    active?.removeAttribute("aria-current");
    active = null;
    markCurrent();
  };
  const go = (offset: number) => { jumpTo(answer, offset, pane); markCurrent(); };
  end.addEventListener("click", () => go(answer.value.length));
  toggle.addEventListener("click", () => { prefs.outline = !prefs.outline; expand(); });
  const refresh = () => {
    if (prefs.focus) return;
    parts = writingParagraphs(answer.value);
    section.hidden = !parts.length;
    count.setText(parts.length + " 段");
    while (list.children.length > parts.length) list.lastElementChild.remove();
    parts.forEach(({ excerpt }, index) => {
      let row = list.children[index]?.querySelector("button");
      if (!row) {
        row = list.createEl("li").createEl("button", { attr: { type: "button" } });
        row.createEl("small", { text: String(index + 1).padStart(2, "0") });
        row.createSpan({ cls: "mt-index-excerpt" });
        setIcon(row.createSpan({ cls: "mt-folio-icon", attr: { "aria-hidden": "true" } }), "corner-down-left");
        row.addEventListener("click", () => go(parts[index].start));
      }
      if (row.children[1].textContent !== excerpt) row.children[1].textContent = excerpt;
    });
    markCurrent();
  };
  const resize = () => {
    end.hidden = answer.scrollHeight < pane.clientHeight * .78;
    side.classList.toggle("is-tall-margin", side.offsetHeight > pane.clientHeight - 108);
  };
  const observer = new win.ResizeObserver(resize);
  for (const el of [pane, side, answer]) observer.observe(el);
  scope.register(() => observer.disconnect());
  answer.addEventListener("input", refresh);
  for (const type of ["selectionchange", "click", "keyup"]) answer.addEventListener(type, markCurrent);
  expand();
  refresh();
  resize();
  return refresh;
}

/** Switching modes keeps a single live textarea and its selection. */
export function mountWritingTools(scope: Component, root: HTMLElement, prefs: WritingPreferences) {
  const answer = root.querySelector<HTMLTextAreaElement>(".mt-record-writing");
  const side = root.querySelector<HTMLElement>(".mt-folio-margin");
  const top = root.querySelector<HTMLElement>(".mt-record-top");
  if (!side || !top || !answer) return;
  const actions = top.createDiv({ cls: "mt-writing-actions" });
  const progress = top.querySelector(".mt-record-progress");
  if (progress) actions.append(progress);
  const mode = actions.createEl("button", { cls: "mt-record-link mt-focus-toggle", attr: { type: "button" } });
  const icon = mode.createSpan({ cls: "mt-folio-icon", attr: { "aria-hidden": "true" } });
  const label = mode.createSpan();
  const refreshOutline = mountOutline(scope, side, answer, prefs);
  const applyMode = () => {
    root.classList.toggle("is-writing-focus", prefs.focus);
    label.setText(prefs.focus ? "退出专注" : "专注");
    mode.title = prefs.focus ? "退出专注写作 (Esc)" : "进入专注写作";
    mode.setAttribute("aria-label", mode.title);
    mode.setAttribute("aria-pressed", String(prefs.focus));
    setIcon(icon, prefs.focus ? "minimize-2" : "maximize-2");
    refreshOutline();
  };
  mode.addEventListener("click", () => {
    prefs.focus = !prefs.focus;
    applyMode();
    answer.focus({ preventScroll: true });
  });
  root.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !prefs.focus || event.isComposing || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    prefs.focus = false;
    applyMode();
    answer.focus({ preventScroll: true });
  });
  applyMode();
}

/** Keep the submitted answer and let the writer finish without waiting for the next question. */
export function renderFollowUpPause(scope: Component, root: HTMLElement, wait: FollowUpPause) {
  const actions = root.querySelector<HTMLElement>(".mt-record-actions");
  if (!actions) return;
  const win = root.ownerDocument.defaultView;
  root.addClass("is-awaiting-followup");
  const answer = root.querySelector<HTMLTextAreaElement>(".mt-record-writing");
  if (answer) {
    answer.readOnly = true;
    // Leave the status in the footer outside the busy region.
    answer.setAttribute("aria-busy", "true");
    if (!answer.value.trim()) answer.placeholder = "这题已跳过";
  }
  // Reading tools stay usable, but the submitted material must not change.
  for (const button of root.querySelectorAll<HTMLButtonElement>(".mt-focus-toggle, .mt-focus-summary, .mt-writing-index button")) button.disabled = false;
  for (const input of root.querySelectorAll<HTMLTextAreaElement>("textarea:not(.mt-record-writing)")) input.disabled = true;
  actions.empty();
  const pause = actions.createDiv({ cls: "mt-writing-wait", attr: { role: "status", "aria-live": "polite" } });
  waitingBoat(pause);
  const status = pause.createSpan({ text: "正在准备追问" });
  const time = pause.createSpan({ cls: "mt-wait-elapsed", attr: { "aria-hidden": "true" } });
  const finish = actions.createEl("button", {
    cls: "mod-cta mt-finish-writing", text: "跳过并整理",
    attr: { type: "button", title: "停止等待追问，用已提交的内容整理日记" }
  });
  const showSkipped = () => {
    status.setText("已跳过追问");
    time.setText("");
    finish.disabled = true;
    finish.setText("正在整理…");
  };
  if (wait.skipped) showSkipped();
  finish.addEventListener("click", () => {
    if (finish.disabled || !finish.isConnected) return;
    wait.skip();
    if (wait.skipped) showSkipped();
  });
  const pane = root.closest<HTMLElement>(".mind-trace-view");
  const footer = actions.closest<HTMLElement>(".mt-record-footer");
  if (pane && footer) {
    const targets = [answer, root.querySelector<HTMLElement>(".mt-writing-state")].filter((el): el is HTMLElement => !!el);
    const avoidOverlap = () => {
      const bar = footer.getBoundingClientRect();
      const cuts = targets.map(el => {
        const box = el.getBoundingClientRect();
        return bar.left < box.right && box.left < bar.right ? Math.max(0, box.bottom - bar.top) : 0;
      });
      targets.forEach((el, index) => {
        const value = cuts[index] + "px";
        if (el.style.getPropertyValue("--mt-wait-overlap") !== value) el.setCssProps({ "--mt-wait-overlap": value });
      });
    };
    const observer = new win.ResizeObserver(avoidOverlap);
    for (const el of [pane, footer, ...targets]) observer.observe(el);
    scope.register(() => observer.disconnect());
    scope.registerDomEvent(pane, "scroll", avoidOverlap, { passive: true });
    avoidOverlap();
  }
  const tick = () => {
    if (wait.skipped) return;
    const seconds = Math.floor((Date.now() - wait.startedAt) / 1000);
    if (seconds >= 12) time.setText("已等待 " + seconds + " 秒");
  };
  tick();
  const timer = win.setInterval(tick, 1000);
  scope.register(() => win.clearInterval(timer));
}
