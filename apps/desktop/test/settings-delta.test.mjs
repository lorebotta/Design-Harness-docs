import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {projectProviderFields} from '../public/provider-settings.js';

// Real Settings button, fields, provider choices and submit handler. Small DOM/form and
// settings.update boundary doubles: this is not a native bridge, provider or browser test.
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function section(start,stop){const a=app.indexOf(start),b=app.indexOf(stop,a);assert.ok(a>=0&&b>a);return app.slice(a,b);}
const button=app.match(/\$\('#settings-open'\)\.onclick=settingsDialog;/);assert.ok(button);
const program=new vm.Script([section('function field(','function projectDialog()'),section('function settingsDialog()',"$('#new-project').onclick=projectDialog"),button[0]].join('\n'));
class Element extends EventTarget{
 constructor(tag){super();this.tag=tag;this.children=[];this.value='';this.checked=false;this.open=false;}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=items;}
 setAttribute(k,v){this[k]=v;}
 *descendants(){for(const c of this.children){yield c;yield* c.descendants();}}
 querySelector(selector){return [...this.descendants()].find(el=>selector.split(',').includes(el.tag));}
 focus(){} showModal(){this.open=true;}
}
const base=()=>({provider:'ollama',model:'demo-1',profile:'studio',offline:true,allow_remote:false});
function shared(overrides={}){return {settings:{...base(),...overrides},calls:[],reject:false};}
function windowFor(shared){
 const nodes=new Map(),toast=[];const $=id=>{if(!nodes.has(id))nodes.set(id,new Element(id));return nodes.get(id);};
 const dialog=$('#dialog'),body=$('#dialog-body');dialog.append(body);
 const source=structuredClone(shared.settings);
 const ctx=vm.createContext({$,dialog,toast:m=>toast.push(m),p:'P',model:{project_id:'P',settings:source,providers:[{id:'ollama'},{id:'claude'}]},projectProviderFields,el:tag=>new Element(tag),document:{activeElement:null},modal:null,busy:false,modalProgress(){},guardRejectDialog:()=>true,
  dismiss(){dialog.open=false;ctx.modal=null;},
  FormData:class{*[Symbol.iterator](){for(const control of body.descendants())if(control.name&&(!['checkbox'].includes(control.type)||control.checked))yield [control.name,control.type==='checkbox'?'on':control.value];}},
  mutate:async (op,input)=>{assert.equal(op,'settings.update');assert.equal(input.project_id,'P');const change=structuredClone(input);delete change.project_id;shared.calls.push(change);if(shared.reject)throw Error('Salvataggio non riuscito.');Object.assign(shared.settings,change);}});
 program.runInContext(ctx);$('#settings-open').onclick();
 const control=name=>{const el=[...body.descendants()].find(c=>c.name===name);assert.ok(el,name);return el;};
 return {ctx,dialog,toast,control,change:(name,value)=>{const c=control(name);if(c.type==='checkbox')c.checked=value;else c.value=value;c.dispatchEvent(new Event('change'));},
  save:()=>$('#dialog-form').onsubmit({target:$('#dialog-form'),preventDefault(){}}),cancel:()=>$('#dialog-cancel').onclick(),error:()=>$('#dialog-error').textContent};
}
test('two sequential saves: changing only profile keeps the other model',async()=>{const store=shared(),a=windowFor(store),b=windowFor(store);a.change('model','demo-2');await a.save();b.change('profile','fast');await b.save();assert.equal(store.settings.model,'demo-2');assert.equal(store.settings.profile,'fast');assert.deepEqual(store.calls[1],{profile:'fast'});});
test('opposite order: changing model keeps the other profile and research preference',async()=>{const store=shared(),a=windowFor(store),b=windowFor(store);a.change('profile','flagship');a.change('online_research',true);await a.save();b.change('model','demo-2');await b.save();assert.equal(store.settings.profile,'flagship');assert.equal(store.settings.offline,false);assert.deepEqual(store.calls[1],{provider:'ollama',model:'demo-2',allow_remote:false});});
test('unrelated save never replays a previously checked grant',async()=>{const store=shared({allow_remote:true,provider:'claude'}),a=windowFor(store),b=windowFor(store);a.change('allow_remote',false);await a.save();b.change('profile','fast');await b.save();assert.equal(store.settings.allow_remote,false);assert.deepEqual(store.calls,[{allow_remote:false},{profile:'fast'}]);});
test('an explicit grant after another route edit binds exactly the displayed recipient',async()=>{const store=shared({provider:'claude',model:'demo-a'}),a=windowFor(store),b=windowFor(store);a.change('provider','ollama');a.change('model','demo-b');await a.save();b.change('allow_remote',true);await b.save();assert.deepEqual(store.calls[1],{provider:'claude',model:'demo-a',allow_remote:true});assert.equal(store.settings.provider,'claude');assert.equal(store.settings.model,'demo-a');});
test('revocation alone does not retarget another choice',async()=>{const store=shared({allow_remote:true}),a=windowFor(store),b=windowFor(store);a.change('model','demo-2');await a.save();b.change('allow_remote',false);await b.save();assert.deepEqual(store.calls[1],{allow_remote:false});assert.equal(store.settings.model,'demo-2');});
test('a deliberate clear sends the empty model; untoggled remote checkbox remains as displayed on an intentional route edit',async()=>{const store=shared({provider:'claude',allow_remote:true}),f=windowFor(store);f.change('model','  ');await f.save();assert.deepEqual(store.calls,[{provider:'claude',model:'',allow_remote:true}]);});
test('research is an inseparable pair and unrelated permissions do not appear in the write',async()=>{const store=shared({online_research:true,offline:false,allow_remote:true}),f=windowFor(store);f.change('online_research',false);await f.save();assert.deepEqual(store.calls,[{online_research:false,offline:true}]);});
test('unchanged form, normalized whitespace and close without save do not write',async()=>{const store=shared({offline:false,online_research:false});const a=windowFor(store);a.change('model',' demo-1 ');await a.save();assert.equal(a.dialog.open,false);const b=windowFor(store);b.change('profile','fast');b.cancel();assert.deepEqual(store.calls,[]);assert.equal(store.settings.offline,false);});
test('a replaced active project cannot receive an old dialog submission',async()=>{const store=shared(),f=windowFor(store);f.change('profile','fast');f.ctx.p='Q';f.ctx.model.project_id='Q';await f.save();assert.equal(f.dialog.open,true);assert.match(f.error(),/progetto è cambiato/);assert.deepEqual(store.calls,[]);});
test('a projection still loading cannot seed settings from a different project',()=>{const store=shared(),f=windowFor(store);f.cancel();f.ctx.p='Q';f.ctx.$('#settings-open').onclick();assert.equal(f.dialog.open,false);assert.match(f.toast.at(-1),/caricamento/);assert.deepEqual(store.calls,[]);});
test('an error keeps the edited value and lets a person retry explicitly, not automatically',async()=>{const store=shared(),f=windowFor(store);f.change('profile','fast');store.reject=true;await f.save();assert.equal(f.dialog.open,true);assert.equal(f.control('profile').value,'fast');assert.match(f.error(),/non riuscito/);assert.deepEqual(store.calls,[{profile:'fast'}]);store.reject=false;await f.save();assert.equal(f.dialog.open,false);assert.equal(store.settings.profile,'fast');});
test('the existing same-setting behavior is explicit: last sequential profile edit wins, not CAS',async()=>{const store=shared(),a=windowFor(store),b=windowFor(store);a.change('profile','flagship');await a.save();b.change('profile','fast');await b.save();assert.equal(store.settings.profile,'fast');assert.deepEqual(store.calls,[{profile:'flagship'},{profile:'fast'}]);});
