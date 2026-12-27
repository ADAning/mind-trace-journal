// The Markdown is the diary. Keep ordinary lines human-readable, including
// literal backslashes. Escape only tokens that could open another section,
// session, callout or Q&A item when the user pastes Markdown.
const reserved = /&(?=#x[\da-f]+;)|#(?=#)|<(?=!--)|>(?= \[!)|\[(?=!)|\*(?=\*)/gi;
export function writeOriginal(value: string) {
  return value.replace(reserved, c => "&#x" + c.charCodeAt(0).toString(16) + ";");
}

export function readOriginal(value: string) {
  return value.replace(/&#x(26|23|3c|3e|2a|5b);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

const marker = " <!-- mt-original -->";
export const transcriptTitle = "> [!info]- 原始问答";
export const literalTranscriptTitle = transcriptTitle + marker;
export const supplementTitle = "**补充**" + marker;

// When the first pasted Markdown fragment needs escaping, protect any
// pre-existing character references in the earlier answers as well.
export function asLiteralTranscript(markdown: string) {
  if (markdown.startsWith(literalTranscriptTitle)) return markdown;
  if (!markdown.startsWith(transcriptTitle)) throw new Error("无法核对原始问答，未写入补充");
  return literalTranscriptTitle + markdown.slice(transcriptTitle.length).replace(/&(?=#x[\da-f]+;)/gi, "&#x26;");
}

// The file keeps an explicit supplement and a blockquote for Markdown
// readers. Only unwrap complete, trailing supplement blocks in the folio.
export function readSupplementedDiary(value: string, normalize: (value: string) => string) {
  if (!value.includes("**补充**")) return normalize(value);
  const lines = value.split(/\r?\n/);
  const additions: string[] = [];
  while (lines.length) {
    let start = lines.length;
    while (start && /^>(?: |$)/.test(lines[start - 1])) --start;
    if (start === lines.length) break;
    let label = start - 1;
    while (label >= 0 && !lines[label].trim()) --label;
    const marker = lines[label]?.trim();
    if (marker !== supplementTitle && marker !== "**补充**") break;
    const copy = lines.slice(start).map(line => line.replace(/^> ?/, "")).join("\n").trim();
    additions.push(marker === supplementTitle ? readOriginal(copy) : copy);
    lines.length = label;
    while (lines.length && !lines.at(-1).trim()) lines.pop();
  }
  return [normalize(lines.join("\n")), ...additions.reverse()].filter(Boolean).join("\n\n");
}

export function originalJournal(answers: { question: string; answer: string }[]) {
  const diary = answers.map(row => row.answer.trim()).filter(Boolean).join("\n\n");
  if (!diary) throw new Error("先写下一点内容");
  return { original: true, diary, journalTitle: "", events: [], facets: [], insights: [], themes: [] };
}
