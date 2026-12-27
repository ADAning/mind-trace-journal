import { answerReference } from "./answer-reference";
import { literalMentions } from "./life-map/stage-library";

// These rows exist only in the timeline. No inferred event, status or
// relationship enters the history index, model input or the Markdown file.
type NoteSource = {
  filePath: string; date: string; time: string; sessionIndex: number;
  diary: string; eventState: string; events: any[];
  original?: boolean; answerTexts?: string[]; noteTimes?: string[];
};
export function timelineNotes(entries: NoteSource[]) {
  return entries.flatMap(entry => {
    if (!entry.diary?.trim() || entry.eventState === "invalid") return [];
    const { date, filePath, sessionIndex, diary } = entry;
    const answers = entry.answerTexts ?? [];
    const aligned = entry.original && answers.length && diary === answers.join("\n\n");
    const events = entry.events ?? [];
    // Walk back through exact additions. A quick note can contain several
    // paragraphs, and a phrase in the middle of a rewrite isn't a new note.
    const portions: { text: string; i: number }[] = [];
    if (aligned) answers.forEach((text,i)=>portions.push({ text,i }));
    else {
      let end = diary.length;
      for (let i=answers.length-1; i>=0 && entry.noteTimes?.[i]; i--) {
        const text = answers[i];
        const start = end - text.length;
        if (start < 0 || diary.slice(start,end) !== text || start && diary.slice(start-2,start) !== "\n\n") break;
        portions.push({ text, i });
        end = Math.max(0,start-2);
      }
      if (!events.length && end) portions.push({ text:diary.slice(0,end), i:-1 });
      portions.reverse();
    }
    return portions.filter(({text})=>text.trim() && !events.some(event =>
      [event.summary, ...(event.traces ?? []).map(t => t.evidence)].some(quote => quote?.trim() === text.trim())
    )).map(({ text, i }) => {
      const time = entry.noteTimes?.[i] || entry.time;
      const elements: { name: string; kind: string }[] = [];
      literalMentions(text, (kind, name) => {
        kind = kind === "theme" ? "topic" : kind;
        if (!elements.some(e => e.kind === kind && e.name === name)) elements.push({ kind, name });
      });
      // A paragraph target is optional. Never guess between repeated answers.
      const first = text.split(/\n+/).find(s => s.trim())?.trim() ?? "";
      const reference = i >= 0 && first && answers.filter(a => a.includes(first)).length === 1
        ? answerReference(entry, text, first) : null;
      return {
        id: "note:" + filePath + "#" + sessionIndex + ":" + i, date, time, filePath, sessionIndex, eventIndex: i,
        type: "journal", label: entry.noteTimes?.[i] ? "随手记" : entry.original ? "日记原文" : "日记正文",
        reference, summary: text, elements
      };
    });
  });
}

export function timelineCount(total: number, notes: number) {
  return [total > notes || !notes ? (total - notes) + " 件事" : "", notes ? notes + " 笔原文" : ""].filter(Boolean).join(" · ");
}
