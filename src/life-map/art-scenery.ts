import { thumbnailPrint } from "../thumbnail-art";

export const atlasArt = thumbnailPrint.cutouts();

// Small woodcuts for the atlas. No tiles or remote images.
export const woodcuts = (() => {
 const n = (v: number) => +v.toFixed(1);
 const many = (count: number, f: (i: number) => string) => Array.from({length:count},(_,i)=>f(i)).join('');
 const g = (x: number, y: number, s: number, html: string, r = 0) => `<g transform="translate(${n(x)} ${n(y)}) rotate(${r}) scale(${s})">${html}</g>`;
 const shape = (d: string, color: string, stroke = 'none', w = 1) => `<path d="${d}" fill="${color}" stroke="${stroke}" stroke-width="${w}"/>`;
 const stroke = (d: string, color: string, w = 1) => shape(d,'none',color,w);
 const disc = (x: number, y: number, r: number, c: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
 const fir = (x: number, y: number, s: number, c = '#34634e') => g(x,y,s,shape('M0-30L-4-21L-2-22L-7-15L-3-16L-9-7L-4-9L-10-2L-1-4L0 1L1-4L10-2L4-8L8-7L3-16L6-14L2-22L4-21Z',c)+stroke('M0-26V-1M0-12L-5-9M0-20L4-17M0-7L5-5','#e8d9a4',.6));
 const grove = (x: number, y: number, s: number) => g(x,y,s,fir(-9,2,.8,'#7b8b57')+fir(12,1,.68,'#4a8067')+fir(2,5,1.2,'#285e53')+stroke('M-20 3L18 2M-7 6L12 6','#808348',1));
 const birds=stroke('M-15 1q5-2 9 3q1-5 7-6 M6-7q4-1 7 3q2-4 6-4M8 8q3-1 6 2q1-3 5-3','#3c5d58',1.4);
 const sunset=disc(16,-57,17,'#e78a4b')+stroke('M-2-64H36M-1-55H35M0-51H28','#ffe4b3',1);
 const peaks=shape('M-65-11L-43-29L-36-29L-20-45L-9-41L12-31L38-46L47-41L68-13Z','#a5b9a1')+
 shape('M-65-9L-34-42L-29-44L-18-56L-12-49L-3-45L18-23L35-30L64-13Z','#527f79')+
 shape('M-54-15L-32-43L-18-56L-25-40L-21-42L-36-25L-27-30L-39-17L-14-30L-8-44L-4-42L-11-28L-5-30L2-36L20-20Z','#98ada0')+
 shape('M-54-16L-28-49L-18-56L-9-47L-2-44L1-39L-14-44L-14-40L-20-48L-32-37L-28-44Z','#f3ebd3')+
 shape('M-64-8L-34-15L-12-12L13-31L29-34L38-28L53-25L70-9Z','#386b60')+
 shape('M-62-10L-20-15L4-21L17-15L34-19L48-14L60-12Z','#91a269')+
 stroke('M-66-7L58-10M-39-3L35-5M-12-23L10-36M-27-27L-16-40M33-21L43-24','#94a279',1.8)+grove(-46,-8,.72)+grove(46,-9,.9)+g(-43,-54,.66,birds);
 const bridge=shape('M-86-10Q-68-19-51-17L-36-9L-65-7L-81-7M39-12L55-23L85-14L87-11L43-5Z','#8d985a')+
 grove(-60,-17,1.15)+fir(-81,-13,.65)+grove(61,-20,.85)+fir(76,-16,1.31,'#397266')+
 shape('M-66-18Q-6-78 64-21L60-9L24-9C20-40-20-39-25-10L-64-9Z','#304d47','#304d47',1.5)+
 shape('M-62-21Q0-76 64-21L60-12L34-12Q24-41-1-39Q-30-37-32-12L-64-11Z','#d89854')+
 shape('M-62-21Q0-75 64-21L61-17Q-1-65-63-16Z','#f8dd95')+
 stroke('M-65-22Q0-77 65-22M-64-28Q0-85 64-28','#6a4231',2.3)+
 many(15,i=>{const x=-63+i*9,y=-50+x*x*.0068;return stroke(`M${x-1} ${n(y-10)}l1 10`,'#6f4a32',1.8)+disc(x-1,n(y-10),1.9,'#b26737')})+
 stroke('M-31-11Q0-68 32-11M-52-24L-50-12M-43-29L-38-13M43-29L40-15M54-21L52-13M-28-35L-23-30M-17-40L-13-35M0-44L0-38M16-40L13-34M27-37L23-31','#8a4e2c',1.5)+
 shape('M-83-12L-57-17L-44-15L-35-6L-69-5ZM33-9L53-15L59-17L87-13L92-6L43-6Z','#327265')+
 stroke('M-86-4L-43-3M-46 0L-24-2M23-4L73-2M27 3L57 2M-17-9L21-10M-7-5L12-5','#489592',1.8)+
 g(-5,-50,.86,shape('M-2 0L-3-8L1-9L3-1Z','#ca432a')+disc(-1,-12,2.4,'#233d39'))+g(32,-71,.65,birds);
 const home=grove(-44,-11,1.23)+fir(48,-10,1.39)+shape('M-33-8V-40H17L35-32V-9Z','#f7d797','#67472c',2)+shape('M13-38L34-36V-9L13-10Z','#bc7135')+shape('M-37-37L-22-61L20-57L39-35L23-36L15-51L8-35Z','#91462f','#693c2f',2)+shape('M-35-40L-22-61L17-59L6-38Z','#d76439')+
 stroke('M-27-44L-19-56M-17-42L-9-57M-9-43L-2-54M-2-42L6-57','#ffbd71',1.4)+shape('M-25-9L-24-29H-12L-11-8ZM-5-22V-30H4V-21ZM19-23V-30H27V-23Z','#3c6359')+stroke('M-56-8H55M-31-4L30-5','#759068',2)+fir(39,-7,.8,'#81924e');
 const cat=shape('M-12-7Q-36-10-31-30Q-30-35-27-31Q-29-16-14-16L-8-24L-9-34L-1-29L6-29L13-35L14-24Q18-15 12-9Z','#c17a35','#78462b',1.5)+shape('M-12-8Q-16-18-10-22Q-2-23 0-16L11-14L10-7Z','#fff2cf')+stroke('M-5-23l3 2m7 0 3-2M-2-13L-2-7M-7-13L-7-7M0-27L0-24M5-27L5-24','#71412a',1.4);
 const arts={hills:sunset+peaks,peaks,bridge,home,cat,
   mail:g(-3,-56,.59,`<g transform="translate(-100 -64)">${atlasArt.mail}</g>`,-9),
   cello:g(-4,-58,.61,atlasArt.cello,18)+stroke('M-30-78v-20l11-3v19','#587669',1.8)+disc(-33,-78,3.4,'#587669')+disc(-21,-82,3,'#587669'),
   books:g(-1,-42,.48,`<g transform="translate(-100 -73)">${atlasArt.books}</g>`,-5),
   lamp:g(-2,-41,.52,`<g transform="translate(-105 -76)">${atlasArt.lamp}</g>`,3),
   shoe:g(-2,-35,.6,`<g transform="translate(-74 -34)">${atlasArt.shoe}</g>`,-8)+stroke('M-46-9L31-7M5-4H48','#98996a',1.6)};
 function feature(k: string, x: number, y: number, s: number) {
   return g(x, y - 6, s, Object.hasOwn(arts, k) ? arts[k as keyof typeof arts] : "");
 }
 return {feature};
})();
