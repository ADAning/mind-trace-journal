import type { App } from "obsidian";
import { parseLocalDate, parseLocalTime } from "./date-utils";
import { applyProfileFields, profileFieldLabel, profileFields, validateProfileField } from "./sync-fields";
import { SyncFiles, type DeviceCell, type DeviceFile } from "./sync-files";
import { joinReviewFlags, reviewFromParts, reviewParts, validReviewFlags, validReviewSnapshot } from "./sync-review";
import type { ReviewState } from "./review-engine";

export type SyncVersion = { id: string; local: boolean; updatedAt: string; deleted: boolean; value: any };
export type SyncConflict = {
  key: string; kind: "draft" | "setting" | "memory" | "review";
  label: string; day?: string; signature: string; versions: SyncVersion[];
};
export type SyncStatus = { enabled: boolean; devices: number; pending: boolean; problem: string; conflicts: SyncConflict[] };
type Clock = DeviceCell["clock"];
type Branch = DeviceCell & { device: string };
type Captured = { day: string; values: Map<string, any> };
type Selection = { clock: Clock; value: any };
type Projection = {
  choices: Map<string, Selection>; conflicts: SyncConflict[];
  alternatives: Map<string, Branch[]>; signature: string;
};

const activeKey = "mind-trace-journal:active-day:v1";
const snapshotKey = "review:snapshot", flagsKey = "review:flags";
const equal = (a: any, b: any) => a === b || JSON.stringify(a) === JSON.stringify(b);
const identity = (row: Branch) => row.device + ":" + row.clock[row.device];
const draftKey = (day: string) => "draft:" + day;
const changedKeys = (a: Map<string, any>, b: Map<string, any>) =>
  [...new Set([...a.keys(), ...b.keys()])].filter(key => !equal(a.get(key), b.get(key)));

function validate({ key, value }: DeviceCell) {
  if (key === flagsKey) return validReviewFlags(value);
  if (key === snapshotKey) return validReviewSnapshot(value);
  if (!key.startsWith("draft:")) return validateProfileField(key, value, value === undefined);
  const day = key.slice(6);
  if (!parseLocalDate(day)) return false;
  if (value === undefined) return true;
  return !!value && value.entryDate === day && !!parseLocalTime(value.entryTime) &&
    Array.isArray(value.answers) && value.answers.every(a => a && typeof a.answer === "string") &&
    Number.isInteger(value.step) && value.step >= 0 && !!value.ratings && !value.untouched &&
    (!value.inputBuffer || typeof value.inputBuffer.text === "string");
}

// Version vectors are per field, never per whole file. A write can only
// acknowledge versions of this field actually presented to the writer.
function covers(a: Clock, b: Clock) {
  return Object.entries(b).every(([id, n]) => (a[id] ?? 0) >= n);
}
function joined(rows: Branch[]): Clock {
  const clock: Clock = {};
  for (const { clock: vector } of rows) {
    for (const [device, n] of Object.entries(vector)) clock[device] = Math.max(clock[device] ?? 0, n);
  }
  return clock;
}
function label(key: string): Pick<SyncConflict, "kind" | "label" | "day"> {
  if (key.startsWith("draft:")) return { kind: "draft", day: key.slice(6), label: "日记草稿" };
  if (key === snapshotKey) return { kind: "review", label: "回顾与反馈" };
  return profileFieldLabel(key);
}
function priority(row: Branch, local: string) {
  // While the user compares branches, never silently weaken a privacy gate
  // or make an unanswered edit disappear behind a concurrent deletion.
  if (row.key === "setting:security") return row.value?.enabled ? 10 : 0;
  if (row.key === "setting:historyDays" || row.key === "setting:autoLockMinutes") return -Number(row.value);
  if (row.key === "setting:weeklyReportAutoGenerate" || row.key === "setting:monthlyReportAutoGenerate") return row.value ? 0 : 1;
  if (row.key.startsWith("draft:") && row.value === undefined) return -1;
  if (row.key.startsWith("revision:") && ["paused", "rejected", "expired"].includes(row.value?.at(-1)?.status)) return 10;
  if ((row.key.startsWith("quiet:") || row.key.startsWith("dismissed:")) && row.value !== undefined) return 10;
  return row.device === local ? 1 : 0;
}

function project(files: DeviceFile[], local: string): Projection {
  const byKey = new Map<string, Branch[]>();
  for (const file of files) for (const cell of file.cells) {
    if (!byKey.has(cell.key)) byKey.set(cell.key, []);
    byKey.get(cell.key).push({ ...cell, device: file.device });
  }
  const choices = new Map<string, Selection>(), alternatives = new Map<string, Branch[]>();
  const conflicts: SyncConflict[] = [];
  for (const [key, rows] of byKey) {
    const heads = rows.filter(a => !rows.some(b => a !== b && covers(b.clock, a.clock)));
    if (!heads.length) throw new Error("设备记录的版本关系异常，已停止合并。");
    if (key === flagsKey) {
      choices.set(key, { clock: joined(heads), value: joinReviewFlags(heads.map(r => r.value)) });
      continue;
    }
    const sorted = heads.sort((a, b) => priority(b, local) - priority(a, local) ||
      b.at.localeCompare(a.at) || a.device.localeCompare(b.device));
    const groups: Branch[][] = [];
    for (const head of sorted) {
      const existing = groups.find(items => equal(items[0].value, head.value));
      if (existing) existing.push(head); else groups.push([head]);
    }
    choices.set(key, { clock: joined(groups[0]), value: groups[0][0].value });
    if (groups.length === 1) continue;
    alternatives.set(key, heads);
    conflicts.push({ key, ...label(key), signature: heads.map(identity).sort().join("|"),
      versions: groups.map(([r]) => ({ id: identity(r), local: r.device === local, updatedAt: r.at,
        deleted: r.value === undefined, value: r.value })) });
  }
  return { choices, alternatives, conflicts, signature: files.map(f => f.device + ":" + f.sequence).sort().join("|") };
}

export class DeviceSync {
  private seed: Captured;
  private accepted: Captured;
  private clocks = new Map<string, Clock>();
  private signature = "";
  private current: Projection;
  private cached = new WeakMap<ReviewState, ReturnType<typeof reviewParts>>();
  private constructor(private app: App, private files: SyncFiles, private base: any) {
    this.seed = this.capture(base);
    this.accepted = this.seed;
  }
  static async open(app: App, dir: string, legacy: string, baseline: any) {
    const files = await SyncFiles.open(app, dir, legacy);
    const state = new DeviceSync(app, files, structuredClone(baseline));
    await state.read();
    return state;
  }
  get devices() { return new Set([this.files.device, ...this.files.files.map(d => d.device)]).size; }
  get conflicts() { return this.current.conflicts; }
  get pending() { return this.signature !== this.current.signature; }
  get pendingVersion() { return this.pending ? this.current.signature : ""; }
  get hasWriters() { return this.files.files.length > 0; }
  invalidateBaseline() { this.files.invalidateBaseline(); }
  draftChanged(day: string) {
    const key = draftKey(day);
    const choice = this.current.choices.get(key);
    return this.current.alternatives.has(key) || !!choice && !covers(this.clocks.get(key) ?? {}, choice.clock);
  }
  get recallChanged() {
    if (!this.pending) return false;
    for (const [key, choice] of this.current.choices) {
      if (key.startsWith("draft:") || key.startsWith("receipt:") || key === flagsKey) continue;
      if (key.startsWith("setting:") && !["setting:historyDays", "setting:security", "setting:provider",
        "setting:customInstructions", "setting:paths"].includes(key)) continue;
      if (!covers(this.clocks.get(key) ?? {}, choice.clock)) return true;
    }
    return false;
  }

  capture(data: any): Captured {
    // Review updates replace the immutable graph. Don't serialize its (often
    // megabyte-sized) evidence strings again on every keystroke.
    const values = profileFields(data);
    for (const draft of [data.draft, ...Object.values(data.otherDrafts ?? {})]) {
      if (draft && !draft.untouched) values.set(draftKey(draft.entryDate), structuredClone(draft));
    }
    if (!this.cached.has(data.reviewState)) this.cached.set(data.reviewState, reviewParts(data.reviewState));
    const { snapshot, flags } = this.cached.get(data.reviewState);
    values.set(snapshotKey, snapshot);
    values.set(flagsKey, flags);
    return { values, day: data.draft?.entryDate ?? "" };
  }
  locallyChanged(data: any) { return changedKeys(this.accepted.values, this.capture(data).values).length > 0; }
  async read() {
    this.current = project(await this.files.scan(validate), this.files.device);
    return this.pending;
  }
  materialize(day?: string) {
    const fields = new Map(this.seed.values);
    for (const [key, choice] of this.current.choices) {
      if (choice.value === undefined) fields.delete(key);
      else fields.set(key, choice.value);
    }
    const drafts = new Map<string, any>();
    for (const [key, value] of fields) {
      if (key.startsWith("draft:")) {
        drafts.set(key.slice(6), structuredClone(value));
        fields.delete(key);
      }
    }
    const snapshot = fields.get(snapshotKey), flags = fields.get(flagsKey);
    fields.delete(snapshotKey); fields.delete(flagsKey);
    const data = applyProfileFields(this.base, fields);
    const activeDay = day ?? this.app.loadLocalStorage(activeKey) ?? this.seed.day;
    const selected = drafts.has(activeDay) ? activeDay : [...drafts.keys()].sort().at(-1);
    data.draft = drafts.get(selected) ?? null;
    drafts.delete(selected);
    if (drafts.size) data.otherDrafts = Object.fromEntries(drafts);
    else delete data.otherDrafts;
    const reviewState = !this.current.choices.has(snapshotKey) && !this.current.choices.has(flagsKey)
      ? this.base.reviewState : reviewFromParts(snapshot, flags);
    // Nothing exposed to the editor may alias a stored branch or the seed.
    return structuredClone({ ...data, reviewState });
  }
  accept(data: any) {
    this.accepted = this.capture(data);
    this.clocks = new Map([...this.current.choices].map(([k, v]) => [k, v.clock]));
    this.signature = this.current.signature;
  }
  async write(next: Captured) {
    const changes = changedKeys(this.accepted.values, next.values);
    if (changes.length) {
      const patch = changes.map(key => ({ key, value: next.values.get(key), clock: this.clocks.get(key) ?? {} }));
      const updated = await this.commit(patch);
      for (const row of updated) this.clocks.set(row.key, row.clock);
    }
    if (this.accepted.day !== next.day) {
      try { this.app.saveLocalStorage(activeKey, next.day || null); }
      catch { /* Losing the cursor must not lose or roll back a saved answer. */ }
    }
    this.accepted = next;
  }
  async resolve(conflict: SyncConflict, versionId: string, safe: () => boolean) {
    await this.read();
    const current = this.current.conflicts.find(c => c.key === conflict.key);
    const version = current?.versions.find(v => v.id === versionId);
    if (!current || !version || conflict.signature !== current.signature || !safe()) {
      throw new Error("版本已经变化，请重新核对。");
    }
    // This is the only operation that observes *all* distinct alternatives.
    await this.commit([{ key: current.key, value: version.value, clock: joined(this.current.alternatives.get(current.key)) }], safe);
  }
  private async commit(patch: SelectionWithKey[], resolving?: () => boolean) {
    const own = this.files.own, device = this.files.device, sequence = (own?.sequence ?? 0) + 1;
    const cells = new Map((own?.cells ?? []).map(c => [c.key, c]));
    const updated: DeviceCell[] = [];
    const at = new Date().toISOString();
    for (const { key, value, clock } of patch) {
      const previous = cells.get(key);
      if (previous && !covers(clock, previous.clock)) throw new Error("这项内容另有版本，请先在多设备同步中核对。");
      const row: DeviceCell = { key, clock: { ...clock, [device]: sequence }, at };
      if (value !== undefined) row.value = value;
      if (!validate(row)) throw new Error("记录格式异常，已停止同步本次修改。");
      cells.set(key, row);
      updated.push(row);
    }
    const pending = this.pending;
    await this.files.commit([...cells.values()], sequence, resolving);
    this.current = project(this.files.files, device);
    if (!pending && !resolving) this.signature = this.current.signature;
    return updated;
  }
}
type SelectionWithKey = Selection & { key: string };
