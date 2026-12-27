import { woodcuts } from "./art-scenery";
import { runVignette } from "./art-run";
import { bookVignette } from "./art-books";
import { cameraVignette } from "./art-camera";
import { carVignette, codeVignette, coffeeVignette } from "./art-scenes";

export const mapInk = { scenery: woodcuts.scenery };

const path = (d: string, c: string, w = 0) => w?`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"/>`:`<path d="${d}" fill="${c}"/>`;
 const g = (t: string, body: string) => `<g transform="${t}">${body}</g>`;
 const pine = (x: number, y: number, n: number, col: string) => g(`translate(${x} ${y}) scale(${n})`,path('M0-51L-10-28L-5-29L-16-13L-8-16L-19-2L-3-4L-1 0L2-4L17-3L9-13L14-12L5-29L10-28Z',col)+path('M0-44V-2M-9-17L0-21L6-18M-6-28L0-32L3-30','#ebd495',.9));
 const tufts = (x: number, y: number, n: number) => g(`translate(${x} ${y}) scale(${n})`,path('M0 0Q-16-9-14-19Q-1-16 0 0M2-2Q4-20 12-24Q17-12 2-2M6 0Q14-9 22-8Q18 0 6 0','#587958')+path('M0 0L-3-25M1 0L13-16','#37624a',1.8)+'<circle r="4" cx="-3" cy="-25" fill="#da6938"/><circle r="3" cx="14" cy="-17" fill="#dda545"/>');
 const parapet=path('M19 128Q72 118 160 121L229 130L180 134L82 132Z','#b6b989')+path('M24 134L87 134M127 136L179 134M195 130L220 130','#657d56',1.55);
 function secondary(key: string, t: number){
   const basic=woodcuts.feature;
   const evergreen=t>1?pine(43,122,.89,'#6a8c6b')+pine(190,122,1.22,'#245a4d')+pine(210,119,.7,'#729260'):'';
   const shade=t>2?basic('hills',134,103,1.18):'';
   const grass=t>1?tufts(185,124,.95)+tufts(53,130,.62):'';
   const sun='<circle cx="158" cy="51" r="29" fill="#ee9957"/>'+path('M128 46H186M133 57H191M151 62H184','#f8cb8f',1.5);
   const screen=path('M44 21H176V120H44Z','#6a402b')+path('M51 28H169V105H51Z','#92bbb3')+
     path('M53 29H167V86H53Z','#fbd395')+path('M53 84L78 62L100 87L130 54L168 77V104H53Z','#5a7c6f')+
     path('M52 80L68 76L132 92L166 84V106H52Z','#325956')+path('M117 25V102M52 62H167','#7b4224',4);
   const papers=path('M44 41L139 30L148 118L54 124Z','#cfae68')+path('M48 43L137 35L143 111L52 121Z','#fff2ce')+Array.from({length:8},(_,i)=>path(`M57 ${58+i*5}l69-8`,'#9b7956',1)).join('');
   if(key==='cello')return (t>1?papers:'')+(t===3?pine(200,126,1.4,'#497969')+pine(186,124,.75,'#879859')+parapet:'')+basic(key,121,139,t>1?1.06:1.12)+grass;
   if(key==='lamp')return (t>1?screen:'')+(t===3?path('M20 110L216 105L220 130H25Z','#bc683b')+path('M38 115L201 110M159 123L201 123','#fbc58b',1.5)+basic('books',179,122,.72):'')+basic(key,t>2?99:120,136,t>1?1.18:1.44);
   if(key==='mail')return (t>1?papers+tufts(65,100,1.72):'')+(t>2?basic('bridge',134,105,1.11):'')+basic(key,124,141,1.12)+grass;
   if(key==='home')return (t>2?shade:'')+(t>1?parapet+evergreen:'')+basic(key,117,131,t>=2?1.13:1.48)+grass+(t>2?basic('cat',164,139,.68):'');
   if(key==='bridge')return (t===3?shade:t===2?sun:'')+basic(key,120,133,1.18)+path('M61 133H118M140 131H171M105 137H152','#548887',2);
   if(key==='hills') return (t>1?parapet+evergreen:'')+basic(t===3?'hills':'peaks',120,137,t===1?1.1:1.4)+grass;
   return (t===3?sun:'')+(t>1?parapet+evergreen:'')+basic(key,120,137,1.4)+grass;
 }

interface MapPicture {
  art: string;
  level: number;
  x: number;
  y: number;
  artWidth: number;
}

const names = {
  shoe: ["一双跑鞋", "林边小径", "林间跑道"],
  books: ["摊开的书", "灯下书堆", "林间书屋"],
  camera: ["一台相机", "洗出的照片", "河畔相馆"],
  bridge: ["一座石桥", "桥上夕阳", "山间石桥"],
  lamp: ["一台电脑", "窗边的书桌", "窗边的工作间"],
  home: ["一间小屋", "树下的房子", "山边小院"],
  cello: ["一把提琴", "琴与乐谱", "树下的排练场"],
  mail: ["一封信", "信纸与花", "画里的桥"],
  hills: ["一座山峰", "松林与山", "落日群山"],
  cat: ["一只小猫", "树下的猫", "夕阳里的猫"],
  car: ["一辆车", "弯弯的山路", "山间公路旅行"],
  code: ["一台电脑", "代码编辑器", "灯下工作室"],
  coffee: ["一杯咖啡", "手冲咖啡壶", "街角咖啡店"],
} as const;
type ArtKey = keyof typeof names;
const valid = (key: string, level: number): key is ArtKey =>
  typeof key === "string" && Object.hasOwn(names, key) && Number.isInteger(level) && level >= 1 && level <= 3;

const primary: Partial<Record<ArtKey, (level: number) => string>> = {
  shoe: runVignette, books: bookVignette, camera: cameraVignette,
  car: carVignette, code: codeVignette, coffee: coffeeVignette,
};

function size(key: string, level: number, mult = 1): number {
  if (!valid(key, level) || !Number.isFinite(mult) || mult <= 0) return 0;
  const widths = primary[key] ? [0, 137, 156, 194] : key === "bridge" ? [0, 125, 155, 182] : [0, 105, 126, 150];
  return Math.round(widths[level] * mult);
}

// Only whitelisted keys and three stages can enter this cache. Nothing from
// a journal or a topic name is interpolated into the cutouts.
const cache = new Map<string, string>();
function artwork(key: string, level: number): string {
  if (!valid(key, level)) return "";
  const id = key + level;
  const cached = cache.get(id);
  if (cached) return cached;
  const source = primary[key]?.(level) ?? secondary(key, level);
  // A thin wash replaces the thumbnail's pattern references, keeping every
  // fragment independent even when a modal and several maps share a document.
  const result = source.replaceAll("url(#mt-hatch)", "#2136341c").replaceAll("url(#mt-chalk)", "#fff1c72a");
  cache.set(id, result);
  return result;
}

function onMap(p: MapPicture): string {
  const { x, y, art, level, artWidth: width } = p;
  if (![x, y, width].every(n => Number.isFinite(n) && Math.abs(n) < 100000) || width <= 0) return "";
  const image = artwork(art, level);
  if (!image) return "";
  return g(`translate(${x - width / 2} ${y - 7 - .6 * width}) scale(${width / 240})`, image);
}

const dot = '<path d="M37 114Q83 68 119 74T206 38" stroke="var(--at-curve)" stroke-width="2" fill="none" stroke-dasharray="4 6"/>' +
  '<circle cx="120" cy="74" r="28" fill="none" stroke="var(--acc)" stroke-width="1.15" opacity=".36"/>' +
  '<circle cx="120" cy="74" r="18" fill="var(--acc)"/><circle cx="120" cy="74" r="8" fill="var(--paper)"/>';

function sample(key: string, level: number): string {
  return '<svg xmlns="http://www.w3.org/2000/svg" class="gr-print" viewBox="0 0 240 144" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round">' +
    (artwork(key, level) || dot) + '</svg>';
}

export const pictures = {
  size, onMap, sample,
  name: (key: string, level: number): string => valid(key, level) ? names[key][level - 1] : "一个圆点",
};
