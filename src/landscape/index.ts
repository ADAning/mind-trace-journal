import { dailyInk, drawDailyInk } from "./daily";
import { drawHills, HEIGHT, WIDTH } from "./hills";
import type { Season } from "./seasons";

interface LandscapeStage {
  days: number;
  title: string;
  description: string;
}

const stages: readonly LandscapeStage[] = [
  { days: 0, title: "空山初静", description: "山间只有一条河，等着第一篇日记。" },
  { days: 1, title: "一盏灯火", description: "右岸有了第一间小屋，窗里亮起一盏灯。" },
  { days: 7, title: "小桥行人", description: "石桥连起两岸，桥上有个穿红衣的人。" },
  { days: 30, title: "一叶归舟", description: "两只飞鸟掠过山头，桥边驶来一叶红帆。" },
  { days: 90, title: "两岸人家", description: "两岸渐成村落，桥灯亮起，林间添了几丛新色。" },
  { days: 180, title: "远山有塔", description: "山脊上多了一座小塔，江心又来了一条渔船。" },
  { days: 365, title: "满江灯火", description: "天灯越过山头，河灯沿着水面漂远。" },
];

export const landscapeMilestones = stages.map(stage => stage.days);

/** The returned count is the milestone's lower bound, not the number of diary entries. */
export function landscapeStage(days: number): LandscapeStage {
  let stage = stages[0];
  for (const candidate of stages) {
    if (!Number.isFinite(days) || candidate.days > days) break;
    stage = candidate;
  }
  return { ...stage };
}

function seasonAt(date: Date): Season {
  const month = date.getMonth() + 1;
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  if (month >= 9 && month <= 11) return "autumn";
  return "winter";
}

export function landscapeSeason(date: Date): string {
  return { spring: "春", summer: "夏", autumn: "秋", winter: "冬" }[seasonAt(date)];
}

export function landscapeDetail(days: number, date: Date, seed?: number): string {
  return dailyInk(days, seasonAt(date), seed)?.description ?? "";
}

// Two 1416 × 660 RGBA prints (~7.1 MiB) cover a theme switch. Retaining only
// their pixels avoids holding a detached pane or pop-out window alive.
const prints = new Map<string, ImageData>();

export function clearLandscapeCache(): void {
  prints.clear();
}

/** Paint the same field of view at both card and modal size. CSS handles layout. */
export function renderLandscape(canvas: HTMLCanvasElement, days: number, dark: boolean, date = new Date(), seed?: number): void {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;
  if (canvas.width !== WIDTH) canvas.width = WIDTH;
  if (canvas.height !== HEIGHT) canvas.height = HEIGHT;

  const stage = landscapeStage(days);
  const season = seasonAt(date);
  const key = [stage.days, dark, season].join(".");
  let pixels = prints.get(key);
  if (pixels) {
    prints.delete(key); // Refresh access order when a view is rebuilt.
  } else {
    context.save();
    try {
      pixels = drawHills(context, dark, stage.days, season);
    } finally {
      context.restore();
    }
    if (prints.size >= 2) {
      const oldest = prints.keys().next();
      if (!oldest.done) prints.delete(oldest.value);
    }
  }
  prints.set(key, pixels);
  context.putImageData(pixels, 0, 0);
  // Keep the date-dependent accents out of the shared milestone print.
  const detail = dailyInk(days, season, seed);
  if (detail) drawDailyInk(context, dark, detail);
}
