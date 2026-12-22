import {CAPS,explain,progress,running,scene,ranked,spent,count,check,reviews,address,projectName,taste} from '/parts.js';

const $=id=>document.getElementById(id),main=$('main'),dialog=$('dialog');
let space=null,doc=null,fresh=false,shown='',timer=0,since=0,trouble='',look={board:null,beside:false};
const pictures=new Map();
let queue=Promise.resolve();

function h(tag,props={},...children){
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(props)){
    if(k.startsWith('on'))e.addEventListener(k.slice(2),v);
    else if(k in e&&k!=='list')e[k]=v;
    else if(v!==false&&v!=null)e.setAttribute(k,v===true?'':v);
  }
  e.append(...children.flat().filter(c=>c!=null&&c!==false));return e;
}
async function post(path,body){
  const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const v=await r.json();if(v.ok===false)throw v.error;return v.output;
}
const call=(op,input={})=>post('/rpc',{v:1,id:crypto.randomUUID(),op,input});
const here=()=>({project_id:space.project_id,session_id:space.session_id});
const studio=command=>call('studio',{...here(),command});
const say=text=>{$('status').textContent=text;};

async function open(project_id,session_id){
  space=await call('workspace.get',{...project_id?{project_id}:{},...session_id?{session_id}:{}});
  doc=space.studio?await studio({action:'get'}):null;
  look={board:null,beside:false};shown='';draw();
}
async function refresh(){doc=await studio({action:'get'});draw();}
/** Do one thing the person asked for; whatever goes wrong is said on the page. */
async function act(button,work){
  if(button)button.disabled=true;trouble='';
  try{await work();}
  catch(e){trouble=explain(e);shown='';try{if(doc)doc=await studio({action:'get'});}catch{}draw();}
  finally{if(button)button.disabled=false;}
}
async function start(command){
  await studio({revision:doc.revision,confirm:true,...command});
  // The work has started even if the next look at it fails: keep following it.
  since=Date.now();doc={...doc,job:{action:command.action,running:true,error:null}};
  await refresh().catch(()=>draw());
}

function follow(){
  clearTimeout(timer);
  if(!running(doc))return;
  timer=setTimeout(async()=>{
    try{doc=await studio({action:'get'});}catch{/* The engine may be saving; the next look will tell. */}
    if(!running(doc)&&doc.job?.error)trouble=explain(doc.job.error);
    draw();
  },2500);
}

const board=id=>doc.boards.find(b=>b.id===id);
async function fill(img,id,frame,sha){
  try{
    // One at a time: the project file has a single reader-writer lock.
    if(!pictures.has(sha)){
      const next=queue.then(()=>studio({action:'picture',id,frame}));
      queue=next.catch(()=>{});pictures.set(sha,next.then(p=>'data:image/png;base64,'+p.png));
    }
    img.src=await pictures.get(sha);
  }catch{pictures.delete(sha);img.alt='Immagine non disponibile.';}
}
/** A page picture inside a window of its own: scroll it to see the rest. */
function shot(owner,id,names,label,cls){
  const frame=names.find(n=>owner.frames?.[n]);
  if(!frame)return null;
  const v=owner.frames[frame],img=h('img',{alt:label,width:v.width,height:v.height,decoding:'async'});
  fill(img,id,frame,v.sha256);
  return h('figure',{className:'shot '+cls},h('div',{tabIndex:0,role:'group','aria-label':label+'. Scorri per vedere il resto.'},img),h('figcaption',{},label));
}
const desk=(o,id,label)=>shot(o,id,['page','desktop'],label,'desk');
const phone=(o,id,label)=>shot(o,id,['mobile_page','mobile'],label,'phone');
const paragraph=(title,text)=>text&&h('div',{},h('h3',{},title),h('p',{},text));
const alarm=()=>trouble&&h('p',{className:'alarm',role:'alert'},trouble);

/** The clients on this computer, and what sending means for each. */
function chooser(){
  const names={codex:'Codex, con il tuo accesso ChatGPT',claude:'Claude Code, con il tuo accesso',ollama:'Ollama, su questo computer'};
  const rows=['codex','claude','ollama'].map(id=>space.providers.find(p=>p.id===id)??{id,available:false});
  const saved=space.settings;
  const best=rows.find(r=>r.id===saved.provider&&r.available&&(r.id!=='ollama'||saved.model))??rows.find(r=>r.available)??rows[0];
  const select=h('select',{name:'provider'},rows.map(r=>h('option',{value:r.id,selected:r===best,disabled:!r.available},names[r.id]+(r.available?'':' (non trovato)'))));
  const model=h('input',{name:'model',value:best.id===saved.provider?saved.model??'':'',maxLength:128,autocomplete:'off',spellcheck:false});
  const effort=h('select',{name:'effort'},[['','Predefinito'],['low','Basso'],['medium','Medio'],['high','Alto']].map(([v,t])=>h('option',{value:v},t)));
  const need=()=>{model.required=select.value==='ollama';};select.addEventListener('change',need);need();
  return {
    fields:h('div',{className:'fields'},h('label',{},'La tua AI',select),
      h('details',{},h('summary',{},'Modello e impegno'),h('label',{},'Modello',model,h('small',{},'Lascia vuoto per usare quello predefinito. Con Ollama è obbligatorio.')),h('label',{},'Impegno',effort))),
    local:()=>select.value==='ollama',
    name:()=>select.selectedOptions[0].textContent.split(',')[0],
    order:()=>({provider:select.value,...model.value.trim()?{model:model.value.trim()}:{},...effort.value?{effort:effort.value}:{}}),
    async save(project_id){
      const change={project_id,provider:select.value,model:model.value.trim(),offline:false,allow_remote:true};
      await call('settings.update',change);Object.assign(space.settings,change);
    },
    listen:f=>select.addEventListener('change',f)
  };
}
const last=()=>doc.explorations.at(-1)?.receipts?.at(-1)??{};
/** Later requests reuse the client the person already agreed to. */
function sameClient(){
  const s=space.settings,provider=last().provider??s.provider;
  return {provider,...s.model&&s.provider===provider?{model:s.model}:{},...last().effort?{effort:last().effort}:{}};
}
const clientName=()=>({codex:'Codex',claude:'Claude Code',ollama:'Ollama'})[sameClient().provider]??'la tua AI';
const cost=n=>`Al massimo ${n===1?'una richiesta':n+' richieste'} a ${clientName()}.`;

function ask(){
  const again=!!doc&&!fresh,site=again?doc.atelier?.site:null,ai=chooser();
  const url=h('input',{name:'url',inputMode:'url',autocomplete:'url',placeholder:'www.esempio.it',spellcheck:false});
  const words=h('textarea',{name:'brief',rows:3,maxLength:12000,required:!again,value:again?'':'Rifammi il design del mio sito.'});
  const consent=h('input',{type:'checkbox',required:true}),promise=h('span');
  const promiseText=()=>{promise.textContent=ai.local()
    ?'Autorizzo ad aprire il sito e a usare i suoi testi, il logo e le foto per le proposte. Restano su questo computer.'
    :`Autorizzo ad aprire il sito, a usare i suoi testi, il logo e le foto per le proposte e a inviarli a ${ai.name()} con il mio accesso.`;};
  ai.listen(promiseText);promiseText();
  const go=h('button',{className:'primary'},again?'Crea una nuova serie':'Crea le proposte');
  const form=h('form',{noValidate:false,onsubmit:e=>{
    e.preventDefault();
    const page=site?null:address(url.value);
    if(page===undefined){url.setCustomValidity('Scrivi un indirizzo completo, per esempio www.esempio.it.');url.reportValidity();return;}
    act(go,async()=>{
      const text=words.value.trim();
      if(!again){
        say('Preparo il progetto.');
        const made=await call('project.create',{name:projectName(page,text)});
        const {session_id}=await call('session.create',{project_id:made.project_id,title:text.slice(0,80)});
        await ai.save(made.project_id);
        await call('message.send',{project_id:made.project_id,session_id,text});
        fresh=false;space=await call('workspace.get',{project_id:made.project_id,session_id});
        doc=await studio({action:'get'});
      }else await ai.save(space.project_id);
      await start({action:'propose',...ai.order(),...page?{page}:{},...again&&text?{note:text}:{}});
    });
  }},
    !site&&h('label',{className:'big'},again?'Indirizzo del sito, se esiste':'Indirizzo del sito da rifare',url,h('small',{},'Lascia vuoto se il sito non esiste ancora.')),
    h('label',{},again?'Che cosa vuoi di diverso?':'Che cosa vuoi?',words,again&&h('small',{},'Facoltativo. I motivi dei rifiuti precedenti li conosco già.')),
    ai.fields,
    h('label',{className:'consent'},consent,promise),
    h('div',{className:'go'},go,h('p',{},`Al massimo ${CAPS.propose} richieste alla tua AI, di solito circa 120.000 token e sei minuti. Il consumo vero lo vedi alla fine.`)));
  url.addEventListener('input',()=>url.setCustomValidity(''));
  const failed=again&&doc.explorations.at(-1)?.reason;
  return h('div',{className:'ask'},
    h('h1',{tabIndex:-1},again?'Proviamo un’altra strada':'Che sito rifacciamo?'),
    alarm()??(failed&&h('p',{className:'alarm'},explain(failed))),
    !again&&h('p',{className:'lead'},'Guardo il sito com’è, disegno tre strade diverse e le confronto con l’originale. Scegli tu, poi costruisco la pagina.'),
    form,again&&refused());
}

function work(){
  const {action,rows}=progress(doc);
  const clock=h('span'),tick=()=>{if(!clock.isConnected&&clock.dataset.on)return;clock.dataset.on='1';const s=Math.floor((Date.now()-since)/1000);clock.textContent=`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;setTimeout(tick,1000);};
  if(since)queueMicrotask(tick);
  const now=rows.find(r=>r.state==='in corso');say(now?.label??'');
  const stop=h('button',{type:'button',onclick:()=>act(stop,async()=>{await studio({action:'stop_exploration',id:doc.explorations.at(-1).id});await refresh();})},'Ferma');
  const seen=doc.atelier?.site;
  return h('div',{className:'work'},
    h('div',{},h('h1',{tabIndex:-1},{propose:'Sto lavorando alle proposte',delegate:'Sto scegliendo',realize:'Sto costruendo il sito'}[action]),
      h('ol',{},rows.map(r=>h('li',{className:r.state.replace(' ','-'),'aria-current':r.state==='in corso'?'step':null},r.label,h('span',{className:'unseen'},' ('+r.state+')')))),
      h('p',{className:'quiet'},since?['In corso da ',clock,'. ']:null,'Puoi lasciare aperta la finestra e tornare più tardi.'),stop),
    seen&&desk(seen,'site','Il tuo sito oggi'));
}

function gallery(){
  const site=doc.atelier?.site,advice=doc.atelier?.advice,rows=ranked(doc);
  if(look.board!=='site'&&!board(look.board))look.board=rows[0].id;
  const current=rows.find(r=>r.id===look.board),owner=current??site,id=current?current.id:'site';
  const thumb=(key,title,o,tag)=>{
    const f=o.frames.desktop,img=h('img',{alt:'',width:f.width,height:f.height});fill(img,key,'desktop',f.sha256);
    return h('button',{type:'button','aria-pressed':String(look.board===key),onclick:()=>{look.board=key;shown='';draw(false);main.querySelector('[aria-pressed=true]')?.focus();}},img,h('span',{},title),tag&&h('em',{},tag));
  };
  const side=site&&current&&look.beside;
  const choose=current&&h('button',{type:'button',className:'primary',onclick:()=>act(choose,async()=>{doc=await studio({action:'choose',revision:doc.revision,id});shown='';draw();})},'Scegli questa');
  const beside=site&&current&&h('label',{className:'switch'},h('input',{type:'checkbox',checked:look.beside,onchange:e=>{look.beside=e.target.checked;shown='';draw(false);main.querySelector('.switch input')?.focus();}}),'Metti accanto l’originale');
  const old=doc.boards.some(b=>!b.layouts?.page);
  const pick=advice?.board_id&&h('button',{type:'button',onclick:()=>act(pick,()=>start({action:'delegate',...sameClient()}))},'Scegli tu per me');
  return h('div',{className:'gallery'},
    h('h1',{tabIndex:-1},rows.length===1?'Una proposta per te':`${{2:'Due',3:'Tre'}[rows.length]??rows.length} proposte per te`),alarm(),
    advice&&h('p',{className:'lead'},advice.board_id?h('strong',{},`Consiglio «${board(advice.board_id)?.title}». `):h('strong',{},'Non ne consiglio nessuna. '),advice.reason),
    old&&h('p',{className:'quiet'},'Queste proposte sono disegni di una versione precedente. Puoi guardarle, ma per costruire un sito serve una nuova serie.'),
    h('nav',{className:'thumbs','aria-label':'Proposte'},rows.map(r=>thumb(r.id,r.title,r,r.advised&&'Consigliata')),site&&thumb('site','Il tuo sito oggi',site)),
    h('section',{className:'stage'+(side?' pair':''),'aria-label':current?.title??'Il tuo sito oggi'},
      side&&desk(site,'site','Il tuo sito oggi'),desk(owner,id,current?current.title:'Il tuo sito oggi'),!side&&phone(owner,id,'Sul telefono')),
    current&&h('section',{className:'about'},
      h('div',{},h('h2',{},current.title),h('p',{},current.concept),h('div',{className:'go'},choose,beside)),
      h('div',{},paragraph('Che cosa funziona',current.view?.strength),paragraph('Che cosa è più debole',current.view?.weakness),
        current.advised&&paragraph('Che cosa migliorerei costruendola',advice.improve),
        current.view?.generic&&h('p',{className:'quiet'},'Attenzione: questa somiglia a molti altri siti.'))),
    h('section',{className:'decide'},
      pick&&h('div',{},h('h2',{},'Preferisci non decidere?'),h('p',{},'Le riguardo in ordine invertito e scelgo solo se il giudizio regge. ',cost(CAPS.delegate)),pick),
      reject()),
    studied(),refused(),usage());
}
function reject(){
  const why=h('textarea',{rows:2,required:true,maxLength:2000}),go=h('button',{},'Rifiuta tutte');
  return h('form',{onsubmit:e=>{e.preventDefault();act(go,async()=>{doc=await studio({action:'reject_all',revision:doc.revision,reason:why.value.trim()});shown='';draw();});}},
    h('h2',{},'Non ti convince nessuna?'),h('label',{},'Che cosa non va?',why,h('small',{},'Lo uso per la serie successiva. Queste proposte restano nell’archivio.')),go);
}

function chosen(){
  const b=board(doc.chosen),decision=doc.atelier?.decision,real=!!b.layouts?.page;
  const go=real&&h('button',{type:'button',className:'primary',onclick:()=>act(go,()=>start({action:'realize',...sameClient()}))},'Realizza il sito');
  const failed=doc.explorations.at(-1)?.reason;
  return h('div',{className:'chosen'},
    h('div',{className:'about'},h('div',{},h('h1',{tabIndex:-1},b.title),
      alarm()??(failed&&h('p',{className:'alarm'},explain(failed))),
      h('p',{className:'lead'},decision?decision.reason:'Hai scelto questa proposta.'),
      real?h('p',{},'Ora la porto fino in fondo: tutte le sezioni, i menu, il telefono. La provo a sei larghezze, la riguardo e se serve la correggo una volta. ',cost(CAPS.realize))
        :h('p',{},'È un disegno di una versione precedente: si può guardare, ma per costruire il sito serve una nuova serie.'),
      h('div',{className:'go'},go)),h('div',{},h('details',{},h('summary',{},'Ho cambiato idea'),reject()))),
    h('section',{className:'stage'},desk(b,b.id,b.title),phone(b,b.id,'Sul telefono')),studied(),refused(),usage());
}

/** The finished page at its true width, scaled only when it does not fit. */
function preview(url){
  const frame=h('iframe',{title:'Il sito finito',src:url,sandbox:'allow-scripts',referrerPolicy:'no-referrer'}),box=h('div',{className:'preview'},frame);
  let size=[1440,900];
  const fit=()=>{const k=Math.min(1,box.clientWidth/size[0]);frame.style.width=size[0]+'px';frame.style.height=size[1]+'px';frame.style.transform=`translateX(${Math.max(0,(box.clientWidth-size[0]*k)/2)}px) scale(${k})`;box.style.height=size[1]*k+'px';};
  new ResizeObserver(fit).observe(box);
  const tabs=h('div',{className:'widths',role:'group','aria-label':'Larghezza dell’anteprima'},[['Computer',1440,900],['Tablet',768,1024],['Telefono',390,844]].map(([label,w,t],i)=>
    h('button',{type:'button','aria-pressed':String(!i),onclick:e=>{size=[w,t];for(const b of tabs.children)b.setAttribute('aria-pressed',String(b===e.currentTarget));fit();}},label)));
  return [tabs,box];
}
function site(){
  const run=doc.active_version,b=board(doc.chosen),o=doc.atelier?.outcome,mine=o?.run_id===run?o:null,place=h('div',{className:'place'},h('p',{className:'quiet'},'Apro l’anteprima…'));
  call('preview.open',{...here(),run_id:run}).then(v=>place.replaceChildren(...preview(v.url)),e=>place.replaceChildren(h('p',{className:'alarm'},explain(e))));
  const out=h('p',{role:'status'}),save=h('button',{type:'button',className:'primary',onclick:()=>act(save,async()=>{const v=await studio({action:'deliver',revision:doc.revision,confirm:true});out.replaceChildren('Fatto. Lo trovi in ',h('code',{},v.path));})},'Esporta in una cartella');
  const text=h('textarea',{rows:3,required:true,maxLength:4000}),change=h('button',{},'Applica la modifica');
  const failed=doc.explorations.at(-1)?.reason,technical=doc.versions.find(v=>v.run_id===run)?.technical;
  return h('div',{className:'site'},
    h('div',{className:'about'},
      h('div',{},h('h1',{tabIndex:-1},'Il tuo sito è pronto'),alarm()??(failed&&h('p',{className:'alarm'},explain(failed))),
        h('p',{className:'lead'},`Costruito da «${b?.title??'proposta scelta'}». `,mine?reviews[mine.review]:''),
        h('div',{className:'go'},save),h('p',{className:'quiet'},'Nella cartella trovi il sito, le ragioni del design, colori e caratteri, e il rapporto dei controlli.'),out),
      h('div',{},h('h2',{},'Controlli'),mine
        ?mine.checks.length?h('ul',{},mine.checks.map(c=>h('li',{},check(c)))):h('p',{},'Superati a sei larghezze, da 320 a 1920 px: comandi, immagini, bordi, errori e accessibilità automatica.')
        :h('p',{},technical==='pass'||technical==='PASS'?'Superati.':'Per questa versione non sono tutti conclusi.'),
        h('p',{className:'quiet'},'Non ho controllato telefoni veri, Safari, Firefox e lettori di schermo.'))),
    place,
    h('section',{className:'decide'},
      b?.layouts?.page&&h('form',{onsubmit:e=>{e.preventDefault();act(change,()=>start({action:'realize',note:text.value.trim(),...sameClient()}));}},
        h('h2',{},'Vuoi cambiare qualcosa?'),h('label',{},'Dimmi che cosa',text,h('small',{},cost(CAPS.change),' La versione di adesso resta salvata.')),change),
      versions(),h('details',{},h('summary',{},'Voglio ripartire da zero'),reject())),
    studied(),refused(),usage());
}
function versions(){
  if(doc.versions.length<2)return null;
  return h('div',{},h('h2',{},'Versioni'),h('ol',{className:'versions'},doc.versions.map((v,i)=>{
    const now=v.run_id===doc.active_version;
    const back=h('button',{type:'button',onclick:()=>act(back,async()=>{doc=await studio({action:'restore',revision:doc.revision,run_id:v.run_id,reason:'Scelta dalla finestra'});shown='';draw();})},'Torna a questa');
    return h('li',{},`Versione ${i+1} `,now?h('em',{},'in uso'):back);
  })));
}

function studied(){
  const a=doc.atelier;if(!a?.references?.length&&!a?.reading)return null;
  return h('details',{className:'studied'},h('summary',{},'Che cosa ho guardato'),
    a.reading&&h('p',{},a.reading),
    a.references.length>0&&h('ul',{},a.references.map(r=>{
      const note=h('span',{role:'status'}),vote=(liked,label)=>h('button',{type:'button',onclick:e=>act(e.currentTarget,async()=>{await remember(taste(liked,r));note.textContent=' Segnato nei tuoi gusti.';})},label);
      return h('li',{},h('a',{href:r.url,target:'_blank',rel:'noreferrer noopener'},new URL(r.url).hostname.replace(/^www\./,'')),r.avoid?' (da evitare) ':' ',h('span',{},r.study),h('span',{className:'votes'},vote(true,'Mi piace'),vote(false,'Non fa per me'),note));
    })));
}
function refused(){
  const rows=(doc.history??[]).filter(x=>x.boards?.length);
  return rows.length>0&&h('details',{className:'refused'},h('summary',{},`Proposte rifiutate (${rows.length} serie)`),
    rows.map(x=>h('section',{},h('p',{},h('strong',{},'Perché: '),x.reason),h('div',{className:'thumbs'},x.boards.map(b=>{
      const f=b.frames?.desktop,img=f&&h('img',{alt:'',width:f.width,height:f.height,loading:'lazy'});if(f)fill(img,b.id,'desktop',f.sha256);
      return h('figure',{},img,h('figcaption',{},b.title));
    })))));
}
function usage(){
  const {calls,tokens}=spent(doc);
  return calls>0&&h('p',{className:'quiet usage'},`Finora ${calls===1?'una richiesta':calls+' richieste'} alla tua AI${tokens?`, ${count(tokens)} token`:''}.`);
}

async function remember(line){
  const {project_id}=space,{profiles}=await call('client_memory.manage',{project_id,command:{action:'list'}});
  if(!profiles.length)return call('client_memory.manage',{project_id,command:{action:'create',preferences:[line]}});
  const {profile}=await call('client_memory.manage',{project_id,command:{action:'get',id:profiles[0].id}});
  if(profile.preferences.includes(line))return;
  // The oldest note leaves when the page is full.
  await call('client_memory.manage',{project_id,command:{action:'replace',id:profile.id,expected_revision:profile.revision,preferences:[...profile.preferences,line].slice(-12)}});
}
async function tastes(){
  const {project_id}=space,memory=command=>call('client_memory.manage',{project_id,command});
  const {profiles}=await memory({action:'list'}),rows=[];
  for(const p of profiles)rows.push((await memory({action:'get',id:p.id})).profile);
  if(!rows.length)rows.push({preferences:[]});
  const fields=rows.map(p=>h('textarea',{rows:8,spellcheck:false,value:p.preferences.join('\n'),'aria-label':'I tuoi gusti'})),error=h('p',{className:'alarm',role:'alert',hidden:true});
  const save=h('button',{className:'primary'},'Salva');
  dialog.replaceChildren(h('form',{onsubmit:async e=>{
    e.preventDefault();save.disabled=true;error.hidden=true;
    try{
      for(const [i,p] of rows.entries()){
        const preferences=[...new Set(fields[i].value.split('\n').map(v=>v.trim()).filter(Boolean))];
        if(preferences.join('\n')===p.preferences.join('\n'))continue;
        if(!p.id)await memory({action:'create',preferences});
        else if(preferences.length)await memory({action:'replace',id:p.id,expected_revision:p.revision,preferences});
        else await memory({action:'delete',id:p.id,expected_revision:p.revision,confirm:true});
      }
      dialog.close();
    }catch(x){error.textContent=explain(x);error.hidden=false;}finally{save.disabled=false;}
  }},h('h2',{id:'dialog-title'},'I tuoi gusti'),h('p',{},'Una cosa per riga, al massimo 12. Li leggo prima di disegnare e li invio alla tua AI insieme alla richiesta. Valgono solo per questo progetto. Per cancellarli svuota il testo.'),
    fields,error,h('div',{className:'go'},save,h('button',{type:'button',onclick:()=>dialog.close()},'Annulla'))));
  dialog.showModal();
}

function pickers(){
  const fillIn=(select,label,rows,current,name)=>{label.hidden=rows.length<(select.id==='project'?1:2);select.replaceChildren(...rows.map(r=>h('option',{value:r.id,selected:r.id===current},name(r))));};
  fillIn($('project'),$('project-label'),fresh?[{id:'',name:'Nuovo sito'},...space.projects]:space.projects,fresh?'':space.project_id,r=>r.name);
  fillIn($('session'),$('session-label'),fresh?[]:space.sessions,space.session_id,r=>r.title);
  $('new').hidden=fresh||!space.projects.length;$('taste').hidden=fresh||!space.project_id;
}
/** Draw only when something changed, so forms and focus survive every look. */
function draw(focus=true){
  const view=fresh?'start':scene(doc),key=[view,space.project_id,space.session_id,doc?.revision,doc?.explorations?.at(-1)?.step,trouble].join('|');
  follow();
  if(key===shown)return;
  const moved=shown.split('|')[0]!==view;shown=key;
  if(view!=='work')since=0;
  pickers();
  main.replaceChildren({start:ask,ask,work,gallery,chosen,site}[view]());
  if(focus&&moved){scrollTo(0,0);main.querySelector('h1')?.focus({preventScroll:true});if(view!=='work')say(main.querySelector('h1')?.textContent??'');}
}

$('project').addEventListener('change',e=>{if(e.target.value)act(null,async()=>{fresh=false;await open(e.target.value);});});
$('session').addEventListener('change',e=>act(null,()=>open(space.project_id,e.target.value)));
$('new').addEventListener('click',()=>{fresh=true;trouble='';clearTimeout(timer);shown='';draw();});
$('taste').addEventListener('click',()=>act($('taste'),tastes));
try{
  const ticket=location.hash.slice(1);
  if(ticket){history.replaceState(null,'','/');await post('/session',{ticket});}
  await open();fresh=!space.projects.length;shown='';draw();
}catch(e){main.replaceChildren(h('div',{className:'ask'},h('h1',{},'Non riesco ad aprire lo studio'),h('p',{className:'alarm',role:'alert'},e?.detail??explain(e))));}
