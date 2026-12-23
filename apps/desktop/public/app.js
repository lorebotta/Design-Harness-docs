import {BASIC,CAPS,speak,t,explain,level,progress,running,scene,ranked,spent,count,check,review,address,projectName,taste} from '/parts.js';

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

/** The few words that are always on screen, outside what `draw` redraws. */
function frame(language){
  speak(language);document.documentElement.lang=language;
  document.querySelector('.skip').textContent=t('Vai al contenuto','Skip to the content');
  $('project-label').firstChild.textContent=t('Progetto','Project');$('session-label').firstChild.textContent=t('Lavoro','Work');
  $('taste').textContent=t('I tuoi gusti','Your tastes');$('new').textContent=t('Nuovo sito','New site');$('remove').textContent=t('Elimina','Delete');
  // The other language, named in its own words.
  $('language').textContent=t('English','Italiano');$('language').lang=t('en','it');
}
async function open(project_id,session_id){
  space=await call('workspace.get',{...project_id?{project_id}:{},...session_id?{session_id}:{}});
  frame(space.language);
  doc=space.studio?await studio({action:'get'}):null;
  look={board:null,beside:false};shown='';draw();
}
/** The first work of the list or, when there is none, an empty form. */
async function enter(){await open();fresh=!space.projects.length;shown='';draw();}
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
  }catch{pictures.delete(sha);img.alt=t('Immagine non disponibile.','Picture not available.');}
}
/** A page picture inside a window of its own: scroll it to see the rest. */
function shot(owner,id,names,label,cls){
  const frame=names.find(n=>owner.frames?.[n]);
  if(!frame)return null;
  const v=owner.frames[frame],img=h('img',{alt:label,width:v.width,height:v.height,decoding:'async'});
  fill(img,id,frame,v.sha256);
  // Works made before whole pages were kept always stopped at 6400 pixels.
  const cut=id==='site'&&(owner.cut?.includes(frame)||v.height===6400);
  return h('figure',{className:'shot '+cls},h('div',{tabIndex:0,role:'group','aria-label':label+t('. Scorri per vedere il resto.','. Scroll to see the rest.')},img),h('figcaption',{},label,cut&&t('. La foto si ferma prima della fine: la pagina continua.','. The picture stops before the end: the page goes on.')));
}
const desk=(o,id,label)=>shot(o,id,['page','desktop'],label,'desk');
const phone=(o,id,label)=>shot(o,id,['mobile_page','mobile'],label,'phone');
const paragraph=(title,text)=>text&&h('div',{},h('h3',{},title),h('p',{},text));
/** What went wrong now or, once the page is opened again, in the last work. */
const alarm=()=>{
  const reason=!fresh&&doc?.explorations?.at(-1)?.reason,text=trouble||(reason?explain(reason):'');
  return text&&h('p',{className:'alarm',role:'alert'},text);
};

/** The clients on this computer: is this one signed in, which models and levels does it have today? */
function chooser(){
  const names={codex:t('Codex, con il tuo accesso ChatGPT','Codex, with your ChatGPT sign-in'),claude:t('Claude Code, con il tuo accesso','Claude Code, with your sign-in'),ollama:t('Ollama, su questo computer','Ollama, on this computer')};
  const rows=['codex','claude','ollama'].map(id=>space.providers.find(p=>p.id===id)??{id,available:false});
  const saved=space.settings;
  const best=rows.find(r=>r.id===saved.provider&&r.available&&(r.id!=='ollama'||saved.model))??rows.find(r=>r.available)??rows[0];
  const select=h('select',{name:'provider'},rows.map(r=>h('option',{value:r.id,selected:r===best,disabled:!r.available},names[r.id]+(r.available?'':t(' (non trovato)',' (not found)')))));
  const state=h('p',{className:'quiet',role:'status'}),account=h('button',{type:'button',onclick:()=>visit('sign_in')}),
    update=h('button',{type:'button',onclick:()=>visit('update')},t('Aggiorna il programma','Update the program')),again=h('button',{type:'button',onclick:()=>look()},t('Ricontrolla','Check again'));
  const picks=h('div',{className:'picks'});
  let models=[],model=null,effort=null,turn=0,until=0;
  const local=()=>select.value==='ollama';
  /** The form cannot be sent with an AI that would refuse the work minutes later. */
  const tell=(text,ready)=>{state.textContent=text;state.classList.toggle('alarm',ready===false);select.setCustomValidity(ready?'':text);};
  const wanted=()=>select.value===saved.provider?saved:{};
  function levels(value){
    const row=models.find(m=>m.model===value)??models.find(m=>!value&&m.default),list=models.length?row?.efforts??[]:local()?[]:BASIC;
    effort.replaceChildren(h('option',{value:''},t('Predefinito','Default')+(row?.effort?` (${level(row.effort)})`:'')),...list.map(v=>h('option',{value:v},level(v))));
    effort.parentElement.hidden=!list.length;
  }
  function offer(){
    const usual=models.find(m=>m.default),keep=wanted();
    effort=h('select',{name:'effort'});
    if(models.length){
      model=h('select',{name:'model',required:local(),onchange:()=>levels(model.value)},
        h('option',{value:''},local()?t('Scegli un modello','Choose a model'):t('Predefinito','Default')+(usual?` (${usual.name})`:'')),models.map(m=>h('option',{value:m.model},m.name)));
      if(models.some(m=>m.model===keep.model))model.value=keep.model;
    }else model=h('input',{name:'model',value:keep.model??'',maxLength:128,autocomplete:'off',spellcheck:false,required:local(),placeholder:local()?'':t('Predefinito','Default')});
    picks.replaceChildren(h('label',{},t('Modello','Model'),model),h('label',{},t('Impegno','Effort'),effort));
    levels(model.value);
    if([...effort.options].some(o=>o.value===keep.effort))effort.value=keep.effort;
  }
  async function look(quiet){
    const mine=++turn,provider=select.value;
    if(!quiet){models=[];picks.replaceChildren();account.hidden=update.hidden=again.hidden=true;tell(t('Controllo l’accesso e i modelli…','Checking the sign-in and the models…'));}
    let found,error;
    try{found=await call('provider.status',{provider});}catch(e){error=e;}
    if(mine!==turn||!select.isConnected)return;
    const signedOut=['AUTH_REQUIRED','CODEX_CHATGPT_REQUIRED','AUTH_METHOD_UNVERIFIED'].includes(error?.code);
    // The person is still signing in over there: look again, without a word.
    if(quiet&&error&&Date.now()<until){setTimeout(()=>mine===turn&&look(true),4000);return;}
    account.textContent=signedOut?t('Accedi','Sign in'):t('Cambia account','Change account');account.className=signedOut?'primary':'';
    account.hidden=local()||(!!error&&!signedOut);update.hidden=local()||error?.code==='CLI_MISSING';again.hidden=!error&&found.ready!==false;
    if(error)return tell(explain(error),false);
    const before=JSON.stringify(models);models=found.models;
    if(!quiet||before!==JSON.stringify(models)||!model)offer();
    if(found.ready===false)return tell(explain('CODEX_PLAN_UNAVAILABLE'),false);
    tell(local()?t('Ollama risponde.','Ollama is answering.'):t('Collegata al tuo account.','Signed in to your account.'),true);
  }
  async function visit(action){
    try{
      await call('provider.open',{provider:select.value,action});
      const mine=++turn;again.hidden=false;
      // Windows cannot replace a program that is being asked questions: wait for the person.
      if(action==='update')return tell(t('L’aggiornamento è partito in un’altra finestra. Quando finisce, premi «Ricontrolla».','The update has started in another window. When it ends, press “Check again”.'),false);
      until=Date.now()+300_000;
      state.textContent=t('Completa l’accesso nel browser. Quando hai finito, me ne accorgo da solo.','Complete the sign-in in your browser. I will notice when you are done.');
      setTimeout(()=>mine===turn&&look(true),4000);
    }catch(e){tell(explain(e),false);}
  }
  select.addEventListener('change',()=>{until=0;look();});
  queueMicrotask(look);
  return {
    fields:h('div',{className:'fields'},h('label',{},t('La tua AI','Your AI'),select),
      h('div',{className:'go'},state,account,update,again),picks,
      h('small',{},t('L’elenco arriva ogni volta dal programma della tua AI. Se manca un modello appena uscito, aggiorna il programma. Un impegno più alto richiede più tempo e consuma di più.','The list comes from your AI’s program every time. If a model that has just come out is missing, update the program. A higher effort takes longer and uses more.'))),
    local,
    name:()=>select.selectedOptions[0].textContent.split(',')[0],
    order:()=>({provider:select.value,...model.value.trim()?{model:model.value.trim()}:{},...effort.value?{effort:effort.value}:{}}),
    async save(project_id){
      const change={project_id,provider:select.value,model:model.value.trim(),effort:effort.value,offline:false,allow_remote:true};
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
const clientName=()=>({codex:'Codex',claude:'Claude Code',ollama:'Ollama'})[sameClient().provider]??t('la tua AI','your AI');
const sample=()=>t('Rifammi il design del mio sito.','Redesign my site.');
const requests=n=>n===1?t('una richiesta','one request'):`${n} ${t('richieste','requests')}`;
const cost=n=>t(`Al massimo ${requests(n)} a ${clientName()}.`,`At most ${requests(n)} to ${clientName()}.`);

function ask(){
  const again=!!doc&&!fresh,site=again?doc.atelier?.site:null,ai=chooser();
  const url=h('input',{name:'url',inputMode:'url',autocomplete:'url',placeholder:t('www.esempio.it','www.example.com'),spellcheck:false});
  const words=h('textarea',{name:'brief',rows:3,maxLength:12000,required:!again,value:again?'':sample()});
  const consent=h('input',{type:'checkbox',required:true}),promise=h('span');
  const promiseText=()=>{promise.textContent=ai.local()
    ?t('Autorizzo ad aprire il sito e a usare i suoi testi, il logo e le foto per le proposte. Restano su questo computer.','I allow opening the site and using its texts, logo and photos for the proposals. They stay on this computer.')
    :t(`Autorizzo ad aprire il sito, a usare i suoi testi, il logo e le foto per le proposte e a inviarli a ${ai.name()} con il mio accesso.`,
      `I allow opening the site, using its texts, logo and photos for the proposals and sending them to ${ai.name()} with my sign-in.`);};
  ai.listen(promiseText);promiseText();
  const go=h('button',{className:'primary'},again?t('Crea una nuova serie','Create a new series'):t('Crea le proposte','Create the proposals'));
  const form=h('form',{noValidate:false,onsubmit:e=>{
    e.preventDefault();
    const page=site?null:address(url.value);
    if(page===undefined){url.setCustomValidity(t('Scrivi un indirizzo completo, per esempio www.esempio.it.','Enter a complete address, for example www.example.com.'));url.reportValidity();return;}
    act(go,async()=>{
      const text=words.value.trim();
      if(!again){
        say(t('Preparo il progetto.','Preparing the project.'));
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
    !site&&h('label',{className:'big'},again?t('Indirizzo del sito, se esiste','Address of the site, if there is one'):t('Indirizzo del sito da rifare','Address of the site to redesign'),url,h('small',{},t('Lascia vuoto se il sito non esiste ancora.','Leave empty if the site does not exist yet.'))),
    h('label',{},again?t('Che cosa vuoi di diverso?','What do you want to be different?'):t('Che cosa vuoi?','What do you want?'),words,again&&h('small',{},t('Facoltativo. I motivi dei rifiuti precedenti li conosco già.','Optional. I already know why you refused the earlier ones.'))),
    ai.fields,
    h('label',{className:'consent'},consent,promise),
    h('div',{className:'go'},go,h('p',{},t(`Al massimo ${CAPS.propose} richieste alla tua AI, di solito circa 250.000 token e dieci minuti. Il consumo vero lo vedi alla fine.`,
      `At most ${CAPS.propose} requests to your AI, usually about 250,000 tokens and ten minutes. You see the real usage at the end.`))));
  url.addEventListener('input',()=>url.setCustomValidity(''));
  return h('div',{className:'ask'},
    h('h1',{tabIndex:-1},again?t('Proviamo un’altra strada','Let’s try another way'):t('Che sito rifacciamo?','Which site shall we redesign?')),
    alarm(),
    !again&&h('p',{className:'lead'},t('Guardo il sito com’è, disegno tre strade diverse e le confronto con l’originale. Scegli tu, poi costruisco la pagina.','I look at the site as it is, draw three different directions and compare them with the original. You choose, then I build the page.')),
    form,again&&refused());
}

function work(){
  const {action,rows}=progress(doc);
  const clock=h('span'),tick=()=>{if(!clock.isConnected&&clock.dataset.on)return;clock.dataset.on='1';const s=Math.floor((Date.now()-since)/1000);clock.textContent=`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;setTimeout(tick,1000);};
  if(since)queueMicrotask(tick);
  const now=rows.find(r=>r.state==='in corso');say(now?.label??'');
  const stop=h('button',{type:'button',onclick:()=>act(stop,async()=>{await studio({action:'stop_exploration',id:doc.explorations.at(-1).id});await refresh();})},t('Ferma','Stop'));
  const seen=doc.atelier?.site;
  return h('div',{className:'work'},
    h('div',{},h('h1',{tabIndex:-1},{propose:t('Sto lavorando alle proposte','Working on the proposals'),delegate:t('Sto scegliendo','Choosing'),realize:t('Sto costruendo il sito','Building the site')}[action]),
      h('ol',{},rows.map(r=>h('li',{className:r.state.replace(' ','-'),'aria-current':r.state==='in corso'?'step':null},r.label,h('span',{className:'unseen'},' ('+({fatto:t('fatto','done'),'in corso':t('in corso','in progress'),'da fare':t('da fare','to do')})[r.state]+')')))),
      h('p',{className:'quiet'},since?[t('In corso da ','Running for '),clock,'. ']:null,t('Puoi lasciare aperta la finestra e tornare più tardi.','You can leave the window open and come back later.')),stop),
    seen&&desk(seen,'site',t('Il tuo sito oggi','Your site today')));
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
  const choose=current&&h('button',{type:'button',className:'primary',onclick:()=>act(choose,async()=>{doc=await studio({action:'choose',revision:doc.revision,id});shown='';draw();})},t('Scegli questa','Choose this one'));
  const beside=site&&current&&h('label',{className:'switch'},h('input',{type:'checkbox',checked:look.beside,onchange:e=>{look.beside=e.target.checked;shown='';draw(false);main.querySelector('.switch input')?.focus();}}),t('Metti accanto l’originale','Show the original beside it'));
  const old=doc.boards.some(b=>!b.layouts?.page);
  const pick=advice?.board_id&&h('button',{type:'button',onclick:()=>act(pick,()=>start({action:'delegate',...sameClient()}))},t('Scegli tu per me','Choose for me'));
  return h('div',{className:'gallery'},
    h('h1',{tabIndex:-1},rows.length===1?t('Una proposta per te','One proposal for you'):`${{2:t('Due','Two'),3:t('Tre','Three')}[rows.length]??rows.length} ${t('proposte per te','proposals for you')}`),alarm(),
    advice&&h('p',{className:'lead'},advice.board_id?h('strong',{},t(`Consiglio «${board(advice.board_id)?.title}». `,`I recommend “${board(advice.board_id)?.title}”. `)):h('strong',{},t('Non ne consiglio nessuna. ','I do not recommend any of them. ')),advice.reason),
    old&&h('p',{className:'quiet'},t('Queste proposte sono disegni di una versione precedente. Puoi guardarle, ma per costruire un sito serve una nuova serie.','These proposals are drawings from an earlier version. You can look at them, but building a site needs a new series.')),
    h('nav',{className:'thumbs','aria-label':t('Proposte','Proposals')},rows.map(r=>thumb(r.id,r.title,r,r.advised&&t('Consigliata','Recommended'))),site&&thumb('site',t('Il tuo sito oggi','Your site today'),site)),
    h('section',{className:'stage'+(side?' pair':''),'aria-label':current?.title??t('Il tuo sito oggi','Your site today')},
      side&&desk(site,'site',t('Il tuo sito oggi','Your site today')),desk(owner,id,current?current.title:t('Il tuo sito oggi','Your site today')),!side&&phone(owner,id,t('Sul telefono','On the phone'))),
    current&&h('section',{className:'about'},
      h('div',{},h('h2',{},current.title),h('p',{},current.concept),h('div',{className:'go'},choose,beside)),
      h('div',{},paragraph(t('Che cosa funziona','What works'),current.view?.strength),paragraph(t('Che cosa è più debole','What is weaker'),current.view?.weakness),
        current.advised&&paragraph(t('Che cosa migliorerei costruendola','What I would improve while building it'),advice.improve),
        current.view?.generic&&h('p',{className:'quiet'},t('Attenzione: questa somiglia a molti altri siti.','Careful: this one looks like many other sites.')))),
    h('section',{className:'decide'},
      pick&&h('div',{},h('h2',{},t('Preferisci non decidere?','Would you rather not decide?')),h('p',{},t('Le riguardo in ordine invertito e scelgo solo se il giudizio regge. ','I look at them again in reverse order and choose only if the judgement holds. '),cost(CAPS.delegate)),pick),
      reject()),
    studied(),refused(),usage());
}
function reject(){
  const why=h('textarea',{rows:2,required:true,maxLength:2000}),go=h('button',{},t('Rifiuta tutte','Refuse all'));
  return h('form',{onsubmit:e=>{e.preventDefault();act(go,async()=>{doc=await studio({action:'reject_all',revision:doc.revision,reason:why.value.trim()});shown='';draw();});}},
    h('h2',{},t('Non ti convince nessuna?','None of them convinces you?')),h('label',{},t('Che cosa non va?','What is wrong?'),why,h('small',{},t('Lo uso per la serie successiva. Queste proposte restano nell’archivio.','I use it for the next series. These proposals stay in the archive.'))),go);
}

function chosen(){
  const b=board(doc.chosen),decision=doc.atelier?.decision,real=!!b.layouts?.page;
  const go=real&&h('button',{type:'button',className:'primary',onclick:()=>act(go,()=>start({action:'realize',...sameClient()}))},t('Realizza il sito','Build the site'));
  return h('div',{className:'chosen'},
    h('div',{className:'about'},h('div',{},h('h1',{tabIndex:-1},b.title),
      alarm(),
      h('p',{className:'lead'},decision?decision.reason:t('Hai scelto questa proposta.','You chose this proposal.')),
      real?h('p',{},t('Ora la porto fino in fondo: tutte le sezioni, i menu, il telefono. La provo a sei larghezze, la riguardo e se serve la correggo una volta. ','Now I take it all the way: every section, the menus, the phone. I test it at six widths, look at it again and correct it once if needed. '),cost(CAPS.realize))
        :h('p',{},t('È un disegno di una versione precedente: si può guardare, ma per costruire il sito serve una nuova serie.','This is a drawing from an earlier version: you can look at it, but building the site needs a new series.')),
      h('div',{className:'go'},go)),h('div',{},h('details',{},h('summary',{},t('Ho cambiato idea','I changed my mind')),reject()))),
    h('section',{className:'stage'},desk(b,b.id,b.title),phone(b,b.id,t('Sul telefono','On the phone'))),studied(),refused(),usage());
}

/** The finished page at its true width, scaled only when it does not fit. */
function preview(url){
  const frame=h('iframe',{title:t('Il sito finito','The finished site'),src:url,sandbox:'allow-scripts',referrerPolicy:'no-referrer'}),box=h('div',{className:'preview'},frame);
  let size=[1440,900];
  const fit=()=>{const k=Math.min(1,box.clientWidth/size[0]);frame.style.width=size[0]+'px';frame.style.height=size[1]+'px';frame.style.transform=`translateX(${Math.max(0,(box.clientWidth-size[0]*k)/2)}px) scale(${k})`;box.style.height=size[1]*k+'px';};
  new ResizeObserver(fit).observe(box);
  const tabs=h('div',{className:'widths',role:'group','aria-label':t('Larghezza dell’anteprima','Preview width')},[['Computer',1440,900],['Tablet',768,1024],[t('Telefono','Phone'),390,844]].map(([label,w,tall],i)=>
    h('button',{type:'button','aria-pressed':String(!i),onclick:e=>{size=[w,tall];for(const b of tabs.children)b.setAttribute('aria-pressed',String(b===e.currentTarget));fit();}},label)));
  return [tabs,box];
}
function site(){
  const run=doc.active_version,b=board(doc.chosen),o=doc.atelier?.outcome,mine=o?.run_id===run?o:null,place=h('div',{className:'place'},h('p',{className:'quiet'},t('Apro l’anteprima…','Opening the preview…')));
  call('preview.open',{...here(),run_id:run}).then(v=>place.replaceChildren(...preview(v.url)),e=>place.replaceChildren(h('p',{className:'alarm'},explain(e))));
  const out=h('p',{role:'status'}),save=h('button',{type:'button',className:'primary',onclick:()=>act(save,async()=>{const v=await studio({action:'deliver',revision:doc.revision,confirm:true});out.replaceChildren(t('Fatto. Lo trovi in ','Done. You will find it in '),h('code',{},v.path));})},t('Esporta in una cartella','Export to a folder'));
  const text=h('textarea',{rows:3,required:true,maxLength:4000}),change=h('button',{},t('Applica la modifica','Apply the change'));
  const technical=doc.versions.find(v=>v.run_id===run)?.technical;
  return h('div',{className:'site'},
    h('div',{className:'about'},
      h('div',{},h('h1',{tabIndex:-1},t('Il tuo sito è pronto','Your site is ready')),alarm(),
        h('p',{className:'lead'},t(`Costruito da «${b?.title??'proposta scelta'}». `,`Built from “${b?.title??'the chosen proposal'}”. `),mine?review(mine.review):''),
        h('div',{className:'go'},save),h('p',{className:'quiet'},t('Nella cartella trovi il sito, le ragioni del design, colori e caratteri, e il rapporto dei controlli.','The folder holds the site, the reasons behind the design, colours and typefaces, and the report of the checks.')),out),
      h('div',{},h('h2',{},t('Controlli','Checks')),mine
        ?mine.checks.length?h('ul',{},mine.checks.map(c=>h('li',{},check(c)))):h('p',{},t('Superati a sei larghezze, da 320 a 1920 px: comandi, immagini, bordi, errori e accessibilità automatica.','Passed at six widths, from 320 to 1920 px: controls, images, edges, errors and automatic accessibility.'))
        :h('p',{},technical==='pass'||technical==='PASS'?t('Superati.','Passed.'):t('Per questa versione non sono tutti conclusi.','Not all of them are finished for this version.')),
        h('p',{className:'quiet'},t('Non ho controllato telefoni veri, Safari, Firefox e lettori di schermo.','I did not check real phones, Safari, Firefox or screen readers.')))),
    place,
    h('section',{className:'decide'},
      b?.layouts?.page&&h('form',{onsubmit:e=>{e.preventDefault();act(change,()=>start({action:'realize',note:text.value.trim(),...sameClient()}));}},
        h('h2',{},t('Vuoi cambiare qualcosa?','Do you want to change something?')),h('label',{},t('Dimmi che cosa','Tell me what'),text,h('small',{},cost(CAPS.change),t(' La versione di adesso resta salvata.',' The current version stays saved.'))),change),
      versions(),h('details',{},h('summary',{},t('Voglio ripartire da zero','I want to start again from zero')),reject())),
    studied(),refused(),usage());
}
function versions(){
  if(doc.versions.length<2)return null;
  return h('div',{},h('h2',{},t('Versioni','Versions')),h('ol',{className:'versions'},doc.versions.map((v,i)=>{
    const now=v.run_id===doc.active_version;
    const back=h('button',{type:'button',onclick:()=>act(back,async()=>{doc=await studio({action:'restore',revision:doc.revision,run_id:v.run_id,reason:t('Scelta dalla finestra','Chosen from the window')});shown='';draw();})},t('Torna a questa','Go back to this one'));
    return h('li',{},`${t('Versione','Version')} ${i+1} `,now?h('em',{},t('in uso','in use')):back);
  })));
}

function studied(){
  const a=doc.atelier;if(!a?.references?.length&&!a?.reading)return null;
  return h('details',{className:'studied'},h('summary',{},t('Che cosa ho guardato','What I looked at')),
    a.reading&&h('p',{},a.reading),
    a.references.length>0&&h('ul',{},a.references.map(r=>{
      const note=h('span',{role:'status'}),vote=(liked,label)=>h('button',{type:'button',onclick:e=>act(e.currentTarget,async()=>{await remember(taste(liked,r));note.textContent=t(' Segnato nei tuoi gusti.',' Saved in your tastes.');})},label);
      return h('li',{},h('a',{href:r.url,target:'_blank',rel:'noreferrer noopener'},new URL(r.url).hostname.replace(/^www\./,'')),' ',h('span',{},r.study),h('span',{className:'votes'},vote(true,t('Mi piace','I like it')),vote(false,t('Non fa per me','Not for me')),note));
    })));
}
function refused(){
  const rows=(doc.history??[]).filter(x=>x.boards?.length);
  return rows.length>0&&h('details',{className:'refused'},h('summary',{},t(`Proposte rifiutate (${rows.length} serie)`,`Refused proposals (${rows.length} series)`)),
    rows.map(x=>h('section',{},h('p',{},h('strong',{},t('Perché: ','Why: ')),x.reason),h('div',{className:'thumbs'},x.boards.map(b=>{
      const f=b.frames?.desktop,img=f&&h('img',{alt:'',width:f.width,height:f.height,loading:'lazy'});if(f)fill(img,b.id,'desktop',f.sha256);
      return h('figure',{},img,h('figcaption',{},b.title));
    })))));
}
function usage(){
  const {calls,tokens}=spent(doc);
  return calls>0&&h('p',{className:'quiet usage'},t(`Finora ${requests(calls)} alla tua AI`,`So far ${requests(calls)} to your AI`)+(tokens?`, ${count(tokens)} ${t('token','tokens')}.`:'.'));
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
  const fields=rows.map(p=>h('textarea',{rows:8,spellcheck:false,value:p.preferences.join('\n'),'aria-label':t('I tuoi gusti','Your tastes')})),error=h('p',{className:'alarm',role:'alert',hidden:true});
  const save=h('button',{className:'primary'},t('Salva','Save'));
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
  }},h('h2',{id:'dialog-title'},t('I tuoi gusti','Your tastes')),h('p',{},t('Una cosa per riga, al massimo 12. Li leggo prima di disegnare e li invio alla tua AI insieme alla richiesta. Valgono solo per questo progetto. Per cancellarli svuota il testo.','One thing per line, 12 at most. I read them before drawing and send them to your AI with the request. They apply only to this project. To delete them, empty the text.')),
    fields,error,h('div',{className:'go'},save,h('button',{type:'button',onclick:()=>dialog.close()},t('Annulla','Cancel')))));
  dialog.showModal();
}

/** It cannot be undone: say which work it is, what goes and what stays. */
function remove(){
  const {project_id,projects,sessions}=space,name=projects.find(p=>p.id===project_id)?.name??'',error=h('p',{className:'alarm',role:'alert',hidden:true});
  const when=s=>new Intl.DateTimeFormat(t('it-IT','en-GB'),{dateStyle:'long',timeStyle:'short'}).format(s.created*1000);
  const go=h('button',{className:'primary'},t('Elimina per sempre','Delete for good'));
  dialog.replaceChildren(h('form',{onsubmit:async e=>{
    e.preventDefault();go.disabled=true;error.hidden=true;
    try{
      const {complete}=await call('project.delete',{project_id,confirm:true});
      dialog.close();
      await act(null,async()=>{await enter();if(!complete){trouble=explain('REMOVAL_INCOMPLETE');shown='';draw();}});
    }catch(x){error.textContent=explain(x);error.hidden=false;}finally{go.disabled=false;}
  }},h('h2',{id:'dialog-title'},t(`Eliminare «${name}»?`,`Delete “${name}”?`)),
    h('ul',{},sessions.map(s=>h('li',{},h('strong',{},when(s)),h('br'),s.title))),
    h('p',{},t('Cancello da questo computer le proposte, il sito costruito, le foto, i messaggi e i gusti di questo progetto. Non si può annullare.','I delete from this computer the proposals, the site that was built, the photos, the messages and the tastes of this project. It cannot be undone.')),
    h('p',{className:'quiet'},t('Le cartelle che hai già esportato restano dove sono.','The folders you have already exported stay where they are.')),
    error,h('div',{className:'go'},h('button',{type:'button',autofocus:true,onclick:()=>dialog.close()},t('Annulla','Cancel')),go)));
  dialog.showModal();
}

function pickers(){
  const fillIn=(select,label,rows,current,name)=>{label.hidden=rows.length<(select.id==='project'?1:2);select.replaceChildren(...rows.map(r=>h('option',{value:r.id,selected:r.id===current},name(r))));};
  fillIn($('project'),$('project-label'),fresh?[{id:'',name:t('Nuovo sito','New site')},...space.projects]:space.projects,fresh?'':space.project_id,r=>r.name);
  fillIn($('session'),$('session-label'),fresh?[]:space.sessions,space.session_id,r=>r.title);
  $('new').hidden=fresh||!space.projects.length;$('taste').hidden=$('remove').hidden=fresh||!space.project_id;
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
$('language').addEventListener('click',()=>act($('language'),async()=>{
  const language=t('en','it'),fields=()=>[...main.querySelectorAll('input:not([type=checkbox]),textarea')];
  await call('language.set',{language});
  // What the person has typed survives the change of language.
  const typed=fields().map(x=>x.value===sample()?'':x.value);
  frame(language);space.language=language;shown='';draw();
  fields().forEach((x,i)=>{if(typed[i])x.value=typed[i];});
}));
$('taste').addEventListener('click',()=>act($('taste'),tastes));
$('remove').addEventListener('click',remove);
frame(navigator.language.startsWith('it')?'it':'en');
try{
  const ticket=location.hash.slice(1);
  if(ticket){history.replaceState(null,'','/');await post('/session',{ticket});}
  await enter();
}catch(e){main.replaceChildren(h('div',{className:'ask'},h('h1',{},t('Non riesco ad aprire lo studio','I cannot open the studio')),h('p',{className:'alarm',role:'alert'},explain(e))));}
