import type { Season } from "./seasons";

// The water town and the little pagoda are independent of the hills' random stream.
export function drawVillage(ctx: CanvasRenderingContext2D, days: number, night: boolean, season: Season): void {
  if (days < 1) return;
  const Path = ctx.canvas.ownerDocument.defaultView?.Path2D ?? Path2D;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const snow = season === 'winter';
  const ink = night ? '#111e29' : '#273f3e';
  const tile = night ? '#203347' : '#415655';
  const ridge = night ? '#85979b' : '#a5aa91';
  const timber = night ? '#412d2b' : '#704331';
  const wall = night ? '#cebea0' : '#fff8dd';
  const shade = night ? '#889494' : '#d5d5bf';
  const frost = night ? '#b2c5cd' : '#fffdf3';
  const fire = night ? '#ffca6d' : '#ec9140';
  const shine = night ? '#fff0ab' : '#ffdb72';
  const moss = night ? '#193138' : snow ? '#78897a' : season === 'autumn' ? '#899055' : '#658261';
  const fill = (d: string, c: string | CanvasGradient) => { ctx.fillStyle = c; ctx.fill(new Path(d)); };
  const stroke = (d: string, c: string | CanvasGradient, w: number) => {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.stroke(new Path(d));
  };
  const rect = (x: number, y: number, w: number, h: number, c: string | CanvasGradient) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const dot = (x: number, y: number, a: number, b: number, c: string) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.ellipse(x, y, a, b, 0, 0, 2 * Math.PI);
    ctx.fill();
  };

  function glow(x: number, y: number, r: number, strength: number) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,184,56,' + strength + ')');
    g.addColorStop(1, 'rgba(255,149,46,0)');
    rect(x - r, y - r, 2 * r, 2 * r, g);
  }

  function smoke(x: number, y: number, s: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    const g = ctx.createLinearGradient(0, 0, 4, -43);
    g.addColorStop(0, night ? '#e0decd8e' : '#fff7dbca');
    g.addColorStop(.42, night ? '#e0decd42' : '#ffffed7c');
    g.addColorStop(1, '#ffffed00');
    fill('M-1 1C-6 -9 8 -11 0 -19C-10 -30 -2 -36 -15 -44C4 -39 -5 -29 4 -21C14 -12 -2 -7 1 1Z', g);
    stroke('M0 1C-5 -9 9 -10 -2 -22C-8 -30 -3 -35 -14 -41', g, .86);
    stroke('M1 -1C3 -7 14 -12 6 -20Q-1 -27 1 -33', g, .66);
    ctx.restore();
  }

  function panes(x: number, y: number, w: number, h: number, light: boolean) {
    rect(x - .8, y - .8, w + 1.6, h + 1.8, timber);
    rect(x, y, w, h, light ? fire : ink);
    rect(x + .4, y + .7, w - .8, h - 1.3, light ? shine : tile);
    if (light)
      rect(x + .4, y + h * .57, w - .8, h * .28, night ? '#fff4bb' : '#ffbb46');
    for (let i = 1; i < 3; i++)
      rect(x + w * i / 3 - .27, y, .56, h, timber);
    rect(x, y + 2, w, .58, timber);
    rect(x - .96, y + h + .5, w + 1.92, 1.06, ink);
    if (light)
      glow(x + w / 2, y + h / 2, w * 1.12, night ? .32 : .12);
  }

  function lantern(x: number, y: number) {
    rect(x - .27, y - 3, .54, 3, timber);
    dot(x, y, 1.95, 2.6, '#b84326');
    dot(x, y - .14, 1.42, 2.2, night ? '#ff9739' : '#e96325');
    dot(x, y - .38, .72, 1.76, shine);
    rect(x - .91, y + 2.06, 1.82, .67, timber);
    rect(x - .32, y + 2.52, .64, 2.75, '#d55527');
    glow(x, y, 7, night ? .45 : .17);
  }
  // Long white front wall, shaded gable and a covered veranda with fine tile courses.
  function home(x: number, y: number, scale: number, flip: boolean, kind: 0 | 1 | 2, chimney: boolean) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flip ? -scale : scale, scale);
    if (chimney) {
      smoke(5, -37, 1);
      rect(3.6, -37.5, 3.3, 7.6, shade);
      rect(5.8, -37.5, 1.12, 7.6, ridge);
      rect(3.1, -38, 4.2, 1.14, ink);
    }
    fill('M-30 1L-29 -3H25L29 -.6L27 2L-24 3Z', night ? '#354449' : '#79806c');
    fill('M-24 -22H10V0H-24Z', wall);
    fill('M10 0V-22L18 -34L26 -22V-1Z', shade);
    fill('M12 -20L18 -30L24 -20V-2H12Z', night ? '#a5a79a' : '#e0dec5');
    rect(-24, -21.5, 34, 4.7, night ? '#947657' : '#decda6');
    rect(-24, -3, 34, 2.8, night ? '#403c32' : '#a9906e');
    rect(10, -3, 16, 2.3, night ? '#484b46' : '#7f8577');
    rect(-23, -18, 32, 1.04, timber);
    for (const u of [-23.7, -12.2, -1.6, 9])
      rect(u, -19.8, 1.28, 19.6, timber);
    panes(-20.8, -13.8, 7.1, 8.3, kind !== 2);
    panes(.3, -13.8, 7.4, 8.3, true);
    rect(-10.1, -15.1, 7.6, 15.1, timber);
    rect(-9.1, -14.5, 5.6, 14.5, ink);
    rect(-8.7, -13.9, 4.95, 12.45, fire);
    rect(-8.2, -13.35, 4, 8.5, shine);
    rect(-8.55, -11.22, 4.8, .65, timber);
    rect(-6.45, -13.88, .63, 12.9, timber);
    rect(-8.8, -4.75, 5.06, 3.8, timber);
    rect(-11, -.9, 9.6, 1.35, shade);
    rect(-12, .5, 11.6, 1.48, ridge);
    glow(-6.45, -8.25, 13, night ? .52 : .17);
    if (kind !== 1) {
      dot(18.45, -13, 3.54, 3.84, ink);
      dot(18.45, -13, 2.75, 3.12, kind ? tile : fire);
      if (!kind) {
        dot(18.45, -13, 2.15, 2.58, shine);
        glow(18.5, -13, 8, .22);
      }
      rect(18.12, -16.2, .68, 6.38, timber);
      rect(15.67, -13.3, 5.57, .66, timber);
    }
    else
      panes(15.6, -14, 5.4, 6.4, false);
    fill('M-30 -23Q-22 -23 -16 -35Q-3 -33.5 18 -35Q12 -25 11 -21Q-10 -18 -30 -23Z', tile);
    for (let j = 0; j < 19; j++) {
      const u = j / 18, a = -16 + 34 * u, b = -29 + 39 * u;
      stroke('M' + a + ' ' + (-34 + Math.sin(Math.PI * u)) + 'Q' + (a - 3) + ' -26 ' + b + ' ' + (-22 + 2.2 * Math.sin(Math.PI * u)), j % 4 === 0 ? '#aebbaa83' : '#172f368f', .58);
    }
    stroke('M-28 -23Q-7 -19 10 -21', ink, 2.05);
    stroke('M-30.6 -24.8Q-28 -20.2 -6 -20Q9 -20 12.4 -22.3', ink, 1.55);
    stroke('M-30.3 -25Q-28 -21 -6 -21Q9 -21 12.2 -23.2', snow ? frost : ridge, snow ? 1.94 : .69);
    fill('M8 -20Q14 -27 17.7 -35.5L20 -35Q23 -25 30.8 -25L30.1 -23Q24.5 -20.8 18.2 -30Q13 -19 8 -20Z', ink);
    stroke('M10 -21.3Q15 -25 18.2 -34.6Q22.4 -24.1 30.5 -25', snow ? frost : ridge, snow ? 1.48 : .67);
    stroke('M-18 -37Q-15 -33 1 -34Q16 -34 19.3 -36.3', ink, 2.2);
    stroke('M-18 -37.6Q-14 -34 1 -35Q16 -35 19.7 -37.2', snow ? frost : ridge, snow ? 2.35 : .78);
    if (snow)
      fill('M-16 -35L16 -35Q9 -32 5 -33L0 -31L-4 -32L-9 -30L-12 -31L-21 -29Z', frost);
    if (!kind) {
      for (const u of [-23.4, 9.66])
        lantern(u, -14.9);
      stroke('M-26 -18L-22 -16M11 -18L8 -16', timber, .8);
    }
    else
      lantern(kind === 1 ? -22 : 9.4, -14.9);
    ctx.restore();
  }

  function shore(x: number, y: number, s: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    const dark = night ? '#192f38' : snow ? '#506d76' : '#486654';
    const leaf = night ? '#45574e' : ({ spring: '#d89785', summer: '#8ea258', autumn: '#cc903f', winter: '#d9e1dc' })[season] || moss;
    for (let j = 0; j < 60; j++) {
      const a = Math.sin(j * 173.6), b = Math.sin(j * 35.25);
      const u = a * 8, v = -Math.abs(b * 6) * (1 - a * a * .62);
      dot(u, v, 1.15 + .8 * Math.abs(a), 1.16, v > -1.7 ? dark : j % 3 === 0 ? leaf : moss);
    }
    for (let j = 0; j < 12; j++) {
      const u = 8 * Math.sin(j * 52.44), v = -Math.sin(j * 133) * .76;
      dot(u, v, 2.2, .84, dark);
      dot(u, v - .54, 1.45, .43, snow ? frost : ridge);
    }
    ctx.restore();
  }
  // The broken water lines follow the windows. Their spacing grows towards the viewer.

  function landing(x: number, y: number, s: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    const bank = night ? '#172f37' : '#526c58';
    fill('M-51 0L-37 -2L-24 -4L18 -5L34 -2L47 -.4L54 1L23 3L-19 2L-44 3Z', bank);
    for (let j = 0; j < 26; j++) {
      const a = -48 + j * 3.9, b = Math.sin(j * 1.42);
      dot(a, -2 + b, 2.1 + 1.7 * Math.abs(b), 1.46, j % 4 ? moss : bank);
    }
    rect(-29, -4, 60, 4, bank);
    for (let j = 0; j < 11; j++) {
      const a = -28 + j * 5.34;
      rect(a, -3.86, 4.8, 2.52, j % 3 ? ridge : shade);
    }
    rect(-30, -4.9, 62, 1.26, snow ? frost : shade);
    for (let j = 0; j < 19; j++) {
      const y0 = 3.3 + j * 1.14, t = 1 - j / 19;
      for (let k = 0; k < 4; k++) {
        const a = Math.sin(j * 4.56 + k * 22.3);
        dot((k - 1.5) * 14 + a * 5, y0 + Math.sin(k + j) * .91, (6.5 + 3 * a) * t + .8, .48, night ? '#10253265' : '#244f4654');
      }
      for (const a of [-19, -7, 5, 18]) {
        const p = Math.sin(j * 1.994 + a);
        if (p < -.55 || j > 13 && a !== -7)
          continue;
        ctx.globalAlpha = t * .94 + .06;
        dot(a + p * 3, y0 + .69 * p, 1.12 + t * (2.86 + p), .36 + .36 * t, j % 3 ? (night ? '#ffc055' : '#ffdc85') : '#fff1b2');
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }
  if (days >= 90) {
    landing(564, 201, .87);
    landing(868, 200, .78);
    if (days >= 180)
      home(559, 182, .52, true, 2, false);
    if (days >= 365)
      home(894, 176, .57, true, 1, false);
    home(539, 190, .59, false, 1, true);
    home(878, 184, .65, false, 2, true);
    home(569, 196, .72, true, 1, false);
    home(854, 190, .63, true, 1, false);
    if (days >= 180)
      home(596, 197, .49, false, 2, false);
    if (days >= 365)
      home(903, 186, .49, true, 2, false);
    shore(545, 194.5, .71);
    shore(525, 192, .89);
    shore(587, 197.3, .53);
    shore(891, 187, .72);
  }
  landing(814, 198.2, 1);
  home(814, 193, 1, false, 0, days >= 90);
  shore(788, 194.5, .88);
  shore(837.5, 193.6, 1.03);
  shore(832.5, 194.5, .56);
  ctx.restore();
}

export function drawPagoda(ctx: CanvasRenderingContext2D, days: number, night: boolean, season: Season): void {
  if (days < 180) return;
  const Path = ctx.canvas.ownerDocument.defaultView?.Path2D ?? Path2D;
  ctx.save();
  ctx.translate(933, 120);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const snow = season === 'winter';
  const ink = night ? '#101f2c' : '#314745';
  const tiles = night ? '#192e40' : '#435857';
  const roofLight = snow ? (night ? '#b7ccd8' : '#fffcf0') : (night ? '#879592' : '#c3bf92');
  const wood = night ? '#6f4330' : '#994d32';
  const stone = night ? '#77868a' : '#d7cb9e';
  const rect = (x: number, y: number, w: number, h: number, c: string | CanvasGradient) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const path = (d: string, c: string, w = 0) => {
    const p = new Path(d);
    if (w) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.stroke(p);
    } else {
      ctx.fillStyle = c;
      ctx.fill(p);
    }
  };
  const hill = night ? (season === 'summer' ? '#245059' : '#304861')
    : ({ spring: '#80a596', summer: '#598f8a', autumn: '#749787', winter: '#88a6b7' })[season] || '#749787';
  path('M-24 5L-16 .6L-12 -3L5 -5L17 -3L23 -4L14 2L0 4Z', hill);
  rect(-12.5, -3.4, 25, 3.5, ink);
  rect(-13.3, -4.1, 26.6, 1.6, stone);
  rect(-4.5, -2.4, 9, 1, stone);
  rect(-5.5, -.9, 11, 1, stone);
  for (let j = 0; j < 5; j++) {
    const y = -4 - j * 8.8, w = 9.4 - j * 1.18, e = w + 5.5 - j * .42;
    ctx.save();
    ctx.translate(0, y);
    rect(-w, -6.2, 2 * w, 6.2, wood);
    rect(-w + .4, -5.98, w * 1.34, 5.32, night ? '#9a6141' : '#e0bb86');
    for (let k = -2; k <= 2; k++) {
      const x = k * w * .39, b = w * .136;
      rect(x - b - .43, -5.55, 2 * b + .86, 5.08, ink);
      rect(x - b, -5.17, b * 2, 4.4, night ? '#ffb245' : k % 2 ? '#ffd16e' : '#643d30');
      if (night)
        rect(x - b * .73, -4.6, b * 1.46, 3.06, '#fff3a1');
    }
    if (night) {
      const g = ctx.createRadialGradient(0, -3, 0, 0, -3, w * 1.45);
      g.addColorStop(0, '#ffad3a75');
      g.addColorStop(1, '#ff9c2500');
      rect(-w * 1.45, -3 - w * 1.45, 2.9 * w, 2.9 * w, g);
    }
    rect(-w - 1.3, -.93, 2 * w + 2.6, .91, ink);
    rect(-w - 1.3, -1.34, 2 * w + 2.6, .52, stone);
    const upper = j === 4 ? -13.8 : -10.7;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      const slope = 'M0 ' + upper + 'Q' + (w * .94) + ' -6.6 ' + e + ' -9.6';
      path(slope + 'Q' + (e - .4) + ' -5.3 0 -5.55Z', tiles);
      path('M0 -5.77Q' + (e - 1) + ' -5.7 ' + e + ' -9.6', ink, 1.14);
      path(slope, roofLight, snow ? 1.64 : .63);
      path('M0 ' + upper + 'Q' + (w * .48) + ' -6.9 ' + (w * .86) + ' -6.7', roofLight, .45);
      path('M' + (e - .78) + ' -8.7v2.42', wood, .48);
      rect(e - 1.3, -6.55, 1.1, 1.09, night ? '#ffce75' : '#ac6a34');
      ctx.restore();
    }
    ctx.restore();
  }
  path('M0 -52V-61.6', ink, .9);
  for (let j = 0; j < 4; j++)
    rect(-1.94 + j * .34, -53.7 - j * 1.47, 3.88 - j * .68, .89, j % 2 ? wood : ink);
  rect(-.79, -61.5, 1.58, 1.55, night ? '#ffeab6' : '#b5702b');
  // A path and uneven tufts of pine stitch the stone footing to the slope.
  path('M-3 0Q3 1.4 -4 2.4T-10 5Q-14 3 -6 2.1T-3 0', night ? '#819299' : '#d9cfad');
  const pine = night ? '#203649' : snow ? '#486878' : '#446d61';
  for (const [x, y, s] of [[-19, 4, .54], [-14, 2, .95], [-10, 1, .39], [10, .5, .45], [15, 0, .8], [19, -1, 1.19], [23, -3, .65]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    path('M0 0Q-.38 -4 .7 -12', pine, .67);
    for (let j = 0; j < 5; j++) {
      const r = 1.25 + j * .56, b = -9.8 + j * 1.82;
      path('M' + (-r + .4) + ' ' + (b + 1) + 'L.5 ' + (b - 1) + 'L' + r + ' ' + (b + .85) + 'L.4 ' + b + 'Z', pine, .84);
      if (snow)
        path('M' + (-r + .6) + ' ' + (b + .56) + 'L.5 ' + (b - .93), roofLight, .82);
    }
    ctx.restore();
  }
  ctx.restore();
}
