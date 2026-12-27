import type { Season } from "./seasons";

// Lanterns, a battened river sail and a punt. Coordinates share the 1130 × 332 landscape.
export function drawBoats(ctx: CanvasRenderingContext2D, days: number, night: boolean, season: Season): void {
  if (days < 30) return;
  const Path = ctx.canvas.ownerDocument.defaultView?.Path2D ?? Path2D;
  ctx.save();
  try {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    let seed = 54081;
    const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const stroke = (d: string, color: string | CanvasGradient, weight = 0) => {
      const p = new Path(d);
      if (weight) {
        ctx.strokeStyle = color;
        ctx.lineWidth = weight;
        ctx.stroke(p);
      }
      else {
        ctx.fillStyle = color;
        ctx.fill(p);
      }
    };
    const fleck = (x: number, y: number, w: number, h: number, color: string, angle = 0) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
      ctx.fill();
    };
    const halo = (x: number, y: number, r: number, warm: string) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, warm);
      g.addColorStop(.45, night ? "#ffa03f36" : "#ffa34f12");
      g.addColorStop(1, "#ff8e3b00");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    };
    const at = (x: number, y: number, size: number, paint: () => void) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(size, size);
      paint();
      ctx.restore();
    };
    const ink = night ? "#171d28" : "#352f28";
    const wood = night ? "#75412e" : "#84442b";
    const bright = night ? "#ffd487" : "#ffd392";
    const cord = night ? "#efc781c9" : "#594638c4";
    const glint = night ? "#ffda87bb" : "#fff2c8e0";
    const pool = night ? "#081831b0" : "#30544677";
    const accent = ({ spring: "#afc584", summer: "#608778", autumn: "#d3a158", winter: "#e3e7db" })[season] || "#d3a158";
    // Stagger the marks along the current. Beyond the first few ripples the
    // reflected canvas breaks into narrow, widely separated strokes of pigment.
    function shimmer(x: number, depth: number, spread: number, count: number, colors: string[]) {
      for (let i = 0; i < count; i++) {
        const t = (i + rand()) / count;
        const middle = x + Math.sin(i * 2.48) * spread * .25;
        const dx = (rand() - .5) * spread * (1 - .45 * t);
        const w = (.1 + rand() * .46) * spread * (1 - .52 * t);
        fleck(middle + dx, .7 + depth * t, w, .2 + rand() * .57, colors[i % colors.length], (rand() - .5) * .1);
      }
    }

    function junk() {
      // Hull in the water, broken reflection of silk, and the two outer wakes.
      fleck(-2, .8, 33, 1.9, pool);
      shimmer(-2, 7, 38, 11, [pool, "#572d286c", pool, "#7452376e"]);
      shimmer(-5, 34, 19, 24, night
        ? ["#f865338a", "#ff9d5286", "#ef4a2682", "#ffbf777a", "#fb603c48"]
        : ["#b349287c", "#e8532e77", "#cf522a8c", "#ea713447", "#ffbc664d"]);
      shimmer(15, 19, 9, 11, ["#fe7e3690", "#ffd57477", "#bb493958"]);
      shimmer(-24, 16, 5, 9, [glint, "#ffc65586", "#ff903061"]);
      stroke("M-52 4Q-33 .7 -25 1.4M22 .3Q34 -.4 39 -3.1M-42 6l13 -1M18 3q11 .5 17 -1", glint, .83);
      stroke("M-34 7l18 -.8M-20 12l10 .2M6 10l15 -.3M-4 22l10 .3M21 6l10 .2", glint, .62);
      // The mast and lines are visible through the slit between the two sails.
      stroke("M-31 -9Q-8 -30 1 -53M2 -53Q12 -33 33 -11M-34 -10Q-24 -11 -18 -19", cord, .56);
      stroke("M3 -6L1 -54M14 -6L15 -35", ink, 1.45);
      stroke("M2.8 -10L1 -54M15.1 -10L15.3 -35", bright, .5);
      stroke("M1 -54Q-3 -56 -6 -54Q-9 -53 -12 -54L-8 -51Q-5 -50 1 -52Z", night ? "#ff8448" : "#b63e22");
      fleck(1, -54, .86, 1.2, bright);
      // Broad, slightly convex panels on the after sail, lit along the luff.
      const silk = ctx.createLinearGradient(-20, -37, 7, -29);
      silk.addColorStop(0, night ? "#d0462c" : "#952f24");
      silk.addColorStop(.27, night ? "#fb6232" : "#bc3b20");
      silk.addColorStop(.73, night ? "#ff9550" : "#df5726");
      silk.addColorStop(1, night ? "#ffc270" : "#f68743");
      const sail = "M-7 -51Q-17 -44 -20 -34Q-23 -22 -18 -14L7 -11Q3 -28 6 -43Z";
      stroke(sail, silk);
      stroke("M-7 -50Q-19 -30 -14 -14L-18 -14Q-24 -25 -19 -36Q-15 -46 -7 -50Z", "#8d2c266b");
      stroke("M-7 -50Q-9 -32 -7 -13L-4 -13Q-9 -28 -7 -50M2 -45Q-1 -28 3 -12L5 -12Q1 -27 2 -45", "#ffb75d65");
      stroke("M-16 -41Q-9 -35 5 -33L5 -35Q-7 -36 -16 -41M-21 -28Q-8 -23 5 -22L5 -24Z", "#932d2359");
      stroke(sail, night ? "#ffc087" : "#92351c", .64);
      stroke("M-8 -51L7 -43M-15 -44Q-7 -39 6 -37M-19 -37Q-6 -32 6 -31M-21 -30Q-9 -26 6 -25M-21 -23Q-7 -19 6 -19M-19 -14L8 -11", "#793825", .82);
      stroke("M-7 -51L6 -43M-19 -36.3Q-8 -32 5 -30.3M-20 -22.4Q-6 -18.6 5 -18.4M-18 -13.5L7 -10.7", "#ffc26ba8", .54);
      // A smaller fore sail catches the light at a different angle.
      const fore = "M15 -34Q24 -29 27 -17L12 -12L12 -29Z";
      stroke(fore, night ? "#ff9d46" : "#de692f");
      stroke("M15 -33Q20 -25 19 -15L13 -13L13 -29Z", night ? "#fa6234" : "#b53f24");
      stroke("M15 -34Q23 -29 27 -17M12 -12L27 -17", bright, .75);
      stroke("M12 -29L21 -27M12 -23L24 -23M12 -18L26 -20M12 -12L28 -17M16 -13L18 -8M27 -17L33 -11", "#713827", .65);
      // Dark bent-bamboo cover and lamplight in the stern cabin.
      stroke("M-31 -9L-29 -14Q-27 -17 -24 -16L-10 -15Q-6 -14 -6 -7Z", ink);
      stroke("M-28 -10L-27 -14L-13 -13L-12 -8Z", night ? "#ffb456" : "#c78240");
      stroke("M-25 -14L-25 -8M-19 -14L-19 -8M-14 -14L-14 -7", ink, 1.7);
      stroke("M-32 -14Q-29 -20 -24 -19L-11 -17Q-8 -17 -6 -13Z", night ? "#345259" : "#405950");
      stroke("M-32 -14Q-28 -20 -23 -18.3L-11 -17M-31 -14L-7 -13", accent, .9);
      stroke("M-26 -18Q-24 -17 -24 -14M-20 -18L-18 -14M-15 -17L-13 -13", "#c9b983a6", .64);
      if (night)
        halo(-27, -11, 10, "#ffd06b8a");
      fleck(-29, -11.3, 1.28, 1.85, "#ff9a37");
      fleck(-29, -11.5, .67, 1.43, "#fff2ae");
      // Swept prow, gold sheer line, boards and tiller.
      stroke("M-38 -13Q-13 -6 12 -9Q26 -10 37 -16Q35 -7 24 -.6Q0 1 -25 0Q-34 -4 -38 -13Z", ink);
      stroke("M-36 -11Q-8 -4 20 -9L34 -13L31 -8Q7 -2 -28 -5Z", wood);
      stroke("M-37 -12Q-12 -4 17 -8Q29 -10 37 -15", bright, 1.22);
      stroke("M-30 -5Q-13 -2 24 -5L32 -9M-24 -2L17 -2", night ? "#db8247" : "#c7804e", .73);
      stroke("M-28 -4L-41 -1M-29 -8L-38 -5M-6 -8l1 4M16 -9l-1 4M27 -11l-2 5", ink, 1);
      fleck(31, -10, 1.05, 1.1, bright);
      stroke("M-39 1Q-26 -.4 -15 1.2M10 1L25 .5M32 -3L40 -4", glint, .85);
    }

    function punt() {
      fleck(-1, .5, 18, 1, pool);
      shimmer(0, 6, 19, 7, [pool, "#5930276d", "#3049466a"]);
      shimmer(11, 13, 3.6, 8, ["#ffb74193", glint, "#ff90347e"]);
      stroke("M-25 1.6L-11 1M5 2L20 .5M17 4L26 4M-8 6L1 6", glint, .7);
      stroke("M-19 -7Q-3 -2 20 -8Q16 -1 9 0H-11Q-17 -1 -19 -7Z", ink);
      stroke("M-17 -5Q-1 -1 18 -6", "#bf7143", 1.2);
      stroke("M-19 -7Q-1 -2 20 -8", bright, .64);
      // Standing boatman, straw rain cape and a pole thinning into the water.
      stroke("M-11 -4L-8 -10L-5 -10L-3 -4M-8 -11L-8 -15", ink, 1.8);
      stroke("M-11 -7L-9 -14L-5 -13L-3 -8Z", night ? "#af7d56" : "#875032");
      stroke("M-8 -13L-4 -10L-1 -12", ink, 1.33);
      fleck(-7.3, -15, 1.5, 1.95, ink);
      stroke("M-12 -15.6L-7 -19L-3 -16Z", night ? "#ffd98a" : "#ca9449");
      stroke("M-12 -15.6L-3 -16M2 -17L-16 3", ink, .88);
      stroke("M7 -5Q6 -16 12 -14L12 -11", ink, .82);
      halo(12, -10, night ? 14 : 6, "#ffbd4cb8");
      fleck(12, -10.2, 1.86, 2.3, "#e9662a");
      fleck(12, -10.2, 1.12, 1.87, "#ffda66");
      fleck(12, -10.2, .68, 1.26, "#fffacd");
      stroke("M10.9 -12.4H13.1M11 -8H13", ink, .52);
    }

    function lotus() {
      fleck(0, .5, 8, .76, pool);
      shimmer(0, 13, 6, 11, ["#ffad45a6", glint, "#fe733982", "#fff3b584"]);
      halo(0, -2, night ? 18 : 9, night ? "#ffd851d4" : "#ffc3417e");
      stroke("M-7 -4Q-3 -4 -1 -2L0 -6L2 -3L7 -4Q5 .4 0 .6Q-5 .6 -7 -4", "#ce4826");
      stroke("M-5 -6Q-2 -6 0 -2Q2 -6 5 -6L4 -1L-4 -1Z", "#ff9d39");
      stroke("M0 -8Q-3 -5 -1 -2Q3 -1 0 -8", "#ffffc2");
      stroke("M-6 -3Q-3 -3 0 0L3 -3L6 -3L3 0L-3 0Z", "#ffb754");
      fleck(0, -2, 1.5, 1.8, night ? "#fff6a0" : "#ffdf63");
      fleck(0, -3, .73, 1.5, "#fffef1");
      stroke("M-12 1l6 -.5M5 1l5 .3M-5 5l4 -.2", glint, .56);
    }
    at(765, 273, 1, junk);
    if (days >= 180)
      at(610, 287, 1, punt);
    if (days >= 365) {
      for (const [x, y, scale] of [[666, 264, .47], [858, 283, .55], [699, 292, .72], [563, 310, .91], [820, 314, 1.08]])
        at(x, y, scale, lotus);
    }
  }
  finally {
    ctx.restore();
  }
}
