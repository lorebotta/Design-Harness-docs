// Sees public pages as a visitor would, and lays images out on labelled sheets.
// One request on stdin, files in the given folder, one JSON reply on stdout.
// Pages are data: nothing they contain is followed as an instruction.
import {createHash} from 'node:crypto';
import {lookup} from 'node:dns/promises';
import http from 'node:http';
import {connect} from 'node:net';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {publicAddress, publicPage, robots} from '../../apps/desktop/research.mjs';

const DESKTOP={width:1440,height:900}, PHONE={width:390,height:844};
const MAX_BYTES=160*1024*1024, MAX_IMAGE=12*1024*1024;
const fault=code=>Error(code);

// Chromium has no other way out. Resolve once, refuse private addresses, then
// connect to exactly the address that was checked (no DNS rebinding window).
export async function gateway(resolve=lookup, dial=connect, limit=MAX_BYTES) {
  let bytes=0, refused=0;
  const sockets=new Set();
  const track=s=>{sockets.add(s);s.on('close',()=>sockets.delete(s));s.on('error',()=>s.destroy());};
  const server=http.createServer((_,res)=>{refused++;res.writeHead(403).end();});
  server.on('connection',track);
  server.on('connect',async(req,client)=>{
    const deny=()=>{refused++;client.end('HTTP/1.1 403 Forbidden\r\n\r\n');};
    const m=/^([a-z0-9.-]{1,253}):443$/i.exec(req.url);
    if(!m||bytes>limit)return deny();
    try{
      publicPage('https://'+m[1].toLowerCase()+'/');
      const found=await resolve(m[1],{family:4,all:true});
      if(!found.length||!found.every(a=>publicAddress(a.address)))return deny();
      const remote=dial({host:found[0].address,port:443});
      track(remote);
      remote.once('connect',()=>client.write('HTTP/1.1 200 Connection Established\r\n\r\n'));
      remote.on('data',d=>{bytes+=d.length;if(bytes>limit){remote.destroy();client.destroy();}});
      client.on('close',()=>remote.destroy());remote.on('close',()=>client.end());
      client.pipe(remote);remote.pipe(client);
    }catch{deny();}
  });
  await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));
  return {url:'http://127.0.0.1:'+server.address().port, stats:()=>({bytes,refused}),
    close:()=>{for(const s of sockets)s.destroy();server.close();}};
}

function start(proxy, live) {
  return chromium.launch({headless:true,chromiumSandbox:true,timeout:20000,
    executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined,
    ...proxy&&{proxy:{server:proxy,bypass:'<-loopback>'}},
    args:['--disable-background-networking','--disable-sync','--disable-extensions','--disable-quic',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',...proxy?[]:['--host-resolver-rules=MAP * ~NOTFOUND'],
      // Award-winning pages draw with WebGL: on the processor alone they stall the computer.
      ...live&&process.platform==='win32'?['--use-angle=d3d11','--enable-gpu']:[]],
    env:Object.fromEntries(['PATH','HOME','TMPDIR','TMP','TEMP','SystemRoot','SYSTEMROOT','LD_LIBRARY_PATH']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))});
}

async function visit(browser, url, viewport, seen, blocked=['media']) {
  const agent=`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version()} Safari/537.36 DesignHarness/0.1 (public page research)`;
  const context=await browser.newContext({viewport,deviceScaleFactor:1,locale:'it-IT',userAgent:agent,
    serviceWorkers:'block',acceptDownloads:false,permissions:[],isMobile:viewport.width<500,hasTouch:viewport.width<500});
  // Look only: no analytics beacons, form posts, audio or video.
  await context.route('**/*',route=>{
    const r=route.request();
    return ['GET','HEAD'].includes(r.method())&&![...blocked,'websocket','eventsource','ping'].includes(r.resourceType())
      ?route.continue():route.abort();
  });
  const page=await context.newPage();
  page.on('dialog',d=>void d.dismiss().catch(()=>{}));
  if(seen)page.on('response',async r=>{
    if(r.request().resourceType()!=='image'||r.status()!==200||seen.size>=160)return;
    const type=(r.headers()['content-type']||'').split(';')[0];
    if(!/^image\/(png|jpeg|webp|avif)$/.test(type))return;
    const body=await r.body().catch(()=>null);
    if(body&&body.length>1500&&body.length<=MAX_IMAGE)seen.set(r.url(),{type,body});
  });
  try{
    const reply=await page.goto(url,{waitUntil:'domcontentloaded',timeout:25000});
    if(!reply||reply.status()>=400||new URL(page.url()).protocol!=='https:')throw fault('PAGE_UNAVAILABLE');
    await page.waitForLoadState('load',{timeout:9000}).catch(()=>{});
    await settle(page);
    return page;
  }catch(e){await context.close();throw e.message==='PAGE_UNAVAILABLE'?e:fault('PAGE_UNAVAILABLE');}
}

// Decline optional tracking the way a careful visitor would; then uncover the
// page if the notice is still in front. Reveal content that waits for scrolling.
export async function settle(page) {
  await page.waitForTimeout(900);
  const no=/^(rifiuta(?: tutt[oi]| e chiudi| i cookie)?|continua senza accettare|solo (?:i )?(?:necessari|tecnici)|(?:accetta )?solo (?:i )?cookie necessari|reject(?: all)?(?: cookies)?|decline(?: all)?|deny(?: all)?|refuse(?: all)?|only necessary|necessary only|use necessary cookies only|×|✕|x)$/i;
  // Only controls that stay on the page: a footer link called "X" is a social profile.
  const button=page.locator('button,[role=button]:not([href]),a:not([href]),a[href^="#"],a[href^="javascript:"]').filter({hasText:no}).first();
  if(await button.isVisible().catch(()=>false))await button.click({timeout:1500}).catch(()=>{});
  await page.evaluate(async()=>{
    const pause=t=>new Promise(r=>setTimeout(r,t));
    const end=Math.min(document.documentElement.scrollHeight,16000);
    for(let y=0;y<end;y+=700){scrollTo({top:y,behavior:'instant'});await pause(90);}
    scrollTo({top:0,behavior:'instant'});await pause(500);
    for(const e of document.querySelectorAll('body *')){
      const s=getComputedStyle(e);
      if((s.position==='fixed'||s.position==='sticky')&&/cookie|consent|gdpr|privacy|iubenda|onetrust|cky|cmp|didomi/i.test(e.id+' '+e.className+' '+(e.getAttribute('aria-label')||'')))
        e.style.setProperty('display','none','important');
    }
    document.documentElement.style.setProperty('overflow','visible','important');
  }).catch(()=>{});
}

// Newsletter and country dialogs hide the page that is being studied.
async function uncover(page, rest=300) {
  if(rest)await page.keyboard.press('Escape').catch(()=>{});
  await page.evaluate(()=>{
    // Some notices live in a shadow root, where only the host can be reached.
    for(const e of document.querySelectorAll('[id*=axeptio],[id*=usercentrics],[id*=iubenda-cs],[id*=onetrust],[id*=didomi],[id*=cookiebot i],[id=awwwards]'))e.style?.setProperty('display','none','important');
    for(const e of document.querySelectorAll('body *')){
      const r=e.getBoundingClientRect();
      if(getComputedStyle(e).position==='fixed'&&r.height>40&&/cookie|politica sulla privacy|privacy policy/i.test(e.innerText)&&e.innerText.length<1500){e.style.setProperty('display','none','important');continue;}
      if(getComputedStyle(e).position!=='fixed'||r.width*r.height<innerWidth*innerHeight*0.12||r.height<200)continue;
      if(e.matches('[role=dialog],[aria-modal=true]')||e.querySelector('[role=dialog],[aria-modal=true]')
        ||/modal|popup|overlay|drawer|klaviyo|newsletter|geo|attentive|privy|justuno/i.test(e.id+' '+e.className+' '+(e.title||''))||e.matches('iframe')
        ||e.querySelector('form,input[type=email],[aria-label*=close i],[aria-label*=chiudi i],[class*=close i]')&&r.width<innerWidth*.8&&r.x>innerWidth*.1)e.style.setProperty('display','none','important');
    }
  }).catch(()=>{});
  await page.waitForTimeout(rest);
}

// What a visitor reads and sees. Runs in the page; returns plain data only.
function observe() {
  const clean=(s,n=600)=>(s||'').replace(/\s+/g,' ').trim().slice(0,n);
  const shown=e=>{const r=e.getBoundingClientRect();return r.width>1&&r.height>1&&e.checkVisibility({opacityProperty:true,visibilityProperty:true});};
  const abs=u=>{try{return new URL(u,location.href).href;}catch{return null;}};
  const texts=[],used=new Set();
  for(const e of document.querySelectorAll('h1,h2,h3,h4,p,li,dt,dd,blockquote,figcaption,address,td,button,a')){
    if(!shown(e)||e.closest('nav,script,style,noscript'))continue;
    if(/^(LI|DD|TD|BLOCKQUOTE)$/.test(e.tagName)&&e.querySelector('p,h1,h2,h3,h4,li'))continue;
    const t=clean(e.innerText);
    if(t.length<3||used.has(t))continue;
    used.add(t);
    texts.push([/^H[1-4]$/.test(e.tagName)?e.tagName.toLowerCase():/^(A|BUTTON)$/.test(e.tagName)?'action':'text',t]);
  }
  const links=[...document.querySelectorAll('a[href]')].map(a=>({text:clean(a.innerText||a.getAttribute('aria-label')||'',80),url:abs(a.getAttribute('href')),nav:!!a.closest('nav,header')})).filter(l=>l.url);
  const weight={},faces={};
  const rgb=c=>{const m=/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(c);return m&&+(m[4]??1)>0.6?'#'+[1,2,3].map(i=>(+m[i]).toString(16).padStart(2,'0')).join(''):null;};
  for(const e of [...document.querySelectorAll('body,body *')].slice(0,4000)){
    if(!shown(e))continue;
    const s=getComputedStyle(e),r=e.getBoundingClientRect();
    const back=rgb(s.backgroundColor);if(back)weight[back]=(weight[back]||0)+Math.min(r.width*r.height,3e6);
    const own=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.nodeValue.trim()).join('').length;
    if(own){
      const ink=rgb(s.color);if(ink)weight[ink]=(weight[ink]||0)+own*180;
      const face=s.fontFamily.split(',')[0].replace(/["']/g,'').trim();faces[face]=(faces[face]||0)+own;
    }
  }
  const top=(o,n)=>Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,n).map(x=>x[0]);
  const words=document.title.toLowerCase().split(/[^\p{L}\d]+/u).filter(w=>w.length>3),images=[];
  const add=(e,url,alt)=>{
    const r=e.getBoundingClientRect(),u=abs(url);
    if(!u||r.width<48||r.height<32||!shown(e))return;
    const hint=[u.split('/').pop(),alt,e.className,e.id,e.closest('a,div')?.className].join(' ');
    images.push({url:u,alt:clean(alt,160),area:Math.round(r.width*r.height),top:Math.round(r.y+scrollY),
      mark:(/logo|marchio|brand/i.test(hint)?2:0)+(e.closest('header,nav')&&r.height<140&&r.width<420?2:0)
        +(words.some(w=>hint.toLowerCase().includes(w))?1:0)-(e.closest('footer')||r.y+scrollY>1200?2:0)});
  };
  for(const e of document.images)add(e,e.currentSrc||e.src,e.alt);
  for(const e of [...document.querySelectorAll('body *')].slice(0,4000)){
    const m=/url\("?([^")]+)"?\)/.exec(getComputedStyle(e).backgroundImage);
    if(m)add(e,m[1],e.getAttribute('aria-label')||'');
  }
  return {title:clean(document.title,200),description:clean(document.querySelector('meta[name=description]')?.content,400),
    lang:document.documentElement.lang.slice(0,12),texts,links,colors:top(weight,8),fonts:top(faces,5),images,
    height:document.documentElement.scrollHeight};
}

const RELATED=/(?:^|[-/])(?:studio|sala|sede|chi-siamo|team|about|galleria|gallery|foto|photos?|interni|spazi|locale|menu|ristorante|negozio|servizi|services|prodotti|portfolio|progetti|projects|works?|contatti|contact|orari|prenota)(?:[./-]|$)/i;

// Some pages scroll inside a box, or stay locked behind a notice: the document
// itself is one screen tall. Let the box grow, then wake what waits for scrolling.
export async function unfold(page) {
  const held=await page.evaluate(()=>{
    if(document.documentElement.scrollHeight>innerHeight*1.1)return false;
    let box=[document.body,...document.querySelectorAll('body *')].find(e=>e.scrollHeight>innerHeight*1.2
      &&e.clientWidth>=innerWidth*.9&&e.clientHeight>=innerHeight*.7);
    const found=!!box;
    for(;box;box=box.parentElement)
      for(const [k,v] of [['overflow','visible'],['height','auto'],['max-height','none'],['position','static']])box.style.setProperty(k,v,'important');
    return found;
  }).catch(()=>false);
  if(held)await settle(page);
  return page;
}

// Down to the footer. Chromium cannot draw a picture taller than 16384 pixels
// and the archive refuses files over 32 MB: past either, say that it is cut.
const TALL=16000, MAX_PICTURE=30*1024*1024;
export async function shoot(page, name, out) {
  const size=page.viewportSize(),files={},whole=await page.evaluate(()=>document.documentElement.scrollHeight);
  let height=Math.min(whole,TALL);
  const save=async(key,bytes)=>{files[key]=`${name}-${key}.png`;await writeFile(join(out,files[key]),bytes,{flag:'wx'});};
  await save('view',await page.screenshot({animations:'disabled',caret:'hide',timeout:15000}));
  if(whole>size.height){
    const take=()=>page.screenshot({fullPage:true,animations:'disabled',caret:'hide',timeout:30000,clip:{x:0,y:0,width:size.width,height}});
    let picture=await take();
    while(picture.length>MAX_PICTURE){height=Math.floor(height*.9*MAX_PICTURE/picture.length);picture=await take();}
    await save('page',picture);
  }
  return {files,cut:height<whole};
}

// Re-encode through a blank page: bounded size, no metadata, real pixels only.
async function convert(browser, items) {
  const context=await browser.newContext({offline:true});
  const page=await context.newPage(),done=[];
  try{
    for(const {type,body,max} of items){
      done.push(await page.evaluate(async({url,max})=>{
        const img=new Image();img.src=url;
        try{await img.decode();}catch{return null;}
        const k=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
        const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*k));c.height=Math.max(1,Math.round(img.naturalHeight*k));
        const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(img,0,0,c.width,c.height);
        // The exact colours of a mark: solid pixels grouped by tone, white and paper left out.
        const s=document.createElement('canvas');s.width=120;s.height=Math.max(1,Math.round(120*c.height/c.width));
        const h=s.getContext('2d');h.drawImage(c,0,0,s.width,s.height);
        const p=h.getImageData(0,0,s.width,s.height).data,tones=new Map();
        for(let i=0;i<p.length;i+=4){
          if(p[i+3]<230||Math.min(p[i],p[i+1],p[i+2])>225)continue;
          const k=[p[i],p[i+1],p[i+2]].map(v=>v>>5).join(),t=tones.get(k)??[0,0,0,0];
          tones.set(k,[t[0]+1,t[1]+p[i],t[2]+p[i+1],t[3]+p[i+2]]);
        }
        const inks=[...tones.values()].sort((a,b)=>b[0]-a[0]).slice(0,4).map(t=>'#'+[1,2,3].map(j=>Math.round(t[j]/t[0]).toString(16).padStart(2,'0')).join(''));
        return {width:c.width,height:c.height,inks,natural:[img.naturalWidth,img.naturalHeight],data:c.toDataURL('image/png').split(',')[1]};
      },{url:`data:${type};base64,${body.toString('base64')}`,max}));
    }
    return done;
  }finally{await context.close();}
}

async function site({url,out},browser) {
  let root=publicPage(url),allowed=await robots(root);
  if(!allowed(root))throw fault('RESEARCH_ROBOTS');
  const seen=new Map(),pages=[];
  const home=await unfold(await visit(browser,root.href,DESKTOP,seen));
  // esempio.it often lives at www.esempio.it: go on from the address that opened.
  const opened=new URL(home.url()),landed=publicPage(opened.origin+opened.pathname);
  if(landed.origin!==root.origin)allowed=await robots(landed);
  if(!allowed(landed))throw fault('RESEARCH_ROBOTS');
  root=landed;
  const facts=await home.evaluate(observe);
  const desktop=await shoot(home,'desktop',out);
  // A mark is often inline SVG: keep its real pixels, never redraw it.
  let mark=null;
  const svg=home.locator('header svg, nav svg, [class*=logo i] svg, a[href="/"] svg').first();
  const box=await svg.boundingBox().catch(()=>null);
  if(box&&box.width>=60&&box.height>=16&&box.width<700){
    const bytes=await svg.screenshot({omitBackground:true,animations:'disabled',timeout:4000}).catch(()=>null);
    if(bytes)mark={type:'image/png',body:bytes,url:root.href,alt:'Marchio nella testata',mark:9};
  }
  await home.context().close();
  const phone=await unfold(await visit(browser,root.href,PHONE));
  const mobile=await shoot(phone,'mobile',out);
  await phone.context().close();
  pages.push({url:root.href,...facts});
  const next=[...new Map(facts.links.map(l=>{const u=new URL(l.url);u.hash='';u.search='';return [u.href,l];}))]
    .filter(([href])=>{const u=new URL(href);return u.origin===root.origin&&u.href!==root.href&&u.pathname!=='/'&&RELATED.test(u.pathname)
      &&!/(logout|login|admin|account|auth|cart|checkout)/i.test(u.pathname)&&!/\.(pdf|zip|jpe?g|png)$/i.test(u.pathname)&&allowed(u);}).slice(0,allowed.slow?0:3);
  for(const [href] of next){
    try{const p=await visit(browser,href,DESKTOP,seen);pages.push({url:href,...await p.evaluate(observe)});await p.context().close();}
    catch{/* an unavailable inner page never stops the capture */}
  }
  const wanted=new Map();
  for(const image of pages.flatMap(p=>p.images)){
    const old=wanted.get(image.url);
    if(!old||old.area<image.area)wanted.set(image.url,image);
  }
  const ranked=[...wanted.values()].filter(i=>seen.has(i.url)).sort((a,b)=>b.area-a.area);
  // A guess for the person who looks at the sheet next, never a claim of ownership.
  const marks=[...(mark?[mark]:[]),...ranked.filter(i=>i.mark>=2).sort((a,b)=>b.mark-a.mark)].slice(0,3);
  const photos=ranked.filter(i=>!marks.includes(i)).slice(0,24);
  const list=[...marks,...photos].map(i=>({...seen.get(i.url),...i,mark:marks.includes(i),max:marks.includes(i)?900:1600}));
  const made=await convert(browser,list),images=[],hashes=new Set();
  let photo=0,logo=0,inks=[];
  for(const [i,m] of made.entries()){
    const source=list[i];
    if(!m||(!source.mark&&Math.min(...m.natural)<320))continue;
    const bytes=Buffer.from(m.data,'base64'),sha256=createHash('sha256').update(bytes).digest('hex');
    if(hashes.has(sha256)||(source.mark?logo>=2:photo>=12))continue;
    hashes.add(sha256);
    if(source.mark&&!inks.length)inks=m.inks;
    const id=source.mark?`logo-${++logo}`:`photo-${++photo}`,file=`${id}.png`;
    await writeFile(join(out,file),bytes,{flag:'wx'});
    images.push({id,file,kind:source.mark?'logo':'photo',url:source.url,alt:source.alt,width:m.width,height:m.height,sha256});
  }
  const contacts=[...new Set(pages.flatMap(p=>p.links).map(l=>l.url).filter(u=>/^(tel:|mailto:)/.test(u)||/^https:\/\/([a-z0-9-]+\.)*(instagram|facebook|tiktok|youtube|pinterest|linkedin|wa)\.(com|me)\//.test(u)))].slice(0,12);
  // Addresses a new page may keep: the site's own sections and what it already points to.
  const links=[...new Map(pages.flatMap(p=>p.links).filter(l=>l.text&&l.url.startsWith('https://')&&l.url.length<300&&!contacts.includes(l.url))
    .map(l=>[l.url.replace(/#.*/,''),l.text])).entries()].filter(([u])=>u!==root.href).slice(0,24).map(([url,text])=>({text,url}));
  return {url:root.href,frames:{desktop:desktop.files,mobile:mobile.files},
    cut:[...desktop.cut?['page']:[],...mobile.cut?['mobile_page']:[]],images,contacts,links,
    pages:pages.map(p=>({url:p.url,title:p.title,description:p.description,lang:p.lang,
      menu:[...new Set(p.links.filter(l=>l.nav&&l.text).map(l=>l.text))].slice(0,14),
      texts:trim(p.texts,p===pages[0]?9000:3500)})),
    colors:facts.colors,logo_colors:inks,fonts:facts.fonts};
}
function trim(rows,limit) {
  const kept=[];
  for(const row of rows){limit-=row[1].length+8;if(limit<0)break;kept.push(row);}
  return kept;
}

// How a designer looks at a reference: wait for the opening to finish arriving,
// see it large, then scroll by hand and stop where the page has changed.
// One board per site; what it measures is a fact, never a judgement.
const STUDY_MS=40_000; // One slow page never holds up the others.
export async function study({items,out,want=items.length},browser,rules=robots) {
  const ink=async(small,page)=>page.evaluate(async urls=>{
    const read=async u=>{const i=new Image();i.src=u;await i.decode();const c=new OffscreenCanvas(48,30),g=c.getContext('2d',{willReadFrequently:true});g.drawImage(i,0,0,48,30);return g.getImageData(0,0,48,30).data;};
    const all=await Promise.all(urls.map(read)),gap=(a,b)=>{let d=0;for(let i=0;i<a.length;i++)d+=Math.abs(a[i]-b[i]);return d/a.length;};
    // Flat means still loading, or a gate that asks to be entered.
    const spread=all.map(p=>{const a=p.filter((_,i)=>i%4<3);let m=0,v=0;for(const x of a)m+=x/a.length;for(const x of a)v+=(x-m)**2/a.length;return Math.sqrt(v);});
    return {gaps:all.map(a=>all.map(b=>gap(a,b))),spread};
  },small.map(b=>'data:image/jpeg;base64,'+b.toString('base64')));
  const one=async({id,url})=>{
    let page,lab,late;
    try{
      const root=publicPage(url);
      if(!(await rules(root))(root))return {id,error:'RESEARCH_ROBOTS'};
      page=await visit(browser,root.href,DESKTOP,null,[]);
      late=setTimeout(()=>page.context().close().catch(()=>{}),STUDY_MS);
      await uncover(page);
      lab=await (await browser.newContext({offline:true})).newPage();
      const snap=()=>page.screenshot({type:'jpeg',quality:84,caret:'hide',timeout:12000});
      let last=await snap();
      for(let i=0;i<7;i++){
        await page.waitForTimeout(800);
        const now=await snap(),{gaps,spread}=await ink([last,now],lab);last=now;
        if(gaps[0][1]<2.5&&spread[1]>14)break;
      }
      await uncover(page);
      last=await snap();
      const facts=await page.evaluate(()=>{
        const h=[...document.querySelectorAll('h1,h2')].map(e=>parseFloat(getComputedStyle(e).fontSize)).sort((a,b)=>b-a);
        return {title:document.title.slice(0,160),description:(document.querySelector('meta[name=description]')?.content||'').slice(0,300),
          heading:Math.round(h[0]||0),body:Math.round(parseFloat(getComputedStyle(document.querySelector('main p,p')||document.body).fontSize)),
          fonts:[...new Set([...document.querySelectorAll('h1,h2,p')].slice(0,60).map(e=>getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g,'')))].slice(0,3),
          height:document.documentElement.scrollHeight};
      });
      const views=[last];
      let held=false;
      await page.mouse.move(DESKTOP.width/2,DESKTOP.height/2);
      for(let i=0;i<9;i++){
        if(held)await page.evaluate(y=>window.scrollBy({top:y,behavior:'instant'}),DESKTOP.height);
        else for(let k=0;k<4;k++){await page.mouse.wheel(0,DESKTOP.height/4);await page.waitForTimeout(70);}
        await page.waitForTimeout(600);
        await uncover(page,0);
        views.push(await snap());
        // A hidden notice often leaves the page locked in place behind it.
        if(!i&&(await ink(views,lab)).gaps[0][1]<2.5){
          held=true;views.pop();
          await page.addStyleTag({content:'html,body{overflow:visible!important;height:auto!important;max-height:none!important;position:static!important}'}).catch(()=>{});
        }
      }
      // The four moments least like the opening and each other, in reading order.
      const {gaps,spread}=await ink(views,lab),keep=[0];
      while(keep.length<5){
        const next=views.map((_,i)=>i).filter(i=>!keep.includes(i)&&spread[i]>9)
          .map(i=>[Math.min(...keep.map(k=>gaps[i][k])),i]).sort((a,b)=>b[0]-a[0])[0];
        if(!next||next[0]<6)break;
        keep.push(next[1]);
      }
      // A gate, a loader or a still screen teaches nothing: the next example is better.
      const main=keep.find(i=>spread[i]>20)??-1; // A loader is not the opening.
      if(main<0||keep.length<3)return {id,error:'NOTHING_TO_SEE'};
      const src=b=>'data:image/jpeg;base64,'+b.toString('base64'),rest=keep.filter(i=>i!==main).sort((a,b)=>a-b).filter(i=>spread[i]>9);
      await lab.setViewportSize({width:1440,height:900});
      await lab.setContent(`<!doctype html><style>*{margin:0;box-sizing:border-box}body{width:1440px;background:#8b8b88}img{display:block;width:100%}div{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;padding-top:12px}</style><img src="${src(views[main])}"><div>${rest.map(i=>`<img src="${src(views[i])}">`).join('')}</div>`,{waitUntil:'load'});
      const file=id+'.jpg';
      await writeFile(join(out,file),await lab.screenshot({fullPage:true,type:'jpeg',quality:82}),{flag:'wx'});
      return {id,file,moments:rest.length,facts};
    }catch(e){return {id,error:/^[A-Z_]+$/.test(e.message)?e.message:'PAGE_UNAVAILABLE'};}
    finally{clearTimeout(late);await page?.context().close().catch(()=>{});await lab?.context().close().catch(()=>{});}
  };
  const done=[],queue=[...items];
  const good=()=>done.filter(d=>d.file).length;
  await Promise.all(Array.from({length:3},async()=>{for(let i;good()<want&&(i=queue.shift());)done.push(await one(i));}));
  return {boards:items.flatMap(i=>done.find(d=>d.id===i.id)??[])};
}

// One picture holding several, each with the exact name used in the request.
async function sheet({groups,out,width=1600},browser) {
  const esc=s=>String(s).replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`),made=[];
  for(const {name,columns,fit='contain',ratio='16/10',items,row} of groups){
    const cells=await Promise.all(items.map(async i=>{
      const bytes=await readFile(join(out,i.file)),type=bytes[0]===0xff?'jpeg':'png';
      return `<figure style="${i.flex?`flex:${Number(i.flex)}`:''}">${`<img ${i.crop?`style="aspect-ratio:${Number(i.crop)};object-fit:cover;object-position:0 ${100*Number(i.at??0)}%"`:''} src="data:image/${type};base64,${bytes.toString('base64')}">`}${i.label?`<figcaption>${esc(i.label)}</figcaption>`:''}</figure>`;
    }));
    const css=`*{box-sizing:border-box}body{margin:0;padding:16px;background:#8b8b88;font:600 20px/1.3 sans-serif;color:#000;width:${Number(width)}px}
main{${row?'display:flex;align-items:flex-start;gap:16px':`display:grid;grid-template-columns:repeat(${Number(columns)},1fr);gap:16px`}}figure{margin:0;background:#fff;min-width:0}img{display:block;width:100%;${row?'height:auto':`aspect-ratio:${ratio.replace(/[^\d/.]/g,'')};object-fit:${fit==='cover'?'cover':'contain'};background:#8b8b88`}}figcaption{padding:6px 10px;overflow-wrap:anywhere}`;
    const context=await browser.newContext({viewport:{width:Number(width),height:900},offline:true});
    const page=await context.newPage();
    await page.setContent(`<!doctype html><style>${css}</style><main>${cells.join('')}</main>`,{waitUntil:'load'});
    await writeFile(join(out,name),await page.screenshot({fullPage:true,type:name.endsWith('.jpg')?'jpeg':'png',...name.endsWith('.jpg')&&{quality:86}}),{flag:'wx'});
    await context.close();
    made.push(name);
  }
  return {sheets:made};
}

// The same picture for the web: a photograph as WebP weighs a fraction of its PNG.
async function webp({files,out},browser) {
  const page=await browser.newPage();
  for(const file of files.slice(0,32)){
    if(!/^[\w-]+\.png$/.test(file))throw fault('REQUEST');
    const data=await page.evaluate(async src=>{
      const image=new Image();image.src=src;await image.decode();
      const canvas=new OffscreenCanvas(image.naturalWidth,image.naturalHeight);
      canvas.getContext('2d').drawImage(image,0,0);
      const bytes=new Uint8Array(await (await canvas.convertToBlob({type:'image/webp',quality:.88})).arrayBuffer());
      let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));
      return btoa(text);
    },'data:image/png;base64,'+(await readFile(join(out,file))).toString('base64'));
    await writeFile(join(out,file.replace(/png$/,'webp')),Buffer.from(data,'base64'),{flag:'wx'});
  }
  return {};
}

if(import.meta.main){
  let gate,browser;
  try{
    let raw='';for await(const chunk of process.stdin){raw+=chunk;if(raw.length>262144)throw fault('REQUEST');}
    const request=JSON.parse(raw),work={site,study,sheet,webp}[request.op];
    if(!work)throw fault('REQUEST');
    if([site,study].includes(work))gate=await gateway(lookup,connect,work===study?MAX_BYTES*3:MAX_BYTES);
    browser=await start(gate?.url,work===study);
    const result=await work(request,browser);
    process.stdout.write(JSON.stringify({ok:true,...result,...gate&&{network:gate.stats()}}));
  }catch(e){
    const code=/^[A-Z][A-Z_]{2,60}$/.test(e.message)?e.message:/Executable doesn't exist|launch/.test(e.message)?'BROWSER_UNAVAILABLE':'CAPTURE_FAILED';
    if(process.env.DESIGN_HARNESS_DEBUG)console.error(e);
    process.stdout.write(JSON.stringify({ok:false,code}));process.exitCode=1;
  }finally{await browser?.close().catch(()=>{});gate?.close();}
}
