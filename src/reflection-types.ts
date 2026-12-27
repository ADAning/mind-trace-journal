import type { SeeingSource } from "./seeing-discoveries";

/** A single eligible sentence. Search keys are local only. The source must
 * point at the exact original, including punctuation and session identity. */
export type ReflectionLine = {
  date: string;
  text: string;
  fact: string;
  excluded: string[];
  source: () => SeeingSource;
  reply?: { effect: 1 | -1; source: () => SeeingSource };
};

export type Reflection = {
  type: "expectation" | "reaction" | "concern";
  title: string;
  lead: string;
  prompt: string;
  steps: string[];
  sources: SeeingSource[];
};

export const reflectionLabels = {
  expectation: "预想与实际",
  reaction: "相似处境，不同反应",
  concern: "反复想的问题"
};
export function isReflection(type?: string): type is Reflection["type"] {
  return type === "expectation" || type === "reaction" || type === "concern";
}
