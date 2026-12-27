import { normalizeDiaryText } from "./conversation";
import { highlightText, readingCopy } from "./journal-reading";
import { asLiteralTranscript, literalTranscriptTitle, readOriginal, supplementTitle, writeOriginal } from "./original-journal";
import { resolveHighlights, storedHighlights, type SavedHighlight } from "./reading-highlights";

export type ParagraphEdit = { start: number; before: string; after: string };
export type ParagraphChange = { paragraph: ParagraphEdit; undoFrom?: string };

const lf = (s: string) => s.replace(/\r\n?/g, "\n");
const quoted = (s: string) => writeOriginal(s).split("\n").map(line => line ? "> " + line : ">").join("\n");
const mismatch = "这段文字与保存时的原文对不上，未覆盖。请重新打开日记核对。";

// The reader may insert visual breaks into a long paragraph or hide a
// redundant line of ratings. Match in reading order, never by first hit.
export function paragraphTargets(session, paragraphs: string[]) {
  const raw = session.diary as string;
  let cursor = 0;
  return paragraphs.map(before => {
    if (!before.trim() || cursor < 0) return null;
    const start = raw.indexOf(before, cursor);
    cursor = start < 0 ? -1 : start + before.length;
    return start < 0 ? null : { start, before };
  });
}

function patchAnswer(markdown: string, index: number, count: number, text: string) {
  const source = markdown.startsWith(literalTranscriptTitle) ? markdown : asLiteralTranscript(markdown);
  const lines = source.split("\n");
  const positions = lines.flatMap((line,i) => /^>\s*\*\*.+?\*\*\s*$/.test(line) ? [i] : []);
  if (positions.length !== count || positions[index] === undefined) throw new Error(mismatch);
  const first = positions[index] + 1;
  let end = positions[index + 1] ?? lines.length;
  while (end > first && /^>\s*$/.test(lines[end - 1])) --end;
  if (end === first || lines.slice(first, end).some(l => !l.startsWith(">"))) throw new Error(mismatch);
  return [...lines.slice(0, first), quoted(text), ...lines.slice(end)].join("\n");
}

function shiftHighlights(session, diary: string, edit: ParagraphEdit) {
  const oldText = highlightText(session);
  const newText = highlightText({ ...session, diary });
  const { kept, pending } = resolveHighlights(session.highlights, oldText);
  if (!kept.length) return pending;
  // Restrict the diff to the chosen paragraph, even if the insertion
  // happens to duplicate the following sentence.
  const old = edit.before.replace(/\n{2,}/g, ""), replacement = edit.after.replace(/\n{2,}/g, "");
  const visible = readingCopy(session);
  const prefix = session.diary.slice(0, edit.start + edit.before.length);
  const throughEdit = visible === session.diary ? prefix : readingCopy({ ...session, diary:prefix });
  const offset = throughEdit.replace(/\n{2,}/g, "").length - old.length;
  if (offset < 0 || oldText.slice(offset, offset + old.length) !== old ||
    oldText.slice(0, offset) + replacement + oldText.slice(offset + old.length) !== newText)
    return storedHighlights(session.highlights, newText);
  let head = 0, tail = 0;
  while (head < Math.min(old.length,replacement.length) && old[head] === replacement[head]) head++;
  while (tail < Math.min(old.length,replacement.length) - head && old.at(-tail-1) === replacement.at(-tail-1)) tail++;
  const start = offset + head, end = offset + old.length - tail, delta = replacement.length - old.length;
  const moved: SavedHighlight[] = kept.map(line => {
    const stop = line.start + line.text.length;
    if (stop <= start) return line;
    if (line.start >= end) return { ...line, start: line.start + delta };
    if (line.start <= start && stop >= end && (delta === 0 || line.start < start && stop > end)) {
      const text = newText.slice(line.start, stop + delta);
      if (text.trim()) return { start: line.start, text };
    }
    // The selection boundary was rewritten. Keep it for explicit repair
    // rather than jumping to another copy of the old quote.
    return { ...line, pending: true };
  });
  return storedHighlights([...moved, ...pending], newText);
}

/** Change just the requested span, preserving every other section. For
 * literal entries we can prove the answer position from its exact length.
 * In a rewritten diary, only explicitly appended notes have that property. */
export function reviseParagraph(input: string, session, request: ParagraphEdit) {
  const { before, start } = request;
  const stop = start + before.length;
  const diary: string = session.diary;
  if (!Number.isSafeInteger(start) || start < 0 || !before.trim() || diary.slice(start,stop) !== before)
    throw new Error(mismatch);
  const content = lf(input);
  const heads = [...content.matchAll(/^### 日记[ \t]*\n/gm)];
  if (heads.length !== 1) throw new Error(mismatch);
  const pos = heads[0].index + heads[0][0].length;
  const end = content.indexOf("\n### ", pos);
  if (end === -1) throw new Error(mismatch);
  const raw = content.slice(pos,end).trim();
  const rawAt = content.indexOf(raw, pos);
  const literal = session.source === "original";
  const segments = literal ? [] : [...raw.matchAll(/^\*\*补充\*\*(?: <!-- mt-original -->)?\n\n(?=>)/gm)];
  const main = raw.slice(0, segments[0]?.index ?? raw.length).trimEnd();
  const base = literal ? readOriginal(main) : normalizeDiaryText(main);
  const copies = segments.map((match,i) => {
    const at = match.index + match[0].length;
    const block = raw.slice(at,segments[i+1]?.index ?? raw.length).trimEnd();
    if (!block.split("\n").every(s => /^>(?: |$)/.test(s))) throw new Error(mismatch);
    const text = block.split("\n").map(s=>s.replace(/^> ?/,"")).join("\n");
    return { block, at, text: match[0].includes("mt-original") ? readOriginal(text) : text, marker: match.index };
  });
  if ([base,...copies.map(piece => piece.text)].join("\n\n") !== diary) throw new Error(mismatch);
  const paired = literal || start > base.length;
  const clean = lf(request.after).trim();
  if (!clean) throw new Error("这段内容不能为空。");
  if (!paired && /<!--|(?:^|\n)(?:#{2,}\s|>\s*\[!|\*\*补充\*\*)|\\[rn]/.test(clean))
    throw new Error("这段包含日记章节标记或转义换行，请在 Markdown 中编辑。");
  const after = paired ? clean : normalizeDiaryText(clean);
  const next = diary.slice(0,start) + after + diary.slice(stop);
  let body: string;
  if (literal) {
    if (raw !== writeOriginal(diary)) throw new Error(mismatch);
    body = writeOriginal(next);
  } else if (!paired) {
    if (stop > base.length) throw new Error(mismatch);
    const oldBase = base.slice(0,start) + after + base.slice(stop);
    if (base === main) body = oldBase + raw.slice(main.length);
    else {
      // An external editor may have changed only the paragraph spacing.
      // Do not normalize unrelated lines in that case.
      const matches = main.split(before);
      if (matches.length !== base.split(before).length) throw new Error(mismatch);
      const i = base.slice(0,start).split(before).length - 1;
      if (i >= matches.length - 1) throw new Error(mismatch);
      body = matches.slice(0,i+1).join(before) + after + matches.slice(i+1).join(before) + raw.slice(main.length);
    }
  } else {
    let offset = base.length + 2;
    for (const piece of copies) {
      if (start >= offset && stop <= offset + piece.text.length) {
        const updated = piece.text.slice(0,start-offset) + after + piece.text.slice(stop-offset);
        body = raw.slice(0,piece.marker) + supplementTitle + "\n\n" + quoted(updated) + raw.slice(piece.at + piece.block.length);
        break;
      }
      offset += piece.text.length + 2;
    }
    if (!body) throw new Error(mismatch);
  }
  let updated = content.slice(0, rawAt) + body + content.slice(rawAt + raw.length);
  const answers = session.transcriptAnswers.map(a => a.answer) as string[];
  if (paired) {
    if (session.transcriptError || !answers.length) throw new Error(mismatch);
    const first = literal ? 0 : answers.findIndex((_,i) => answers.slice(i).join("\n\n") === diary.slice(base.length + 2));
    let offset = literal ? 0 : base.length + 2;
    if (first < 0 || answers.slice(first).join("\n\n") !== diary.slice(offset)) throw new Error(mismatch);
    let found = -1;
    for (let i = first; i < answers.length; i++) {
      if (start >= offset && stop <= offset + answers[i].length) {
        found = i;
        answers[i] = answers[i].slice(0,start-offset) + after + answers[i].slice(stop-offset);
        break;
      }
      offset += answers[i].length + 2;
    }
    if (found < 0) throw new Error(mismatch);
    const transcript = lf(session.transcriptMarkdown);
    const at = updated.lastIndexOf(transcript);
    if (at < rawAt + body.length || updated.indexOf(transcript) !== at) throw new Error(mismatch);
    updated = updated.slice(0,at) + patchAnswer(transcript,found,answers.length,answers[found]) + updated.slice(at+transcript.length);
  }
  const highlights = shiftHighlights(session,next,{start,before,after});
  return { diary: next, answers, highlights, paired, content: input.includes("\r\n") ? updated.replace(/\n/g,"\r\n") : updated };
}
