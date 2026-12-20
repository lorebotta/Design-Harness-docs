import type {Page} from 'playwright';
import type {RequiredImages} from './protocol.js';
import {ORIGIN} from './origin.js';

type Box={left:number;top:number;right:number;bottom:number};
type Subject={file:string;selector:string;box:Box;whole:boolean};

// These two functions run in an isolated Chromium world. The preview must not
// supply the currentSrc getter, pixel reader, or the selector used by the probe.
function subjects({origin,files,wholeFiles}:{origin:string;files:string[];wholeFiles:string[]}){
 const result:Subject[]=[];
 const urls=new Map(files.map(file=>[new URL(file,location.href).pathname,file]));
 for(const img of document.images){
  if(!img.complete||!img.naturalWidth||!img.currentSrc)continue;
  const url=new URL(img.currentSrc),file=urls.get(url.pathname);
  if(url.origin!==origin||!file)continue;
  const style=getComputedStyle(img),r=img.getBoundingClientRect();
  if(style.visibility!=='visible'||style.content!=='normal'||r.width<=0||r.height<=0||
    r.left>=innerWidth||r.top>=innerHeight||r.right<=0||r.bottom<=0)continue;
  const whole=wholeFiles.includes(file);
  const box={left:r.left,top:r.top,right:r.right,bottom:r.bottom};
  if(whole){
   box.left+=parseFloat(style.borderLeftWidth)+parseFloat(style.paddingLeft);
   box.right-=parseFloat(style.borderRightWidth)+parseFloat(style.paddingRight);
   box.top+=parseFloat(style.borderTopWidth)+parseFloat(style.paddingTop);
   box.bottom-=parseFloat(style.borderBottomWidth)+parseFloat(style.paddingBottom);
   const w=box.right-box.left,h=box.bottom-box.top;
   if(w<=0||h<=0||box.left<0||box.top<0||box.right>innerWidth||box.bottom>innerHeight)continue;
   const fit=style.objectFit;
   if(fit==='none'&&(img.naturalWidth>w||img.naturalHeight>h))continue;
   // Allow the browser's subpixel rounding of an intrinsic aspect ratio.
   if((fit==='fill'||fit==='cover')&&Math.abs(w*img.naturalHeight-h*img.naturalWidth)>Math.max(img.naturalWidth,img.naturalHeight)/64)continue;
   if(!style.objectPosition.split(' ').every(v=>/^\d+(?:\.\d+)?%$/.test(v)&&parseFloat(v)<=100))continue;
   if((style.getPropertyValue('object-view-box')||'none')!=='none')continue;
  }
  let selector='',safe=true;
  for(let el:Element|null=img;el;el=el.parentElement){
   const s=getComputedStyle(el);
   if(whole&&(s.transform!=='none'||s.rotate!=='none'||s.scale!=='none'||s.filter!=='none'||
     s.mixBlendMode!=='normal'||s.opacity!=='1'||s.zoom!=='1')){safe=false;break;}
   if(el.parentElement)selector='>:nth-child('+(Array.prototype.indexOf.call(el.parentElement.children,el)+1)+')'+selector;
  }
  if(safe)result.push({file,selector:':root'+selector,box,whole});
 }
 return result;
}

async function compare({box,shots}:{box:Box;shots:string[]}){
 const pixels=async (src:string)=>{
  // Decode in memory, even when the preview disallows data: images.
  const raw=atob(src),bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  const img=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
  const canvas=new OffscreenCanvas(img.width,img.height),ctx=canvas.getContext('2d')!;
  ctx.drawImage(img,0,0);
  img.close();
  return ctx.getImageData(0,0,canvas.width,canvas.height).data;
 };
 const before=await pixels(shots[0]!),after=await pixels(shots[1]!);
 const width=innerWidth*devicePixelRatio;
 let changedPixels=0;
 for(let i=0;i<before.length;i+=4){
  if(before[i]===after[i]&&before[i+1]===after[i+1]&&before[i+2]===after[i+2])continue;
  const x=(i/4%width)/devicePixelRatio,y=Math.floor(i/4/width)/devicePixelRatio;
  if(x+1/devicePixelRatio<=box.left||x>=box.right||y+1/devicePixelRatio<=box.top||y>=box.bottom)return {reason:'UNSTABLE_VIEWPORT'};
  ++changedPixels;
 }
 if(!changedPixels)return {reason:'NO_VISIBLE_DIFFERENCE'};
 if(shots.length===4){
  // Opposite opaque backgrounds must reach every interior pixel of the
  // content box. This also catches pointer-events:none overlays and clipping.
  const left=Math.ceil(box.left*devicePixelRatio),right=Math.floor(box.right*devicePixelRatio);
  const top=Math.ceil(box.top*devicePixelRatio),bottom=Math.floor(box.bottom*devicePixelRatio);
  if(left>=right||top>=bottom)return {reason:'NO_INTERIOR_PIXEL'};
  const black=await pixels(shots[2]!),white=await pixels(shots[3]!);
  for(let y=top;y<bottom;y++){
   for(let x=left;x<right;x++){
    const i=4*(y*width+x);
    if(black[i]!==0||black[i+1]!==0||black[i+2]!==0||white[i]!==255||white[i+1]!==255||white[i+2]!==255)return {reason:'WHOLE_IMAGE_OBSCURED'};
   }
  }
 }
 return {changedPixels};
}

export async function checkImages(page:Page,baseline:Buffer,required:RequiredImages,whole:string[],save:(kind:string,shot:Buffer)=>Promise<void>){
 const session=await page.context().newCDPSession(page);
 try{
  const {frameTree}=await session.send('Page.getFrameTree');
  const {executionContextId}=await session.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id});
  async function run<T,R>(fn:(arg:T)=>R,arg:T):Promise<Awaited<R>>{
   const reply=await session.send('Runtime.callFunctionOn',{executionContextId,functionDeclaration:fn.toString(),
     arguments:[{value:arg}],returnByValue:true,awaitPromise:true});
   if(reply.exceptionDetails)throw new Error('Image observation unavailable');
   return reply.result.value;
  }
  const shot=(style?:string)=>page.screenshot({animations:'disabled',caret:'hide',timeout:8000,style});
  const checks=[];
  for(const [kind,files] of Object.entries(required)){
   const wholeFiles=kind==='logo'?files:whole;
   const candidates=await run(subjects,{origin:ORIGIN,files,wholeFiles});
   let reason='NO_VERIFIABLE_LOCAL_IMG',proof;
   for(const subject of candidates){
    // Displace only the replaced content. Hiding the element would also
    // remove borders/backgrounds, falsely crediting an invisible photograph.
    const probe=(extra='')=>shot(subject.selector+'{transition:none!important;object-position:-10000000px -10000000px!important;'+extra+'}');
    const without=await probe();
    if(without.equals(baseline)){reason='NO_VISIBLE_DIFFERENCE';continue;}
    const shots=[baseline,without];
    if(subject.whole)shots.push(await probe('background:#000!important'),await probe('background:#fff!important'));
    if(!(await shot()).equals(baseline)){reason='UNSTABLE_VIEWPORT';break;}
    const diff=await run(compare,{box:subject.box,shots:shots.map(b=>b.toString('base64'))});
    if(diff.reason){reason=diff.reason;continue;}
    await save(kind,without);
    proof={file:subject.file,whole:subject.whole,changedPixels:diff.changedPixels,box:subject.box};
    break;
   }
   checks.push({kind,files,...(proof??{reason})});
  }
  return checks;
 }finally{await session.detach().catch(()=>{});}
}
