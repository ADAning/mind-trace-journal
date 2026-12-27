import { atlasArt } from "./art-scenery";

export const runVignette = (stage: number): string => {
  if(!(stage>0))return '';
  const pine='#245552',fir='#457768',ink='#173c43',olive='#8b9954',cream='#fff0cc';
  const hatch='url(#mt-hatch)',chalk='url(#mt-chalk)';
  const p = (c: string, d: string) => `<path fill="${c}" d="${d}"/>`;
  const l = (c: string, w: number, d: string) => `<path fill="none" stroke="${c}" stroke-width="${w}" d="${d}"/>`;
  const g = (t: string, art: string) => `<g transform="${t}">${art}</g>`;
  const dot = (x: number, y: number, r: number, c: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
  const stamped = (c: string, d: string, grain = hatch) => p(c,d)+p(grain,d);
  const scene = (s: string) => `<g stroke-linecap="round" stroke-linejoin="round">${s}</g>`;
  const shoe = (x: number, y: number, s: number) => g(`translate(${x} ${y}) rotate(-6) scale(${s}) translate(-74 -34)`,atlasArt.shoe);
  const base = (x: number, y: number, s: number) => g(`translate(${x} ${y}) scale(${s})`,
    p('#afab71','M-84 0l30-4 44 1 36-2 53 3-27 4-64 1-36-2Z')+
    l('#777c4c',1.5,'M-90 1h14m13 3 37 1m11-5 84-2M27 5l27-2m24-2h10'));
  if(stage===1)return scene(base(119,132,1.05)+shoe(119,82,1.22));
  const tree = (x: number, y: number, s: number, c: string, lean = 0) => g(`translate(${x} ${y}) rotate(${lean}) scale(${s})`,
    p('#624637','M-2 0L0-44 2 0Z')+
    stamped(c,'M0-51L-6-35L-3-37L-9-27L-5-29L-13-17L-7-19L-16-6L-8-8L-11-4L1-7L10-4L8-8L16-6L6-21L13-17L5-30L10-27L3-38L6-36Z')+
    l('#deca80',1,'M0-43V-8M0-35l3 4M0-25l-5 5M1-19l7 6M-1-15l-6 4')+
    l(ink,1.3,'M-3-24l-5 5m5 1-5 5m6-20-4 6M3-10l5 2'));
  const tuft = (x: number, y: number, s: number) => g(`translate(${x} ${y}) scale(${s})`,
    p(pine,'M0 0L-10-12L-3-7L-6-22L1-8L5-17L4-6L14-12L7-2Z')+
    l(olive,2,'M2-2L1-17M-3-2L-15-6M6-2l9-3')+dot(1,-18,2.4,'#c9612f'));
  const birds=l(ink,1.5,'M3 9q5-1 8 3q2-5 8-5M20 3q4 0 6 3q1-4 7-5');
  if(stage===2){
    const path='M83 125C126 101 192 104 179 93C167 84 78 91 94 72Q103 61 149 60Q104 66 103 74C103 81 173 75 198 88C226 104 160 112 157 133L128 135Z';
    return scene(
      p('#a8ac64','M32 100Q54 79 92 69L128 67L90 84Q157 79 180 65L219 88L211 102L150 113L93 131Z')+
      tree(73,84,.75,fir,-5)+tree(191,83,1.27,pine,4)+tree(169,79,.82,fir,-4)+tree(209,91,.76,'#719353',4)+
      stamped('#729251','M128 76L146 69L177 76L198 73L220 88L229 101L207 97L181 86L133 82Z')+
      stamped('#e6ad68',path, chalk)+l('#a17442',1.3,'M145 60Q105 61 95 71C78 89 161 85 176 91M159 131C173 113 223 104 201 90')+
      l(cream,2,'M102 78Q110 81 131 81M176 85Q221 94 161 109M155 114l-15 9')+
      p('#a9ad63','M153 129L172 118L204 103L219 113L205 121L181 126L168 133Z')+
      l('#747943',1.6,'M183 120l14-4M175 126l8-2M192 116l16-6M64 85l15-4M210 120l8-1')+
      g('translate(137 74) rotate(4)',p('#70402d','M-2 0L-3-43H3V0Z')+
        p('#ba512b','M-15-39L13-39L21-33L14-26H-15Z')+
        l('#753d2b',1.5,'M-15-39L13-39L21-33L14-26H-15Z')+
        l(cream,2.4,'M-8-33H11M7-36L12-33L7-29')+l('#dba565',1.3,'M-1-22V-3'))+
      g('translate(72 32) scale(.8)',birds)+tuft(34,112,1.02)+tuft(209,114,1.27)+tuft(181,128,.66)+
      base(96,132,1)+shoe(95,94,.95)+tuft(19,133,.78)+
      l('#838348',1.6,'M112 137h36m11-3 19-2M20 135l10-2')
    );
  }
  // Converging lanes: the far straight is narrower than the near one.
  const lap = (i: number) => {
    const top=68+2.5*i,base=135-5*i,far=232-7*i,near=240-far;
    return `M82 ${top}H158C${far-28} ${top} ${far} ${top+12} ${far} 96S${far-23} ${base} 162 ${base}H78C${near+23} ${base} ${near} 112 ${near} 96S${near+28} ${top} 82 ${top}Z`;
  };
  const peaks=
    dot(153,34,23,'#e78240')+dot(153,34,23,hatch)+
    l('#ffe1a0',1.5,'M121 26h23m20 1h25M135 40h29M152 44h30M92 18h19')+
    g('translate(97 8) scale(.75)',birds)+
    p('#aac0a2','M43 69L103 27L123 40L140 33L159 52L183 30L210 62L206 76L70 79Z')+
    stamped('#527e78','M24 72L55 39L64 36L83 13L96 28L104 29L139 64L152 76L37 79Z')+
    p('#a3b6a1','M36 64L82 15L74 36L79 33L61 58L70 55L67 71L54 66L61 51Z')+
    p(cream,'M58 39L82 13L96 27L105 29L113 40L94 31L93 37L80 25L71 36L73 29Z')+
    l('#e6dcb1',1.25,'M54 52L66 39M74 51L85 37M96 40L108 54M75 26L84 17')+
    stamped('#376a5d','M48 72Q81 44 103 52L123 58L161 39L184 50L211 71L181 80Z')+
    p('#849b61','M54 74L97 59L125 65L159 48L179 56L211 76Z')+
    l('#f0d07a',1.4,'M104 68L125 66L143 59M141 63L162 55M155 61L168 58')+
    tree(63,77,.76,pine,6)+tree(18,86,.65,olive,-4)+tree(36,83,1.29,pine,-3)+tree(52,79,.92,fir,3)+
    tree(199,81,1.1,pine,4)+tree(218,86,.68,fir,4)+tree(187,79,.77,'#568566',-3)+
    p(olive,'M7 94L16 81L53 72L86 67L176 66L219 80L234 98L219 111L17 113Z')+
    l(ink,1.6,'M175 76V39')+p('#d64f2c','M176 39L160 44L176 49Z');
  const track=g('translate(0 3)',p('#98442d',lap(0)))+stamped('#c95b39',lap(0))+
    p('#d17446',lap(1))+p('#c65a36',lap(2))+p('#d87749',lap(3))+
    stamped('#93a75c',lap(4),chalk)+
    p('#b5bd6d','M76 80H102L69 113Q56 111 49 105ZM130 80H155L125 113H98ZM178 83Q191 87 197 94L177 112L152 113Z')+
    l(cream,1,'M119 79L117 115M57 91L75 91L72 104H55M183 91H165L168 104H185')+
    `<ellipse cx="118" cy="96" rx="20" ry="7" stroke="${cream}" stroke-width="1" fill="none"/>`+
    [0,1,2,3,4].map(i=>l(cream,i===0||i===4?1.8:1.05,lap(i))).join('')+
    l(cream,1.7,'M174 115L188 132M180 114L194 130M70 116L68 120M62 121L59 125M54 125L50 130M46 129L42 133')+
    l('#753c2b',1.4,'M81 128h34m10 3h16M57 132h22');
  const runner=g('translate(121 128)',
    l(ink,5.4,'M-4-19L-15-9L-29-14M-1-20L13-16L20-2')+
    l('#cc7841',3.3,'M-4-20L-15-9L-28-14M0-20L13-16L20-2')+
    p('#144349','M-8-26L2-26L12-20L8-14L1-17L-7-12L-13-17Z')+
    p('#f5e098','M-11-18L-6-15L-7-13L-13-17Z')+
    l(ink,4,'M5-35L16-29L23-37')+l('#eba464',2.4,'M6-35L16-29L23-37')+
    p('#f5ac35','M0-41L8-38L8-33L1-21L-10-25L-5-37Z')+
    p('#dc532b','M-7-33L6-34L1-22L-10-25Z')+
    p(cream,'M-5-33L4-32L2-27L-6-28Z')+l(ink,1.4,'M-2-31h3l-2 3')+
    l(ink,4.7,'M2-38L-12-36L-16-27')+l('#e08f50',2.8,'M2-38L-12-36L-16-27')+
    l('#bc6a39',4,'M5-38L8-44')+dot(9,-45,5.5,'#da8444')+
    p(ink,'M3-41Q-1-52 10-52L16-47L10-48L7-43L4-44Z')+
    p(ink,'M4-47Q-2-56-9-47L-16-46Q-8-41-3-46L3-44Z')+
    l(cream,1.8,'M4-48L14-47L18-46')+
    g('translate(19 -3)',p(ink,'M-2-1L3-2L10 2L8 4H-3Z')+l('#64c4b0',2,'M0 0L6 2')+l(cream,1.2,'M-2 4H9'))+
    g('translate(-28 -14) rotate(-60)',p(ink,'M-4-3L2-3L7 1L4 3H-5Z')+l('#65b9a2',1.7,'M-3-1L4 1')+l(cream,1.1,'M-4 3H6'))
  );
  return scene(peaks+track+runner+tuft(24,127,.88)+tuft(218,123,.74)+
    l('#77803c',1.8,'M8 128l22-1m-4 5 15 1m154-3 26-4m-43 9 23-3M44 137h21'));
};
