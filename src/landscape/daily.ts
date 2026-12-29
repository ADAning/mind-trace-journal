import type { Season } from "./seasons";

const scenes = {
  spring: "几瓣桃花落在水面上。",
  summer: "一只红蜻蜓掠过水面。",
  autumn: "几片红叶随水漂去。",
  winter: "一只白鹭从雪山前飞过。",
  carp: "一尾红鲤浮出水面，漾开几圈涟漪。",
  egret: "一只白鹭停在岸边。"
};

// The same recording dates must lead to the same encounter on the home page,
// in a past season and on an exported print. No wall clock or text is involved.
export function dailyInk(days: number, season: Season, seed?: number) {
  if (!Number.isInteger(days) || days < 1 || seed === undefined || !Number.isFinite(seed)) return null;
  let state = Math.imul(days, 0x9e3779b1) ^ seed;
  const next = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  const choice = state >>> 30;
  const scene: keyof typeof scenes = choice === 0 ? "egret" : choice === 1 ? "carp" : season;
  const pieces = scene === "spring" ? 8 : scene === "autumn" ? 4 : 0;
  return {
    scene, description: scenes[scene], direction: next() < .5 ? 1 : -1,
    // Open water inside the arch, clear of the red sail and the floating lamps.
    x: 655 + next() * 43, y: 245 + next() * 7, size: .83 + next() * .26,
    drift: next(),
    scatter: Array.from({ length: pieces }, (_, i) => ({
      x: ((i + next()) / pieces - .5) * 55, y: (next() - .5) * 14,
      angle: next() - .5, size: .65 + next() * .5
    }))
  };
}

export function drawDailyInk(ctx: CanvasRenderingContext2D, night: boolean, detail: NonNullable<ReturnType<typeof dailyInk>>) {
  const Path = ctx.canvas.ownerDocument.defaultView?.Path2D ?? Path2D;
  const { scene, direction, x, y, size, drift } = detail;
  const ink = night ? "#122136" : "#334946";
  const light = night ? "#ffebafb5" : "#fffbe5e5";
  const shade = night ? "#041022cc" : "#21484777";
  const white = night ? "#e2ebed" : "#fffdf3";
  const feather = night ? "#9eafc6" : "#b5c6c2";
  const red = night ? "#ff8943" : "#d95121";
  const draw = (d: string, colour: string, width = 0) => {
    const path = new Path(d);
    if (width) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.stroke(path);
    } else {
      ctx.fillStyle = colour;
      ctx.fill(path);
    }
  };

  ctx.save();
  try {
    // Same 2× crop as the underlying print, with independent local transforms.
    const place = (cx: number, cy: number, scale: number) => {
      ctx.setTransform(2, 0, 0, 2, -724, 0);
      ctx.translate(cx, cy);
      ctx.scale(direction * scale, scale);
    };
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    place(x, y, size);
    draw("M-22 0C-20 5 11 5 17 2M-16 -2Q-10 -4 4 -3M-9 0Q-4 2 9 0", shade, .83);
    draw("M-22 1Q-16 6 8 4M-15 -1Q-12 2 5 2M9 -2Q18 -2 21 0M9 6l7 -1M-27 -2h6", light, .88);
    if (scene === "carp") {
      ctx.scale(.62, .76);
      draw("M-17 -4Q-12 -4 -9 -1Q5 -9 11 -.7Q3 2 -8 0Q-13 1 -17 0L-13 -1Z", "#8c3726");
      draw("M-16 -3Q-11 -3 -9 0Q0 -7 10 -1Q5 0 -8 0L-16 0L-12 -1Z", red);
      draw("M-7 -1Q-4 -5 3 -3L1 -1L-2 -2L-3 -1M5 -3L8 -1L4 -1Z", "#fff2ce");
      draw("M7 -2h.5", ink, 1);
      draw("M-12 .5l7 -.5M4 .4l9 -.3M-6 3l8 -.3", light, .67);
    } else if (scene === "egret") {
      place(direction > 0 ? 557 + drift * 39 : 843 + drift * 33, 269 - 3 * drift, size);
      draw("M-9 0Q-1 2 10 0M-3 -9L-2 -5L-3 0M2 -9L1 -5L4 0", ink, .88);
      draw("M-9 1l9 .4M4 1l9 -.6M-3 3l7 -.2", light, .7);
      const body = "M-10 -7Q-5 -13 2 -12C-2 -17 0 -21 6 -21Q10 -21 9 -18L6 -18C1 -20 2 -17 5 -14C10 -8 4 -5 -2 -7Z";
      draw(body, shade, 1.3);
      draw(body, white);
      draw("M-10 -7Q-2 -12 3 -10Q0 -7 -10 -7M6 -18Q0 -20 5 -14Q-2 -20 6 -18", feather);
      draw("M8 -20L16 -18L8 -18Z", "#df8c25");
      draw("M6 -19.5h.5", ink, 1.1);
    } else if (scene === "winter") {
      place(615 + drift * 129, 153 + (y - 245) * 2, size);
      draw("M-14 1L-4 0M-13 2L-3 1", ink, .72);
      const bird = "M-8 1L-4 -1Q-13 -6 -16 -13Q-4 -12 0 -3Q4 -11 13 -9L4 -2Q6 0 9 -2Q12 -4 12 -1L7 1Q4 4 -8 1Z";
      draw(bird, shade, 1.3);
      draw(bird, white);
      draw("M0 -2Q5 -9 13 -9L4 -2M-15 -12L-6 -5L-11 -7Z", feather);
      draw("M12 -2L17 -1L12 -.6Z", "#df8c25");
    } else if (scene === "summer") {
      ctx.translate(0, -7 - drift * 6);
      ctx.rotate(-.16);
      draw("M0 0Q-12 -11 -11 -5L-2 -1Q-14 1 -10 4L1 0Q10 5 10 2L3 -1Q12 -7 9 -8Z", "#fff7d7c4");
      draw("M-10 -5L1 0L9 -7M-8 3L1 0L9 3", shade, .56);
      draw("M-1 7L1 -2", red, 1.7);
      draw("M0 -3h2", "#a4381e", 2.7);
    } else {
      const spring = scene === "spring";
      const leaf = spring
        ? "M-4 0Q-2 -3 3 -2L2 -1L4 0Q2 2 -4 0"
        : "M-6 1L-3 -1L-4 -3L0 -2L3 -5L3 -2L6 -2L3 1L4 2L-4 2Z";
      const colours = spring ? ["#ffd9ce", "#ffa698"] : ["#ef8031", red];
      for (const [i, piece] of detail.scatter.entries()) {
        place(x + piece.x, y + piece.y, size * piece.size);
        draw("M-5 1.5Q-3 2.7 5 1.5", shade, .65);
        ctx.rotate(piece.angle);
        draw(leaf, spring ? "#a34c5c9c" : "#98411b", .72);
        draw(leaf, colours[i % 2]);
        draw("M-3 0L1 -.6", light, .65);
      }
    }
  } finally {
    ctx.restore();
  }
}
