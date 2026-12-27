type EventSource = {
  title: string;
  summary?: string;
  traces?: { evidence?: string; text?: string }[];
  arguments?: { entity?: { name?: string } }[];
};

function shortLabel(title: string, passage: string) {
  const clean = title.trim().replace(/[。；;]+$/u, "");
  if (Array.from(clean).length <= 10) return clean;
  // Keep people, intent and negations. Prefer an intact clause that the
  // linked sentence actually describes over a fixed character cut-off.
  const brief = clean.replace(/^(?:今天|今日|当天)[，,\s]*/u, "")
    .replace(/(?:这件事|的经历|的情况)$/u, "")
    .replace(/(?:回忆起|回想起)/u, "想起")
    .replace(/小时候/u, "儿时")
    .replace(/([和跟与][\p{Script=Han}]{1,4})一起(?=[在去到])/u, "$1");
  if (Array.from(brief).length <= 11) return brief || clean;
  const clauses = brief.split(/[，；;]|,(?!\d)/u).map(part => part.trim()).filter(Boolean);
  if (clauses.length < 2 || /^(?:如果|假如|要是|虽然|只有|除非)/u.test(brief)) return brief;
  const terms = pairs(passage);
  const outcome = /^(?:但|却|结果|最终|后来|没能|没有|未能|决定|改为|取消|放弃|推迟)/u;
  const choices = clauses.filter(part => part.length >= 6 && !/(?:的时候|时|之后|以后|之前|的话)$/u.test(part));
  const score = (part: string) => {
    let shared = 0;
    for (const term of pairs(part)) if (terms.has(term)) shared++;
    return (shared >= 3 ? shared : 0) + (outcome.test(part) ? 3 : 0);
  };
  const choice = choices.sort((a, b) => score(b) - score(a))[0];
  const qualifier = /没|未能|不能|不再|不想|取消|放弃|推迟|暂缓|打算|计划|考虑|想要/u;
  if (!choice || (qualifier.test(brief) && !qualifier.test(choice))) return brief;
  return choice;
}

export function eventIndexLabels(events: EventSource[], passages: string[] = []) {
  const labels = events.map((event, i) => shortLabel(event.title, passages[i] ?? ""));
  // If two events start alike, let the reader see what distinguishes them.
  return labels.map((label, index) => labels.indexOf(label) === labels.lastIndexOf(label) ? label : events[index].title);
}

type Anchor = { eventIndex: number; matchStart: number; matchEnd: number; source: string };
type Passage = { start: number; text: string; events: number[] };

function pairs(text: string) {
  const out = new Set<string>();
  for (const run of text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const letters = Array.from(run);
    for (let i = 1; i < letters.length; i++) out.add(letters[i - 1] + letters[i]);
  }
  return out;
}

/** Find one sentence per event before the user hovers. The event ledger's
 * verified phrase offsets take precedence. A unique cluster of shared words
 * can also locate a paraphrase, but an isolated name is not enough. */
export function eventPassages(text: string, events: EventSource[], anchors: Anchor[]): Passage[] {
  if (!events.length) return [];
  const sentences = Array.from(text.matchAll(/[^。！？!?；;\n]+?(?:[。！？!?；;]+[”」』]*|\.(?=\s|$)|(?=\n|$))/gu), match => ({
    start: match.index, end: match.index + match[0].length,
    terms: pairs(match[0]), events: [] as number[]
  }));
  events.forEach((event, index) => {
    const terms = pairs([event.title, event.summary, ...(event.traces ?? []).flatMap(t => [t.evidence, t.text])].join(" "));
    for (const common of ["今天", "昨天", "我们", "他们", "自己", "一起", "时候", "后来", "然后", "早上", "上午", "中午", "下午", "晚上"]) terms.delete(common);
    for (const arg of event.arguments ?? []) {
      for (const pair of pairs(arg.entity?.name ?? "")) terms.delete(pair);
    }
    const hits = anchors.filter(hit => hit.eventIndex === index && hit.source !== "实体");
    let best = -1, high = 0, runnerUp = 0;
    sentences.forEach((sentence, i) => {
      let shared = 0;
      for (const pair of sentence.terms) if (terms.has(pair)) shared++;
      let exact = 0;
      for (const hit of hits) {
        if (hit.source === "原文片段" && shared < 2) continue;
        const left = Math.max(sentence.start, hit.matchStart);
        const right = Math.min(sentence.end, hit.matchEnd);
        if (right > left) exact = Math.max(exact, right - left);
      }
      if (!exact && shared < 3) return;
      const score = exact * 4 + shared;
      if (score > high) {
        runnerUp = high;
        high = score;
        best = i;
      } else runnerUp = Math.max(runnerUp, score);
    });
    if (best !== -1 && high > runnerUp) sentences[best].events.push(index);
  });
  // The saved reader renders paragraph breaks as blocks, not text nodes.
  return sentences.filter(s => s.events.length).map(s => ({
    start: text.slice(0, s.start).replace(/\n/g, "").length,
    text: text.slice(s.start, s.end), events: s.events
  }));
}
