// Manual display only: the native chooser grants access to the chosen bytes,
// not to paths, adjacent files, generation, a decision, or use by a provider.
const limit=64*1024;
const token=t=>typeof t==='string'&&/^[A-Za-z0-9_-]{24}$/.test(t);
const previewURL=u=>typeof u==='string'&&/^\/preview\/[A-Za-z0-9_-]{32}\/index\.html$/.test(u);
function encode(buffer){
 const bytes=new Uint8Array(buffer);
 let raw='';
 for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(raw);
}
export function localDraftPairPanel({el,btn,receipt,boards,run,current}){
 if(!token(receipt)||boards.length!==2||boards[0].id===boards[1].id)return null;
 const panel=el('section','local-draft-pair'),heading=el('h2','', 'Confronta due bozze locali');
 const status=el('p','note'),results=el('div','local-draft-results');
 status.setAttribute('role','status');
 const description=el('p','note','Scegli un HTML già esistente per ciascuna tavola e, se usato, il relativo styles.css. L’anteprima è statica: può omettere immagini, risorse e comportamenti. Non è una verifica e non attiva la Delega.');
 const inputs=boards.map((board,index)=>{
  const area=el('fieldset','local-draft-fields'), legend=el('legend','', 'Tavola '+(index+1)+' · '+board.title);
  const html=el('input'),css=el('input');
  html.type=css.type='file';html.accept='.html,.htm,text/html';css.accept='.css,text/css';
  const h=el('label','field','Documento HTML'), c=el('label','field','styles.css (facoltativo)');
  h.append(html);c.append(css);area.append(legend,h,c);
  return {id:board.id,html,css,area};
 });
 let generation=0,disposed=false,opened=null,busy=false;
 const file=i=>i.files?.length===1?i.files[0]:null;
 const close=pair=>{if(token(pair))Promise.resolve().then(()=>run({action:'close',receipt,pair})).catch(()=>{});};
 function clear(){
  if(opened){close(opened);opened=null;}
  results.replaceChildren();
 }
 function changed(){
  generation++;clear();status.textContent='';submit.disabled=busy||!inputs.every(o=>file(o.html));
 }
 async function compare(){
  if(disposed||busy||!current())return;
  const selected=inputs.map(o=>({id:o.id,html:file(o.html),css:file(o.css)}));
  const parts=selected.flatMap(p=>[p.html,p.css].filter(Boolean));
  if(!selected.every(p=>p.html)||parts.some(p=>!Number.isSafeInteger(p.size)||p.size<1)||
     parts.reduce((total,p)=>total+p.size,0)>limit){
   status.textContent='Scegli due file HTML di prova; con il CSS, il limite totale è 64 KiB.';return;
  }
  clear();busy=true;submit.disabled=true;
  const at=++generation,still=()=>!disposed&&generation===at&&current();
  status.textContent='Apertura delle due copie locali…';
  let reply;
  try{
   const read=async f=>{
    const bytes=await f.arrayBuffer();
    if(bytes.byteLength!==f.size)throw Error();
    return encode(bytes);
   };
   const drafts=await Promise.all(selected.map(async p=>({id:p.id,html:await read(p.html),...p.css&&{styles:await read(p.css)}})));
   if(!still())return;
   reply=await run({action:'compare',receipt,drafts});
   if(!still()){close(reply?.pair);return;}
   if(!token(reply?.pair)||!Array.isArray(reply.frames)||reply.frames.length!==2||
      !reply.frames.every((f,i)=>f?.id===selected[i].id&&previewURL(f.url)&&typeof f.limited==='boolean')||
      reply.frames[0].url===reply.frames[1].url)throw Error();
   opened=reply.pair;
   for(const [i,frame] of reply.frames.entries()){
    const article=el('article','local-draft-view');
    const label='Bozza locale per la tavola '+(i+1)+' · '+boards[i].title;
    const iframe=el('iframe');iframe.setAttribute('sandbox','');iframe.title=label;iframe.inert=true;
    iframe.tabIndex=-1;iframe.referrerPolicy='no-referrer';iframe.src=frame.url;
    article.append(el('h3','',label),iframe);
    if(frame.limited)article.append(el('p','note','La vista statica ha omesso comportamenti o risorse.'));
    results.append(article);
   }
   status.textContent='Due anteprime statiche. Nessuna tavola è stata scelta.';
  }catch{
   close(reply?.pair);
   if(still()){
    clear();status.textContent='Anteprime non disponibili. Controlla che i file siano distinti, UTF-8 e mostrati nella serie corrente.';
   }
  }finally{
   busy=false;
   if(!disposed&&current())submit.disabled=!inputs.every(o=>file(o.html));
  }
 }
 const submit=btn('Apri le due anteprime',compare,'secondary');submit.disabled=true;
 const erase=btn('Rimuovi dalla vista',()=>{
  for(const o of inputs){o.html.value='';o.css.value='';}
  changed();
  inputs[0].html.focus();
 },'quiet');
 for(const o of inputs){o.html.addEventListener('change',changed);o.css.addEventListener('change',changed);}
 const fields=el('div','local-draft-fields-grid');fields.append(...inputs.map(o=>o.area));
 const actions=el('div','dialog-actions');actions.append(submit,erase);
 panel.append(heading,description,fields,actions,status,results);
 return {panel,dispose(){
  disposed=true;generation++;clear();panel.hidden=true;submit.disabled=true;
  for(const o of inputs){o.html.value='';o.css.value='';}
 }};
}
