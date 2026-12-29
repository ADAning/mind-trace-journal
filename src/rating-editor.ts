import { Modal, type App } from "obsidian";
import type { SelfRatings } from "./metrics";
import { quickDateLabel } from "./record-date";
import { renderWritingRatings } from "./record-writing";
import { writingActions, writingDialog } from "./writing-dialog";

type Host = {
  app: App;
  isPrivacyUnlocked(): boolean;
  trackOperation(operation: RatingEditor): boolean;
  untrackOperation(operation: RatingEditor): void;
};
type Save = (ratings: SelfRatings) => Promise<void>;

export function ratingAction(host: Host, day: string, ratings: Record<keyof SelfRatings, { selfScore: number | null }>, save: Save) {
  const initial = { mood: ratings.mood.selfScore, energy: ratings.energy.selfScore, stress: ratings.stress.selfScore };
  const label = Object.values(initial).includes(null) ? "补自评" : "修改自评";
  return { label, open: () => new RatingEditor(host, day, label, initial, save).open() };
}

class RatingEditor extends Modal {
  private closed = false;
  constructor(private host: Host, private day: string, private label: string, private initial: SelfRatings, private save: Save) {
    super(host.app);
  }
  cancelFromPlugin() { this.close(); }
  onClose() {
    this.closed = true;
    this.host.untrackOperation(this);
    this.contentEl.empty();
  }
  onOpen() {
    if (!this.host.isPrivacyUnlocked() || !this.host.trackOperation(this)) { this.close(); return; }
    this.modalEl.addClass("mt-rating-modal");
    const root = writingDialog(this, this.label, "activity", false);
    root.createDiv({ cls: "mt-quick-date", text: quickDateLabel(this.day) + " · 可以只填一项" });
    const panel = root.createDiv({ cls: "mind-trace-view" }).createDiv({ cls: "mt-journal-folio mt-record" });
    const values = { ...this.initial };
    const sync = () => {
      submit.disabled = (Object.keys(values) as (keyof SelfRatings)[]).every(key => values[key] === this.initial[key]);
      submit.setText(Object.values(values).every(value => value === null) && !submit.disabled ? "确认清空自评" : "保存自评");
    };
    renderWritingRatings(panel, values, false, sync);
    const focus = panel.querySelector<HTMLInputElement>(".mt-record-scale:not([data-level]) input") ??
      panel.querySelector<HTMLInputElement>("input:checked");
    const error = root.createDiv({ cls: "mt-rating-error", attr: { role: "alert" } });
    const { cancel, submit } = writingActions(this, focus, "保存自评", () => void commit());
    const commit = async () => {
      if (this.closed || submit.disabled || !this.host.isPrivacyUnlocked()) return;
      submit.disabled = cancel.disabled = true;
      panel.inert = true;
      error.empty();
      try {
        await this.save({ ...values });
        if (!this.closed) this.close();
      } catch (e) {
        if (this.closed) return;
        panel.inert = cancel.disabled = false;
        sync();
        error.setText(e instanceof Error ? e.message : "自评未保存，请重试。");
      }
    };
    sync();
  }
}
