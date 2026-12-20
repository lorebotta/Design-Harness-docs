/** Pure in-memory rendering of an already authorized, immutable candidate bundle. */
import {parse,serialize} from 'parse5';

const one = 512 * 1024, total = 2 * 1024 * 1024, nodesMax = 20_000, depthMax = 180;
const mediaByExt = new Map([
 ['css','text/css'],['png','image/png'],['jpg','image/jpeg'],['jpeg','image/jpeg'],
 ['webp','image/webp'],['gif','image/gif'],['woff','font/woff'],['woff2','font/woff2'],
 ['ttf','font/ttf'],['otf','font/otf']
]);
const raster = new Set(['image/png','image/jpeg','image/webp','image/gif']);
export const viewports = ['phone','tablet','desktop'];
const htmlTags = new Set(('html head body title meta link style main article section header footer nav h1 h2 h3 h4 h5 h6 div span p strong em b i u s mark small sub sup br hr abbr time data address code kbd samp var pre blockquote q cite dfn del ins ruby rb rt rp ul ol li dl dt dd figure figcaption picture img source a button input label select option optgroup textarea fieldset legend output meter progress form table caption thead tbody tfoot tr td th colgroup col details summary aside search').split(' '));
const svgTags = new Set(('svg g path circle ellipse line rect polygon polyline defs clipPath linearGradient radialGradient stop mask pattern title desc text tspan use').split(' '));
const htmlAttrs = new Set(('id class style title lang dir hidden role alt width height loading decoding sizes slot media type name value for disabled placeholder required max min step selected checked multiple rows cols maxlength minlength readonly size open low high optimum colspan rowspan scope headers span kind datetime align bgcolor compact start reversed controls autocomplete pattern tabindex').split(' '));
const svgAttrs = new Set(('id class style role aria-hidden width height viewBox preserveAspectRatio x y x1 y1 x2 y2 d cx cy r rx ry fx fy fr points fill stroke fill-opacity stroke-opacity stroke-width stroke-linecap stroke-linejoin stroke-dasharray fill-rule clip-rule clip-path mask opacity transform gradientTransform gradientUnits patternUnits patternContentUnits patternTransform offset stop-color stop-opacity text-anchor dominant-baseline font-size font-family dx dy href').split(' '));
const htmlNS='http://www.w3.org/1999/xhtml', svgNS='http://www.w3.org/2000/svg';

export function knownPath(name) {
 return typeof name==='string' && name.length<=240 &&
 name.split('/').every(part=>/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,100}$/.test(part)) &&
 mediaByExt.has(name.split('.').at(-1).toLowerCase());
}
function cleanRef(value,assets,kinds) {
 let path=value;while(path.startsWith('./'))path=path.slice(2);
 if(!knownPath(path)||!kinds.has(assets.get(path)?.media))return null;
 return path;
}
function allowedEmbedded(value) {
 return /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}
function decode(item,required) {
 if(!item||item.media!==required||typeof item.b64!=='string'||item.b64.length>Math.ceil(one/3)*4)return null;
 const bytes=Buffer.from(item.b64,'base64');
 if(!bytes.length||bytes.length>one||bytes.toString('base64')!==item.b64)return null;
 switch(required){
  case 'image/png': if(!bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return null;break;
  case 'image/jpeg': if(!bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')))return null;break;
  case 'image/webp': if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')return null;break;
  case 'image/gif': if(!/^GIF8[79]a$/.test(bytes.toString('ascii',0,6)))return null;break;
  case 'font/woff': if(bytes.toString('ascii',0,4)!=='wOFF')return null;break;
  case 'font/woff2': if(bytes.toString('ascii',0,4)!=='wOF2')return null;break;
  case 'font/ttf':
  case 'font/otf': {
   const signature=required==='font/ttf'?0x00010000:0x4f54544f; // TrueType or OTTO
   if(bytes.length<12||bytes.readUInt32BE(0)!==signature)return null;
   const tables=bytes.readUInt16BE(4);
   if(!tables||12+tables*16>bytes.length)return null;
   break;
  }
 }
 return {media:required,bytes};
}
function srcset(value,assets) {
 const ordered=[];for(const choice of value.split(',')){
  const [url,...descriptors]=choice.trim().split(/\s+/);
  const local=cleanRef(url,assets,raster);
  if(!local||descriptors.length>1||descriptors.some(x=>!/^\d{1,6}w$|^\d{1,3}(?:\.\d{1,4})?x$/.test(x)))return null;
  ordered.push([local,...descriptors].join(' '));
 }
 return ordered.join(', ');
}
function sanitized(html,assets,warnings){
 if(!html||typeof html!=='string'||Buffer.byteLength(html)>one)return null;
 const doc=parse(html,{scriptingEnabled:false});const queue=[[doc,0]];
 let count=0, missing=false, limited=false;
 while(queue.length){
  const [parent,depth]=queue.pop();if(depth>depthMax)return null;
  parent.childNodes=parent.childNodes.filter(node=>{
   if(++count>nodesMax)return false;
   if(node.nodeName==='#text'||node.nodeName==='#documentType')return true;
   const tag=node.tagName, svg=node.namespaceURI===svgNS;
   if(!tag||!(svg?svgTags.has(tag):node.namespaceURI===htmlNS&&htmlTags.has(tag))){if(tag)limited=true;return false;}
   const av=n=>node.attrs.find(x=>x.name===n&&!x.prefix)?.value;
   if(tag==='link'){
    const href=cleanRef(av('href')||'',assets,new Set(['text/css']));
    if(av('rel')?.toLowerCase()!=='stylesheet'||!href){limited=true;return false;}
    node.attrs=[{name:'rel',value:'stylesheet'},{name:'href',value:href},...node.attrs.filter(a=>a.name==='media'&&!a.prefix)];
   }else if(tag==='meta'){
    const viewport=av('name')?.toLowerCase()==='viewport';
    if(av('http-equiv')!==undefined||(!av('charset')&&!viewport)){limited=true;return false;}
    node.attrs=viewport?[{name:'name',value:'viewport'},{name:'content',value:av('content')||'width=device-width, initial-scale=1'}]:[{name:'charset',value:'utf-8'}];
   }else{
    node.attrs=node.attrs.filter(a=>{
     if(a.prefix||a.namespace)return false;
     const k=a.name;
     if(tag==='img'&&k==='src'){
      const ref=cleanRef(a.value,assets,raster);if(ref){a.value=ref;return true;}
      if(allowedEmbedded(a.value))return true;missing=true;return false;
     }
     if((tag==='img'||tag==='source')&&k==='srcset'){
      const set=srcset(a.value,assets);if(set){a.value=set;return true;}missing=true;return false;
     }
     if(k==='href')return (tag==='a'||tag==='use')&&/^#[a-zA-Z0-9_.:-]*$/.test(a.value);
     return k.startsWith('aria-')||k.startsWith('data-')|| (svg?svgAttrs.has(k):htmlAttrs.has(k));
    });
   }
   if(node.childNodes?.length)queue.push([node,depth+1]);return true;
  });
  if(count>nodesMax)return null;
 }
 if(missing)warnings.push('Alcune immagini sono state omesse: l’anteprima usa solo risorse locali incluse e in formati supportati.');
 if(limited)warnings.push('Il render statico omette comportamenti e riferimenti non consentiti. Usa una cattura misurata per verificare l’aspetto effettivo.');
 return serialize(doc);
}

export function previewBundle(output) {
 const extra=Array.isArray(output.warnings)?output.warnings.filter(v=>typeof v==='string'&&v.trim()).slice(0,6).map(v=>v.slice(0,300)):[];
 const files=new Map(),caps=new Map();
 let bytes=0,omitted=false;
 if(output.assets&&typeof output.assets==='object'&&!Array.isArray(output.assets)){
  for(const [path,item] of Object.entries(output.assets)){
   if(files.size>=64){omitted=true;break;}
   const dat=knownPath(path)?decode(item,mediaByExt.get(path.split('.').at(-1).toLowerCase())):null;
   if(!dat||bytes+dat.bytes.length>total){omitted=true;continue;}
   bytes+=dat.bytes.length;files.set(path,dat);
  }
 }
 for(const v of viewports){
  const item=output.captures?.[v];
  if(item===undefined)continue;
  const dat=raster.has(item?.media)?decode(item,item.media):null;
  if(!dat||bytes+dat.bytes.length>total){omitted=true;continue;}
  bytes+=dat.bytes.length;caps.set(v,dat);
 }
 if(omitted)extra.push('Alcune risorse o catture sono state omesse: formato non supportato oppure limite di 512 KiB per file o 2 MiB per variante.');
 const html=sanitized(output.html,files,extra); if(html===null&&typeof output.html==='string')extra.push('Il documento supera i limiti del render statico sicuro.');
 if(!html&&!caps.size)return null;
 return {html,files,caps,warnings:extra};
}
