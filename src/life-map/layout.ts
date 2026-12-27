import type { AtlasGraph, AtlasEdge } from "./types";

export interface AtlasPosition {
  x: number;
  /** Pin baseline. cy is the centre of the combined rings and label. */
  y: number;
  cy: number;
  rx: number;
  ry: number;
  ring: ReturnType<typeof atlasRing>;
  label: string;
}

export function atlasSize(narrow: boolean, small: boolean) {
  return { width: 860, height: narrow ? 809 : 478, font: narrow ? 33 : small ? 24 : 20 };
}

// All clues, including people without an illustration, grow by distinct recording days.
export function atlasRing(days: number, narrow: boolean) {
  const unit = narrow ? 1.36 : 1;
  const dot = (4.4 + Math.min(6, Math.sqrt(days) * 1.45)) * unit;
  const bands = [2, 4, 7].filter(limit => days >= limit).length;
  const spacing = unit * 4.3;
  return { dot, bands, spacing, radius: dot + unit * 4 + bands * spacing };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
type Measure = (text: string) => number;

function fitLabel(name: string, width: number, measure: Measure): string {
  if (measure(name) <= width) return name;
  const chars = Array.from(name);
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(chars.slice(0, mid).join("") + "…") <= width) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join("").trimEnd() + "…";
}

/** One solve per displayed snapshot. Earlier dates seed the spiral first, regardless of count. */
export function positionAtlas(graph: AtlasGraph, narrow: boolean, small: boolean, previous?: Map<string, AtlasPosition>, measure?: Measure) {
  const { width, height, font } = atlasSize(narrow, small);
  const advance = measure ?? ((text: string) => Array.from(text).length * font);
  // Even 18 long names with full rings must fit in the fallback grid.
  const cols = narrow ? 4 : 5;
  const labelWidth = Math.floor((width - 16) / cols) - 22;
  const ordered = [...graph.nodes.values()].sort((a, b) => a.first.localeCompare(b.first) || a.id.localeCompare(b.id));
  const count = ordered.length;
  const nodes = ordered.map((node, i) => {
    const old = previous?.get(node.id);
    const angle = i * 2.39996 + 5.9;
    const ring = atlasRing(node.count, narrow);
    const label = fitLabel(node.name, labelWidth, advance);
    return {
      node, old, ring, label,
      x: old?.x ?? (width / 2 + Math.cos(angle) * Math.min(368, 153 + i * 15)),
      y: old?.cy ?? (height / 2 + Math.sin(angle) * Math.min(height * .39, 114 + i * 14)),
      rx: Math.max(ring.radius, advance(label) / 2, 23) + 10,
      ry: ring.radius + font * .78 + 8,
      fx: 0, fy: 0, degree: 0
    };
  });
  const index = new Map(nodes.map(n => [n.node.id, n]));
  const links = graph.edges.flatMap(edge => {
    const a = index.get(edge.a), b = index.get(edge.b);
    if (!a || !b || a === b) return [];
    a.degree++;
    b.degree++;
    return [{ a, b, count: edge.count }];
  });
  type Body = (typeof nodes)[number];
  const contain = (n: Body) => {
    n.x = clamp(n.x, n.rx + 8, width - n.rx - 8);
    n.y = clamp(n.y, n.ry + 8, height - n.ry - 8);
  };
  // Limit the contribution of dense cliques. Even very frequent co-occurrences
  // should leave enough room for individual rings and their labels.
  for (let pass = 0; pass < 80; pass++) {
    for (const n of nodes) {
      const k = .77 + Math.log1p(n.node.count) * .39 + Math.min(7, n.degree) * .13;
      n.fx = (width / 2 - n.x) * .01 * k + (n.old ? (n.old.x - n.x) * .095 : 0);
      n.fy = (height / 2 - n.y) * .017 * k + (n.old ? (n.old.cy - n.y) * .095 : 0);
    }
    for (let i = 1; i < count; i++) for (let j = 0; j < i; j++) {
      const a = nodes[i], b = nodes[j];
      const x = a.x - b.x || .01, y = a.y - b.y || .01;
      const d = Math.hypot(x, y);
      const near = Math.hypot(x / (a.rx + b.rx + 17), y / (a.ry + b.ry + 14));
      const force = ((count < 3 ? 42000 : 79500) / (d * d + 120) + Math.max(0, 1.18 - near) * 29) / d;
      a.fx += x * force; b.fx -= x * force;
      a.fy += y * force; b.fy -= y * force;
    }
    for (const { a, b, count: frequency } of links) {
      const x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y) || 1;
      const weight = Math.sqrt(Math.min(12, frequency));
      const ideal = clamp(169 + Math.min(a.rx + b.rx, 140) * .26 - 17 * weight, 128, 217);
      const force = (d - ideal) / d * (.024 + .02 * weight) / Math.max(1, (a.degree + b.degree) / 7);
      a.fx += force * x; b.fx -= force * x;
      a.fy += force * y; b.fy -= force * y;
    }
    for (const n of nodes) {
      const step = pass > 54 ? .33 : .79;
      n.x += clamp(n.fx, -19, 19) * step;
      n.y += clamp(n.fy, -19, 19) * step;
      contain(n);
    }
  }

  // Many co-mentions can compress a connected graph into a small cluster.
  // Expand only the crowded axis, leaving room for every ring and caption.
  if (count >= 8) {
    function spread(axis: "x" | "y", size: number, half: "rx" | "ry") {
      const left = Math.min(...nodes.map(n => n[axis]));
      const right = Math.max(...nodes.map(n => n[axis]));
      const middle = (left + right) / 2;
      const padding = Math.max(...nodes.map(n => n[half])) + 16;
      const scale = Math.min(1.6, (size - 2 * padding) / Math.max(1, right - left));
      if (scale > 1) for (const n of nodes) n[axis] = (n[axis] - middle) * scale + size / 2;
    }
    spread("x", width, "rx");
    spread("y", height, "ry");
  }

  // Resolve rectangular corners missed by radial repulsion. At a boundary
  // the free endpoint takes whatever displacement the other cannot absorb.
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 1; i < count; i++) for (let j = 0; j < i; j++) {
      const a = nodes[i], b = nodes[j];
      const x = a.rx + b.rx - Math.abs(a.x - b.x);
      const y = a.ry + b.ry - Math.abs(a.y - b.y);
      if (x <= 0 || y <= 0) continue;
      const axis = x < y ? "x" : "y";
      const delta = (Math.min(x, y) + .6) * (a[axis] >= b[axis] ? 1 : -1);
      const ax = a[axis], bx = b[axis];
      a[axis] += delta / 2;
      contain(a);
      b[axis] -= delta - (a[axis] - ax);
      contain(b);
      a[axis] = ax + delta + b[axis] - bx;
      contain(a);
      moved = true;
    }
    if (!moved) break;
  }
  // Chains of touching rectangles can jam against an edge. Try the nearest
  // free corner first, moving just one pin instead of reflowing the map.
  const overlaps = (a: Body, b: Body, x = a.x, y = a.y) =>
    Math.abs(x - b.x) < a.rx + b.rx - .01 && Math.abs(y - b.y) < a.ry + b.ry - .01;
  function nearestFree(n: Body) {
    const others = nodes.filter(o => n !== o);
    const xs = [n.x], ys = [n.y];
    for (const o of others) {
      xs.push(o.x - o.rx - n.rx, o.x + o.rx + n.rx);
      ys.push(o.y - o.ry - n.ry, o.y + o.ry + n.ry);
    }
    let cost = Infinity, bestX = n.x, bestY = n.y;
    for (const x of xs) {
      if (x < n.rx + 8 || x > width - n.rx - 8) continue;
      const blockers = others.filter(o => Math.abs(o.x - x) < n.rx + o.rx - .01);
      for (const y of ys) {
        if (y < n.ry + 8 || y > height - n.ry - 8) continue;
        const dist = (x - n.x) ** 2 + (y - n.y) ** 2;
        if (dist >= cost || blockers.some(o => overlaps(n, o, x, y))) continue;
        cost = dist; bestX = x; bestY = y;
      }
    }
    return { n, x: bestX, y: bestY, cost: n.old ? cost * 1.35 : cost };
  }
  let jammed = false;
  for (let i = 1; i < count && !jammed; i++) for (let j = 0; j < i; j++) {
    if (!overlaps(nodes[i], nodes[j])) continue;
    const first = nearestFree(nodes[i]), second = nearestFree(nodes[j]);
    const move = first.cost <= second.cost ? first : second;
    if (!Number.isFinite(move.cost)) { jammed = true; break; }
    move.n.x = move.x;
    move.n.y = move.y;
  }
  // Preserve spatial order when a dense set of long names crowds the edges.
  if (jammed) {
    const rowHeight = (height - 16) / Math.ceil(count / cols);
    const sorted = nodes.slice().sort((a, b) => a.y - b.y);
    for (let i = 0; i < count; i += cols) {
      const row = sorted.slice(i, i + cols).sort((a, b) => a.x - b.x);
      const slot = (width - 16) / row.length;
      row.forEach((n, j) => {
        const west = 8 + j * slot, north = 8 + i / cols * rowHeight;
        n.x = clamp(n.x, west + n.rx, west + slot - n.rx);
        n.y = clamp(n.y, north + n.ry, north + rowHeight - n.ry);
      });
    }
  }

  const result = new Map<string, AtlasPosition>();
  for (const n of nodes) {
    const { ring, label, rx, ry } = n;
    const x = count === 1 ? width / 2 : n.x, cy = count === 1 ? height / 2 : n.y;
    result.set(n.node.id, { x, y: cy - font * .77, cy, rx, ry, ring, label });
  }
  return result;
}

/** The quiet view keeps frequent co-mentions and two links to the selected clue. */
export function atlasStrands(graph: AtlasGraph, positions: Map<string, AtlasPosition>, selected: string | null) {
  const ranked = graph.edges.flatMap(edge => {
    const a = positions.get(edge.a), b = positions.get(edge.b);
    if (!a || !b || a === b) return [];
    return [{ edge, distance: Math.hypot(a.x - b.x, a.y - b.y) }];
  }).sort((a, b) => b.edge.count - a.edge.count || a.distance - b.distance);
  const limit = Math.min(6, Math.ceil(positions.size * .42));
  const minimum = ranked[0]?.edge.count > 1 ? 2 : 1;
  const result = new Set(ranked.filter(item => item.edge.count >= minimum).slice(0,limit).map(item => item.edge));
  const related = ranked.filter(({edge}) => edge.a === selected || edge.b === selected);
  for (const { edge } of related.slice(0, 2)) result.add(edge);
  return result;
}

export function atlasCurve(edge: AtlasEdge, positions: Map<string, AtlasPosition>, height: number) {
  const a = positions.get(edge.a), b = positions.get(edge.b);
  let best = Infinity, control = "";
  for (const bend of [.128, -.128, .255, -.255, .04, .37, -.37]) {
    const x = (a.x + b.x) / 2 + (b.y - a.y) * bend;
    const y = (a.y + b.y) / 2 - (b.x - a.x) * bend;
    let loss = Math.abs(Math.abs(bend) - .13) * 20;
    for (let i = 1; i < 12; i++) {
      const t = i / 12, u = 1 - t;
      const px = a.x * u * u + 2 * t * u * x + b.x * t * t;
      const py = a.y * u * u + 2 * t * u * y + b.y * t * t;
      for (const p of positions.values()) {
        if (p === a || p === b) continue;
        const d = ((px - p.x) / p.rx) ** 2 + ((py - p.cy) / p.ry) ** 2;
        loss += Math.max(0, 1 - d) * 24;
      }
      if (px < 12 || px > 848 || py < 12 || py > height - 12) loss += 15;
    }
    if (loss < best) { best = loss; control = Math.round(x) + " " + Math.round(y); }
  }
  return `M${a.x} ${a.y}Q${control} ${b.x} ${b.y}`;
}
