import { parseLocalDate } from "../date-utils";

export type StageName = { start: string; end: string; title: string };
type Interval = Pick<StageName, "start" | "end">;
const titleOf = (raw: unknown) => typeof raw === "string" ? raw.replace(/\s+/gu, " ").trim() : "";
const valid = (span: Interval) => !!span && parseLocalDate(span.start) && parseLocalDate(span.end) && span.start <= span.end;

export function readStageNames(value: unknown): StageName[] {
  const byStart = new Map<string, StageName>();
  for (const item of Array.isArray(value) ? value : []) {
    const title = titleOf(item?.title);
    if (valid(item) && title && Array.from(title).length <= 48) {
      byStart.set(item.start, { start: item.start, end: item.end, title });
    }
  }
  return [...byStart.values()];
}

// Anchor a name to the dates it was given for, never an array position.
// A growing last chapter can keep its name. Avoid assigning the same name
// to unrelated chapters after backfilling or removing older days.
export function nameFor(span: Interval, names: StageName[]) {
  return names.find(item => item.start === span.start && span.end >= item.end);
}

export function changedNames(names: StageName[], span: Interval, expected: string, raw: string) {
  if (!valid(span) || typeof raw !== "string") throw new Error("无法识别这段日期");
  const title = titleOf(raw);
  if (Array.from(title).length > 48) throw new Error("阶段名请写在 48 个字以内");
  if ((nameFor(span, names)?.title ?? "") !== expected) throw new Error("阶段名已更新，请重新打开后再试");
  const next = names.filter(item => item.start !== span.start);
  if (title) next.push({ start: span.start, end: span.end, title });
  return next;
}
