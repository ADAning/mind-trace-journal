// Small, two-pass illustrations for the journal. All coordinates are in the same 200 × 144 print.
const paper = "#fff2d8";
const blue = "#183e48";
const pine = "#1e5553";
const orange = "#df5934";
const brown = "#582e29";
const hatch = "url(#mt-hatch)";
const chalk = "url(#mt-chalk)";
const path = (color: string, d: string, attrs = "") => `<path fill="${color}" d="${d}" ${attrs}/>`;
const line = (color: string, width: number, d: string, attrs = "") => path("none", d, `stroke="${color}" stroke-width="${width}" ${attrs}`);
const dot = (color: string, x: number, y: number, r: number) => `<circle fill="${color}" cx="${x}" cy="${y}" r="${r}"/>`;
const group = (transform: string, art: string) => `<g transform="${transform}">${art}</g>`;
const repeat = (n: number, draw: (index: number) => string) => Array.from({length: n}, (_, i) => draw(i)).join("");
const fill = (color: string) => path(color, "M0 0H200V144H0Z");
const defs = `<defs>
  <pattern id="mt-hatch" patternUnits="userSpaceOnUse" width="7" height="7">
    <path d="M-1 1L1 -1M-1 4L4 -1M-1 8L8 -1M2 8L8 2M5 9L9 5" stroke="#213634" stroke-opacity=".27" stroke-width=".52"/>
  </pattern>
  <pattern id="mt-chalk" patternUnits="userSpaceOnUse" width="6" height="6">
    <path d="M-1 5L1 7M-1 2L4 7M-1 -1L7 7M2 -1L7 4M5 -1L7 1" stroke="#fff1c7" stroke-opacity=".45" stroke-width=".6"/>
  </pattern>
  <filter id="mt-paper" filterUnits="userSpaceOnUse" x="0" y="0" width="200" height="144" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency=".67" numOctaves="2" seed="34"/>
    <feColorMatrix values="1.8 0 0 0 -.34  1.8 0 0 0 -.36  1.8 0 0 0 -.4  0 0 0 0 .14"/>
  </filter>
</defs>`;
const grain = '<rect width="200" height="144" filter="url(#mt-paper)"/>';
const fir = (x: number, y: number, scale: number, color: string) => group(`translate(${x} ${y}) scale(${scale})`,
  path(color,"M0 -40L2 -30L1 -30L5 -23L3 -24L7 -16L4 -17L9 -10L6 -11L11 -4L1 -6L1 0H-1L-1 -6L-10 -4L-5 -11L-8 -10L-4 -17L-6 -16L-3 -24L-4 -23Z")
  + line("#ffde99",.55,"M0 -30L0 -7M0 -13L-6 -8M0 -20L-4 -16M0 -24L2 -21M0 -17L4 -14M0 -10L6 -7",'opacity=".48"'));

// The river view is printed again, in miniature, on the postcard.
function river(mini = false) {
  const wall = "M-3 91Q48 57 101 57Q149 56 204 90L203 111L147 106C142 60 73 56 60 105L-4 114Z";
  const water = "M0 88Q77 84 200 87V144H0Z";
  const land = "M0 116Q24 114 37 124L58 127L53 131L76 135L87 144H0ZM154 143L174 136L167 134L192 128L182 127L200 123V144Z";
  return fill("#fbe5ba")
    + path("#f9c38b","M0 28L37 26L29 29L84 32L64 34L109 42L200 33V74H0Z")
    + dot("#ed653b",132,32,22)
    + path("#fdf0cd","M0 15L30 14L25 16Q40 14 51 19L75 21L61 22L85 25L30 24L17 22L0 24ZM107 41L141 39L129 37L167 34L179 29L200 30V43L155 45L161 42Z")
    + line("#e89a66",.7,"M95 17L112 16M34 29L61 30M74 38L100 40M166 24L186 22M130 47L159 46")
    + path("#98b4ae","M0 58L38 42L45 44L57 38L85 53L97 50L110 56L130 49L140 51L170 39L197 46L200 42V83L0 84Z")
    + path("#648f8e","M0 54L23 61L51 49L64 54L72 52L104 69L142 56L155 58L193 43L200 45V88H0Z")
    + path(hatch,"M99 65L145 51L140 60L200 44V80H100Z")
    + path("#385f5a","M0 54L24 53L45 63L53 70L77 74L95 82L107 86L122 81L141 79L158 70L174 71L200 55V93H0Z")
    + fir(49,75,.61,"#52756b") + fir(61,77,.42,"#3a7068") + fir(155,75,.54,pine)
    + path("#b4b866","M0 68Q10 53 23 60Q26 52 39 58L45 70L53 75L0 95ZM135 78Q146 67 156 73Q166 57 181 70L200 65V95L114 90Z")
    + path("#75b4ad", water)
    + path("#ffdf9a","M77 87L149 86L130 89L137 91L111 92L129 94L98 98L115 99L86 103L93 99L82 98L102 95L93 92L108 90Z")
    + path("#336e70","M0 104L63 100L76 105L68 106L87 109L72 111L91 116L74 115L87 120L51 114L25 119L0 115ZM123 104L151 98L200 97V121L174 122L163 118L127 120L141 115L117 116L138 111L120 109L137 108Z")
    + path("#487f7e","M31 132L72 123L105 126L101 129L141 128L131 131L159 133L159 135L107 136L110 140L65 138Z")
    + line("#f5df9b",1.3,"M68 103L80 103M110 100L132 99M95 108L116 106M83 113H104M97 118L123 119M112 124L145 122M71 126L91 127M123 139H148")
    + line("#235c60",.9,"M83 94H91M97 101L104 100M109 110L122 109M79 120L93 121M95 132L126 133M141 128L171 127M75 142L111 143")
    + path("#395652","M-4 88Q100 20 205 89V110L137 105C130 68 74 67 60 106L-4 112Z")
    + path("#945339","M96 70C130 66 144 90 147 106L137 106Q132 81 103 77Z")
    + path(chalk,"M96 70C130 66 144 90 147 106L137 106Q132 81 103 77Z")
    + path("#e5aa68",wall) + path(hatch,"M0 97L49 80L38 98L56 95L50 104L0 114ZM146 72L197 92L200 109L152 101Z")
    + path("#fce0a0","M50 104C61 45 144 46 157 105L148 106C137 58 71 58 59 106Z")
    + line("#925132",1.1,"M53 95L61 98M58 84L65 89M65 76L71 83M75 70L79 77M87 65L89 73M98 63L100 71M113 64L111 72M125 68L122 75M137 75L132 81M145 85L139 89M152 94L144 97")
    + line("#82462a",1.1,"M51 104C62 46 144 46 157 105M59 105C71 58 137 58 148 106")
    + line("#ac7044",.85,"M13 88L28 83L30 88M39 81L59 75M44 80L46 84M49 94L35 97M171 84L153 77L150 82M157 92L169 93L171 89M160 103L162 98L176 100M21 100L43 96M40 87L55 82M163 87L179 93")
    + line("#754b35",2.4,"M0 91Q97 26 201 89")
    + line("#ffe2a4",4.3,"M0 87Q97 22 201 85")
    + line("#a86238",.86,"M0 85Q97 20 201 83M46 62L48 67M59 57L61 63M77 54L78 58M93 52L93 57M108 52L108 57M125 54L124 59M140 58L138 62M154 62L152 68")
    + fir(22,95,1.98,pine) + fir(36,91,1.22,"#37685c")
    + fir(3,96,1.63,blue) + fir(198,91,1.63,pine)
    + path("#cc6236","M151 94L149 84L154 80Q149 70 159 68Q157 58 166 58Q169 45 177 52Q188 46 187 61Q198 62 194 76L200 79V100Z")
    + path("#ed953e","M149 81Q150 69 157 70L157 63L166 56Q170 49 176 55L178 61L172 61L174 68L167 65L163 73L158 74L156 81Z")
    + line("#653d33",1.6,"M172 99L174 62M173 83L159 72M174 74L184 62M173 90L188 79M170 81L167 70")
    + path(pine,"M0 73L14 82L18 75L24 87L30 85L38 89L48 88L46 94L60 97L57 101L65 104L52 106L70 110L0 116ZM139 101L149 99L155 94L164 92L168 88L179 93L187 85L195 84L200 78V109L146 108L158 105Z")
    + path("#a3a74f","M0 97L9 88L23 89L28 95L34 93L50 99L39 102L47 104L0 107ZM168 98L180 91L191 93L200 86V102L164 103Z")
    + line("#e8b456",1.2,"M11 92L24 93M30 98L38 99M151 104L185 104M44 107L57 108M187 100H200")
    + path(blue,land) + path(chalk,land)
    + line(pine,1.5,"M33 134L24 112M34 135L39 116M25 135L13 118M53 140L51 121M59 137L64 125M179 142L174 125M183 140L194 119")
    + dot("#e76536",24,112,3.3) + dot("#ffc855",39,116,2.7) + dot("#ed6b36",51,121,2.8) + dot("#ffbc4c",194,119,3.1)
    + (mini ? "" : line(blue,1.2,"M56 14Q61 14 64 18Q66 13 70 12M78 22Q82 22 84 25Q87 21 90 21M89 12L93 14L97 10"));
}

function sneaker(upper: string, suede: string, panel: string) {
  const sole = "M1 47Q4 54 23 55L62 53Q80 50 97 50L145 51L145 61Q129 64 99 62Q87 61 74 64L40 68Q13 69 3 62Q0 58 1 47Z";
  const toe = "M2 49Q0 38 15 36L37 31Q53 27 67 32L50 44L21 48L17 53Z";
  const heel = "M141 14L145 19L144 28L149 42L146 52L124 52L117 24Z";
  return path(blue,"M1 50Q2 39 9 37L36 30L67 12L72 0Q80 -4 86 8L93 15Q110 18 125 10L140 7Q144 8 144 14L144 24Q151 36 148 54L146 63L140 64L138 66H124L122 64L112 65L109 64H98Q83 64 67 68L52 70L48 69L36 71L33 70Q10 71 2 63Z")
    + path(upper,"M4 49Q1 41 12 38L39 30L73 12L86 11Q110 23 130 11L142 12L142 25L147 43L144 56L17 60Z")
    + path(chalk,"M8 41L39 31L61 22L95 21L75 51L23 51Z")
    + path(panel,"M95 18Q110 22 122 13L136 10L132 23Q119 34 104 34L92 30Z")
    + path("#21444b","M88 11Q101 15 117 11L137 7Q126 19 114 20L96 17Z")
    + line("#f6e5bb",2.6,"M90 14Q112 25 129 13L139 10")
    + path(orange,"M127 13L129 7L140 5L143 9L142 20L134 20L133 14Z")
    + path(suede,heel) + path(hatch,heel)
    + path(suede,"M41 40L72 7L83 12L90 19L79 30L61 37L54 53L18 54L23 46Z")
    + path(panel,"M62 45C78 25 90 29 99 34Q107 38 116 30L126 23L123 32Q109 48 98 42Q82 34 76 47Z")
    + line(blue,.8,"M61 47C80 21 89 33 100 36Q109 40 126 25M75 49Q81 37 98 44Q113 50 124 34")
    + path(upper,"M53 28L72 2Q80 -2 85 8L89 14L67 30Z")
    + path(orange,"M66 12L72 3L81 5L75 14Z")
    + path(suede,toe) + path(hatch,toe)
    + path(upper,"M14 37L38 31L50 33L40 39L22 41Z")
    + line("#ecdfb0",.85,"M4 43Q13 39 21 43Q30 47 49 38L47 51M127 49L128 30L133 21M143 26L140 37L142 45M49 34L81 15L87 18L79 27L57 39L51 51",'stroke-dasharray="2 1.7"')
    + line("#f8e7c7",.8,"M90 25L99 29L111 27M83 46L86 46M89 47H91M94 48H96M100 48H103M117 42L123 36")
    + path(paper,sole,`stroke="${blue}" stroke-width="1.3"`)
    + path("#eec785","M98 51L144 52L145 60Q116 63 104 60L119 56L102 56Z")
    + line(blue,.9,"M2 54Q25 64 77 55Q96 52 113 54L139 54M3 60Q7 65 32 65L61 62M96 60L117 58L144 58")
    + line("#a56e42",1,"M6 58L7 61M9 59L10 62M13 60L14 63M17 61L18 63M21 61L22 63M26 61L27 63M31 61L32 63M36 61L37 63M41 61L42 63M46 60L47 62M51 60L52 62")
    + repeat(5, i => {
      const x = 49 + i * 7.5, y = 35 - i * 4.1;
      return dot("#f9ddb0",x,y,3.4) + dot(blue,x,y,2.35)
        + line("#913d28",4.9,`M${x} ${y}q-3 -7 -10 -8`)
        + line("#fb7737",3.4,`M${x} ${y-.8}q-3 -7 -10 -8`)
        + line("#ffbf72",.7,`M${x} ${y-1}l-6 -7`);
    })
    + line("#b54824",3.1,"M74 11Q54 -5 48 5Q42 15 74 11C91 -7 101 -2 96 5Q89 13 74 11Q91 16 92 25L101 30M75 12Q75 28 61 35L58 46")
    + line("#ff8f3e",1.7,"M74 10Q54 -6 48 4Q42 14 74 10C91 -8 101 -3 96 4Q89 12 74 10Q91 15 92 24L101 29M75 11Q75 27 61 34L58 45")
    + dot(orange,74,11,4.5) + line("#ffb45a",1.3,"M71 11L74 8M74 13L77 10");
}

function shoes() {
  return fill("#fbedcf")
    + path("#c3dcd1","M-5 18L63 -4L158 -4L77 22L107 18L-5 79ZM0 90L128 46L55 80L83 74L0 110Z")
    + path(chalk,"M0 12L34 1L119 0L0 61ZM0 87L117 50L0 104Z")
    + path("#efc366","M157 106L200 90L200 120L125 138L82 138L99 132L0 144L0 138Z")
    + line("#6a9c94",1,"M3 18L45 5M15 20L72 0M3 85L25 77M158 68L190 52M175 66L194 57M1 107L36 95")
    + group("translate(5 23) rotate(-10 74 34) scale(.95)",sneaker("#47978e","#226069","#ffedbd"))
    + group("translate(40 57) rotate(6 74 34)",sneaker("#5daf9e","#246477","#ffdf90"))
    + line(orange,2.2,"M105 92C94 107 102 130 81 132Q60 135 35 120Q17 110 13 120C6 131 43 128 53 135")
    + line("#ffab57",.9,"M105 91C94 106 102 129 81 131Q60 134 35 119Q17 109 13 119C6 130 43 127 53 134")
    + line(blue,2,"M51 134L58 137");
}

function cello(map = false) {
  // The rib, edge, soundboard and purfling are separate impressions of the same carved outline.
  const body = "M0 -24C-16 -25 -27 -15 -25 -6Q-25 0 -29 3L-23 3C-14 4 -14 16 -23 17L-30 17L-28 21C-40 31 -37 50 -24 56Q-15 61 0 60Q15 61 24 56C37 50 40 31 28 21L30 17L23 17C14 16 14 4 23 3L29 3Q25 0 25 -6C27 -15 16 -25 0 -24Z";
  const fhole = path("#402723","M-13 5C-8 3 -7 9 -10 17L-9 18L-12 19C-13 25 -15 34 -20 31Q-23 28 -20 27Q-16 26 -17 30C-14 29 -16 23 -14 19L-16 18L-13 17Q-8 12 -10 7Q-14 11 -14 7Z");
  const scroll = "M-3 -54L-4 -66Q-9 -73 -3 -76Q1 -79 5 -74L5 -68L3 -54Z";
  const instrument = line(blue,2.5,"M0 59V74") + dot(brown,0,74,2.2)
    + group("translate(3 2)",path(brown,body,'stroke="#50251e" stroke-width="2.5"'))
    + path("#dc7b32",body,'stroke="#572e28" stroke-width="1.8"')
    + path("#b54821","M0 -24Q15 -24 22 -14L16 -13L19 -9L19 -5L10 6L9 17L15 36L23 48L15 57L0 60Z")
    + path("#ee9e42","M-4 -21Q-22 -20 -22 -6L-16 1L-12 -1L-6 2L-9 14L-7 19L-20 35L-27 36L-21 51L-7 56Z")
    + path("#89381f","M20 -16L23 -6L21 0L16 2L13 9L14 16L20 21L16 25L23 31L26 26L31 40L28 49L18 55L10 55L19 50L15 47L16 36L10 24L9 9L13 -3Z")
    + path(chalk,"M-23 24L-11 33L-8 50L-10 55L-25 50L-30 39ZM-18 -11L-7 -21L-9 -3L-19 -2Z")
    + path(hatch,"M4 33L12 32L22 52L9 57L2 55ZM10 -17L19 -14L20 -5L10 4Z")
    + line("#ffca73",2.8,"M-22 -7Q-22 -16 -12 -19M-29 28Q-38 49 -14 55M24 22Q32 28 32 38")
    + line("#954226",.65,"M-18 -12L-17 -4M-13 -17L-13 1M-9 -18L-10 2M-7 -16L-6 9M-7 26L-6 54M-11 29L-12 54M-17 34L-16 51M-19 33L-20 48M-24 29L-24 43M-28 34L-28 43M12 -18L11 -3M15 -15L14 -5M7 26L9 51M25 29L26 48")
    + group("translate(0 .7) scale(.935 .956)",path("none",body,'stroke="#66291b" stroke-width=".82"'))
    + fhole + group("scale(-1 1)",fhole)
    + path("#ad5831","M-4 -57L-5 -20L-2 -12L5 -21L4 -57Z",'stroke="#59332b" stroke-width="1.8"')
    + path("#323337","M-3 -56L-6.8 9Q0 7 7 9L3 -56Z",'stroke="#231f25" stroke-width="1.2"')
    + line("#ae886b",.8,"M-2 -54L-4.9 6M1 -44L3 5")
    + path("#d07131",scroll,'stroke="#4e3026" stroke-width="1.4"')
    + line(brown,1.6,"M-3 -67Q-7 -74 0 -75Q6 -74 3 -70Q0 -67 -2 -71Q-2 -74 1 -72M-1 -66L0 -56")
    + line("#ffcb74",1.1,"M-4 -71Q-4 -75 1 -76M2 -66L2 -58")
    + repeat(4,i => group(`translate(0 ${-67+i*3.1}) scale(${i%2 ? -1 : 1} 1)`,
      line("#432c25",2.1,"M2 0H7") + path("#362a27","M6 0Q6 -3 10 -2L10 2Q6 3 6 0") + line("#d5a567",.6,"M7 -1L9 -1")))
    + path("#f8cd81","M-9 23L-7 17Q0 14 7 17L9 23L5 23Q5 18 0 19Q-5 18 -5 23Z",'stroke="#73351f" stroke-width=".9"')
    + path("#252d32","M-5 29Q0 27 5 29C5 38 1 43 2 58H-2C-1 43 -5 38 -5 29Z",'stroke="#412423" stroke-width="1.1"')
    + line("#76534b",1,"M-3 35L0 50M2 36L1 44")
    + line("#fbe1b0",1.4,"M-3 -55L3 -55M-4 30L4 30")
    + repeat(4,i => {
      const x = i - 1.5;
      return line(i === 0 ? "#fce6c0" : "#eed0a5",.48,`M${x*.9} -65L${x*1.2} -54L${x*3} 17L${x*1.8} 33`) + dot("#e5b36c",x*1.8,33,.7);
    });
  const bow = path(brown,"M-2 -67L3 -65L2 -61L0 -61Q-2 -7 1 50L3 54L1 64H-2Q-4 -7 -2 -67Z")
    + line("#da8b44",.86,"M-1 -65Q-3 -6 0 51")
    + line("#735f44",2,"M3 -63L5 53") + line("#f7dfa3",1.3,"M3 -63L5 53")
    + path("#313438","M-2 44H1L1 49L6 48L6 58L1 59L1 64H-2Z")
    + dot("#ffe5b0",3,54,1.2) + line("#eec183",1,"M-2 44H1M-2 41H1M-2 38H1M-2 61H1");
  if (map) return instrument + group("translate(51 0) rotate(5)", bow);
  return fill("#f4e3bf")
    + path("#9abdc2","M0 0H149L122 17L146 14L139 20L200 9V81L177 84L187 86L129 103L119 97L60 95L0 114Z")
    + path("#6d9ea8","M-5 48L34 32L15 47L147 21L138 27L204 19V58L176 71L94 70L-3 91Z")
    + path(chalk,"M0 58L68 35L86 40L0 80ZM124 42L200 21V40L127 70Z")
    + dot("#f9c56b",42,35,24)
    + path("#f6e3ba","M3 40L40 38L32 42L66 43L61 44L0 47Z")
    + line("#ffedbf",1,"M8 51L87 47M137 78L197 53M99 82L167 65")
    + repeat(5,i => line("#3c7179",.75,`M-3 ${89+i*4}C34 ${63+i*4} 39 ${56+i*4} 85 ${68+i*4}S162 ${103+i*4} 205 ${66+i*4}`))
    + path("#db8145","M126 114L203 91L172 105L198 101L153 120L163 121L135 131L105 140L94 137Z")
    + path(chalk,"M118 128L189 99L157 121L108 145Z")
    + group("translate(91 74) rotate(26)", instrument)
    + group("translate(145 77) rotate(31)",bow);
}

function letter(map = false) {
  const left = "M24 51L107 102L24 128Z";
  const right = "M176 51L93 101L176 128Z";
  const envelope = path("#a5a648","M24 128L24 51L92 6Q99 0 107 6L176 51L176 128Z",'stroke="#776827" stroke-width="1.3"')
    + path("#d1ca63","M26 50L92 7Q99 1 108 7L175 51L106 94Z")
    + path(hatch,"M28 51L99 10L152 36L106 94Z")
    + path("#8a8a37","M24 51L176 51L174 121H26Z")
    + line("#9e8a30",1,"M35 54L95 13Q100 10 109 16L163 51",'stroke-dasharray="3 2"')
    + group("rotate(-15 99 66)",path("#fff4d5","M40 20L162 19L163 114L39 114Z",'stroke="#8c7444" stroke-width="1"')
      + group("translate(45 25) scale(.558)",river(true))
      + line("#fff9db",1.5,"M43 22L157 21"))
    + path("#c5c554",left)
    + path("#e6cc56",right)
    + path(hatch,"M25 52L83 93L25 126ZM173 55L104 99L144 105L176 122L176 114L123 91Z")
    + line("#71612c",1.1,"M24 51L99 98L176 51M24 54L83 92M116 91L176 54")
    + path("#d9d65a","M24 128L88 87Q101 79 112 87L176 128Z",'stroke="#766c2a" stroke-width="1.1"')
    + path("#eee184","M27 127L89 86Q100 80 113 88L171 126L115 94L120 99L98 89Z")
    + path(chalk,"M70 121L99 101L155 127L55 127Z")
    + line("#ba9f39",.8,"M34 125L93 89Q100 85 110 91L165 125M26 127L175 127")
    + line("#f8e48e",1.1,"M27 58L26 115M174 55L174 124M82 125L141 125");
  const leaf = (x: number, y: number, angle: number, scale: number, color: string) => group(`translate(${x} ${y}) rotate(${angle}) scale(${scale})`,
    path(color,"M0 0Q-15 -9 -1 -30Q10 -12 0 0Z") + line("#e6cc76",.7,"M0 0L-1 -24M0 -8L-6 -14M-1 -14L3 -20"));
  const flower = (x: number, y: number, size: number) => group(`translate(${x} ${y}) scale(${size})`,
    repeat(7,i => group(`rotate(${i*51})`,path(i%2 ? "#e45731" : "#f07d35","M-2 0Q-10 -8 -5 -13L-3 -12L-1 -15Q8 -14 5 -7L2 0Z")
      + line("#f9ac4a",.9,"M0 0L-3 -10M1 -1L2 -9")))
    + dot("#593c2c",0,0,4) + dot("#e2ad43",0,-1,2.5) + dot("#512d23",1,-2,.8));
  if (map) return envelope;
  return fill("#f8e5bb")
    + path("#efb291","M0 15L84 5L62 13L92 13L4 46L56 33L0 67ZM131 128L200 98V144H76Z")
    + path(chalk,"M0 24L62 8L0 43ZM133 136L200 102V124L167 134Z")
    + line("#c0855f",.8,"M0 57L29 45M6 54L34 43M172 13L191 6M176 17L199 9M156 144L204 123")
    + group("rotate(6 100 82)",envelope)
    + line(pine,1.9,"M8 137Q44 110 55 59M32 113L20 90M39 102Q58 99 70 82M17 130L14 111")
    + leaf(29,116,-26,.85,"#436e53") + leaf(36,109,66,.94,pine) + leaf(44,92,-32,.91,pine)
    + leaf(20,129,81,.95,"#537652") + leaf(15,130,-20,.7,pine) + leaf(52,74,37,.67,"#668048")
    + flower(19,87,.69) + flower(72,81,.7) + flower(54,56,1.05);
}

// The mountain print appears again as the landscape framed by the desk window.
function mountains() {
  return fill("#f7e9c9")
    + path("#f6cb92","M0 51L70 43L36 40L145 34L127 31L203 26V67H0Z")
    + dot("#e06336",123,37,22)
    + path("#fff1ce","M0 24L66 21L58 24L111 29L49 28L37 33L0 31ZM94 47L141 41L135 39L200 36V45L148 46L161 49Z")
    + path("#abc4bd","M0 61L18 53L34 25L44 36L53 31L78 58L103 74L130 63L143 49L154 57L182 32L200 46V99H0Z")
    + path(chalk,"M2 62L34 25L21 59L40 37L53 31L32 72ZM117 73L145 47L131 76L176 40L165 61Z")
    + path("#69928a","M0 49L18 39L36 59L50 53L97 85L138 72L150 65L164 70L192 46L200 50V104H0Z")
    + path("#fbe5ac","M0 77L90 73L80 77L143 81L108 85L112 88L0 87Z")
    + path("#376b66","M0 55L23 52L45 63L53 65L91 95L102 102L128 89L153 81L173 51L200 33V123H0Z")
    + path(hatch,"M10 53L40 63L89 96L23 87ZM145 90L174 51L200 37V88Z")
    + path("#88b6a1","M0 105L99 95L200 110V144H0Z")
    + path("#f2d28b","M0 103L136 95L143 98L67 104L131 108L90 110L118 114L87 118L101 121L32 125L71 119L59 114L89 110L0 108Z")
    + line("#fdf0c5",1.8,"M63 100L110 98M102 104H135M76 114H99M41 127L112 123M67 134H101M43 139H63")
    + path("#325950","M104 96L151 78L164 77L171 70L200 72V109L172 108L186 105L135 101L117 100L143 98Z")
    + path("#c66a36","M132 86V73H154V86Z")
    + path("#f4d58b","M135 84V77H139V84ZM144 84V77H150V84Z")
    + path(blue,"M122 70Q134 75 143 60Q152 75 164 70L155 76L131 76ZM128 87H159L163 91H122Z")
    + line("#e5b657",1.6,"M128 72L142 68L154 73M143 61V56M134 85H154")
    + fir(177,92,1.24,pine) + fir(191,100,1.82,blue)
    + path(pine,"M0 76L35 94L82 102L51 106L68 109L0 119ZM113 144L141 125L163 128L190 104L200 100V144Z")
    + fir(9,111,2.07,blue) + fir(29,108,1.34,pine) + fir(171,146,1.2,blue)
    + path("#bd7332","M0 127L27 113L43 119L51 117L73 129L109 143H0ZM119 143L145 136L152 131L166 133L184 125L200 131V144Z")
    + path(chalk,"M0 127L29 115L83 138L104 144H0ZM123 144L185 127L200 137V144Z")
    + line(blue,1.4,"M71 16Q76 16 80 21Q82 16 88 15M92 25L96 28L100 24");
}

function branch() {
  const leaf = (x:number,y:number,angle:number,color:string) => group(`translate(${x} ${y}) rotate(${angle})`,
    path(color,"M0 0Q-13 -11 1 -27Q10 -11 0 0Z") + line("#f3d978",.8,"M0 0L1 -23M0 -7L-5 -13M0 -13L4 -18"));
  return line(pine,1.6,"M0 0Q20 -27 23 -65M10 -17L34 -40M17 -36L6 -51")
    + leaf(10,-16,-13,pine) + leaf(14,-19,75,"#74873e") + leaf(18,-30,50,"#386355")
    + leaf(20,-41,-31,"#75974f") + leaf(20,-49,53,"#486c50") + leaf(23,-59,-6,pine)
    + dot(orange,25,-59,5) + dot("#f2ae37",32,-52,3.5);
}

function tea() {
  const bowl = "M43 62Q46 102 76 110L81 116H111L116 111Q145 100 151 62Z";
  return fill("#f3d48e")
    + path("#fcf0d0","M0 0H200V20L143 47L154 48L30 101L47 102L0 123Z")
    + path(chalk,"M112 93L200 53V144H60Z")
    + group("translate(134 97) rotate(16)",branch())
    + path("#f2e2bf","M18 104Q44 82 116 88Q171 89 178 110Q175 132 94 134Q26 133 18 104Z",'stroke="#315666" stroke-width="2"')
    + line("#327487",1.6,"M25 108Q49 129 98 129Q160 129 171 110M33 111Q60 123 125 122")
    + path("#51859b",bowl,'stroke="#254653" stroke-width="2"')
    + path(paper,"M44 67Q92 82 149 68L142 89Q118 107 63 99L48 83Z")
    + line("#233f56",2.2,"M46 74Q89 89 147 74M55 93Q92 110 137 95M76 109L113 110")
    + repeat(5,i => group(`translate(${62+i*17} ${87+Math.sin(i*.78)*5})`,path("#25647b","M0 0Q-12 0 -7 -7Q-1 -6 0 0Q1 -6 8 -6Q10 0 0 0L0 4Z")))
    + path(paper,"M43 62C43 41 149 39 151 62C149 83 43 82 43 62Z",'stroke="#254653" stroke-width="2.2"')
    + path("#aa582b","M50 65Q85 44 144 62Q140 76 92 74Q61 73 50 65Z")
    + line("#f3b355",1.8,"M64 65Q84 59 106 62M102 69L129 66")
    + line("#fff8e6",3.5,"M86 53C116 37 63 36 91 9M107 51C126 39 99 34 119 19")
    + dot("#da5c2e",33,91,22) + dot("#ee8436",30,89,19)
    + path(hatch,"M14 96Q41 113 54 84Q57 106 38 112Q20 115 14 96Z")
    + path(pine,"M32 73Q15 75 8 58Q30 56 32 73Q33 58 50 57Q47 70 32 73Z")
    + line("#ffd080",2.2,"M17 87Q18 80 25 79M138 122L157 114");
}

function reading(map = false) {
  const page = "M100 49Q71 24 24 28L16 111Q62 103 97 126Q133 102 181 105L177 23Q131 23 100 49Z";
  return (map ? "" : fill("#9cb6a8") + path("#719588","M0 60L132 0H200V21L0 120Z")
    + path(chalk,"M0 54L97 3L151 0L0 71ZM18 144L200 64V144Z"))
    + group("translate(82 92) rotate(46)",branch())
    + group("rotate(-5 100 70)",
      path("#ad4a2e","M13 29Q61 25 99 56Q146 21 186 23L192 112Q141 108 98 133Q53 111 8 119Z",'stroke="#56372d" stroke-width="2"')
      + path("#deb574","M19 30L99 54L181 24L185 108Q136 105 96 128Q53 107 12 114Z")
      + path(paper,page,'stroke="#6d4c32" stroke-width="1.5"')
      + path("#f3d89e","M100 49L97 126L83 112L90 108L89 43ZM107 45L97 126L117 107L110 108Z")
      + line("#ae7545",1.2,"M100 49L97 126M17 112Q62 105 96 127M104 124Q141 105 180 106")
      + repeat(8,i => line("#a78963",1.25,`M30 ${45+i*7}q25 -1 48 10M116 ${54+i*7}q21 -12 48 -12`))
      + path(orange,"M126 31L130 80L139 70L149 76L144 26Z")
      + line("#edb458",1.4,"M130 30L134 70M140 27L145 69"))
    + group("translate(35 60) rotate(14)",
      line(blue,2.8,"M1 12Q15 -5 32 11Q39 30 22 35Q3 39 1 12ZM42 11Q57 -5 74 9Q75 33 60 34Q43 33 42 11ZM32 12Q37 7 42 12M-2 10L4 10M72 8L78 6M-1 10L4 -25L14 -32")
      + line("#ffffff",2.2,"M6 17Q8 10 15 9M48 16Q51 9 57 9"));
}

function desk(map = false) {
  return (map ? "" : fill("#ffe4ad") + group("translate(15 -16) scale(.88)",mountains())
    + line("#f7e1b3",7,"M18 0V109M73 0V90M188 0V121M170 0V109M15 28H188")
    + path("#bf7644","M0 92L200 90V144H0Z") + path(chalk,"M0 102L200 95V127L0 144Z")
    + line("#814431",1,"M0 112L81 109M86 136L192 129M161 99H200M174 121L198 119"))
    + path(blue,"M45 99L40 33Q40 26 47 26L142 29Q149 29 149 36L148 100Z")
    + path("#7bb6ae","M47 33L142 36V94H52Z")
    + path(chalk,"M47 33L127 35L53 79Z")
    + path("#ffedc3","M63 43H130V84H64Z")
    + path("#d46334","M63 43H130V51H63Z")
    + path("#e6b047","M70 58H91V77H70Z")
    + path(pine,"M70 77L79 61L82 66L85 65L91 77Z")
    + line("#719589",2,"M98 60H121M98 66H114M98 72H120")
    + path("#25474c","M44 99L148 97L167 122L164 129L33 130L27 126Z")
    + path("#c2cfb9","M45 99L147 99L165 123L29 125Z")
    + path("#48666a","M49 102L143 101L152 114L42 115Z")
    + line("#b0bda4",1,"M47 106H147M44 111H149M84 118H111L114 123H80Z")
    + repeat(10,i => line("#b0bda4",.9,`M${53+i*9} 101l${i-5} 14`))
    + group("translate(162 111) scale(.73)",branch())
    + path("#b34f33","M151 80L190 79L185 115H158Z")
    + path("#ec853a","M154 82L178 82L173 113L159 113Z")
    + line("#f8cb79",2,"M154 87H189M157 93H188");
}

const plates = { bridge: river, shoes, cello, letter, tea, reading, desk, mountains };
export type PrintTopic = keyof typeof plates;

// Hand-picked alternate inks for the large color fields. Keep paper highlights, outlines,
// wood grain and lettering-free imagery intact in the cool, blossom and amber editions.
const inks: Record<string, string[]> = {
  "#fbe5ba": ["#c6dfdf", "#f8cec4", "#fbe3a8"], "#f9c38b": ["#deeee4", "#ed9d8c", "#ffc065"],
  "#75b4ad": ["#7299b0", "#99bda3", "#5ba0a2"], "#ed653b": ["#e78845", "#c74d42", "#e6602a"],
  "#fbedcf": ["#dce9dc", "#f9d6c8", "#f0e1ac"], "#c3dcd1": ["#abbfd4", "#f4ae99", "#e4b456"],
  "#246477": ["#363f70", "#853f44", "#385a4a"], "#5daf9e": ["#699fc0", "#c87462", "#88a758"],
  "#226069": ["#324970", "#783e44", "#315f58"], "#47978e": ["#5585a5", "#bb6959", "#749058"],
  "#9abdc2": ["#aac8ac", "#e9aaa0", "#efbc76"], "#6d9ea8": ["#518878", "#bd716b", "#c48951"],
  "#f8e5bb": ["#d7e9df", "#f8d4cf", "#faecc6"], "#efb291": ["#84b3b1", "#cd8d8c", "#adc38b"],
  "#d9d65a": ["#76b2b2", "#ee957d", "#f3b967"], "#c5c554": ["#609b99", "#d47665", "#d78e46"],
  "#e6cc56": ["#a1c3ad", "#ffb594", "#ebb056"], "#eee184": ["#bcdbbd", "#ffc291", "#ffdf8d"],
  "#f3d48e": ["#86b6a5", "#e7a9a0", "#ccb672"], "#fcf0d0": ["#d7ecdf", "#ffe5d9", "#ffedb7"],
  "#51859b": ["#547673", "#915253", "#3b656c"], "#9cb6a8": ["#7fa0b4", "#eab49b", "#edc271"],
  "#719588": ["#49778f", "#bf7669", "#cc974b"], "#ad4a2e": ["#243e60", "#943748", "#495f45"],
  "#7bb6ae": ["#8caacd", "#e4a09c", "#ecc073"], "#bf7644": ["#708686", "#a46954", "#c57f35"],
  "#f7e9c9": ["#d5e3ed", "#f9d5cb", "#ffdf99"], "#f6cb92": ["#f3e7d0", "#efa6a0", "#edac56"],
  "#69928a": ["#5d8da6", "#af8081", "#ac9157"], "#376b66": ["#355976", "#76505a", "#67733e"],
  "#88b6a1": ["#749fb9", "#d6a992", "#8cbd97"]
};

const prints = new Map<string, string>();
export function thumbnailPrint(topic: PrintTopic, day = 0): string {
  const edition = ((day % 4) + 4) % 4;
  const key = topic + edition;
  const cached = prints.get(key);
  if (cached) return cached;
  const plate = plates[topic]();
  const art = edition ? plate.replace(/#[a-f0-9]{6}/g, color => inks[color]?.[edition - 1] ?? color) : plate;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="144" viewBox="0 0 200 144" stroke-linecap="round" stroke-linejoin="round">${defs}${art}${grain}</svg>`;
  const source = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  prints.set(key, source);
  return source;
}

// The map reuses just these foreground plates, without the thumbnail background or paper filter.
thumbnailPrint.cutouts = () => ({
  cello: cello(true),
  shoe: sneaker("#5daf9e", "#246477", "#ffdf90"),
  mail: letter(true),
  books: reading(true),
  lamp: desk(true),
});
