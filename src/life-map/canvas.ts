import { atlasCurve, atlasSize, atlasStrands, positionAtlas, type AtlasPosition } from "./layout";
import type { AtlasGraph } from "./types";

interface DrawOptions {
  selected: string;
  small: boolean;
  narrow: boolean;
  allRelations: boolean;
  onSelect: (id: string) => void;
  onPair: (a: string, b: string) => void;
  animate: boolean;
}

interface Frame {
  layoutKey: string;
  narrow: boolean;
  positions: Map<string, AtlasPosition>;
  controls: Map<string, SVGGElement>;
}

// The rendered SVG owns its snapshot. No vault data is retained by the module,
// written to dataset attributes or used as an element ID or CSS selector.
const snapshot = Symbol("atlas-frame");
type Surface = SVGSVGElement & { [snapshot]?: Frame };

export function drawAtlas(host: HTMLElement, graph: AtlasGraph, options: DrawOptions): void {
  const { narrow, small } = options;
  const { width, height, font } = atlasSize(narrow, small);
  const selected = graph.nodes.has(options.selected) ? options.selected : null;
  const last = (host.firstElementChild as Surface | null)?.[snapshot];
  const prior = last?.narrow === narrow ? last : null;
  const doc = host.ownerDocument;
  const active = doc.activeElement;
  const lastFocus = active && host.contains(active) ? [...(last?.controls ?? [])].find(([, el]) => el === active)?.[0] : null;
  // Selection-only repaints do not run the simulation or shift existing pins.
  const face = doc.defaultView.getComputedStyle(host).fontFamily;
  const layoutKey = JSON.stringify([small, face, [...graph.nodes.values()].map(n =>
    [n.id, n.count, n.first, n.name]), graph.edges.map(e => [e.a, e.b, e.count])]);
  const unchanged = prior?.layoutKey === layoutKey;
  const solve = () => {
    const meter = doc.defaultView.createEl("canvas").getContext("2d");
    if (meter) meter.font = `600 ${font}px ${face}`;
    const measure = meter ? (name: string) => Math.ceil(meter.measureText(name).width) : undefined;
    return positionAtlas(graph, narrow, small, prior?.positions, measure);
  };
  const positions = unchanged ? prior.positions : solve();
  const frame: Frame = { positions, layoutKey, narrow, controls: new Map() };
  const animate = options.animate && !small && !unchanged && !doc.defaultView.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const linked = (e: { a: string; b: string }) => e.a === selected || e.b === selected;
  const visible = options.allRelations && !small ? new Set(graph.edges) : atlasStrands(graph, positions, selected);
  const edges = (small ? [...visible] : graph.edges.slice()).sort((a, b) => Number(linked(a)) - Number(linked(b)));
  host.empty();
  const svg: Surface = host.createSvg("svg", { cls: small ? ["at-canvas", "at-mini"] : "at-canvas", attr: {
    viewBox: `0 0 ${width} ${height}`, role: small ? "img" : "group",
    "stroke-linejoin": "round", "stroke-linecap": "round",
    "aria-label": `人生地图，${positions.size} 个线索，显示 ${visible.size} 条同篇联系`
  } });
  svg[snapshot] = frame;
  if (small) svg.setAttribute("pointer-events", "none");
  const pins = new Map<string, SVGGElement>();
  const runs: { a: string; b: string; element: SVGGElement }[] = [];
  let hovered: string[] = [], focused: string[] = [];
  function highlight() {
    const keys = hovered.length ? hovered : focused;
    svg.classList.toggle("at-looking", !!keys.length);
    const near = new Set(keys);
    for (const { a, b, element } of runs) {
      const related = keys.length === 2 ? keys.includes(a) && keys.includes(b) : keys[0] === a || keys[0] === b;
      element.classList.toggle("at-hover", related);
      if (related) { near.add(a); near.add(b); }
    }
    pins.forEach((element, id) => element.classList.toggle("at-near", near.has(id)));
  }
  function control(element: SVGGElement, keys: string[], label: string, fire: () => void) {
    if (small) return;
    frame.controls.set(JSON.stringify(keys), element);
    element.createSvg("title").textContent = label;
    element.setAttribute("tabindex", "0");
    element.setAttribute("role", "button");
    element.setAttribute("aria-label", label);
    element.addEventListener("click", fire);
    element.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) fire();
    });
    element.addEventListener("pointerenter", event => { if (event.pointerType !== "touch") { hovered = keys; highlight(); } });
    element.addEventListener("pointerleave", () => { hovered = []; highlight(); });
    element.addEventListener("focus", () => { if (element.matches(":focus-visible")) { focused = keys; highlight(); } });
    element.addEventListener("blur", () => { focused = []; highlight(); });
  }
  const lines = svg.createSvg("g");
  // A separate underlay keeps even the wide edge hit areas behind pins.
  const nodes = svg.createSvg("g");
  for (const [id, p] of positions) {
    const node = graph.nodes.get(id);
    const { x, y, ring } = p;
    const kind = node.kind === "person" ? "person" : node.kind === "place" ? "place" : "theme";
    const type = { person: "人物", place: "地点", theme: "主题" }[kind];
    const el = nodes.createSvg("g", { cls: ["at-node", "at-" + kind], attr: { "data-level": ring.bands } });
    pins.set(id, el);
    el.classList.toggle("is-marked", selected === id);
    control(el, [id], `${node.name}，${type}，${node.count} 个记录日`, () => options.onSelect(id));
    if (!small) {
      el.setAttribute("aria-pressed", String(selected === id));
      el.createSvg("rect", { attr: { x: x - p.rx, y: p.cy - p.ry, width: 2 * p.rx, height: 2 * p.ry, fill: "transparent" } });
    }
    const old = prior?.positions.get(id);
    const halo = el.createSvg("g", { cls: "at-rings", attr: { "aria-hidden": "true" } });
    halo.createSvg("circle", { cls: "at-disc", attr: { cx:x, cy:y, r:ring.radius } });
    for (let i = 0; i < ring.bands; i++) {
      halo.createSvg("circle", { cls: "at-band", attr: {
        cx:x, cy:y, r:ring.radius - i * ring.spacing, opacity:.38 + i * .12
      } });
    }
    if (animate && old && old.ring.bands < ring.bands) {
      halo.animate([{ opacity:.2, transform:"scale(.7)" }, { opacity:1, transform:"scale(1)" }], { duration:450, easing:"ease-out" });
    }
    el.createSvg("circle", { cls: "at-crown", attr: { cx:x, cy:y, r:ring.radius + 4 } });
    el.createSvg("circle", { cls: "at-pin", attr: { cx:x, cy:y, r:ring.dot } });
    el.createSvg("text", { attr: { x, y: y + ring.radius + font * 1.26, "text-anchor":"middle", "font-size":font } }).textContent = p.label;
    if (animate && old) {
      el.animate([{ transform: `translate(${old.x - x}px, ${old.y - y}px)` }, { transform: "translate(0, 0)" }],
        { duration: 540, easing: "cubic-bezier(.18,.7,.2,1)" });
    } else if (animate) el.classList.add("at-new");
  }
  for (const edge of edges) {
    const { a, b, count } = edge;
    const el = lines.createSvg("g", { cls: "at-edge" });
    el.classList.toggle("is-lit", linked(edge));
    el.classList.toggle("at-quiet", !visible.has(edge));
    runs.push({ a, b, element: el });
    control(el, [a, b], `${graph.nodes.get(a).name}和${graph.nodes.get(b).name}在 ${count} 篇日记里一起出现`, () => options.onPair(a, b));
    const d = atlasCurve(edge, positions, height);
    if (!small) el.createSvg("path", { cls: "at-hit", attr: { d } });
    const thread = el.createSvg("path", { cls: "at-thread", attr: { d } });
    thread.setCssProps({ "--line-width": `${1.28 + Math.min(4, count) * .27}px` });
  }
  if (animate) lines.animate([{ opacity: 0 }, { opacity: 1 }], { delay: 200, duration: 390, fill: "backwards" });
  if (lastFocus) frame.controls.get(lastFocus)?.focus({ preventScroll: true });
}
