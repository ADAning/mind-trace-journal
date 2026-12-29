import { normalizeCallbackHistory } from "./continuity";
import { parseLocalDate } from "./date-utils";
import { DEFAULT_SETTINGS, normalizePluginSettings } from "./defaults";
import { normalizeEchoFeedback, normalizePreferences, normalizeUserCalibratedMemory } from "./evidence";
import { readStageNames } from "./life-map/stage-names";
import { normalizeLongMemory } from "./long-memory";
import { validatePathSettings } from "./paths";
import { normalizeQuietRules } from "./reading-feedback";
import { normalizeReportReceipts } from "./report-delivery";
import { memoryFingerprint, normalizeSharedMemory, type MemoryRevision } from "./shared-memory";

// Each key is a unit of intent. A reordered list, a new preference or an edit
// to an unrelated memory must not look like a rewrite of every existing item.
const groupedSettings = new Map([
  ["provider", ["activeProvider", "credentialInitialized", "providers"]],
  ["paths", ["pathSchemaVersion", "rootFolder", "journalFolder", "reportFolder", "observationFolder"]],
  ["questions", ["coreQuestions", "coreQuestionSkippable"]],
  ["weeklyLimits", ["weeklyEventLimit", "weeklyGraphEventLimit"]]
]);
const groupedNames = new Set([...groupedSettings.values()].flat());
const singles = new Set(Object.keys(DEFAULT_SETTINGS).filter(key => !groupedNames.has(key)));
const group = (settings: any, names: string[]) => Object.fromEntries(names.map(name => [name, settings[name]]));
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const record = (value: any) => !!value && typeof value === "object" && !Array.isArray(value);

function same(a: any, b: any): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  return Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

// The old preference id contains its position in the list. Use the text as
// identity without leaving the phrase itself in a deletion marker.
const preferenceKey = (text: string) => memoryFingerprint(text) + "-" + memoryFingerprint(Array.from(text).reverse());
const preference = ({ text, date }) => ({ text, date });
const callbackKey = ({ id, date, type, status, feedback }) => JSON.stringify([id, date, type, status, feedback]);
const byId = row => row.id;
const recentFirst = (a, b) => compare(b.updatedAt, a.updatedAt);
// Day-level records have no finer timestamp. Don't let an automatic display
// from another device remove the quiet period after an explicit rejection.
const priority = row => row.feedback === "rejected" ? 2 : row.feedback === "none" ? 0 : 1;

type Collection = {
  field: string;
  label: string;
  key: (item: any) => string;
  normalize: (rows: any[], settings?: any) => any[];
  value?: (item: any) => any;
  append?: boolean;
  optional?: boolean;
  long?: boolean;
};
const collections = new Map<string, Collection>([
  ["callback", { field: "callbackHistory", label: "历史提醒", key: callbackKey,
    normalize: (rows, settings) => normalizeCallbackHistory(rows.sort((a, b) => priority(b) - priority(a)), settings?.callbackHistoryCap) }],
  ["preference", { field: "preferences", label: "已确认的偏好", key: row => preferenceKey(row.text), value: preference,
    normalize: rows => normalizePreferences(rows.sort((a, b) => compare(b.date, a.date))) }],
  ["echo", { field: "echoFeedback", label: "回声反馈", key: byId, normalize: rows => normalizeEchoFeedback(rows.sort(recentFirst)) }],
  ["calibration", { field: "userCalibratedMemory", label: "已校准的记忆", key: byId, normalize: rows => normalizeUserCalibratedMemory(rows.sort(recentFirst)) }],
  ["dismissed", { field: "dismissedConnections", label: "已隐藏的关联", key: id => id,
    normalize: rows => rows.filter(id => typeof id === "string" && /^seeing_[a-f0-9]{8}$/.test(id)).slice(-100), append: true, optional: true }],
  ["quiet", { field: "readingFeedback", label: "回望偏好", key: byId, normalize: normalizeQuietRules, append: true, optional: true }],
  ["stage", { field: "lifeStageNames", label: "人生阶段名称", key: row => row.start, normalize: readStageNames, append: true, optional: true }],
  ["thread", { field: "threads", label: "事情关联", key: byId, normalize: rows => normalizeLongMemory({ threads: rows }).threads,
    append: true, long: true }],
  ["followup", { field: "followups", label: "事件进展", key: row => row.eventId, normalize: rows => normalizeLongMemory({ followups: rows }).followups,
    append: true, long: true }]
]);
const settingLabels = new Map([
  ["security", "隐私保护"], ["historyDays", "参考近期日记"], ["provider", "模型服务"], ["paths", "存储目录"],
  ["questions", "核心问题"], ["weeklyLimits", "周记事件上限"], ["autoLockMinutes", "自动锁定时长"],
  ["weeklyReportAutoGenerate", "自动生成周记"], ["monthlyReportAutoGenerate", "自动生成月记"],
  ["customInstructions", "个人化说明"], ["weeklyReportExperience", "周记阅读选项"],
  ["journalRuledLines", "日记正文横线"], ["journalFirstLineIndent", "日记首行缩进"],
  ["aiTasksInBackground", "后台生成"], ["reflectionTone", "回应语气"], ["dashboardRange", "首页统计范围"],
  ["adaptiveQuestionLimit", "追问次数上限"], ["continuityDormantDays", "未决事项静默期"], ["callbackHistoryCap", "提醒记录上限"],
  ["weeklyReportMinimumDays", "周记最低记录天数"], ["monthlyReportMinimumWeeks", "月记最低周数"], ["monthlyGraphEventLimit", "月记星图事件上限"]
]);
const specialLabels = new Map([["aliases", "人物与主题归并"], ["revision", "记忆修正"], ["receipt", "回顾阅读状态"]]);

export function profileFieldLabel(key: string): { kind: "memory" | "setting"; label: string } {
  const [name, suffix] = key.split(":", 2);
  if (name === "setting") return { kind: "setting", label: settingLabels.get(suffix) ?? "心迹设置" };
  return { kind: "memory", label: collections.get(name)?.label ?? specialLabels.get(name) ?? "记忆" };
}

export function profileFields(data: any): Map<string, any> {
  const fields = new Map<string, any>();
  const settings = data.settings;
  for (const key of singles) fields.set("setting:" + key, settings[key]);
  for (const [key, names] of groupedSettings) fields.set("setting:" + key, group(settings, names));
  fields.set("aliases", data.longMemory?.groups ?? []);
  for (const [prefix, spec] of collections) {
    for (const row of (spec.long ? data.longMemory : data)?.[spec.field] ?? []) {
      const key = prefix + ":" + spec.key(row);
      const value = spec.value ? spec.value(row) : row;
      if (fields.has(key) && !same(fields.get(key), value)) throw new Error("同步条目的标识重复，请检查原记录。");
      fields.set(key, value);
    }
  }
  for (const [id, value] of Object.entries(data.reportReceipts ?? {})) fields.set("receipt:" + id, value);
  // Undo is another operation in the same chain, never a separate additive
  // record. Two writers may use the same revision number for different edits.
  for (const revision of data.sharedMemory?.revisions ?? []) {
    const key = "revision:" + revision.memoryId;
    if (!fields.has(key)) fields.set(key, []);
    fields.get(key).push(revision);
  }
  return structuredClone(fields);
}

function validRemoval(prefix: string, key: string): boolean {
  if (prefix === "stage") return !!parseLocalDate(key);
  if (prefix === "preference") return /^[0-9a-f]{1,8}-[0-9a-f]{1,8}$/.test(key);
  if (prefix === "dismissed") return /^seeing_[a-f0-9]{8}$/.test(key);
  if (prefix === "quiet") return /^quiet_[a-f0-9]{8}$/.test(key);
  if (prefix === "calibration") return key.length <= 160;
  if (prefix === "echo") return key.length <= 341 && key.slice(1, -1).includes("|");
  if (prefix === "callback") {
    const [id, date, type, status, feedback] = JSON.parse(key);
    const row = normalizeCallbackHistory([{ id, date, type, status, feedback }])[0];
    return !!row && callbackKey(row) === key;
  }
  return prefix === "thread" || prefix === "followup";
}

// A damaged field cannot silently become a deletion or reset a setting.
// Use the same validators as the plugin, and bind each payload to its key.
export function validateProfileField(key: string, value: any, deleted: boolean): boolean {
  try {
    if (typeof key !== "string" || key.length > 16384 || deleted !== (value === undefined)) return false;
    if (key === "aliases") {
      if (deleted || !Array.isArray(value) || !same(normalizeLongMemory({ groups: value }).groups, value)) return false;
      const members = value.flatMap(g => g.members.map(m => g.kind + ":" + m));
      return new Set(value.map(g => g.id)).size === value.length && new Set(members).size === members.length;
    }
    const colon = key.indexOf(":");
    if (colon < 1 || colon === key.length - 1) return false;
    const prefix = key.slice(0, colon), id = key.slice(colon + 1);
    if (prefix === "setting") {
      if (deleted) return false;
      const names = groupedSettings.get(id);
      if (!names && !singles.has(id)) return false;
      if (id === "paths") validatePathSettings(value);
      if (id === "security" && (!record(value) || !!value.salt !== !!value.verifier)) return false;
      const normalized = normalizePluginSettings(names ? value : { [id]: value });
      return same(names ? group(normalized, names) : normalized[id], value);
    }
    if (prefix === "receipt") {
      if (!/^(weekly|monthly):\d{4}-\d{2}-\d{2}$/.test(id) || !parseLocalDate(id.slice(-10))) return false;
      return deleted || (record(value) && same(normalizeReportReceipts({ [id]: value })[id], value));
    }
    if (prefix === "revision") {
      if (deleted) return true;
      return Array.isArray(value) && value.length > 0 && value.every(r => r.memoryId === id) &&
        same(normalizeSharedMemory({ version: 1, revisions: value }).revisions, value);
    }
    const spec = collections.get(prefix);
    if (!spec) return false;
    if (deleted) return validRemoval(prefix, id);
    const clean = spec.normalize([value])[0];
    return clean !== undefined && spec.key(clean) === id && same(spec.value ? spec.value(clean) : clean, value);
  } catch { return false; }
}

function mergedRows(spec: Collection, previous: any[], current: Map<string, any>, settings: any) {
  const retained = [], seen = new Set<string>();
  let changed = false;
  for (const row of previous) {
    const id = spec.key(row);
    if (!current.has(id)) { changed = true; continue; }
    const value = current.get(id);
    if (!same(value, spec.value ? spec.value(row) : row)) changed = true;
    retained.push(value);
    seen.add(id);
  }
  const additions = [...current.keys()].filter(id => !seen.has(id)).sort().map(id => current.get(id));
  if (!changed && !additions.length && (spec.field !== "callbackHistory" || previous.length <= settings.callbackHistoryCap)) return previous;
  const rows = spec.append ? retained.concat(additions) : additions.concat(retained);
  return spec.normalize(rows, settings);
}

function revisionLog(base: any, chains: Map<string, MemoryRevision[]>) {
  const previous = base?.revisions ?? [];
  const offsets = new Map<string, number>(), revisions: MemoryRevision[] = [];
  // Preserve the original interleaving for the common prefix. Never sort
  // edits inside a chain by a device's wall clock.
  for (const { memoryId } of previous) {
    const i = offsets.get(memoryId) ?? 0;
    const revision = chains.get(memoryId)?.[i];
    if (revision) revisions.push(revision);
    offsets.set(memoryId, i + 1);
  }
  for (const id of [...chains.keys()].sort()) revisions.push(...chains.get(id).slice(offsets.get(id) ?? 0));
  const revision = Math.max(revisions.length, (base?.revision ?? 0) + (same(previous, revisions) ? 0 : 1));
  return { version: 1, revision, revisions };
}

/** The supplied map is complete. Missing optional entries were removed on
 * purpose. The caller owns draft selection and the review snapshot. */
export function applyProfileFields(base: any, fields: ReadonlyMap<string, any>): any {
  const settings = { ...base.settings };
  const grouped = new Map<string, Map<string, any>>();
  for (const [key, value] of fields) {
    if (key === "aliases") continue;
    const colon = key.indexOf(":"), prefix = key.slice(0, colon), id = key.slice(colon + 1);
    if (prefix === "setting") {
      const names = groupedSettings.get(id);
      if (names) Object.assign(settings, group(value, names));
      else if (singles.has(id)) settings[id] = value;
    } else {
      if (!grouped.has(prefix)) grouped.set(prefix, new Map());
      grouped.get(prefix).set(id, value);
    }
  }
  const profile: any = { settings, longMemory: { version: 1, groups: fields.get("aliases") ?? [] } };
  for (const [prefix, spec] of collections) {
    const old = (spec.long ? base.longMemory : base)?.[spec.field] ?? [];
    const rows = mergedRows(spec, old, grouped.get(prefix) ?? new Map(), settings);
    const target = spec.long ? profile.longMemory : profile;
    target[spec.field] = rows;
  }
  const receipts = grouped.get("receipt") ?? new Map();
  const ordered = Object.fromEntries([...receipts.keys()].sort().map(id => [id, receipts.get(id)]));
  profile.reportReceipts = same(ordered, base.reportReceipts) ? base.reportReceipts : normalizeReportReceipts(ordered);
  profile.sharedMemory = revisionLog(base.sharedMemory, grouped.get("revision") ?? new Map());
  const result = { ...base, ...structuredClone(profile) };
  for (const spec of collections.values()) if (spec.optional && !result[spec.field].length) delete result[spec.field];
  return result;
}
