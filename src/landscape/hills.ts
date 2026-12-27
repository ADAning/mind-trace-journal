import { drawBoats } from "./boats";
import { addWeather, changeInk, type Season } from "./seasons";
import { drawPagoda, drawVillage } from "./village";

// Original print at 2×. Paint the visible crop directly instead of allocating a second 2260 × 664 canvas.
export const WIDTH = 1416;
export const HEIGHT = 660;
const LEFT = 724;
const SCALE = 2;

function nextSeed(state: number): number {
  return (Math.imul(state, 1664525) + 1013904223) >>> 0;
}

export function drawHills(q: CanvasRenderingContext2D, twilight: boolean, days: number, season: Season): ImageData {
  const Path = q.canvas.ownerDocument.defaultView?.Path2D ?? Path2D;
  const w = 1130, h = 332;
  q.setTransform(SCALE, 0, 0, SCALE, -LEFT, 0);
  let n = 4499;
  const r = () => (n = nextSeed(n)) / 4294967296;
  const R = (a: number, b: number) => a + (b - a) * r();
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const sin = Math.sin, cos = Math.cos, pi = Math.PI;
  const darkColors: Record<string, string> = {
    '#f9f5e8': '#304463', '#ffecca': '#8aa1aa', '#fbd09a80': '#efe2b439', '#ffedd100': '#778d9400',
    '#df8651': '#f8eaba', '#fff7e6a6': '#b9cad330', '#c4c8af': '#5d7a91', '#f8eed1': '#9ba6a7',
    '#a8baa5': '#395572', '#ebe3bd': '#8a9fae', '#749787': '#304861', '#d7d9b7': '#7791a0',
    '#577d70': '#233c54', '#b4c1a0': '#557487', '#dde0ca': '#7292a0', '#a8c2af': '#426981',
    '#739b8d': '#153049', '#fff1bcdd': '#f8eaba88', '#fff9de': '#ffe3a7', '#f4c98e90': '#ecbf7c57',
    '#fff4cf9c': '#aecfd776', '#fff7df8a': '#c4d5d94a', '#f9e5b4': '#c0a775', '#5c6450': '#ffdf80',
    '#617269': '#eab05b', '#6a5642': '#ffe1aa', '#bf4c28': '#ff9758', '#364d41': '#e6ddba',
    '#d1ba85': '#ca9d64', '#b7b693': '#758998', '#feae56': '#ffca74'
  };
  const paintInk = changeInk(season, twilight);
  const tone = (c: string): string => {
    if (paintInk[c])
      return paintInk[c];
    if (!twilight)
      return c;
    if (darkColors[c])
      return darkColors[c];
    if (c === paper)
      return c;
    const v = (parseInt(c.slice(1, 3), 16) * .35 + parseInt(c.slice(3, 5), 16) * .55 + parseInt(c.slice(5, 7), 16) * .1);
    darkColors[c] = 'rgba(' + Math.round(v * .22) + ',' + Math.round(v * .385) + ',' + Math.round(v * .44 + 13) + ',' + (c.length > 7 ? parseInt(c.slice(7), 16) / 255 : 1) + ')';
    return darkColors[c];
  };
  function path(d: string, color: string, weight = 0) {
    const p = new Path(d);
    if (weight) {
      q.lineWidth = weight;
      q.strokeStyle = tone(color);
      q.stroke(p);
    } else {
      q.fillStyle = tone(color);
      q.fill(p);
    }
  }
  function dot(x: number, y: number, a: number, b: number, color: string, angle = 0) {
    // Keep the random stream aligned, but skip rasterizing foliage outside the frame.
    const radius = Math.max(a, b) + 1;
    if (x + radius < LEFT / SCALE || x - radius > (LEFT + WIDTH) / SCALE) return;
    q.fillStyle = tone(color);
    q.beginPath();
    q.ellipse(x, y, a, b, angle, 0, 2 * pi);
    q.fill();
  }
  function line(x: number, y: number, X: number, Y: number, color: string, weight = 1) {
    q.beginPath();
    q.moveTo(x, y);
    q.lineTo(X, Y);
    q.strokeStyle = tone(color);
    q.lineWidth = weight;
    q.stroke();
  }
  function rect(x: number, y: number, a: number, b: number, c: string | CanvasGradient) {
    q.fillStyle = typeof c === "string" ? tone(c) : c;
    q.fillRect(x, y, a, b);
  }
  function grad(x: number, y: number, X: number, Y: number, ...stops: [number, string][]) {
    const g = q.createLinearGradient(x, y, X, Y);
    for (const [pos, c] of stops) g.addColorStop(pos, tone(c));
    return g;
  }

  const paper = twilight ? '#1a2944' : '#faf9f4';
  q.lineCap = 'round';
  rect(0, 0, w, h, grad(0, 20, 0, 230, [0, paper], [.34, '#f9f5e8'], [.78, '#ffecca'], [1, '#f9f5e8']));
  const sun = q.createRadialGradient(762, 106, 22, 762, 106, 146);
  sun.addColorStop(0, tone('#fbd09a80'));
  sun.addColorStop(1, '#ffedd100');
  rect(590, 0, 350, 270, sun);
  dot(764, 100, 27, 27, '#df8651');
  if (twilight)
    for (let j = 0; j < 69; j++) {
      const x = 420 + (j * 153.3) % 705, y = 15 + (j * 38.36) % 103;
      if (Math.hypot(x - 764, y - 100) > 32)
        dot(x, y, j % 4 ? .68 : 1.03, j % 4 ? .68 : 1.03, '#df8651');
    }
  for (let i = 0; i < 95; i++) {
    const x = R(440, 1120), y = R(58, 162);
    dot(x, y, R(9, 68), R(.2, 1.05), '#fff7e6a6');
  }

  function interpolate(k: number[][], x: number) {
    if (x <= k[0][0])
      return k[0][1];
    for (let i = 1; i < k.length; i++)
      if (x <= k[i][0]) {
        const a = k[i - 1], b = k[i], m = (x - a[0]) / (b[0] - a[0]);
        return a[1] + (b[1] - a[1]) * (.56 * m + .44 * m * m * (3 - 2 * m));
      }
    return k[k.length - 1][1];
  }

  function ridge(k: number[][], base: number, c: string, d: string, f: number, scale = 1) {
    const y: number[] = [], j = R(12, 150);
    let noise = 0;
    q.beginPath();
    q.moveTo(0, base);
    for (let x = 0; x <= w; x++) {
      noise = noise * .84 + R(-1, 1) * .78;
      y[x] = interpolate(k, x) + scale * (noise + 2.5 * sin((x + j) / 11) + 1.1 * sin(x / 4 + j) + 2 * sin(x / 25 + j));
      q.lineTo(x, y[x]);
    }
    q.lineTo(w, base);
    q.closePath();
    q.fillStyle = grad(0, Math.min(...y), 0, base, [0, c], [1, d]);
    q.fill();
    q.save();
    q.clip();
    for (let i = 0; i < 2200; i++) {
      const x = Math.floor(R(245, w)), b = R(0, 1);
      const Y = y[x] + (base - y[x]) * b;
      dot(x, Y, R(1, 12), R(.2, 1.8), pick(['#fbf2c80e', '#274e4510', '#fbf6d41d']), R(-.6, .6));
    }
    if (season === 'winter') {
      q.fillStyle = twilight ? '#c9dfef68' : '#f7fcffb0';
      q.beginPath();
      q.moveTo(0, 0);
      q.lineTo(w, 0);
      for (let x = w; x >= 0; x--) {
        const depth = Math.max(0, (128 - y[x]) * .32 + 1.92 * sin(x * .22) + 2.4 * sin(x * .47));
        q.lineTo(x, y[x] + depth);
      }
      q.fill();
    }
    q.restore();
    if (f)
      for (let x = 300; x < w; x += R(.5, 2)) {
        const a = y[Math.floor(x)], e = R(.5, f) * (1 + sin(x * .052) * .4);
        path('M' + x + ' ' + (a + 1) + 'l.4 -' + e + ' l1.2 ' + (e + 1) + 'Z', c);
      }
    return y;
  }
  ridge([[230, 185], [355, 152], [428, 122], [499, 139], [560, 114], [589, 123], [652, 94], [728, 140], [768, 149], [858, 111], [911, 125], [1060, 65], [1130, 80]], 215, '#c4c8af', '#f8eed1', 0, .76);
  ridge([[260, 148], [390, 129], [475, 159], [529, 127], [586, 148], [624, 138], [673, 152], [735, 165], [824, 131], [861, 134], [950, 80], [975, 94], [1071, 58], [1130, 77]], 205, '#a8baa5', '#ebe3bd', 1.2, .8);
  ridge([[320, 167], [387, 130], [450, 124], [492, 145], [533, 135], [580, 151], [637, 176], [742, 189], [802, 159], [843, 151], [872, 133], [933, 119], [981, 97], [1025, 103], [1130, 77]], 200, '#749787', '#d7d9b7', 3, .85);
  drawPagoda(q, days, twilight, season);
  ridge([[250, 140], [345, 116], [408, 143], [437, 141], [504, 156], [557, 167], [596, 190], [724, 207], [793, 181], [855, 166], [891, 152], [977, 143], [1085, 105], [1130, 97]], 204, '#577d70', '#b4c1a0', 6, .7);
  rect(0, 192, w, 145, grad(0, 192, 0, 322, [0, '#dde0ca'], [.52, '#a8c2af'], [1, '#739b8d']));
  for (let i = 0; i < 2460; i++) {
    const y = R(192, 326), x = R(300, 1130), sunlight = Math.abs(x - 747) < R(5, 50) * (1 + (y - 190) * .012);
    dot(x, y, R(.5, 22), R(.1, 1), sunlight ? pick(['#fff1bcdd', '#fff9de', '#f4c98e90']) : pick(['#40696319', '#446c6c29', '#fff4cf9c', '#fff7df8a']));
  }

  function pine(x: number, y: number, t: number, c: string) {
    const top = y - t, dx = t * R(-.07, .07);
    line(x, y, x + dx, top, c, t * .019);
    for (let j = 0; j < 10; j++) {
      const z = .08 + j * .081, b = t * (.018 + z * R(.07, .19)), u = top + z * t, v = x + dx * (1 - z);
      for (const dir of [-1, 1]) {
        const ex = v + dir * b, ey = u + t * R(.034, .095);
        line(v, u, ex, ey, c, t * .014);
        for (let k = 0; k < 4; k++) {
          const m = R(.2, .97);
          dot(v + (ex - v) * m, u + (ey - u) * m, b * .38, t * R(.012, .028), c, dir * R(.1, .64));
        }
      }
    }
  }

  function wood(a: number, b: number, k: number[][], m: number, colors: string[], count: number) {
    for (let j = 0; j < count; j++) {
      const x = R(a, b), y = interpolate(k, x) + R(-1.5, 4);
      pine(x, y, m * R(.24, 1.2) * (.75 + .3 * sin(x * .075)), pick(colors));
    }
  }
  const bank = [[230, 166], [324, 131], [366, 138], [452, 160], [475, 177], [534, 180], [585, 192], [637, 202]];
  path('M230 167Q347 100 470 175L651 203Q570 207 230 208Z', '#6e8d71');
  wood(276, 625, bank, 15, ['#72917a', '#6f8c68', '#92a373', '#567967'], 186);
  const right = [[740, 203], [789, 190], [838, 189], [897, 170], [952, 167], [991, 145], [1064, 128], [1132, 145]];
  path('M729 203L806 190L972 161L1090 125L1130 129V211L898 202Z', '#67876b');
  wood(752, 1130, right, 20, ['#587f67', '#999f61', '#69886d', '#537560'], 290);
  drawVillage(q, days, twilight, season);
  for (let i = 0; i < 94; i++) {
    const x = r() < .44 ? R(385, 607) : R(762, 1003);
    dot(x, R(195, 200), R(1, 16), R(.25, 2), pick(['#64846c', '#95a266', '#bcae72']));
  }
  for (let i = 0; i < 120; i++) {
    const x = r() < .44 ? R(385, 629) : R(768, 1040);
    dot(x, R(201, 215), R(1, 18), R(.2, 1.3), pick(['#63866b5e', '#95a26641', '#bcae7241']));
  }
  q.save();
  if (days < 7)
    q.globalAlpha = 0;
  // A single arched footbridge over the inlet.
  path('M468 252Q571 233 634 221Q710 208 782 227L855 252L777 252Q749 247 727 226Q679 203 621 249L568 255Z', '#4b665a');
  path('M487 254Q565 230 639 218Q700 205 783 225L852 251L789 251L779 239Q764 226 751 238Q731 223 706 219Q649 209 615 252L580 253Q563 227 542 251Z', '#84927b');
  path('M487 248Q578 224 639 217Q701 204 788 225L864 244', '#d1ba85', 4);
  path('M487 245Q578 221 639 214Q701 201 788 222L864 241', '#405b51', 1.6);
  for (let i = 0; i < 31; i++) {
    const x = 498 + i * 11, y = interpolate([[498, 242], [590, 222], [644, 213], [700, 209], [761, 216], [813, 228], [861, 240]], x);
    line(x, y + 1, x, y - 5, '#3a564a', 1.2);
  }
  path('M487 240Q578 216 639 209Q701 196 788 217L864 236', '#415747', 1.35);
  path('M608 253 Q660 188 748 230 M614 252 Q662 192 739 229', '#b7b693', 1.1);
  for (let j = 0; j < 75; j++) {
    const x = R(561, 628), y = R(226, 247);
    if (y > 240 - (x - 610) * .8 && x > 615)
      continue;
    dot(x, y, R(.5, 3), .62, '#45594883');
  }
  for (let j = 0; j < 5; j++) {
    const x = 666 + j * 20;
    dot(x, 220 - R(1, 3), 2, .5, '#686f59');
  }

  function walker(x: number, y: number) {
    line(x - 1, y - 7, x - 3, y, '#293936', 1.8);
    line(x, y - 7, x + 4, y - .4, '#253934', 1.8);
    path('M' + (x - 2) + ' ' + (y - 15) + 'q4 -1 5 4 l1 6 -8 -1 Z', '#bf4c28');
    dot(x + .5, y - 17, 2.3, 2.6, '#3b3c31');
    line(x - 1, y - 14, x - 6, y - 13, '#cf5726', 1.4);
    line(x + 1, y - 13, x + 4, y - 10, '#feae56', 1.35);
  }
  walker(691, 210);
  for (let j = 0; j < 175; j++) {
    const x = R(480, 864), y = R(251, 277) + (x - 699) * .03;
    if (x < 606 || x > 757 || y > 269 - .3 * Math.abs(x - 685))
      dot(x, y, R(1, 8), R(.1, 1.4), '#41685441');
  }
  q.restore();
  // Broken silhouettes along the near shore.
  path('M276 202Q390 184 454 212T628 260Q547 265 452 286L210 288Z', '#73865a');
  path('M764 244Q857 217 945 181L1140 147L1140 331L998 301L911 291L972 276L804 270L864 255Z', '#496957');
  path('M759 247Q857 229 933 221T1140 172L1140 320L963 283L1017 277L942 269L828 253Z', '#859252');
  path('M354 286Q516 254 629 265L528 276L601 285L467 318Z', '#acac72');
  const leftNear = [[318, 205], [388, 206], [440, 222], [468, 211], [500, 230], [530, 228], [575, 243], [600, 255]];
  const near = [[775, 246], [823, 236], [890, 209], [923, 224], [947, 194], [987, 201], [1030, 189], [1140, 161]];
  wood(307, 598, leftNear, 39, ['#4d725b', '#345e51', '#678654', '#76915e', '#8e964b'], 135);
  wood(791, 1090, near, 58, ['#496d55', '#658454', '#3a6048', '#315b50', '#8a9752'], 165);

  function crown(x: number, y: number, a: number, b: number, cs: string[]) {
    for (let j = 0; j < 112; j++) {
      const theta = R(0, 2 * pi), t = Math.sqrt(r()), dx = t * a * cos(theta), dy = t * b * sin(theta);
      dot(x + dx, y + dy, a * R(.07, .27), b * R(.07, .19), pick(cs), R(-.6, .6));
    }
  }
  for (let j = 0; j < 16; j++) {
    const x = R(809, 1100), y = interpolate(near, x) + R(-4, 26);
    crown(x, y, R(11, 39), R(5, 24), pick([['#b28438', '#c79643', '#d2a750'], ['#a0a252', '#b4a457', '#848e41'], ['#416752', '#375b49', '#50734f']]));
  }
  for (let j = 0; j < 7; j++) {
    const x = R(427, 541), y = interpolate(leftNear, x) + R(0, 9);
    crown(x, y, R(12, 27), R(11, 24), ['#94a25c', '#ba9f4a', '#c1ac5f']);
  }
  for (let j = 0; j < 1850; j++) {
    const x = R(775, 1129), y = R(218, 315);
    if (y > interpolate([[770, 248], [856, 236], [1130, 180]], x) && y < interpolate([[770, 249], [887, 262], [1040, 299], [1130, 324]], x))
      dot(x, y, R(.1, 4), R(.1, 1.14), pick(['#c1b569', '#d0b468', '#567650', '#2d594c', '#ba8035']), R(-.33, .12));
  }
  for (const [x, y, t] of [[905, 249, 72], [963, 242, 104], [1004, 233, 149], [1044, 210, 119], [1023, 254, 132], [1094, 216, 132], [509, 239, 57], [467, 217, 78]])
    pine(x, y, t, '#234e43');
  for (let j = 0; j < 34; j++) {
    const x = R(961, 1150), y = R(234, 335);
    crown(x, y, R(18, 53), R(9, 23), ['#315e48', '#234d40', '#3c6749', '#315640']);
  }
  for (let j = 0; j < 12; j++) {
    const x = R(342, 504), y = R(238, 276);
    crown(x, y, R(13, 54), R(8, 24), ['#5b7647', '#305440', '#446c49', '#527147']);
  }
  for (let j = 0; j < 130; j++) {
    const x = R(491, 1000), y = R(275, 332);
    dot(x, y, R(1, 29), R(.25, 1.1), pick(['#ebe3b655', '#71968b55', '#5a8b7d77']));
  }
  drawBoats(q, days, twilight, season);
  addWeather(q, days, twilight, season);
  for (const [x, y, a] of [[555, 84, 7], [574, 68, 5], [597, 77, 4.5], [608, 61, 7.3], [866, 98, 4], [881, 93, 3.2]].slice(0, days >= 90 ? 6 : days >= 30 ? 2 : 0)) {
    path('M' + (x - a) + ' ' + (y - a * .44) + 'q' + (a * .63) + ' 0 ' + a + ' ' + (a * .44) + 'q' + (a * .24) + ' ' + (-a * .7) + ' ' + a + ' ' + (-a * .76), '#364d41', 1.1);
  }

  const print = q.getImageData(0, 0, WIDTH, HEIGHT);
  addGrain(print.data, n, w * SCALE);
  return print;
}

// Three samples per pixel make a soft, deterministic paper texture. Count the
// invisible margins too so every visible pixel keeps its original noise sample.
function addGrain(pixels: Uint8ClampedArray, seed: number, fullWidth: number): void {
  for (let i = 0; i < LEFT * 3; i++) seed = nextSeed(seed);
  for (let y = 0; y < HEIGHT; y++) {
    for (let i = y * WIDTH * 4; i < (y + 1) * WIDTH * 4; i += 4) {
      const first = nextSeed(seed);
      const second = nextSeed(first);
      seed = nextSeed(second);
      const grain = ((first + second + seed) / 4294967296 - 1.5) * 19;
      pixels[i] += grain;
      pixels[i + 1] += grain;
      pixels[i + 2] += grain;
    }
    for (let i = 0; i < (fullWidth - WIDTH) * 3; i++) seed = nextSeed(seed);
  }
}
