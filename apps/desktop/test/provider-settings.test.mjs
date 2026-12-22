import test from 'node:test';
import assert from 'node:assert/strict';
import {projectProviderFields} from '../public/provider-settings.js';

// DOM doubles for the field() contract; no provider, browser, bridge or account is touched.
function form(settings,rows){
  let active=null;const mounted=[];
  const field=(title,name,type,value,opts)=>{
    const control=new EventTarget(),hint=new EventTarget();control.value=value;control.focus=()=>{active=control;};
    control.required=opts.required===true;hint.textContent=opts.help;hint.setAttribute=(k,v)=>{hint[k]=v;};
    const node={title,name,control,hint,options:opts.items,querySelector:s=>s==='small'?hint:control};mounted.push(node);return node;
  };
  const [motor,model]=projectProviderFields(field,settings,rows);
  return {motor,model,mounted,active:()=>active,change:id=>{motor.control.value=id;motor.control.dispatchEvent(new Event('change'));}};
}
const reports=[
  {id:'ollama',available:true,detail:'LOCAL_SERVICE_RECEIVED_VERSION'},
  {id:'codex',available:true,detail:'CLI_PRESENT_AUTH_UNVERIFIED'},
  {id:'claude',available:false,detail:'CLI_MISSING'},
];
test('discovery identifies only the checked service or CLI and names the outstanding check',()=>{
  const {motor}=form({provider:'claude'},reports);
  assert.deepEqual(motor.options,[
    ['ollama','Ollama · servizio locale rilevato; modello non verificato'],
    ['codex','Codex · CLI rilevata; accesso e utilizzo non verificati'],
    ['claude','Claude Code · CLI non rilevata'],
  ]);
  assert.equal(motor.control.value,'claude');
});
test('preserves skipped checks, failed discovery and unknown results as distinct states',()=>{
  for(const [row,expected] of [
    [{id:'ollama',available:false,detail:'PROBE_SKIPPED_STRICT_NO_NETWORK'},'servizio non verificato in modalità senza rete'],
    [{id:'ollama',available:false,detail:'LOCAL_SERVICE_UNAVAILABLE'},'servizio locale non rilevato'],
    [{id:'ollama',available:true,detail:'CLI_PRESENT_AUTH_UNVERIFIED'},'stato non verificato'],
    [{id:'codex',available:false,detail:'CLI_PRESENT_AUTH_UNVERIFIED'},'stato non verificato'],
    [{id:'claude',available:true,detail:'NEW_STATUS'},'stato non verificato'],
    [{id:'future',available:true,detail:'LOCAL_SERVICE_RECEIVED_VERSION'},'stato non verificato'],
    [{id:'claude',available:true},'stato non verificato'],
  ])assert.ok(form({},[row]).motor.options[0][1].endsWith(' · '+expected));
});
test('no rows does not invent readiness; a saved unknown choice remains visible but unverified',()=>{
  const {motor}=form({},[]);assert.deepEqual(motor.options.map(([id])=>id),['ollama','codex','claude']);
  for(const [,label] of motor.options)assert.match(label,/stato non verificato$/);
  for(const rows of [reports,undefined]){
    const {motor,model}=form({provider:'future',model:'saved'},rows);
    assert.deepEqual(motor.options[0],['future','future · stato non verificato']);
    assert.equal(motor.control.value,'future');assert.equal(model.control.value,'saved');assert.match(model.hint.textContent,/non è verificato/);
  }
});
test('model is needed to use Ollama, not to save; changing engine does not steal focus or wipe draft values',()=>{
  const f=form({provider:'ollama',model:''},reports);
  assert.equal(f.model.title,'Modello');assert.match(f.model.hint.textContent,/Per usare Ollama indica il nome di un modello già installato/);
  assert.equal(f.model.control.required,false);assert.equal(f.model.hint['aria-live'],'polite');
  const control=f.model.control;control.value='non-inviato';f.motor.control.focus();
  for(const name of ['codex','claude','ollama']){
    f.change(name);assert.equal(f.active(),f.motor.control);assert.equal(f.model.control,control);
    assert.equal(control.value,'non-inviato');assert.equal(control.required,false);assert.equal(f.mounted.length,2);
    assert.match(f.model.hint.textContent,name==='ollama'?/Puoi salvare.*senza modello/:/Facoltativo.*non verifica l’accesso né autorizza un invio/);
  }
  const next=form({provider:'claude',model:'gia-salvato'},reports);
  assert.equal(next.motor.control.value,'claude');assert.equal(next.model.control.value,'gia-salvato');
  assert.match(next.model.hint.textContent,/Facoltativo/);
});
