export type Season = "spring" | "summer" | "autumn" | "winter";
// Palette keys refer to the original autumn print. Night inks keep the light sources legible.
const seasonInk: Partial<Record<Season, string[]>> = {
  spring: [
    '#fdf6ef', '#fae6d6', '#e99a83', '#c6cdc1', '#fbecd6', '#b5c9b6', '#eaf1d0', '#80a596',
    '#d7e1b5', '#618f7b', '#b0c994', '#dae9d8', '#a8cabc', '#709e91', '#e7b7ae', '#eca6a2',
    '#fac6b5', '#a3b661', '#a1bd66', '#738f5c', '#b3c267', '#e2a09a', '#f1bbac', '#adc975',
    '#a3bb65', '#c1c878', '#efb096', '#d59588', '#6f934e', '#c2cc83', '#9bad55', '#bad783'
  ],
  summer: [
    '#e8f5f3', '#fcf5d7', '#efac68', '#afced0', '#ecf5df', '#81b2b4', '#d7ebd3', '#598f8a',
    '#cadfbc', '#3a736b', '#98bc9e', '#badfcd', '#7ebcba', '#468f91', '#368555', '#5b9d5e',
    '#7db668', '#6fa84a', '#519956', '#347852', '#a4bc53', '#70a049', '#8aba62', '#5da04e',
    '#72a54a', '#8ebc51', '#749d4b', '#457942', '#619848', '#88ae62', '#7ba55e', '#79ad59'
  ],
  winter: [
    '#e6edf3', '#f9ede3', '#ea9672', '#c1cedd', '#f4f1ee', '#a2b6c6', '#e2e8eb', '#88a6b7',
    '#cbdde1', '#597d91', '#bdced5', '#e3e8ed', '#acc4d1', '#738f9d', '#b6c6cb', '#e0e5e4',
    '#ebeeeb', '#a4b9be', '#c7d4d7', '#8099a8', '#cedae1', '#bcccd2', '#e9eceb', '#b4c6ce',
    '#e3eded', '#cddde0', '#edece4', '#cbd3de', '#b6c8ce', '#deedf0', '#b9c9d5', '#e3edf0'
  ]
};
const seasonKeys = [
  '#f9f5e8', '#ffecca', '#df8651', '#c4c8af', '#f8eed1', '#a8baa5', '#ebe3bd', '#749787',
  '#d7d9b7', '#577d70', '#b4c1a0', '#dde0ca', '#a8c2af', '#739b8d', '#b28438', '#c79643',
  '#d2a750', '#a0a252', '#b4a457', '#848e41', '#94a25c', '#ba9f4a', '#c1ac5f', '#859252',
  '#acac72', '#c1b569', '#d0b468', '#ba8035', '#73865a', '#92a373', '#bcae72', '#95a266'
];

export function changeInk(season: Season, night: boolean): Record<string, string> {
  const res: Record<string, string> = {};
  const palette = seasonInk[season];
  if (!night && palette)
    seasonKeys.forEach((hex, i) => { res[hex] = palette[i]; });
  if (season === 'winter') {
    const greens = '#67876b #6e8d71 #6f8c68 #567967 #69886d #496957 #4d725b #345e51 #678654 #76915e #8e964b #496d55 #658454 #3a6048 #315b50 #8a9752 #315e48 #234d40 #3c6749 #315640 #5b7647 #305440 #446c49 #527147 #234e43 #2d594c #567650 #999f61 #416752 #375b49 #50734f #64846c #72917a #587f67 #537560'.split(' ');
    greens.forEach((c, i) => res[c] = night ? ['#173145', '#122b40', '#22405b', '#254963'][i % 4] : ['#547185', '#3a5769', '#5d7a8b', '#8196a4', '#648896'][i % 5]);
  }
  if (night && season !== 'autumn') {
    Object.assign(res, {
      spring: { '#f9f5e8': '#524969', '#ffecca': '#cc9391', '#a8c2af': '#655c77', '#739b8d': '#27354c', '#c79643': '#8e6575', '#d2a750': '#c79193' },
      summer: { '#f9f5e8': '#224965', '#ffecca': '#669b9c', '#a8c2af': '#2e727a', '#739b8d': '#13394a', '#749787': '#245059' },
      winter: { '#f9f5e8': '#3c5477', '#a8c2af': '#5a7794', '#ffecca': '#a2b4ca', '#acac72': '#64829c', '#859252': '#7991a6', '#dde0ca': '#afc9d7', '#d2a750': '#9fb5cb' }
    }[season]);
  }
  return res;
}

export function addWeather(g: CanvasRenderingContext2D, days: number, night: boolean, season: Season): void {
  g.save();
  let seed = 1719;
  const r = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const rand = (a: number, b: number) => a + (b - a) * r();
  const ink = (a: string[]) => a[Math.floor(a.length * r())];
  const dot = (x: number, y: number, w: number, h: number, c: string, angle = 0) => {
    g.fillStyle = c;
    g.beginPath();
    g.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    g.fill();
  };
  function halo(x: number, y: number, radius: number, colour: string) {
    const sun = g.createRadialGradient(x, y, 0, x, y, radius);
    for (const [pos, alpha] of [[0, 'fd'], [.17, '9d'], [.51, '40'], [1, '00']] as const)
      sun.addColorStop(pos, colour + alpha);
    g.fillStyle = sun;
    g.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  const snow = season === 'winter';
  const spring = season === 'spring';
  const summer = season === 'summer';
  const colors = (night ? {
    spring: ['#a07080', '#d29b9f', '#f5c7c0', '#85576d'],
    summer: ['#1c6050', '#397450', '#305e4a', '#266354'],
    autumn: ['#a76937', '#c9874a', '#9f4e2b', '#92402b'],
    winter: ['#8da3b8', '#b6cfdf', '#7f9db2', '#658197']
  } : {
    spring: ['#ffcfc0', '#f0a09b', '#fee8da', '#d47779'],
    summer: ['#87b64e', '#458d4c', '#abcb63', '#569d5a'],
    autumn: ['#cc6733', '#d67c31', '#e4a544', '#cd582c'],
    winter: ['#f4f7fa', '#ebf3f7', '#dfe9f1', '#c6d4df']
  })[season];
  // Grouped dabs of pigment around the two banks.
  function plant(x: number, y: number, w: number, h: number) {
    for (let j = 0; j < 30; j++) {
      const a = r() * Math.PI * 2, t = Math.sqrt(r()), dx = Math.cos(a) * t * w, dy = Math.sin(a) * t * h;
      const c = ink(colors);
      for (let k = 0; k < 19; k++)
        dot(x + dx + rand(-w * .24, w * .24), y + dy + rand(-h * .23, h * .23), rand(.8, 3.5), rand(.4, 1.7), k < 15 ? c : ink(colors), rand(-1, 1));
    }
  }
  if (snow || spring || summer) {
    plant(444, 235, 35, 22);
    plant(968, 244, 26, 18);
    plant(899, 242, 17, 10);
    plant(531, 244, 16, 7);
  }
  if (days >= 90) {
    for (const [x, y, w, h] of [[399, 262, 34, 19], [484, 239, 24, 16], [522, 254, 15, 7], [870, 237, 18, 14], [935, 214, 22, 22], [959, 223, 18, 13], [1007, 256, 33, 18], [1055, 265, 37, 23]])
      plant(x, y, w, h);
    const grass = night ? ['#355347', '#58704b', '#293e41'] : snow ? ['#7891a0', '#b4c5cf', '#5b7781'] : ['#779b4e', '#617e3a', '#95984d'];
    for (let j = 0; j < 430; j++) {
      const side = r() < .5, x = side ? rand(379, 570) : rand(837, 1055), y = side ? 283 - .145 * (x - 380) + rand(-4, 6) : 249 + .145 * (x - 837) + rand(-5, 6);
      dot(x, y, rand(1.7, 5.1), rand(.45, .98), ink(grass), rand(-1.86, -.45));
      if (r() < .34)
        dot(x, y - 4, rand(.6, 1.55), rand(.42, 1.15), ink(colors.concat(['#ffe6ad', '#f6e8bd'])));
    }
  }
  if (snow) {
    for (const [u, v, h] of [[905, 249, 72], [963, 242, 104], [1004, 233, 149], [1044, 210, 119], [1023, 254, 132], [1094, 216, 132], [509, 239, 57], [467, 217, 78]]) {
      for (let j = 0; j < 9; j++) {
        for (const s of [-1, 1]) {
          const t = .08 + j * .081;
          for (let k = 0; k < 14; k++) {
            const a = r();
            dot(u + s * (.024 + t * .121) * h * a, v - h + t * h + a * h * .066 + rand(-1.3, 1.8), rand(1, 3.8), rand(.38, 1.3), ink(colors), s * rand(.1, .65));
          }
        }
      }
    }
    for (let j = 0; j < 1160; j++) {
      const x = rand(350, 1100), y = rand(0, 331), a = rand(.2, 1.3);
      dot(x, y, a, a, ink(['#ffffff8d', '#ffffff55', '#ffffffbc']));
    }
  }
  if (summer && night) {
    for (let i = 0; i < 37; i++) {
      const s = i % 2;
      const x = s ? rand(408, 558) : rand(840, 1030), y = rand(196, 286);
      halo(x, y, rand(3, 7), '#e9ef67');
      dot(x, y, 1, .9, '#fff9a3');
    }
  }
  if (days >= 90) {
    for (const [x, y] of [[607, 211], [742, 205], ...(days >= 180 ? [[563, 222], [648, 203], [717, 202], [786, 216]] : [])]) {
      g.fillStyle = night ? '#17252a' : '#534634';
      g.fillRect(x - 1, y - 1, 1.6, 8);
      halo(x, y - 1, night ? 14 : 8, '#ffb635');
      dot(x, y - 1, 2.5, 3.2, night ? '#ffc056' : '#d1552b');
      dot(x, y, 1.6, 1.9, '#ffe595');
    }
  }
  if (days >= 365) {
    for (const [x, y, s] of [[420, 118, .75], [461, 65, .54], [505, 106, 1.12], [491, 121, .28], [544, 48, .44], [560, 125, .38], [597, 114, .34], [629, 83, .56], [655, 45, 1.22], [676, 63, .36], [703, 90, .33], [821, 102, .48], [847, 48, .83], [867, 75, .49], [898, 32, .27], [982, 57, .62], [1045, 42, .44], [970, 102, .28], [731, 49, .24], [800, 34, .32]]) {
      g.save();
      g.translate(x, y);
      g.scale(s, s);
      g.rotate((r() - .5) * .19);
      halo(0, -3, night ? 39 : 22, '#ff9834');
      const a = g.createLinearGradient(0, -14, 0, 8);
      a.addColorStop(0, night ? '#ff7d23' : '#c93517');
      a.addColorStop(.56, night ? '#ffb339' : '#ec6527');
      a.addColorStop(1, '#ffe681');
      g.fillStyle = a;
      g.beginPath();
      g.moveTo(-5, 8);
      g.lineTo(-9, -8);
      g.bezierCurveTo(-10, -16, 10, -16, 9, -8);
      g.lineTo(5, 8);
      g.closePath();
      g.fill();
      g.strokeStyle = '#b9482080';
      g.lineWidth = .72;
      g.beginPath();
      g.moveTo(-4, -13);
      g.lineTo(-2, 6);
      g.moveTo(4, -13);
      g.lineTo(2, 6);
      g.stroke();
      dot(0, 7.4, 5, 1.35, '#d06021');
      dot(0, 6.5, 2.8, 1.85, '#fff7b5');
      halo(0, 5, 13, '#ffe174');
      g.restore();
    }
  }
  g.restore();
}
