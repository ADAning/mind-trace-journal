type EventHint = {
  title?: string;
  summary?: string;
  elements?: { name?: string }[];
  arguments?: { entity?: { name?: string } }[];
};
export type PassageSource = { diary?: string; events?: EventHint[] };

const clean = (text = "") => text.replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, "").replace(/\s+/g, " ").trim();

/** Only quote the journal itself. An event can point us to a paragraph if
 * its wording actually occurs there. A theme tag alone isn't a quotation. */
export function topicPassage(source: PassageSource, topic: string, limit = 64) {
  const target = topic.trim().toLowerCase();
  const paragraphs = (source.diary ?? "").split(/\n+/).map(clean).filter(Boolean);
  const fragment = (text: string, pos: number) => {
    const start = Math.max(0, Math.min(text.length - limit, pos - Math.floor(limit / 4)));
    return (start ? "…" : "") + text.slice(start, start + limit) + (text.length > start + limit ? "…" : "");
  };
  if (target) {
    const cues = [target];
    for (const event of source.events ?? []) {
      const tags = [...(event.elements ?? []).map(e => e.name), ...(event.arguments ?? []).map(a => a.entity?.name)];
      if (!tags.some(name => name?.trim().toLowerCase() === target)) continue;
      for (const hint of [event.summary, event.title]) {
        const literal = clean(hint).replace(/[。！？.!?]+$/, "").toLowerCase();
        if (literal.length >= 3) cues.push(literal);
      }
    }
    for (const cue of cues) {
      for (const paragraph of paragraphs) {
        const pos = paragraph.toLowerCase().indexOf(cue);
        if (pos >= 0) return { text: fragment(paragraph, pos), matched: true };
      }
    }
  }
  return { text: fragment(paragraphs[0] || "", 0), matched: false };
}

// General tags are useful for indexing but give little context to a pair of excerpts.
const general = new Set(["自己", "生活", "日常", "今天", "明天", "情绪", "想法", "其他", "日常生活"]);
export function recurringTopics(days: { date: string; themes: string[] }[], includeGeneral = false) {
  const topics = new Map<string, Set<string>>();
  for (const day of days) for (const word of day.themes) {
    if (!word || (!includeGeneral && general.has(word))) continue;
    if (!topics.has(word)) topics.set(word, new Set());
    topics.get(word).add(day.date);
  }
  return [...topics].filter(([, dates]) => dates.size > 1).sort((a, b) => b[1].size - a[1].size);
}

export function pairedTopic(days: (PassageSource & { date: string; themes: string[] })[]) {
  const topics = recurringTopics(days);
  return topics.find(([word]) => {
    const tagged = days.filter(day => day.themes.includes(word));
    return topicPassage(tagged[0], word).matched && topicPassage(tagged.at(-1), word).matched;
  }) ?? topics[0];
}
