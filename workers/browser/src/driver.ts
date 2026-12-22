import {chromium, type Browser,type BrowserContext,type Locator,type Page} from 'playwright';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import {createHash} from 'node:crypto';
import {readFile,writeFile,stat,lstat} from 'node:fs/promises';
import {Fault,parseInput,type Request,type Step} from './protocol.js';
import {registerRoutes,ORIGIN} from './origin.js';
import {inspectPage} from './inspect.js';
import {checkImages} from './images.js';
import {previewReady} from './preview-readiness.js';
const require=createRequire(import.meta.url);
const axeScript=require.resolve('axe-core/axe.min.js');
const manifest=join(dirname(require.resolve('playwright-core/package.json')),'browsers.json');
export const expectedVersion=(JSON.parse(await readFile(manifest,'utf8')).browsers as {name:string;browserVersion?:string}[]).find(x=>x.name==='chromium-headless-shell')?.browserVersion;
type Ref={id:string;sha256:string;size:number;media:string};
async function artifact(folder:string,raw:Buffer|string,ext:string,media:string):Promise<Ref>{
 const data=typeof raw==='string'?Buffer.from(raw):raw;
 if(data.length>24*1024*1024)throw new Fault('ARTIFACT_TOO_LARGE','Evidence exceeds per-file limit');
 const sha256=createHash('sha256').update(data).digest('hex'),id=sha256+'.'+ext,path=join(folder,id);
 try{await writeFile(path,data,{flag:'wx',mode:0o600});}
 catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw new Fault('ARTIFACT_WRITE','Could not save evidence');if(!(await lstat(path)).isFile()||createHash('sha256').update(await readFile(path)).digest('hex')!==sha256)throw new Fault('ARTIFACT_CONFLICT','Existing evidence is inconsistent');}
 return {id,sha256,size:data.length,media};
}
async function eventually(predicate:()=>Promise<boolean>){
 const until=Date.now()+2500;do{if(await predicate())return;await new Promise(r=>setTimeout(r,50));}while(Date.now()<until);
 throw new Error('Expected state did not settle');
}
const normalized=(value:string)=>value.trim().replace(/\s+/gu,' ');
// A visually replaced radio can sit under a different row. Use its one
// native label as the hit target and require a browser click on the radio.
// Never force a click, dispatch a synthetic event or retry an action.
async function clickRadio(target:Locator){
 const handle=await target.evaluateHandle(el=>{
  if(!(el instanceof HTMLInputElement)||el.type!=='radio'||getComputedStyle(el).opacity!=='0')return null;
  const box=el.getBoundingClientRect();
  if(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===el)return null;
  const label=el.labels?.length===1?el.labels[0]:null;
  return label?.control===el&&label.checkVisibility({opacityProperty:true,visibilityProperty:true})?label:null;
 });
 try{
  const label=handle.asElement();
  if(!label)return await target.click();
  if(!await target.isEnabled())throw Error('Disabled radio');
  const probe=await target.evaluateHandle(el=>{
   const state={clicked:false};
   el.addEventListener('click',e=>{state.clicked=e.isTrusted&&e.target===el;},{capture:true,once:true});
   return state;
  });
  try{
   await label.click();
   if(!await probe.evaluate(s=>s.clicked)||!await target.isChecked())throw Error('Radio not activated');
  }finally{await probe.dispose();}
 }finally{await handle.dispose();}
}
async function runSteps(p:Page,steps:Step[],reopen:()=>Promise<Page>){
 const checks:{index:number;action:string;ok:boolean;code?:string}[]=[];
 for(const [index,s] of steps.entries()){
  try{
   const l=s.role?p.getByRole(s.role,{name:s.name,exact:true}):null;
   if(s.action==='back') await p.goBack({waitUntil:'domcontentloaded'});
   else if(s.action==='reopen') p=await reopen();
   else if(s.action==='press') await p.keyboard.press(s.value!);
   else if(s.action==='expectURL'){await p.waitForURL(u=>u.origin===ORIGIN && u.pathname+u.search+u.hash===s.value,{timeout:2500});}
   else if(l){
    switch(s.action){
     case 'click':if(s.role==='radio')await clickRadio(l);else await l.click();break;
     case 'focus':await l.focus();break;
     case 'fill':await l.fill(s.value!);break;case 'select':await l.selectOption(s.value!);break;
     case 'check':await l.check();break;case 'expectVisible':await l.waitFor({state:'visible'});break;
     case 'expectText':await eventually(async()=>(await l.innerText()).includes(s.value!));break;
     case 'expectExactText':await eventually(async()=>await l.isVisible()&&normalized(await l.innerText())===normalized(s.value!));break;
     case 'expectValue':await eventually(async()=>await l.inputValue()===s.value);break;
     case 'expectDisabled':await eventually(()=>l.isDisabled());break;
     case 'expectFocus':await eventually(()=>l.evaluate(el=>{
       if(el!==el.ownerDocument.activeElement)return false;
       // DOM focus still exists behind an opaque overlay. Sample visible hit areas
       // of the actual line boxes, not the empty envelope between wrapped lines.
       // This diagnostic is not a contrast/focus-ring or WCAG conformance test.
       for(const box of Array.from(el.getClientRects())){
        const x0=Math.max(0,box.left),y0=Math.max(0,box.top),w=Math.min(innerWidth,box.right)-x0,h=Math.min(innerHeight,box.bottom)-y0;
        if(w<=0||h<=0)continue;
        for(const x of [0.1,0.5,0.9]) for(const y of [0.1,0.5,0.9]){
          const hit=document.elementFromPoint(x0+w*x,y0+h*y);
          if(hit&&(el===hit||el.contains(hit)))return true;
        }
       }
       return false;
     }));break;
     default:throw new Error('Unsupported target action');
    }
   }else throw new Error('Unsupported action');
   checks.push({index,action:s.action,ok:true});
  }catch{checks.push({index,action:s.action,ok:false,code:'STEP_FAILED'});break;}
 }
 return checks;
}
async function auditPage(page:Page){
    await page.addScriptTag({path:axeScript});
    return page.evaluate(async()=>{
     const axe=(globalThis as unknown as {axe:{run:(root:Document,opts:unknown)=>Promise<{violations:{id:string;impact:string;nodes:{html:string}[]}[];incomplete:{id:string;nodes:unknown[]}[];passes:unknown[]}>}}).axe;
     const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
     return {violations:r.violations.map(v=>({rule:v.id,impact:v.impact,count:v.nodes.length,where:v.nodes.slice(0,3).map(n=>n.html.slice(0,240))})),incomplete:r.incomplete.map(v=>({rule:v.id,count:v.nodes.length})),passes:r.passes.length};
    });
}
function routeDigest(url:URL){
 return createHash('sha256').update(url.pathname+url.search+url.hash).digest('hex');
}
export class Driver {
 private browser:Browser|undefined;
 constructor(private root:string,private bundle:string){}
 async close(){const b=this.browser;this.browser=undefined;if(b)await b.close().catch(()=>{});}
 async request(req:Request){
  if(req.op==='hello')return {major:1,capabilities:['capture','inspect','exercise','audit','close'],browserEngine:'chromium',expectedBrowser:expectedVersion,origin_id:'preview1',transport:'local-static',maxLine:1048576};
  if(req.op==='close'){await this.close();return {closed:true};}
  const input=parseInput(req.input,req.op);
  if(!this.browser){
   try{this.browser=await chromium.launch({headless:true,chromiumSandbox:true,timeout:Math.min(15000,req.timeout_ms),executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined,
     args:['--disable-background-networking','--disable-sync','--disable-extensions','--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--host-resolver-rules=MAP * ~NOTFOUND'],
     env:Object.fromEntries(['PATH','HOME','TMPDIR','TMP','TEMP','SystemRoot','SYSTEMROOT','LD_LIBRARY_PATH'].filter(k=>process.env[k]).map(k=>[k,process.env[k]!]))});}
   catch{throw new Fault('BROWSER_UNAVAILABLE','Install the pinned Chromium with its native sandbox; check host support',true);}
   if(this.browser.version()!==expectedVersion){await this.close();throw new Fault('BROWSER_VERSION_MISMATCH','Use the Chromium matching the worker lockfile');}
  }
  let ctx:BrowserContext|undefined; let timer:ReturnType<typeof setTimeout>|undefined;
  const doWork=async()=>{
   ctx=await this.browser!.newContext({viewport:{width:input.viewport.width,height:input.viewport.height},deviceScaleFactor:input.viewport.dpr,locale:input.locale,timezoneId:'UTC',colorScheme:'light',reducedMotion:input.reduced_motion?'reduce':'no-preference',serviceWorkers:'block',acceptDownloads:false,permissions:[],proxy:{server:'http://127.0.0.1:9',bypass:'<-loopback>'}});
   ctx.setDefaultTimeout(Math.min(3500,req.timeout_ms));ctx.setDefaultNavigationTimeout(Math.min(10000,req.timeout_ms));
   const context=ctx,network=await registerRoutes(context,this.root);
   const errs={pageErrors:0,consoleErrors:0,failedRequests:0,httpErrors:0};
   await context.clock.setFixedTime(new Date('2026-12-15T09:00:00Z'));
   // Snapshots would copy every photo of the site into each trace, past the size limit.
   if(req.op==='exercise')await ctx.tracing.start({screenshots:true,snapshots:false,sources:false});
   let page:Page,readiness=true,measuredMotion:boolean|undefined;
   const closeExtra=(other:Page)=>{if(other!==page)void other.close().catch(()=>{});};
   const open=async()=>{
    page=await context.newPage();
    // Observe the media query on the blank document, before site scripts can
    // modify its APIs. A reopened exercise must keep the same context setting.
    if(req.op==='exercise'){
     const motion=await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
     if(motion!==input.reduced_motion)throw new Fault('MOTION_MODE_MISMATCH','Browser motion setting differs from the requested exercise');
     measuredMotion=motion;
    }
    context.on('page',closeExtra);
    page.on('dialog',d=>void d.dismiss().catch(()=>{}));page.on('download',d=>void d.cancel().catch(()=>{}));
    page.on('pageerror',()=>{errs.pageErrors++;});page.on('console',m=>{if(m.type()==='error')errs.consoleErrors++;});
    page.on('requestfailed',()=>{errs.failedRequests++;});page.on('response',r=>{if(r.status()>=400)errs.httpErrors++;});
    const resp=await page.goto(ORIGIN+input.route,{waitUntil:'domcontentloaded'});
    if(!resp||resp.status()>=400)throw new Fault('PREVIEW_NOT_FOUND','Preview route is unavailable');
    const ready=await page.evaluate(previewReady);
    readiness=readiness&&ready;
    return page;
   };
   const reopen=async()=>{
    // Keep the isolated context and its origin storage. Reloading the same
    // tab would also keep sessionStorage and could conceal a loss of data.
    await page.close();
    context.off('page',closeExtra);
    return open();
   };
   page=await open();
   const checks=req.op==='exercise'?await runSteps(page,input.steps,reopen):[];
   const flowPassed=req.op==='exercise'?checks.length===input.steps.length&&checks.every(s=>s.ok):null;
   // This audit belongs to the exact page reached by the observed flow, not
   // a fresh page at the opening URL. Missing or failed observations never audit.
   const reachedURL=new URL(page.url());
   if(reachedURL.origin!==ORIGIN)throw new Fault('PREVIEW_ORIGIN_CHANGED','The final page is outside its assigned preview');
   // Text still waiting for the scroll is read as it will arrive, not half faded.
   if(input.audit_reached&&flowPassed)await page.emulateMedia({reducedMotion:'reduce'});
   const reachedAudit=input.audit_reached&&flowPassed
     ?{finalRouteSha256:routeDigest(reachedURL),stepIndex:checks.length-1,report:await auditPage(page)}:undefined;
   if(reachedAudit)await page.emulateMedia({reducedMotion:input.reduced_motion?'reduce':'no-preference'});

   const refs:Ref[]=[];const emit=async(data:unknown,ext='json',media='application/json')=>{const ref=await artifact(this.bundle,Buffer.isBuffer(data)?data:typeof data==='string'?data:JSON.stringify(data),ext,media);refs.push(ref);return ref.id;};
   const finalURL=new URL(page.url());
   if(finalURL.origin!==ORIGIN)throw new Fault('PREVIEW_ORIGIN_CHANGED','The final page is outside its assigned preview');
   // The original requested route and a subsequent interactive state are not the
   // same evidence; retain identity of the latter without logging query values.
   const finalRouteSha256=routeDigest(finalURL);
   if(reachedAudit&&(reachedAudit.finalRouteSha256!==finalRouteSha256||reachedURL.href!==page.url()))
    throw new Fault('REACHED_STATE_CHANGED','The reached route changed during its audit');

   // Playwright finishes finite transitions during the screenshot. Measure static
   // geometry afterwards so the graph and section clips use that same layout.
   const viewportShot=()=>page.screenshot({animations:'disabled',caret:'hide',timeout:8000});
   const staticShot=req.op==='capture'?await viewportShot():undefined;
   const g=await inspectPage(page),graph=await emit(g),warnings:string[]=[];
   if(!readiness)warnings.push('READINESS_INCOMPLETE');if(g.truncated)warnings.push('DOM_SAMPLE_TRUNCATED');
   const evidence:Record<string,string>={graph};
   const imageChecks=staticShot&&input.required_images
     ?await checkImages(page,staticShot,input.required_images,input.whole_images??[],async(kind,shot)=>{
        evidence['without_'+kind]=await emit(shot,'png','image/png');
     }):undefined;
   if(req.op==='capture'||req.op==='exercise'){
    evidence.viewport=await emit(staticShot??await viewportShot(),'png','image/png');
    const [w,h]=g.metrics.document;
    if((w??0)*(h??0)*input.viewport.dpr**2<=18_000_000 && (h??Infinity)<=14000){
      // Pictures further down load on scroll; a full page without them looks broken.
      await page.evaluate(async()=>{
       const lazy=Array.from(document.images).filter(image=>image.loading==='lazy').slice(0,60);
       for(const image of lazy)image.loading='eager';
       await Promise.race([Promise.allSettled(lazy.map(image=>image.decode())),new Promise(done=>setTimeout(done,3000))]);
      });
      // What waits for the scroll has not arrived yet: the still version is the whole page.
      await page.emulateMedia({reducedMotion:'reduce'});
      evidence.full=await emit(await page.screenshot({fullPage:true,animations:'disabled',caret:'hide',timeout:8000}),'png','image/png');
      await page.emulateMedia({reducedMotion:input.reduced_motion?'reduce':'no-preference'});
    }else warnings.push('FULL_PAGE_LIMIT');
    evidence.accessibility=await emit((await page.locator('body').ariaSnapshot({timeout:3000})).slice(0,160000),'txt','text/plain');
    // Clip real visible sections without scrolling, hiding subjects or changing state.
    if(req.op==='capture'){
     const offset=await page.evaluate(()=>({x:scrollX,y:scrollY}));
     let cropped=0;for(const n of g.nodes){
      if(cropped===2)break;if(!n.visible||n.offscreen||!['section','article','region','figure','form'].includes(n.role))continue;
      const [x=0,y=0,width=0,height=0]=n.box;
      const left=Math.max(0,Math.floor(x-offset.x)),top=Math.max(0,Math.floor(y-offset.y));
      const cw=Math.min(input.viewport.width,Math.ceil(x+width-offset.x))-left;
      const ch=Math.min(input.viewport.height,Math.ceil(y+height-offset.y))-top;
      if(cw<96||ch<48)continue;
      evidence['section'+(++cropped)]=await emit(await page.screenshot({clip:{x:left,y:top,width:cw,height:ch},animations:'disabled',caret:'hide',timeout:4500}),'png','image/png');
     }
    }
    if(req.op==='exercise'){
     const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const d=await mkdtemp(join(tmpdir(),'dh-trace-'));const f=join(d,'trace.zip');
     try{await ctx.tracing.stop({path:f});if((await stat(f)).size<=24*1024*1024)evidence.trace=await emit(await readFile(f),'zip','application/zip');else warnings.push('TRACE_LIMIT');}finally{await rm(d,{recursive:true,force:true});}
    }
   }
   if(reachedAudit)evidence.audit_reached=await emit(reachedAudit);
   let audit:unknown;
   if(req.op==='audit'){
    // Text still waiting for the scroll must be readable too.
    await page.emulateMedia({reducedMotion:'reduce'});
    audit=await auditPage(page);evidence.audit=await emit(audit);
   }
   return {ready:readiness,subject:{candidate:input.candidate,route:input.route,state:input.state,viewport:input.viewport,browser:this.browser!.version(),reduced_motion:measuredMotion,finalRouteSha256},files:refs.map(r=>r.id),artifacts:refs,evidence,warnings,metrics:g.metrics,checks,imageChecks,flowPassed,network:network(),errors:errs,...(audit?{audit}:{}),...(reachedAudit?{reachedAudit}:{})};
  };
  try{return await Promise.race([doWork(),new Promise<never>((_,r)=>{timer=setTimeout(()=>r(new Fault('RENDER_TIMEOUT','Worker request exceeded deadline',req.op!=='exercise')),req.timeout_ms);})]);}
  finally{clearTimeout(timer);await ctx?.close().catch(()=>{});}
 }
}
