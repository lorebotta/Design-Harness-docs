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
    if(view?.cancel&&(!view.pending||view.pending==='get'))view.cancel();
    else close();
  });
  dlg.addEventListener('close',()=>{if(!dlg.open&&view)close();});
  function page(v,content){
    const title=heading('Memoria del cliente','h2');
    title.id='client-memory-title';
    const x=button('Chiudi',()=>close(),'quiet');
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
  async function talk(v,command,ok,controls=[],onFailure){
    if(!alive(v)||v.pending)return;
    const notice=v.notice,error=v.error;
    const origin=document.activeElement;
    const current=()=>alive(v)&&v.notice===notice;
    v.pending=command.action;
    notice.textContent=['list','get'].includes(command.action)
      ?'Lettura locale in corso…':'Salvataggio locale in corso. Chiudere non annulla la richiesta.';
    error.textContent='';
    for(const control of controls)control.disabled=true;
    try{
      const data=await call({project_id:v.project,command});
      if(current()){v.pending=null;notice.textContent='';ok(data)}
    }catch(e){
      if(current()){
        v.pending=null;notice.textContent='';failed(v,e);onFailure?.(e,origin);
        queueMicrotask(()=>{if(current()&&controls.includes(origin)&&!origin.disabled&&
          [document.body,dlg].includes(document.activeElement))origin.focus();});
      }
    }finally{
      if(current()){
        v.pending=null;for(const control of controls)control.disabled=false;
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
      if(!Array.isArray(profiles)||!profiles.every(p=>idOK(p?.id)&&revisionOK(p.revision)&&countOK(p.preference_count)))throw Error();
      const items=profiles.map(row=>{
        const li=node('li');
        const b=button('Profilo '+row.id+' · '+row.preference_count+(row.preference_count===1?' preferenza':' preferenze'),()=>{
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
    const existing=expected!==undefined,body=node('div');
    const title=heading(existing?'Modifica profilo':'Nuovo profilo');
    const note=node('p',existing?'ID '+expected+' · revisione '+profile.revision:'Il programma assegnerà un identificativo a questo profilo.','note');
    const label=node('label','','field'),labelText=node('span','Preferenze di design');
    labelText.id='client-memory-input-label';
    const input=node('textarea');input.rows=5;input.spellcheck=false;input.autocomplete='off';
    input.setAttribute('aria-labelledby',labelText.id);
    input.setAttribute('aria-describedby','client-memory-help');
    const help=node('small','Una per riga, massimo 12. Puoi lasciare il profilo vuoto.');help.id='client-memory-help';
    input.value=existing?profile.preferences.join('\n'):'';
    label.append(labelText,input,help);input.addEventListener('input',()=>{input.removeAttribute('aria-invalid');});
    const save=button(existing?'Salva modifiche':'Crea profilo',()=>{
      const values=input.value.split('\n').filter(line=>line!=='');
      if(values.length>12||new Set(values).size!==values.length||values.some(text=>
          text.trim()!==text||new TextEncoder().encode(text).length>512||/\p{Cc}/u.test(text))){
        input.setAttribute('aria-invalid','true');failed(v,{code:'INVALID_MEMORY_PREFERENCES'});input.focus();return;
      }
      const payload=existing?{action:'replace',id:expected,expected_revision:profile.revision,preferences:values}:{action:'create',preferences:values};
      talk(v,payload,({receipt})=>{
        if(!idOK(receipt?.id)||!revisionOK(receipt.revision)||!countOK(receipt.preference_count)||
           receipt.action!==(existing?'replaced':'created')||
           (existing&&(receipt.id!==expected||receipt.revision!==profile.revision+1)))throw Error();
        home(v,existing?'Modifiche salvate.':'Profilo creato.');
      },controls,markConflict);
    },'primary');
    const back=button('Torna ai profili',()=>home(v));
    const remove=existing?button('Elimina profilo',()=>confirm(v,body,profile,remove),'quiet memory-delete'):null;
    const refresh=existing?button('Scarta bozza e rileggi',()=>{
      talk(v,{action:'get',id:expected},({profile:latest})=>edit(v,latest,expected),controls,markConflict);
    }):null;
    const controls=[save,back,input,...existing?[remove,refresh]:[]];
    let stale=false;
    const markConflict=(error,origin)=>{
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
      const recovery=unavailable?back:refresh;
      queueMicrotask(()=>{
        if(!alive(v)||!dlg.contains(body)||!stale)return;
        save.disabled=true;remove.disabled=true;
        if((origin===save||origin===refresh)&&[document.body,dlg,origin].includes(document.activeElement)&&
           !recovery.disabled&&recovery.getClientRects().length)recovery.focus();
      });
    };
    if(refresh)refresh.hidden=true;
    const actions=node('div','','dialog-actions');actions.append(back,...existing?[remove,refresh]:[],save);
    body.append(title,note,label,actions);v.cancel=()=>home(v);
    page(v,body);input.focus();
  }
  function confirm(v,editor,profile,remove){
    const body=node('div'),title=heading('Eliminare questo profilo?');
    const detail=node('p','Profilo '+profile.id+'. Le preferenze di questo profilo saranno rimosse dalla memoria locale. La cancellazione non tocca la chat o i backup.','note');
    const restore=()=>{
      if(v.pending)return;
      v.cancel=()=>home(v);page(v,editor);remove.focus();
    };
    const no=button('Annulla eliminazione',restore);
    const yes=button('Elimina definitivamente',()=>{
      talk(v,{action:'delete',id:profile.id,expected_revision:profile.revision,confirm:true},({receipt})=>{
        if(!sameId(receipt,profile.id)||receipt.action!=='deleted'||receipt.revision!==profile.revision+1||receipt.preference_count!==0)throw Error();
        home(v,'Profilo eliminato.');
      },[no,yes],e=>{
        if(['STALE_MEMORY_REVISION','MEMORY_PROFILE_UNAVAILABLE'].includes(e?.code)){
          home(v,'Il profilo è cambiato. Nessun dato eliminato: controlla l’elenco aggiornato.');
        }
      });
    },'secondary memory-delete');
    const actions=node('div','','dialog-actions');actions.append(no,yes);
    body.append(title,detail,actions);v.cancel=restore;
    page(v,body);no.focus();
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
