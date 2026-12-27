import { draftCoreQuestions } from "./defaults";
import { recoverSkippedAnswer, skippedJournalQuestions } from "./journal-skipped-questions";

type Answer = { kind: "core" | "adaptive"; question: string; answer: string; skippedId?: string };
type PastQuestion = {
  id: string;
  step: number;
  kind: Answer["kind"];
  question: string;
  saved?: Answer;
  skipped?: { id: string; text: string };
};
type Revision = { id: string; text?: string };

// draft.step and adaptiveCount mark how far the conversation has progressed.
// Walking back through it must leave that position and its inputBuffer intact.
export function writingNavigation(draft) {
  const history: PastQuestion[] = [];
  const skipped = skippedJournalQuestions(draft);
  const answers: Answer[] = draft.answers;
  const core = answers.filter(item => item.kind === "core");
  // A recovered answer is appended to the transcript, even if it belongs
  // before several other answers. Navigate in question order instead.
  draftCoreQuestions(draft).forEach((question, index) => {
    if (index + 1 >= draft.step) return;
    const id = `core:${index}`;
    const slot = { id, step: index + 1, kind: "core" as const, question };
    const missing = skipped.find(item => item.id === id);
    if (missing) {
      history.push({ ...slot, skipped: missing });
      return;
    }
    // Custom prompts can repeat. Prefer an exact slot when a skip was filled later.
    let match = core.findIndex(item => item.skippedId === id);
    if (match < 0) match = core.findIndex(item => !item.skippedId && item.question === question);
    if (match >= 0) history.push({ ...slot, saved: core.splice(match, 1)[0] });
  });
  answers.filter(item => item.kind === "adaptive").forEach((saved, index) => {
    history.push({ id: `adaptive:${index}`, step: index + 1, kind: "adaptive", question: saved.question, saved });
  });
  const revision: Revision | undefined = draft.revisiting;
  const index = history.findIndex(item => item.id === revision?.id);
  const current = history[index];
  return {
    current,
    edit: current ? revision : undefined,
    previous: current ? history[index - 1] : history.at(-1),
    next: current ? history[index + 1] : undefined
  };
}

export async function moveWritingQuestion(draft, from: PastQuestion | undefined, to: PastQuestion | undefined,
  persist: (draft: any) => Promise<void>) {
  const edit: Revision | undefined = draft.revisiting;
  const original = from?.saved?.answer ?? from?.skipped?.text;
  const value = edit?.text?.trim();
  if (to) draft.revisiting = { id: to.id };
  else delete draft.revisiting;
  try {
    if (from?.skipped && value) {
      const recovered = await recoverSkippedAnswer(draft, from.id, value, persist);
      if (!recovered) throw new Error("这题的补答已更新，请重新查看");
    } else {
      if (from?.saved && value) from.saved.answer = value;
      if (from?.skipped && edit.text !== undefined) from.skipped.text = edit.text;
      await persist(draft);
    }
  } catch (error) {
    if (from?.saved) from.saved.answer = original;
    if (from?.skipped) from.skipped.text = original;
    if (edit) draft.revisiting = edit;
    else delete draft.revisiting;
    throw error;
  }
}
