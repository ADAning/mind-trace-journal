// Three more miniature woodcuts. All paths and colors are local to these plates.
import { woodcuts } from "./art-scenery";

const ink = "#163d43", teal = "#276361", bay = "#5b968b", glass = "#9bc7b8", olive = "#8d9956",
  cream = "#fff0cf", sand = "#e6c08a", sun = "#f1aa45", orange = "#df6535", brick = "#a8462b",
  bark = "#673c2c", shade = "#35554c", day = "#fcdb9a";
const p = (d: string, fill: string, edge = "none", width = 1) =>
  `<path d="${d}" fill="${fill}" stroke="${edge}" stroke-width="${width}"/>`;
const l = (d: string, color: string, width = 1.6) => p(d, "none", color, width);
const c = (x: number, y: number, r: number, fill: string, edge = "none", w = 1) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${edge}" stroke-width="${w}"/>`;
const g = (x: number, y: number, s: number, content: string, angle = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${s})">${content}</g>`;
const repeat = (count: number, draw: (i: number) => string) => Array.from({length: count}, (_, i) => draw(i)).join("");
const ground = p("M16 133L58 128L152 126L223 131L202 135L102 138L57 136Z", "#c7b77e") +
  l("M23 135H63M51 132L110 131M169 136L216 134M126 137H152", olive) +
  l("M69 136L91 135M167 132H194", cream);
function spruce(x: number, y: number, scale: number, color: string) {
  return g(x, y, scale, p("M0 -59L-9 -38L-6 -40L-14 -28L-7 -29L-17 -14L-9 -16L-21 -3L-2 -7V0H2V-7L20 -3L11 -16L17 -14L8 -30L13 -28L5 -41L9 -39Z", color) +
    l("M0 -47V-7M-8 -20L0 -25L9 -21M-5 -32L0 -36L4 -33M0 -17L12 -11", "#c4bb7c", 1.4));
}
function pot(x: number, y: number, scale: number) {
  return g(x,y,scale,
    repeat(7, i => g(0,-20,1 - Math.abs(i-3)*.09,
      p("M0 0Q-16 -18 0 -42Q14 -22 0 0Z", [olive,teal,bay][i%3], ink, 1) +
      l("M0 -3V-31M0 -13L4 -22M0 -20L-4 -25", sand, 1.25), (i-3)*23)) +
    p("M-15 -21H14L10 0H-9Z", brick, bark, 2) + p("M-11 -18H4L1 -2H-8Z", orange) +
    l("M-16 -21H16", sun, 4) + l("M-10 -15L-8 -6", cream));
}

// The same enamel-red estate car is recognizable on both winding roads.
function wagon(x: number, y: number, scale: number, bags: boolean) {
  const wheel = c(0,0,17,ink) + c(0,0,11.3,cream,shade,1.5) + c(0,0,7.5,bay,ink,1.4) +
    c(-1,-1,3.9,ink) + l("M-12 -6Q-8 -14 2 -13M6 9L10 5",glass);
  const luggage = l("M53 2V-7H111V1M48 -7H118",ink,3) +
    p("M56 -9V-21Q56 -25 62 -25L78 -24V-9Z", sun,bark,2) +
    p("M80 -9V-19L107 -21L111 -9Z",teal,ink,2) +
    l("M62 -24V-10M73 -24V-10M87 -19V-10M101 -20V-11",cream,2) + l("M89 -21V-24H97V-21",ink,2);
  return g(x,y,scale,
    (bags ? luggage : "") +
    p("M2 49L8 14Q9 4 24 3L90 0Q105 -1 113 6L137 28L169 34Q180 37 181 48L179 67L2 69Z",brick,ink,3.5) +
    p("M5 38L11 10Q13 5 31 5L97 3Q104 3 111 9L133 30L172 37L178 44V52L5 55Z",orange) +
    p("M8 13L14 5Q15 1 26 1L97 -1Q103 -1 112 7L47 8L24 10Z",cream,ink,2.3) +
    p("M15 14L46 12L45 32L10 33ZM52 12L80 11L81 31L51 32ZM87 11L105 10L126 30H88Z",teal,ink,2.7) +
    p("M18 15H33L19 31H13ZM54 14L70 13L54 29ZM90 13L102 12L118 27L96 26Z",glass) +
    l("M13 36L135 33L171 39M12 12L109 8M93 16L102 15",cream,2.2) +
    l("M48 37L49 60H84V36M90 60H119L125 36M109 42H118M68 42H76",bark,1.7) +
    l("M54 56L75 56M92 56H110M139 39L159 42",sun,2.4) +
    p("M2 47L12 46V55H2ZM170 49H182V59H171Z",cream,ink,1.9) +
    l("M0 66H15M165 65H183",ink,7) + l("M0 65H14M167 64H183",sand,3) +
    l("M14 65C15 39 55 36 55 65M122 65C125 39 164 38 165 64",ink,4) +
    g(35,66,1,wheel) + g(144,65,1,wheel), -2);
}
export function carVignette(stage: number): string {
  if (stage === 1) return ground + wagon(28,50,1.03,false);
  const far = stage === 3;
  const sky = far ? woodcuts.feature("hills",120,111,1.39)
    : c(171,42,27,"#eb8850") + l("M132 37H194M153 46H206M170 50H198",cream,2) +
      p("M26 89L55 55L74 65L120 28L163 61L194 53L224 89Z","#7eaa96") +
      p("M44 89L123 29L101 58L119 52L76 90Z",teal);
  const road = far ? "M137 77C115 86 226 87 213 102C198 119 117 105 112 134L28 133C32 100 188 113 194 100C197 91 112 89 137 77Z"
    : "M111 54C47 78 196 75 195 96C196 117 108 103 88 134L20 132C66 91 171 111 177 97C187 82 40 79 111 54Z";
  return sky + ground + p("M12 116L69 82L112 89L158 74L217 89L234 126L144 133L23 131Z",olive) +
    p(road,shade,ink,1.4) +
    l(far ? "M63 127L82 119M102 115L120 114M148 112L162 110M184 107L197 104M200 97L192 94" :
      "M113 56L104 62M110 72L122 75M134 78L146 80M164 84L178 88M172 104L151 107M130 110L103 113M82 119L62 124", day,2.6) +
    spruce(32,115,1.02,teal) + spruce(51,105,1.24,ink) + spruce(19,122,.67,bay) +
    spruce(212,99,.91,teal) + spruce(224,110,.58,shade) +
    (far ? l("M183 92V130",bark,3.7) + p("M168 94H196L205 100L197 107H168Z",sun,bark,2) +
      l("M176 100H195L191 97M195 100L191 103",ink,1.9) + wagon(45,76,.69,true) :
      wagon(57,84,.6,false));
}

function monitor(x: number, y: number, scale: number, editor: boolean) {
  const lines = repeat(7,i => {
    const x = 46 + [0,7,14,7,0,7,0][i];
    const y = 21 + i*6.4;
    const width = [32,20,46,32,26,37,17][i];
    return l("M" + x + " " + y + "h" + width,[sun,glass,cream,"#ec835d"][i%4],3.2) +
      l("M" + (x+width+6) + " " + y + "h" + (i%3?9:18),bay,2);
  });
  return g(x,y,scale,p("M59 77L87 78L92 94H55Z",ink) + l("M42 94H103",shade,5) +
    p("M5 7Q5 1 11 1H139Q145 1 145 7V75Q145 82 138 82H11Q5 82 5 77Z",sand,ink,3.2) +
    p("M8 8L12 4H139L142 6V76H9Z",cream) +
    p("M14 10H136V69H14Z",ink) +
    (editor ? p("M14 10H136V16H14ZM14 16H37V69H14Z","#295656") +
      c(19,13,1.5,orange) + c(24,13,1.5,sun) + c(29,13,1.5,glass) +
      l("M19 25H32M22 31H29M19 40H32M22 46H31M22 52H28",glass,1.7) + lines :
      p("M17 14H133V66H17Z",bay) + c(99,34,14,sun) +
      p("M17 53L50 23L79 45L96 37L133 60V66H17Z",teal) + p("M32 46L50 23L61 33L49 30Z",cream) +
      p("M17 59L59 49L82 54L113 45L133 51V66H17Z",ink) + l("M32 57L75 61M87 58H121",glass)) +
    c(75,75,2.4,teal) + p("M23 99H111L122 113H13Z",sand,ink,2) +
    l("M28 103L110 104M24 108H115",shade,1.8) +
    repeat(11,i=>l("M"+(30+i*7)+" 102v7",cream,1.5)) +
    p("M134 102Q146 98 152 109L147 113H132Q127 109 134 102Z",cream,ink,2));
}

export function codeVignette(stage: number): string {
  if (stage===1) return ground + g(37,18,1.04,monitor(0,0,1,false),-1.5);
  const studio = stage === 3;
  const window = p("M25 16H159V101H25Z",sand,bark,3) + p("M31 22H152V96H31Z","#265265") +
    c(63,45,15,day)+c(69,39,12,"#265265") +
    l("M45 32h1M120 37h2M132 48h1M90 37h2M76 52h1",cream,3) +
    p("M31 81L54 58L92 80L108 58L152 77V95H31Z",bay) +
    p("M31 91L69 67L99 83L152 63V96H31Z",ink) +
    l("M86 19V95M28 62H155",bark,4) + l("M89 20V55M32 65H85",day,2);
  const light = l("M193 9L194 31",ink,3.5) + c(193,46,11,sun) + c(193,46,7,cream) +
    p("M168 44Q172 23 193 24Q213 24 220 44Z",orange,bark,2.5)+l("M172 44H217",day,3.2) +
    l("M181 52L177 59M194 57V64M206 53L210 60",sun,2.8);
  return ground + (studio ? window + light : "") +
    p("M13 108L221 105L230 129H8Z",brick,bark,2.4) + p("M14 107L221 105L224 121L12 124Z","#cf8541") +
    l("M21 116L53 115M181 118L211 117M53 127H174",day,1.8) +
    (studio ? pot(35,116,.94) : "") +
    monitor(studio ? 50 : 29,studio ? 25 : 8,studio ? .84 : 1,true) +
    p("M182 89H207L205 115H185Z",teal,ink,2) + l("M208 93Q224 90 219 102Q218 107 205 106",ink,3) +
    l("M184 91H205M188 97V108",cream,2.4) +
    l("M190 83C180 75 197 73 191 65M199 82Q205 77 201 72",bay,2);
}

function cup(x: number, y: number, scale: number, steam: boolean) {
  return g(x, y, scale,
    p("M-11 56Q31 45 106 53Q128 58 90 67Q26 78 -11 62Z",sand,bark,2) +
    l("M3 60Q52 73 103 58",cream,3.4) +
    l("M87 15C123 1 125 42 82 44",ink,12) + l("M89 15C122 2 123 40 81 44",bay,6) +
    p("M0 9Q1 40 21 53L26 60H69L72 54Q92 44 96 9Z",teal,ink,2.8) +
    p("M6 15L53 18Q48 45 62 56H30Q14 43 6 15Z",bay) +
    p("M0 10C-3 -4 96 -5 96 9C96 22 0 24 0 10Z",cream,ink,2.4) +
    p("M8 11Q41 -2 88 11Q55 21 8 11Z",bark) + l("M22 11Q51 4 74 11",sun,1.8) +
    l("M11 22Q15 39 24 45M28 56H60",cream,2.6) +
    l("M30 29L38 39L46 29L54 39L62 29L70 38L78 29",day,2.7) +
    (steam ? l("M27 -5C10 -19 44 -24 31 -36M46 -7C24 -24 66 -27 49 -47M65 -6Q58 -15 69 -24",bay,3) : ""));
}

export function coffeeVignette(stage: number): string {
  if (stage === 1) return ground + cup(56,52,1.21,true);
  if (stage === 2) {
    const kettle = l("M37 59C-2 33 -5 96 39 102",ink,10) +
      l("M35 59C0 41 5 91 33 100",sand,2) +
      p("M85 106Q112 108 122 68Q131 38 160 52L156 56Q136 48 131 76Q127 111 95 122Z",sun,bark,2.3) +
      p("M27 120Q18 111 26 94L39 51Q67 43 89 52L104 100Q110 123 92 126H40Z",brick,bark,3) +
      p("M30 111L42 56H86L98 105Q101 115 81 116L37 117Z",orange) +
      p("M49 58H71L69 112H38Z","#e88e41") +
      p("M30 51Q62 37 95 50L94 56H33Z",teal,ink,2.3) + c(62,41,6.6,ink) +
      l("M46 64L38 99M35 118H88M37 51H87",day,2.6) +
      repeat(5,i=>l("M"+(77+3*i)+" 109l-3 -14",brick,1.25));
    return ground + kettle + cup(140,87,.61,false) +
      p("M139 65H199L187 88H152Z",cream,ink,2.5) + l("M136 65H202M149 89H191",teal,4) +
      l("M149 70L155 83M159 70L163 83M170 70V83M183 70L178 83",sand,2.5) +
      l("M158 54Q162 56 162 62",bark,2.7) +
      l("M160 42Q151 36 164 27T166 11M179 46C164 35 194 31 181 19",bay,2.4);
  }
  const awning = repeat(11,i => {
    const a = 48+i*12, b = 30+i*15;
    return p(`M${a} 35h12L${b+15} 62v4q-7 11 -15 0v-4Z`,i%2 ? cream : orange,brick,1);
  });
  return ground + p("M44 24L186 20V128H43Z",sand,bark,3) +
    p("M51 74H134V111H51Z",ink) + p("M55 78H128V106H55Z",teal) +
    p("M55 78H88L58 106H55ZM96 78H102L74 106H67Z",bay) +
    l("M81 76V111M108 76V111",bark,3) + l("M49 113H136M46 126H187",brick,4) +
    p("M143 66H181V126H143Z",teal,bark,2) + p("M148 70H176V103H148Z",day) +
    l("M162 70V103M148 85H176M148 110H176",bark,2) + c(150,115,2.4,sun) +
    p("M40 19L190 16V36H40Z",teal,ink,2.6) + l("M45 23L183 21",glass,2.4) +
    awning + l("M30 62H195",brick,2) +
    c(114,25,22,ink,bark,2) + c(114,25,19,sun) + g(96,21,.34,cup(0,0,1,true)) +
    l("M62 74V84M122 74V84",ink,2) + c(62,86,5,sun) + c(122,86,5,sun) +
    l("M74 131L80 110L87 131M98 132L105 110L112 132",ink,3) +
    l("M71 109H89M96 109H114",brick,6) + l("M72 107H88M97 107H113",day,2.4) +
    pot(35,133,.97) + pot(202,131,1.14);
}
