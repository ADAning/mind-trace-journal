import type { AtlasGraph, AtlasNode, AtlasKind } from "./types";

// The only input is JournalHistoryIndex. The map never parses arbitrary vault files.
export interface JournalSource {
  date: string;
  filePath: string;
  sessionIndex: number;
  diary: string;
  themes: string[];
  journalTitle?: string;
  answerTexts?: string[];
  eventState?: string;
  keptLines?: { start: number; text: string; pending?: boolean }[];
  time?: string;
  mood?: number;
  energy?: number;
  stress?: number;
}
export type Trace = {
  filePath: string;
  sessionIndex: number;
  date?: string;
  id?: string;
  status?: string;
  title?: string;
  summary?: string;
  arguments?: { entity?: { name: string; kind: string } }[];
  elements: { name: string; kind: string }[];
};
export type HistorySource = { entries: JournalSource[]; eventRecords: Trace[]; ignoredFiles?: number };
type Subject = Pick<AtlasNode, "id" | "name" | "kind" | "art">;
export type MapEntry = { source: JournalSource; ids: Set<string> };
export type MapLibrary = { rows: MapEntry[]; subjects: Map<string, Subject>; dates: string[] };
export type MapFrame = { until: string; journals: number; nodes: Map<string, AtlasNode>; rows: MapEntry[] };

const clean = (name: string) => typeof name === "string" ? name.normalize("NFKC").replace(/\s+/g, " ").trim() : "";
const generic = /^(?:自己|我自己|自己本人|作者|用户|本人|日记作者|日记主人|记录者|主人公|我们|你们|他们|她们|大家|今天|昨天|明天|昨天晚上|今晚|这周|本周|下周|最近|上午|下午|晚上|其他|某人|他人|东西|事情|暂无|无|未知|我|他|她|它|你|me|myself|self|null|undefined)$/i;
function validDate(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(v);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

// Motifs affect only the drawing. Neither the names nor the links are inferred from them.
export function motif(kind: AtlasKind, name: string): string {
  if (kind === "person") return "";
  if (/大桥|小桥|石桥|桥梁|桥$|\bbridge\b/i.test(name)) return "bridge";
  if (/登山|山顶|郊野|公园|森林|徒步|露营|爬山|旅行|旅游|远足|山$|山脉|海边|高原|风景|自然保护/.test(name)) return "hills";
  if (/读书|书店|书屋|图书|看书|阅读|学习|小说|论文|读物|书籍|读完|reading|books?/i.test(name)) return "books";
  if (/跑步|晨跑|夜跑|慢跑|马拉松|长跑|球鞋|运动|健身|健走|散步|跑鞋|jogging|running/i.test(name)) return "shoe";
  if (/拍照|摄影|相机|胶卷|拍摄|影像|照片|相册|摄影棚|photo|camera/i.test(name)) return "camera";
  if (/开车|驾车|班车|汽车|提车|通勤|自驾|买车|开往|出行|长途|返程|电车|停车|驾照|车$|model\s*[ysx3]\b|特斯拉|tesla/i.test(name)) return "car";
  if (/咖啡|茶馆|拿铁|手冲|奶茶|下午茶|café|coffee|espresso/i.test(name)) return "coffee";
  if (/编程|写代码|代码|开发|插件|编译|算[法力]|软件|推理工具|神经网络|模型训练|机器学习|人工智能|数据处理|去噪|3d\s*打印|coding|python|javascript|obsidian|gpt|codex|claude|github|^ai$/i.test(name)) return "code";
  if (/邮寄|信件|写信|通信|书信|明信片|信笺|信封|家书/.test(name)) return "mail";
  if (/排练|拉琴|音乐|乐团|钢琴|提琴|吉他|演奏|乐器|演唱会|乐队/.test(name)) return "cello";
  if (/上班|工作|电脑|办公室|加班|书桌|实验|公司|^ppt$|项目|开会|汇报|职场|办公|会议|工位|报告|课题|科研|工厂|设计/i.test(name)) return "lamp";
  if (/^家$|家中|回家|家里|新房|居住|搬家|租房|厨房|小屋|民宿|老家|故乡|家常|家庭|住处|卧室|休息|做饭|晚饭|睡眠|睡觉|村$/.test(name)) return "home";
  if (/猫咪|小猫|养猫|猫粮/.test(name)) return "cat";
  return "";
}

export function buildLibrary(snapshot: HistorySource): MapLibrary {
  const rows: MapEntry[] = [];
  const subjects = new Map<string, Subject>();
  const bySession = new Map<string, MapEntry>();
  const specific = new Map<string, Set<AtlasKind>>();
  const key = (r: JournalSource | Trace) => JSON.stringify([r.filePath, r.sessionIndex ?? 0]);
  const add = (row: MapEntry, name: string, kind: AtlasKind) => {
    if (!name || generic.test(name) || name.length > 96) return;
    const token = name.toLowerCase();
    const id = kind + ":" + token;
    if (!subjects.has(id)) subjects.set(id, { id, name, kind, art: motif(kind, name) });
    row.ids.add(id);
  };
  for (const source of snapshot.entries ?? []) {
    if (!validDate(source?.date) || !source.filePath || bySession.has(key(source))) continue;
    const row = { source, ids: new Set<string>() };
    rows.push(row);
    bySession.set(key(source), row);
  }
  rows.sort((a,b) => a.source.date.localeCompare(b.source.date) || a.source.sessionIndex - b.source.sessionIndex);
  for (const event of snapshot.eventRecords ?? []) {
    const row = bySession.get(key(event));
    if (!row) continue;
    for (const element of event.elements ?? []) {
      const name = clean(element?.name);
      if (!name) continue;
      const kind = element.kind === "person" || element.kind === "group" ? "person" : element.kind === "place" ? "place" : "theme";
      add(row, name, kind);
      const token = name.toLowerCase();
      if (!specific.has(token)) specific.set(token, new Set());
      specific.get(token).add(kind);
    }
  }
  for (const row of rows) {
    for (const raw of row.source.themes ?? []) {
      const name = clean(raw);
      const token = name.toLowerCase();
      const kinds = specific.get(token);
      // A theme exactly matching an unambiguous person or place should not create a duplicate.
      if (kinds && [...kinds].some(k => row.ids.has(k + ":" + token))) continue;
      add(row, name, kinds?.size === 1 ? [...kinds][0] : "theme");
    }
  }
  return { rows, subjects, dates: [...new Set(rows.map(r => r.source.date))] };
}

export function rangeOf(library: MapLibrary, from: string, to: string): MapLibrary {
  const rows = library.rows.filter(r => r.source.date >= from && r.source.date <= to);
  return { rows, subjects: library.subjects, dates: library.dates.filter(d => d >= from && d <= to) };
}

export function growthLevel(count: number, first: string, last: string) {
  const days = (Date.parse(last) - Date.parse(first)) / 86400000;
  return count >= 7 && days >= 120 ? 3 : count >= 4 && days >= 30 ? 2 : count >= 2 ? 1 : 0;
}

// Stop on actual recording days so no two snapshots show the same amount of history.
export function growthStops(dates: string[]) {
  const end = dates.length - 1;
  if (end < 4) return dates.slice();
  return [dates[0], dates[Math.max(1,Math.floor(end * .15))], dates[Math.max(2,Math.round(end * .48))], dates[end]];
}

export function frameAt(lib: MapLibrary, until: string): MapFrame {
  const rows = lib.rows.filter(r => r.source.date <= until);
  const nodes = new Map<string, AtlasNode>();
  const last = new Map<string, string>();
  for (const {source, ids} of rows) {
    for (const id of ids) {
      if (last.get(id) === source.date) continue;
      if (!nodes.has(id)) nodes.set(id, { ...lib.subjects.get(id), first: source.date, count: 0, level: 0 });
      const n = nodes.get(id);
      n.count++;
      last.set(id,source.date);
      if (n.art) n.level = growthLevel(n.count,n.first,source.date);
    }
  }
  return { until, journals: rows.length, rows, nodes };
}

const rank = (a: AtlasNode, b: AtlasNode) => b.count - a.count || b.level - a.level || a.first.localeCompare(b.first) || a.id.localeCompare(b.id);
export function featuredNodes(frame: MapFrame) {
  const all = [...frame.nodes.values()].sort(rank);
  const result: AtlasNode[] = [];
  const used = new Set<string>();
  for (const n of all.filter(n => n.art && n.level > 0).sort((a,b) => b.level - a.level || rank(a,b))) {
    if (used.has(n.art)) continue;
    used.add(n.art);
    result.push(n);
    if (result.length >= 3) break;
  }
  for (const n of all) {
    if (result.length >= 3) break;
    if (!result.includes(n)) result.push(n);
  }
  return result;
}

export function graphFor(frame: MapFrame, hidden: Set<AtlasKind>, selected: string, featured: AtlasNode[]): AtlasGraph {
  const candidates = [...frame.nodes.values()].filter(n => !hidden.has(n.kind)).sort(rank);
  const nodes = new Map<string, AtlasNode>();
  const limit = Math.min(18, 6 + Math.floor(Math.sqrt(frame.journals) * 1.4));
  const include = (n: AtlasNode) => {
    if (n && !hidden.has(n.kind) && nodes.size < limit) nodes.set(n.id,n);
  };
  include(frame.nodes.get(selected));
  for (const f of featured) include(frame.nodes.get(f.id));
  // Reserve places for each kind, then fill by frequency without limiting repeated motifs.
  for (const kind of ["person","place","theme"]) {
    for (const n of candidates.filter(n => n.kind === kind).slice(0,limit < 10 ? 1 : 2)) include(n);
  }
  for (const n of candidates) {
    include(n);
    if (nodes.size >= limit) break;
  }
  // Keep both edge orientation and order independent of the current selection.
  const ordered = new Map([...nodes].sort(([,a],[,b]) => a.first.localeCompare(b.first) || a.id.localeCompare(b.id)));
  const pairs = new Map<string, { a: string; b: string; count: number }>();
  for (const row of frame.rows) {
    const active = [...ordered.keys()].filter(id => row.ids.has(id));
    for (let i = 0; i < active.length; i++) {
      for (const b of active.slice(i+1)) {
        const a = active[i], key = JSON.stringify([a,b]);
        if (!pairs.has(key)) pairs.set(key,{a,b,count:0});
        pairs.get(key).count++;
      }
    }
  }
  return {nodes: ordered, edges: [...pairs.values()]};
}

export function matchingRows(frame: MapFrame, a: string, b = "") {
  return frame.rows.filter(r => r.ids.has(a) && (!b || r.ids.has(b))).reverse();
}

export function diaryQuote(row: MapEntry, name: string, limit = 80) {
  const text = String(row.source.diary ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "打开当天的日记";
  const pos = text.toLowerCase().indexOf(name.toLowerCase());
  const start = Math.max(0, Math.min(text.length - limit, pos - Math.floor(limit * .3)));
  return (start ? "…" : "") + text.slice(start, start+limit) + (start+limit < text.length ? "…" : "");
}
