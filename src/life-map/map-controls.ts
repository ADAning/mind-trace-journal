import { setIcon } from "obsidian";
import { pictures } from "./art";

export function icon(host: HTMLElement, name: string) {
  setIcon(host.createSpan({ cls: "ic", attr: { "aria-hidden": "true" } }), name);
}
export function action(host: HTMLElement, cls: string, text: string, run: () => void, symbol = "", pressed?: boolean) {
  const el = host.createEl("button", { cls, attr: { type: "button" } });
  if (pressed !== undefined) el.setAttribute("aria-pressed", String(pressed));
  if (symbol) icon(el,symbol);
  if (text) el.appendText(text);
  el.addEventListener("click", run);
  return el;
}
export function print(host: HTMLElement, art: string, level: number) {
  // Only our static illustrations pass through the XML parser. Labels and excerpts are text nodes.
  const svg = new host.doc.defaultView.DOMParser().parseFromString(pictures.sample(art,level),"image/svg+xml").documentElement;
  if (svg.localName === "svg") host.appendChild(host.doc.importNode(svg,true));
}
