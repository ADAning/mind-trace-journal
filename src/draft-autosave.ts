/** Identify an unfinished answer independently of the currently mounted view. */
export function draftInputKey(draft, question: string) {
  return JSON.stringify([draft.step, draft.adaptiveCount, question]);
}
export function draftInputText(draft, question: string) {
  const input = draft.inputBuffer;
  return input?.key === draftInputKey(draft, question) && typeof input.text === "string" ? input.text : "";
}
export function storeDraftInput(draft, key: string, question: string, text: string) {
  if (draft.generated !== null || draftInputKey(draft, question) !== key) return false;
  draft.inputBuffer = { key, text };
  return true;
}
/** Serialize writes and coalesce pending snapshots, so slow disk writes cannot
 * replace a newer answer (or resurrect a draft after it was cleared). */
export class DraftDataWriter {
  private active: Promise<void> | null = null;
  private pending: { data: unknown } | null = null;
  constructor(private write: (data: any) => Promise<void>,
    private capture: (data: any) => unknown = data => JSON.parse(JSON.stringify(data))) {}
  get busy() { return this.active !== null; }
  save(data: unknown): Promise<void> {
    this.pending = { data: this.capture(data) };
    if (this.active === null) this.active = this.drain();
    return this.active;
  }
  private async drain() {
    try {
      while (this.pending) {
        const snapshot = this.pending;
        this.pending = null;
        await Promise.resolve().then(() => this.write(snapshot.data));
      }
    } finally {
      this.pending = null;
      this.active = null;
    }
  }
}
