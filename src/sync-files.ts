import { normalizePath, type App, type DataAdapter } from "obsidian";
import { validReviewSnapshot } from "./sync-review";

export type DeviceCell = { key: string; clock: Record<string, number>; at: string; value?: any };
type Pointer = { slot: 0 | 1; digest: string };
export type DeviceFile = { device: string; sequence: number; cells: DeviceCell[] };
type ReadFile = DeviceFile & { raw: string; pointer?: Pointer };
const localKey = "mind-trace-journal:sync-writer:v1";
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const statePrefix = "mt-state-v1-";
const analysisKey = "review:snapshot";
function validId(id: unknown): id is string {
  return typeof id === "string" && idPattern.test(id);
}
function verify(pass: unknown): asserts pass {
  if (!pass) throw new Error("同步文件未下载完整、已回退或格式异常。已保留本机版本，请稍后重新检查。");
}
export async function contentId(raw: string) {
  // Hash the exact JSON code units, including any unmatched surrogate.
  const bytes = new DataView(new ArrayBuffer(raw.length * 2));
  for (let i = 0; i < raw.length; i++) bytes.setUint16(2 * i, raw.charCodeAt(i), true);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.buffer)),
    byte => byte.toString(16).padStart(2, "0")).join("");
}
function parse(raw: string) {
  try { return JSON.parse(raw); } catch { throw new Error("同步文件尚未写完或无法读取，请稍后重新检查。"); }
}
type Known = Record<string, { sequence: number; digest: string }>;
export class SyncUnavailable extends Error {
  constructor(message = "同步文件尚未下载完整或无法读取。") { super(message); }
}
export class BaselineChanged extends SyncUnavailable {
  constructor() { super("旧版 data.json 已变化。请先更新所有设备上的心迹，再核对原文件。"); }
}

/**
 * The host's hidden plugin folder is not indexed by Vault. Each installation
 * owns exactly one head here. Nothing writes through another device's path.
 * A large analysis alternates between two checked slots: a failed write
 * cannot make the last published head point at an incomplete analysis.
 */
export class SyncFiles {
  readonly device: string;
  private known: Known;
  private rememberPending = false;
  private baselineStamp?: string;
  private current = new Map<string, ReadFile>();
  private adapter: DataAdapter;
  private constructor(private app: App, private dir: string, private base: string) {
    this.adapter = app.vault.adapter;
    const local = app.loadLocalStorage(localKey);
    if (local !== null && local !== undefined) {
      verify(validId(local.device) && local.known && typeof local.known === "object" && !Array.isArray(local.known));
      for (const [id, seen] of Object.entries(local.known as Known)) {
        verify(validId(id) && Number.isSafeInteger(seen?.sequence) && seen.sequence > 0 && typeof seen.digest === "string");
      }
      this.device = local.device;
      this.known = local.known;
    } else {
      this.device = crypto.randomUUID();
      this.known = {};
      this.remember();
      verify(app.loadLocalStorage(localKey)?.device === this.device);
    }
  }
  static async open(app: App, dir: string, baseline: string) {
    return new SyncFiles(app, normalizePath(dir), await contentId(baseline));
  }
  invalidateBaseline() { this.baselineStamp = undefined; }
  private async checkBaseline() {
    const path = normalizePath(this.dir + "/data.json");
    const stat = await this.adapter.stat(path);
    const stamp = stat ? [stat.ctime, stat.mtime, stat.size].join("-") : "absent";
    if (stamp === this.baselineStamp) return;
    const raw = stat ? JSON.stringify(parse(await this.adapter.read(path))) : "null";
    if (await contentId(raw) !== this.base) throw new BaselineChanged();
    this.baselineStamp = stamp;
  }
  private remember() {
    this.rememberPending = true;
    this.app.saveLocalStorage(localKey, { device: this.device, known: this.known });
    this.rememberPending = false;
  }
  private headPath(device: string) {
    return normalizePath(this.dir + "/" + statePrefix + device + ".json");
  }
  private slotPath(device: string, slot: number) {
    return normalizePath(this.dir + "/mt-review-v1-" + device + "-" + slot + ".json");
  }
  private async readOne(device: string, raw: string, check: (cell: DeviceCell) => boolean) {
    const cached = this.current.get(device);
    if (cached?.raw === raw) return cached;
    const { checksum, ...file } = parse(raw);
    verify(file?.version === 1 && file.device === device && Array.isArray(file.cells)
      && Number.isSafeInteger(file.sequence) && file.sequence > 0);
    // The first v1 build had the same cell format and no head checksum.
    // Verify any checksum present. The next edit upgrades that device's file.
    if (checksum !== undefined) verify(typeof checksum === "string" && await contentId(JSON.stringify(file)) === checksum);
    if (file.base !== this.base) throw new BaselineChanged();
    const keys = new Set<string>();
    let pointer: Pointer | undefined;
    for (const cell of file.cells) {
      verify(typeof cell?.key === "string" && cell.key.length <= 16384 && !keys.has(cell.key)
        && typeof cell.at === "string" && Number.isFinite(Date.parse(cell.at))
        && cell.clock && !Array.isArray(cell.clock) && Number.isSafeInteger(cell.clock[device])
        && cell.clock[device] <= file.sequence);
      keys.add(cell.key);
      for (const [id, n] of Object.entries(cell.clock)) verify(validId(id) && Number.isSafeInteger(n) && Number(n) > 0);
      if (cell.key === analysisKey) {
        pointer = cell.value;
        verify(pointer && (pointer.slot === 0 || pointer.slot === 1) && typeof pointer.digest === "string");
        if (cached?.pointer?.digest === pointer.digest) {
          cell.value = cached.cells.find(c => c.key === analysisKey)?.value;
        } else {
          const body = await this.adapter.read(this.slotPath(device, pointer.slot));
          verify(await contentId(body) === pointer.digest);
          cell.value = parse(body);
        }
        verify(validReviewSnapshot(cell.value));
      } else verify(check(cell));
    }
    verify(file.cells.some(cell => cell.clock[device] === file.sequence));
    verify(!cached || cached.cells.every(cell => keys.has(cell.key)));
    return { device, sequence: file.sequence, cells: file.cells, raw, pointer } as ReadFile;
  }
  async scan(check: (cell: DeviceCell) => boolean): Promise<DeviceFile[]> {
    await this.checkBaseline();
    const names = (await this.adapter.list(this.dir)).files;
    const next = new Map<string, ReadFile>();
    const known: Known = {};
    for (const path of names.sort()) {
      const name = path.slice(path.lastIndexOf("/") + 1);
      if (name === ".data.json.icloud") verify(false);
      if (name.startsWith("." + statePrefix) && name.endsWith(".icloud")) verify(false);
      if (!name.startsWith(statePrefix)) continue;
      const id = name.slice(statePrefix.length, -5);
      verify(validId(id) && this.headPath(id) === path && !next.has(id));
      const raw = await this.adapter.read(path);
      const file = await this.readOne(id, raw, check);
      const prior = this.known[id];
      const digest = this.current.get(id) === file && prior ? prior.digest : await contentId(raw);
      verify(!prior || file.sequence > prior.sequence || (file.sequence === prior.sequence && digest === prior.digest));
      known[id] = { sequence: file.sequence, digest };
      next.set(id, file);
    }
    // A missing writer may contain the only deletion marker for an old draft.
    // Never infer a deletion (or resurrect that draft) from a missing file.
    verify(Object.keys(this.known).every(id => next.has(id)));
    // On a new installation an incoming head can itself tell us that an
    // earlier update on a different device still hasn't arrived.
    for (const { cells } of next.values()) for (const cell of cells) {
      for (const [id, version] of Object.entries(cell.clock)) verify(next.get(id)?.sequence >= version);
    }
    this.current = next;
    if (this.rememberPending || JSON.stringify(this.known) !== JSON.stringify(known)) {
      this.known = known;
      this.remember();
    }
    return [...next.values()];
  }
  get files(): DeviceFile[] { return [...this.current.values()]; }
  get own() { return this.current.get(this.device); }

  async commit(cells: DeviceCell[], sequence: number, stillValid?: () => boolean) {
    await this.checkBaseline();
    const device = this.device;
    const prior = this.own;
    const path = this.headPath(device);
    verify(sequence === (prior?.sequence ?? 0) + 1 && this.app.loadLocalStorage(localKey)?.device === device);
    const exists = await this.adapter.exists(path);
    verify(exists === !!prior);
    if (prior) verify((await this.adapter.read(path)) === prior.raw);
    let pointer = prior?.pointer;
    const analysis = cells.find(c => c.key === analysisKey);
    if (analysis && analysis !== prior?.cells.find(c => c.key === analysisKey)) {
      const body = JSON.stringify(analysis.value);
      const slot = pointer?.slot === 0 ? 1 : 0;
      pointer = { slot, digest: await contentId(body) };
      const slotPath = this.slotPath(device, slot);
      await this.adapter.write(slotPath, body);
      verify((await this.adapter.read(slotPath)) === body);
    }
    const payload = { version: 1, device, base: this.base, sequence,
      cells: cells.map(c => c.key === analysisKey ? { ...c, value: pointer } : c) };
    const raw = JSON.stringify({ ...payload, checksum: await contentId(JSON.stringify(payload)) });
    const digest = await contentId(raw);
    if (prior) {
      await this.adapter.process(path, current => {
        verify(current === prior.raw && (!stillValid || stillValid()));
        return raw;
      });
    } else {
      verify(!await this.adapter.exists(path));
      verify(!stillValid || stillValid());
      await this.adapter.write(path, raw);
    }
    verify((await this.adapter.read(path)) === raw);
    this.current.set(device, { device, sequence, cells, raw, pointer });
    this.known[device] = { sequence, digest };
    // The checked file is already durable. A cache error at this point
    // must not make callers roll back and later overwrite that change.
    try { this.remember(); } catch { /* Refresh the watermark on the next scan. */ }
  }
}
