export type LlmGenerationMetadata = {
  provider: string;
  model: string;
};

export function normalizeLlmGenerationMetadata(value: any): LlmGenerationMetadata | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const provider = typeof value.provider === "string" ? value.provider.trim() : "";
  const model = typeof value.model === "string" ? value.model.trim() : "";
  return provider.length > 0 && model.length > 0 ? { provider, model } : null;
}

export function llmGenerationFromProvider(provider: any): LlmGenerationMetadata | null {
  return normalizeLlmGenerationMetadata(provider?.generationMetadata?.());
}

export function llmFrontmatterLines(value: any): string[] {
  const generation = normalizeLlmGenerationMetadata(value);
  return generation === null ? [] : [
    `llm-provider: ${JSON.stringify(generation.provider)}`,
    `llm-model: ${JSON.stringify(generation.model)}`
  ];
}

export function mergeLlmGenerationMetadata(values: any[]): { providers: string[]; models: string[] } {
  const generations = values.flatMap((value) => {
    const generation = normalizeLlmGenerationMetadata(value);
    return generation === null ? [] : [generation];
  });
  return {
    providers: [...new Set(generations.map((item) => item.provider))],
    models: [...new Set(generations.map((item) => item.model))]
  };
}

export function llmCollectionFrontmatterLines(values: any[]): string[] {
  const { providers, models } = mergeLlmGenerationMetadata(values);
  return [
    ...(providers.length > 0 ? [`llm-providers: [${providers.map((value) => JSON.stringify(value)).join(", ")}]`] : []),
    ...(models.length > 0 ? [`llm-models: [${models.map((value) => JSON.stringify(value)).join(", ")}]`] : [])
  ];
}
