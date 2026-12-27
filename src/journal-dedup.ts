type Facet = { category: string; summary: string };

// Compare formatting variants without changing the text shown to the user.
// Keep internal punctuation, numbers and words (including negations) significant.
export function journalTextKey(text: string): string {
  const normalized = text.normalize("NFKC").replace(/[\u200B\uFEFF]/g, "").trim()
    .replace(/\s+/g, " ").replace(/(?<=\p{Script=Han}) | (?=\p{Script=Han})/gu, "")
    .replace(/\s*([,;:!?。])\s*/g, "$1");
  return normalized.replace(/[。.!?;]+$/u, "").trim() || normalized;
}

export function distinctJournalItems<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter(item => {
    const key = keyOf(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function uniqueJournalText(items: string[]): string[] {
  return distinctJournalItems(items, journalTextKey);
}

export function facetCategoryKey(category: string): string {
  return journalTextKey(category).replace(/[ :]+$/u, "").toLowerCase();
}

export function mergeJournalFacets(facets: Facet[]): Facet[] {
  const groups = new Map<string, Facet>();
  // Only drop a shorter summary when it is a complete, verbatim sentence
  // in a longer one. Substrings can reverse meaning, e.g. 去了 / 没去了.
  const unique = distinctJournalItems(facets, item => journalTextKey(item.summary));
  const covered = new Set<string>();
  for (const { summary } of unique) {
    const sentences = summary.split(/[。！？；;\n]+/u).map(journalTextKey).filter(Boolean);
    if (sentences.length > 1) sentences.forEach(sentence => covered.add(sentence));
  }
  for (const facet of unique) {
    if (covered.has(journalTextKey(facet.summary))) continue;
    const key = facetCategoryKey(facet.category);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { ...facet });
    } else {
      const separator = /[。.!?！？；;]$/u.test(group.summary) ? "" : "。";
      group.summary += separator + facet.summary;
    }
  }
  return distinctJournalItems([...groups.values()], item => journalTextKey(item.summary));
}
