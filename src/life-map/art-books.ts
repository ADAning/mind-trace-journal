import { atlasArt } from "./art-scenery";

// Three little woodcuts, registered to the same 240 × 144 sheet of paper.
export const bookVignette = (stage: number): string =>  {
  if (!(stage > 0)) return '';
  const pine='#244d48', teal='#28675d', leaf='#79904e', russet='#ad4830', brick='#d96a3d',
    coffee='#603929', gold='#efac49', cream='#fff1c8', ink='#1c3e42',
    hatch='url(#mt-hatch)';
  const p = (d: string, c: string, edge = 'none', w = 1) => `<path d="${d}" fill="${c}" stroke="${edge}" stroke-width="${w}"/>`;
  const l = (d: string, c: string, w = 1) => p(d,'none',c,w);
  const dot = (x: number, y: number, r: number, c: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
  const g = (t: string, shapes: string) => `<g transform="${t}">${shapes}</g>`;
  const many = (n: number, fn: (i: number) => string) => Array.from({length:n},(_,i)=>fn(i)).join('');
  const print = (s: string) => `<g stroke-linejoin="round" stroke-linecap="round">${s}</g>`;
  const ground=l('M21 132L72 134M47 137L132 136M144 137L191 136M163 132L218 131','#84975b',1.8)
    +l('M33 135H42M116 139H139M197 135H209','#c3904b',1.3);
  const sprig = (x: number, y: number, s: number, angle: number) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`,
    p('M0 0Q-10 -10 -3 -20Q4 -12 0 0M3 -12Q6 -29 18 -26Q15 -15 3 -12M0 -21Q-13 -21 -16 -37Q-5 -35 0 -21M-1 -31Q-6 -44 4 -51Q9 -39 -1 -31',teal)
    +p('M0 -2Q1 -14 15 -13Q13 -6 0 -2M-1 -31Q2 -42 12 -40Q10 -32 -1 -31M0 -10Q-13 -11 -17 -20Q-5 -20 0 -10',leaf)
    +l('M0 0Q3 -20 -1 -31L2 -44M0 -21L-10 -31M1 -13L13 -23','#bec177',1.3)
    +dot(9,-29,3.8,brick)+dot(14,-34,3,gold));
  if (stage===1) return print(
    p('M34 126Q81 116 118 127Q140 120 207 124L187 130L111 135L45 130Z','#d4c48a')
    +ground+g('translate(15 -1) scale(1.05)',atlasArt.books)
  );

  if (stage===2) {
    // Rounded bindings with separate ends, foil bands and staggered leaves.
    const book = (x: number, y: number, a: number, c: string, side: string) => g(`translate(${x} ${y}) rotate(${a} 68 10)`,
      p('M5 0L108 0L138 -8L138 12L109 20H5C-3 19 -3 1 5 0Z',side,ink,1.8)
      +p('M5 0H107L104 3Q100 10 108 19L6 19C0 18 -2 5 5 0Z',c)
      +p('M7 1H106L137 -8H32Z',side,ink,1.2)
      +p('M109 3L136 -5Q134 3 136 9L109 17Q104 10 109 3Z',cream)
      +l('M110 7L133 0M112 10L126 6M111 14L135 7','#bd9056',.9)
      +p('M3 11Q12 16 22 15L103 14L107 19H5Z',hatch)
      +l('M5 3H101M6 16H100M11 1Q7 9 11 18M15 1Q12 9 15 18M91 1Q87 10 91 18M97 1Q92 10 97 18','#efbe69',1.1)
      +l('M23 7H65M23 11H46',cream,1.2)+p('M79 5L84 9L79 14L74 9Z',gold));
    const lamp=p('M149 72Q152 62 165 61H180Q197 62 201 72L191 76H158Z',teal,ink,1.9)
      +l('M154 69H194M161 65H186',gold,1.7)
      +l('M174 63Q209 20 154 16',ink,6)+l('M174 63Q207 20 154 16','#cf8c40',2.4)
      +dot(178,59,5,ink)+dot(178,59,2.4,gold)
      +g('rotate(-12 152 23)',
        p('M142 16V9Q146 4 154 8L158 18Z',teal,ink,1.8)
        +p('M118 36Q122 13 149 13Q172 13 178 35L177 38H118Z','#31746a',ink,2)
        +p('M118 36Q146 27 178 35Q164 50 118 36Z',gold,coffee,1.4)
        +p('M124 31Q130 16 148 15Q136 20 135 29Z','#729b77')
        +p('M156 16Q171 18 178 34L163 32Z',hatch)
        +dot(146,38,7,'#ffb13b')+dot(146,37,5.1,'#ffef9f')
        +l('M117 36Q143 29 179 35',ink,2)
        +l('M131 42L125 49M147 48L146 55M159 45L165 51',gold,2));
    return print(ground+sprig(46,114,.89,-33)+sprig(196,123,.69,31)
      +book(59,114,.3,'#9b4732','#893930')
      +book(43,95,-2,teal,'#31584e')
      +book(53,76,1.4,'#c87c35','#b35e2c')
      +p('M181 81L192 78L199 107L192 103L188 111Z',russet,coffee,1)
      +g('translate(26 10) scale(.86)',lamp)+g('translate(20 3) rotate(3 69 44) scale(.62)',atlasArt.books)
      +l('M23 133L37 132M45 129L49 130M194 130L204 128',pine,1.3));
  }

  const fir = (x: number, y: number, s: number, c: string) => g(`translate(${x} ${y}) scale(${s})`,
    p('M0 -80L8 -59L4 -60L13 -44L8 -46L17 -29L11 -31L21 -13L5 -16L5 -2H-4L-4 -16L-19 -12L-11 -28L-16 -27L-8 -44L-12 -42L-5 -59L-8 -58Z',c)
    +p('M0 -72V-17L-18 -14L-9 -28L-13 -29L-5 -46L-9 -44Z',hatch)
    +l('M0 -65L1 -8M0 -49L-5 -42M0 -40L7 -35M0 -33L-10 -25M0 -24L13 -19','#c2bb79',1.3));
  const woods=fir(36,126,1.17,'#63865f')+fir(56,116,1.28,teal)+fir(19,133,.78,pine)
    +fir(191,115,1.12,'#8e9c55')+fir(212,124,1.21,'#406f5f')+fir(224,130,.75,pine)
    +p('M6 132Q22 110 38 116L52 98L104 105L192 104Q219 96 233 132L160 134L105 131Z',leaf)
    +p('M6 132L26 119L50 119L79 134ZM164 132L207 113L229 130Z',hatch);
  const chimney=p('M141 45V16L155 15V44Z',russet,coffee,1.8)
    +p('M142 16H149V44H142Z',brick)+p('M138 12H158V18H138Z',coffee)
    +l('M142 24H153M145 31H152','#eb9d54',1.4)
    +l('M149 8Q161 3 171 8Q180 13 189 7','#b2b499',2);
  const house=p('M48 128V67L89 23L130 63L189 66L188 126L131 132Z','#f4c477',coffee,2)
    +p('M126 65H189L188 126L126 131Z','#b15d36')
    +p('M126 66H189V87L127 97ZM48 69L90 26L126 63L122 74H49Z',hatch)
    +p('M51 73H122V126H52Z','#ffe3a2')
    +l('M49 73V129L126 131L188 126V71M126 67V130M50 119H126M51 77L126 78',pine,3.1)
    +l('M53 125H119M135 127L187 122','#d58d41',2);
  const tile='M88 18L159 25L197 68L129 67Z';
  const roof=p(tile,russet,coffee,2)+p('M91 20L157 27L186 59L123 57Z',brick)
    +p(tile,hatch)+l('M100 31L164 37M110 44L174 49M123 57L185 60','#8b382b',1.7)
    +many(7,i=>l(`M${96+i*9} ${21+i}l8 9m2 3 8 9m3 4 8 9`,'#f1a250',1.2))
    +p('M38 68L86 13L96 16L137 68L127 73L89 28L48 75Z',coffee,pine,1.5)
    +p('M38 68L86 13L96 16L137 68L130 66L89 22L48 69Z','#df6937')
    +l('M39 66L86 13L159 22L197 67M49 71L90 25L127 70',gold,2.2)
    +l('M129 69L196 70',ink,3.4)
    +dot(89,52,10,pine)+dot(89,52,7.6,'#ffbc54')
    +l('M89 45V59M82 52H96',coffee,1.6)+l('M83 47L87 46',cream,1.4);
  const shelves = (x: number, y: number, count: number) => g(`translate(${x} ${y})`,
    many(count,i=>{
      const h=[9,12,10,8,11,12,8][i%7], color=[cream,'#cf5930','#7eaa85',gold,'#dad996',brick][i%6];
      return p(`M${i*4} 0v-${h}h3.3v${h}Z`,color)+l(`M${i*4} -3h3`,coffee,.65);
    }));
  const shop=p('M55 80H95V119H55Z',ink)+shelves(58,99,9)+shelves(58,115,9)
    +l('M57 100H94M57 116H95',gold,1.8)
    +p('M98 81H120V129H98Z',teal,ink,2)+p('M102 85H116V105H102Z',gold,ink,1.3)
    +l('M109 86V103M102 94H116M103 123V111H115V123',cream,1.4)+dot(115,109,1.8,gold)
    +p('M94 128H124L127 134H90Z',pine)+l('M93 131H126','#c9ae71',1.7)
    +p('M47 85L53 72H121L125 86Z',teal,ink,1.7)
    +many(5,i=>p(`M${55+i*14} 73h7l-1 12q-4 6 -8 0Z`,cream))
    +l('M51 71H121',pine,2.5);
  const pane=p('M133 79L182 80L181 119L133 123Z',pine,ink,2)
    +p('M136 82L179 83V115L136 119Z','#ee903c')
    +p('M142 82L177 83L176 110L137 114Z','#ffcb5c')
    +p('M136 83H150L136 102ZM179 84L170 86L179 101Z',russet)
    +l('M157 82V92',ink,1.8)+dot(157,99,6,'#ffef9f')
    +p('M146 98Q149 88 157 89Q165 88 168 98Z',teal,ink,1.3)
    +l('M147 99H167',cream,1.7)+p('M136 107H179V116L136 119Z',pine)
    +shelves(137,117,6)+shelves(163,116,4)
    +l('M144 82V118M170 82V117M136 105H180',coffee,1.6)
    +l('M130 123L184 119',gold,2.1);
  const sign=l('M188 78H217V82M193 78L188 86M199 79V86M214 79V86',ink,2.2)
    +p('M192 85H221V107H192Z',pine,coffee,1.3)
    +p('M196 90Q201 89 206 93Q212 89 217 90V101Q212 100 206 103Q201 100 196 101Z',cream)
    +l('M206 93V103',brick,1.5)+l('M193 86H220M194 106H219',gold,1);
  return print(woods+chimney+house+roof+shop+pane+sign
    +sprig(45,133,.77,-17)+sprig(32,132,.51,21)+sprig(193,130,.57,25)
    +p('M42 117H58L55 132H45Z',brick,coffee,1.3)
    +l('M43 121H57',gold,2)+ground
    +l('M16 130L31 129M74 133H85M153 132L176 130M208 128L220 130',pine,1.7));
};
