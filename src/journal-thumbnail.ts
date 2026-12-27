import { TFile, type App } from "obsidian";

const raster = /\.(?:jpe?g|png|webp|avif|gif|bmp)$/i;
function localLink(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let link = value.trim();
  const wiki = /^!?\[\[([^\]]+)\]\]$/.exec(link);
  const markdown = /^!?\[[^\]]*\]\((.+)\)$/.exec(link);
  if (wiki) link = wiki[1].split("|")[0];
  else if (markdown) link = markdown[1].replace(/\s+["'][^"']*["']$/, "").replace(/^<(.+)>$/, "$1");
  link = link.split("#")[0].trim();
  try { link = decodeURIComponent(link); } catch { return null; }
  // Block URI schemes, protocol-relative URLs, UNC paths and control characters before resolving links.
  if (link.startsWith("//") || /[:?\\]|\p{Cc}/u.test(link) || !raster.test(link)) return null;
  return link;
}

function localPicture(app: App, path: unknown): string | null {
  if (typeof path !== "string" || !path) return null;
  const note = app.vault.getAbstractFileByPath(path);
  if (!(note instanceof TFile) || note.extension !== "md") return null;
  const meta = app.metadataCache.getFileCache(note);
  if (!meta) return null;
  const values = [meta.frontmatter?.cover, meta.frontmatter?.image].flat();
  for (const embed of meta.embeds ?? []) values.push(embed.link);
  for (const value of values) {
    const link = localLink(value);
    if (!link) continue;
    const file = app.metadataCache.getFirstLinkpathDest(link, note.path);
    if (!(file instanceof TFile) || !raster.test(file.path) || !raster.test("." + file.extension)
      || app.vault.getAbstractFileByPath(file.path) !== file) continue;
    const source = app.vault.getResourcePath(file);
    if (/^app:\/\/[^/]+\/|^capacitor:\/\/localhost\//i.test(source)) return source;
  }
  return null;
}

/** Always keep the date in the row. A local photo can replace the day marker
 * visually without losing the date, even while the attachment is loading. */
export function renderJournalThumbnail(parent: HTMLElement, app: App, entry: { filePath: string }): void {
  if (parent.closest(".mind-trace-locked-view")) return;
  let photo: string | null = null;
  try { photo = localPicture(app, entry.filePath); } catch { /* Moved or unavailable attachment. */ }
  if (!photo) return;
  const image = parent.createEl("img", {
    cls: "mt-journal-thumbnail",
    attr: { alt: "", draggable: "false", decoding: "async", referrerpolicy: "no-referrer" }
  });
  image.addEventListener("load", () => {
    if (image.isConnected && !image.closest(".mind-trace-locked-view")) image.addClass("is-loaded");
  }, { once: true });
  image.addEventListener("error", () => image.remove(), { once: true });
  image.src = photo;
}
