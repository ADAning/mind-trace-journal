import { inspectAction, type Action, type Scene } from "./reflection-action-language";
import type { ReflectionLine, Reflection } from "./reflection-types";

const plain = (row: Action) => row.line.text.normalize("NFKC").replace(/[\s\p{P}]/gu, "").toLowerCase();

/** Pick contrasting occasions first. A long run of similar recent entries
 * shouldn't push the exception, or the latest change of mind, off the page. */
function select(rows: Action[], forecast?: Action): Action[] {
  const result: Action[] = [];
  const days = new Set<string>(), words = new Set<string>();
  const keep = (row?: Action) => {
    if (!row || result.length >= 4 || days.has(row.line.date)) return;
    const text = plain(row);
    if (words.has(text)) return;
    days.add(row.line.date);
    words.add(text);
    result.push(row);
  };
  if (forecast) keep(forecast);
  const newest = [...rows].reverse();
  const latest = newest.find(row => row.line.date === newest[0].line.date && row.effect) ?? newest[0];
  keep(latest);
  if (forecast) {
    // An expectation needs an actual consequence. Showing the action alone
    // would imply that it answered the writer's concern.
    const recent = newest.find(row => row.effect && (!days.has(row.line.date) || row === latest));
    if (!recent) return [];
    keep(recent);
    keep(newest.find(row => row.effect === -recent.effect && !days.has(row.line.date)));
    keep(newest.find(row => row.side !== latest.side && !days.has(row.line.date)));
    keep(rows.find(row => row.effect && !days.has(row.line.date)));
    if (!result.some(row => row.effect)) return [];
  } else {
    keep(newest.find(row => row.side !== latest.side && !days.has(row.line.date)));
    if (!result.some(row => row.side !== latest.side)) return [];
    keep(rows[0]);
  }
  return result.sort((a, b) => a.line.date.localeCompare(b.line.date));
}

function assemble(scene: Scene, rows: Action[]): Reflection | null {
  const lastResult = [...rows].reverse().find(row => row.effect);
  const forecast = lastResult && rows.find(row => row.role === "forecast" && row.line.date < lastResult.line.date);
  const acts = rows.filter(row => row.role === "act" && (!forecast || row.line.date > forecast.line.date));
  if (!acts.length) return null;
  if (forecast) {
    // An unspecified "send it" is not an independent anchor. It can only
    // complete an already grounded, repeated account about an unfinished draft.
    const echo = rows.at(-1);
    if (echo.role === "hesitation" && echo.line.date > acts.at(-1).line.date) {
      const anchors = acts.filter(row => row.effect);
      if (new Set(anchors.map(row => row.line.date)).size >= 2 && new Set(anchors.map(plain)).size >= 2) acts.push(echo);
    }
  }
  const kept = select(acts, forecast);
  if (kept.length < 2) return null;
  const worried = forecast && /怕|担心|顾虑|担忧|能力很差|显得不|丢脸|生气|添麻烦/.test(forecast.line.text);
  const steps = kept.map((row, i) => {
    if (row.role === "forecast") return worried ? "当时的担心" : "当时的预想";
    if (row.role === "hesitation") return "发出之前";
    if (i === 0) return "当时";
    if (i === 1) return "后来";
    return i === kept.length - 1 ? "这一次" : "又一次";
  });
  return {
    type: forecast ? "expectation" : "reaction",
    title: scene.title,
    lead: forecast ? "你曾写下自己的预想，后来也记下了亲身经历。" : "遇到相似的情形，你有过不同的回应。",
    prompt: forecast ? scene.occasion + "，后来和当初" + (worried ? "担心" : "预想") + "的一样吗？" : scene.question,
    steps,
    sources: kept.map(row => row.line.source())
  };
}

/** Read chronological, privacy-filtered original sentences. Each sentence
 * contributes to at most one situation and only selected quotes are resolved. */
export function actionReflections(lines: ReflectionLine[]): Reflection[] {
  const groups = new Map<Scene, Action[]>();
  for (const line of lines) {
    const row = inspectAction(line);
    if (!row) continue;
    if (!groups.has(row.scene)) groups.set(row.scene, []);
    groups.get(row.scene).push(row);
  }
  const found: Reflection[] = [];
  for (const [scene, rows] of groups) {
    const reflection = assemble(scene, rows);
    if (reflection) found.push(reflection);
  }
  return found;
}
