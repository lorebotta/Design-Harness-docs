import {constants} from 'node:fs';
import {open,stat,lstat,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute,sep,extname,join} from 'node:path';
import type {BrowserContext,Route} from 'playwright';
import {Fault} from './protocol.js';
export const ORIGIN='http://preview.invalid';
const MIME:Record<string,string>={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.svg':'image/svg+xml','.avif':'image/avif','.ico':'image/x-icon','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.otf':'font/otf'};
const POLICY="default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'; manifest-src 'none'; media-src 'none'";
const allowed=(root:string,path:string)=>{const rel=relative(root,path);return rel!==''&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep);};
export async function registerRoutes(context:BrowserContext,root:string){
 let denied=0;let count=0;let bytes=0;
 const serve=async(route:Route)=>{
  const req=route.request();
  const fail=async(status:number)=>{denied++;await route.fulfill({status,contentType:'text/plain',body:'Preview resource unavailable'});};
  try{
   if(++count>1500) return await fail(429);
   let url:URL;try{url=new URL(req.url());} catch{return await fail(403);}
   if(url.origin!==ORIGIN||url.username||url.password||!['GET','HEAD'].includes(req.method()))return await fail(403);
   let path:string;try{path=decodeURIComponent(url.pathname);}catch{return await fail(400);}
   const parts=path.split('/').filter(Boolean);
   if(parts.some(p=>p.startsWith('.')||/[\\:\u0000-\u001f]/.test(p)||['node_modules','target','vendor'].includes(p)))return await fail(403);
   let file=resolve(root,...parts);
   if(file===root||path.endsWith('/')||(await stat(file).catch(()=>null))?.isDirectory())file=join(file,'index.html');
   if(!allowed(root,file))return await fail(403);
   const mime=MIME[extname(file).toLowerCase()];
   if(!mime)return await fail(404);
   const observed=await realpath(file).catch(()=>null);
   if(!observed)return await fail(404);
   if(observed!==file||!allowed(root,observed))return await fail(403);
   if(!(await lstat(observed)).isFile())return await fail(403);
   const fd=await open(observed,constants.O_RDONLY|constants.O_NOFOLLOW);
   try {
    const s=await fd.stat();
    if(!s.isFile()||s.size>8*1024*1024||bytes+s.size>48*1024*1024)return await fail(413);
    bytes+=s.size;
    await route.fulfill({status:200,contentType:mime,headers:{'content-security-policy':POLICY,'X-Content-Type-Options':'nosniff','referrer-policy':'no-referrer','cache-control':'no-store','permissions-policy':'camera=(), microphone=(), geolocation=(), usb=()'},body:req.method()==='HEAD'?Buffer.alloc(0):await fd.readFile()});
   } finally {await fd.close();}
  }catch{await route.abort('failed').catch(()=>undefined);}
 };
 await context.route('**/*',serve);
 await context.routeWebSocket('**/*',ws=>{denied++;ws.close({code:1008,reason:'Local preview only'});});
 return ()=>({requests:count,blocked:denied,servedBytes:bytes});
}
export async function roots(argv:string[]){
 if(argv.length!==4||argv[0]!=='--root'||argv[2]!=='--artifacts')throw new Fault('STARTUP','Pass --root and --artifacts explicitly');
 const root=await realpath(argv[1]!),artifacts=await realpath(argv[3]!);
 if(!(await stat(root)).isDirectory()||!(await stat(artifacts)).isDirectory()||root===artifacts||allowed(root,artifacts)||allowed(artifacts,root))throw new Fault('STARTUP','Use separate candidate and private evidence directories');
 return {root,artifacts};
}
