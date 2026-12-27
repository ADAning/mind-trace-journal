import { captureMindTraceContext, restoreMindTraceContext } from "./providers";

// A metadata change can render a short loading state between two readings of
// the same file. Only carry position through an implicit refresh of that visit.
export class SeeingPosition {
  private saved?: {
    id: string;
    context: ReturnType<typeof captureMindTraceContext>;
    sections: Map<string, boolean>;
  };

  clear() { this.saved = undefined; }

  private sections(reader: HTMLElement) {
    const sections = new Map<string, HTMLDetailsElement>();
    for (const node of reader.querySelectorAll<HTMLDetailsElement>(".mt-visit-versions,.mt-visit-evidence,.mt-visit-suggestions")) {
      const key = node.closest<HTMLElement>("[data-observation-claim]")?.dataset.observationClaim || node.className;
      sections.set(key, node);
    }
    return sections;
  }

  before(root: HTMLElement, preserve: boolean) {
    if (!preserve) { this.clear(); return; }
    const reader = root.querySelector<HTMLElement>(".mt-visit");
    if (!reader?.dataset?.visitId) return;
    const sections = new Map<string, boolean>();
    this.sections(reader).forEach((node, key) => sections.set(key, node.open));
    this.saved = { id: reader.dataset.visitId, context: captureMindTraceContext(root), sections };
  }

  restore(root: HTMLElement) {
    const saved = this.saved;
    if (!saved) return false;
    const reader = root.querySelector<HTMLElement>(".mt-visit");
    if (!reader) return false;
    this.clear();
    if (reader.dataset.visitId !== saved.id) return false;
    this.sections(reader).forEach((node, key) => {
      if (saved.sections.has(key)) node.open = saved.sections.get(key);
    });
    // Subsequent metadata notifications may arrive before the next animation frame.
    root.scrollTop = saved.context.scrollTop;
    restoreMindTraceContext(root, saved.context);
    return true;
  }
}
