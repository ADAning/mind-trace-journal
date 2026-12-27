import { draftCoreQuestions, configuredCoreQuestionSkippable } from "./defaults";

export function skippedJournalQuestions(draft: any): any[] {
  if (!Array.isArray(draft.skippedQuestions)) draft.skippedQuestions = [];
  // Recover core questions skipped in drafts created before this feature.
  const questions = draftCoreQuestions(draft);
  questions.forEach((question, index) => {
    if (index + 1 < draft.step && configuredCoreQuestionSkippable(draft)[index] &&
        !draft.answers.some(item => item.kind === "core" && item.question === question) &&
        !draft.skippedQuestions.some(item => item.id === `core:${index}`)) {
      draft.skippedQuestions.push({ id: `core:${index}`, question, kind: "core", text: "", recovered: false });
    }
  });
  return draft.skippedQuestions.filter(item => item && typeof item.question === "string" && !item.recovered);
}
export function rememberSkippedQuestion(draft: any, question: string, kind: string, id: string, text = "") {
  skippedJournalQuestions(draft);
  if (!draft.skippedQuestions.some(item => item.id === id)) draft.skippedQuestions.push({ id, question, kind, text, recovered: false });
}
export async function recoverSkippedAnswer(draft: any, id: string, text: string, persist: (draft: any) => Promise<any>) {
  const item = skippedJournalQuestions(draft).find(item => item.id === id);
  if (!item || !text.trim()) return false;
  const answer = { question: item.question, answer: text.trim(), kind: item.kind, skippedId: id };
  const previousFlag = draft.recoveredAnswersPending;
  draft.answers.push(answer); item.recovered = true; item.text = text;
  if (draft.generated) draft.recoveredAnswersPending = true;
  try { await persist(draft); }
  catch (error) {
    draft.answers = draft.answers.filter(entry => entry !== answer);
    item.recovered = false; draft.recoveredAnswersPending = previousFlag;
    throw error;
  }
  return true;
}
