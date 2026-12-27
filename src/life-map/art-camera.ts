// A silver rangefinder, the first two prints, then a darkroom on the banks of the river.
export const cameraVignette = (stage: number): string =>  {
  if (!(stage > 0)) return '';
  const dark='#142f37', ink='#1c4245', teal='#28605c', sea='#549187', pale='#a6c4ac',
    chalk='#ffefc9', bone='#fbecd0', silver='#d4d7bb', iron='#829991', gold='#efac45',
    red='#c4502f', brick='#8a402c', olive='#929651', honey='#f4cb82';
  const repeat = (count: number, draw: (i: number) => string) => Array.from({length:count}, (_,i) => draw(i)).join('');
  const g = (x: number, y: number, s: number, body: string, r = 0) => '<g transform="translate('+x+' '+y+') rotate('+r+') scale('+s+')">'+body+'</g>';
  const p = (d: string, fill: string, edge = '', w = 1) => '<path d="'+d+'" fill="'+fill+'"'+(edge?' stroke="'+edge+'" stroke-width="'+w+'"':'')+'/>';
  const l = (d: string, c: string, w = 1) => p(d,'none',c,w);
  const c = (x: number, y: number, r: number, f: string, edge = '', w = 1) => '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+f+'"'+(edge?' stroke="'+edge+'" stroke-width="'+w+'"':'')+'/>';
  const cut = (d: string, color = chalk) => l(d,color,1.3);
  const ground = (x: number, s: number) => g(x,137,s,
    p('M-100 -2L-72 -7L-29 -6L-16 -9L41 -8L67 -6L98 -2L77 -1L46 1L12 0L-31 2L-68 1Z','#b9ac79')+
    l('M-86 -3L-55 -4M-65 -1L4 -2M-22 0L19 -1M23 -3L71 -4M52 0L89 -1',olive,1.4)+
    cut('M-24 0L-3 -1M-69 -3L-50 -4M25 -1H47M65 -2H75'));
  function camera(strap: boolean) {
    const loop = 'M5 38C-21 49 -38 87 -19 96C-9 101 -1 89 0 74M139 37C163 43 171 87 154 94Q145 98 139 88';
    const dial = (x: number) => g(x,9,1,
      p('M0 5V-2L3 -5H24L27 -2V6Z',iron,dark,1.9)+
      l('M3 -3H24',chalk,2)+repeat(7,i=>l('M'+(3+i*3.4)+' 0v5',ink,1.4)));
    const silhouette='M0 20Q1 14 7 14L47 13L55 7L97 7L106 14L137 14Q144 15 145 22V89Q145 96 138 97L8 97Q0 96 0 90Z';
    const grip='M3 39L141 38V86L3 87Z';
    return (strap ? l(loop,dark,9)+l(loop,red,5.6)+l('M-6 53Q-27 79 -20 89M151 52Q164 80 153 89',honey,1.5) : '')+
      dial(10)+dial(111)+p('M42 14V8H58V14ZM61 8V2H86V9Z',silver,dark,2)+
      p(silhouette,dark,dark,3)+p('M2 25L8 16L48 15L56 9L97 9L106 16H137L141 23V39H3V91L9 94H137L141 91V83L4 86Z',silver)+
      p('M3 23L8 16H49L57 9H97L102 15L135 17L139 21H106L96 15L60 14L53 20Z',chalk)+
      p('M5 88L143 83V92L137 95L8 94Z',iron)+l('M6 91L134 89',chalk,2.4)+
      p(grip,ink,dark,2)+p(grip,'url(#mt-hatch)')+
      p('M7 43L30 42V84L7 85ZM124 41H139V83H124Z',teal)+
      repeat(6,i=>l('M8 '+(47+i*6)+'l16 -4M129 '+(46+i*6)+'l9 -2',ink,1.8))+
      l('M4 39L141 38M31 43V82',dark,2)+cut('M4 37H43M120 36H140M7 45V75M136 22V32')+
      p('M10 23H32V34H10ZM48 23H57V31H48ZM108 22H132V33H108Z',ink,dark,1.4)+
      p('M13 25H27L16 32H13ZM111 24H128L118 31H111Z',sea)+cut('M16 26H21M113 25H119M52 24V28')+
      c(39,28,3.8,red)+c(38,27,1,chalk)+c(19,54,5.1,dark)+c(19,53,3.4,gold)+
      l('M14 62L20 72M115 73L126 53',silver,2.7)+
      p('M-3 40L-2 33H4V44H-3ZM140 31H148L147 43H140Z',iron,dark,2)+
      g(78,60,1,
        c(2,2,41,dark)+c(0,0,39.6,silver,dark,2.6)+c(0,0,35,ink,dark,2.2)+
        repeat(30,i=>g(0,0,1,l('M0 -34V-31.2',i%5===0?gold:iron,i%5===0?2.3:1.15),i*12))+
        c(0,0,29,dark,honey,1.4)+c(0,0,25.8,sea,dark,1.3)+
        repeat(6,i=>g(0,0,1,p('M-3 -25Q11 -25 19 -16L6 -11L-13 0Z',i%2===0?teal:ink),i*60))+
        c(0,0,15,dark,'#72a99d',1.8)+c(-7,-8,6.6,bone)+c(3,-13,2.1,honey)+
        l('M10 19Q20 14 21 4M12 13L16 9','#92bdaf',2.4)+
        l('M-34 7Q-37 -12 -24 -25M31 19Q26 29 13 34',chalk,1.7)
      );
  }
  function print(kind: number) {
    const sheet=p('M0 1L65 0L64 68L0 68Z',bone,'#876544',1.6)+
      p('M4 5L61 4V56H4Z',kind===1?'#e7b970':'#f6ce89')+l('M4 59H60M5 64H26','#dfc99e',1);
    const bridge=c(43,18,10,'#dc592d')+cut('M31 15H54M44 21H59')+
      p('M4 37V27L15 17L24 25L34 20L47 30L61 19V41Z','#739b85')+
      p('M4 35L15 24L28 32L42 25L51 34L61 28V56H4Z',teal)+
      p('M4 42L61 38V56H4Z','#74aba0')+
      p('M4 37Q29 13 61 36V46H47Q34 25 21 46H4Z',ink)+
      p('M4 36Q29 16 61 35V41H50Q33 22 17 42H4Z',red)+
      l('M4 35Q29 14 61 34',chalk,2.2)+
      l('M4 32Q28 10 61 31M13 26V30M28 22V25M42 22V25M54 27V31',brick,1.5)+
      cut('M22 48H40M32 52H51M7 50H17M17 54H31')+p('M4 45L15 42L18 47L4 48ZM48 46L61 40V48Z',olive);
    const mountain=c(19,17,8,red)+p('M4 39L19 22L24 23L40 9L61 32V48H4Z',teal)+
      p('M19 23L24 23L40 9L51 21L41 17L40 23L36 18L25 29L27 24L15 33Z',chalk)+
      p('M4 35L17 30L30 35L44 25L61 23V56H4Z',olive)+
      p('M4 40Q22 38 41 45L61 41V56H4Z',sea)+p('M5 52L10 32L16 52ZM17 55L24 26L30 55ZM47 53L54 33L60 53Z',ink)+
      cut('M28 47H43M36 50H49M29 52H35M7 16H23');
    const flowers=p('M4 5H61V56H4Z',teal)+l('M35 55L23 14M26 50L44 21M25 51L14 34',honey,2)+
      repeat(3,i=>g([19,43,17][i],[20,25,39][i],i===2?.7:1,repeat(6,j=>g(0,0,1,c(0,-7,4.7,i?gold:'#f5e1ad'),j*60))+c(0,0,4,brick)));
    return sheet+(kind===0?bridge:kind===1?mountain:flowers);
  }
  function leaf(x: number,y: number,s: number,r: number,color: string) {
    return g(x,y,s,p('M0 0Q-12 -17 1 -34Q14 -17 0 0Z',color,ink,.9)+cut('M0 -2L1 -28M1 -9L6 -18M0 -15L-4 -21'),r);
  }
  function studio() {
    const roof='M69 50L99 13L188 11L216 48L217 54L68 55Z';
    const posts = 'M92 55V126M119 55V127M193 54V125M154 55V109M130 94H187';
    const peg = (x: number, y: number, r: number, i: number) => g(x,y,.435,print(i)+p('M26 -9H35V10L27 11Z',gold,brick,2)+l('M30 -8V4',chalk,2),r);
    const legs='M43 134L72 81L104 136M73 80L76 127';
    return c(42,34,21,'#e68b43')+cut('M18 29H61M34 38H69M24 43H56')+
      l('M12 16Q17 15 20 20Q22 15 26 15M47 6Q52 5 54 9Q56 5 60 6',teal,1.6)+
      p('M6 87L31 52L40 56L66 32L94 57L128 40L150 62L210 49L232 94L193 100L12 99Z',pale)+
      p('M18 78L38 64L61 58L66 41L87 62L103 69L18 110Z',sea)+
      p('M7 120Q32 95 69 102L82 81L213 80L230 126L216 134L30 134Z',olive)+ground(119,1.13)+
      p('M81 49L202 45L204 126L81 129Z','#e7bf7c',ink,2.7)+
      p('M82 57L199 53L201 62L86 67Z','#ad6b3f')+
      p('M91 57H118V125H91Z',teal,ink,2)+p('M124 59H192V111H124Z','#699f92',ink,3)+
      p('M128 62H150L128 94ZM143 98L176 63H186L156 98Z','#a7bc9a')+
      l(posts,brick,4)+l('M126 109H196M121 126H202M109 129H194',ink,3)+
      cut('M124 114H192M125 120H196M90 59V116M154 61V107')+
      p(roof,red,brick,2.7)+p(roof,'url(#mt-hatch)')+
      repeat(10,i=>l('M'+(99+i*9.5)+' 15L'+(76+i*14.5)+' 46','#f28c4c',1.9))+
      p('M70 46L215 43L217 53L69 56Z',brick)+
      l('M70 47L214 44M100 13L188 11',honey,2.5)+l('M68 55L217 52',ink,2.7)+
      p('M155 15L167 3L181 16V35H154Z',chalk,brick,2)+
      p('M151 17L167 2L184 17L179 18L167 7L154 19Z',ink)+p('M161 33V19H174V33Z',teal)+cut('M167 19V32')+
      l('M89 51Q143 79 209 48',ink,1.8)+peg(102,57,9,2)+peg(139,64,-4,0)+peg(172,61,-10,1)+
      p('M90 125H119L122 131H87Z',honey,brick,1.6)+
      leaf(28,127,.77,-55,teal)+leaf(28,129,1.25,-15,ink)+leaf(29,128,.78,23,olive)+
      leaf(206,111,1.27,29,teal)+leaf(205,113,1.12,-32,olive)+leaf(207,109,.88,-4,ink)+
      leaf(209,112,.77,62,olive)+leaf(203,114,.89,-59,teal)+
      p('M193 106L222 105L217 132L199 132Z',red,brick,2)+p('M208 109L220 108L216 131H210Z',brick)+
      l('M193 107L222 106',honey,3)+cut('M199 113L201 126')+
      l(legs,dark,6.5)+l(legs,'#c47136',3.3)+l('M44 133L68 88M78 88L101 133',honey,1.2)+
      l('M53 114L75 106L92 115M41 136H46M101 137H107M74 128H78',ink,3.1)+
      p('M58 82H86V89H58Z',dark)+g(27,30,.574,camera(false),-2);
  }
  let scene;
  if(stage===1) {
    scene=ground(119,.91)+g(37,27,1.09,camera(true),-3);
  } else if(stage===2) {
    scene=ground(121,1.08)+g(85,28,1.24,print(1),-13)+g(152,19,1.19,print(0),11)+
      g(31,58,.81,camera(true),-4)+leaf(183,133,.77,-42,teal)+leaf(185,133,1,7,olive)+leaf(188,133,.97,54,teal);
  } else scene=studio();
  return '<g stroke-linecap="round" stroke-linejoin="round">'+scene+'</g>';
};
