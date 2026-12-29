// Percentage centres in the cropped print. The same centres anchor the buttons
// in the enlarged painting, independently of its displayed size.
export const lanternSpots: readonly { x: number; y: number }[] = [
  { x: 52, y: 90 },
  { x: 40.5, y: 84.5 },
  { x: 65.6, y: 85.5 },
  { x: 24, y: 91 },
  { x: 76.7, y: 89.5 },
];

type LanternIdentity = { date: string; start: number };

// Cinnabar, amber, osmanthus, peach blossom and unbleached silk. Keep the
// flame warm under every shade, with a darker pigment on the folded side.
const pigments = [
  { ink: "#762c21", glow: "#ff763e", centre: "#ffce90", paper: "#ed7446", fold: "#b73827", boat: "#c44028" },
  { ink: "#7f421c", glow: "#ffa536", centre: "#fff2a9", paper: "#ffb336", fold: "#d9661d", boat: "#d86923" },
  { ink: "#87601c", glow: "#ffda62", centre: "#fffcc5", paper: "#ffdf76", fold: "#d29a31", boat: "#dba239" },
  { ink: "#7f383a", glow: "#ff907a", centre: "#ffe5d0", paper: "#ffafa5", fold: "#d26d6a", boat: "#bf5c58" },
  { ink: "#79523a", glow: "#ffdfa5", centre: "#fff9d8", paper: "#fff0c2", fold: "#eac294", boat: "#a65a39" },
];

// Only a local day and the offset of the selection choose the design. Each
// lantern keeps its colours and motif when it moves to another place or page.
function lampDesign({ date, start }: LanternIdentity) {
  let seed = 0;
  for (const c of date + "." + start) seed = Math.imul(seed ^ c.charCodeAt(0), 0x01000193);
  const code = (seed ^ (seed >>> 16)) >>> 0;
  return {
    pigment: pigments[code % pigments.length],
    motif: (code >>> 8) % 4,
    lightX: -1.5 + ((code >>> 12) % 9 - 4) * .28,
  };
}

/** Paint only the paper lanterns. Neither the cached print nor an exported
 * painting needs to contain the text, file paths or dates of the highlights. */
export function drawMemoryLanterns(
  canvas: HTMLCanvasElement, count: number, dark: boolean, identities?: readonly LanternIdentity[]
): void {
  if (!Number.isFinite(count) || count < 1 || !canvas.width || !canvas.height) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  try {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const total = Math.min(Math.floor(count), lanternSpots.length);
    for (let i = 0; i < total; i++) {
      const { x, y } = lanternSpots[i];
      // The nearer lights are larger. Alternate the visible paper panel.
      const scale = .78 + (y - 84) * .045;
      ctx.setTransform(
        (i % 2 ? -1 : 1) * scale * canvas.width / 708, 0, 0, scale * canvas.height / 330,
        x * canvas.width / 100, y * canvas.height / 100
      );
      paperLight(ctx, dark, i, identities?.[i]);
    }
  } finally {
    ctx.restore();
  }
}

function paperLight(ctx: CanvasRenderingContext2D, dark: boolean, spot: number, identity?: LanternIdentity) {
  function mark(x: number, y: number, a: number, b: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, a, b, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  function brush(color: string | CanvasGradient, width: number, ...points: number[]) {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    if (width) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
  const design = identity && lampDesign(identity);
  const tone = design?.pigment;
  const gold = dark ? "#ffde8b" : "#ffce68";
  const ink = tone?.ink ?? (dark ? "#582722" : "#76321f");
  const glint = dark ? "#ffd782db" : "#fff8bfec";
  const shade = dark ? "#102537ce" : "#29504da6";

  // Broken, tapering reflection below the waterline, with two curls of wake.
  mark(0, 8.7, 13, 1.25, shade);
  mark(-2, 10.2, 8.7, .85, tone ? tone.boat + "ac" : "#be491eac");
  mark(.6, 11, 6.1, .62, tone ? tone.paper + "ed" : "#ff9b26ed");
  mark(0, 11.9, 2.7, .48, glint);
  mark(-2.4, 13, 5.6, .46, tone ? tone.glow + "c4" : "#ff9032c4");
  mark(2.1, 14.4, 3.3, .8, "#ffbd3ec2");
  mark(1, 14.6, 2.6, .44, glint);
  mark(-1.9 + spot * .5, 16.3, 3.9, .65, "#fc7425ad");
  mark(1, 18.1, 1.9, .65, "#ffb945ba");
  mark(2.6 - spot, 20.5, 2.7, .47, "#ffa0298a");
  mark(-1.7 + spot, 22.3, 2.2, .51, "#ffd05c91");
  brush(glint, .68, -19, 10.5, -12, 9.7, -7, 9.8);
  brush(glint, .67, 6, 9.9, 16, 9.3);
  brush(glint, .58, 7, 12, 11.5, 11.6);
  brush(shade, .57, -14, 13, -9, 13.2);

  // Amber light spills through a rice-paper shade on a folded boat.
  const radius = dark ? 26 : 20;
  const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, radius);
  glow.addColorStop(0, "#ffdb70f2");
  glow.addColorStop(.36, tone ? tone.glow + (dark ? "a3" : "72") : dark ? "#ffad43a3" : "#ffb53972");
  glow.addColorStop(1, "#ff8a2400");
  ctx.fillStyle = glow;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  const paper = ctx.createRadialGradient(design?.lightX ?? -1.5, 1, .3, -1, 0, 9);
  paper.addColorStop(0, "#ffffed");
  paper.addColorStop(.36, tone?.centre ?? "#fffab4");
  paper.addColorStop(.72, tone?.paper ?? "#ffbf41");
  paper.addColorStop(1, tone?.fold ?? (dark ? "#ff7129" : "#e95119"));
  brush(ink, 0, -7, -6.7, 3.3, -8.2, 7.3, -6.2, 6.9, 6.4, -6.4, 6.8);
  brush(paper, 0, -6.1, -6, 3.1, -7.3, 3, 5.9, -5.7, 5.9);
  brush(tone?.fold ?? (dark ? "#ff982e" : "#eb6219"), 0, 3.7, -7, 6.5, -5.8, 6.1, 5, 3.7, 5.8);
  brush(gold, .77, 4.5, -5.6, 4.3, 4);
  brush("#ff964777", .52, -5.5, -3.4, 2.7, -4.2);
  brush("#ff964777", .54, -5.5, 2.2, 2.6, 2.2);
  brush(ink, 1.15, -7.4, -6.5, 3.2, -8.3, 7.7, -6.2);
  brush(gold, .66, -6.5, -7.2, 3.2, -8.9, 7.4, -6.9);
  brush("#fffef3", 0, -2.8, 3.1, -.9, -2.3, .3, 2.9);
  const dye = tone ? tone.ink + "aa" : "#ab371b9c";
  if (design?.motif === 1) {
    // Plum blossom.
    for (let i = 0; i < 5; i++) {
      const angle = i * 2 * Math.PI / 5 - Math.PI / 2;
      mark(-1.7 + 1.85 * Math.cos(angle), -.8 + 1.85 * Math.sin(angle), 1.15, 1.18, dye);
    }
    mark(-1.7, -.8, .73, .73, gold);
  } else if (design?.motif === 2) {
    // A pair of swallows.
    brush(dye, .96, -5.4, -2.6, -3.4, -2.2, -2.4, -.9, -1, -2.9, 1.2, -3.6);
    brush(dye, .8, -2.2, .9, -.7, 1.2, .1, 2.1, .8, .7, 2.3, .1);
  } else if (design?.motif === 3) {
    // Folded diamond seal.
    brush(dye, .98, -1.6, -4.5, 1.6, -.5, -1.6, 3.5, -4.8, -.5, -1.6, -4.5);
    mark(-1.6, -.5, .79, 1.2, dye);
  } else {
    // A sprig painted on the paper. The last strokes disappear into the light.
    brush(dye, .58, -5.7, 4.7, -4, 1.5, -3, -1.3, -1.3, -2.8);
    brush(dye, 0, -4.2, 1.7, -5, .5, -4.7, -2.1);
    brush(dye, 0, -4.2, 1.7, -2.2, .2, -.4, .1);
    mark(-2.2, -2.4, .68, .63, "#ce3b1d91");
    mark(-1.1, -2.6, .65, .54, "#ce3b1d91");
    mark(-1.6, -1.7, .49, .56, "#e05a2787");
  }
  brush(ink, 0, -12, 3.5, -4.7, 5.6, 5.9, 5.2, 12.2, 3.4, 7.8, 8.3, -7, 8.9);
  brush(tone?.boat ?? (dark ? "#ff5d22" : "#cd3f21"), 0, -11.3, 4, -1.5, 6, 11.5, 3.9, 7.3, 7.5, -7.3, 8);
  brush("#ff9732", 0, -10.2, 4.5, -1, 6.1, -5, 7.8);
  brush(gold, .78, -11.7, 3.6, -1, 5.8, 11.8, 3.5);
}
