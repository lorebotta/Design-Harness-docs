const messages={
  STALE_MEMORY_REVISION:'Il profilo è cambiato altrove. La tua bozza è ancora qui. Rileggi la versione salvata prima di riprovare.',
  MEMORY_PROFILE_UNAVAILABLE:'Questo profilo non è più disponibile in questo progetto.',
  INVALID_MEMORY_PREFERENCES:'Usa al massimo 12 preferenze distinte, una per riga e fino a 512 byte per riga.',
  MEMORY_PROFILE_LIMIT:'Questo progetto ha raggiunto il limite di 128 profili.',
  PROJECT_BUSY:'Il progetto è occupato. Riprova tra poco.',
  UNKNOWN_PROJECT:'Il progetto selezionato non è più disponibile.'
};
const idOK=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
const revisionOK=revision=>Number.isSafeInteger(revision)&&revision>0&&revision<=0xFFFFFFFF;
const countOK=count=>Number.isSafeInteger(count)&&count>=0&&count<=12;
const sameId=(row,id)=>row?.id===id&&idOK(id);
const profilesOK=profiles=>Array.isArray(profiles)&&profiles.every(p=>idOK(p?.id)&&revisionOK(p.revision)&&countOK(p.preference_count));
const profileLabel=row=>'Profilo '+row.id+' · '+row.preference_count+(row.preference_count===1?' preferenza':' preferenze');
export function createClientMemory({trigger,call}){
  const node=(tag,text='',cls='')=>{
    const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
  };
  const button=(label,fn,cls='secondary')=>{
    const b=node('button',label,cls);b.type='button';b.addEventListener('click',fn);return b;
  };
  const dlg=node('dialog','','client-memory');
  dlg.setAttribute('aria-labelledby','client-memory-title');
  dlg.setAttribute('aria-describedby','client-memory-scope');
  document.body.append(dlg);
  let project=null,view=null;
  // A submitted delete may finish after closing or changing project. Block
  // resubmission of that exact revision for the lifetime of this window.
  const pendingDeletes=new Map();
  const alive=v=>view===v&&dlg.open&&project?.id===v.project;
  const heading=(text,tag='h3')=>{
    const p=node(tag,text,'memory-title');p.tabIndex=-1;return p;
  };
  const close=(restore=true)=>{
    view=null;
    if(dlg.open)dlg.close();
    dlg.replaceChildren();
    if(restore&&trigger.isConnected&&!trigger.disabled&&trigger.getClientRects().length)trigger.focus();
  };
  dlg.addEventListener('cancel',e=>{
    e.preventDefault();
    if(view?.cancel&&(!view.pending||view.pending==='get'||view.pending==='list'))view.cancel();
    else close();
  });
  dlg.addEventListener('close',()=>{if(!dlg.open&&view)close();});
  function page(v,content,onClose=()=>close()){
    const title=heading('Memoria del cliente','h2');
    title.id='client-memory-title';
    const x=button('Chiudi',onClose,'quiet');v.closeButton=x;
    const header=node('div','','dialog-title');header.append(title,x);
    const scope=node('p','Solo in questo progetto: '+v.name,'memory-scope');
    scope.id='client-memory-scope';
    const notice=node('p','','memory-notice');notice.setAttribute('role','status');
    const error=node('p','','memory-error');error.setAttribute('role','alert');
    v.pending=null;v.notice=notice;v.error=error;
    dlg.replaceChildren(header,scope,content,notice,error);
    return title;
  }
  function failed(v,error){
    if(alive(v))v.error.textContent=Object.hasOwn(messages,error?.code)
      ?messages[error.code]:'Impossibile completare l’operazione sulla memoria locale. Controlla il profilo prima di riprovare.';
  }
  async function talk(v,command,ok,controls=[],onFailure,perform=call){
    if(!alive(v)||v.pending)return;
    const notice=v.notice,error=v.error;
    const origin=document.activeElement;
    const current=()=>alive(v)&&v.notice===notice;
    v.pending=command.action;
    notice.textContent=['list','get'].includes(command.action)
      ?'Lettura locale in corso…':'Salvataggio locale in corso. Chiudere non annulla la richiesta.';
    error.textContent='';
    // A conflicting edit may already forbid saving or deleting. A failed retry must not unlock it.
    const paused=controls.filter(control=>!control.disabled);
    for(const control of paused)control.disabled=true;
    try{
      const data=await perform({project_id:v.project,command});
      if(current()){v.pending=null;notice.textContent='';ok(data)}
    }catch(e){
      if(current()){
        v.pending=null;notice.textContent='';failed(v,e);onFailure?.(e,origin);
        queueMicrotask(()=>{if(current()&&controls.includes(origin)&&!origin.disabled&&
          [document.body,dlg].includes(document.activeElement))origin.focus();});
      }
    }finally{
      if(current()){
        v.pending=null;for(const control of paused)control.disabled=false;
      }
    }
  }
  function home(v,status=''){
    const body=node('div'), title=heading('Profili salvati');
    const intro=node('p','Salva solo preferenze di design dichiarate. Non vengono lette dalla chat, usate dall’agente o inviate a un servizio. Non inserire nomi, credenziali o dati sensibili.','note');
    const list=node('ul','','list memory-list');list.setAttribute('aria-label','Profili salvati');
    const empty=node('p','','note');
    const actions=node('div','','dialog-actions'), create=button('Nuovo profilo',()=>edit(v,null),'primary');
    const read=button('Ricarica elenco',()=>load(false));
    actions.append(read,create);body.append(intro,title);
    if(status){const result=node('p',status);result.setAttribute('role','status');body.append(result);}
    body.append(list,empty,actions);v.cancel=null;
    page(v,body);title.focus();
    const load=moveFocus=>talk(v,{action:'list'},({profiles})=>{
      if(!profilesOK(profiles))throw Error();
      const items=profiles.map(row=>{
        const li=node('li');
        const b=button(profileLabel(row),()=>{
          talk(v,{action:'get',id:row.id},({profile})=>edit(v,profile,row.id),[read,create,...list.querySelectorAll('button')]);
        });
        li.append(b);return li;
      });
      list.replaceChildren(...items);empty.textContent=items.length?'':'Non è ancora stato creato alcun profilo.';
      if(moveFocus&&document.activeElement===dlg)title.focus();
    },[read,create,...list.querySelectorAll('button')]);
    load(true);
  }
  function edit(v,profile,expected){
    if(expected&&(!sameId(profile,expected)||!revisionOK(profile.revision)||
       !Array.isArray(profile.preferences)||profile.preferences.length>12||
       !profile.preferences.every(x=>typeof x==='string')))throw Error();
    const existing=expected!==undefined,body=node('div'),editor=node('div');
    const title=heading(existing?'Modifica profilo':'Nuovo profilo');
    const note=node('p',existing?'ID '+expected+' · revisione '+profile.revision:'Il programma assegnerà un identificativo a questo profilo.','note');
    const label=node('label','','field'),labelText=node('span','Preferenze di design');
    labelText.id='client-memory-input-label';
    const input=node('textarea');input.rows=5;input.spellcheck=false;input.autocomplete='off';
    input.setAttribute('aria-labelledby',labelText.id);
    input.setAttribute('aria-describedby','client-memory-help');
    const help=node('small','Una per riga, massimo 12. Puoi lasciare il profilo vuoto.');help.id='client-memory-help';
    const saved=existing?profile.preferences.join('\n'):'';input.value=saved;
    label.append(labelText,input,help);input.addEventListener('input',()=>{input.removeAttribute('aria-invalid');});
    let createUnconfirmed=false;
    const save=button(existing?'Salva modifiche':'Crea profilo',()=>{
      if(createUnconfirmed)return;
      const values=input.value.split('\n').filter(line=>line!=='');
      if(values.length>12||new Set(values).size!==values.length||values.some(text=>
          text.trim()!==text||new TextEncoder().encode(text).length>512||/\p{Cc}/u.test(text))){
        input.setAttribute('aria-invalid','true');failed(v,{code:'INVALID_MEMORY_PREFERENCES'});input.focus();return;
      }
      const payload=existing?{action:'replace',id:expected,expected_revision:profile.revision,preferences:values}:{action:'create',preferences:values};
      talk(v,payload,({receipt})=>{
        if(!idOK(receipt?.id)||!revisionOK(receipt.revision)||!countOK(receipt.preference_count)||
           receipt.action!==(existing?'replaced':'created')||
           (existing?(receipt.id!==expected||receipt.revision!==profile.revision+1):
             receipt.revision!==1||receipt.preference_count!==values.length))throw Error();
        home(v,existing?'Modifiche salvate.':'Profilo creato.');
      },controls,existing?markConflict:markCreateUnconfirmed);
    },'primary');
    const exitEditor=()=>leave(()=>home(v));
    const back=button('Torna ai profili',exitEditor);
    const remove=existing?button('Elimina profilo',()=>{
      const viewMessages=[v.notice.textContent,v.error.textContent];
      const draftSelection=Number.isInteger(input.selectionStart)
        ?[input.selectionStart,input.selectionEnd,input.selectionDirection]:null;
      confirm(v,profile,()=>{mount(viewMessages);remove.focus();},()=>{
        if(v.pending||input.value===saved){close();return;}
        mount(viewMessages);v.closeButton.focus();leave(()=>close());
      },error=>{
        // Preserve the old return-to-list path when there is no draft to keep.
        if(input.value===saved){home(v,'Eliminazione non eseguita. Controlla l’elenco aggiornato.');return;}
        // Restore the same draft; no automatic deletion retry or profile reload.
        mount();failed(v,error);markConflict(error,null,{selection:draftSelection});
      });
    },'quiet memory-delete'):null;
    const refresh=existing?button('Scarta bozza e rileggi',()=>{
      talk(v,{action:'get',id:expected},({profile:latest})=>edit(v,latest,expected),controls,markConflict);
    }):null;
    const controls=[save,back,input,...existing?[remove,refresh]:[]];
    const uncertainty=existing?null:node('section');
    function markCreateUnconfirmed(error,origin){
      if(error?.creationRefused===true)return;
      createUnconfirmed=true;uncertainty.hidden=false;
      v.error.textContent='Creazione non confermata. La bozza resta qui. Non inviare di nuovo da questo editor.';
      queueMicrotask(()=>{
        if(!alive(v)||!dlg.contains(uncertainty))return;
        save.disabled=true;
        if([origin,document.body,dlg].includes(document.activeElement))uncertainty.querySelectorAll('button')[0].focus();
      });
    }
    if(uncertainty){
      uncertainty.hidden=true;
      const info=node('p','Il profilo potrebbe essere già stato creato. L’elenco mostra lo stato attuale, ma non conferma l’esito di questa richiesta.','note');
      const checked=node('div'),result=node('p');
      const reread=button('Controlla l’elenco senza scartare',()=>{
        if(!createUnconfirmed)return;
        checked.replaceChildren();result.setAttribute('role','status');result.textContent='';
        talk(v,{action:'list'},({profiles})=>{
          if(!profilesOK(profiles))throw Error();
          result.textContent=profiles.length?'Profili salvati al momento della lettura.':'Nessun profilo nell’elenco al momento della lettura.';
          if(profiles.length){
            const list=node('ul','','list memory-list');list.setAttribute('aria-label','Profili salvati al momento della lettura');
            list.append(...profiles.map(row=>node('li',profileLabel(row))));checked.append(list);
          }
        },[reread]);
      });
      uncertainty.append(info,reread,result,checked);
    }
    let stale=false;
    const markConflict=(error,origin,rejectedDelete=null)=>{
      if(!existing||!['STALE_MEMORY_REVISION','MEMORY_PROFILE_UNAVAILABLE'].includes(error?.code))return;
      stale=true;
      const unavailable=error.code==='MEMORY_PROFILE_UNAVAILABLE';
      refresh.hidden=unavailable;
      if(unavailable){
        // A missing profile cannot be reloaded. Keep the draft selectable, never recreate the profile.
        input.readOnly=true;
        back.textContent='Scarta bozza e torna ai profili';
        v.error.textContent=messages.MEMORY_PROFILE_UNAVAILABLE+' La bozza non è salvata. Puoi copiarla prima di uscire.';
      }
      if(rejectedDelete)v.error.textContent='Eliminazione non eseguita. '+v.error.textContent;
      const recovery=unavailable?back:refresh;
      queueMicrotask(()=>{
        if(!alive(v)||!dlg.contains(body)||!stale)return;
        save.disabled=true;remove.disabled=true;
        if(rejectedDelete){
          input.focus();
          if(rejectedDelete.selection)input.setSelectionRange(...rejectedDelete.selection);
          return;
        }
        if((origin===save||origin===refresh)&&[document.body,dlg,origin].includes(document.activeElement)&&
           !recovery.disabled&&recovery.getClientRects().length)recovery.focus();
      });
    };
    if(refresh)refresh.hidden=true;
    const actions=node('div','','dialog-actions');actions.append(back,...existing?[remove,refresh]:[],save);
    editor.append(title,note,label,actions);if(uncertainty)editor.append(uncertainty);
    const warning=node('section'),question=heading('Scartare la bozza?');
    question.id='client-memory-discard-heading';
    warning.setAttribute('aria-labelledby',question.id);
    const description=node('p',existing
      ?'Le modifiche non salvate andranno perse. Questa scelta non salva né elimina il profilo.'
      :'Il nuovo profilo non verrà creato e le preferenze digitate andranno perse.','note');
    description.id='client-memory-discard-detail';
    const keep=button('Tieni la bozza',stay);
    keep.setAttribute('aria-describedby',description.id);
    const discard=button('Scarta bozza',()=>{
      if(!exit||!alive(v)||!dlg.contains(warning))return;
      const destination=exit;exit=null;destination();
    },'quiet');
    const choices=node('div','','dialog-actions');choices.append(keep,discard);
    warning.append(question,description,choices);warning.hidden=true;
    body.append(editor,warning);
    let exit=null,anchor=null,selection=null;
    function leave(destination){
      if(!alive(v)||!dlg.contains(body)||exit)return;
      // The submitted operation has already begun; dismissal cannot cancel it.
      if(v.pending&&!(createUnconfirmed&&v.pending==='list')||input.value===saved){destination();return;}
      if(createUnconfirmed)description.textContent='Scartare la bozza non annulla la richiesta già inviata e non elimina un profilo eventualmente creato.';
      exit=destination;anchor=document.activeElement;
      selection=anchor===input&&Number.isInteger(input.selectionStart)
        ?[input.selectionStart,input.selectionEnd,input.selectionDirection]:null;
      editor.hidden=true;warning.hidden=false;v.closeButton.disabled=true;
      v.cancel=stay;keep.focus();
    }
    function stay(){
      if(!exit||!alive(v)||!dlg.contains(warning))return;
      exit=null;warning.hidden=true;editor.hidden=false;v.closeButton.disabled=false;v.cancel=exitEditor;
      const target=anchor?.isConnected&&!anchor.disabled&&anchor.getClientRects().length?anchor:input;
      target.focus();
      if(target===input&&selection)input.setSelectionRange(...selection);
      anchor=null;selection=null;
    }
    function mount([notice='',error='']=[]){
      page(v,body,()=>leave(()=>close()));v.cancel=exitEditor;
      v.notice.textContent=notice;v.error.textContent=error;
    }
    mount();input.focus();
  }
  function confirm(v,profile,restore,onClose,onConflict){
    const body=node('div'),title=heading('Eliminare questo profilo?');
    const detail=node('p','Profilo '+profile.id+'. Le preferenze di questo profilo saranno rimosse dalla memoria locale. La cancellazione non tocca la chat o i backup.','note');
    const cancel=()=>{if(!v.pending)restore();};
    const no=button('Annulla eliminazione',cancel);
    const key=JSON.stringify([v.project,profile.id,profile.revision]);
    const status=node('p','','note');status.setAttribute('role','status');
    const inspect=button('Controlla l’elenco senza eliminare',()=>{
      talk(v,{action:'list'},({profiles})=>{
        if(!profilesOK(profiles)||new Set(profiles.map(row=>row.id)).size!==profiles.length)throw Error();
        const row=profiles.find(row=>row.id===profile.id);
        status.textContent=row?'Il profilo compare nell’elenco attuale (revisione '+row.revision+'). La lettura non conferma l’esito della richiesta precedente.':
         'Il profilo non compare nell’elenco attuale. Questo non conferma che la richiesta precedente lo abbia eliminato.';
      },[inspect]);
    });
    inspect.hidden=true;
    function explain(state,moveFocus=false){
      yes.disabled=true;inspect.hidden=false;
      status.textContent=state==='pending'?'Una richiesta di eliminazione è già stata inviata per questa revisione.':
       state==='confirmed'?'Eliminazione confermata per questa revisione.':'Eliminazione non confermata. Non ripetere la richiesta per questa revisione.';
      if(moveFocus&&[yes,document.body,dlg].includes(document.activeElement))inspect.focus();
    }
    const yes=button('Elimina definitivamente',()=>{
      if(pendingDeletes.has(key))return;
      const command={action:'delete',id:profile.id,expected_revision:profile.revision,confirm:true};
      talk(v,command,()=>home(v,'Profilo eliminato.'),[no,yes],e=>{
        if(e?.deletionRefused===true&&['STALE_MEMORY_REVISION','MEMORY_PROFILE_UNAVAILABLE'].includes(e.code)){onConflict(e);return;}
        if(e?.deletionRefused!==true){
          v.error.textContent='';
          queueMicrotask(()=>{if(alive(v)&&dlg.contains(body))explain('unconfirmed',true);});
        }
      },async scope=>{
        pendingDeletes.set(key,'pending');
        try{
          const response=await call(scope),receipt=response?.receipt;
          if(!sameId(receipt,profile.id)||receipt.action!=='deleted'||!revisionOK(receipt.revision)||
             receipt.revision!==profile.revision+1||receipt.preference_count!==0)throw Error();
          pendingDeletes.set(key,'confirmed');
          return response;
        }catch(e){
          if(e?.deletionRefused===true)pendingDeletes.delete(key);
          else pendingDeletes.set(key,'unconfirmed');
          throw e;
        }
      });
    },'secondary memory-delete');
    const actions=node('div','','dialog-actions');actions.append(no,yes,inspect);
    body.append(title,detail,actions,status);v.cancel=cancel;
    page(v,body,onClose);
    if(pendingDeletes.has(key))explain(pendingDeletes.get(key));
    no.focus();
  }
  trigger.addEventListener('click',()=>{
    if(!project||dlg.open)return;
    const v={project:project.id,name:project.name,pending:null};
    view=v;dlg.showModal();home(v);
  });
  return {setProject(id,name){
    if(project?.id===id)return;
    close(false);project=id?{id,name:name||'Progetto corrente'}:null;
    if(!project)trigger.disabled=true;
  }};
}
