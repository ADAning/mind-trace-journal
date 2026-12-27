// A proof can be between valid states (an empty title, an unfinished event,
// two facets temporarily sharing a name). Only validate on explicit save.
type Input = { value: string };
type Fields = {
  diary: Input;
  facets: { category: Input; summary: Input }[];
  insights: Input[];
  action: Input[];
  selfQuestion: Input[];
  themes: { values: string[]; input: Input };
  ratings: Record<string, { getValue(): number }>;
  events: unknown[];
};

export function readProof(title: Input, fields: Fields, pendingEvents?: { events: unknown[]; focusIndex: number }) {
  const values = (inputs: Input[]) => inputs.map(input => input.value);
  const { mood, energy, stress } = fields.ratings;
  return {
    ratings: { mood: mood?.getValue() ?? null, energy: energy?.getValue() ?? null, stress: stress?.getValue() ?? null },
    proof: {
      journalTitle: title.value,
      diary: fields.diary.value,
      facets: fields.facets.map(field => ({ category: field.category.value, summary: field.summary.value })),
      insights: values(fields.insights),
      microAction: values(fields.action),
      selfQuestion: values(fields.selfQuestion),
      themes: [...fields.themes.values],
      themeInput: fields.themes.input.value,
      events: [...fields.events],
      pendingEvents
    }
  };
}

// The view may be replaced while a write is in flight. Update the same draft
// synchronously for navigation, and let the plugin's data writer serialize I/O.
export function watchProof(
  draft: any, read: () => ReturnType<typeof readProof>, active: () => boolean,
  persist: () => Promise<void>, status: (message: string, error?: unknown) => void
) {
  const generated = draft.generated;
  let proof = draft.proof;
  let previous = JSON.stringify(read());
  let revision = 0;
  const current = () => active() && draft.generated === generated && draft.proof === proof;
  return function update(retry = false) {
    if (!current()) return;
    const next = read();
    const snapshot = JSON.stringify(next);
    if (!retry && snapshot === previous) return;
    previous = snapshot;
    draft.ratings = next.ratings;
    draft.proof = proof = next.proof;
    const id = ++revision;
    status("暂存中…");
    void persist().then(() => {
      if (id === revision && current()) status("校样已暂存");
    }).catch(error => {
      if (id === revision) status("暂存失败", error);
    });
  };
}

// Keep only the two editions. Questions, answers and the selected day always
// belong to the live draft. A later recovered answer must not be marked used
// by an edition that never saw it.
function edition(draft: any) {
  const { generated, proof, ratings, aiAssessment, generation, recoveredAnswersPending } = draft;
  return { generated, proof, ratings, aiAssessment, generation, recoveredAnswersPending };
}

export async function replaceProof(
  draft: any, persist: () => Promise<void>,
  fresh?: { generated: unknown; aiAssessment: unknown; generation: unknown }
) {
  const prior = draft.previousProof;
  if (!fresh && !prior) return;
  const before = edition(draft);
  const previousProof = before.generated ? {
    ...before, answerCount: draft.answers.length, newer: !fresh && !prior.newer
  } : undefined;
  if (fresh) {
    Object.assign(draft, fresh);
    delete draft.proof;
    delete draft.recoveredAnswersPending;
  } else {
    Object.assign(draft, edition(prior));
    if (draft.answers.length !== prior.answerCount) draft.recoveredAnswersPending = true;
  }
  draft.previousProof = previousProof;
  try {
    await persist();
  } catch (error) {
    if (draft.previousProof === previousProof) Object.assign(draft, before, { previousProof: prior });
    throw error;
  }
}
