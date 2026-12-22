// One approved public document, or a separately approved bounded site search.
// No DOM execution, redirects, retries, cookies, account, referrer or client context.
import {createHash} from 'node:crypto';
import {lookup} from 'node:dns/promises';
import {get} from 'node:https';
import {BlockList, isIP} from 'node:net';
import {parse} from 'parse5';

const denied = new BlockList();
for (const subnet of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
  '172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.31.196.0/24','192.52.193.0/24',
  '192.88.99.0/24','192.168.0.0/16','192.175.48.0/24','198.18.0.0/15',
  '198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']) {
  const [addr,len] = subnet.split('/');
  denied.addSubnet(addr,Number(len));
}
export function publicAddress(ip) {
  return isIP(ip) === 4 && !denied.check(ip);
}

export function publicPage(page) {
  const u = URL.parse(page);
  if (!u || u.protocol!=='https:' || !/^https:\/\/[^/@?#\s\\]+(?:\/[^?#\\\s]*)?$/i.test(page)
      || u.username || u.password || u.port || isIP(u.hostname) || u.href.length>768
      || !/^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(u.hostname)
      || /\.(?:localhost|local|internal|onion|arpa|lan|home|invalid|test|example)$/.test(u.hostname)) {
    throw Error('PUBLIC_PAGE_REQUIRED');
  }
  return u;
}

function channel(u) {
  if (/(^|\.)(instagram\.com|facebook\.com|tiktok\.com|youtube\.com|pinterest\.com)$/.test(u.hostname)) return 'social';
  if (/(^|\.)(tripadvisor\.(it|com)|yelp\.(it|com)|thefork\.(it|com)|maps\.app\.goo\.gl)$/.test(u.hostname)
      || /(^|\.)google\.(it|com)$/.test(u.hostname) && u.pathname.startsWith('/maps')) return 'review';
}

// These are leads, never evidence of ownership, authenticity or permission.
export function collect(page, html, related) {
  const unique = new Map();
  const queue=[parse(html)];
  let base;
  for (const node of queue) {
    if (node.childNodes) for (const child of node.childNodes) queue.push(child);
    if (node.tagName==='base' && base===undefined) {
      const href=node.attrs.find(a=>a.name==='href')?.value;
      if (href!==undefined) base=URL.parse(href,page);
    }
  }
  function add(raw, kind, via) {
    if (typeof raw!=='string' || !raw.trim() || raw.length>768) return;
    const u = base===null ? URL.parse(raw) : URL.parse(raw,base??page);
    if (!u || u.username || u.password || u.hash || u.href.length>768) return;
    try { publicPage(u.origin + u.pathname); } catch { return; }
    if (kind==='link' && via==='link' && /\.(?:png|webp|jpe?g)$/i.test(u.pathname)) kind='photo';
    if (kind==='link') {
      if (related && via==='link' && !u.search && u.origin===new URL(page).origin && u.href!==page
          && /^\/(?:[a-z]{2}\/)?[a-z0-9-]{1,60}(?:\.html?)?\/?$/i.test(u.pathname)
          && /(?:^|[-/])(?:studio|sala|sede|chi-siamo|team|about|galleria|gallery|foto|photos?|immagini|interni|spazi|locale|menu|ristorante|laboratorio|negozio|servizi|prodotti|portfolio|workshop)(?:[./-]|$)/i.test(u.pathname)
          && !/(?:logout|login|delete|private|admin|account|reset|auth)/i.test(u.pathname)) related.add(u.href);
      kind = channel(u);
      if (!kind || u.search && !(kind==='review' && /^\?cid=\d+$/.test(u.search))) return;
    } else {
      if (u.search && !/^\?v=[0-9a-f]{1,20}$/i.test(u.search)) return;
      if (/placeholder|no[-_]?image/i.test(u.pathname.split('/').at(-1))) kind='placeholder';
      else if (/\/placeholders?\//i.test(u.pathname)) kind='unverified';
      else if (via!=='review' && via!=='social' && /(^|[/_.-])logo([/_.-]|$)/i.test(u.pathname)) kind='logo';
      else if (kind!=='logo' && /\.svg$/i.test(u.pathname)) kind='graphic';
    }
    const previous = unique.get(u.href);
    // Keep a third-party attribution even when a generic img for the same
    // resource appears before the review or post in the site markup.
    const attributed=kind==='unverified' && (via==='review'||via==='social');
    if (!previous || kind==='logo' && previous.kind!=='logo'
        || attributed && ['photo','unverified'].includes(previous.kind)) unique.set(u.href,{kind,url:u.href,via});
  }
  function schema(obj, depth=0, context='schema') {
    if (!obj || typeof obj!=='object' || depth>10) return;
    if (Array.isArray(obj)) { for (const o of obj) schema(o,depth+1,context); return; }
    const types=[].concat(obj['@type']??[]);
    if (types.includes('Review')) context='review';
    if (types.includes('SocialMediaPosting')) context='social';
    const photo=context==='schema'?'photo':'unverified';
    if (context!=='schema') add(obj.url,'link',context);
    if (types.includes('ImageObject')) add(obj.contentUrl??obj.url,photo,context);
    for (const [field,kind] of [['logo',context==='schema'?'logo':'unverified'],['photo',photo],['image',photo],['sameAs','link']]) {
      for (const entry of [].concat(obj[field]??[])) {
        add(entry?.contentUrl ?? entry?.url ?? entry?.['@id'] ?? entry,kind,context);
      }
    }
    // Follow embedded records only. Never resolve @id or load a remote
    // context, reviewer profile, feed, or external page as part of parsing.
    for(const field of ['@graph','hasPart','associatedMedia','mainEntity']){
      schema(obj[field],depth+1,context);
    }
    schema(obj.review,depth+1,'review');
  }
  // parse5 returns parents before their children in this queue. Only the
  // inline properties of a post/review are considered, never external itemref.
  const contexts=new WeakMap(),imageScopes=new WeakMap(),published=channel(new URL(page));
  for (const node of queue) {
    if (!node.tagName) continue;
    const a=Object.fromEntries(node.attrs.map(x=>[x.name,x.value]));
    const properties=(a.itemprop||'').split(/\s+/);
    let context=contexts.get(node.parentNode)??published;
    if(context==='author'||context&&properties.includes('author')){
      contexts.set(node,'author');
      continue;
    }
    let imageScope=imageScopes.get(node.parentNode);
    if(a.itemscope!==undefined){
      imageScope=undefined;
      for(const type of (a.itemtype||'').split(/\s+/)){
        if(/^https?:\/\/schema\.org\/Review$/.test(type)) context='review';
        if(/^https?:\/\/schema\.org\/SocialMediaPosting$/.test(type)) context='social';
        if(/^https?:\/\/schema\.org\/ImageObject$/.test(type)) imageScope=properties.includes('logo')?'logo':'photo';
      }
    }
    if(imageScope)imageScopes.set(node,imageScope);
    if(context) contexts.set(node,context);
    const media=(url,kind,via)=>add(url,context?'unverified':kind,context||via);
    if (node.tagName==='script' && a.type==='application/ld+json') {
      try { schema(JSON.parse(node.childNodes[0]?.value),0,context); } catch { /* malformed publisher data */ }
    }
    if(properties.some(p=>['logo','image','photo'].includes(p))||imageScope&&properties.includes('contentUrl')){
      const kind=properties.includes('logo')?'logo':imageScope||'photo';
      if(node.tagName==='meta') media(a.content,kind,'schema');
      if(node.tagName==='link') media(a.href,kind,'schema');
    }
    if (node.tagName==='meta' && ['og:image','og:image:secure_url','twitter:image'].includes(a.property||a.name))
      media(a.content,'photo','meta');
    if (node.tagName==='a'){
      if(context&&/\.(?:png|webp|jpe?g)$/i.test(a.href||''))media(a.href);
      else add(a.href,'link','link');
    }
    if (node.tagName==='img' || node.tagName==='source' && node.parentNode?.tagName==='picture') {
      const kind = imageScope==='logo'||/\blogo\b/i.test([a.alt,a.class,a.id,a.itemprop].join(' '))?'logo':'photo';
      const set=a['data-srcset']||a['data-lazy-srcset']||a.srcset;
      if (set && !set.includes('data:')) {
        const candidates = set.split(',').map(p=>p.trim().split(/\s+/));
        candidates.sort((a,b)=>(parseFloat(b[1])||1)-(parseFloat(a[1])||1));
        media(candidates[0]?.[0],kind,'srcset');
      }
      media(a['data-src']||a['data-lazy-src']||a['data-original']||a.src,kind,'img');
    }
    const bg=a.style?.match(/background(?:-image)?\s*:\s*url\(\s*['"]?([^'")\s]+)/i);
    if (bg) media(bg[1],'photo','background');
  }
  const leads=[...unique.values()];
  return ['logo','social','review','photo','unverified','graphic','placeholder'].flatMap(kind=>
    leads.filter(x=>x.kind===kind).slice(0,kind==='photo'?128:8));
}

async function fetchOne(u,resolve,request,image,robots=false,hops=3) {
  // One DNS resolution. Use a public IPv4 address from this answer for the
  // socket, retaining the requested hostname for TLS and Host.
  const answers=await resolve(u.hostname,{family:4,all:true});
  if (!answers.length || !answers.every(x=>publicAddress(x.address))) throw Error('PUBLIC_PAGE_REQUIRED');
  const response=await new Promise((ok,fail)=>{
    request(u,{
      agent:false, family:4, signal:AbortSignal.timeout(8000),
      lookup:(_name,_opts,done)=>done(null,answers[0].address,4),
      headers:{Accept:image?'image/jpeg,image/png,image/webp':robots?'text/plain':'text/html','Accept-Encoding':'identity','User-Agent':'DesignHarness/0.1 (public page research)'}
    },ok).on('error',fail);
  });
  if(robots&&[404,410].includes(response.statusCode)){response.destroy();return Buffer.alloc(0);}
  if(robots&&hops&&[301,302,307,308].includes(response.statusCode)){
    response.destroy();
    const next=URL.parse(response.headers.location,u);
    publicPage(next?.href??'');
    return fetchOne(next,resolve,request,false,true,hops-1);
  }
  const limit=image?16*1024*1024:robots?512*1024:2**21;
  const type=response.headers['content-type']||'';
  const accepted=image?/^image\/(?:png|jpeg|webp)(?:;|$)/i:robots?/^text\//i:/^text\/html(?:;|$)/i;
  if (response.statusCode!==200 || !accepted.test(type)
      || Number(response.headers['content-length'])>limit || (response.headers['content-encoding']||'identity')!=='identity') {
    response.destroy();
    throw Error('RESEARCH_UNAVAILABLE');
  }
  let size=0;
  const chunks=[];
  for await (const chunk of response) {
    size+=chunk.length;
    if (size>limit) throw Error('RESEARCH_UNAVAILABLE');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readImage(url,resolve=lookup,request=get) {
  const page=url.replace(/\?v=[0-9a-f]{1,20}$/i,'');
  publicPage(page);
  return fetchOne(new URL(url),resolve,request,true);
}

export async function inspect(page,resolve=lookup,request=get,related) {
  const u=publicPage(page);
  const body=await fetchOne(u,resolve,request,false);
  return {page:u.href,sha256:createHash('sha256').update(body).digest('hex'),
    items:collect(u.href,body.toString('utf8'),related)};
}

// RFC 9309 matching: the longest matching rule decides and Allow wins a tie.
// Groups for everyone and for this program both apply. Rules come from the site,
// so wildcards are matched by plain search, never compiled into an expression.
function matches(rule,path){
  const end=rule.endsWith('$'),parts=(end?rule.slice(0,-1):rule).split('*');
  if(!path.startsWith(parts[0]))return false;
  let at=parts[0].length;
  for(const part of parts.slice(1,-1)){
    const found=path.indexOf(part,at);
    if(found<0)return false;
    at=found+part.length;
  }
  if(parts.length===1)return !end||path.length===at;
  const last=parts.at(-1);
  return end?path.length-last.length>=at&&path.endsWith(last):path.indexOf(last,at)>=0;
}
const plain=s=>{try{return decodeURIComponent(s);}catch{return s;}};
function exclusions(bytes){
  const rules=[];
  let applicable=false,started=false,slow=false;
  for(const raw of new TextDecoder().decode(bytes).split(/[\r\n]+/)){
    const line=raw.split('#',1)[0],sep=line.indexOf(':');
    if(sep<0)continue;
    const key=line.slice(0,sep).trim().toLowerCase(),value=line.slice(sep+1).trim();
    if(key==='user-agent'){
      if(started)applicable=false;
      started=false;
      if(value==='*'||value.toLowerCase()==='designharness')applicable=true;
    }else if(['allow','disallow','crawl-delay'].includes(key)){
      started=true;
      if(!applicable||!value)continue;
      if(key==='crawl-delay')slow=true;
      else if(rules.length<2000)rules.push([key==='allow',plain(value)]);
    }
  }
  const allowed=url=>{
    const u=new URL(url),path=plain(u.pathname+u.search);
    let best=[true,''];
    for(const rule of rules)
      if((rule[1].length>best[1].length||rule[1].length===best[1].length&&rule[0])&&matches(rule[1],path))best=rule;
    return best[0];
  };
  // A site that asks for pauses between requests gets one page read, not four.
  allowed.slow=slow;
  return allowed;
}

export async function robots(root,resolve=lookup,request=get){
  try{return exclusions(await fetchOne(new URL('/robots.txt',root),resolve,request,false,true));}
  catch{throw Error('RESEARCH_ROBOTS');}
}

export async function inspectSite(page,resolve=lookup,request=get){
  const root=publicPage(page);
  if(channel(root))throw Error('PUBLIC_PAGE_REQUIRED');
  const allowed=await robots(root,resolve,request);
  if(!allowed(root))throw Error('RESEARCH_ROBOTS');
  const related=new Set();
  const first=await inspect(root.href,resolve,request,related);
  const reports=[first];
  for(const url of [...related].filter(allowed).slice(0,allowed.slow?0:3)){
    try { reports.push(await inspect(url,resolve,request)); }
    catch { (first.unavailable??=[]).push(url); }
  }
  return reports;
}

if (import.meta.main) {
  try {
    let line='';
    for await (const chunk of process.stdin) line+=chunk;
    const {url,image,site}=JSON.parse(line);
    process.stdout.write(image ? await readImage(url) : JSON.stringify(site===true?await inspectSite(url):await inspect(url)));
  } catch (e) {
    process.exitCode=e.message==='PUBLIC_PAGE_REQUIRED'?2:e.message==='RESEARCH_ROBOTS'?3:1;
  }
}
