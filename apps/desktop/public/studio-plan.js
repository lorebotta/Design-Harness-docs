// A guided, local plan is only click + observable outcome. The engine is
// still the authority for scope, revision, absent plan, persistence and usage.
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const keys=(x,fields)=>object(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const id=s=>typeof s==='string'&&s.length>0&&s.length<=128&&!/[^A-Za-z0-9_-]/.test(s);
const positive=n=>Number.isSafeInteger(n)&&n>0&&n<=0xffffffff;
const label=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n&&s.trim()===s&&!/[\p{Cc}]/u.test(s);
const clicks=[['button','Pulsante'],['link','Collegamento']];
const targets=[...clicks,['heading','Titolo'],['status','Stato'],['dialog','Finestra di dialogo'],
 ['region','Sezione'],['textbox','Campo di testo'],['tab','Scheda']];
const expectations=[['expectVisible','È visibile'],['expectExactText','Mostra il testo esatto'],['expectFocus','Ha il focus della tastiera']];
const nameOf=(all,key)=>all.find(([a])=>a===key)?.[1];
export function validLocalPlanSteps(steps){
 if(!Array.isArray(steps)||steps.length!==2)return false;
 const [click,expect]=steps;
 if(!keys(click,['action','role','name'])||click.action!=='click'||!nameOf(clicks,click.role)||!label(click.name,200))return false;
 const text=expect?.action==='expectExactText';
 return keys(expect,text?['action','role','name','value']:['action','role','name'])&&!!nameOf(expectations,expect.action)&&
  !!nameOf(targets,expect.role)&&label(expect.name,200)&&(!text||label(expect.value,512));
}
export function validLocalPlanRequest(input){
 return keys(input,['project_id','session_id','board_id','round','revision','steps','confirm'])&&
  [input.project_id,input.session_id,input.board_id].every(id)&&positive(input.round)&&positive(input.revision)&&input.revision<0xffffffff&&
  input.confirm===true&&validLocalPlanSteps(input.steps);
}
export function localPlanTarget(doc,key){
 if(!object(doc)||doc.local_plan_start!==true||Object.hasOwn(doc,'step_count')||doc.state!=='selected'||doc.selected_by!=='user'||
    doc.recovery_notice||doc.active_version!==null||!Array.isArray(doc.versions)||doc.versions.length||
    !Array.isArray(doc.explorations)||doc.explorations.some(x=>x?.status==='running')||
    ![doc.project_id,doc.session_id,doc.chosen].every(id)||!positive(doc.round)||!positive(doc.revision)||doc.revision>=0xffffffff||
    key!==JSON.stringify([doc.project_id,doc.session_id]))return null;
 const boards=Array.isArray(doc.boards)?doc.boards.filter(b=>b?.id===doc.chosen):[];
 if(boards.length!==1||typeof boards[0].title!=='string'||!boards[0].title.trim())return null;
 return {board_id:doc.chosen,round:doc.round,revision:doc.revision,title:boards[0].title};
}
// A correlated workspace response resolves the UI barrier only when it
// independently proves a usable current plan state, not the prior outcome.
export function localPlanReadback(doc,key,intent){
 if(!object(doc)||!intent||![doc.project_id,doc.session_id,doc.chosen].every(id)||
    key!==JSON.stringify([doc.project_id,doc.session_id])||!positive(doc.revision)||!positive(doc.round)||
    doc.revision<intent.revision||doc.round<intent.round||
    doc.revision===intent.revision&&(doc.round!==intent.round||doc.chosen!==intent.board_id))return false;
 if(localPlanTarget(doc,key))return true;
 return doc.revision>intent.revision&&doc.state==='selected'&&doc.local_plan_start===false&&
  Number.isSafeInteger(doc.step_count)&&doc.step_count>=2&&doc.step_count<=40;
}
export function openLocalPlan(target,{el,field,show,current,save}){
 const stillCurrent=()=>{if(!current())throw Error('La direzione o la serie è cambiata. Aggiorna prima di riprovare.');};
 const stepsFrom=d=>[
  {action:'click',role:d.start_role,name:d.start_name},
  {action:d.result_action,role:d.result_role,name:d.result_name,...d.result_action==='expectExactText'?{value:d.result_text}:{}}
 ];
 stillCurrent();
 const title=el('p','','Direzione: '+target.title);
 show('Prepara il piano di verifica',[
  title,el('p','','Descrivi un gesto e il risultato da verificare. Non avvia una prova e non modifica il sito.'),
  field('1. Controllo da attivare','start_role','select','button',{items:clicks}),
  field('Nome esatto del controllo','start_name','text','',{required:true,max:200,placeholder:'Es. Conferma appuntamento'}),
  field('2. Risultato atteso','result_action','select','expectVisible',{items:expectations}),
  field('Elemento da verificare','result_role','select','heading',{items:targets}),
  field('Nome esatto dell’elemento atteso','result_name','text','',{required:true,max:200,placeholder:'Es. Appuntamento confermato'}),
  field('Testo esatto atteso','result_text','text','',{max:512,help:'Compila soltanto se hai scelto «Mostra il testo esatto». Non inserire dati personali.'})
 ],'Rivedi i due passi',d=>{
  stillCurrent();
  const steps=stepsFrom(d);
  if(!validLocalPlanSteps(steps)||d.result_action!=='expectExactText'&&d.result_text)
   throw Error('Controlla i nomi esatti e lascia il testo vuoto se non deve essere confrontato.');
  const [click,outcome]=steps, list=el('ol');
  list.append(el('li','','Attiva '+nameOf(clicks,click.role).toLowerCase()+' «'+click.name+'».'),
   el('li','',nameOf(targets,outcome.role)+' «'+outcome.name+'»: '+nameOf(expectations,outcome.action).toLowerCase()+
    (outcome.action==='expectExactText'?' «'+outcome.value+'».':'.')));
  let sent=false;
  show('Conferma il piano di verifica',[
   el('p','','Direzione: '+target.title),list,
   el('p','','Il piano resta nello studio. Salvarlo non avvia il lavoro e non dimostra che la prova riesca.')
  ],'Salva piano',async()=>{
   if(sent)throw Error('Richiesta già inviata. Aggiorna lo studio per controllare lo stato.');
   stillCurrent();sent=true;
   await save({action:'local_plan_create',board_id:target.board_id,round:target.round,revision:target.revision,steps,confirm:true});
  });
 });
}
